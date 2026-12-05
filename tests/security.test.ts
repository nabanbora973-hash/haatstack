import assert from 'node:assert/strict';
import { test, before } from 'node:test';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { createApiApp, ensureSchemaColumns } from '../server/app.ts';
import { createNodeAdapter } from '../server/db-adapter.ts';
import { signJwt, verifyJwt, hashPassword, generateOrderNumber, hmacSha256Hex, verifyHmacSha256Hex } from '../server/crypto.ts';
import { validateInput, isPublicWebhookUrl } from '../server/security.ts';

// Test-only secrets. Never deployment values. All data stays in an in-memory DB.
const env = { JWT_SECRET: 'test-only-jwt-secret-32-characters-long', ADMIN_TOKEN: 'test-only-admin-token-32-characters-long' };
const sqlite = new Database(':memory:');
sqlite.pragma('foreign_keys = ON');
sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
const db = createNodeAdapter(sqlite);
const app = createApiApp(db);
let tokenA = '', tokenB = '', reference = '', legacy = '';
let seq = 0;
async function req(path: string, method = 'GET', body?: unknown, token?: string, extra: Record<string, string> = {}, bindings: any = env) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `198.51.100.${++seq}`, ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return app.request(`https://haatstack.nabanbora973.workers.dev${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }, bindings);
}
async function status(r: Promise<Response>, expected: number) {
  const response = await r; const text = await response.text();
  assert.equal(response.status, expected, text); return text ? JSON.parse(text) : null;
}
before(async () => {
  await ensureSchemaColumns(db);
  const hash = await hashPassword('test-password');
  for (const who of ['a','b','demo']) {
    await db.run('INSERT INTO sellers VALUES (?, ?, ?, ?, ?, ?)', [who, who, `${who}@test.invalid`, hash, '9000000000', new Date().toISOString()]);
    await db.run('INSERT INTO stores (id,seller_id,slug,name,is_reference,upi_id,razorpay_key_id,razorpay_key_secret,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [who, who, who === 'demo' ? 'sample-store' : `store-${who}`, `Store ${who}`, who === 'demo' ? 1 : 0, 'merchant@upi', 'rzp_test', `secret-${who}`, new Date().toISOString()]);
    await db.run('INSERT INTO products (id,store_id,title,created_at) VALUES (?,?,?,?)', [`p-${who}`, who, `Product ${who}`, new Date().toISOString()]);
    await db.run('INSERT INTO product_variants (id,product_id,store_id,label,price_inr,mrp_inr,stock) VALUES (?,?,?,?,?,?,?)', [`v-${who}`, `p-${who}`, who, 'Standard', 100, 100, 100]);
  }
  await db.run('INSERT INTO stores (id,seller_id,slug,name,created_at) VALUES (?,?,?,?,?)', ['demo-extra', 'demo', 'demo-extra', 'Must not leak', new Date().toISOString()]);
  tokenA = await signJwt({ sellerId:'a',email:'a@test.invalid',scope:'seller' },env.JWT_SECRET);
  tokenB = await signJwt({ sellerId:'b',email:'b@test.invalid',scope:'seller' },env.JWT_SECRET);
  legacy = await signJwt({ sellerId:'demo',email:'demo@test.invalid' },env.JWT_SECRET);
  reference = (await status(req('/api/auth/reference-access','POST',{slug:'sample-store'}),200)).token;
});

test('health works with security headers and no wildcard CORS', async () => {
  const r = await req('/api/health'); assert.equal(r.status,200);
  for(const h of ['strict-transport-security','x-content-type-options','x-frame-options','content-security-policy','cache-control']) assert.ok(r.headers.get(h),h);
  assert.equal(r.headers.get('access-control-allow-origin'),null);
});
test('HTTPS redirect preserves path',async()=>{
  const r=await app.request('http://haatstack.nabanbora973.workers.dev/api/health');
  assert.equal(r.status,308);assert.equal(r.headers.get('location'),'https://haatstack.nabanbora973.workers.dev/api/health');
});
test('approved CORS origin is allowed and reflected',async()=>{
 const r=await req('/api/health','GET',undefined,undefined,{Origin:'https://haatstack.pages.dev'});
 assert.equal(r.headers.get('access-control-allow-origin'),'https://haatstack.pages.dev');
});
test('unapproved origin cannot submit mutations',async()=>{
 await status(req('/api/auth/login','POST',{},undefined,{Origin:'https://evil.invalid'}),403);
 const r=await req('/api/health','GET',undefined,undefined,{Origin:'https://evil.invalid'});
 assert.equal(r.headers.get('access-control-allow-origin'),null);
});
test('allowed preflight includes authorization header',async()=>{
 const r=await req('/api/seller/stores/a','OPTIONS',undefined,undefined,{Origin:'https://haatstack.pages.dev','Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type'});
 assert.equal(r.status,204);assert.match(r.headers.get('access-control-allow-headers')||'',/Authorization/i);
 assert.ok(r.headers.get('strict-transport-security'));
});
test('JWT fails closed if config missing BEFORE registration writes',async()=>{
 const before=(await db.get<any>('SELECT COUNT(*) n FROM sellers'))!.n;
 await status(req('/api/auth/register','POST',{sellerName:'NoWrite',email:'nowrite@test.invalid',password:'test-password',storeName:'NoWrite'},undefined,{},{}),503);
 assert.equal((await db.get<any>('SELECT COUNT(*) n FROM sellers'))!.n,before);
});
test('short signing secrets fail closed',async()=>{
 await status(req('/api/auth/login','POST',{},undefined,{}, {JWT_SECRET:'short'}),503);
});
test('forged and legacy tokens rejected',async()=>{
 await status(req('/api/auth/me','GET',undefined, tokenA.slice(0,-4)+'aaaa'),401);
 await status(req('/api/auth/me','GET',undefined,legacy),401);
 await status(req('/api/seller/stores/demo','PUT',{name:'no'},legacy),401);
});
test('password login works, issues explicit seller scope',async()=>{
 const r=await status(req('/api/auth/login','POST',{email:'a@test.invalid',password:'test-password'}),200);
 assert.equal((await verifyJwt(r.token,env.JWT_SECRET))?.scope,'seller');
});
test('wrong password rejected',async()=>{await status(req('/api/auth/login','POST',{email:'a@test.invalid',password:'wrong'}),401)});
test('reference session is read-only, secrets redacted, and store-scoped',async()=>{
 const me=await status(req('/api/auth/me','GET',undefined,reference),200);
 assert.equal(me.stores.length,1);assert.equal(me.stores[0].id,'demo');assert.equal(me.stores[0].razorpay_key_secret,undefined);
 await status(req('/api/seller/stores/demo','PUT',{name:'no'},reference),403);
 await status(req('/api/seller/stores','POST',{name:'New'},reference),403);
 await status(req('/api/seller/stores/demo-extra/dashboard','GET',undefined,reference),403);
 const dashboard=await status(req('/api/seller/stores/demo/dashboard','GET',undefined,reference),200);
 assert.ok(!JSON.stringify(dashboard).includes('secret-demo'));
});

const tenantCases: [string,string,unknown?][] = [
 ['GET','/dashboard'], ['PUT','',{name:'stolen'}], ['POST','/products',{title:'stolen'}],
 ['PUT','/products/p-b',{title:'stolen'}], ['DELETE','/products/p-b'],
 ['PATCH','/variants/v-b/stock',{stock:99}], ['POST','/coupons',{code:'BAD',discount_value:1}],
 ['DELETE','/coupons/c-b'], ['PATCH','/orders/o-b',{payment_status:'verified'}],
 ['GET','/notifications'], ['POST','/notifications/read',{}], ['POST','/notifications/test',{}],
 ['POST','/orders/o-b/shiprocket-push',{}], ['POST','/products/p-b/image',{}],
];
for (const [method,path,body] of tenantCases) test(`cross-tenant denied: ${method} ${path||'/store'}`, async()=>{
 await status(req(`/api/seller/stores/b${path}`,method,body,tokenA),403);
});
test('owner cannot mutate another tenant product by swapping child ID',async()=>{
 await status(req('/api/seller/stores/a/products/p-b','PUT',{title:'stolen'},tokenA),404);
 assert.equal((await db.get<any>('SELECT title FROM products WHERE id = ?', ['p-b']))!.title,'Product b');
});
test('unauthenticated seller endpoint rejected',async()=>{await status(req('/api/seller/stores/a/dashboard'),401)});
test('normal owner can read dashboard and change own stock',async()=>{
 await status(req('/api/seller/stores/a/dashboard','GET',undefined,tokenA),200);
 await status(req('/api/seller/stores/a/variants/v-a/stock','PATCH',{stock:99},tokenA),200);
 assert.equal((await db.get<any>('SELECT stock FROM product_variants WHERE id = ?', ['v-a']))!.stock,99);
});
test('SQL-looking text stays data, not executable SQL',async()=>{
 const name="O'Brien'; DROP TABLE sellers; --";
 await status(req('/api/seller/stores/a','PUT',{name},tokenA),200);
 assert.equal((await db.get<any>('SELECT name FROM stores WHERE id = ?', ['a']))!.name,name);
 assert.equal((await db.get<any>('SELECT COUNT(*) n FROM sellers'))!.n,3);
});
const invalidCases: [string, unknown][]=[
 ['UPI',{upi_id:'not a upi'}],['unsafe URL',{image_url:'javascript:alert(1)'}],
 ['HTTP URL',{image_url:'http://example.org/a.jpg'}], ['control characters',{name:'a\u0000b'}],
 ['wrong type',{name:{x:'object'}}],['NaN stock',{stock:'not-a-number'}],
 ['negative stock',{stock:-1}], ['prototype key',JSON.parse('{"__proto__":{}}')],
 ['oversized text',{description:'a'.repeat(20001)}], ['invalid colour',{accent_color:'red; display:none'}],
];
for(const [name,body] of invalidCases)test(`input rejects ${name}`,async()=>{
 await status(req('/api/seller/stores/a','PUT',body,tokenA),400);
});
test('invalid JSON returns safe 400 with headers',async()=>{
 const r=await app.request('https://haatstack.nabanbora973.workers.dev/api/auth/login',{method:'POST',body:'{',headers:{'Content-Type':'application/json'}},env);
 assert.equal(r.status,400);assert.ok(r.headers.get('x-content-type-options'));assert.ok(!(await r.text()).includes('SyntaxError'));
});
test('request over JSON budget rejected',async()=>{
 await status(req('/api/auth/login','POST',{padding:'x'.repeat(1100000)}),413);
});
test('UPI saves valid value and blocks incomplete Turnstile settings before writing',async()=>{
 await status(req('/api/seller/stores/a','PUT',{upi_id:'merchant@upi'},tokenA),200);
 const before=(await db.get<any>('SELECT name FROM stores WHERE id = ?', ['a']))!.name;
 await status(req('/api/seller/stores/a','PUT',{name:'must not write',turnstile_site_key:'site-only'},tokenA),400);
 assert.equal((await db.get<any>('SELECT name FROM stores WHERE id = ?', ['a']))!.name,before);
});
test('public stores never expose provider secrets',async()=>{
 const data=await status(req('/api/stores'),200);
 for (const store of data.stores) assert.equal(store.razorpay_key_secret,undefined);
});
test('order numbers have 96 random bits and no collisions in sample',()=>{
 const numbers=Array.from({length:3000},generateOrderNumber);
 assert.match(numbers[0],/^HS-\d{6}-[0-9A-F]{24}$/); assert.equal(new Set(numbers).size,numbers.length);
});
test('tracking endpoint has an in-isolate rate limit',async()=>{
 let r: Response;
 for(let i=0;i<31;i++)r=await req('/api/orders/NOTFOUND','GET',undefined,undefined,{'CF-Connecting-IP':'203.0.113.220'});
 assert.equal(r!.status,429);assert.ok(r!.headers.get('retry-after'));
});
const adminCases: [string,string,unknown?][]=[['GET','/invites'],['POST','/invites',{}],['POST','/invites/revoke',{code:'FAKE'}],['GET','/stores'],['POST','/stores/a/active',{active:false}],['POST','/stores/a/verify',{verified:true}],['GET','/audit-log']];
for(const [method,path,body]of adminCases)test(`admin auth required: ${method} ${path}`,async()=>{await status(req('/api/admin'+path,method,body),403)});
test('admin query-string credentials are NOT accepted',async()=>{
 await status(req('/api/admin/stores?token='+env.ADMIN_TOKEN),403);
});
test('missing admin secret fails closed',async()=>{await status(req('/api/admin/stores','GET',undefined,env.ADMIN_TOKEN,{}, {JWT_SECRET:env.JWT_SECRET}),503)});
test('admin actions and denied attempts are logged without secrets',async()=>{
 await status(req('/api/admin/stores/a/verify','POST',{verified:true},env.ADMIN_TOKEN),200);
 const logs=await status(req('/api/admin/audit-log','GET',undefined,env.ADMIN_TOKEN),200);
 assert.ok(logs.logs.some((r:any)=>r.path.endsWith('/verify')&&r.outcome==='completed'));
 assert.ok(logs.logs.some((r:any)=>r.outcome==='denied'));
 assert.ok(!JSON.stringify(logs).includes(env.ADMIN_TOKEN));
});
test('public admin shell contains no data or embedded token',async()=>{
 const r=await req('/api/admin/panel');const html=await r.text();assert.equal(r.status,200);
 assert.ok(!html.includes(env.ADMIN_TOKEN));assert.ok(!html.includes('secret-a'));assert.ok(r.headers.get('x-robots-tag'));
});
test('CAPTCHA absent token rejected when keys configured',async()=>{
 await status(req('/api/auth/login','POST',{email:'a@test.invalid',password:'test-password'},undefined,{}, {...env,TURNSTILE_SITE_KEY:'test-site',TURNSTILE_SECRET:'test-secret'}),400);
});
test('incomplete platform CAPTCHA setup fails closed',async()=>{
 await status(req('/api/auth/login','POST',{},undefined,{}, {...env,TURNSTILE_SECRET:'test-secret'}),503);
});
test('CAPTCHA siteverify validates provider success AND hostname (mock only)',async()=>{
 const original=globalThis.fetch;
 const bindings={...env,TURNSTILE_SITE_KEY:'test-site',TURNSTILE_SECRET:'test-secret'};
 try {
  globalThis.fetch=async()=>Response.json({success:true,hostname:'evil.invalid'});
  await status(req('/api/auth/login','POST',{email:'a@test.invalid',password:'test-password',turnstileToken:'token'},undefined,{},bindings),400);
  globalThis.fetch=async()=>Response.json({success:true,hostname:'haatstack.pages.dev'});
  await status(req('/api/auth/login','POST',{email:'a@test.invalid',password:'test-password',turnstileToken:'token'},undefined,{},bindings),200);
 }finally{globalThis.fetch=original}
});
test('webhook HMAC verification rejects wrong key and mutated body',async()=>{
 const signature=await hmacSha256Hex('{"ok":true}','test-wh-secret');
 assert.equal(await verifyHmacSha256Hex('{"ok":true}','test-wh-secret',signature),true);
 assert.equal(await verifyHmacSha256Hex('{"ok":false}','test-wh-secret',signature),false);
 assert.equal(await verifyHmacSha256Hex('{"ok":true}','wrong',signature),false);
 assert.equal(await verifyHmacSha256Hex('{}','test-wh-secret','garbage'),false);
});
test('unsigned webhook cannot change any order',async()=>{await status(req('/api/webhooks/razorpay','POST',{event:'payment.captured'}),401)});
test('outbound webhooks reject IPs/local names and HTTP',()=>{
 for(const url of ['http://example.com','https://127.0.0.1/x','https://[::1]/','https://a.local/','https://user:pw@example.com','https://2130706433/'])assert.equal(isPublicWebhookUrl(url),false,url);
 assert.equal(isPublicWebhookUrl('https://hooks.zapier.com/hooks/catch/example'),true);
});

// Real inventory/pricing/order tests on test DB only. No network, no money.
let upiOrder = '', rzpOrder = '';
const customer={name:'Test Buyer',phone:'9000000000',address:'Test address',city:'Nagaon',state:'Assam',pincode:'782001'};
test('direct UPI order works, price is server-side, and UTR remains seller-confirmed',async()=>{
 const result=await status(req('/api/checkout/place-order','POST',{storeId:'b',customer,items:[{variantId:'v-b',quantity:1,price:1}],paymentMethod:'upi_direct',upiUtr:'123456789012'}),200);
 upiOrder=result.orderNumber;
 const order=await db.get<any>('SELECT * FROM orders WHERE order_number = ?', [upiOrder]);
 assert.equal(order.payment_status,'utr_submitted');assert.equal(order.subtotal_inr,100);
 const tracked=await status(req('/api/orders/'+upiOrder),200);
 assert.notEqual(tracked.order.customer_phone,customer.phone);assert.notEqual(tracked.order.shipping_address,customer.address);
});
test('post-order UTR cannot mark a payment verified',async()=>{
 await status(req('/api/orders/'+upiOrder+'/submit-utr','POST',{upiUtr:'123456789013'}),200);
 assert.equal((await db.get<any>('SELECT payment_status FROM orders WHERE order_number = ?', [upiOrder]))!.payment_status,'utr_submitted');
});
test('negative quantity rejected and stock unchanged',async()=>{
 const stock=(await db.get<any>('SELECT stock FROM product_variants WHERE id = ?', ['v-b']))!.stock;
 await status(req('/api/checkout/place-order','POST',{storeId:'b',customer,items:[{variantId:'v-b',quantity:-1}],paymentMethod:'upi_direct'}),400);
 assert.equal((await db.get<any>('SELECT stock FROM product_variants WHERE id = ?', ['v-b']))!.stock,stock);
});
test('fake client payment ID never auto-verifies Razorpay order',async()=>{
 const result=await status(req('/api/checkout/place-order','POST',{storeId:'b',customer,items:[{variantId:'v-b',quantity:1}],paymentMethod:'razorpay',razorpayPaymentId:'fake-payment-id'}),200);
 rzpOrder=result.orderNumber;
 const order=await db.get<any>('SELECT * FROM orders WHERE order_number = ?', [rzpOrder]);
 assert.equal(order.payment_status,'pending');assert.equal(order.razorpay_payment_id,'');
 await db.run('INSERT INTO payment_refs VALUES (?,?,?)',[rzpOrder,'order_test_bound',new Date().toISOString()]);
 await db.run('INSERT INTO razorpay_webhooks VALUES (?,?,?)',['b','webhook-test-secret',new Date().toISOString()]);
});
test('valid signature for DIFFERENT gateway order is rejected',async()=>{
 const signature=await hmacSha256Hex('order_other|pay_test','secret-b');
 await status(req('/api/orders/'+rzpOrder+'/razorpay-verify','POST',{razorpayOrderId:'order_other',razorpayPaymentId:'pay_test',razorpaySignature:signature}),400);
});
function eventBody(amount=10000,currency='INR',order_id='order_test_bound') {
 return {event:'payment.captured',payload:{payment:{entity:{id:'pay_test',order_id,status:'captured',amount,currency,notes:{order_number:rzpOrder}}}}};
}
async function webhook(body:any, secret='webhook-test-secret') {
 const signature=await hmacSha256Hex(JSON.stringify(body),secret);
 return req('/api/webhooks/razorpay','POST',body,undefined,{'X-Razorpay-Signature':signature});
}
test('webhook rejects wrong signature',async()=>{await status(webhook(eventBody(),'wrong-secret'),401)});
test('webhook rejects signed wrong amount',async()=>{await status(webhook(eventBody(1)),400)});
test('webhook rejects signed wrong currency',async()=>{await status(webhook(eventBody(19900,'USD')),400)});
test('webhook rejects signed wrong order binding',async()=>{await status(webhook(eventBody(19900,'INR','order_other')),400)});
test('valid matched webhook verifies once and replay does not duplicate notification',async()=>{
 const order=await db.get<any>('SELECT total_inr FROM orders WHERE order_number = ?', [rzpOrder]);
 const body=eventBody(order.total_inr*100);
 await status(webhook(body),200);
 assert.equal((await db.get<any>('SELECT payment_status FROM orders WHERE order_number = ?', [rzpOrder]))!.payment_status,'verified');
 const before=(await db.get<any>('SELECT COUNT(*) n FROM notifications WHERE order_number = ?', [rzpOrder]))!.n;
 await status(webhook(body),200);
 assert.equal((await db.get<any>('SELECT COUNT(*) n FROM notifications WHERE order_number = ?', [rzpOrder]))!.n,before);
});
test('audit storage failure prevents admin mutation and hides DB details',async()=>{
 const failDb={...db,run:async(sql:string,params?:unknown[])=>{if(sql.includes('INSERT INTO admin_audit_log'))throw new Error('PRIVATE_SQL_DB_DETAIL');return db.run(sql,params)}};
 const failApp=createApiApp(failDb);const before=(await db.get<any>('SELECT verified FROM stores WHERE id = ?', ['b']))!.verified;
 const r=await failApp.request('https://haatstack.nabanbora973.workers.dev/api/admin/stores/b/verify',{method:'POST',headers:{Authorization:`Bearer ${env.ADMIN_TOKEN}`,'Content-Type':'application/json'},body:'{"verified":true}'},env);
 assert.equal(r.status,500);assert.ok(!(await r.text()).includes('PRIVATE_SQL_DB_DETAIL'));
 assert.equal((await db.get<any>('SELECT verified FROM stores WHERE id = ?', ['b']))!.verified,before);
});

test('known demo password cannot bypass read-only scope',async()=>{
 const result=await status(req('/api/auth/login','POST',{email:'demo@test.invalid',password:'test-password'}),200);
 assert.equal((await verifyJwt(result.token,env.JWT_SECRET))?.scope,'reference');
 assert.ok(!JSON.stringify(result.stores).includes('secret-demo'));
 await status(req('/api/seller/stores/demo','PUT',{name:'tamper'},result.token),403);
});
test('UTR submit cannot change gateway order status',async()=>{
 await status(req('/api/orders/'+rzpOrder+'/submit-utr','POST',{upiUtr:'123456789099'}),400);
 assert.equal((await db.get<any>('SELECT payment_status FROM orders WHERE order_number = ?', [rzpOrder]))!.payment_status,'verified');
});
test('wrong order status enum rejected',async()=>{
 const order=await db.get<any>('SELECT id FROM orders WHERE order_number = ?', [upiOrder]);
 await status(req(`/api/seller/stores/b/orders/${order.id}`,'PATCH',{fulfillment_status:'arbitrary'},tokenB),400);
});
test('cancellation restores stock once; cancelled order cannot reopen',async()=>{
 const order=await db.get<any>('SELECT id FROM orders WHERE order_number = ?', [upiOrder]);
 const before=(await db.get<any>('SELECT stock FROM product_variants WHERE id = ?', ['v-b']))!.stock;
 await status(req(`/api/seller/stores/b/orders/${order.id}`,'PATCH',{fulfillment_status:'cancelled'},tokenB),200);
 await status(req(`/api/seller/stores/b/orders/${order.id}`,'PATCH',{fulfillment_status:'cancelled'},tokenB),200);
 assert.equal((await db.get<any>('SELECT stock FROM product_variants WHERE id = ?', ['v-b']))!.stock,before+1);
 await status(req(`/api/seller/stores/b/orders/${order.id}`,'PATCH',{fulfillment_status:'placed'},tokenB),409);
});
test('inventory reserve/release remains operational',async()=>{
 const reserved=await status(req('/api/locks/reserve','POST',{storeId:'a',sessionToken:'test-lock-session',items:[{variantId:'v-a',quantity:1}]}),200);
 assert.ok(reserved.lockExpiresAt);
 await status(req('/api/locks/release','POST',{storeId:'a',sessionToken:'test-lock-session'}),200);
});
test('fake uploaded image MIME rejected before R2 write',async()=>{
 let writes=0; const fd=new FormData();fd.append('file',new File(['<script>not png</script>'],'fake.png',{type:'image/png'}));
 const r=await app.request('https://haatstack.nabanbora973.workers.dev/api/seller/stores/a/products/p-a/image', {method:'POST',headers:{Authorization:`Bearer ${tokenA}`,'CF-Connecting-IP':'192.0.2.200'},body:fd}, {...env,R2_PUBLIC_BASE:'https://public-images.example.org',R2:{put:async()=>{writes++}}});
 assert.equal(r.status,400);assert.equal(writes,0);
});
test('real PNG magic bytes accepted only by authenticated owner',async()=>{
 let writes=0;const fd=new FormData();fd.append('file',new File([new Uint8Array([137,80,78,71,13,10,26,10,0])],'test.png',{type:'image/png'}));
 const r=await app.request('https://haatstack.nabanbora973.workers.dev/api/seller/stores/a/products/p-a/image', {method:'POST',headers:{Authorization:`Bearer ${tokenA}`,'CF-Connecting-IP':'192.0.2.201'},body:fd}, {...env,R2_PUBLIC_BASE:'https://public-images.example.org',R2:{put:async()=>{writes++}}});
 assert.equal(r.status,200);assert.equal(writes,1);
 // Header signature validation is NOT full image decoding or malware scanning.
});
test('CAPTCHA protects post-order UTR when platform keys configured',async()=>{
 await status(req('/api/orders/'+upiOrder+'/submit-utr','POST',{upiUtr:'123456789022'},undefined,{}, {...env,TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET:'secret'}),400);
});
test('CAPTCHA protects checkout when platform keys configured',async()=>{
 await status(req('/api/checkout/place-order','POST',{storeId:'b',customer,items:[{variantId:'v-b',quantity:1}],paymentMethod:'upi_direct'},undefined,{}, {...env,TURNSTILE_SITE_KEY:'site',TURNSTILE_SECRET:'secret'}),400);
});
test('valid gateway callback needs the server-bound order',async()=>{
 const orderNumber='HS-TEST-CALLBACK';
 const source=await db.get<any>('SELECT * FROM orders WHERE order_number = ?', [rzpOrder]);
 const {id,order_number,...rest}=source;
 const cols=Object.keys(rest);
 await db.run(`INSERT INTO orders (id,order_number,${cols.join(',')}) VALUES (${Array(cols.length+2).fill('?').join(',')})`,['test-callback',orderNumber,...Object.values(rest)]);
 await db.run("UPDATE orders SET payment_status = 'pending' WHERE id = ?",['test-callback']);
 await db.run('INSERT INTO payment_refs VALUES (?,?,?)',[orderNumber,'order_callback_bound',new Date().toISOString()]);
 const signature=await hmacSha256Hex('order_callback_bound|pay_callback','secret-b');
 await status(req(`/api/orders/${orderNumber}/razorpay-verify`,'POST',{razorpayOrderId:'order_callback_bound',razorpayPaymentId:'pay_callback',razorpaySignature:signature}),200);
 assert.equal((await db.get<any>('SELECT payment_status FROM orders WHERE id = ?', ['test-callback']))!.payment_status,'verified');
});
test('runtime unexpected errors are generic, not debug traces',async()=>{
 const broken=createApiApp({...db,get:async()=>{throw new Error('SELECT secret FROM private_table')}});
 const r=await broken.request('https://haatstack.nabanbora973.workers.dev/api/health',{},env);
 assert.equal(r.status,500);const text=await r.text();assert.ok(!text.includes('private_table'));assert.ok(!text.includes('stack'));
});

test('CSV export neutralizes spreadsheet formulas while preserving ordinary text',async()=>{
 const {csvCell}=await import('../src/lib/format.ts');
 assert.equal(csvCell('=HYPERLINK("bad")'),'"\'=HYPERLINK(""bad"")"');
 assert.equal(csvCell(' @SUM(1)'),'"\' @SUM(1)"');
 assert.equal(csvCell("O'Brien"),'"O\'Brien"');
});

test('new-product raster data-image fallback preserved; SVG and HTML blocked',()=>{
 validateInput({image_url:'data:image/png;base64,iVBORw0KGgo='});
 assert.throws(()=>validateInput({image_url:'data:image/svg+xml;base64,PHN2Zz4='}));
 assert.throws(()=>validateInput({image_url:'data:text/html;base64,PHNjcmlwdD4='}));
});

test('gateway callback replay does not duplicate payment notification',async()=>{
 const before=(await db.get<any>('SELECT COUNT(*) n FROM notifications WHERE order_number = ?', ['HS-TEST-CALLBACK']))!.n;
 const signature=await hmacSha256Hex('order_callback_bound|pay_callback','secret-b');
 const result=await status(req('/api/orders/HS-TEST-CALLBACK/razorpay-verify','POST',{razorpayOrderId:'order_callback_bound',razorpayPaymentId:'pay_callback',razorpaySignature:signature}),200);
 assert.equal(result.duplicate,true);
 assert.equal((await db.get<any>('SELECT COUNT(*) n FROM notifications WHERE order_number = ?', ['HS-TEST-CALLBACK']))!.n,before);
});
test('signed callback cannot resurrect a refunded payment',async()=>{
 await db.run("UPDATE orders SET payment_status = 'refunded' WHERE id = ?",['test-callback']);
 const signature=await hmacSha256Hex('order_callback_bound|pay_callback','secret-b');
 await status(req('/api/orders/HS-TEST-CALLBACK/razorpay-verify','POST',{razorpayOrderId:'order_callback_bound',razorpayPaymentId:'pay_callback',razorpaySignature:signature}),409);
 assert.equal((await db.get<any>('SELECT payment_status FROM orders WHERE id = ?', ['test-callback']))!.payment_status,'refunded');
});

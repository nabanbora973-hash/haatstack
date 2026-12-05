import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
// Exercise the ACTUAL bundled Worker with a local D1-shaped SQLite fixture.
const {default:worker}=await import(pathToFileURL('/home/user/haatstack-api-security-worker.js').href);
const sqlite=new Database(':memory:');
function prepare(sql:string) {
 let params:any[]=[];
 const statement={
  bind(...p:any[]){params=p;return statement},
  async first(){return sqlite.prepare(sql).get(...params)||null},
  async all(){return {results:sqlite.prepare(sql).all(...params)}},
  async run(){const r=sqlite.prepare(sql).run(...params);return {meta:{changes:r.changes}}},
  execute(){const r=sqlite.prepare(sql).run(...params);return {meta:{changes:r.changes}}},
 };return statement;
}
const DB={prepare,async batch(stmts:any[]){return sqlite.transaction(()=>stmts.map(s=>s.execute()))()}};
const env={DB,JWT_SECRET:'worker-test-only-secret-32-characters',ADMIN_TOKEN:'worker-test-only-admin-32-characters'};
// First initialization fails; the same isolate must recover for the healthy DB below.
let r=await worker.fetch(new Request('https://haatstack.nabanbora973.workers.dev/api/health'),{DB:{prepare(){throw new Error('PRIVATE DB INIT ERROR')},batch(){throw new Error('PRIVATE DB INIT ERROR')}}});
assert.equal(r.status,503);assert.ok(!(await r.text()).includes('PRIVATE'));assert.ok(r.headers.get('x-content-type-options'));
r=await worker.fetch(new Request('https://haatstack.nabanbora973.workers.dev/api/health'),env);
assert.equal(r.status,200);assert.equal((await r.json()).activeStores,2);
r=await worker.fetch(new Request('https://haatstack.nabanbora973.workers.dev/api/auth/reference-access',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:'sualkuchi-loom'})}),env);
assert.equal(r.status,200);const data=await r.json();assert.equal(data.stores[0].razorpay_key_secret,undefined);
r=await worker.fetch(new Request('https://haatstack.nabanbora973.workers.dev/api/seller/stores/str_sualkuchi',{method:'PUT',headers:{Authorization:`Bearer ${data.token}`,'Content-Type':'application/json'},body:JSON.stringify({name:'No'})}),env);
assert.equal(r.status,403);
r=await worker.fetch(new Request('https://haatstack.nabanbora973.workers.dev/api/admin/stores',{headers:{Authorization:`Bearer ${env.ADMIN_TOKEN}`}}),env);
assert.equal(r.status,200);
assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM admin_audit_log').get().n,1);
console.log('BUNDLED_WORKER_SMOKE_PASS: init, health, reference scope/redaction, admin auth/audit, generic init failure. D1-shaped SQLite fixture, not live Cloudflare.');

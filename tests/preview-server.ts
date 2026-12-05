// Isolated browser-test fixture. Never deploy. No production database or secrets.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { createApiApp, ensureSchemaColumns } from '../server/app.ts';
import { createNodeAdapter } from '../server/db-adapter.ts';
import { ensureReferenceSeed } from '../server/seed.ts';
import { hashPassword } from '../server/crypto.ts';

const sqlite = new Database(':memory:');
sqlite.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
const db=createNodeAdapter(sqlite);
await ensureSchemaColumns(db);await ensureReferenceSeed(db);
const now=new Date().toISOString();
await db.run('INSERT INTO sellers VALUES (?,?,?,?,?,?)',['test-owner','Test Merchant','tester@example.invalid',await hashPassword('browser-test-only'),'9000000000',now]);
await db.run("INSERT INTO stores (id,seller_id,slug,name,upi_id,upi_payee_name,city,created_at) VALUES (?,?,?,?,?,?,?,?)",['test-store','test-owner','test-shop','Security Test Shop','test@upi','TEST ONLY - DO NOT PAY','Nagaon',now]);
await db.run('INSERT INTO products (id,store_id,title,image_url,created_at) VALUES (?,?,?,?,?)',['test-product','test-store','Sample Tea - Test Data','/images/orthodox-tea.jpg',now]);
await db.run('INSERT INTO product_variants (id,product_id,store_id,label,price_inr,mrp_inr,stock) VALUES (?,?,?,?,?,?,?)',['test-variant','test-product','test-store','Test packet',100,120,20]);
const api=createApiApp(db);
const env={JWT_SECRET:'browser-fixture-jwt-secret-never-production',ADMIN_TOKEN:'browser-fixture-admin-never-production',TURNSTILE_SITE_KEY:'browser-fixture-site',TURNSTILE_SECRET:'browser-fixture-secret'};
// CAPTCHA backend mock is restricted to this test-only process.
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input:any,init?:any)=>{
 if(String(input)==='https://cloudflare.com/turnstile/v0/siteverify') return Response.json({success:true,hostname:'haatstack.pages.dev'});
 return originalFetch(input,init);
};
const site=new Hono();
site.all('/api/*',async c=>{
 const url=new URL(c.req.url);url.protocol='https:';url.host='haatstack.nabanbora973.workers.dev';
 const headers=new Headers(c.req.raw.headers);
 if(headers.has('Origin')) headers.set('Origin','https://haatstack.pages.dev');
 const body=['GET','HEAD'].includes(c.req.method)?undefined:await c.req.raw.arrayBuffer();
 return api.fetch(new Request(url,{method:c.req.method,headers,body}),env);
});
site.use('*',serveStatic({root:'./security-preview'}));
site.get('*',c=>c.html(readFileSync('security-preview/index.html','utf8')));
serve({fetch:site.fetch,hostname:'0.0.0.0',port:4180},()=>console.log('Isolated security test site ready on 4180. Sample data only.'));

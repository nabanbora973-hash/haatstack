import { test } from 'node:test';
import assert from 'node:assert/strict';
import pages from '../server/pages-worker.ts';
const env={ASSETS:{fetch:async()=>new Response('<!doctype html><html><head><title>Test</title></head><body><div id="root"></div></body></html>',{headers:{'Content-Type':'text/html'}})}};
test('Pages HTTPS redirect',async()=>{
 const r=await pages.fetch(new Request('http://haatstack.pages.dev/auth'),env);
 assert.equal(r.status,308);assert.equal(r.headers.get('location'),'https://haatstack.pages.dev/auth');
});
test('Pages HTML has enforced baseline CSP and HSTS; private pages noindex',async()=>{
 const r=await pages.fetch(new Request('https://haatstack.pages.dev/dashboard'),env);
 assert.ok(r.headers.get('strict-transport-security'));assert.match(r.headers.get('content-security-policy')||'',/frame-ancestors/);
 assert.match(await r.text(),/noindex/);
});
test('store JSON-LD cannot terminate its script element',async()=>{
 const original=globalThis.fetch;
 const evil='</script><script>alert("bad")</script>';
 try{
 globalThis.fetch=async()=>Response.json({store:{name:evil,description:evil,tagline:evil,city:'Nagaon',state:'Assam'},products:[{title:evil,description:evil,image_url:'https://example.org/test.png',variants:[{price_inr:100,stock:1}]}]});
 const r=await pages.fetch(new Request('https://haatstack.pages.dev/s/test-store'),env);
 const text=await r.text();assert.ok(!text.includes('</script><script>alert('));
 const matches=[...text.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)];
 assert.ok(matches.length>0);
 for(const [,body]of matches){assert.doesNotThrow(()=>JSON.parse(body));assert.ok(!body.includes('</script>'))}
 }finally{globalThis.fetch=original}
});

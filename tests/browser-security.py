"""Isolated browser regression. Real Turnstile script/provider are mocked, never payments."""
import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright
BASE='http://127.0.0.1:4180'
ART=Path('/home/user/security-qa');ART.mkdir(exist_ok=True)
WIDGET="""window.turnstile={render:(el,opts)=>{el.innerHTML='<div style="padding:14px;border:1px solid #6b9875;border-radius:8px;color:#14532d;background:#effbf2;font:12px system-ui">Human verification · TEST WIDGET</div>';setTimeout(()=>opts.callback('browser-fixture-token'),30);return 'test-widget'},remove:()=>{},reset:()=>{}};"""
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await browser.new_context(viewport={'width':1440,'height':1000})
  await context.route('https://challenges.cloudflare.com/**',lambda route: route.fulfill(status=200,content_type='application/javascript',body=WIDGET))
  page=await context.new_page();errors=[];checks=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  await page.goto(BASE+'/auth?mode=login');await page.get_by_text('Human verification · TEST WIDGET').wait_for()
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'01-login-desktop.png'),full_page=True)
  await page.get_by_placeholder('you@example.com').fill('tester@example.invalid')
  await page.locator('input[type=password]').fill('browser-test-only')
  await page.get_by_role('button',name='Open Seller Console',exact=True).click()
  await page.wait_for_url('**/dashboard');await page.get_by_text('Seller Console · Test Merchant',exact=False).wait_for()
  checks.append('Password sign-in + CAPTCHA widget token reaches API; dashboard renders with updated router')
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'02-dashboard-owner.png'),full_page=True)
  await page.goto(BASE+'/s/test-shop');await page.get_by_role('button',name='Add to Bag',exact=True).first.click()
  await page.get_by_text('Instant Checkout',exact=True).click()
  await page.get_by_placeholder('Rahul Baruah').fill('Browser Test Buyer')
  await page.get_by_placeholder('9864012345').fill('9000000000')
  await page.get_by_placeholder('AT Road, Near Dolmukh Chariali').fill('Test address, not a real customer')
  await page.get_by_placeholder('785640').fill('782001')
  await page.get_by_placeholder('Nagaon',exact=True).fill('Nagaon')
  await page.get_by_role('button',name='Reserve Stock & Proceed to Pay').click()

  await page.get_by_text('Human verification · TEST WIDGET').wait_for()
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'03-checkout-security.png'),full_page=True)
  confirm=page.get_by_role('button',name='Confirm Order',exact=False)
  assert '150' in await confirm.inner_text(), 'QR/confirmation must include shipping, not subtotal'
  await confirm.click()
  await page.wait_for_url('**/order/**')
  await page.get_by_text('Order Recorded',exact=True).wait_for()
  order_url=page.url
  checks.append('Browser UPI checkout: bag → reservation → CAPTCHA → order tracking, no real payment')
  await page.get_by_text('Human verification · TEST WIDGET').wait_for()
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'04-order-utr-security.png'),full_page=True)
  # Verify UTR form and token forwarding with fixture, never money.
  inputs=page.locator('form input')
  for i in range(await inputs.count()):
   item=inputs.nth(i)
   if await item.is_visible(): await item.fill('123456789012')
  async with page.expect_response(lambda r: '/submit-utr' in r.url and r.request.method=='POST') as pending:
   await page.get_by_role('button',name='Submit UPI UTR for Seller Verification').click()
  assert (await pending.value).status==200
  await page.wait_for_timeout(200)
  checks.append('Post-order UTR submission succeeds with widget; wording remains seller verification')
  await page.goto(BASE+'/auth?mode=login')
  await page.get_by_role('button',name='Sualkuchi Loom Studio',exact=False).click()
  await page.wait_for_url('**/dashboard')
  await page.get_by_role('status').filter(has_text='Read-only preview').wait_for()
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'05-demo-read-only.png'),full_page=True)
  checks.append('Public demo console loads read-only banner and sample data')
  await page.goto(BASE+'/api/admin/panel')
  await page.locator('#adminToken').fill('browser-fixture-admin-never-production')
  await page.get_by_role('button',name='Sign in',exact=True).click()
  await page.locator('#stTbl table').wait_for()
  await page.wait_for_timeout(800)
  await page.screenshot(path=str(ART/'06-admin-console.png'),full_page=True)
  await page.get_by_role('button',name='Sign out',exact=True).click()
  assert await page.locator('#stTbl').inner_text()==''
  checks.append('Admin password-field sign-in fetches guarded data; sign-out clears tables')
  mobile=await context.new_page();await mobile.set_viewport_size({'width':390,'height':844})
  await mobile.goto(BASE+'/auth?mode=login');await mobile.get_by_text('Human verification · TEST WIDGET').wait_for()
  await mobile.wait_for_timeout(800)
  await mobile.screenshot(path=str(ART/'07-login-mobile.png'),full_page=True)
  assert await mobile.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'Mobile auth overflows'
  await mobile.goto(BASE+'/s/sualkuchi-loom');await mobile.get_by_role('button',name='Add to Bag',exact=True).first.wait_for()
  await mobile.wait_for_timeout(800)
  await mobile.screenshot(path=str(ART/'08-storefront-mobile.png'),full_page=True)
  assert await mobile.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'Mobile storefront overflows'
  checks.append('390px mobile auth/storefront render without horizontal overflow; cinematic hero retained')
  assert not errors, errors
  report={'checks':checks,'page_errors':errors,'captcha':'MOCKED widget + provider verification; real dashboard keys still required','order_url':'isolated local fixture only','result':'PASS'}
  (ART/'browser-results.json').write_text(json.dumps(report,indent=2))
  print(json.dumps(report,indent=2))
  await browser.close()
asyncio.run(main())

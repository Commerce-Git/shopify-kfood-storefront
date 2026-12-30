import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { checkCatalogPerformance } from './catalog-performance.mjs';
import { checkParcelTracking } from './parcel-tracking.mjs';
import { checkOrderReview } from './order-review.mjs';
import { checkCheckoutIntegrity } from './checkout-integrity.mjs';
import { checkNewsletter } from './newsletter.mjs';
import { checkLaunchWaitlist } from './launch-waitlist.mjs';
import { checkMarketAvailability } from './market-availability.mjs';
import { checkPurchaseOptions } from './purchase-options.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'storefront-purchase-'));
const stateFile = path.join(output, 'scenario');
const callsFile = path.join(output, 'shopify-queries');
fs.writeFileSync(callsFile, '');
const setScenario = value => fs.writeFileSync(stateFile, value);
const parcelMode = process.argv.includes('--parcels');
const previewMode = process.argv.includes('--preview');
const catalogMode = process.argv.includes('--catalog');
assert.ok(!(previewMode && catalogMode), 'Run --preview and --catalog separately');
setScenario(catalogMode ? 'catalog' : previewMode ? '' : 'market-error');
// Start with a cold country list on every run. Only the offline test server uses this cache.
fs.rmSync(path.join(root, '.next-offline/dev/cache/fetch-cache'), { recursive: true, force: true });
const log = fs.openSync(path.join(output, 'server.log'), 'w');
// All upstream reads/writes are mocked; never inherit real credentials for this test server.
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', ...(process.env.PURCHASE_TEST_WEBPACK === '1' ? ['--webpack'] : []), '-p', '3021'], {
  cwd: root, stdio: ['ignore', log, log], env: { ...process.env,
    STOREFRONT_OFFLINE_CHECK: '1', NEXT_PUBLIC_STORE_LAUNCH_STATUS: previewMode ? 'preview' : 'live', PURCHASE_TEST_STATE: stateFile, PURCHASE_TEST_CALLS: callsFile,
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3021', REVALIDATE_SECRET: 'offline-catalog-test',
    NEXT_PUBLIC_SUPABASE_URL: 'https://zijvqethklunvydtqmak.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN: 'blank-seoul-dev.myshopify.com', NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN: 'test-token',
    SHOPIFY_CLIENT_ID: 'test-client', SHOPIFY_CLIENT_SECRET: 'test-secret',
    NODE_OPTIONS: `--require ${JSON.stringify(fileURLToPath(new URL('./purchase-preload.cjs', import.meta.url)))}`,
  },
});
const stop = () => { server.kill('SIGTERM'); };
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(130); });
process.on('SIGTERM', () => { stop(); process.exit(143); });
for (let attempt = 0; attempt < 100; attempt++) {
  if (server.exitCode !== null) throw new Error(`Test server exited; see ${output}/server.log`);
  if (fs.readFileSync(path.join(output, 'server.log'), 'utf8').includes('Ready in')) break;
  await new Promise(resolve => setTimeout(resolve, 250));
  if (attempt === 99) throw new Error('Test server did not become ready');
}
console.log('Evidence directory:', output);
const require=createRequire(import.meta.url);const {graphql,variants}=require('./purchase-fixtures.cjs');
const browserPath = process.env.BROWSER_EXECUTABLE || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
const browser=await chromium.launch({executablePath:browserPath, headless:true});
const context=await browser.newContext({viewport:{width:390,height:844}});
const {user:accountUser,session:accountSession,order:accountOrder}=require('./account-fixtures.cjs');
let activeAccountUser=accountUser;
let ordersMode='success';
let policyHours=3;
let authMode='success';let emailAttempts=0;
const errors=[];let checkoutCalls=0;let checkoutMode='fail';
let priceOverride = null;
let quoteIssue = null;
const priceFor = id => priceOverride ?? variants.find(v => v.id === id).price.amount;
async function routeFixture(route) {
 const url=route.request().url();
 if(url.includes('.myshopify.com/')&&url.includes('graphql.json')){
  const {query,variables}=route.request().postDataJSON();
  if(query.includes('CartCreate')){
   checkoutCalls++;
   if ('discountCodes' in variables || query.includes('discountCodes')) errors.push('Unexpected discount codes while rewards are paused');
   if (!/buyerIdentity\s*\{\s*countryCode/.test(query)) errors.push('Missing Shopify buyer country');
   await new Promise(r=>setTimeout(r,350));
   if(checkoutMode==='fail') return route.fulfill({status:503,body:'Unavailable'});
   const cart={buyerIdentity:{countryCode:variables.country},id:'qa-cart',checkoutUrl:'https://checkout.example.com/c/qa',discountCodes:[],lines:{pageInfo:{hasNextPage:false},edges:variables.lines.map(l=>({node:{quantity:checkoutMode==='partial'?1:l.quantity,merchandise:{id:l.merchandiseId,price:{amount:priceFor(l.merchandiseId),currencyCode:'USD'}}}}))}};
   return route.fulfill({json:{data:{cartCreate:{cart,userErrors:[],warnings:checkoutMode==='warning'?[{message:'Requested quantity is no longer available.'}]:[]}}}});
  }
  return route.fulfill({json:graphql(query,variables)});
 }
 if(url.startsWith('https://checkout.example.com/')) return route.fulfill({contentType:'text/html',body:'<h1>Checkout destination fixture</h1>'});
 if(url.includes('.supabase.co/auth/v1/otp')){
  emailAttempts++;
  if(authMode==='email-failure')return route.fulfill({status:400,json:{code:'over_email_send_rate_limit',msg:'Please wait before trying again.'}});
  return route.fulfill({json:{}});
 }
 if(url.includes('.supabase.co/auth/v1/user'))return route.fulfill({json:activeAccountUser});
 if(url.includes('.supabase.co/rest/v1/storefront_customers'))return route.fulfill({json:{id:activeAccountUser.id,email:activeAccountUser.email,first_name:'Fixture'}});
 if(url.includes('.supabase.co/'))return route.fulfill({json:[]});
 if(new URL(url).pathname==='/api/cancellation-policy')return route.fulfill({json:{hours:policyHours}});
 if(!parcelMode && new URL(url).pathname==='/api/orders')return ordersMode==='fail'?route.fulfill({status:503,json:{error:'Fixture outage'}}):route.fulfill({json:{orders:[accountOrder],isSubscribed:false}});

 if(url.endsWith('/api/market/cart-prices')) {
   const {country,ids}=route.request().postDataJSON();
   return route.fulfill({json:{country,prices:ids.map(id=>quoteIssue ? {id,issue:quoteIssue} :
     {id,amount:priceFor(id),maxQuantity:variants.find(v=>v.id===id).quantityAvailable})}});
 }
 if(!catalogMode && url.includes('/api/cart-companions'))return route.fulfill({json:{success:true,companions:[],artistsToFollow:[]}});
 if(url.includes('/api/review'))return route.fulfill({json:{reviews:[]}});
 if(url.includes('/api/views'))return route.fulfill({json:{success:true,views:1}});
 if(url.includes('/api/my-coupons')){
   errors.push('Unexpected coupon request while rewards are paused');
   return route.fulfill({json:{coupons:[]}});
 }
 if(!url.startsWith('http://localhost:3021') && !url.startsWith('data:'))return route.abort();
 // Chromium adds no-cache when routing is enabled. Next dev treats that
 // as a hard reload, bypassing the data cache on every navigation.
 if (catalogMode && url.startsWith('http://localhost:3021/')) {
   return route.continue({ headers: { ...route.request().headers(), 'cache-control': 'max-age=0' } });
 }
 return route.continue();
}
await context.route('**/*', routeFixture);
const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(20_000);
const checks=[];
async function check(name,fn){await fn();checks.push(name);console.log('PASS',name);}
const cart=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('blank-seoul-cart')||'[]'));
async function goto(path){await page.goto('http://localhost:3021'+path);await page.waitForLoadState('networkidle');}

async function checkLiveStore() {
await checkMarketAvailability({ check, browser, variants, output, setScenario, routeFixture, errors, checkoutCount: () => checkoutCalls });
await checkPurchaseOptions({ check, browser, variants, output, setScenario, routeFixture, errors });
await check('Artist directory keeps empty profiles and paginates works by vendor', async () => {
  const callsBefore = fs.readFileSync(callsFile,'utf8').length;
  await goto('/');
  await goto('/artists');
  assert.doesNotMatch(fs.readFileSync(callsFile,'utf8').slice(callsBefore), /ArtistDirectory|ArtistWorks|ArtistWorkCount/);
  assert.equal(await page.getByText('QA Studio Dev',{exact:true}).count(),0);
  assert.equal(await page.getByText(/Studio Works/).count(),0);
  const search = page.getByPlaceholder('Search artist by studio name...');
  await search.fill('Empty Maker');
  await page.getByRole('link', {name:'Empty Maker'}).first().click();
  await page.getByText('No works to show for your shipping destination.').waitFor();
  await page.getByRole('heading',{name:'Studio Works',exact:true}).waitFor();
  const follow = page.getByRole('button', { name: /Follow Empty Maker/ });
  let externalFollows = 0;
  const recordFollow = route => {
    externalFollows++;
    return route.fulfill({ json: { success: true } });
  };
  await page.route('**/api/artists/follow', recordFollow);
  try {
    await page.evaluate(() => localStorage.setItem('blank_seoul_follow_email', 'old@example.invalid'));
    await follow.click();
    await page.getByRole('button', { name: 'Unfollow Empty Maker' }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.evaluate(() => localStorage.getItem('blank_seoul_follow_email')), null);
    await page.getByRole('button', { name: 'Unfollow Empty Maker' }).click();
    await follow.waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(externalFollows, 0);
  } finally {
    await page.unroute('**/api/artists/follow', recordFollow);
  }
  await goto('/artists/qa-studio');
  await page.getByRole('heading',{name:'Studio Works (65)',exact:true}).waitFor();
  assert.equal(await page.getByText('Other Studio Item',{exact:true}).count(),0);
  await page.getByText('Review Pouch 48', {exact:true}).first().waitFor();
  assert.equal(await page.getByText('Review Pouch 49', {exact:true}).count(),0);
  await page.getByRole('link',{name:/Next products/}).click();
  await page.getByText('Review Pouch 65', {exact:true}).first().waitFor();
  assert.equal(await page.getByText('Review Pouch 48',{exact:true}).count(),0);
  await page.getByRole('heading',{name:'Studio Works (65)',exact:true}).waitFor();
  const wishlist = await context.request.get('http://localhost:3021/api/wishlist-products?artistSlugs=empty-maker,qa-studio,qa-studio-dev');
  assert.equal(wishlist.status(),200);
  const {studioWorks,studioProfiles} = await wishlist.json();
  assert.deepEqual(Object.keys(studioProfiles).sort(),['empty-maker','qa-studio']);
  assert.equal(studioWorks['qa-studio-dev'],undefined);
  assert.deepEqual(studioWorks['empty-maker'],[]);
  assert.deepEqual(studioWorks['qa-studio'].map(p=>p.handle),['qa-pouch-1','qa-pouch-2','qa-pouch-3']);
});
await check('Studio totals track destination changes, and count failures leave the works usable',async()=>{
  try {
    for (const [country,expected] of [['NL','Studio Works (1)'],['DE','Studio Works (64)'],['SE','Studio Works']]) {
      await context.addCookies([{name:'bs-market',value:country,domain:'localhost',path:'/'}]);
      await page.setViewportSize({width:country==='NL'?390:1440,height:900});
      const start = fs.readFileSync(callsFile,'utf8').length;
      await goto('/artists/qa-studio');
      await page.getByRole('heading',{name:expected,exact:true}).waitFor();
      await page.getByText('Review Pouch 1',{exact:true}).first().waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.screenshot({path:path.join(output,'artist-'+country+'.png')});
      if (country==='NL') {
        const operations = fs.readFileSync(callsFile,'utf8').slice(start).trim().split('\n');
        assert.deepEqual(operations.filter(q=>q.startsWith('Artist')),['ArtistWorks']);
      }
    }
  } finally {
    await context.clearCookies({name:'bs-market'});
    await page.setViewportSize({width:1280,height:720});
  }
});
await check('Unregistered sellers keep their home, collection and search listings', async () => {
  const start = fs.readFileSync(callsFile, 'utf8').length;
  await context.addCookies([{name:'bs-market',value:'NL',domain:'localhost',path:'/'}]);
  try {
    for (const path of ['/', '/collections', '/collections/bags-pouches', '/search?q=Other%20Studio']) {
      await goto(path);
      await page.locator('a[href="/nl/product/qa-other"]').first().waitFor({state:'attached'});
      assert.equal(await page.locator('a[href*="/artists/qa-studio-dev"]').count(), 0);
    }
    assert.doesNotMatch(fs.readFileSync(callsFile, 'utf8').slice(start), /product_market_prices|BagPrices/);
  } finally {
    await context.clearCookies({name:'bs-market'});
  }
});
await check('Opening the storefront retires old lists without clearing the shopping bag', async () => {
  const originalBag = await page.evaluate(variant => {
    const original = localStorage.getItem('blank-seoul-cart');
    localStorage.setItem('blank-seoul-cart', JSON.stringify([{
      variantId: variant.id, productHandle: 'qa-pouch-2', title: 'Review Pouch 2',
      variantTitle: variant.title, price: variant.price.amount, quantity: 2, image: null,
    }]));
    localStorage.setItem('blank_seoul_wishlist', '["qa-pouch-1"]');
    localStorage.setItem('blank_seoul_followed_artists', '["qa-studio"]');
    return original;
  }, variants[0]);
  await goto('/wishlist');
  await page.waitForFunction(() =>
    localStorage.getItem('blank_seoul_wishlist') === null &&
    localStorage.getItem('blank_seoul_followed_artists') === null
  );
  const bag = await cart();
  assert.equal(bag.length, 1);
  assert.equal(bag[0].variantId, variants[0].id);
  assert.equal(bag[0].quantity, 2);
  assert.equal(await page.locator('a[href$="/product/qa-pouch-1"]').count(), 0);
  await page.evaluate(original => {
    if (original === null) localStorage.removeItem('blank-seoul-cart');
    else localStorage.setItem('blank-seoul-cart', original);
    window.dispatchEvent(new Event('storage'));
  }, originalBag);
});
await check('An unregistered seller keeps a product, without a public profile or follow action',async()=>{
  await goto('/product/qa-other');
  await page.getByRole('heading',{name:'Other Studio Item'}).first().waitFor();
  await page.getByRole('region',{name:'Product support'}).getByRole('button',{name:'Ask customer support about this item'}).waitFor();
  await page.getByRole('button',{name:/Item Details & Story/}).click();
  await page.getByText('QA Studio Dev',{exact:true}).first().waitFor();
  assert.equal(await page.locator('a[href*="/artists/qa-studio-dev"]').count(),0);
  assert.equal(await page.getByRole('button',{name:/Follow QA Studio Dev/}).count(),0);
  const base = 'http://localhost:3021';
  const profile = await context.request.get(base+'/artists/qa-studio-dev');
  assert.ok(profile.status()===404 || (await profile.text()).includes('noindex'));
  const follow = await context.request.post(base+'/api/artists/follow',{data:{
    artistSlug:'qa-studio-dev',action:'follow',email:'fixture@example.invalid',
  }});
  assert.equal(follow.status(),404);
  const saved = await context.request.get(base+'/api/wishlist-products?items=qa-other');
  assert.equal((await saved.json()).products[0].artistSlug,null);
  const cart = await context.request.get(base+'/api/cart-companions?handles=qa-other',{headers:{cookie:'bs-market=NL'}});
  assert.deepEqual((await cart.json()).artistsToFollow,[]);
  await page.evaluate(()=>localStorage.setItem('blank_seoul_followed_artists:v2',JSON.stringify(['qa-studio','qa-studio-dev','empty-maker'])));
  const start = fs.readFileSync(callsFile, 'utf8').length;
  await goto('/wishlist');
  await page.getByRole('button', {name:/Followed Studios\s*2/}).waitFor();
  assert.doesNotMatch(fs.readFileSync(callsFile,'utf8').slice(start), /FollowedArtistWorks|ArtistWorkCount/);
  await page.getByRole('button', {name:/Followed Studios/}).click();
  await page.locator('a[href$="/product/qa-pouch-1"]').first().waitFor();
  await page.getByRole('link',{name:'Visit QA Studio profile'}).waitFor();
  await page.getByRole('link',{name:'Visit Empty Maker profile'}).waitFor();
  assert.equal(await page.locator('a[href*="/artists/qa-studio-dev"]').count(),0);
  await page.evaluate(()=>localStorage.removeItem('blank_seoul_followed_artists:v2'));
});
await check('An artist lookup failure shows a retry action and preserves the profile', async () => {
  await goto('/artists/qa-studio?after=test-outage');
  await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
  await page.getByRole('button',{name:/Follow QA Studio/}).waitFor();
  assert.equal(await page.getByText(/No works to show/).count(),0);
  await page.getByRole('link',{name:'First page',exact:true}).click();
  await page.getByText('Review Pouch 1', {exact:true}).first().waitFor();
});
await check('Bag API requires stock and a confirmed variant price in the selected market', async () => {
  setScenario('mixed');
  // APIRequestContext reaches the real Next route without the page's cart-prices mock.
  const ids = variants.map(v => v.id);
  for (const country of ['US','DE','NL','SE']) {
    const response = await context.request.post('http://localhost:3021/api/market/cart-prices', {
      headers: { cookie: 'bs-market=' + country }, data: { country, ids },
    });
    assert.equal(response.status(), 200);
    assert.match(response.headers()['cache-control'], /no-store/);
    assert.deepEqual(await response.json(), { country, prices: [
      { id: ids[0], amount: country === 'DE' ? '43' : '33', maxQuantity: 5 },
      { id: ids[1], reason:'PRICE_PENDING', issue: 'Price is being confirmed for this destination.' },
      { id: ids[2], reason:'PRICE_PENDING', issue: 'Price is being confirmed for this destination.' },
      { id: ids[3], reason:'SOLD_OUT', amount:country === 'DE' ? '54' : '44', issue: 'Sold out.', maxQuantity: 0 },
    ].map(quote => ({...quote, productHandle:'qa-pouch-1'})) });
  }
  setScenario('');
});
await check('Artist product links use public catalog handles and distinguish missing products from outages', async () => {
  const base = 'http://localhost:3021/product/by-id/';
  const link = await context.request.get(base + '65', { maxRedirects: 0 });
  assert.equal(link.status(), 307);
  assert.equal(new URL(link.headers().location, base).href, 'http://localhost:3021/us/product/qa-pouch-65');
  assert.match(link.headers()['cache-control'], /no-store/);
  for (const [id, status] of [['done', 404], ['0', 404], ['999', 404], ['998', 503]]) {
    const response = await context.request.get(base + id);
    assert.equal(response.status(), status);
    assert.match(await response.text(), status === 404 ? /볼 수 없는 상품/ : /다시 시도/);
  }
});
await check('Sitemaps, market links, social cards and selected offers use the public product address', async () => {
  const origin = 'http://localhost:3021';
  const seo = await browser.newContext({ userAgent:'Twitterbot/1.0', javaScriptEnabled:false });
  try {
    await seo.route('**/*', routeFixture);
    const index=await seo.request.get(origin+'/sitemap.xml');
    assert.equal(index.status(),200);
    const contents=await index.text();
    assert.match(contents,/sitemapindex/);
    assert.doesNotMatch(contents,/market=fr/);
    for (const market of ['us','de','nl','se']) {
      assert.ok(contents.includes(origin+'/sitemap.xml?market='+market+'&amp;part=1'));
      const sitemap=await seo.request.get(origin+'/sitemap.xml?market='+market+'&part=1');
      const entries=await sitemap.text();
      assert.equal(sitemap.status(),200);
      assert.ok(entries.includes(origin+'/'+market+'/product/qa-pouch-1</loc>'));
      assert.equal(entries.includes('/product/qa-pouch-65</loc>'),market!=='de');
      assert.doesNotMatch(entries,/by-id|\?variant=/);
    }
    assert.match(await (await seo.request.get(origin+'/sitemap.xml?pages=1')).text(),/\/policies\/shipping/);
    assert.equal((await seo.request.get(origin+'/sitemap.xml?market=fr&part=1')).status(),404);
    assert.equal((await seo.request.get(origin+'/sitemap.xml?market=us&part=2')).status(),404);
    const preview=await seo.newPage();
    const canonical=origin+'/de/product/qa-pouch-1';
    await preview.goto(canonical+'?variant=104');
    assert.equal(await preview.locator('link[rel="canonical"]').getAttribute('href'),canonical);
    assert.equal(await preview.locator('link[hreflang]').count(),4);
    for(const [selector,value] of [
      ['property="og:title"','Review Pouch 1'],['property="og:description"','Korean cotton pouch for local testing.'],
      ['property="og:url"',canonical],['property="og:image"',origin+'/assets/blank_seoul_symbol.png'],
      ['name="twitter:title"','Review Pouch 1'],['name="twitter:image"',origin+'/assets/blank_seoul_symbol.png'],
    ]) assert.equal(await preview.locator('head meta['+selector+']').getAttribute('content'),value);
    const data=await preview.locator('script[type="application/ld+json"]').evaluateAll(tags =>
      tags.map(tag=>JSON.parse(tag.textContent)).find(item=>item['@type']==='Product'));
    assert.equal(data.url,canonical);
    assert.equal(data.sku,'QA-104');
    assert.equal(data.offers.url,canonical);
    assert.equal(data.offers.price,'54');
    assert.equal(data.offers.availability,'https://schema.org/OutOfStock');
    assert.equal(data.offers.shippingDetails.shippingDestination.addressCountry,'DE');
    assert.equal(data.offers.hasMerchantReturnPolicy.applicableCountry,'DE');
    const link=await seo.request.get(origin+'/product/by-id/1',{maxRedirects:0});
    assert.equal(new URL(link.headers().location,origin).href,canonical);
    await preview.goto(origin+'/collections');
    await preview.locator('main a[href="/de/product/qa-pouch-1"]').first().waitFor();
  } finally { await seo.close(); }
});
for (const width of [360, 390]) {
 await check(`Touch journey from home search to a saved bag at ${width}px`, async () => {
  const phone = await browser.newContext({viewport: {width, height: 844}, isMobile: true, hasTouch: true});
  await phone.route('**/*', routeFixture);
  const mobile = await phone.newPage();
  mobile.on('pageerror', error => errors.push(error.message));
  async function capture(stage) {
    const size = await mobile.evaluate(() => ({
      client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
    }));
    assert.equal(size.client, width, stage);
    assert.ok(size.scroll <= width + 1, `${stage} overflows to ${size.scroll}px at ${width}px`);
    await mobile.screenshot({path: path.join(output, `journey-${width}-${stage}.png`)});
  }
  const productName = 'Review Pouch 1';
  async function verifyBag() {
    const main = mobile.getByRole('main');
    await main.getByRole('heading', {name: 'Your bag', exact: true}).waitFor();
    await main.getByRole('link', {name: productName, exact: true}).waitFor();
    await main.getByText('1 item', {exact: true}).waitFor();
    const option = main.getByLabel('Change variant option');
    await option.waitFor();
    assert.equal(await option.inputValue(), variants[2].id);
    assert.equal((await option.locator('option:checked').innerText()).trim(), 'Red / S');
    const itemList = main.getByRole('heading', {name: 'Your bag', exact: true}).locator('../..');
    await itemList.getByText('$42.00', {exact: true}).waitFor();
    await itemList.getByText('1', {exact: true}).waitFor();
  }
  try {
    await mobile.goto('http://localhost:3021/');
    const shelf = mobile.locator('section[id^="shelf-"]').first();
    await shelf.getByRole('link', { name: productName, exact: true }).waitFor();
    await capture('home');
    const hearts = shelf.getByRole('button', {name: 'Save to wishlist'});
    const heart = hearts.first();
    const nextHeart = await hearts.nth(1).boundingBox();
    assert.ok(nextHeart && nextHeart.x + nextHeart.width + 8 <= width - 16, 'both touch targets fit the shelf');
    await heart.tap();
    await shelf.getByRole('button', {name: 'Remove from wishlist'}).tap();
    await heart.waitFor();
    assert.equal(new URL(mobile.url()).pathname, '/');
    const search = mobile.getByRole('combobox', {name: 'Search products'});
    await search.tap();
    await search.fill('pouch');
    const suggestion = mobile.getByRole('option', {name: productName, exact: true});
    await suggestion.waitFor();
    await capture('search');
    await suggestion.tap();
    await mobile.waitForURL('**/us/product/qa-pouch-1');
    await mobile.getByRole('button', {name: 'Red', exact: true}).tap();
    const selection = mobile.locator('[data-market-variant="103"]');
    await selection.getByText('$42.00', {exact: true}).first().waitFor();
    const add = selection.getByRole('button', {name: 'Add to Cart', exact: true});
    await add.tap({trial: true});
    await capture('selection');
    await add.tap();
    const drawer = mobile.getByRole('dialog', {name: 'Shopping Cart Drawer'});
    const title = drawer.getByRole('link', {name: productName, exact: true});
    await title.waitFor();
    assert.ok(await title.evaluate(link => link.scrollWidth <= link.clientWidth + 1), 'Drawer clips the product name');
    await drawer.getByText('Red / S', {exact: true}).waitFor();
    await capture('drawer');
    await drawer.getByRole('link', {name: 'View Cart'}).tap();
    await mobile.waitForURL('**/cart');
    await verifyBag();
    await capture('bag');
    await mobile.reload();
    await verifyBag();
  } catch (error) {
    await mobile.screenshot({path: path.join(output, `journey-${width}-failure.png`)});
    throw error;
  } finally {
    await phone.close();
  }
 });
}
await check('Failed callback explains retry without exposing provider details',async()=>{
 await goto('/auth/callback?error=access_denied&error_description=private-provider-details');
 await page.waitForURL('**/account/login?error=auth_failed');
 await page.getByRole('alert').filter({hasText:'couldn’t complete your sign-in'}).waitFor();
 assert.equal(await page.getByText('private-provider-details',{exact:false}).count(),0);
 await page.getByText('To find an order, sign in with the same email you used at checkout.',{exact:true}).waitFor();
 assert.doesNotMatch(await page.locator('main').innerText(), /coupon|voucher/i);
});
await check('Google initiation failure is visible and email sign-in remains available',async()=>{
 await page.evaluate(()=>{window.restoreAuthDigest=crypto.subtle.digest.bind(crypto.subtle);crypto.subtle.digest=async()=>{throw new Error('Fixture crypto unavailable');};});
 await page.getByRole('button',{name:'Continue with Google',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'couldn’t connect to Google sign-in'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Continue with Google',exact:true}).isEnabled(),true);
 await page.evaluate(()=>{crypto.subtle.digest=window.restoreAuthDigest;delete window.restoreAuthDigest;});
 authMode='email-failure';
 await page.getByLabel('Email Address',{exact:true}).fill('buyer-fixture@example.com');
 await page.getByRole('button',{name:'Yes, Send My Access Link! ✉️',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Please wait before trying again.'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Yes, Send My Access Link! ✉️',exact:true}).isEnabled(),true);
 authMode='success';
 await page.getByRole('button',{name:'Yes, Send My Access Link! ✉️',exact:true}).click();
 await page.getByRole('heading',{name:'Check Your Email',exact:true}).waitFor();
 assert.equal(emailAttempts,2);
});
await check('Guest tracking link opens sign-in rather than claiming to send email',async()=>{
 await goto('/order-lookup');
 await page.getByRole('link',{name:'Sign in to track your order →',exact:true}).click();
 await page.waitForURL('**/account/login');
 assert.equal(emailAttempts,2);
});
await check('Korean seller identity and policy copy agree on mobile and desktop',async()=>{
 for(const width of [320,390,1280]){
  await page.setViewportSize({width,height:900});
  for(const route of ['/','/policies/terms','/policies/privacy','/policies/returns','/policies/shipping']){
   await goto(route);
   const footer=page.locator('footer');
   assert.match(await footer.innerText(),/Marketory \(마켓토리\)/);
   assert.match(await footer.innerText(),/South Korea/);
   assert.doesNotMatch(await page.locator('body').innerText(),/Blank Palette LLC|Sheridan|Wyoming|Shopify Payments|Pre-Cleared/);
   const sizes=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(sizes.scroll<=sizes.client+1,JSON.stringify({route,width,...sizes}));
   if(route==='/policies/returns'){
    await page.getByRole('heading',{name:/30-Day Safe Delivery & Damage Protection/}).waitFor();
    await page.getByText('Refund timing depends on your payment provider and bank.',{exact:true}).first().waitFor();
   }
  }
  await page.screenshot({path:path.join(output,`seller-shipping-${width}.png`),fullPage:true});
 }
 await page.setViewportSize({width:390,height:844});
 await goto('/faq');
 await page.getByRole('button',{name:'Do I have to pay customs duties or import taxes?',exact:false}).click();
 await page.getByText('Free shipping does not mean that import charges are waived.',{exact:false}).waitFor();
 assert.doesNotMatch(await page.locator('main').innerText(),/duty-free|zero surprise customs fees/);
});
const mobileNav = page.getByRole('navigation', { name: 'Mobile Navigation Bar' });
await check('Direct and refreshed product links reserve the mobile footer for purchasing in every active market', async () => {
  const product = '/product/qa-pouch-1';
  for (const prefix of ['', '/de', '/nl', '/se', '/us']) {
    const url = 'http://localhost:3021' + prefix + product;
    for (const visit of [() => page.goto(url), () => page.reload()]) {
      const response = await visit();
      assert.equal(response.status(), 200, url);
      assert.doesNotMatch(await response.text(), /<nav\b[^>]*\bid="mobile-bottom-nav"/);
      await page.getByRole('heading', { name: 'Review Pouch 1', exact: true }).first().waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('#mobile-bottom-nav').count(), 0, url);
      const shipping = await page.locator('#shipping-policies-content').innerText();
      assert.match(shipping, /Preparation time varies by item/);
      assert.doesNotMatch(shipping, /Order today to get by|end-to-end barcode/i);
      if (prefix) {
        assert.match(shipping, prefix === '/us'
          ? /7–14 business days after dispatch/
          : /Transit time depends on your destination/, url);
      }
    }
  }
  assert.deepEqual(errors, []);
});
await check('Going back to the collection restores the active mobile Shop tab', async () => {
  await goto('/collections');
  const shopTab = mobileNav.getByRole('link', { name: 'Shop', current: 'location' });
  await shopTab.waitFor();
  await page.locator('main a[href="/us/product/qa-pouch-1"]').first().click();
  await page.waitForURL('**/us/product/qa-pouch-1');
  await mobileNav.waitFor({ state: 'detached' });
  await page.goBack();
  await page.waitForURL('**/collections');
  await shopTab.waitFor();
});
await check('Home, wishlist and mobile product layout',async()=>{
 await goto('/'); await page.getByRole('heading',{level:1}).waitFor();
 await mobileNav.getByRole('link', { name: 'Home', current: 'location' }).waitFor();
 await goto('/product/qa-pouch-1'); await page.getByRole('button',{name:'Save to wishlist',exact:true}).first().click();
 await goto('/product/qa-pouch-65'); await page.getByRole('button',{name:'Save to wishlist',exact:true}).first().click();
 await goto('/wishlist'); await page.getByRole('link',{name:'Review Pouch 65',exact:true}).waitFor();
 await goto('/product/qa-pouch-1');
 for(const width of [320,390,430,768,1440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(500);const overflow=await page.evaluate(()=>({width:innerWidth, scroll:document.documentElement.scrollWidth, offenders:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right}))}));assert.ok(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));await page.screenshot({path:path.join(output,`product-${width}.png`),fullPage:true});}
 await page.setViewportSize({width:390,height:844});
});
await check('Shop all pagination reaches product 65',async()=>{await goto('/collections');assert.equal(await page.locator('main h3').count(),48);await page.getByRole('link',{name:'Next products →'}).click();await page.getByRole('heading',{name:'Review Pouch 65',exact:true}).waitFor();assert.equal(await page.locator('main h3').count(),17);});
await check('Collection pagination and group category links',async()=>{await goto('/collections/bags-pouches');await page.getByRole('link',{name:'Next products →'}).click();await page.getByRole('heading',{name:'Review Pouch 65',exact:true}).waitFor();await goto('/collections/wear');await page.getByRole('navigation',{name:'Product categories'}).getByRole('link',{name:'Bags & Pouches'}).waitFor();});
await check('Search results, next page and empty result',async()=>{await goto('/search?q=pouch');await page.getByRole('link',{name:'Next results →'}).click();await page.getByRole('heading',{name:'Review Pouch 25',exact:true}).waitFor();await goto('/search?q=missing');await page.getByRole('heading',{name:'No matching products'}).waitFor();});
await check('Header product suggestions support mobile, desktop, keyboard and full search', async () => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({width, height: 844});
    await goto('/');
    const input = page.getByRole('combobox', {name: 'Search products'});
    const list = page.getByRole('listbox', {name: 'Product suggestions'});
    await input.fill('p');
    await page.waitForTimeout(300);
    assert.equal(await list.count(), 0);
    await input.fill('po');
    await list.waitFor();
    assert.equal(await list.getByRole('option').count(), 4);
    assert.equal(await list.locator('img').count(), 3);
    assert.doesNotMatch(await list.innerText(), /USD|\$/);
    if (width === 390) {
      await input.press('ArrowDown');
      await input.press('Enter');
    } else {
      await list.getByRole('option', {name: 'Review Pouch 1', exact: true}).click();
    }
    await page.waitForURL('**/us/product/qa-pouch-1');
    await input.fill('Review Pouch 65');
    await list.getByRole('option', {name: 'Review Pouch 65', exact: true}).waitFor();
    await input.press('Escape');
    assert.equal(await list.count(), 0);
    await input.press('Enter');
    await page.waitForURL('**/search?q=Review%20Pouch%2065');
    await page.getByText('1 result for “Review Pouch 65”').waitFor();
  }
  await page.setViewportSize({width:390, height:844});
});
await check('Unavailable option combination never adds first variant',async()=>{await goto('/product/qa-pouch-1');await page.getByRole('button',{name:'M',exact:true}).click();await page.getByRole('button',{name:'Red',exact:true}).click();await page.getByText('This option combination is unavailable.',{exact:false}).waitFor();assert.equal(await page.getByText(/^Product code /).count(),0);assert.equal(await page.locator('#buy-now-button').count(),0);});
await check('Available option add respects stock and stores selected price',async()=>{await page.getByRole('button',{name:'S',exact:true}).click();await page.getByText('Product code QA-103',{exact:true}).waitFor();const add=page.locator('#buy-now-button');await add.waitFor();await page.waitForFunction(()=>!document.querySelector('#buy-now-button').disabled);await add.click();await page.getByRole('dialog').waitFor();assert.equal((await cart())[0].variantId,variants[2].id);assert.equal((await cart())[0].price,'42');assert.equal((await cart())[0].quantity,1);await page.keyboard.press('Escape');});
await check('Sold-out variant cannot be added',async()=>{await page.getByRole('button',{name:'Green',exact:true}).click();await page.getByText('Product code QA-104',{exact:true}).waitFor();assert.equal(await page.getByText('Product code QA-103',{exact:true}).count(),0);await page.waitForFunction(()=>document.querySelector('#buy-now-button')?.textContent.includes('Sold Out'));assert.equal(await page.locator('#buy-now-button').isDisabled(),true);});
await check('Changing options preserves quantity until the buyer reduces it, including after a reload',async()=>{
  await goto('/cart');
  assert.equal(await mobileNav.count(),0);
  const select=page.getByLabel('Change variant option');
  await select.waitFor();
  await select.selectOption(variants[0].id);
  await page.waitForFunction(id => JSON.parse(localStorage.getItem('blank-seoul-cart'))[0].variantId === id,variants[0].id);
  const increase=page.getByRole('button',{name:'Increase quantity',exact:true});
  await increase.click();
  assert.equal((await cart())[0].quantity,2);
  await select.selectOption(variants[2].id);
  await page.getByText('Your original option was kept.').waitFor();
  assert.equal((await cart())[0].quantity,2);
  assert.equal((await cart())[0].variantId, variants[0].id);
  await page.getByRole('button',{name:'Decrease quantity',exact:true}).click();
  await select.selectOption(variants[2].id);
  await page.waitForFunction(id => JSON.parse(localStorage.getItem('blank-seoul-cart'))[0].variantId === id,variants[2].id);
  assert.equal((await cart())[0].quantity,1);
  assert.equal(await increase.isDisabled(),true);
  await page.reload();
  await page.getByRole('heading',{name:'Your bag',exact:true}).waitFor();
  assert.equal(Number((await cart())[0].price),42);
});
await check('Cart fits phone, tablet and desktop widths with one checkout action on phones', async () => {
  for (const width of [320, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const size = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    assert.ok(size.scroll <= size.client + 1, JSON.stringify({ width, ...size }));
    await page.getByText('Any taxes or duties we collect are shown at checkout.', { exact: true }).waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(), /Taxes and shipping included|Pre-Cleared Customs/);
    if (width < 640) {
      const option = page.getByRole('combobox', { name: 'Change variant option' });
      assert.equal((await option.locator('option:checked').innerText()).trim(), 'Red / S');
      assert.ok((await option.boundingBox()).height >= 44);
      assert.equal(await page.getByText('Review Cart', { exact: true }).isVisible(), false);
      assert.equal(await page.getByRole('button', { name: /checkout/i }).count(), 1);
    }
    await page.screenshot({ path: path.join(output, `cart-${width}.png`), fullPage: true });
  }
});
await check('Checkout failure retains cart, duplicate clicks create one request',async()=>{await page.setViewportSize({width:390,height:844});const button=page.getByRole('button',{name:'Checkout →',exact:true});await button.evaluate(b=>{b.click();b.click();});await page.getByRole('alert').filter({hasText:'connect to checkout'}).first().waitFor();assert.equal(checkoutCalls,1);assert.equal((await cart()).length,1);assert.equal(await button.isEnabled(),true);});
await check('Partial checkout adjustment keeps requested local quantities',async()=>{
 await page.getByLabel('Change variant option').selectOption(variants[0].id);
 await page.getByRole('button',{name:'Increase quantity',exact:true}).click();
 checkoutMode='partial';await page.getByRole('button',{name:'Checkout →',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Availability has changed'}).first().waitFor();
 assert.equal((await cart())[0].quantity,2);
});
await check('Shopify warnings preserve local cart',async()=>{checkoutMode='warning';await page.getByRole('button',{name:'Checkout →',exact:true}).click();await page.getByRole('alert').filter({hasText:'Requested quantity'}).first().waitFor();assert.equal((await cart()).length,1);});
await check('The header destination stays beside the account across screen sizes', async () => {
  await goto('/');
  const header = page.locator('#site-header');
  const selector = header.getByRole('button', { name: 'Ship to: United States', exact: true });
  assert.doesNotMatch(await header.innerText(), /Free shipping on all orders/i);
  for (const width of [320, 360, 390, 400, 480, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const label = (await selector.innerText()).replace(/\s+/g, ' ').trim();
    assert.equal(label, width < 1024 ? '🇺🇸 US' : 'Ship to: 🇺🇸 United States');
    const [logo, ship, account, bag] = await Promise.all([
      header.locator('#header-logo'), selector, header.getByRole('link', { name: /^(Sign in|My Account)$/i }), header.locator('#cart-button'),
    ].map(element => element.boundingBox()));
    assert.ok(logo.x + logo.width <= ship.x && ship.x + ship.width <= account.x + 1 && bag.x + bag.width <= width, JSON.stringify({ width, logo, ship, account, bag }));
    assert.ok(Math.abs((ship.y + ship.height / 2) - (account.y + account.height / 2)) < 2);
    if (width === 1440) {
      const search = await header.getByRole('combobox', { name: 'Search products' }).boundingBox();
      assert.equal(search.width, 600);
      assert.ok(ship.x - (search.x + search.width) > search.x - (logo.x + logo.width));
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
});
await check('Desktop destinations open below their trigger and mobile destinations open as a bottom sheet', async () => {
  const trigger = page.getByRole('button', { name: 'Ship to: United States' });
  const panel = page.getByRole('dialog', { name: 'Ship to' });
  for (const width of [768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await trigger.click();
    await panel.waitFor();
    const anchor = await trigger.boundingBox();
    const box = await panel.boundingBox();
    assert.ok(box.y >= anchor.y + anchor.height && box.y - anchor.y - anchor.height <= 8);
    assert.ok(Math.abs(box.x + box.width - anchor.x - anchor.width) <= 1);
    assert.equal(await page.locator('dialog:modal').count(), 0);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    assert.ok(await trigger.evaluate(element => document.activeElement === element));
    await trigger.click();
    await page.getByRole('combobox', { name: 'Search products' }).click();
    await panel.waitFor({ state: 'detached' });
  }
  await trigger.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.waitFor({ state: 'detached' });
  await trigger.click();
  const sheet = page.locator('dialog:modal section');
  await sheet.waitFor();
  const bounds = await sheet.boundingBox();
  assert.ok(Math.abs(bounds.y + bounds.height - 844) <= 1);
  await sheet.getByRole('button', { name: 'Close shipping destinations' }).click();
  await panel.waitFor({ state: 'detached' });
});
await check('Preparing destinations stay out of the customer selector', async () => {
 await goto('/product/qa-pouch-1');
 await page.getByRole('button',{name:/Ship to:/}).click();
 const chooser = page.getByRole('dialog',{name:'Ship to'});
 await chooser.getByRole('button',{name:/United States/}).waitFor();
 assert.equal(await chooser.getByRole('button',{name:/France/}).count(), 0);
 await page.keyboard.press('Escape');
});
await check('Switching destination keeps the selected product option and displays its destination price', async () => {
 await goto('/product/qa-pouch-1?variant=102');
 const selection = page.locator('[data-market-variant="102"]');
 for (const [destination, code, price] of [['Germany', 'de', '$50.00'], ['United States', 'us', '$40.00']]) {
   await selection.waitFor();
   await page.getByRole('button', {name:/Ship to:/}).click();
   await page.getByRole('dialog', {name:'Ship to'}).getByRole('button', {name:destination, exact:true}).click();
   await page.waitForURL('**/' + code + '/product/qa-pouch-1?variant=102');
   await selection.getByText(price, {exact:true}).first().waitFor();
   assert.equal(await mobileNav.count(), 0);
 }
});
await check('An unavailable checkout quote keeps the line and prevents checkout', async () => {
 await goto('/cart');
 await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Checkout →' && !button.disabled));
 const calls = checkoutCalls;
 quoteIssue = 'Unavailable for this destination.';
 const button = page.getByRole('button',{name:'Checkout →',exact:true});
 await button.click();
 await page.getByText(quoteIssue,{exact:true}).first().waitFor();
 assert.equal(await button.isDisabled(), true);
 assert.equal(await page.getByRole('main').getByText(/^\$\d+/).count(), 0);
 assert.equal((await cart()).length, 1);
 assert.equal(checkoutCalls, calls);
 quoteIssue = null;
 await page.getByRole('button',{name:'Check again'}).click();
});
await check('A checkout price change updates the same line and requires another click', async () => {
 priceOverride = '29.00';
 await goto('/cart');
 await page.waitForFunction(() => Number(JSON.parse(localStorage.getItem('blank-seoul-cart'))[0].price) === 29);
 const before = (await cart())[0];
 const calls = checkoutCalls;
 priceOverride = '32.00';
 await page.getByRole('button',{name:'Checkout →',exact:true}).click();
 await page.getByText('Price updated from $29.00 to $32.00.',{exact:true}).first().waitFor();
 assert.equal(checkoutCalls, calls);
 assert.deepEqual((await cart())[0], {...before, price:'32.00'});
});
await check('An edit after cart creation starts prevents a stale redirect and preserves the newer bag', async () => {
  checkoutMode = 'success';
  const before = await cart();
  const updated = [{ ...before[0], quantity: before[0].quantity === 1 ? 2 : 1 }];
  const create = page.waitForRequest(r => r.url().includes('graphql.json') && r.postData()?.includes('CartCreate'));
  await page.getByRole('button', { name: 'Checkout →', exact: true }).click();
  await create;
  await page.evaluate(value => {
    localStorage.setItem('blank-seoul-cart', JSON.stringify(value));
    window.dispatchEvent(new Event('storage'));
  }, updated);
  await page.getByRole('alert').filter({ hasText: 'Your bag changed' }).first().waitFor();
  assert.deepEqual(await cart(), updated);
  assert.equal(await page.evaluate(() => localStorage.getItem('blank-seoul-checkout-backup')), null);
  assert.equal(new URL(page.url()).pathname, '/cart');
});
await check('Accepted checkout redirects and back navigation restores bag',async()=>{checkoutMode='success';await page.getByRole('button',{name:'Checkout →',exact:true}).click();await page.waitForURL('https://checkout.example.com/c/qa');await page.goBack();await page.getByRole('button',{name:'Restore My Cart'}).click();await page.getByRole('heading',{name:'Your bag',exact:true}).waitFor();assert.equal((await cart()).length,1);});
await check('Removing the last item shows the empty cart and a link to all products', async () => {
  await page.getByRole('button', { name: 'Remove item', exact: true }).click();
  assert.equal((await cart()).length, 0);
  await page.getByRole('heading', { name: 'Your cart is empty' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Shop all products →', exact: true }).getAttribute('href'), '/collections');
});
await check('Account details ignore another account cache and recover after an order API failure',async()=>{
 const token=Buffer.from(JSON.stringify(accountSession)).toString('base64url');
 await context.addCookies([{name:'sb-zijvqethklunvydtqmak-auth-token',value:'base64-'+token,domain:'localhost',path:'/'}]);
 await page.evaluate(()=>localStorage.setItem('orders_other@example.com',JSON.stringify({orders:[{id:'gid://shopify/Order/999',name:'#PRIVATE-OTHER'}],timestamp:Date.now()})));
 await goto('/account/orders/'+encodeURIComponent('gid://shopify/Order/999'));
 await page.getByText('Order not found',{exact:true}).waitFor();
 assert.equal(await page.getByText('#PRIVATE-OTHER',{exact:false}).count(),0);
 assert.equal(await page.evaluate(()=>localStorage.getItem('orders_other@example.com')),null);
 ordersMode='fail';await goto('/account');await page.getByRole('alert').filter({hasText:'Could not load'}).waitFor();
 ordersMode='success';await page.getByRole('button',{name:'Try again',exact:true}).click();
 await page.getByText('#QA-123',{exact:false}).first().waitFor();
 await page.screenshot({path:path.join(output,'account-390.png'),fullPage:true});
 assert.doesNotMatch(await page.locator('main').innerText(), /coupon|voucher/i);
 await goto('/account/orders/'+encodeURIComponent(accountOrder.id));
 await page.getByRole('heading',{name:'Order #QA-123'}).waitFor();
 await page.screenshot({path:path.join(output,'order-detail-390.png'),fullPage:true});
});
await checkNewsletter({ check, page, goto, accountUser, accountOrder });
await checkOrderReview({ check, page, goto });
await checkCheckoutIntegrity({ check, browser, routeFixture, accountSession, variants, errors, output });
await check('Order list and details distinguish payment, cancellation, and shipping', async () => {
 const original = {...accountOrder};
 const detail = '/account/orders/' + encodeURIComponent(accountOrder.id);
 try {
  for (const [financialStatus, cancelled, pending, label] of [
   ['PAID', false, false, null],
   ['PAID', false, true, 'Cancellation pending'],
   ['PARTIALLY_REFUNDED', false, false, 'Partially refunded'],
   ['VOIDED', false, false, 'Payment voided'],
   ['REFUNDED', false, false, 'Refunded'],
   ['REFUNDED', false, true, 'Cancellation pending'],
   ['REFUNDED', true, true, 'Cancelled'],
   ['PAID', true, false, 'Cancelled'],
   ['VOIDED', true, false, 'Cancelled'],
  ]) {
   Object.assign(accountOrder, {financialStatus, cancelledAt: cancelled ? original.processedAt : null,
    cancellationPending: pending, cancelUntil: new Date(Date.now()+3600000).toISOString()});
   for (const path of ['/account', detail]) {
    await goto(path);
    await page.getByText('Order #QA-123', {exact:true}).first().waitFor();
    const notice = page.getByRole('status').filter({has:page.locator('strong')});
    if (label) {
     await notice.getByText(label, {exact:true}).waitFor();
     assert.equal(await notice.count(), 1);
     assert.equal(await notice.getByText('Your refund has not been confirmed.', {exact:false}).count(),
      cancelled && financialStatus === 'PAID' ? 1 : 0);
    } else {
     assert.equal(await notice.count(), 0);
    }
    const shippingActive = !cancelled && !['VOIDED', 'REFUNDED'].includes(financialStatus);
    if (path === '/account') {
     assert.deepEqual(await page.getByText(/^\d+ active orders?$/).allTextContents(), shippingActive ? ['1 active order'] : [],
      `Active order count must agree with payment and cancellation state (${financialStatus})`);
    }
    assert.equal(await page.locator('[aria-current="step"]').count(), shippingActive ? 1 : 0,
     `${path} must only show delivery progress for active purchases (${financialStatus})`);
    if (path === detail) {
     assert.equal(await page.getByRole('button',{name:'Changed your mind? Cancel this order'}).count(), label ? 0 : 1);
     assert.equal(await page.getByRole('heading',{name:'Items',exact:true}).count(), cancelled ? 0 : 1);
    }
   }
  }
  Object.assign(accountOrder, { financialStatus: 'PAID', fulfillmentStatus: 'FULFILLED', cancelledAt: null, cancellationPending: false });
  await goto('/account');
  await page.getByText('Order #QA-123', {exact:true}).first().waitFor();
  assert.equal(await page.getByText(/^\d+ active orders?$/).count(), 0, 'Fulfilled orders stay in history only');
 } finally {
  Object.assign(accountOrder, original);
  delete accountOrder.cancelUntil;
  delete accountOrder.cancellationPending;
 }
});
await check('Account counts active orders separately from all orders on record', async () => {
 const orders = [
  {},
  {financialStatus: 'PARTIALLY_REFUNDED', fulfillmentStatus: 'PARTIALLY_FULFILLED'},
  {financialStatus: 'VOIDED'},
  {financialStatus: 'REFUNDED'},
  {cancelledAt: accountOrder.processedAt},
  {fulfillmentStatus: 'FULFILLED'},
 ].map((state, i) => ({...accountOrder, ...state, id: 'gid://shopify/Order/' + (500+i), name: '#QA-' + (500+i)}));
 const mixedOrders = route => route.fulfill({json: {orders, isSubscribed: false}});
 await page.route('**/api/orders', mixedOrders);
 try {
  await goto('/account');
  await page.getByText('6 orders on record', {exact: true}).waitFor();
  assert.deepEqual(await page.getByText(/^\d+ active orders?$/).allTextContents(), ['2 active orders']);
 } finally {
  await page.unroute('**/api/orders', mixedOrders);
 }
});
await check('Cancellation follows the frozen order deadline and keeps an unconfirmed refund pending',async()=>{
 const detail='/account/orders/'+encodeURIComponent(accountOrder.id);
 accountOrder.cancelUntil=new Date(Date.now()+3600000).toISOString();
 policyHours=0;
 let cancelCalls=0;
 const cancelRequest=route=>{
  cancelCalls++;
  return route.fulfill({status:202,json:{success:false,status:'review_required'}});
 };
 await context.route('**/api/cancel-order',cancelRequest);
 try {
  await goto('/policies/returns');
  await page.getByText('Check your order page for available cancellation options or contact support.').waitFor();
  accountOrder.cancellationCheckUnavailable=true;
  await goto(detail);
  await page.getByText('We couldn’t check your cancellation options.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Changed your mind? Cancel this order'}).count(),0);
  delete accountOrder.cancellationCheckUnavailable;
  await page.getByRole('button',{name:'Refresh order status'}).click();
  const cancel = page.getByRole('button', {name:'Changed your mind? Cancel this order'});
  await cancel.waitFor();
  assert.ok((await cancel.boundingBox()).height >= 44);
  await cancel.click();
  const confirmation = page.getByRole('dialog', {name:/Cancel Order/});
  await confirmation.getByRole('textbox', {name:/Reason for cancellation/}).fill('Changed my mind');
  await page.keyboard.press('Escape');
  await confirmation.waitFor({state:'detached'});
  assert.equal(cancelCalls, 0);
  assert.ok(await cancel.evaluate(button => document.activeElement === button));
  await cancel.click();
  await confirmation.getByRole('button',{name:'Yes, Cancel'}).click();
  await page.getByRole('status').filter({hasText:'awaiting confirmation'}).waitFor();
  assert.equal(await page.getByText('Order has been cancelled and refunded.',{exact:false}).count(),0);
  accountOrder.cancellationPending=true;
  accountOrder.cancelUntil=new Date(Date.now()-1000).toISOString();
  await page.getByRole('button',{name:'Refresh order status'}).click();
  await page.getByRole('status').filter({hasText:'awaiting confirmation'}).waitFor();
  assert.equal(cancelCalls,1);
  delete accountOrder.cancellationPending;
  await goto(detail);
  await page.getByText('Contact customer support',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Changed your mind? Cancel this order'}).count(),0);
 } finally {
  delete accountOrder.cancellationPending;
  delete accountOrder.cancellationCheckUnavailable;
  delete accountOrder.cancelUntil;
  policyHours=3;
  await context.unroute('**/api/cancel-order',cancelRequest);
 }
});
await check('Resuming an expired cancellation or losing the reply never confirms or resends it',async()=>{
 const detail='/account/orders/'+encodeURIComponent(accountOrder.id);
 accountOrder.cancelUntil=new Date(Date.now()+3600000).toISOString();
 const cancel = page.getByRole('button', {name:'Changed your mind? Cancel this order'});
 const dialog = page.getByRole('dialog', { name: /Cancel Order/ });
 const refresh = page.getByRole('button', {name:'Refresh order status'});
 let calls = 0;
 const request=route=>{
  calls++;
  if (calls === 1) return route.abort('failed');
  if (calls === 2) return route.fulfill({json:{success:'false'}});
  if (calls === 3) return route.fulfill({json:{success:true,refundAmount:'33.00',refundCurrency:'invalid'}});
  return route.fulfill({json:{success:true,refundAmount:'33.00',refundCurrency:'USD'}});
 };
 await context.route('**/api/cancel-order',request);
 try {
  await goto(detail);
  await cancel.click();
  await dialog.getByRole('textbox').fill('Still deciding');
  // Only this browser document simulates a backgrounded tab resuming after expiry.
  await page.evaluate(until=>{
   const original=Date.now;
   try {
    Date.now=()=>until+1000;
    document.dispatchEvent(new Event('visibilitychange'));
   } finally { Date.now=original; }
  },Date.parse(accountOrder.cancelUntil));
  await dialog.waitFor({state:'detached'});
  await page.getByRole('alert').filter({hasText:'window has closed'}).waitFor();
  assert.equal(calls,0);
  for(let i=1;i<=4;i++){
   await refresh.click();
   await cancel.click();
   await dialog.getByRole('button',{name:'Yes, Cancel'}).click();
   if(i<4) {
    await page.getByRole('alert').filter({hasText:'could not confirm'}).waitFor();
    assert.equal(await cancel.count(),0);
    assert.equal(await page.getByText('Cancelled',{exact:true}).count(),0);
   } else {
    await page.getByRole('status').filter({hasText:'Cancelled'}).getByText(/USD\s+33\.00/).waitFor();
   }
   assert.equal(calls,i);
  }
 } finally {
  delete accountOrder.cancelUntil;
  await context.unroute('**/api/cancel-order',request);
 }
});
await check('Sign-out failure preserves the account and allows retry',async()=>{
 await goto('/account');
 await context.route('**/auth/v1/logout*',route=>route.fulfill({status:400,json:{message:'Fixture sign-out failure'}}));
 await page.getByRole('button',{name:'Sign Out',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Could not sign out'}).waitFor();
 await page.getByText('#QA-123',{exact:false}).first().waitFor();
 await context.route('**/auth/v1/logout*',route=>route.fulfill({status:204}));
 await page.getByRole('button',{name:'Sign Out',exact:true}).click();
 await page.waitForURL('**/account/login');
});
await check('Account switch discards a delayed previous order response and sign-out clears orders',async()=>{
 const cookieName='sb-zijvqethklunvydtqmak-auth-token';
 const setSession=async session=>context.addCookies([{name:cookieName,value:'base64-'+Buffer.from(JSON.stringify(session)).toString('base64url'),domain:'localhost',path:'/'}]);
 await setSession(accountSession);
 let releaseFirst,firstSeen;
 const captured=new Promise(resolve=>{firstSeen=resolve;});
 const release=new Promise(resolve=>{releaseFirst=resolve;});
 let requests=0;
 const handle=async route=>{
  requests++;
  if(requests===1){firstSeen();await release;await route.fulfill({json:{orders:[{...accountOrder,name:'#STALE-A'}],isSubscribed:false}}).catch(()=>{});return;}
  await route.fulfill({json:{orders:[{...accountOrder,id:'gid://shopify/Order/456',name:'#ONLY-B'}],isSubscribed:false}});
 };
 await context.route('**/api/orders',handle);
 try {
  await page.goto('http://localhost:3021/account',{waitUntil:'domcontentloaded'});
  await Promise.race([captured,new Promise((_,reject)=>setTimeout(()=>reject(Error('No delayed account request')),15000))]);
  activeAccountUser={...accountUser,id:'22222222-2222-4222-8222-222222222222',email:'buyer-b@example.invalid'};
  const sessionB={...accountSession,user:activeAccountUser};
  await setSession(sessionB);
  await page.evaluate(({name,session})=>{const channel=new BroadcastChannel(name);channel.postMessage({event:'SIGNED_IN',session});channel.close();},{name:cookieName,session:sessionB});
  await page.getByText('#ONLY-B',{exact:false}).first().waitFor();
  releaseFirst();await page.waitForTimeout(300);
  assert.equal(requests,2,'one order request for each account, including in development');
  assert.equal(await page.getByText('#STALE-A',{exact:false}).count(),0);
  assert.equal(await page.getByText('#QA-123',{exact:false}).count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('blank_seoul_storage_owner')),activeAccountUser.id);
  await page.getByRole('button',{name:'Sign Out',exact:true}).click();
  await page.waitForURL('**/account/login');
  assert.equal(await page.getByText('#ONLY-B',{exact:false}).count(),0);
 } finally {releaseFirst();activeAccountUser=accountUser;await context.unroute('**/api/orders',handle);}
});
}

try {
  if (parcelMode) {
    await checkParcelTracking({check,page,context,goto,output,setScenario});
    assert.equal(checkoutCalls,0);
  } else if (catalogMode) {
    await checkCatalogPerformance({ check, page, goto, callsFile, variants, setScenario });
    assert.equal(checkoutCalls, 0);
  } else if (previewMode) {
    await checkLaunchWaitlist({
      check, page, goto, variants, accountSession, setActiveAccount: user => { activeAccountUser = user; },
    });
    assert.equal(checkoutCalls, 0);
  } else {
    await checkLiveStore();
  }
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ passed: true, checks, errors, checkoutCalls }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true });
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ passed: false, checks, errors, error: String(error) }, null, 2));
  throw error;
} finally {
  await browser.close();
  stop();
  fs.closeSync(log);
}

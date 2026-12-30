import * as couponConfig from '../../lib/coupon-config.ts';
const { COUPON_DISCOUNT_LABEL } = couponConfig;
const rewardsOn = { ...couponConfig, COUPONS_ENABLED: true };
import { SHOPIFY_API_VERSION } from '../../lib/shopify/version.ts';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import crypto from 'node:crypto';import ts from 'typescript';
import { ARTIST_FOLLOW_STORAGE_KEY, prepareAccountStorage, WAITLIST_STORAGE_KEY, WISHLIST_STORAGE_KEY } from '../../lib/security/account-storage.ts';
import { aggregateArtistStatus, aggregateWmsStatus } from '../../lib/orders/status.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- The VM loads varying module exports for isolated route tests.
function load(file: string, stubs: Record<string, unknown> = {}, extras: Record<string, unknown> = {}): any {
  const mod = { exports: {} };const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module:mod,exports:mod.exports,URL,URLSearchParams,AbortSignal,setTimeout,process:{env:{NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN:'test.myshopify.com',SHOPIFY_CLIENT_ID:'test',SHOPIFY_CLIENT_SECRET:'test'}},console:{warn(){},error(){},log(){}},...extras,require:(name:string)=>{
      if (name === 'next/cache' && !(name in stubs)) return { unstable_cache: (fn: unknown) => fn };
      if (name === './version.ts' || name === '@/lib/shopify/version') return { SHOPIFY_API_VERSION };
    if(name in stubs)return stubs[name];if(name==='next/server')return {NextResponse:Response};if(name==='node:crypto')return crypto;
    if(name==='@/lib/errors')return {errorMessage:()=>''};
    if(name.startsWith('@/'))return load(name.slice(2)+'.ts',stubs,extras);
    if(name.startsWith('.'))return load(path.join(path.dirname(file),name)+'.ts',stubs,extras);
    throw new Error(name);
  }});return mod.exports;
}
const artists={'@/lib/artists':{getArtistSlug:(s:string)=>s.toLowerCase(),getArtistBySlug:()=>({})}};
const item=(id:number,vendor='maker',quantity=1)=>({node:{title:'Item',quantity,vendor,variantId:`gid://shopify/ProductVariant/${id}`,variant:null}});
const shipment=(id:number,quantity=1,status='success')=>({id,status,shipment_status:'in_transit',tracking_number:`T${id}`,tracking_company:'USPS',line_items:[{variant_id:id,quantity}]});
test('artist warehouse shipment is packaging, and least advanced row wins independent of row order',()=>{
  assert.equal(aggregateWmsStatus('UNFULFILLED',['shipped']),'packaging');
  assert.equal(aggregateArtistStatus(['received','pending']),'pending');assert.equal(aggregateArtistStatus(['pending','received']),'pending');
  assert.equal(aggregateWmsStatus('FULFILLED',['pending']),'shipped');
});
test('only order sellers with a matched profile get a link and the historical package key stays stable', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const profile = { slug: 'registered', avatar: '/registered.png' };
  const directory = { byVendor: new Map([['One', { profile }], ['Blank Seoul', { profile }]]) };
  const order = { orderId: '1', lineItems: [item(1, 'One'), item(2, 'One Dev'), item(3, '')] };
  const [registered, other, unnamed] = split({ ...order, directory });
  assert.equal(registered.profileSlug, profile.slug);
  assert.equal(registered.artistAvatar, profile.avatar);
  assert.equal(registered.vendorSlug, 'one');
  assert.equal(registered.packageId, '1-one');
  assert.equal(other.profileSlug, undefined);
  assert.equal(unnamed.vendor, 'Blank Seoul');
  assert.equal(unnamed.profileSlug, undefined);
  assert.equal(split({ ...order, directory: null })[0].profileSlug, undefined);
});

test('maker groups require actual full shipment and never borrow another maker tracking',()=>{
  const {splitOrderIntoVendorPackages:split}=load('lib/shopify/order-utils.ts',artists);
  const base={orderId:'1',lineItems:[item(1,'one'),item(2,'two')],artistStatusMap:{one:'shipped',two:'pending'},orderFulfillmentStatus:'PARTIALLY_FULFILLED',fulfillments:[shipment(1)],orderTracking:{number:'T1'}};
  let groups=split(base);assert.equal(groups[0].wmsStatus,'shipped');assert.equal(groups[1].wmsStatus,'placed');assert.equal(groups[1].tracking,null);
  groups=split({...base,lineItems:[item(1,'one',2)]});assert.equal(groups[0].wmsStatus,'packaging');assert.equal(groups[0].tracking,null);
  groups=split({...base,fulfillments:[shipment(1,1,'cancelled')]});assert.equal(groups[0].wmsStatus,'packaging');
  groups=split({...base,fulfillments:[{...shipment(1),shipment_status:'delivered'}]});assert.equal(groups[0].wmsStatus,'shipped');assert.equal(groups[1].wmsStatus,'placed');
});
test('partial, separate and combined dispatch assign tracking to the fulfilled maker lines', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const a = shipment(1);
  const b = shipment(2);
  // Even two order lines with the same variant must follow their own fulfillment line IDs.
  const lineItems = [{ ...item(1, 'A'), lineItemId: 101 }, { ...item(1, 'B'), lineItemId: 102 }];
  const lineA = { id: 101, variant_id: 1, quantity: 1 };
  const lineB = { id: 102, variant_id: 1, quantity: 1 };
  const first = { ...a, line_items: [lineA] };
  const second = { ...b, line_items: [lineB] };
  const base = { orderId: '1', lineItems, orderTracking: { number: 'T1' }, artistStatusMap: { b: 'pending' } };
  for (const orderWmsStatus of ['shipped', 'delivered']) {
    const [sent, waiting] = split({ ...base, orderWmsStatus, orderFulfillmentStatus: 'PARTIALLY_FULFILLED', fulfillments: [first] });
    assert.equal(sent.wmsStatus, 'shipped');
    assert.equal(sent.tracking.number, 'T1');
    assert.equal(waiting.wmsStatus, 'placed');
    assert.equal(waiting.tracking, null);
  }
  const separate = split({ ...base, fulfillments: [second, first] });
  assert.equal(separate[0].tracking.number, 'T1');
  assert.equal(separate[1].tracking.number, 'T2');
  const combined = split({ ...base, fulfillments: [{ ...first, line_items: [lineA, lineB] }] });
  assert.equal(combined[0].tracking.number, 'T1');
  assert.equal(combined[1].tracking.number, 'T1');
  const noNumber = split({ ...base, orderWmsStatus: 'shipped', fulfillments: [first, { ...second, tracking_number: null }] });
  assert.equal(noNumber[1].wmsStatus, 'shipped');
  assert.equal(noNumber[1].tracking, null);
});

test('a refunded sibling cannot lend its tracking to a remaining line of the same variant', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const removed = { ...item(7), lineItemId: 101, remainingUnits: 0 };
  const active = { ...item(7), lineItemId: 102 };
  for (const lineItems of [[removed,active], [active,removed], [removed,item(7)]]) {
    const read = (line: object) => split({ orderId:'1', lineItems, fulfillments:[{
      ...shipment(7), line_items:[{ variant_id:7, quantity:1, ...line }],
    }] })[0];
    for (const line of [{}, {id:101}, {id:0}, {id:102, variant_id:8}, {id:102, quantity:0.5},
      {id:102, admin_graphql_api_id:'gid://shopify/LineItem/101'}]) {
      assert.equal(read(line).tracking, null);
      assert.equal(read(line).remainingQuantity, 1);
    }
    if (lineItems.includes(active)) assert.equal(read({id:102}).tracking.number,'T7');
  }
});

test('a legacy variant fallback cannot double-count a repeated shipment line', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const base = { orderId: '1', lineItems: [item(7, 'Maker', 2)] };
  const line = { variant_id: 7, quantity: 1 };
  const a = { ...line, id: 71 };
  const b = { ...line, id: 72 };
  const read = (lines: object[]) => split({
    ...base, fulfillments: [{ ...shipment(7), line_items: lines }],
  })[0];
  for (const lines of [[line, line], [a, line], [line, a], [a, a], [a, b],
    [{ ...line, quantity: 3 }], [{ ...a, variant_id: 0 }]]) {
    const result = read(lines);
    assert.equal(result.tracking, null);
    assert.equal(result.shipments.length, 0);
    assert.equal(result.remainingQuantity, 2);
  }
  assert.equal(read([{ ...line, quantity: 2 }]).tracking.number, 'T7');
  const next = { ...shipment(8), line_items: [line] };
  const [separate] = split({ ...base, fulfillments: [shipment(7), next] });
  assert.equal(separate.shipments.length, 2);
  assert.equal(separate.wmsStatus, 'shipped');
  const [excess] = split({ ...base, fulfillments: [shipment(7, 2), next] });
  assert.equal(excess.remainingQuantity, 2);
  assert.equal(excess.shipments.length, 0);
});

test('incomplete quantities, cancelled shipments and unassigned order tracking do not complete maker groups', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const base = {
    orderId: '1', lineItems: [item(1, 'A', 2), item(2, 'B')], orderFulfillmentStatus: 'FULFILLED',
    orderWmsStatus: 'delivered', orderTracking: { number: 'legacy' }, artistStatusMap: { a: 'received', b: 'pending' },
  };
  for (const fulfillments of [[], [shipment(1, 1)], [shipment(1, 2, 'cancelled')]]) {
    const [a, b] = split({ ...base, fulfillments });
    assert.equal(a.wmsStatus, 'packaging');
    assert.equal(b.wmsStatus, 'placed');
    assert.equal(a.tracking, null);
    assert.equal(b.tracking, null);
  }
  const [legacy] = split({ ...base, lineItems: [item(1)], fulfillments: [] });
  assert.equal(legacy.wmsStatus, 'placed');
  assert.equal(legacy.tracking, null);
});
test('login only syncs locally followed studios confirmed by the DB, preserving unavailable entries', async () => {
  const key = ARTIST_FOLLOW_STORAGE_KEY;
  const storage = new Map([[key, JSON.stringify(['maker', 'former'])]]);
  const writes: { artist_slug: string; artist_name: string }[] = [];
  const supabase = { from: () => ({
    select: () => ({ eq: async () => ({ data: [{ artist_slug: 'remote', status: 'active' }] }) }),
    upsert: async (rows: typeof writes) => writes.push(...rows),
  }) };
  let unavailable = true;
  const sync = load('lib/followed-artists.ts', { '@/lib/supabase/client': { createClient: () => supabase } }, {
    window: { dispatchEvent() {} }, Event,
    localStorage: { getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v) },
    fetch: async (url: string) => {
      const params = new URL(url, 'https://front.invalid').searchParams;
      assert.equal(params.get('profilesOnly'), '1');
      assert.equal(params.get('artistSlugs'), 'maker,former');
      if (unavailable) return Response.json({}, { status: 500 });
      return Response.json({ studioProfiles: { maker: { name: 'Maker Studio' } } });
    },
  }).syncFollowedArtistsWithSupabase;
  await sync('user');
  assert.equal(writes.length, 0);
  assert.deepEqual(JSON.parse(storage.get(key)!), ['maker', 'former', 'remote']);
  unavailable = false;
  await sync('user');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].artist_slug, 'maker');
  assert.equal(writes[0].artist_name, 'Maker Studio');
  assert.deepEqual(JSON.parse(storage.get(key)!), ['maker', 'former', 'remote']);
});

function accountStorage(extra: Record<string, string> = {}): Storage {
  const values: Record<string, string> = {
    orders_old: 'private', blank_seoul_storage_owner: 'A', blank_seoul_wishlist: '["old-product"]',
    blank_seoul_followed_artists: '["old-maker"]', 'blank-seoul-cart': 'keep', 'sb-session': 'keep',
    ...extra,
  };
  return Object.defineProperties(values, {
    getItem: { value: (k: string) => values[k] ?? null },
    setItem: { value: (k: string, v: string) => { values[k] = v; } },
    removeItem: { value: (k: string) => { delete values[k]; } },
  }) as Storage;
}

test('retired preferences never reach login sync, including writes from an older tab', async () => {
  const storage = accountStorage();
  const writes: string[] = [];
  const supabase = { from: (table: string) => ({
    select: () => ({ eq: async () => ({ data: [] }) }),
    upsert: async () => { writes.push(table); },
  }) };
  const stubs = { '@/lib/supabase/client': { createClient: () => supabase } };
  const lookups: string[] = [];
  const browser = {
    window: { dispatchEvent() {} }, Event, CustomEvent, localStorage: storage,
    fetch: async (url: string) => {
      lookups.push(url);
      return Response.json({ studioProfiles: { 'old-maker': { name: 'Old Maker' } } });
    },
  };
  const wishlist = load('lib/wishlist.ts', stubs, browser);
  const follows = load('lib/followed-artists.ts', stubs, browser);
  // The first render can happen before AuthProvider has removed the old keys.
  assert.equal(wishlist.getWishlist().length, 0);
  assert.equal(follows.getFollowedArtists().length, 0);
  prepareAccountStorage(storage, 'A');
  assert.equal(storage.getItem('blank_seoul_wishlist'), null);
  assert.equal(storage.getItem('blank_seoul_followed_artists'), null);
  storage.setItem('blank_seoul_wishlist', '["old-product"]');
  storage.setItem('blank_seoul_followed_artists', '["old-maker"]');
  await wishlist.syncWishlistWithSupabase('A');
  await follows.syncFollowedArtistsWithSupabase('A');
  assert.deepEqual(writes, []);
  assert.deepEqual(lookups, []);
  assert.equal(storage.getItem(WISHLIST_STORAGE_KEY), '[]');
  assert.equal(storage.getItem(ARTIST_FOLLOW_STORAGE_KEY), '[]');
  assert.equal(storage.getItem('blank-seoul-cart'), 'keep');
  assert.equal(storage.getItem('sb-session'), 'keep');
  wishlist.toggleWishlist(undefined, 'new-product');
  await wishlist.syncWishlistWithSupabase('A');
  assert.deepEqual(writes, ['customer_wishlist']);
  assert.equal(storage.getItem(WISHLIST_STORAGE_KEY), '["new-product"]');
});

test('a launch waitlist address survives only while the same owner remains active', () => {
  const local = accountStorage({
    blank_seoul_waitlist_registered: 'true',
    blank_seoul_waitlist_email: 'old@example.invalid',
    [WAITLIST_STORAGE_KEY]: 'a@example.invalid',
  });
  prepareAccountStorage(local, 'A');
  assert.equal(local.getItem('blank_seoul_waitlist_email'), null);
  assert.equal(local.getItem('blank_seoul_waitlist_registered'), null);
  assert.equal(local.getItem(WAITLIST_STORAGE_KEY), 'a@example.invalid');
  for (const owner of ['B', null, 'A']) {
    local.setItem(WAITLIST_STORAGE_KEY, 'prior@example.invalid');
    prepareAccountStorage(local, owner);
    assert.equal(local.getItem(WAITLIST_STORAGE_KEY), null);
  }
});

test('current guest and same-account preferences survive login, then clear on switch or logout', () => {
  for (const previous of ['', 'A']) {
    for (const next of [null, 'B']) {
      const storage = accountStorage({
        blank_seoul_storage_owner: previous,
        'blank_seoul_subscribed_buyer@example.invalid': 'true',
        [WISHLIST_STORAGE_KEY]: '["new-product"]',
        [ARTIST_FOLLOW_STORAGE_KEY]: '["new-maker"]',
      });
      prepareAccountStorage(storage, 'A');
      assert.equal(storage.getItem('orders_old'), null);
      assert.equal(storage.getItem('blank_seoul_subscribed_buyer@example.invalid'), null);
      assert.equal(storage.getItem(WISHLIST_STORAGE_KEY), '["new-product"]');
      assert.equal(storage.getItem(ARTIST_FOLLOW_STORAGE_KEY), '["new-maker"]');
      prepareAccountStorage(storage, next);
      assert.equal(storage.getItem(WISHLIST_STORAGE_KEY), null);
      assert.equal(storage.getItem(ARTIST_FOLLOW_STORAGE_KEY), null);
      assert.equal(storage.getItem('blank-seoul-cart'), 'keep');
      assert.equal(storage.getItem('blank_seoul_storage_owner'), next);
    }
  }
});
function adminClient(responses: (url:string, init:RequestInit)=>Promise<Response>) {
  const db={from:()=>({select:()=>({eq:()=>({single:async()=>({data:null})})}),upsert:async()=>({error:null})})};
  return load('lib/shopify/admin.ts',{'@/lib/supabase/admin':{supabaseAdmin:db}},{fetch:responses});
}
const rawOrder=(id:number,email='buyer@example.com')=>({id,email,admin_graphql_api_id:`gid://shopify/Order/${id}`,name:`#${id}`,processed_at:'2026-10-16',line_items:[],total_price:'33',currency:'USD',fulfillments:[]});
test('order history follows pages, verifies each email, and deduplicates returned orders',async()=>{
  const calls:string[]=[];const api=adminClient(async(url,init)=>{calls.push(url);assert.equal(init.cache,'no-store');assert.equal(init.redirect,'error');assert.ok(init.signal);
    if(url.includes('oauth'))return Response.json({access_token:'fake',expires_in:86400});
    if(url.includes('page_info='))return Response.json({orders:[rawOrder(1),{ ...rawOrder(21), order_status_url: 'https://test.invalid/private-status' }]});
    return Response.json({orders:[rawOrder(1),rawOrder(2,'someone-else@example.com')]},{headers:{link:'<https://test.myshopify.com/admin/api/2026-10/orders.json?page_info=next>; rel="next"'}});
  });const orders=await api.getOrdersByEmail('Buyer@example.com');assert.equal(orders.length,2);assert.equal(orders[1].name,'#21');assert.equal(calls.length,3);
  assert.doesNotMatch(JSON.stringify(orders), /private-status|order_status_url|statusUrl/);
});
test('pagination cannot forward admin credentials to another host and query errors do not become empty results',async()=>{
  const api=adminClient(async(url)=>url.includes('oauth')?Response.json({access_token:'fake',expires_in:86400}):url.includes('graphql')?Response.json({errors:[{message:'failure'}]}):Response.json({orders:[]},{headers:{link:'<https://attacker.invalid/orders>; rel="next"'}}));
  await assert.rejects(api.getOrdersByEmail('buyer@example.com'),/pagination/);await assert.rejects(api.adminGraphQL('query Test'),/query failed/);
});
test('anonymous and unverified order requests do not acquire Shopify token or load orders',async()=>{
  for(const user of [null,{email:'buyer@example.com'}]){
    let calls=0;const api=load('app/api/orders/route.ts',{'@/lib/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user}})}})},'@/lib/shopify/admin':{getOrdersByEmail:()=>{calls++;throw new Error('must not run')}},'@/lib/orders/enrichment':{},'@/lib/orders/cancellationWindows':{},'@/lib/shopify/storefront':{},'@/lib/shopify/order-utils':{}});
    assert.equal((await api.GET()).status,401);assert.equal(calls,0);
  }
});

test('paused rewards save one concurrent review without reading or updating coupon fields', async () => {
  assert.equal(couponConfig.COUPONS_ENABLED, false);
  let writes = 0, external = 0;
  const review = { rating: null as number | null, token_expires_at: '2099-01-01', coupon_code: 'LEGACY' };
  const api = load('app/api/review/route.ts', {
    '@/lib/supabase/admin': { supabaseAdmin: { from: () => ({
      select(fields: string) {
        assert.equal(fields, 'rating, token_expires_at');
        return { eq: () => ({ single: async () => ({ data: { ...review } }) }) };
      },
      update(values: Record<string, unknown>) {
        assert.equal(values.body, 'Useful product.');
        assert.equal(values.status, 'approved');
        assert.ok(!Object.keys(values).some(key => /coupon|reminder/.test(key)));
        return { eq: () => ({ is(column: string, expected: unknown) {
          assert.deepEqual([column, expected], ['rating', null]);
          return { select: () => ({ maybeSingle: async () => {
            if (review.rating !== null) return { data: null };
            writes++;
            review.rating = Number(values.rating);
            return { data: { id: 1 } };
          } }) };
        } }) };
      },
    }) } },
    '@/lib/shopify/admin': { adminGraphQL: () => { external++; } },
    '@/emails': { sendCouponConfirmationEmail: () => { external++; } },
    '@/lib/review-filter': { getReviewStatus: () => 'approved' },
  });
  const submit = () => api.POST(new Request('https://example.invalid/api/review', {
    method: 'POST', body: JSON.stringify({ token: 'fixture', rating: 4, body: 'Useful product.' }),
  }));
  const results = await Promise.all([submit(), submit()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const duplicate = await submit();
  assert.equal(duplicate.status, 409);
  for (const response of [...results, duplicate]) {
    const data = await response.json();
    assert.equal(data.status, 'submitted');
    assert.doesNotMatch(JSON.stringify(data), /LEGACY|coupon|discount/i);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal(review.rating, 4);
  assert.equal(review.coupon_code, 'LEGACY');
  assert.equal(writes, 1);
  assert.equal(external, 0);
});

test('when enabled, concurrent review submissions create one discount and save/send once', async () => {
  let discount: {title: string; endsAt: string} | null = null;
  let creations=0, emails=0, saved=false;
  const review={token:'private-review-token',rating:null,customer_email:'fixture@example.com',customer_name:'Fixture Buyer',token_expires_at:'2999-01-01'};
  const database={from:()=>({
    select:()=>({eq:()=>({single:async()=>({data:{...review},error:null})})}),
    update:()=>({eq:()=>({is:()=>({select:()=>({maybeSingle:async()=>{if(saved)return {data:null,error:null};saved=true;return {data:{id:1},error:null};}})})})}),
  })};
  const admin={adminGraphQL:async(query:string,variables:Record<string,unknown>)=>{
    if(query.includes('query ReviewDiscount'))return {data:{codeDiscountNodeByCode:discount?{codeDiscount:{...discount}}:null}};
    if(query.includes('mutation CreateDiscount')){
      if(discount)return {data:{discountCodeBasicCreate:{userErrors:[{message:'Code already exists'}]}}};
      creations++;discount={title:String(variables.title),endsAt:String(variables.endsAt)};
      return {data:{discountCodeBasicCreate:{codeDiscountNode:{id:'discount'},userErrors:[]}}};
    }throw new Error('Unexpected mutation');
  }};
  const api=load('app/api/review/route.ts',{'@/lib/coupon-config':rewardsOn,'@/lib/supabase/admin':{supabaseAdmin:database},'@/lib/shopify/admin':admin,'@/emails':{sendCouponConfirmationEmail:async()=>{emails++;}},'@/lib/review-filter':{getReviewStatus:()=> 'approved'}});
  const request=()=>new Request('http://local/api/review',{method:'POST',body:JSON.stringify({token:review.token,rating:5,body:'Useful product.'})});
  const responses=await Promise.all([api.POST(request()),api.POST(request())]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);assert.equal(creations,1);assert.equal(emails,1);
});

test('expired review tokens and fractional ratings never issue discounts', async()=>{
  for(const scenario of [{expiry:'2000-01-01',rating:5,status:410},{expiry:'invalid',rating:5,status:410},{expiry:'2999-01-01',rating:2.5,status:400}]){
    const review={token_expires_at:scenario.expiry,rating:null};
    let calls=0;const db={from:()=>({select:()=>({eq:()=>({single:async()=>({data:review})})})})};
    const api=load('app/api/review/route.ts',{'@/lib/supabase/admin':{supabaseAdmin:db},'@/lib/shopify/review-discount':{ensureReviewDiscount:()=>{calls++;},reviewCouponCode:()=> 'code'},'@/emails':{},'@/lib/review-filter':{getReviewStatus:()=> 'approved'}});
    const result=await api.POST(new Request('http://local/api/review',{method:'POST',body:JSON.stringify({token:'fixture',rating:scenario.rating,body:'text'})}));
    assert.equal(result.status,scenario.status);assert.equal(calls,0);
  }
});

test('subscription forms verify identity and actual consent/tag writes before reporting success', async () => {
  for (const name of ['newsletter', 'waitlist']) {
    for (const mode of ['success', 'new-customer', 'wrong-email', 'mutation-error', 'tag-error', 'missing-create', 'create-conflict', 'lookup-error', 'missing-edges', 'missing-node']) {
      let syncs = 0, mutations = 0;
      const api = load(`app/api/${name}/route.ts`, {
        '@/lib/shopify/admin': { adminGraphQL: async (query: string, variables: Record<string, unknown>) => {
          if (query.includes('query FindCustomer')) {
            assert.equal(variables.query, 'email:"buyer@example.com"');
            if (mode === 'lookup-error') throw new Error('Lookup failed');
            if (mode === 'missing-edges') return { data: { customers: {} } };
            if (mode === 'missing-node') return { data: { customers: { edges: [{ node: null }] } } };
            return { data: { customers: { edges: ['missing-create', 'create-conflict', 'new-customer'].includes(mode) ? [] : [{ node: { id: 'customer', defaultEmailAddress: { emailAddress: mode === 'wrong-email' ? 'other@example.com' : 'buyer@example.com' }, tags: [name] } }] } } };
          }
          mutations++;
          if (mode === 'new-customer') {
            assert.match(query, /mutation Create/);
            const input = variables.input as { email: string; tags: string[]; emailMarketingConsent: { marketingState: string } };
            assert.equal(input.email, 'buyer@example.com');
            assert.equal(input.tags.join(','), name);
            assert.equal(input.emailMarketingConsent.marketingState, 'SUBSCRIBED');
            return { data: { customerCreate: { customer: { id: 'new' }, userErrors: [] } } };
          }
          if (query.includes('mutation Create')) return { data: { customerCreate: mode === 'create-conflict' ? { userErrors: [{ message: 'Email has already been taken' }] } : {} } };
          const input = variables.input as Record<string, unknown>;
          assert.equal((variables.tags as string[]).join(','), name);
          assert.equal(input.id, 'customer');
          assert.equal(input.tags, undefined); // tagsAdd preserves concurrently added tags.
          assert.equal((input.emailMarketingConsent as Record<string, unknown>).marketingState, 'SUBSCRIBED');
          return { data: { customerUpdate: { customer: { id: 'customer', defaultEmailAddress: { marketingState: 'SUBSCRIBED' } }, userErrors: mode === 'mutation-error' ? [{ message: 'failed' }] : [] }, tagsAdd: { node: { id: 'customer' }, userErrors: mode === 'tag-error' ? [{ message: 'failed' }] : [] } } };
        } },
        '@/lib/supabase/admin': { supabaseAdmin: { from: () => ({ update: () => ({ eq: async () => { syncs++; return { error: null }; } }) }) } },
      });
      const response = await api.POST(new Request('http://local', { method: 'POST', body: JSON.stringify({ email: ' BUYER@example.com ' }) }));
      const success = mode === 'success' || mode === 'new-customer';
      assert.equal(response.status, success ? 200 : mode === 'create-conflict' ? 400 : 502);
      if (success) assert.equal((await response.json()).existing, mode === 'success');
      assert.equal(syncs, success && name === 'newsletter' ? 1 : 0);
      assert.equal(mutations, ['wrong-email', 'lookup-error', 'missing-edges', 'missing-node'].includes(mode) ? 0 : 1);
    }
  }
});
test('multiple parcels preserve partial quantities and every tracking number for one maker', () => {
  const { splitOrderIntoVendorPackages: split } = load('lib/shopify/order-utils.ts', artists);
  const params = {orderId:'1',lineItems:[item(1,'A',3),item(2,'B')],artistStatusMap:{},
    fulfillments:[shipment(1),shipment(2),{...shipment(1),id:3,tracking_number:'T3'}]};
  const [a,b] = split(params);
  assert.equal(a.tracking,null);
  assert.equal(a.remainingQuantity,1);
  assert.equal(a.shipments.length,2);
  assert.equal(a.shipments[1].number,'T3');
  assert.equal(b.shipments.length,1);
  assert.equal(b.shipments[0].number,'T2');
  const [done]=split({...params,fulfillments:[...params.fulfillments,{...shipment(1),id:4,tracking_number:'T4'}]});
  assert.equal(done.remainingQuantity,0);
  assert.equal(done.shipments.length,3);
  assert.equal(done.wmsStatus,'shipped');
});

test('marketing consent requires a matching default address and a confirmed change on the same customer', async () => {
  let writes = 0;
  let address: string | null = null;
  let confirm = false;
  const api = adminClient(async (url, init) => {
    if (url.includes('oauth')) return Response.json({ access_token: 'fake', expires_in: 86400 });
    assert.ok(url.endsWith('/admin/api/' + SHOPIFY_API_VERSION + '/graphql.json'));
    const { query, variables } = JSON.parse(String(init.body));
    assert.match(query, /defaultEmailAddress/);
    if (query.includes('mutation UpdateMarketingConsent')) {
      writes++;
      assert.equal(variables.input.customerId, 'id1');
      const state = variables.input.emailMarketingConsent.marketingState;
      return Response.json({ data: { customerEmailMarketingConsentUpdate: {
        userErrors: [], customer: confirm ? { id: 'id1', defaultEmailAddress: { marketingState: state } } : null,
      } } });
    }
    const node = { id: 'id1', defaultEmailAddress: address && { emailAddress: address, marketingState: 'SUBSCRIBED' } };
    return Response.json({ data: { customers: { edges: [{ node }] } } });
  });
  for (const other of [null, 'other@example.com']) {
    address = other;
    assert.equal(await api.isMarketingSubscribed('buyer@example.com'), false);
    assert.equal((await api.updateMarketingConsent('buyer@example.com', 'UNSUBSCRIBED')).success, false);
    assert.equal(writes, 0);
  }
  address = 'Buyer@example.com';
  assert.equal(await api.isMarketingSubscribed('buyer@example.com'), true);
  assert.equal((await api.updateMarketingConsent('buyer@example.com', 'UNSUBSCRIBED')).success, false);
  confirm = true;
  assert.equal((await api.updateMarketingConsent('buyer@example.com', 'UNSUBSCRIBED')).success, true);
  assert.equal(writes, 2);
});

test('paused coupon list still authenticates and skips reviews and Shopify', async () => {
  for (const user of [null, { email: 'buyer@example.invalid' }, { email: 'buyer@example.invalid', email_confirmed_at: '2026-01-01' }]) {
    let calls = 0;
    const api = load('app/api/my-coupons/route.ts', {
      '@/lib/supabase/server': { createClient: () => ({ auth: { getUser: () => ({ data: { user } }) } }) },
      '@/lib/supabase/admin': { supabaseAdmin: { from: () => { calls++; } } },
      '@/lib/shopify/review-discount': { isDiscountUsed: () => { calls++; } },
    });
    const result = await api.GET();
    assert.equal(result.status, user?.email_confirmed_at ? 200 : 401);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    if (result.ok) assert.deepEqual(await result.json(), { coupons: [] });
    assert.equal(calls, 0);
  }
});

test('when enabled, coupon checks skip expired codes, reuse duplicates within one request and preserve expiry order', async () => {
  const email = 'buyer@example.invalid';
  const usageCalls: string[] = [];
  const reviews = [
    ['EXPIRED', '2000-01-01'], ['USED', '2099-01-01'],
    ['FIRST', '2099-01-02'], ['SECOND', '2099-01-03'], ['USED', '2099-01-04'],
  ].map(([coupon_code, coupon_expires_at], i) => ({ coupon_code, coupon_expires_at, order_name: '#' + i }));
  const query = {
    select() { return this; },
    eq(key: string, value: string) {
      assert.equal(key, 'customer_email');
      assert.equal(value, email);
      return this;
    },
    not() { return this; },
    order() { return { data: reviews }; },
  };
  const api = load('app/api/my-coupons/route.ts', {
    '@/lib/coupon-config': rewardsOn,
    '@/lib/supabase/server': { createClient: () => ({
      auth: { getUser: () => ({ data: { user: { email, email_confirmed_at: '2026-01-01' } } }) },
    }) },
    '@/lib/supabase/admin': { supabaseAdmin: { from: () => query } },
    '@/lib/shopify/admin': {
      adminGraphQL: async (_query: string, { code }: { code: string }) => {
        usageCalls.push(code);
        return { data: { codeDiscountNodeByCode: { codeDiscount: { asyncUsageCount: code === 'USED' ? 1 : 0 } } } };
      },
    },
  });
  for (let request = 0; request < 2; request++) {
    usageCalls.length = 0;
    const { coupons } = await (await api.GET()).json();
    assert.deepEqual(usageCalls.sort(), ['FIRST', 'SECOND', 'USED']);
    assert.deepEqual(coupons.map((c: { status: string; orderName: string }) => [c.status, c.orderName]), [
      ['active', '#2'], ['active', '#3'], ['used', '#1'], ['used', '#4'], ['expired', '#0'],
    ]);
    assert.ok(coupons.every((coupon: { discountLabel: string }) => coupon.discountLabel === COUPON_DISCOUNT_LABEL));
  }
});

test('review lookup rejects invalid pending links and keeps submitted reviews private with or without rewards', async () => {
  const review = {
    rating: null as number | null, coupon_code: null as string | null,
    coupon_expires_at: '2099-02-01', token_expires_at: '2099-01-01',
  };
  const query = {
    select(fields: string) {
      assert.ok(fields.includes('token_expires_at'));
      return this;
    },
    eq() { return this; },
    single() { return { data: review }; },
  };
  const api = load('app/api/review/route.ts', {
    '@/lib/supabase/admin': { supabaseAdmin: { from: () => query } },
    '@/lib/shopify/review-discount': {}, '@/emails': {}, '@/lib/review-filter': {},
  });
  const get = () => api.GET(new Request('https://example.invalid/api/review?token=fixture'));
  assert.deepEqual(await (await get()).json(), { status: 'pending' });
  for (const expiry of ['invalid', '2001-01-01']) {
    review.token_expires_at = expiry;
    const response = await get();
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal((await response.json()).status, 'not_found');
  }
  review.rating = 5;
  assert.deepEqual(await (await get()).json(), { status: 'submitted' });
  review.coupon_code = 'REVIEW-FIXTURE';
  assert.deepEqual(await (await get()).json(), { status: 'submitted' });
  const enabled = load('app/api/review/route.ts', {
    '@/lib/coupon-config': rewardsOn,
    '@/lib/supabase/admin': { supabaseAdmin: { from: () => query } },
    '@/lib/shopify/review-discount': {}, '@/emails': {}, '@/lib/review-filter': {},
  });
  const result = await enabled.GET(new Request('https://example.invalid/api/review?token=fixture'));
  assert.deepEqual(await result.json(), {
    status: 'submitted', couponCode: review.coupon_code,
    couponExpiresAt: review.coupon_expires_at, discountLabel: COUPON_DISCOUNT_LABEL,
  });
});

test('guest follows stay local, rapid changes coalesce and a switched account cancels pending sync', async () => {
  const storage = accountStorage({ blank_seoul_follow_email: 'previous@example.invalid' });
  prepareAccountStorage(storage, null);
  assert.equal(storage.getItem('blank_seoul_follow_email'), null);

  const timers = new Set<() => void>();
  const requests: { email: string; artistSlug: string; action: string }[] = [];
  const writes: string[] = [];
  const table = {
    upsert: ({ user_id, artist_slug }: { user_id: string; artist_slug: string }) => {
      writes.push('follow:' + user_id + ':' + artist_slug);
      return { error: null };
    },
    update: ({ status }: { status: string }) => {
      assert.equal(status, 'unsubscribed');
      return { eq: (_key: string, user: string) => ({ eq: (_slugKey: string, slug: string) => {
        writes.push('unfollow:' + user + ':' + slug);
        return { error: null };
      } }) };
    },
  };
  const follows = load('lib/followed-artists.ts', {
    '@/lib/supabase/client': { createClient: () => ({ from: () => table }) },
  }, {
    window: { dispatchEvent() {} }, Event, localStorage: storage,
    fetch: async (_path: string, request: RequestInit) => {
      requests.push(JSON.parse(String(request.body)));
      return Response.json({ success: true });
    },
    setTimeout: (callback: () => void) => { timers.add(callback); return callback; },
    clearTimeout: (callback: () => void) => timers.delete(callback),
  });
  const flush = async () => {
    for (const callback of timers) callback();
    timers.clear();
    await new Promise(resolve => setImmediate(resolve));
  };

  const user = { id: 'B', email: 'Buyer@Example.invalid' };
  storage.setItem('blank_seoul_follow_email', 'stale@example.invalid');
  follows.toggleFollowedArtist(' Guest ', 'Guest', null);
  assert.equal(storage.getItem(ARTIST_FOLLOW_STORAGE_KEY), '["guest"]');
  assert.equal(timers.size, 0);

  prepareAccountStorage(storage, user.id);
  for (let i = 0; i < 3; i++) follows.toggleFollowedArtist(' Maker ', 'Maker', user);
  assert.equal(timers.size, 1);
  await flush();
  follows.toggleFollowedArtist('maker', 'Maker', user);
  await flush();
  assert.deepEqual(writes, ['follow:B:maker', 'unfollow:B:maker']);
  assert.deepEqual(requests.map(r => [r.email, r.artistSlug, r.action]), [
    ['buyer@example.invalid', 'maker', 'follow'],
    ['buyer@example.invalid', 'maker', 'unfollow'],
  ]);
  assert.equal(storage.getItem('blank_seoul_follow_email'), null);

  follows.toggleFollowedArtist('delayed', 'Delayed', user);
  prepareAccountStorage(storage, 'C');
  await flush();
  assert.equal(writes.length, 2);
  assert.equal(requests.length, 2);
  assert.equal(storage.getItem(ARTIST_FOLLOW_STORAGE_KEY), null);
});

test('approved review cache shares a successful empty list, excludes private fields and retries after errors', async () => {
  let attempts = 0;
  const query = {
    select(fields: string) {
      assert.equal(fields, 'id, customer_name, rating, title, body, photo_urls, submitted_at');
      return this;
    },
    not(field: string, operator: string, value: null) {
      assert.deepEqual([field, operator, value], ['rating', 'is', null]);
      return this;
    },
    eq(key: string, value: string) { assert.equal(key, 'status'); assert.equal(value, 'approved'); return this; },
    order(field: string, options: {ascending: boolean}) {
      assert.equal(field, 'submitted_at'); assert.equal(options.ascending, false);
      return this;
    },
    limit(count: number) { assert.equal(count, 50); return this; },
    abortSignal(signal: AbortSignal) { assert.ok(signal instanceof AbortSignal); return this; },
    async retry(enabled: boolean) {
      assert.equal(enabled, false);
      attempts++;
      return attempts === 1 ? { error: new Error('database unavailable') } : { data: [] };
    },
  };
  const { approvedReviews } = load('lib/approved-reviews.ts', {
    '@/lib/supabase/admin': { supabaseAdmin: { from: () => query } },
    'next/cache': { unstable_cache(fn: () => Promise<unknown>, _key: string[], options: { revalidate: number }) {
      assert.equal(options.revalidate, 300);
      let cached: unknown;
      return async () => cached ??= await fn();
    } },
  });
  const pending = approvedReviews();
  assert.equal(pending, approvedReviews());
  await assert.rejects(pending, /approved reviews/);
  assert.equal(attempts, 1);
  assert.equal((await approvedReviews()).totalCount, 0);
  assert.equal((await approvedReviews()).averageRating, 0);
  assert.equal(attempts, 2);
});

test('a one-shot Shopify mutation does not replay on HTTP 429 or GraphQL throttling', async () => {
  for (const throttle of [
    () => new Response('', { status: 429, headers: { 'Retry-After': '0' } }),
    () => Response.json({ errors: [{ extensions: { code: 'THROTTLED' } }] }),
  ]) {
    let calls = 0;
    const api = adminClient(async url => {
      if (url.includes('oauth')) return Response.json({ access_token: 'fake', expires_in: 86400 });
      calls++;
      return throttle();
    });
    await assert.rejects(api.adminGraphQL('mutation CustomerCancel', {}, 1));
    assert.equal(calls, 1);
  }
});

test('Shopify HTTP errors expose the status without forwarding the response body', async () => {
  const api = adminClient(async url => url.includes('oauth')
    ? Response.json({ access_token: 'fake', expires_in: 86400 })
    : new Response('private@example.invalid', { status: 502 }));
  await assert.rejects(api.adminGraphQL('query Test'), { message: '[Admin GraphQL] HTTP 502' });
});

test('buyer delivery follows individual physical units, even with the same SKU in separate parcels', () => {
  const {buyerDelivery}=load('lib/shopify/order-utils.ts',artists);
  const orderId='gid://shopify/Order/9';
  const carrier = (id:number)=>({...shipment(id),tracking_company:'Korea Post',tracking_number:'LK00000000'+id+'KR',
    line_items:[{id:31,variant_id:1,quantity:1}]});
  const observed = (id:number,status:string)=>({orderId,fulfillmentId:'gid://shopify/Fulfillment/'+id,
    number:carrier(id).tracking_number,status,lines:{'gid://shopify/LineItem/31':1},deliveredAt:null,
    deliveredOn:status==='delivered'?'2026-12-20':null});
  const order = {id:orderId,lineItems:{edges:[{...item(1,'A',2),lineItemId:31}]},
    fulfillmentStatus:'FULFILLED',fulfillments:[carrier(1),carrier(2)]};
  const progress = (rows:unknown[])=>({preparation:new Map(),shipments:new Map([[orderId,rows]])});
  const first=observed(1,'delivered'),second=observed(2,'delivered');
  for(const status of ['in_transit','exception','returned']){
    const result = buyerDelivery(order,progress([first,observed(2,status)]));
    assert.equal(result.wmsStatus,'shipped');
    assert.equal(result.tracking,null);
    assert.equal(result.deliveredAt,null);
    const [a,b]=result.packages[0].shipments;
    assert.equal(a.status,'delivered');assert.equal(b.status,status);
    assert.equal(a.url,'https://ems.epost.go.kr/front.Tracking01Eng.postal');
    assert.equal(a.items[0].quantity,1);
    assert.equal(a.deliveredOn,'2026-12-20');
  }
  const all=buyerDelivery(order,progress([second,first]));
  assert.equal(all.wmsStatus,'delivered');
  assert.equal(all.deliveredAt,null);
  assert.equal(all.packages[0].step,4);
  const duplicate = { ...second, fulfillmentId: 'gid://shopify/Fulfillment/9', number: ' ' + second.number.toLowerCase() };
  const ambiguous = buyerDelivery(order, progress([first, second, duplicate]));
  assert.equal(ambiguous.packages[0].remainingQuantity, 1);
  for(const invalid of [{...second,number:'LK111111111KR'},{...second,orderId:'gid://shopify/Order/8'},
    {...second,fulfillmentId:'gid://shopify/Fulfillment/999'},{...second,lines:{'gid://shopify/LineItem/31':2}},
    {...second,lines:{'gid://shopify/LineItem/32':1}}]){
    const result=buyerDelivery(order,progress([first,invalid]));
    assert.equal(result.packages[0].remainingQuantity,1);
    assert.equal(result.packages[0].shipments.length,1);
    assert.notEqual(result.wmsStatus,'delivered');
  }
  for(const override of [{cancelledAt:'2026-12-02'},{financialStatus:'REFUNDED'},{financialStatus:'VOIDED'}])
    assert.equal(buyerDelivery({...order,...override},progress([first,second])).packages.length,0);
  const replaced={...order,fulfillments:[carrier(1),{...carrier(2),status:'cancelled'}]};
  assert.equal(buyerDelivery(replaced,progress([first,second])).packages[0].remainingQuantity,1);
  const reduced={...replaced,lineItems:{edges:[{...order.lineItems.edges[0],remainingUnits:1}]}};
  assert.equal(buyerDelivery(reduced,progress([first,second])).wmsStatus,'delivered');
  // When the refund arrived after both parcels left, both still carry the original line.
  const afterDispatch = { ...reduced, fulfillments: order.fulfillments, financialStatus:'PARTIALLY_REFUNDED' };
  const delivered = buyerDelivery(afterDispatch,progress([first,second]));
  assert.equal(delivered.wmsStatus,'delivered');
  assert.equal(delivered.packages[0].items[0].quantity,1);
  assert.equal(delivered.packages[0].shipments.length,2);
  assert.notEqual(buyerDelivery({ ...afterDispatch, lineItems:{edges:[{...item(1,'A'),lineItemId:31}]} },
    progress([first,second])).wmsStatus,'delivered');
  const offline = buyerDelivery(order,{preparation:new Map(),shipments:new Map()});
  assert.equal(offline.wmsStatus,'shipped');
  assert.equal(offline.deliveredAt,null);
  assert.ok(offline.packages[0].shipments.every((p:{status:string})=>p.status==='dispatched'));
  assert.equal(offline.packages[0].shipments.length,2);
});

test('a label cannot represent two fulfillments or forward an arbitrary carrier URL', () => {
  const {trackingPage,matchedShipments}=load('lib/orders/shipments.ts');
  const a={...shipment(1),tracking_number:'LK000000001KR'};
  assert.equal(matchedShipments('o',[a,{...a,id:2}]).size,0);
  const multi={...shipment(2),tracking_numbers:['T2',a.tracking_number]};
  assert.equal(matchedShipments('o',[a,multi]).size,0);
  assert.equal(matchedShipments('o',[a,{...multi,status:'pending'}]).size,0);
  assert.equal(matchedShipments('o',[a,{...multi,status:'cancelled'}]).size,1);
  assert.equal(matchedShipments('o',[{...a,tracking_numbers:[a.tracking_number]}]).size,1);
  assert.equal(matchedShipments('o',[a,{...shipment(2),tracking_number:' '+a.tracking_number.toLowerCase()}]).size,0);
  assert.equal(matchedShipments('o',[a,{...a,tracking_number:'LK000000999KR'}]).size,0);
  assert.equal(matchedShipments('o',[{...a,admin_graphql_api_id:'gid://shopify/Fulfillment/2'}]).size,0);
  assert.equal(matchedShipments('o',[{...a,tracking_numbers:[a.tracking_number,'LK000000002KR']}]).size,0);
  assert.equal(trackingPage('https://untrusted.invalid','Korea Post'),null);
  assert.equal(trackingPage('invalid','USPS'),null);
  assert.equal(trackingPage('LK000000001KR','Korea Post'),'https://ems.epost.go.kr/front.Tracking01Eng.postal');
});

test('order progress batches the buyer RPC and never looks up cancelled orders or external carriers',async()=>{
  const calls:string[][]=[];
  const mockDb={
    from(table:string) {
      assert.equal(table,'artist_orders');
      const q={select:()=>q,in:()=>q,order:()=>q,range:()=>q,returns:()=>({data:[
        {shopify_order_id:'unrelated',artist_name:'Maker',status:'confirmed'},
      ],error:null})};
      return q;
    },
    rpc(name:string,{p_ids:ids}:{p_ids:string[]}) {
      assert.equal(name,'buyer_shipments');calls.push(ids);
      return {data:[{orderId:ids[0]},{orderId:'unrelated'}, ...(ids[0] === '100' ? [{orderId:'0'}] : [])],error:null};
    },
  };
  const {getOrderProgress}=load('lib/orders/enrichment.ts',{...artists,'@/lib/artist-directory':{artistDirectory:()=>null},'@/lib/supabase/admin':{supabaseAdmin:mockDb}});
  const progress=await getOrderProgress([...Array.from({length:101},(_,i)=>({id:String(i)})),{id:'cancelled',cancelledAt:'x'}]);
  assert.deepEqual(calls.map(ids=>ids.length),[100,1]);
  assert.equal(progress.shipments.size,101);
  assert.equal(progress.shipments.has('unrelated'),false);
  assert.equal(progress.preparation.has('unrelated'),false);
  assert.equal(progress.shipments.get('0').length,1);
});

test('an entirely closed order history does not load maker profiles or shipment data', async () => {
  let reads = 0;
  const read = () => { reads++; return null; };
  const { getOrderProgress } = load('lib/orders/enrichment.ts', {
    ...artists,
    '@/lib/artist-directory': { artistDirectory: read },
    '@/lib/supabase/admin': { supabaseAdmin: { from: read, rpc: read } },
  });
  const progress = await getOrderProgress([
    { id: 'a', cancelledAt: '2026-12-25' },
    { id: 'b', financialStatus: 'REFUNDED', cancellationPending: true },
    { id: 'c', financialStatus: 'VOIDED' },
  ]);
  assert.equal(reads, 0);
  assert.equal(progress.shipments.size, 0);
  assert.equal(progress.directory, null);
});

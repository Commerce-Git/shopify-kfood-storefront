import { SHOPIFY_API_VERSION } from '../../lib/shopify/version.ts';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import crypto from 'node:crypto';import ts from 'typescript';
import { ARTIST_FOLLOW_STORAGE_KEY, prepareAccountStorage, WISHLIST_STORAGE_KEY } from '../../lib/security/account-storage.ts';
import { aggregateArtistStatus, aggregateWmsStatus } from '../../lib/orders/status.ts';
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- The VM loads varying module exports for isolated route tests.
function load(file: string, stubs: Record<string, unknown> = {}, extras: Record<string, unknown> = {}): any {
  const mod = { exports: {} };const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module:mod,exports:mod.exports,URL,URLSearchParams,AbortSignal,setTimeout,process:{env:{NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN:'test.myshopify.com',SHOPIFY_CLIENT_ID:'test',SHOPIFY_CLIENT_SECRET:'test'}},console:{warn(){},error(){},log(){}},...extras,require:(name:string)=>{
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
  groups=split({...base,fulfillments:[{...shipment(1),shipment_status:'delivered'}]});assert.equal(groups[0].wmsStatus,'delivered');assert.equal(groups[1].wmsStatus,'placed');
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
  assert.equal(legacy.wmsStatus, 'delivered');
  assert.equal(legacy.tracking.number, 'legacy');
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

test('current guest and same-account preferences survive login, then clear on switch or logout', () => {
  for (const previous of ['', 'A']) {
    for (const next of [null, 'B']) {
      const storage = accountStorage({
        blank_seoul_storage_owner: previous,
        [WISHLIST_STORAGE_KEY]: '["new-product"]',
        [ARTIST_FOLLOW_STORAGE_KEY]: '["new-maker"]',
      });
      prepareAccountStorage(storage, 'A');
      assert.equal(storage.getItem('orders_old'), null);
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
    if(url.includes('page_info='))return Response.json({orders:[rawOrder(1),rawOrder(21)]});
    return Response.json({orders:[rawOrder(1),rawOrder(2,'someone-else@example.com')]},{headers:{link:'<https://test.myshopify.com/admin/api/2026-10/orders.json?page_info=next>; rel="next"'}});
  });const orders=await api.getOrdersByEmail('Buyer@example.com');assert.equal(orders.length,2);assert.equal(orders[1].name,'#21');assert.equal(calls.length,3);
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

test('concurrent review submissions create one discount and save/send once', async () => {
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
  const api=load('app/api/review/route.ts',{'@/lib/supabase/admin':{supabaseAdmin:database},'@/lib/shopify/admin':admin,'@/emails':{sendCouponConfirmationEmail:async()=>{emails++;}},'@/lib/review-filter':{getReviewStatus:()=> 'approved'}});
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

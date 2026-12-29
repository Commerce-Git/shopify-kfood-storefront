/* Node --require preload must use CommonJS before Next starts. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { graphql, variants, products, catalogProfiles } = require('./purchase-fixtures.cjs');
const { readFileSync } = require('node:fs');
const state = () => process.env.PURCHASE_TEST_STATE ? readFileSync(process.env.PURCHASE_TEST_STATE, 'utf8') : '';
const original = global.fetch;
global.fetch = async (input, init) => {
 const url = typeof input === 'string' ? input : input?.url || String(input);
 if (state().startsWith('parcels')) {
   const mock=require('./parcel-fixtures.cjs')(url,init,state());
   if(mock) return mock;
 }
 if (url.includes('.myshopify.com/') && url.includes('/graphql.json')) {
   const {query,variables} = JSON.parse(init?.body || '{}');
   if (process.env.PURCHASE_TEST_CALLS) {
     require('node:fs').appendFileSync(process.env.PURCHASE_TEST_CALLS, (query.match(/query\s+(\w+)/)?.[1] || 'other') + '\n');
   }
   return Response.json(graphql(query,variables));
 }
 if (process.env.PURCHASE_TEST_CALLS && url.includes('/rest/v1/')) {
   require('node:fs').appendFileSync(process.env.PURCHASE_TEST_CALLS, new URL(url).pathname + '\n');
 }
 if (url.includes('/rest/v1/pricing_markets')) {
   if (state() === 'market-error') return Response.json({message:'Fixture outage'}, {status: 503});
   if (state() === 'market-empty') return Response.json([]);
   const markets = ['US', 'DE', 'NL', 'SE'].map(country => ({ country, status: 'active' }));
   markets.push({ country: 'FR', status: 'preparing' });
   const status = new URL(url).searchParams.get('status');
   return Response.json(markets.filter(m => !status || status === 'eq.' + m.status));
 }
 if (url.includes('.supabase.co/auth/v1/user')) return Response.json(require('./account-fixtures.cjs').user);
 if (url.includes('/rest/v1/artist_accounts')) {
   const columns = new URL(url).searchParams.get('select')?.split(',') ?? [];
   if (!columns.length || columns.some(column => !['artist_name', 'artist_name_en', 'avatar_url', 'bio'].includes(column.trim()))) {
     return Response.json({code:'42703', message:'Unsupported artist profile projection'}, {status:400});
   }
   const scenario = state();
   if (['catalog', 'catalog-edited', 'catalog-outage'].includes(scenario)) {
     const params = new URL(url).searchParams;
     const offset = Number(params.get('offset'));
     const limit = Number(params.get('limit'));
     if (limit !== 500 || params.get('order') !== 'id.asc') throw new Error('Expected ordered, bounded profile reads');
     if (scenario === 'catalog-outage' && offset === 9500) return Response.json({code:'unavailable'}, {status:503});
     const rows = catalogProfiles(offset, limit);
     // The first displayed maker is on the 20th source page. Page 1 is unchanged.
     if (scenario === 'catalog-edited' && offset === 9500) rows[499].artist_name = '수정된 작가';
     return Response.json(rows);
   }
   return Response.json([
     {artist_name: 'Empty Maker', artist_name_en:'Empty Maker'},
     {artist_name: 'QA Studio', artist_name_en:'QA Studio'},
   ]);
 }
 if (url.includes('.supabase.co/')) {
   if (init?.method && !['GET','HEAD'].includes(init.method)) throw new Error('Remote writes forbidden in local fixture review');
   if (url.includes('/rest/v1/product_market_prices')) {
     const mode = state();
     if (mode === 'stock-error') return Response.json({message:'Fixture outage'}, {status: 503});
     const params = new URL(url).searchParams;
     const amount = { 'eq.US': '33.00', 'eq.DE': '43.00', 'eq.NL': '33.00', 'eq.SE': '33.00' }[params.get('country')];
     if (!amount || params.get('master_products.status') !== 'eq.registered' ||
         params.get('pricing_markets.status') !== 'eq.active' ||
         params.get('master_products.artist_deleted_at') !== 'is.null' ||
         params.get('master_products.artist_deletion_requested_at') !== 'is.null' ||
         !(params.get('master_products.shopify_product_id')?.match(/Product\/1(?:,|\)|")/) ||
           params.get('product_id') === 'eq.11111111-1111-4111-8111-111111111111')) return Response.json([]);
     if (mode === 'removed') return Response.json([]);
     const stock = mode === 'limited' ? 2 : mode === 'sold' ? 0 : 5;
     const master_products = {
       shopify_product_id: products[0].id, sku:'QA', stock_quantity:stock + 3, net_weight_sales_hold:mode === 'hold',
       options:[{variants:variants.map((v, i) => ({
         shopify_variant_id:v.id, sku:'QA-'+v.id.split('/').pop(), stock:i ? v.quantityAvailable : stock,
       }))}],
     };
     const bump = params.get('country') === 'eq.DE' ? 10 : 0;
     const mixed = mode === 'mixed';
     const receipt = {
       productId:products[0].id, state:mixed ? 'attention' : 'verified', listId:'list-' + params.get('country'),
       variants:[
         {variantId:variants[0].id, amount:Number(amount), ...(mixed && {confirmedAmount:Number(amount)})},
         ...(!mixed ? [{variantId:variants[1].id, amount:40+bump}] : []),
         {variantId:variants[2].id, amount:42+bump, ...(mixed && {confirmedAmount:41+bump})},
         {variantId:variants[3].id, amount:44+bump, ...(mixed && {confirmedAmount:44+bump})},
       ],
     };
     return Response.json([{master_products, shopify_sync:receipt}]);
   }
   return Response.json([], { headers:{'content-range':'0-0/0'} });
 }
 if (/^https?:/.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) throw new Error('Unmocked external request');
 return original(input,init);
};

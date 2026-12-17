/* Node --require preload must use CommonJS before Next starts. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { graphql, variants, products } = require('./purchase-fixtures.cjs');
const { readFileSync } = require('node:fs');
const state = () => process.env.PURCHASE_TEST_STATE ? readFileSync(process.env.PURCHASE_TEST_STATE, 'utf8') : '';
const original = global.fetch;
global.fetch = async (input, init) => {
 const url = typeof input === 'string' ? input : input?.url || String(input);
 if (url.includes('.myshopify.com/') && url.includes('/graphql.json')) {
   const {query,variables} = JSON.parse(init?.body || '{}');
   return Response.json(graphql(query,variables));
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
         !params.get('master_products.shopify_product_id')?.includes(products[0].id)) return Response.json([]);
     if (mode === 'removed') return Response.json([]);
     const stock = mode === 'limited' ? 2 : mode === 'sold' ? 0 : 5;
     const master_products = {
       shopify_product_id: products[0].id, sku:'QA', stock_quantity:stock + 3, net_weight_sales_hold:mode === 'hold',
       options:[{variants:variants.map((v, i) => ({
         shopify_variant_id:v.id, sku:'QA-'+v.id.split('/').pop(), stock:i ? v.quantityAvailable : stock,
       }))}],
     };
     // The second variant has no receipt, the third has a stale price, the fourth has no stock.
     return Response.json([{master_products, shopify_sync:{productId: products[0].id, variants:[
       {variantId:variants[0].id, amount},
       ...(mode === 'sold' ? [{variantId:variants[1].id, amount:'40.00'}] : []),
       {variantId:variants[2].id, amount:'41.00'},
       {variantId:variants[3].id, amount:'44.00'},
     ]}}]);
   }
   return Response.json([], { headers:{'content-range':'0-0/0'} });
 }
 if (/^https?:/.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) throw new Error('Unmocked external request');
 return original(input,init);
};

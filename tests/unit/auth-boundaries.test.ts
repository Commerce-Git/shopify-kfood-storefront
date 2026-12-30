import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as ownership from '../../lib/security/orderOwnership.ts';
import { canShowShipping, canReorder, orderStatus } from '../../lib/orders/orderStatus.ts';

// Actual handlers with explicit dependencies; no SDK, credentials or network escapes.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Heterogeneous route exports in the VM harness.
function load(file: string, deps: Record<string, unknown>, globals: Record<string, unknown> = {}): any {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    module: mod, exports: mod.exports, URL, Response, Request,
    console: { error() {}, warn() {}, log() {} }, process: { env: {} },
    ...globals,
    fetch() { throw Error('External requests forbidden'); },
    require(name: string) {
      if (name === 'next/server') return { NextResponse: Response };
      if (name === '@/lib/security/orderOwnership') return ownership;
      assert.ok(name in deps, `Unmocked dependency: ${name}`);
      return deps[name];
    },
  });
  return mod.exports;
}
const buyer = { id: 'buyer-a', email: 'Buyer@Example.invalid', email_confirmed_at: '2026-01-01T00:00:00Z' };
const post = (body: unknown) => new Request('https://front.invalid/api/test', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

test('order lookup rejects malformed input and releases expired per-client limits', async () => {
  const { deps, calls } = fixture(buyer);
  let now = 1000;
  const track = load('app/api/track-order/route.ts', deps, { Date: class extends Date { static now() { return now; } } });
  const invalid = () => new Request('https://front.invalid/api/track-order', { method: 'POST', body: '{' });
  assert.equal((await track.POST(invalid())).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await track.POST(post(null))).status, 400);
  assert.equal((await track.POST(post(null))).status, 429);
  const other = post(null);
  other.headers.set('x-real-ip', '192.0.2.2');
  assert.equal((await track.POST(other)).status, 400);
  now += 60_000;
  assert.equal((await track.POST(post(null))).status, 400);
  assert.deepEqual(calls, []);
});

function fixture(user: typeof buyer | null, orderEmail = 'buyer@example.invalid', authError: unknown = null) {
  const calls: string[] = [];
  const deps: Record<string, unknown> = {
    '@/lib/orders/orderStatus': { canShowShipping },
    '@/lib/supabase/server': { createClient: async () => ({ auth: {
      getUser: async () => ({ data: { user }, error: authError }),
    } }) },
    '@/lib/shopify/admin': {
      getOrdersByEmail: async (email: string) => {
        calls.push(`orders:${email}`);
        return [{ id: 'gid://shopify/Order/1', lineItems: { edges: [] }, processedAt: '2026-01-01', totalPrice: { amount: '33' } }];
      },
      checkIsSubscribed: async () => { calls.push('subscription'); return false; },
      adminGraphQL: async (query: string) => {
        if (query.includes('GetOrderProcessedAt')) {
          calls.push('ownership-read');
          return { data: { order: { email: orderEmail, name: '#A', displayFulfillmentStatus: 'UNFULFILLED', displayFinancialStatus: 'PAID', processedAt: new Date().toISOString() } } };
        }
        assert.match(query, /GetOrderDiscounts/);
        calls.push('discount-read'); return { data: { order: { discountCodes: [] } } };
      },
    },
    '@/lib/shopify/cancellation': {
      paymentFields: 'displayFinancialStatus cancelledAt',
      canRequestCancellation: () => true,
      cancelOrder: async () => { calls.push('cancel-refund'); return { success: true, status: 'completed', refundAmount: '33', refundCurrency: 'USD' }; },
    },
    '@/lib/orders/enrichment': { getOrderProgress: async () => {
      calls.push('progress'); return { preparation:new Map(),shipments:new Map() };
    } },
    '@/lib/orders/status': { aggregateWmsStatus: () => 'placed' },
    '@/lib/shopify/order-utils': { buyerDelivery: () => ({packages:[],wmsStatus:'placed',tracking:null,deliveredAt:null}) },
    '@/lib/shopify/storefront': { storefrontFetch: () => { throw Error('No variants in fixture'); } },
    '@/lib/orders/cancellationWindows': { getCancellationWindows: async () => new Map([['gid://shopify/Order/1', { cancel_until: new Date(Date.now() + 3600000).toISOString(), cancel_pending: false }]]) },
    '@/lib/coupon-config': { COUPONS_ENABLED: false, COUPON_CONFIG: { codePrefix: 'REVIEW-' }, generateCouponCode: () => { calls.push('coupon'); return 'fixture'; } },
    '@/lib/unsubscribe': { generateUnsubscribeUrl: () => 'https://front.invalid/unsubscribe' },
    '@/emails': {
      sendOrderCancellationEmail: async () => { calls.push('email'); },
      sendCouponConfirmationEmail: async () => { calls.push('coupon-email'); },
    },
    '@/lib/supabase/admin': { supabaseAdmin: { from: (table: string) => {
      assert.equal(table, 'storefront_cancel_requests');
      calls.push('cancel-db');
      const chain = {
        select: () => chain, eq: () => chain, in: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        insert: () => { calls.push('insert'); return chain; },
        update: () => { calls.push('update'); return chain; },
        single: async () => ({ data: { id: 'request-a' }, error: null }),
      };
      return chain;
    } } },
  };
  return { calls, deps };
}

test('order handlers reject missing, unconfirmed and rejected sessions before business calls', async () => {
  for (const [user, error] of [
    [null, null], [{ ...buyer, email_confirmed_at: '' }, null],
    [null, { message: 'expired token' }], [null, { message: 'invalid signature' }],
    [buyer, { message: 'authentication failed' }],
  ] as const) {
    for (const route of ['orders', 'track-order', 'cancel-order']) {
      const { deps, calls } = fixture(user, undefined, error);
      const handler = load(`app/api/${route}/route.ts`, deps);
      const response = route === 'orders' ? await handler.GET() : await handler.POST(post({
        email: buyer.email, shopify_order_id: 'gid://shopify/Order/1',
      }));
      assert.equal(response.status, 401, `${route}: ${JSON.stringify(error)}`);
      assert.deepEqual(calls, []);
    }
  }
});

test('own orders use server email; another submitted email never reaches Shopify', async () => {
  const { deps, calls } = fixture(buyer);
  const own = await load('app/api/orders/route.ts', deps).GET();
  assert.equal(own.status, 200);
  assert.equal((await own.json()).orders[0].id, 'gid://shopify/Order/1');
  assert.match(own.headers.get('cache-control') || '', /private, no-store/);
  assert.equal(calls[0], 'orders:buyer@example.invalid'); calls.length = 0;
  const track = load('app/api/track-order/route.ts', deps);
  assert.equal((await track.POST(post({ email: 'other@example.invalid' }))).status, 403);
  assert.deepEqual(calls, []);
  assert.equal((await track.POST(post({ email: ' buyer@example.invalid ' }))).status, 200);
  assert.equal(calls[0], 'orders:buyer@example.invalid');
});

test('another order cannot trigger cancellation, DB writes, coupons or emails', async () => {
  const { deps, calls } = fixture(buyer, 'other@example.invalid');
  const response = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: 'gid://shopify/Order/2' }));
  assert.equal(response.status, 404);
  assert.equal(JSON.stringify(await response.json()).includes('other@example.invalid'), false);
  assert.deepEqual(calls, ['ownership-read']);
});

test('own eligible cancellation still reaches only isolated mutation adapters', async () => {
  const { deps, calls } = fixture(buyer);
  const response = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: 'gid://shopify/Order/1' }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
  for (const action of ['insert', 'cancel-refund', 'update', 'email']) assert.equal(calls.filter(c => c === action).length, 1);
  assert.equal(calls.includes('coupon'), false);
});

test('a pending claim stays pending without issuing a second refund', async () => {
  const { deps, calls } = fixture(buyer);
  deps['@/lib/orders/cancellationWindows'] = { getCancellationWindows: async () =>
    new Map([['gid://shopify/Order/1', { cancel_pending: true }]]) };
  const response = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: 'gid://shopify/Order/1' }));
  assert.equal(response.status, 202);
  assert.equal((await response.json()).status, 'pending');
  assert.deepEqual(calls, ['ownership-read']);
});

async function cancelFixture(options: {
  result?: object | Error;
  claim?: object;
  update?: object | Error;
}) {
  const { deps, calls } = fixture(buyer);
  const patches: { status: string }[] = [];
  const matches: [string, string][] = [];
  const saved = { data: { id: 'request-a' }, error: null };
  deps['@/lib/shopify/cancellation'] = {
    ...deps['@/lib/shopify/cancellation'] as object,
    async cancelOrder() {
      calls.push('cancel-refund');
      if (options.result instanceof Error) throw options.result;
      return options.result ?? { success: true, status: 'completed' };
    },
  };
  deps['@/lib/supabase/admin'] = { supabaseAdmin: { from: (table: string) => {
    assert.equal(table, 'storefront_cancel_requests');
    let write = false;
    const query = {
      insert(row: { status: string }) { assert.equal(row.status, 'pending'); calls.push('insert'); return query; },
      update(row: { status: string }) { patches.push(row); write = true; return query; },
      eq(key: string, value: string) { matches.push([key, value]); return query; },
      select(fields: string) { assert.equal(fields, 'id'); return query; },
      async single() {
        if (!write) return options.claim ?? saved;
        calls.push('save');
        if (options.update instanceof Error) throw options.update;
        return options.update ?? saved;
      },
    };
    return query;
  } } };
  const res = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: 'gid://shopify/Order/1' }));
  return { calls, patches, matches, status: res.status, body: await res.json() };
}

test('a cancellation must own a pending request before attempting a refund', async () => {
  for (const [claim, code] of [
    [{ error: { code: '23505' } }, 202], [{ error: { code: 'PT403' } }, 403],
    [{ error: { code: '23503' } }, 500], [{ data: null }, 500], [{ data: { id: '' } }, 500],
  ] as const) {
    const response = await cancelFixture({ claim });
    assert.equal(response.status, code);
    assert.deepEqual(response.calls, ['ownership-read', 'insert']);
    assert.deepEqual(response.patches, []);
  }
});

test('every outcome is written exactly once, scoped to the original pending claim', async () => {
  for (const [result, expected, code] of [
    [{ success: true, status: 'completed' }, 'approved', 200],
    [{ success: false, error: 'private detail' }, 'review_required', 202],
    [{ success: true }, 'review_required', 202],
    [{ success: false, status: 'failed' }, 'failed', 500],
    [{ success: false, status: 'review_required' }, 'review_required', 202],
    [{ success: false, status: 'refund_completed_cancel_pending' }, 'refund_completed_cancel_pending', 202],
    [new Error('lost response'), 'review_required', 202],
  ] as const) {
    const { status, patches, matches, body, calls } = await cancelFixture({ result });
    assert.equal(status, code);
    assert.deepEqual(patches.map(p => p.status), [expected]);
    assert.deepEqual(matches, [['id', 'request-a'], ['status', 'pending']]);
    assert.deepEqual(calls, ['ownership-read', 'insert', 'cancel-refund', 'save',
      ...(code === 200 ? ['email'] : [])]);
    if (code === 202) assert.equal(body.status, expected);
    assert.doesNotMatch(JSON.stringify(body), /private detail|debug/);
  }
});

test('an unconfirmed result never retries a refund or triggers a replacement or confirmation', async () => {
  for (const update of [
    { data: null, error: { code: '23514' } }, { data: null, error: null },
    { data: { id: 'other' } }, new Error('disconnected'),
  ]) {
    for (const result of [
      { success: true }, { success: false }, { success: false, status: 'review_required' },
      { success: false, status: 'refund_completed_cancel_pending' },
    ]) {
      const response = await cancelFixture({ result, update });
      assert.equal(response.status, 202);
      assert.equal(response.body.success, false);
      assert.equal(response.body.status, 'pending');
      assert.deepEqual(response.calls, ['ownership-read', 'insert', 'cancel-refund', 'save']);
      assert.equal(response.patches.length, 1);
    }
  }
});

test('confirmation timestamp alone cannot distinguish automatic confirmation from mailbox proof', () => {
  // This passing test records the limitation, NOT successful mailbox verification.
  assert.equal(ownership.verifyOrderLookupEmail(buyer, buyer.email).ok, true);
  assert.equal(ownership.verifyOrderLookupEmail({ ...buyer, email: ' ' }, ' ').ok, false);
});

test('OAuth callback permits local destinations and rejects external or malformed next values', async () => {
  let exchangeCalls = 0;
  let signOutCalls = 0;
  let failProfileSave = false;
  let confirmed = true;
  const api = load('app/auth/callback/route.ts', {
    '@/lib/supabase/server': { createClient: async () => ({
      auth: {
        exchangeCodeForSession: async () => { exchangeCalls++; return { data: { user: confirmed ? buyer : { ...buyer, email_confirmed_at: null } }, error: null }; },
        signOut: async (options: { scope: string }) => { assert.equal(options.scope, 'local'); signOutCalls++; },
      },
    }) },
    '@/lib/supabase/admin': { supabaseAdmin: { from(table: string) {
      assert.equal(table, 'storefront_customers');
      return { upsert(row: Record<string, unknown>, options: { onConflict: string; ignoreDuplicates: boolean }) {
        assert.equal(confirmed, true);
        assert.equal(row.id, buyer.id);
        assert.equal(row.email, buyer.email);
        assert.equal(row.marketing_consent, false);
        assert.equal(options.onConflict, 'id');
        assert.equal(options.ignoreDuplicates, true);
        return { error: failProfileSave ? { code: 'test' } : null };
      } };
    } } },
  });
  for (const next of ['https://evil.invalid', '@evil.invalid', '//evil.invalid', '/\\evil.invalid', '\n@evil.invalid']) {
    const response = await api.GET(new Request(`https://front.invalid/auth/callback?code=fixture&next=${encodeURIComponent(next)}`));
    assert.equal(response.headers.get('location'), 'https://front.invalid/account', next);
  }
  const good = await api.GET(new Request('https://front.invalid/auth/callback?code=fixture&next=%2Faccount%3Ftab%3Dorders'));
  assert.equal(good.headers.get('location'), 'https://front.invalid/account?tab=orders');
  const before = exchangeCalls;
  const missing = await api.GET(new Request('https://front.invalid/auth/callback'));
  assert.equal(missing.headers.get('location'), 'https://front.invalid/account/login?error=auth_failed');
  assert.equal(exchangeCalls, before);
  failProfileSave = true;
  const failed = await api.GET(new Request('https://front.invalid/auth/callback?code=fixture'));
  assert.equal(failed.headers.get('location'), 'https://front.invalid/account/login?error=auth_failed');
  assert.equal(signOutCalls, 1);
  confirmed = false;
  const unconfirmed = await api.GET(new Request('https://front.invalid/auth/callback?code=fixture'));
  assert.equal(unconfirmed.headers.get('location'), 'https://front.invalid/account/login?error=auth_failed');
  assert.equal(signOutCalls, 2);
});

test('the cancellation route verifies transactions before notifying or approving, even when Shopify closes the order', async () => {
  const cancellation = await import('../../lib/shopify/cancellation.ts');
  const id = 'gid://shopify/Order/1';
  const money = (amount: string) => ({ presentmentMoney: { currencyCode: 'USD', amount } });
  const sale = { id: 'sale', kind: 'SALE', status: 'SUCCESS', amountSet: money('30') };
  const before = {
    id, test: true, email: buyer.email, name: '#1', displayFulfillmentStatus: 'UNFULFILLED',
    processedAt: '2026-12-29T00:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID',
    netPaymentSet: money('30'), totalReceivedSet: money('30'), totalRefundedSet: money('0'),
    transactions: [sale], transactionsCount: { count: 1, precision: 'EXACT' },
  };
  for (const state of ['FAILURE', 'PENDING', 'SUCCESS', 'LINK_ERROR']) {
    const { deps, calls } = fixture(buyer);
    deps['@/lib/shopify/cancellation'] = cancellation;
    const confirmed = state === 'SUCCESS' || state === 'LINK_ERROR';
    const job = { id: 'job', done: true };
    const after = { ...before, cancelledAt: '2026-12-29T00:01:00Z',
      displayFinancialStatus: confirmed ? 'REFUNDED' : 'PAID',
      totalRefundedSet: money(confirmed ? '30' : '0'), netPaymentSet: money(confirmed ? '0' : '30'),
      transactions: [sale, { ...sale, id: 'refund', kind: 'REFUND', status: confirmed ? 'SUCCESS' : state }],
      transactionsCount: { count: 2, precision: 'EXACT' },
    };
    const steps: string[] = [];
    deps['@/lib/shopify/admin'] = {
      adminGraphQL: async (query: string) => {
        steps.push(query.trim().split(' ')[0]);
        if (query.includes('GetOrderProcessedAt')) return { data: { order: before } };
        if (query.startsWith('mutation')) return { data: { orderCancel: { orderCancelUserErrors: [], job } } };
        return { data: { job, order: after } };
      },
    };
    if (state === 'LINK_ERROR') {
      deps['@/lib/unsubscribe'] = { generateUnsubscribeUrl: () => { throw Error('link configuration'); } };
    }
    const response = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: id }));
    const result = await response.json();
    assert.deepEqual(steps, ['query', 'mutation', 'query']);
    assert.equal(response.status, confirmed ? 200 : 202);
    assert.equal(result.success, confirmed);
    assert.equal(result.refundAmount, confirmed ? '30' : undefined);
    assert.equal(result.refundCurrency, confirmed ? 'USD' : undefined);
    assert.equal(calls.includes('email'), state === 'SUCCESS');
    assert.equal(calls.includes('coupon'), false);
    if (!confirmed) assert.equal(result.status, 'review_required');
  }
});

test('window reads skip cancelled orders, dedupe IDs, and keep unresolved refunds in scope', async () => {
  const calls: string[][] = [];
  const { getCancellationWindows } = load('lib/orders/cancellationWindows.ts', {
    '@/lib/supabase/admin': { supabaseAdmin: { rpc: async (name: string, { p_orders }: { p_orders: { id: string }[] }) => {
      assert.equal(name, 'order_window_states');
      const ids = p_orders.map(order => order.id);
      calls.push(ids);
      return { data: ids.map(id => ({ shopify_id: id, cancel_pending: id === '101', cancel_until: null })) };
    } } },
  });
  const purchase = { processedAt: '2026-12-28T15:01:00Z' };
  const closed = { id: 'closed', ...purchase, cancelledAt: '2026-12-28T15:02:00Z' };
  assert.equal((await getCancellationWindows([closed])).size, 0);
  const windows = await getCancellationWindows([
    closed, { id: 'missing', processedAt: 'invalid' }, { id: '1', ...purchase },
    ...Array.from({ length: 100 }, (_, i) => ({ id: String(i+1), ...purchase })),
    { id: '101', ...purchase, financialStatus: 'REFUNDED' },
  ]);
  assert.deepEqual(calls.map(ids => ids.length), [100, 1]);
  assert.equal(windows.size, 101);
  const pending = { cancelledAt: null, fulfillmentStatus: 'UNFULFILLED', financialStatus: 'REFUNDED',
    cancellationPending: windows.get('101').cancel_pending };
  assert.equal(orderStatus(pending), 'Cancellation pending');
  assert.equal(canReorder(pending), false);
  assert.equal(canReorder({ ...pending, cancelledAt: closed.cancelledAt }), true);
});

test('invalid cancellation evidence leaves order history readable, blocks payment and never reports success', async () => {
  const id = 'gid://shopify/Order/1';
  const row = { shopify_id: id, cancel_pending: false, cancel_until: '2026-12-30T01:00:00Z' };
  for (const response of [
    { data: null }, { data: [] }, { data: [row, row] },
    { data: [{ ...row, cancel_pending: 'false' }] }, { data: [{ ...row, cancel_until: 'unknown' }] },
    { data: [{ ...row, shopify_id: 'unrelated' }] }, { error: { message: 'internal details' } },
  ]) {
    const { deps, calls } = fixture(buyer);
    deps['@/lib/orders/cancellationWindows'] = load('lib/orders/cancellationWindows.ts', {
      '@/lib/supabase/admin': { supabaseAdmin: { rpc: async () => response } },
    });
    deps['@/lib/shopify/admin'] = {
      ...deps['@/lib/shopify/admin'] as object,
      getOrdersByEmail: async () => [{ id, lineItems: { edges: [] }, processedAt: '2026-01-01',
        fulfillmentStatus: 'UNFULFILLED', financialStatus: 'PAID', cancelledAt: null }],
    };
    const orders = await load('app/api/orders/route.ts', deps).GET();
    assert.equal(orders.status, 200);
    const [order] = (await orders.json()).orders;
    assert.equal(order.cancelUntil, null);
    assert.equal(order.cancellationPending, undefined);
    assert.equal(order.cancellationCheckUnavailable, true);
    const cancel = await load('app/api/cancel-order/route.ts', deps).POST(post({ shopify_order_id: id }));
    assert.equal(cancel.status, 503);
    assert.doesNotMatch(await cancel.text(), /internal details/);
    assert.ok(!calls.includes('insert') && !calls.includes('cancel-refund'));
  }
});

test('closed deadlines and invalid cancellation payloads are rejected before creating a claim', async () => {
  const { deps, calls } = fixture(buyer);
  const id = 'gid://shopify/Order/1';
  deps['@/lib/orders/cancellationWindows'] = { getCancellationWindows: async () =>
    new Map([[id, { cancel_pending: false, cancel_until: null }]]) };
  const api = load('app/api/cancel-order/route.ts', deps);
  for (const body of [null, {}, { shopify_order_id: id, reason: {} }]) {
    assert.equal((await api.POST(post(body))).status, 400);
  }
  assert.deepEqual(calls, []);
  assert.equal((await api.POST(post({ shopify_order_id: id }))).status, 403);
  assert.deepEqual(calls, ['ownership-read']);
});

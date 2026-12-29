import assert from 'node:assert/strict';
import test from 'node:test';
import { cancelOrder, canRequestCancellation } from '../../lib/shopify/cancellation.ts';
import { refundUnconfirmed } from '../../lib/orders/orderStatus.ts';

const id = 'gid://shopify/Order/1043';
const job = { id: 'gid://shopify/Job/123', done: true };
const money = (amount: string, currencyCode = 'USD') => ({ presentmentMoney: { amount, currencyCode } });
const sale = { id: 'gid://shopify/OrderTransaction/1', kind: 'SALE', status: 'SUCCESS', amountSet: money('30.0') };
const refund = { ...sale, id: 'gid://shopify/OrderTransaction/2', kind: 'REFUND' };
const paid = {
  id, test: true, cancelledAt: null, displayFinancialStatus: 'PAID',
  totalReceivedSet: money('30.00'), totalRefundedSet: money('0.0'), netPaymentSet: money('30'),
  transactionsCount: { count: 1, precision: 'EXACT' }, transactions: [sale],
};
const refunded = {
  ...paid, cancelledAt: '2026-12-29T08:03:00Z', displayFinancialStatus: 'REFUNDED',
  totalRefundedSet: money('30'), netPaymentSet: money('0.0'),
  transactionsCount: { count: 2, precision: 'EXACT' }, transactions: [sale, refund],
};
type Order = Parameters<typeof cancelOrder>[1];
const accepted = { data: { orderCancel: { job: { ...job, done: false }, orderCancelUserErrors: [] } } };

async function run(before: Order, after: Order, notify = false) {
  const calls: { query: string; variables: Record<string, unknown>; attempts: number }[] = [];
  const result = await cancelOrder(async (query, variables, attempts) => {
    calls.push({ query, variables, attempts });
    return calls.length === 1 ? accepted : { data: { job, order: after } };
  }, before, id);
  assert.equal(calls.length, 2);
  assert.match(calls[0].query, /mutation CustomerCancel/);
  assert.match(calls[0].query, /restock: false/);
  assert.match(calls[0].query, /originalPaymentMethodsRefund: true/);
  assert.deepEqual(calls[0].variables, { id, notify });
  assert.match(calls[1].query, /query CustomerCancelStatus/);
  assert.deepEqual(calls[1].variables, { id, jobId: job.id });
  assert.deepEqual(calls.map(c => c.attempts), [1, 1]);
  return result;
}

test('a confirmed full cancellation matches the original paid amount and the active currency', async () => {
  assert.deepEqual(await run(paid, refunded),
    { success: true, status: 'completed', refundAmount: '30', refundCurrency: 'USD' });
  const euros = (order: Order) => ({
    ...order, test: false, totalReceivedSet: money('30', 'EUR'),
    netPaymentSet: money(order.netPaymentSet.presentmentMoney.amount, 'EUR'),
    totalRefundedSet: money(order.totalRefundedSet.presentmentMoney.amount, 'EUR'),
    transactions: order.transactions.map(tx => ({ ...tx, amountSet: money('30.00', 'EUR') })),
  });
  assert.deepEqual(await run(euros(paid), euros(refunded), true),
    { success: true, status: 'completed', refundAmount: '30', refundCurrency: 'EUR' });
});

test('a split refund must sum exactly and transaction IDs must be distinct', async () => {
  const split = { ...refunded, transactionsCount: { count: 3, precision: 'EXACT' }, transactions: [
    sale, { ...refund, amountSet: money('0.1') }, { ...refund, id: 'gid://shopify/OrderTransaction/3', amountSet: money('29.90') },
  ] };
  assert.equal((await run(paid, split)).status, 'completed');
  split.transactions[2].id = refund.id;
  assert.equal((await run(paid, split)).status, 'review_required');
});

test('a completed job and cancelledAt can coexist with a rejected refund', async () => {
  for (const status of ['FAILURE', 'ERROR', 'PENDING', 'UNKNOWN']) {
    const transactions = [sale, { ...refund, status }];
    const result = await run(paid, { ...paid, cancelledAt: refunded.cancelledAt, transactions,
      transactionsCount: refunded.transactionsCount });
    assert.equal(result.status, 'review_required');
    assert.equal((await run(paid, { ...refunded, transactions })).status, 'review_required');
  }
});

test('no confirmation with partial, mismatched, malformed, or truncated refund records', async () => {
  for (const change of [
    { id: 'gid://shopify/Order/77' }, { test: false }, { displayFinancialStatus: 'PARTIALLY_REFUNDED' },
    { totalReceivedSet: money('29') }, { totalRefundedSet: money('29.99') }, { netPaymentSet: money('0.01') },
    { totalRefundedSet: money('30','EUR') }, { transactions: [sale] },
    { transactionsCount: { count: 2, precision: 'AT_LEAST' } },
    ...[money('0'), money('30.01'), money('29.9999'), money('30.00','CAD'), money('3e1'), money('-30')].map(
      amountSet => ({ transactions: [sale, { ...refund, amountSet }] })),
  ]) {
    assert.equal((await run(paid, { ...refunded, ...change })).status, 'review_required');
  }
});

test('an existing refund, incomplete history, wrong ID or prior cancellation stops before any mutation', async () => {
  let calls = 0;
  for (const order of [refunded, { ...paid, id: id+'0' }, { ...paid, cancelledAt: refunded.cancelledAt },
    { ...paid, totalRefundedSet: money('1') }, { ...paid, netPaymentSet: money('2') },
    { ...paid, transactionsCount: { count: 99, precision: 'EXACT' } },
    { ...paid, transactions: [{ ...refund, status: 'PENDING' }] },
    { ...paid, displayFinancialStatus: 'PARTIALLY_REFUNDED' }]) {
    assert.equal(canRequestCancellation(order, id), false);
    assert.equal((await cancelOrder(async () => { calls++; return accepted; }, order, id)).status, 'failed');
  }
  assert.equal(calls, 0);
});

test('accepted job polls only reads and never approves the refund before the order closes', async () => {
  const calls: string[] = [];
  const result = await cancelOrder(async query => {
    calls.push(query.split(' ')[0]);
    if (calls.length === 1) return accepted;
    if (calls.length === 2) return { data: { job: { ...job, done: false }, order: { ...refunded, cancelledAt: null } } };
    return { data: { job, order: refunded } };
  }, paid, id);
  assert.deepEqual(calls, ['mutation', 'query', 'query']);
  assert.equal(result.status, 'completed');
  for (const cancelledAt of [null, 'invalid']) {
    assert.equal((await run(paid, { ...refunded, cancelledAt })).status, 'refund_completed_cancel_pending');
  }
});

test('ambiguous mutation, lost read or wrong job are retained for review without another mutation', async () => {
  for (const reason of ['timeout', 'lost-read', 'wrong-job', 'missing-job', 'missing-result', 'missing-order']) {
    let writes = 0;
    const result = await cancelOrder(async query => {
      if (query.startsWith('mutation')) {
        writes++;
        if (reason === 'timeout') throw Error('sensitive message');
        if (reason === 'missing-job') return { data: { orderCancel: { job: null, orderCancelUserErrors: [] } } };
        if (reason === 'missing-result') return { data: {} };
        return accepted;
      }
      if (reason === 'lost-read') throw Error('sensitive message');
      return { data: { job: { ...job, id: 'other' }, order: reason === 'missing-order' ? null : refunded } };
    }, paid, id);
    assert.equal(result.status, 'review_required');
    assert.doesNotMatch(JSON.stringify(result), /sensitive/);
    assert.equal(writes, 1);
  }
});

test('payment void is not presented as money returned', async () => {
  const unpaid = { ...paid, displayFinancialStatus: 'PENDING', transactions: [{ ...sale, status: 'FAILURE' }],
    totalReceivedSet: money('0'), netPaymentSet: money('0') };
  const result = await run(unpaid, { ...unpaid, cancelledAt: refunded.cancelledAt, displayFinancialStatus: 'VOIDED' });
  assert.deepEqual(result, { success: true, status: 'completed' });
  assert.equal((await run(paid, { ...refunded, displayFinancialStatus: 'VOIDED' })).status, 'review_required');
});

test('only a cancelled order whose refund is unconfirmed needs a support notice', () => {
  const order = { cancelledAt: refunded.cancelledAt, financialStatus: 'PAID', fulfillmentStatus: 'UNFULFILLED' };
  assert.equal(refundUnconfirmed(order), true);
  assert.equal(refundUnconfirmed({ ...order, cancelledAt: null }), false);
  for (const financialStatus of ['REFUNDED', 'VOIDED']) assert.equal(refundUnconfirmed({ ...order, financialStatus }), false);
});

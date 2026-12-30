import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parse } from 'dotenv';
import { groupStudios } from '../../lib/artists.ts';
import { catalogProfiles } from '../../tests/browser/purchase-fixtures.cjs';
import { withServers } from './artist-server.mjs';
import { interval, pace, round, testClient } from './artist-test.mjs';
import { profileCycles, stage, summarize, until, visit, workload } from './artist-workload.mjs';

const args = process.argv.slice(2);
const test = args.length === 1 && args[0] === '--test';
if (args.length && !test) {
  console.error('Usage: npm run perf:artists [-- --test]');
  process.exit(1);
}

const controller = new AbortController();
const { signal } = controller;
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => controller.abort(new Error('interrupted')));
const report = {
  started: new Date().toISOString(), mode: test ? 'test' : 'mock', shopify: 'mock',
  instances: test ? 1 : 2, reads: [], stages: [], intervals: [], outcome: 'incomplete',
};
const origins = Array.from({ length: report.instances }, () => ({ cycles: profileCycles(), rows: [] }));
let start, client;

// Only the first pass is used to derive expected search, cursor and detail
// results. An invalidation or reread cannot silently change the expectations.
async function read(instance, kind) {
  signal.throwIfAborted();
  const state = origins[instance];
  const market = kind === 'markets';
  const at = performance.now();
  let finish;
  if (!market) {
    try {
      // Use the same monotonic clock as the workload for elapsed cache lifetimes.
      finish = state.cycles.accept(kind, at);
    } catch (error) {
      // Reject before any upstream read. Keep only numeric diagnostics, never a URL or data.
      report.rejectedRead ??= { instance, offset: kind, atSec: round((at - start) / 1000), sinceFirstMs: error.sinceFirstMs };
      throw error;
    }
  }
  const entry = { instance, atSec: round((at - start) / 1000), table: market ? 'markets' : 'profiles',
    ...(!market && { offset: kind }) };
  report.reads.push(entry);
  const response = client ? await client.read(kind) : {
    rows: market ? [{ country: 'US' }] : catalogProfiles(kind, 500),
  };
  const { rows } = response;
  Object.assign(entry, {
    rows: rows.length, bytes: response.bytes ?? Buffer.byteLength(JSON.stringify(rows)),
    ms: response.ms ?? round(performance.now() - at),
  });
  if (finish) {
    if (!state.cycles.passes) state.rows.push(...rows);
    finish(rows.length);
  }
  return rows;
}

function makeCases(rows) {
  const directory = groupStudios(rows);
  const cases = workload(directory);
  report.catalog = { rows: rows.length, studios: directory.studios.length, skipped: cases.skipped };
  return cases;
}

async function mockRun(urls) {
  const cases = makeCases(catalogProfiles(0, 10001));
  if (report.catalog.studios !== 10000 || cases.skipped.length) throw new Error('invalid_fixture');
  report.bursts = [];
  async function burst(temperature) {
    const before = report.reads.length;
    const batch = urls.flatMap(base => Array.from({ length: 24 }, (_, i) =>
      visit(base, cases.pages[i], signal).catch(error => { controller.abort(error); throw error; })));
    const results = await Promise.all(batch);
    const reads = urls.map((_, instance) => report.reads.slice(before)
      .filter(item => item.instance === instance && item.table === 'profiles').length);
    report.bursts.push({ temperature, reads, ...summarize(results) });
    console.log(temperature, '24 simultaneous GETs per server, profile reads', reads);
    if (temperature !== 'refresh' && reads.some(n => n !== (temperature === 'cold' ? 21 : 0))) {
      throw new Error('cache_mismatch');
    }
  }
  await burst('cold');
  await burst('warm');

  for (const visitors of [300, 1000, 3000, 5000, 10000]) {
    const result = await stage({
      name: 'visitors-' + visitors, planned: visitors * 2, urls, cases, controller, report: report.stages,
    });
    if (result.saturated) return;
  }
  // The 300s boundary overlaps the last stage. Count the full cycle, including
  // reads already started by that stage, rather than assuming a fixed order.
  await until(start + 305000, signal);
  await burst('refresh');
  if (origins.some(state => state.cycles.passes !== 2)) throw new Error('missing_refresh');
}

async function testRun(urls) {
  const admit = pace(signal);
  report.admissions = { storefront: admit.stats, test: client.stats };
  let previous = await client.sample();
  async function checkpoint(name, earliest = previous.at + 60000) {
    await until(Math.max(previous.at + 60000, earliest), signal);
    const sample = await client.sample();
    report.intervals.push({ name, ...interval(previous, sample) });
    previous = sample;
    console.log('Measured', name, 'at', Math.round((sample.at - start) / 1000), 's');
  }

  console.log('TEST read-only. Collecting 60 seconds of idle baseline…');
  await checkpoint('baseline');
  await admit();
  let cases;
  const cold = await visit(urls[0], { route: 'directory', path: '/artists' }, signal, () => {
    if (origins[0].cycles.passes !== 1) throw new Error('missing_cold_read');
    cases = makeCases(origins[0].rows);
    return cases.pages[0];
  });
  report.cold = summarize([cold]);
  const coldDone = performance.now();
  await until(coldDone + 1000, signal);
  // Cold GET + 59 warm requests, then 180, 300 and 60 after natural expiry.
  for (const [name, rps, seconds] of [['warm-1', 1, 59], ['warm-3', 3, 60], ['warm-5', 5, 60], ['refresh-1', 1, 60]]) {
    if (name === 'refresh-1') {
      await checkpoint('idle-1');
      await checkpoint('idle-2', coldDone + 305000);
      if (origins[0].cycles.passes !== 1) throw new Error('unexpected_reload');
    }
    const result = await stage({ name, planned: rps * seconds, seconds, urls, cases, controller, admit, report: report.stages });
    if (result.saturated) throw new Error('test_overload');
    await checkpoint(name);
  }
  await checkpoint('cooldown');
  if (origins[0].cycles.passes !== 2) throw new Error('missing_refresh');
}

try {
  if (test) client = testClient(parse(await readFile(new URL('../../.env.local', import.meta.url))), signal);
  await withServers(report.instances, read, controller, async urls => {
    start = performance.now();
    await (test ? testRun : mockRun)(urls);
  });
  report.outcome = report.stages.every(stage => stage.passed) ? 'within_targets' : 'capacity_limit';
  if (report.outcome === 'capacity_limit') process.exitCode = 2;
} catch (error) {
  const cause = signal.reason ?? error;
  controller.abort(cause);
  // Never serialize exception text, response bodies, request URLs or headers.
  const allowed = [
    'not_test', 'not_test_key', 'unexpected_projection', 'no_markets', 'invalid_offset', 'invalid_interval',
    'blocked_route', 'blocked_upstream', 'blocked_build_request', 'metrics_unavailable', 'interrupted',
    'next_spawn', 'next_build', 'next_start_timeout', 'next_exit', 'test_overload', 'invalid_fixture',
    'invalid_cold_page', 'unknown_profile_page', 'duplicate_profile_reload', 'early_profile_reload',
    'missing_cold_read', 'cache_mismatch', 'unexpected_reload', 'missing_refresh',
    'error_page', 'admin_visible', 'wrong_artists', 'wrong_spotlight',
  ];
  report.failure = allowed.includes(cause.message) || /^http_\d{3}$/.test(cause.message)
    ? cause.message : cause.name === 'TimeoutError' ? 'timeout' : 'request_or_setup_failed';
  console.error('Stopped:', report.failure);
  process.exitCode = 1;
} finally {
  report.passes = origins.map(item => item.cycles.passes);
  report.finished = new Date().toISOString();
  const output = 'scratch/local/artist-perf-' + report.mode + '-' + Date.now() + '.json';
  await mkdir('scratch/local', { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(report.outcome, output);
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { groupStudios } from '../../lib/artists.ts';
import { catalogProfiles, graphql } from '../browser/purchase-fixtures.cjs';
import { classify, marketPath, profilePath } from '../../scripts/performance/artist-origin.cjs';
import { interval, pace, parseCounters, parseMounts, testClient } from '../../scripts/performance/artist-test.mjs';
import { distribution, profileCycles, stage, validateBody, visit, workload } from '../../scripts/performance/artist-workload.mjs';

const origin = 'https://supabase.invalid';
test('the isolated app can request only fixture Shopify and exact bounded profile/market reads', () => {
  assert.equal(classify(new URL(profilePath(500), origin), 'GET'), 500);
  assert.equal(classify(new URL(marketPath, origin), 'GET'), 'markets');
  assert.equal(classify(new URL('https://fixture.myshopify.com/api/2026-10/graphql.json'), 'POST'), 'shopify');
  for (const path of [
    profilePath(0).replace('avatar_url', 'email'), profilePath(0) + '&limit=500',
    profilePath(0).replace('limit=500', 'limit=501'), marketPath.replace('active', 'all'),
    '/rest/v1/orders', 'https://real.example' + marketPath, 'https://supabase.invalid.evil.test' + marketPath,
  ]) assert.throws(() => classify(new URL(path, origin), 'GET'));
  assert.throws(() => classify(new URL(profilePath(0), origin), 'POST'));
  for (const offset of [-500, 1, 10500, NaN, Infinity]) assert.throws(() => profilePath(offset));
});

test('the preload serves fixtures without falling back to network or shell credentials', async () => {
  const blocked = new Set<string>();
  const isolated = { fetch: async (): Promise<Response> => assert.fail('network fallback') };
  runInNewContext(readFileSync('scripts/performance/artist-preload.cjs', 'utf8'), {
    process: { env: {} }, console: { error: (code: string) => blocked.add(code) },
    URL, Response, global: isolated,
    require: (name: string) => name === './artist-origin.cjs' ? { classify } : { catalogProfiles, graphql },
  });
  const request: typeof fetch = isolated.fetch;
  const profiles = await request(origin + profilePath(500));
  assert.equal((await profiles.json()).length, 500);
  const fixture = 'https://fixture.myshopify.com/api/2026-10/graphql.json';
  const shop = await request(fixture, { method: 'POST', body: JSON.stringify({ query: 'query GetShelfProducts {}' }) });
  assert.equal(shop.status, 200);
  await assert.rejects(request(fixture, { method: 'POST', body: '{"query":"mutation Create {}"}' }));
  await assert.rejects(request('https://external.example/rest/v1/artist_accounts'));
  await assert.rejects(request(origin + marketPath, { method: 'POST' }));
  assert.deepEqual([...blocked], ['ARTIST_PERF_BLOCKED']);
});

test('TEST validates the target and key before I/O, never follows redirects and never retries', async t => {
  const ref = 'zijvqethklunvydtqmak';
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://' + ref + '.supabase.co',
    NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN: 'blank-seoul-dev.myshopify.com',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture.' + Buffer.from(JSON.stringify({ ref, role: 'service_role' })).toString('base64url') + '.invalid',
  };
  const signal = new AbortController().signal;
  let status = 429;
  const stub = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, env.NEXT_PUBLIC_SUPABASE_URL + profilePath(0));
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    return Response.json([{ email: 'unexpected' }], { status });
  });
  assert.throws(() => testClient({ ...env, NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL + '/other' }, signal));
  assert.throws(() => testClient({ ...env, SUPABASE_SERVICE_ROLE_KEY: 'invalid' }, signal));
  const client = testClient(env, signal);
  await assert.rejects(client.read('/rest/v1/orders'));
  assert.equal(stub.mock.callCount(), 0);
  for (status of [429, 503, 302, 200]) await assert.rejects(client.read(0), status === 200 ? /projection/ : /http_/);
  assert.equal(stub.mock.callCount(), 4);
});

test('concurrent admissions never allow more than five starts per rolling second', async () => {
  let now = 0;
  const controller = new AbortController();
  const admit = pace(controller.signal, () => now, async (ms = 0) => { now += ms; });
  const starts = await Promise.all(Array.from({ length: 36 }, async () => { await admit(); return now; }));
  for (let i = 5; i < starts.length; i++) assert.ok(starts[i] - starts[i - 5] >= 1000);
  assert.deepEqual(admit.stats, { total: 36, peakPerSecond: 5 });
  controller.abort();
  await assert.rejects(admit());
});

test('monitoring uses elapsed time, reports resets as unknown and drops private labels', () => {
  const sample = (i: number) => ({
    at: i * 60000, ms: 200,
    counters: parseCounters([
      'node_cpu_seconds_total{mode="idle"} ' + i * 40,
      'node_cpu_seconds_total{mode="user"} ' + i * 17,
      'node_cpu_seconds_total{mode="iowait"} ' + i * 3,
      'node_disk_reads_completed_total{device="private"} ' + i * 120,
      'node_disk_written_bytes_total{device="private"} ' + i * 60000,
      'pg_stat_database_blks_hit_total{server="private"} ' + i * 99,
      'pg_stat_database_blks_read_total{server="private"} ' + i,
      'pg_stat_database_temp_files_total{server="private"} ' + (3 - i),
    ].join('\n')),
  });
  const stats = interval(sample(1), sample(2));
  assert.equal(stats.cpuBusyPct, 28.33);
  assert.equal(stats.ioWaitPct, 5);
  assert.equal(stats.cacheHitPct, 99);
  assert.equal(stats.tempFiles, null);
  assert.equal(stats.tempBytes, null);
  assert.equal(stats.disks[0].readIOPS, 2);
  assert.equal(stats.disks[0].writeBytesPerSec, 1000);
  assert.ok(!JSON.stringify(stats).includes('private'));
  assert.throws(() => parseCounters('unavailable'));
});

test('ten visits exercise all five journeys and reject incorrect successful responses', async () => {
  const cases = workload(groupStudios(catalogProfiles(9900, 101)));
  assert.deepEqual(cases.skipped, []);
  const actions = Array.from({ length: 10 }, (_, i) => cases.action(i));
  assert.deepEqual(actions.map(action => action.route), [
    'directory', 'directory', 'search', 'directory', 'detail', 'home', 'directory', 'search', 'spotlight', 'detail',
  ]);
  assert.equal(cases.pages[2].artists.length, 4);
  assert.match(actions[8].path, /after=/);
  const { artists, nextAfter } = actions[8];
  validateBody(actions[8], JSON.stringify({ artists, nextAfter }));
  assert.throws(() => validateBody(actions[8], JSON.stringify({ artists: artists.slice(1), nextAfter })));
  assert.throws(() => validateBody(actions[8], JSON.stringify({ artists, nextAfter, data: [] })));
  const markup = '<h1>Meet Our Makers &amp; Brands</h1>' +
    cases.pages[2].artists.map(({ slug }) => '<a href="/artists/' + slug + '"></a>').join('') + '</html>';
  validateBody(cases.pages[2], markup);
  validateBody(cases.pages[2], '<template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template>' + markup);
  assert.throws(() => validateBody(cases.pages[2], '<template data-dgst="12345"></template>' + markup));
  assert.throws(() => validateBody(cases.pages[2], markup + '관리자 모드'));
  assert.throws(() => validateBody(cases.pages[2], markup + markup));
  assert.throws(() => validateBody(cases.pages[2], '<section role="alert">Retry</section>'));
  await assert.rejects(visit('http://127.0.0.1:3001', { path: '//outside.test/' }, new AbortController().signal), /blocked_route/);
  const empty = workload(groupStudios([]));
  assert.ok(empty.skipped.includes('detail'));
  assert.equal(empty.action(8).path, '/api/artists/spotlight');
});

test('stop scheduling immediately on a bad response, accounting for incomplete work', async t => {
  const controller = new AbortController();
  const stub = t.mock.method(globalThis, 'fetch', async () => new Response('unavailable', { status: 503 }));
  const report: { started: number; failed: number; notIssued: number; missedByWindow: unknown[] }[] = [];
  await assert.rejects(stage({
    name: 'stop', planned: 5, seconds: 1, urls: ['http://127.0.0.1:3001'],
    cases: workload(groupStudios([])), controller, report, admit: pace(controller.signal),
  }));
  assert.equal(stub.mock.callCount(), 1);
  assert.equal(report[0].started, 1);
  assert.equal(report[0].failed, 1);
  assert.equal(report[0].notIssued, 4);
  assert.deepEqual(report[0].missedByWindow, [{ busy: 0, late: 0 }]);
  assert.deepEqual(distribution(Array.from({ length: 100 }, (_, i) => 100 - i)),
    { count: 100, p50: 50, p95: 95, p99: 99, max: 100 });
});

test('cache checks require a single scan and tolerate only distinct expired pages in any order', () => {
  const check = profileCycles();
  assert.equal(check.passes, 0);
  assert.throws(() => check.accept(500, 0), /invalid_cold_page/);
  check.accept(0, 0)(500);
  check.accept(500, 10)(3);
  assert.equal(check.passes, 1);
  assert.throws(() => check.accept(500, 300009.25),
    { message: 'early_profile_reload', sinceFirstMs: 299999.25 });
  check.accept(500, 300010)(3);
  assert.equal(check.passes, 1);
  assert.throws(() => check.accept(500, 300011),
    { message: 'duplicate_profile_reload', sinceFirstMs: 300001 });
  assert.throws(() => check.accept(1000, 300011), /unknown_profile_page/);
  check.accept(0, 300012)(500);
  assert.equal(check.passes, 2);
  assert.throws(() => check.accept(0, 600015));
});

test('stale market lookups from the artist pages share the DB read even after the response', async () => {
  const { outputText } = ts.transpileModule(readFileSync('lib/markets/registry.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  let requests = 0;
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    abortSignal() { return this; },
    async retry() {
      requests++;
      await delay;
      return { data: [{ country: 'US' }] };
    },
  };
  const background: Promise<string[]>[] = [];
  const cache = {
    unstable_cache: (load: () => Promise<string[]>) => async () => {
      background.push(load());
      return ['US'];
    },
  };
  const loaded: { activeCountries?: () => Promise<string[]> } = {};
  runInNewContext(outputText, {
    exports: loaded, AbortSignal,
    require: (name: string) => name === 'next/cache' ? cache : { supabaseAdmin: { from: () => query } },
  });
  for (let i = 0; i < 10; i++) assert.deepEqual(await loaded.activeCountries!(), ['US']);
  assert.equal(requests, 1);
  release();
  await Promise.all(background);
  await loaded.activeCountries!();
  assert.equal(requests, 2);
});

test('disk labels distinguish /data from the root partition without inferring unknown mounts', () => {
  const root = 'node_filesystem_size_bytes{device="/dev/nvme0n1p2",mountpoint="/"} 1000';
  const data = 'node_filesystem_size_bytes{device="/dev/nvme1n1",mountpoint="/data"} 1000';
  const other = 'node_filesystem_size_bytes{device="/dev/sda1",mountpoint="/private"} 1000';
  const mounts = parseMounts([root, data, other].join('\n'));
  assert.equal(mounts.get('nvme0n1'), '/');
  assert.equal(mounts.get('nvme1n1'), '/data');
  assert.equal(mounts.has('sda'), false);
  assert.equal(parseMounts(root + '\n' + data.replace('nvme1n1', 'nvme0n1p3')).get('nvme0n1'), null);
});

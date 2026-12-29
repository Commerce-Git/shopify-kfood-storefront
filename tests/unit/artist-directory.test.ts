import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { findStudio, groupStudios, type ArtistAccount } from '../../lib/artists.ts';
import { artistWorks, countArtistWorks, latestArtistIds } from '../../lib/shopify/artist-products.ts';
import { SHOPIFY_API_VERSION } from '../../lib/shopify/version.ts';

process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN = 'fixture.myshopify.com';
process.env.NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN = 'offline';

function account(name: string, english = name): ArtistAccount {
  return { artist_name: name, artist_name_en: english, avatar_url: null };
}

function listing(id: number, vendor = 'Studio') {
  return { id: String(id), vendor, availableForSale: id % 2 === 0 };
}

function page(source: ReturnType<typeof listing>[], after: string | null, first: number) {
  const start = Number(after);
  const nodes = source.slice(start, start + first);
  return {
    nodes,
    edges: nodes.map((node, i) => ({ cursor: String(start + i + 1), node })),
    pageInfo: { hasNextPage: start + nodes.length < source.length, endCursor: String(start + nodes.length) },
  };
}

test('the artist page can initialize before a hot refresh supplies the count export', async () => {
  const fileName = 'app/artists/[slug]/page.tsx';
  const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
    fileName,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const shopify: { countArtistWorks?: typeof countArtistWorks } = {};
  const callbacks: (typeof countArtistWorks)[] = [];
  const cache = { unstable_cache(fn: typeof countArtistWorks) {
    assert.equal(typeof fn, 'function');
    callbacks.push(fn);
    return fn;
  } };
  runInNewContext(outputText, {
    exports: {}, process: { env: {} },
    require(name: string) {
      if (name === 'next/cache') return cache;
      if (name === '@/lib/shopify/artist-products') return shopify;
      return {};
    },
  });
  shopify.countArtistWorks = async (country, vendors) => country === 'DE' && vendors[0] === 'Maker' ? 65 : 0;
  assert.equal(await callbacks[0]('DE', ['Maker']), 65);
});

test('only DB profiles are reachable, including empty studios, Korean aliases and former vendor spellings', t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected catalog request'); });
  const directory = groupStudios([account('블랭크서울','BlankSeoul'), account('새작가','New Studio'), account('Empty')]);
  assert.deepEqual(directory.studios.map(s => s.profile.nameEn), ['BlankSeoul', 'Empty', 'New Studio']);
  assert.equal(findStudio(directory, 'blank-seoul-dev'), undefined);
  assert.equal(directory.byVendor.get('Blank Seoul Dev'), undefined);
  assert.equal(directory.byVendor.get('Blank Seoul'), directory.byVendor.get('BlankSeoul'));
  assert.equal(findStudio(directory, encodeURIComponent('새작가')), findStudio(directory, 'new-studio'));
  assert.equal(findStudio(directory, '%invalid'), undefined);
  assert.equal(directory.byVendor.get(''), undefined);
  assert.equal(fetch.mock.callCount(), 0);
});

test('admin mode never becomes a studio, a translated URL or a vendor match', () => {
  const admin = '📋 관리자 모드 (전체 상품)';
  const directory = groupStudios([
    account(admin, 'Internal Dashboard'),
    account('Another Alias', '관리자 모드'),
    { artist_name: null, artist_name_en: admin, avatar_url: null },
    account('__ALL__'),
    account(' __all__ '),
    account('관리자모드'),
    account('Former selector', '＿＿ＡＬＬ＿＿'),
    account('Empty Maker'),
  ]);
  assert.deepEqual(directory.studios.map(s => s.profile.name), ['Empty Maker']);
  for (const slug of ['관리자-모드-전체-상품', '관리자-모드', 'internal-dashboard', 'another-alias']) {
    assert.equal(findStudio(directory, encodeURIComponent(slug)), undefined);
  }
  assert.deepEqual([...directory.byVendor.keys()], ['Empty Maker']);
});

test('a primary account slug takes precedence over another account’s translated name', () => {
  const directory = groupStudios([account('새작가', 'Existing'), account('Existing')]);
  assert.equal(findStudio(directory, 'existing')?.profile.name, 'Existing');
  assert.equal(directory.byVendor.get('Existing')?.profile.name, 'Existing');
  assert.deepEqual(findStudio(directory, '새작가')?.vendors, ['새작가']);
});

for (const count of [0, 1, 48, 49, 65, 101, 250, 251, 1000, 10000]) {
  test('country-specific works and count for ' + count + ' listings', async t => {
    const source = Array.from({length:count}, (_, i) => listing(i));
    let grids = 0;
    let counts = 0;
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      assert.ok(url.includes('/api/' + SHOPIFY_API_VERSION + '/'));
      const { query, variables } = JSON.parse(String(init.body));
      assert.equal(variables.country, 'NL');
      assert.equal(variables.filter, 'vendor:"Studio"');
      assert.match(query, /query: \$filter/);
      const countOnly = query.includes('ArtistWorkCount');
      if (countOnly) {
        counts++;
        assert.match(query, /first: 250/);
        assert.doesNotMatch(query, /variants|images/);
        assert.equal(init.cache, 'no-store');
      } else {
        grids++;
        assert.equal(variables.first, 49);
      }
      return Response.json({data:{products:page(source,variables.after,countOnly ? 250 : variables.first)}});
    });
    const first = await artistWorks('NL', ['Studio'], null);
    assert.equal(first.products.length, Math.min(count, 48));
    assert.equal(grids, 1);
    assert.equal(counts, 0);
    assert.equal(first.next, count > 48 ? '48' : null);
    if (count > 48) {
      const [a,b] = await Promise.all([countArtistWorks('NL', ['Studio']), countArtistWorks('NL', ['Studio'])]);
      assert.equal(a, count);
      assert.equal(b, a);
      assert.equal(counts, Math.ceil(count / 250));
      const second = await artistWorks('NL', ['Studio'], first.next);
      assert.equal(second.products[0].id, '48');
    }
  });
}

test('vendor near matches, duplicate IDs and sold out works are handled consistently across page boundaries', async t => {
  const correct = Array.from({length:52}, (_,i) => listing(i, i % 2 ? 'Blank Seoul' : 'BlankSeoul'));
  const unrelated = Array.from({length:62}, (_,i) => listing(i+100, 'Blank Seoul Dev'));
  const source = [...unrelated, ...correct.slice(0,20),correct[2],...correct.slice(20),...unrelated];
  const vendors = ['Blank Seoul', 'BlankSeoul'];
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    const { variables } = JSON.parse(String(init.body));
    assert.equal(variables.filter,'vendor:"Blank Seoul" OR vendor:"BlankSeoul"');
    return Response.json({data:{products:page(source,variables.after,variables.first || 250)}});
  });
  const first = await artistWorks('DE',vendors,null);
  const last = await artistWorks('DE',vendors,first.next);
  assert.equal(first.products.length,48);
  assert.equal(first.products[1].availableForSale,false);
  assert.deepEqual([...first.products,...last.products],correct);
  assert.equal(last.next,null);
  assert.equal(await countArtistWorks('DE',vendors),52);
});

test('an entire 10,000-work catalog with similar vendors paginates without gaps or duplicate products', async t => {
  const vendors = ['Maker', 'Maker Studio'];
  const originals = Array.from({ length: 10000 }, (_, i) => listing(i, vendors[i % 2]));
  const other = (i: number) => listing(i + originals.length, 'Maker Studio Outlet');
  const source = originals.flatMap((item, i) => i % 6 ? [item] : [other(i), item]);
  source.push(...Array.from({ length: 99 }, (_, i) => other(i + originals.length)));
  let countRequests = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    if (!variables.first) countRequests++;
    return Response.json({ data: { products: page(source, variables.after, variables.first ?? 250) } });
  });
  const seen: string[] = [];
  let after: string | null = null;
  let pages = 0;
  do {
    const result = await artistWorks('SE', vendors, after);
    assert.ok(++pages <= Math.ceil(originals.length / 48));
    assert.equal(result.products.length, Math.min(48, originals.length - seen.length));
    seen.push(...result.products.map(product => product.id));
    after = result.next;
  } while (after);
  assert.deepEqual(seen, originals.map(item => item.id));
  assert.equal(countRequests, 0);
  assert.equal(await countArtistWorks('SE', vendors), originals.length);
  assert.equal(countRequests, Math.ceil(source.length / 250));
});

test('followed studios are batched, filter unrelated products and stop after three distinct IDs', async t => {
  const {studios}=groupStudios(Array.from({length:21},(_,i)=>account('S'+i)));
  const stub=t.mock.method(globalThis, 'fetch', async (_url:string,init:RequestInit)=>{
    const {query,variables}=JSON.parse(String(init.body));
    assert.match(query, /query FollowedArtistWorks/);
    assert.equal(variables.country,'DE');
    const filters=Object.keys(variables).filter(k=>k.startsWith('filter'));
    assert.ok(filters.length<=10);
    const data: Record<string,unknown> = {};
    filters.forEach((key,i)=>{
      const name=JSON.parse(variables[key].slice('vendor:'.length));
      const after=variables['after'+i];
      const source=name==='S0' ? [listing(7,'S0 Dev'),listing(1,name),listing(1,name),listing(2,name),listing(3,name),listing(4,name)] :
        name==='S1' ? [] : [listing(1,name),listing(2,name),listing(3,name),listing(4,name)];
      data['s'+i]=page(source,after,after?250:3);
    });
    return Response.json({data});
  });
  const result=await latestArtistIds('DE',studios);
  assert.deepEqual([...result.get('s0')!],['1','2','3']);
  assert.deepEqual([...result.get('s1')!],[]);
  assert.equal(result.size,21);
  assert.equal(stub.mock.callCount(),4);
  assert.equal((await latestArtistIds('DE',[])).size,0);
  assert.equal(stub.mock.callCount(),4);
});

test('invalid cursors and upstream failures never produce a partial or zero count', async t => {
  const partial={...page([listing(1)],null,1),pageInfo:{hasNextPage:true,endCursor:'same'}};
  const stub=t.mock.method(globalThis,'fetch',async ()=>Response.json({data:{products:partial,s0:partial}}));
  await assert.rejects(countArtistWorks('SE',['Studio']), /cursor/);
  assert.equal(stub.mock.callCount(),2);
  await assert.rejects(artistWorks('SE',['Studio'],'same'),/cursor/);
  await assert.rejects(latestArtistIds('SE',groupStudios([account('Studio')]).studios),/cursor/);
  stub.mock.mockImplementation(async ()=>Response.json({}, {status:503}));
  await assert.rejects(countArtistWorks('SE',['Studio']),/503/);
  await assert.rejects(artistWorks('SE',['Studio'],null),/503/);
  await assert.rejects(artistWorks('SE',[],null),/Missing/);
});

test('concurrent counts are isolated per market and studio, then released', async t => {
  const stub = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    const source = variables.country==='DE' ? [] : [listing(1)];
    return Response.json({ data: { products: page(source,null,250) } });
  });
  const results = await Promise.all([
    countArtistWorks('US',['Studio']),countArtistWorks('DE',['Studio']),countArtistWorks('US',['Other']),
  ]);
  assert.deepEqual(results,[1,0,0]);
  await countArtistWorks('US',['Studio']);
  assert.equal(stub.mock.callCount(),4);
});

async function directoryFixture() {
  const { outputText } = ts.transpileModule(readFileSync('lib/artist-directory.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const head = Array.from({ length: 500 }, (_, i) => account('Studio ' + i));
  const source = { now: 0, last: 'Before', fail: false, delay: undefined as Promise<void> | undefined };
  const stale = new Set<number>();
  const background: Promise<void>[] = [];
  const entries = new Map<number, unknown>();
  const checks: number[] = [];
  const offsets: number[] = [];
  const query = {
    select(fields: string) {
      assert.equal(fields, 'artist_name, artist_name_en, avatar_url');
      return this;
    },
    order(field: string) { assert.equal(field, 'id'); return this; },
    range(start: number, end: number) {
      offsets.push(start);
      assert.equal(end - start, 499);
      return this;
    },
    abortSignal(signal: AbortSignal) { assert.ok(signal instanceof AbortSignal); return this; },
    async retry(enabled: boolean) {
      assert.equal(enabled, false);
      const offset = offsets.at(-1);
      if (source.delay) await source.delay;
      if (!offset) return { data: head };
      return source.fail ? { error: { code: 'unavailable' } } : { data: [account(source.last)] };
    },
  };
  const loaded: { artistDirectory?: () => Promise<ReturnType<typeof groupStudios> | null> } = {};
  const deps: Record<string, unknown> = {
    'node:crypto': await import('node:crypto'),
    'react': { cache: (fn: unknown) => fn },
    'next/cache': { unstable_cache: (fn: (offset: number) => Promise<unknown>, _key: string[], options: { revalidate: number; tags: string[] }) => {
      assert.equal(options.revalidate, 300);
      assert.equal(options.tags.join(','), 'artist-profiles');
      return async (offset: number) => {
        checks.push(offset);
        if (!entries.has(offset)) entries.set(offset, await fn(offset));
        else if (stale.has(offset)) {
          // Each request that hits a stale Next entry can start a new callback.
          background.push(fn(offset).then(value => {
            entries.set(offset, value);
            stale.delete(offset);
          }).catch(() => {}));
        }
        return entries.get(offset);
      };
    } },
    './artist-cache': await import('../../lib/artist-cache.ts'),
    './artists': { groupStudios },
    './supabase/admin': { supabaseAdmin: { from: () => query } },
  };
  runInNewContext(outputText, {
    Date: { now: () => source.now }, exports: loaded, process: { env: {} }, AbortSignal, require: (name: string) => deps[name],
    console: { error() {} },
  });
  return { read: loaded.artistDirectory!, source, offsets, checks, entries, stale, background };
}

test('directory rebuilds only when a page changes and never publishes a partially failed read', async () => {
  const { read, source, offsets, checks, entries } = await directoryFixture();
  const [one, two] = await Promise.all([read(), read()]);
  assert.deepEqual(offsets, [0,500]);
  assert.equal(one, two);
  assert.equal(one?.studios.length, 501);
  assert.equal(await read(), one);
  assert.deepEqual(checks, [0, 500, 0]);
  // An explicit tag purge can return identical first-page content at the same instant.
  entries.clear();
  assert.equal(await read(), one);
  assert.deepEqual(checks.slice(-2), [0, 500]);
  entries.clear();
  source.fail = true;
  assert.equal(await read(), null);
  source.fail = false;
  source.last = 'After';
  const next = await read();
  assert.notEqual(next, one);
  assert.ok(next?.byVendor.has('After'));
  assert.ok(!next?.byVendor.has('Before'));
});

test('directory cannot hide an older tail page behind a fresher first page', async () => {
  const { read, source, checks, entries } = await directoryFixture();
  const before = await read();
  source.now = 100000;
  entries.delete(0);
  assert.equal(await read(), before);
  assert.deepEqual(checks, [0, 500, 0, 500]);
  source.now = 299999;
  assert.equal(await read(), before);
  assert.equal(checks.length, 5);

  // Next can serve stale data once while revalidating it in the background.
  source.now = 300000;
  assert.equal(await read(), before);
  assert.deepEqual(checks.slice(-2), [0, 500]);
  source.last = 'Refreshed';
  entries.delete(500);
  const next = await read();
  assert.ok(next?.byVendor.has('Refreshed'));
  assert.ok(!next?.byVendor.has('Before'));
  assert.equal(await read(), next);
  assert.deepEqual(checks.slice(-3), [0, 500, 0]);
});

test('stale hits share one complete directory during background refresh and release it on failure', async () => {
  const { read, source, stale, offsets, background, entries } = await directoryFixture();
  const before = await read();
  source.now = 300001;
  source.last = 'Updated';
  stale.add(0);
  stale.add(500);
  let release!: () => void;
  source.delay = new Promise<void>(resolve => { release = resolve; });
  for (let i = 0; i < 24; i++) assert.equal(await read(), before);
  assert.deepEqual(offsets, [0, 500, 0, 500]);
  release();
  await Promise.all(background);
  const changed = await read();
  assert.ok(changed?.byVendor.has('Updated'));
  assert.ok(!changed?.byVendor.has('Before'));

  source.now += 300001;
  source.fail = true;
  stale.add(500);
  source.delay = new Promise<void>(resolve => { release = resolve; });
  assert.equal(await read(), changed);
  assert.equal(await read(), changed);
  assert.equal(offsets.length, 5);
  release();
  await Promise.all(background);
  source.fail = false;
  source.last = 'Recovered';
  stale.clear();
  entries.clear();
  assert.ok((await read())?.byVendor.has('Recovered'));
});

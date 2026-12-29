import { setTimeout as wait } from 'node:timers/promises';
import { marketPath, profilePath } from './artist-origin.cjs';

const project = 'zijvqethklunvydtqmak';
const origin = 'https://' + project + '.supabase.co';
const metricsPath = '/customer/v1/privileged/metrics';

export const round = n => Math.round(n * 100) / 100;

// Serialize admissions, not responses. One window for all TEST reads including
// monitoring, and another for requests to the loopback storefront.
export function pace(signal, now = () => performance.now(), sleep = ms => wait(ms, undefined, { signal })) {
  const starts = [];
  const stats = { total: 0, peakPerSecond: 0 };
  let tail = Promise.resolve();
  const admit = () => {
    tail = tail.then(async () => {
      signal.throwIfAborted();
      if (starts.length === 5) {
        const next = starts.shift() + 1001;
        while (now() < next) await sleep(Math.ceil(next - now()));
      }
      const time = now();
      starts.push(time);
      stats.total++;
      stats.peakPerSecond = Math.max(stats.peakPerSecond, starts.filter(t => time - t < 1000).length);
    });
    return tail;
  };
  return Object.assign(admit, { stats });
}

export function checkStatus(status) {
  if (status !== 200) throw new Error('http_' + status);
}

export function testClient(env, signal) {
  if (env.NEXT_PUBLIC_SUPABASE_URL !== origin || env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN !== 'blank-seoul-dev.myshopify.com') {
    throw new Error('not_test');
  }
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    // A configuration consistency check only. Authentication is done by TEST.
    const { role, ref } = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (ref !== project || role !== 'service_role') throw new Error();
  } catch { throw new Error('not_test_key'); }

  const admit = pace(signal);
  async function get(path, metrics = false) {
    await admit();
    signal.throwIfAborted();
    const deadline = AbortSignal.timeout(metrics ? 8000 : 3900);
    const headers = metrics
      ? { Authorization: 'Basic ' + Buffer.from('service_role:' + key).toString('base64') }
      : { apikey: key, Authorization: 'Bearer ' + key };
    const start = performance.now();
    const response = await fetch(origin + path, {
      method: 'GET', headers, redirect: 'manual', signal: AbortSignal.any([signal, deadline]),
    });
    checkStatus(response.status);
    const text = await response.text();
    return { text, ms: round(performance.now() - start) };
  }

  return {
    stats: admit.stats,
    async read(kind) {
      const market = kind === 'markets';
      const { text, ms } = await get(market ? marketPath : profilePath(kind));
      const rows = JSON.parse(text);
      const fields = market ? ['country'] : ['artist_name', 'artist_name_en', 'avatar_url'];
      if (!Array.isArray(rows) || rows.length > 500 || rows.some(row =>
        !row || Object.keys(row).length !== fields.length || fields.some(field =>
          !(field in row) || (row[field] !== null && typeof row[field] !== 'string')) ||
        (market && !/^[A-Z]{2}$/.test(row.country)))) throw new Error('unexpected_projection');
      if (market && !rows.length) throw new Error('no_markets');
      return { rows, bytes: Buffer.byteLength(text), ms };
    },
    async sample() {
      const { text, ms } = await get(metricsPath, true);
      return { at: performance.now(), ms, counters: parseCounters(text), mounts: parseMounts(text) };
    },
  };
}

// Match the root and data mounts to whole-device counters. Do not attribute
// I/O to a mount if the mapping is ambiguous or changed during an interval.
export function parseMounts(text) {
  const mounts = new Map();
  for (const line of text.split('\n')) {
    if (!line.startsWith('node_filesystem_size_bytes{')) continue;
    const device = line.match(/\bdevice="(?:\/dev\/)?(nvme\d+n\d+|[vs]d[a-z])(?:p?\d+)?"/)?.[1];
    const mount = line.match(/\bmountpoint="(\/|\/data)"/)?.[1];
    if (device && mount) mounts.set(device, mounts.has(device) && mounts.get(device) !== mount ? null : mount);
  }
  return mounts;
}

// Labels can contain private identifiers. Only aggregated deltas and verified
// root/data mount names leave this module.
const disk = ['reads_completed_total', 'writes_completed_total', 'read_bytes_total', 'written_bytes_total', 'io_time_seconds_total'];
const pg = ['blks_hit_total', 'blks_read_total', 'temp_files_total', 'temp_bytes_total'];

export function parseCounters(text) {
  const counters = new Map();
  for (const line of text.split('\n')) {
    const match = /^(node_cpu_seconds_total|node_disk_\w+|pg_stat_database_\w+)\{(.+)\}\s+(\S+)/.exec(line);
    if (!match || !Number.isFinite(Number(match[3]))) continue;
    const [, name, labels, value] = match;
    let group;
    if (name === 'node_cpu_seconds_total') {
      group = 'cpu:' + labels.match(/\bmode="(\w+)"/)?.[1];
    } else if (name.startsWith('node_disk_') && disk.includes(name.slice(10))) {
      const device = labels.match(/\bdevice="([\w-]+)"/)?.[1];
      if (!device) continue;
      group = device + ':' + name.slice(10);
    } else if (name.startsWith('pg_stat_database_') && pg.includes(name.slice(17))) {
      group = name.slice(17);
    } else continue;
    if (!counters.has(group)) counters.set(group, new Map());
    counters.get(group).set(labels, Number(value));
  }
  if (!counters.has('cpu:idle') || !counters.has(pg[0]) ||
      ![...counters.keys()].some(key => key.endsWith(':' + disk[0]))) throw new Error('metrics_unavailable');
  return counters;
}

export function interval(previous, current) {
  const seconds = (current.at - previous.at) / 1000;
  if (seconds <= 0) throw new Error('invalid_interval');
  const keys = [...new Set([...previous.counters.keys(), ...current.counters.keys()])];
  const delta = key => {
    const a = previous.counters.get(key);
    const b = current.counters.get(key);
    if (!a || !b || a.size !== b.size) return NaN;
    let total = 0;
    for (const [label, value] of b) {
      if (!a.has(label) || value < a.get(label)) return NaN;
      total += value - a.get(label);
    }
    return total;
  };
  const cpu = keys.filter(key => key.startsWith('cpu:')).reduce((sum, key) => sum + delta(key), 0);
  const [hits, reads, tempFiles, tempBytes] = pg.map(delta);
  const devices = keys.filter(key => key.endsWith(':' + disk[0])).map(key => key.split(':')[0]).sort();
  // Missing or reset counters are unknown (JSON null), never zero.
  const number = n => Number.isFinite(n) ? round(n) : null;
  return {
    seconds: round(seconds), scrapeMs: current.ms,
    cpuBusyPct: number(100 * (cpu - delta('cpu:idle') - delta('cpu:iowait')) / cpu),
    ioWaitPct: number(100 * delta('cpu:iowait') / cpu),
    cacheHitPct: number(100 * hits / (hits + reads)), blocksRead: number(reads),
    blocksHit: number(hits), tempFiles: number(tempFiles), tempBytes: number(tempBytes),
    disks: devices.map(device => {
      const [r, w, rb, wb, busy] = disk.map(name => delta(device + ':' + name) / seconds);
      const mount = previous.mounts?.get(device);
      return {
        mount: mount && current.mounts?.get(device) === mount ? mount : null,
        readIOPS: number(r), writeIOPS: number(w), readBytesPerSec: number(rb),
        writeBytesPerSec: number(wb), busyPct: number(100 * busy),
      };
    }),
  };
}

import { setTimeout as wait } from 'node:timers/promises';
import { directoryHref, directoryPage, otherMakers, spotlightPage } from '../../lib/artist-pages.ts';
import { checkStatus, round } from './artist-test.mjs';

// Cold pages must be contiguous. At natural expiry Next can refresh pages
// out of order. Reject early/duplicate reads before touching the upstream.
export function profileCycles() {
  const first = new Map();
  const refreshed = new Set();
  let next = 0;
  return {
    get passes() { return next !== null ? 0 : refreshed.size === first.size ? 2 : 1; },
    accept(offset, now) {
      if (next !== null) {
        if (offset !== next || first.has(offset)) throw new Error('invalid_cold_page');
        first.set(offset, now);
        return size => { next = size < 500 ? null : offset + 500; };
      }
      if (!first.has(offset)) throw new Error('unknown_profile_page');
      const elapsed = now - first.get(offset);
      if (refreshed.has(offset) || elapsed < 300000) {
        const reason = refreshed.has(offset) ? 'duplicate_profile_reload' : 'early_profile_reload';
        throw Object.assign(new Error(reason), { sinceFirstMs: round(elapsed) });
      }
      refreshed.add(offset);
      return () => {};
    },
  };
}

const listing = (directory, page, q = '') => ({
  route: q ? 'search' : 'directory', path: directoryHref(q, page),
  artists: directoryPage(directory, { page: String(page), q }).artists,
});

export function workload(directory) {
  const { studios } = directory;
  const { pageCount } = directoryPage(directory, {});
  const pages = Array.from({ length: pageCount }, (_, i) => listing(directory, i + 1));
  const first = spotlightPage(directory);
  const after = first.nextAfter;
  const home = { route: 'home', path: '/', artists: first.artists };
  const spotlight = {
    route: 'spotlight', path: '/api/artists/spotlight' + (after ? '?after=' + encodeURIComponent(after) : ''),
    ...spotlightPage(directory, after),
  };
  // Keep only route labels in the report. TEST names and cursors stay in memory.
  const names = studios.flatMap(({ profile }) => [profile.nameEn, profile.name]);
  const ko = names.find(s => /[가-힣]/.test(s));
  const en = names.find(s => /[a-z]/i.test(s));
  const searches = [ko || names[0], en || names.at(-1)].map(q => listing(directory, 1, q || 'nonexistent'));
  const details = [];
  for (const index of new Set([0, Math.floor(studios.length / 2), studios.length - 1])) {
    const studio = studios[index];
    if (studio) details.push({
      route: 'detail', path: '/artists/' + encodeURIComponent(studio.profile.slug),
      name: studio.profile.name, artists: otherMakers(directory, studio),
    });
  }
  const skipped = [];
  if (pageCount < 2) skipped.push('second_page');
  if (!after) skipped.push('after_cursor');
  if (!ko) skipped.push('korean_name');
  if (!en) skipped.push('english_name');
  if (!details.length) skipped.push('detail');
  return {
    skipped, pages,
    action(index) {
      const cycle = Math.floor(index / 10);
      const slot = index % 10;
      if (slot === 2 || slot === 7) return searches[slot === 2 ? 0 : 1];
      if (slot === 4 || slot === 9) return details[(cycle + slot) % details.length] ?? pages[0];
      if (slot === 5) return home;
      if (slot === 8) return spotlight;
      return pages[(cycle * 4 + [0, 1, 3, 6].indexOf(slot)) % pageCount];
    },
  };
}

function html(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
  return value.replace(/[&<>"']/g, char => entities[char]);
}

export function validateBody(action, body) {
  if (/관리자[\s_-]*모드|__ALL__/i.test(body)) throw new Error('admin_visible');
  if (action.route === 'spotlight') {
    const json = JSON.parse(body);
    if (Object.keys(json).length !== 2 || json.nextAfter !== action.nextAfter || !Array.isArray(json.artists) ||
        json.artists.length !== action.artists.length || json.artists.some((row, i) =>
          Object.keys(row).length !== 5 ||
          ['slug', 'name', 'nameEn', 'avatar', 'location'].some(key => row[key] !== action.artists[i][key]))) {
      throw new Error('wrong_spotlight');
    }
    return;
  }
  const marker = {
    home: action.artists.length ? 'id="ateliers"' : 'Made in Korea. Shipped from Korea.',
    directory: 'Meet Our Makers &amp; Brands', search: 'Search artist by studio name...', detail: 'Studio Works',
  }[action.route];
  if (!body.includes('</html>') || !body.includes(marker) || /role="alert"|data-dgst=(?!"BAILOUT_TO_CLIENT_SIDE_RENDERING")/.test(body) ||
      (action.name && body.match(/<h1\b[^>]*>([^<]+)<\/h1>/)?.[1] !== html(action.name))) {
    throw new Error('error_page');
  }
  const links = [...body.matchAll(/href="\/artists\/([^"?]+)"/g)].map(match => decodeURIComponent(match[1]));
  if (new Set(links).size !== links.length || links.length !== action.artists.length ||
      links.some((slug, i) => slug !== action.artists[i].slug)) throw new Error('wrong_artists');
}

export async function visit(base, action, signal, expected = () => action) {
  const url = new URL(action.path, base);
  if (url.origin !== base || url.hostname !== '127.0.0.1' || !/^\/(?:artists(?:\/[^/]+)?|api\/artists\/spotlight)?$/.test(url.pathname)) {
    throw new Error('blocked_route');
  }
  const start = performance.now();
  const response = await fetch(url, {
    method: 'GET', redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  checkStatus(response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  const ms = performance.now() - start;
  validateBody(expected(), bytes.toString());
  return { ms, bytes: bytes.length, route: action.route };
}

export function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = pct => sorted.length ? round(sorted[Math.ceil(sorted.length * pct / 100) - 1]) : null;
  return { count: sorted.length, p50: at(50), p95: at(95), p99: at(99), max: at(100) };
}

export function summarize(results) {
  const routes = {};
  for (const { route, ms, bytes } of results) {
    (routes[route] ??= []).push({ ms, bytes });
  }
  return {
    latencyMs: distribution(results.map(r => r.ms)),
    routes: Object.fromEntries(Object.entries(routes).map(([key, rows]) => [key, {
      latencyMs: distribution(rows.map(r => r.ms)), decodedBytes: distribution(rows.map(r => r.bytes)),
    }])),
  };
}

export async function until(at, signal) {
  signal.throwIfAborted();
  while (performance.now() < at) await wait(Math.ceil(at - performance.now()), undefined, { signal });
}

// Open-loop arrivals. Do not hide saturation by slowing the sender or sending a
// backlog in a burst. Distinguish unissued, dropped and failed requests.
export async function stage({ name, planned, seconds = 60, urls, cases, controller, admit, report }) {
  const { signal } = controller;
  const results = [], lag = [], windows = [];
  const active = new Set();
  const stats = { name, planned, targetRps: round(planned / seconds), started: 0, late: 0, busy: 0, maxConcurrent: 0 };
  const start = performance.now();
  let windowStart = 0;
  let lastBusy = 0, lastLate = 0;
  const missedByWindow = [];
  function closeWindow() {
    windows.push(distribution(results.slice(windowStart).map(r => r.ms)).p95);
    // Latency alone hides requests the client could not start during a brief spike.
    missedByWindow.push({ busy: stats.busy - lastBusy, late: stats.late - lastLate });
    lastBusy = stats.busy;
    lastLate = stats.late;
    windowStart = results.length;
  }
  try {
    for (let i = 0; i < planned; i++) {
      const due = start + i * seconds * 1000 / planned;
      await until(due, signal);
      if (admit) await admit();
      signal.throwIfAborted();
      if (due - start >= (windows.length + 1) * 10000) closeWindow();
      if (stats.late + stats.busy > planned * 0.01 || windows.slice(-2).filter(n => n > 1500).length === 2) break;
      const behind = performance.now() - due;
      if (behind > 100 && !admit) { stats.late++; continue; }
      if (active.size >= 64) { stats.busy++; continue; }
      lag.push(behind);
      // Alternate per visit and rotate after each mix so both servers see every route.
      const base = urls[(i + Math.floor(i / 10)) % urls.length];
      stats.started++;
      const task = visit(base, cases.action(i), signal)
        .then(result => {
          if (i === 0) stats.firstMs = round(result.ms);
          results.push(result);
        })
        .catch(error => controller.abort(error))
        .finally(() => active.delete(task));
      active.add(task);
      stats.maxConcurrent = Math.max(stats.maxConcurrent, active.size);
    }
    if (stats.started + stats.busy + stats.late === planned) await until(start + seconds * 1000, signal);
  } finally {
    await Promise.all(active);
    closeWindow();
    const elapsed = (performance.now() - start) / 1000;
    const notIssued = planned - stats.started - stats.late - stats.busy;
    const failed = stats.started - results.length;
    const { latencyMs, routes } = summarize(results);
    const saturated = notIssued > 0 || stats.late + stats.busy > planned * 0.01 ||
      windows.some((value, i) => value > 500 && windows[i - 1] > 500);
    Object.assign(stats, {
      completed: results.length, failed, notIssued, elapsedSec: round(elapsed),
      completedRps: round(results.length / elapsed), lagMs: distribution(lag),
      latencyMs, routes, windowP95Ms: windows, missedByWindow, saturated,
      passed: !saturated && results.length === planned && latencyMs.p95 <= 500 && latencyMs.p99 <= 1500,
    });
    report.push(stats);
    console.log(name, results.length + '/' + planned, stats.completedRps, 'req/s, p95', latencyMs.p95, 'ms, p99', latencyMs.p99, 'ms');
  }
  signal.throwIfAborted();
  return stats;
}

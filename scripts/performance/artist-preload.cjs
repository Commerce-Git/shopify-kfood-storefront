// Loaded before Next wraps fetch. No real credentials, fallback fetch or network
// calls here. The parent serves bounded reads over the child process IPC pipe.
/* eslint-disable @typescript-eslint/no-require-imports -- Synchronous Node --require preload. */
const { classify } = require('./artist-origin.cjs');
const { graphql, catalogProfiles } = require('../../tests/browser/purchase-fixtures.cjs');
/* eslint-enable @typescript-eslint/no-require-imports */

let serial = 0;
const pending = new Map();
if (process.env.ARTIST_PERF_SERVER) {
  process.on('message', ({ reply, rows }) => {
    pending.get(reply)?.(rows);
    pending.delete(reply);
  });
}

global.fetch = async (input, init) => {
  try {
    const kind = classify(new URL(input.url ?? input), init?.method ?? input.method ?? 'GET');
    if (kind === 'shopify') {
      const { query, variables } = JSON.parse(init.body);
      if (!/\bquery\s+(GetShelfProducts|ArtistWorks|ArtistWorkCount)\b/.test(query) || /\bmutation\b/.test(query)) {
        throw new Error('blocked_graphql');
      }
      return Response.json(graphql(query, variables));
    }
    // Build workers always see fixtures. Runtime instances have no direct DB access.
    if (!process.env.ARTIST_PERF_SERVER) {
      return Response.json(kind === 'markets' ? [{ country: 'US' }] : catalogProfiles(kind, 500));
    }
    const id = ++serial;
    const rows = await new Promise(resolve => {
      pending.set(id, resolve);
      process.send({ id, kind });
    });
    if (!rows || init?.signal?.aborted) throw new Error('read_failed');
    return Response.json(rows);
  } catch {
    if (process.env.ARTIST_PERF_SERVER) process.send({ blocked: true });
    else console.error('ARTIST_PERF_BLOCKED');
    throw new Error('Artist performance check rejected an upstream request');
  }
};

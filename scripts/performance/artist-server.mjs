import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const preload = fileURLToPath(new URL('./artist-preload.cjs', import.meta.url));

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function prepare(dir, build) {
  await mkdir(dir);
  for (const entry of ['package.json', 'package-lock.json', 'next.config.ts', 'tsconfig.json',
    'public', ...(build ? [] : ['postcss.config.mjs', 'app', 'lib', 'emails', 'proxy.ts'])]) {
    await cp(join(root, entry), join(dir, entry), { recursive: true });
  }
  await symlink(resolve(root, 'node_modules'), join(dir, 'node_modules'), 'junction');
  if (build) {
    const from = join(build, '.next-offline');
    await cp(from, join(dir, '.next-offline'), {
      recursive: true, filter: path => path !== join(from, 'cache'),
    });
  }
}

// Compile from a source allowlist. Never load the working tree's .env files,
// .next output or data cache. Each next start has its own writable build copy.
export async function withServers(count, read, controller, run) {
  const tmp = await mkdtemp(join(tmpdir(), 'blank-artists-'));
  const children = new Set();
  const { signal } = controller;
  let closing = false;

  function next(dir, args, instance) {
    const building = instance === undefined;
    const timeout = AbortSignal.timeout(building ? 240000 : 30000);
    const options = {
      cwd: dir,
      env: {
        PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp, NODE_ENV: 'production', CI: '1',
        NEXT_TELEMETRY_DISABLED: '1', STOREFRONT_OFFLINE_CHECK: '1',
        NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.invalid',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture-anon', SUPABASE_SERVICE_ROLE_KEY: 'fixture-only',
        NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN: 'fixture.myshopify.com',
        NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN: 'fixture-token',
        NEXT_PUBLIC_STORE_LAUNCH_STATUS: 'live', NEXT_PUBLIC_SITE_URL: 'http://localhost:3001',
        RESEND_API_KEY: 're_offline_placeholder',
        NODE_OPTIONS: '--require=' + JSON.stringify(preload),
        ...(!building && { ARTIST_PERF_SERVER: '1' }),
      },
      stdio: ['ignore', 'pipe', 'pipe', ...(building ? [] : ['ipc'])],
    };
    const cli = [process.execPath, 'node_modules/next/dist/bin/next', ...args];
    // The macOS profile also blocks non-fetch clients. IPC is inherited.
    const child = process.platform === 'darwin'
      ? spawn('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network-outbound)', ...cli], options)
      : spawn(cli[0], cli.slice(1), options);
    children.add(child);
    const abort = code => controller.abort(new Error(code));
    child.on('error', () => abort('next_spawn'));
    child.on('message', async ({ id, kind, blocked }) => {
      if (closing || signal.aborted) return;
      if (blocked) return abort('blocked_upstream');
      try {
        const rows = await read(instance, kind);
        if (child.connected) child.send({ reply: id, rows });
      } catch (error) {
        controller.abort(error);
      }
    });
    return new Promise((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      const late = () => abort('next_start_timeout');
      signal.addEventListener('abort', cancel, { once: true });
      timeout.addEventListener('abort', late, { once: true });
      function ready() {
        timeout.removeEventListener('abort', late);
        signal.removeEventListener('abort', cancel);
        resolve();
      }
      for (const pipe of [child.stdout, child.stderr]) {
        pipe.on('data', chunk => {
          // Discard child output: production logs can include paths or names.
          if (chunk.includes('ARTIST_PERF_BLOCKED')) abort('blocked_build_request');
          if (!building && chunk.includes('Ready in')) ready();
        });
      }
      child.on('close', code => {
        children.delete(child);
        if (building && !code) ready();
        else if (!closing) abort(building ? 'next_build' : 'next_exit');
      });
      if (signal.aborted) cancel();
    });
  }

  try {
    const build = join(tmp, 'build');
    console.log('Building an isolated Next production server with fixture credentials…');
    await prepare(build);
    signal.throwIfAborted();
    await next(build, ['build', '--webpack']);
    const urls = [];
    for (let i = 0; i < count; i++) {
      const dir = join(tmp, 'server-' + i);
      await prepare(dir, build);
      const port = await freePort();
      signal.throwIfAborted();
      await next(dir, ['start', '--hostname', '127.0.0.1', '--port', String(port)], i);
      urls.push('http://127.0.0.1:' + port);
    }
    await run(urls);
    signal.throwIfAborted();
  } finally {
    closing = true;
    await Promise.all([...children].map(async child => {
      const done = once(child, 'close').catch(() => {});
      child.kill('SIGTERM');
      const kill = setTimeout(() => child.kill('SIGKILL'), 4000);
      await done;
      clearTimeout(kill);
    }));
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
const testPort = '3001', livePort = '3000';

function settings(live: boolean) {
  return [
    'NEXT_PUBLIC_SUPABASE_URL=https://' + (live ? 'feezosccyvecmrhqrkgl' : 'zijvqethklunvydtqmak') + '.supabase.co',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_fixture',
    'SUPABASE_SERVICE_ROLE_KEY=sb_secret_fixture',
    'NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN=' + (live ? 'tv7r0x-zn' : 'blank-seoul-dev') + '.myshopify.com',
    'SHOPIFY_CLIENT_ID=fixture',
    'SHOPIFY_CLIENT_SECRET=private-fixture-' + (live ? 'prod' : 'test'),
    'REVALIDATE_SECRET=private-fixture',
    'NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN=private-fixture',
    'NEXT_PUBLIC_SITE_URL=' + (live ? 'https://blankseoul.com' : 'http://localhost:3001'),
    'NEXT_PUBLIC_ADMIN_API_URL=http://localhost:' + (live ? 3002 : 3003),
    live ? '' : 'TEST_ONLY=private-fixture',
  ].join('\n');
}

// Exercise the installed Next env loader, including its forced reload, without starting a server.
function workspace(t: test.TestContext) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'local-next-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (file: string, data: string) => writeFileSync(path.join(cwd, file), data);
  mkdirSync(path.join(cwd, 'scripts'));
  copyFileSync('scripts/run-next.mjs', path.join(cwd, 'scripts/run-next.mjs'));
  mkdirSync(path.join(cwd, 'node_modules/next/dist/bin'), { recursive: true });
  for (const pkg of ['dotenv', '@next']) symlinkSync(path.resolve('node_modules', pkg), path.join(cwd, 'node_modules', pkg));
  write('node_modules/next/dist/bin/next', `
    const { loadEnvConfig } = require('@next/env');
    const { mkdirSync, writeFileSync } = require('node:fs');
    const [command, ...args] = process.argv.slice(2);
    loadEnvConfig('.', command === 'dev', console, true);
    const e = process.env;
    if (command === 'build' && !args.includes('--help')) {
      mkdirSync('.next', { recursive: true });
      writeFileSync('.next/BUILD_ID', 'fixture');
    }
    console.log('NEXT', JSON.stringify([command, args, Boolean(e.TEST_ONLY), Boolean(e.SHELL_ONLY),
      e.SHOPIFY_CLIENT_SECRET === 'private-fixture-prod', e.BYPASS_AUTH === 'true', e.VERCEL_ENV]));
  `);
  function run(name: string, env: Record<string,string> = {}, extra: string[] = []) {
    const [node, ...command] = scripts[name].split(' ');
    assert.equal(node, 'node');
    const result = spawnSync(process.execPath, [...command, ...extra], {
      cwd, encoding: 'utf8', timeout: 10000,
      env: { PATH: process.env.PATH, NODE_ENV: 'development', SHELL_ONLY: 'private-fixture', ...env },
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /private-fixture|sb_secret_fixture/);
    if (result.status !== 0) {
      assert.doesNotMatch(result.stdout, /^NEXT /m);
      return result.stderr;
    }
    return JSON.parse(result.stdout.split('NEXT ')[1]);
  }
  return { write, run };
}

test('local dev, build and start are TEST only, even without a live file', t => {
  const { write, run } = workspace(t);
  write('.env.local', settings(false));
  assert.deepEqual(run('dev'), ['dev', ['-p', testPort], true, false, false, false, null]);
  assert.match(run('start'), /npm run build/);
  assert.deepEqual(run('build', {}, ['--webpack']), ['build', ['--webpack'], true, false, false, false, null]);
  assert.deepEqual(run('start'), ['start', ['-p', testPort], true, false, false, false, null]);
  write('.next/BUILD_ID', 'unknown');
  run('build', {}, ['--help']);
  assert.match(run('start'), /npm run build/);
  assert.match(run('prod'), /\.env\.live\.local/);
});

test('live aliases load only live values and block fallback to TEST or shell values', t => {
  const { write, run } = workspace(t);
  assert.equal(scripts['dev:prod'], scripts.prod);
  write('.env.live.local', settings(true));
  const expected = ['dev', ['-p', livePort], false, false, true, false, null];
  assert.deepEqual(run('prod'), expected);
  assert.match(run('dev'), /\.env\.local/);
  write('.env.local', settings(false));
  assert.deepEqual(run('dev:prod'), expected);
  write('.env.live.local', settings(true).replace('SHOPIFY_CLIENT_SECRET=', 'OTHER='));
  assert.match(run('prod', { SHOPIFY_CLIENT_SECRET: 'private-fixture' }), /SHOPIFY_CLIENT_SECRET/);
});

test('wrong target, crossed credentials, old files and conflicting shell fail before Next', t => {
  const { write, run } = workspace(t);
  write('.env.local', settings(true));
  assert.match(run('build'), /NEXT_PUBLIC_SUPABASE_URL/);
  write('.env.local', settings(false).replace('blank-seoul-dev', 'tv7r0x-zn'));
  assert.match(run('dev'), /SHOPIFY/);
  const wrong = Buffer.from(JSON.stringify({ ref: 'wrong', role: 'service_role' })).toString('base64url');
  write('.env.local', settings(false).replace('sb_secret_fixture', 'header.' + wrong + '.sig'));
  assert.match(run('dev'), /SUPABASE_SERVICE_ROLE_KEY/);
  write('.env.local', settings(false));
  assert.match(run('dev', { SUPABASE_SERVICE_ROLE_KEY: 'private-fixture' }), /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(run('build', { DB_ENV: 'prod' }), /TEST/);
  assert.match(run('build', { VERCEL: '1', VERCEL_ENV: 'production' }), /Vercel and local/);
  write('.env.production.local', 'OLD=private-fixture');
  assert.match(run('build'), /\.env\.production\.local/);
});

test('hosted builds use injected values without local files', t => {
  const { run } = workspace(t);
  for (const stage of ['preview', 'production']) {
    assert.deepEqual(run('build', { VERCEL: '1', VERCEL_ENV: stage }),
      ['build', [], false, true, false, false, stage]);
  }
});

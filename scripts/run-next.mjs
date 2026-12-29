// Local commands select one data environment. Vercel supplies its own build environment.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'dotenv';

const [mode, ...args] = process.argv.slice(2);
const live = mode === 'prod';
const command = live ? 'dev' : mode;
const port = live ? '3000' : '3001';
const file = live ? '.env.live.local' : '.env.local';
const target = live ? 'prod' : 'test';
const automaticFiles = ['.env.production.local', '.env.production', '.env.development.local', '.env.development', '.env'];

function localSettings() {
  if (!live && (process.env.VERCEL_ENV === 'production' || process.env.NEXT_PUBLIC_APP_ENV === 'production' ||
    ['prod', 'production'].includes(process.env.DB_ENV))) throw new Error('Production shell detected for TEST');
  // These files are loaded automatically by Next, including during a local build.
  for (const name of automaticFiles) {
    if (existsSync(name)) throw new Error(`Unexpected ${name}. Use .env.local (TEST) and .env.live.local (PROD).`);
  }
  if (!existsSync(file)) throw new Error('Missing ' + file);
  const env = parse(readFileSync(file));
  const ref = live ? 'feezosccyvecmrhqrkgl' : 'zijvqethklunvydtqmak';
  const expected = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://' + ref + '.supabase.co',
    NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN: live ? 'tv7r0x-zn.myshopify.com' : 'blank-seoul-dev.myshopify.com',
    NEXT_PUBLIC_SITE_URL: live ? 'https://blankseoul.com' : 'http://localhost:3001',
    NEXT_PUBLIC_ADMIN_API_URL: live ? 'http://localhost:3002' : 'http://localhost:3003',
  };
  const required = ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SHOPIFY_STOREFRONT_TOKEN',
    'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'REVALIDATE_SECRET'];
  for (const [key, value] of Object.entries(expected)) {
    if (env[key]?.replace(/\/$/, '') !== value) throw new Error(`Invalid ${key} in ${file}`);
  }
  for (const key of required) {
    if (!env[key]?.trim()) throw new Error(`Missing ${key} in ${file}`);
  }
  // Legacy Supabase keys carry the project and role. Opaque keys only identify the key type.
  for (const [name, role, prefix] of [
    ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon', 'sb_publishable_'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'service_role', 'sb_secret_'],
  ]) {
    if (env[name].startsWith(prefix) && env[name].length > prefix.length) continue;
    try {
      const claims = JSON.parse(Buffer.from(env[name].split('.')[1], 'base64url').toString());
      if (claims.ref !== ref || claims.role !== role) throw new Error();
    } catch {
      throw new Error(`Invalid ${name} in ${file}`);
    }
  }
  for (const key of [...Object.keys(expected), ...required]) {
    if (process.env[key] && process.env[key] !== env[key]) throw new Error('Conflicting shell variable: ' + key);
  }

  // Next dev also reads .env.local. Reserve test-only names without inheriting their values.
  if (live && existsSync('.env.local')) {
    for (const key of Object.keys(parse(readFileSync('.env.local')))) env[key] ??= '';
  }
  return env;
}

function prepareLocal() {
  const env = localSettings();
  // Do not inherit optional integration secrets from the calling shell.
  for (const key of Object.keys(process.env)) {
    if (!/^(PATH|HOME|USER|PWD|SHELL|TMPDIR|TEMP|TMP|SystemRoot|LANG|LC_.*|TZ|TERM|CI|NO_COLOR|FORCE_COLOR|NODE_OPTIONS|NEXT_TELEMETRY_DISABLED)$/i.test(key)) delete process.env[key];
  }
  Object.assign(process.env, env);

  // NEXT_PUBLIC_* is compiled into assets. Never start an old, unidentified build as TEST.
  const id = '.next/BUILD_ID';
  const marker = '.next/local-test-build';
  if (mode === 'start' && (!existsSync(id) || !existsSync(marker) || readFileSync(id, 'utf8') !== readFileSync(marker, 'utf8'))) {
    throw new Error('Run npm run build for TEST before npm start.');
  }
  if (mode === 'build') {
    const previous = existsSync(id) && readFileSync(id, 'utf8');
    process.once('exit', code => {
      if (code !== 0 || !existsSync(id)) return;
      const current = readFileSync(id, 'utf8');
      if (current && current !== previous) writeFileSync(marker, current);
    });
  }
  const customPort = args.some(arg => /^(-p|--port(?:=|$))/.test(arg));
  if (command !== 'build' && !customPort) args.unshift('-p', port);
  const address = command === 'build' || customPort ? '' : ' :' + port;
  console.log(`[storefront] ${target.toUpperCase()} | next ${command}${address} | ${file} | Supabase + Shopify`);
  if (live) console.warn('PROD uses real data. Writes and external requests are possible.');
}

try {
  if (!['dev', 'prod', 'build', 'start'].includes(mode)) throw new Error('Expected dev, prod, build or start');
  if (process.env.VERCEL === '1') {
    if (command === 'dev' || ['.env.local', '.env.live.local', ...automaticFiles].some(existsSync)) {
      throw new Error('Do not mix Vercel and local settings. Check VERCEL and local environment files.');
    }
  } else prepareLocal();
} catch (error) {
  console.error('[environment]', error.message);
  process.exit(1);
}

process.argv = [process.execPath, process.argv[1], command, ...args];
await import('next/dist/bin/next');

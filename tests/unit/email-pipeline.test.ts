import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createElement, type ComponentType } from 'react';
import { render } from 'react-email';
import ts from 'typescript';
import { EMAIL_TEMPLATES, EXTERNAL_CHANNELS } from '../../emails/pipeline-config.ts';
import * as senders from '../../emails/senders.ts';
import { BUSINESS } from '../../lib/config/business.ts';
import { COUPON_DISCOUNT_LABEL } from '../../lib/coupon-config.ts';

const templates = 'emails/templates';
const origin = 'https://preview.example.invalid';
const require = createRequire(import.meta.url);

// Node's type stripping does not load TSX. Compile the local templates with a synthetic
// environment and the real renderer, without starting a server or importing a mail client.
function preview(file: string, mode: 'production' | 'development' = 'production', exportName = 'default') {
  const cache = new Map<string, Record<string, unknown>>();
  function load(path: string): Record<string, unknown> {
    if (cache.has(path)) return cache.get(path)!;
    const filename = existsSync(path + '.tsx') ? path + '.tsx' : path + '.ts';
    const exports: Record<string, unknown> = {};
    cache.set(path, exports);
    const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    runInNewContext(outputText, {
      exports, URL,
      process: { env: { NODE_ENV: mode, NEXT_PUBLIC_SITE_URL: origin + '/' } },
      require(name: string) {
        if (['react', 'react/jsx-runtime', 'react-email'].includes(name)) return require(name);
        assert.ok(name.startsWith('.'), name);
        return load(resolve(dirname(filename), name.replace(/\.ts$/, '')));
      },
    });
    return exports;
  }
  return load(resolve(templates, file))[exportName] as ComponentType<Record<string, string>>;
}

test('email preview lists each real template and its entry points without claiming external delivery', async () => {
  const registry = Object.values(EMAIL_TEMPLATES);
  assert.deepEqual(registry.map(t => t.file + '.tsx').sort(),
    readdirSync(templates).filter(f => f.endsWith('Email.tsx')).sort());
  const dashboard = await render(createElement(preview('00_PipelineStatus')));
  for (const item of registry) {
    assert.ok(dashboard.includes(item.file + '.tsx'));
    for (const path of item.entries) assert.ok(existsSync(path), path);
  }
  for (const channel of EXTERNAL_CHANNELS) assert.ok(dashboard.includes(channel.owner));
  assert.doesNotMatch(dashboard, /crisp\.chat|Crisp SDK|SHOPIFY ACTIVE/i);
});

test('current senders stay paused and artist broadcasts have their own dispatch path', async () => {
  assert.equal(senders.IS_MARKETING_EMAIL_ENABLED, false);
  assert.equal(EMAIL_TEMPLATES.artist_drop.state, 'dispatch');
  for (const [key, send] of [
    ['review_request', senders.sendReviewRequestEmail],
    ['coupon_confirmation', senders.sendCouponConfirmationEmail],
    ['coupon_reminder', senders.sendCouponReminderEmail],
    ['order_cancellation', senders.sendOrderCancellationEmail],
  ] as const) {
    assert.equal(EMAIL_TEMPLATES[key].state, 'paused');
    assert.equal(await send(), null);
  }
});

test('customer emails keep seller details, caller unsubscribe URLs and the configured coupon amount', async () => {
  const links = {
    unsubscribeUrl: origin + '/unsubscribe?token=review',
    unsubscribeArtistUrl: origin + '/unsubscribe?token=artist',
    unsubscribeAllUrl: origin + '/unsubscribe?token=all',
  };
  for (const [id, template] of Object.entries(EMAIL_TEMPLATES)) {
    const props = id === 'artist_drop' ? {
      ...links,
      artistName: 'Example Studio', artistSlug: 'example-studio',
      productTitle: 'Real product', productHandle: 'real-product',
    } : links;
    const component = preview(template.file, 'production', id === 'artist_drop' ? 'ArtistDropEmail' : 'default');
    const html = await render(createElement(component, props));
    for (const value of [BUSINESS.name, BUSINESS.address, 'mailto:' + BUSINESS.email]) {
      assert.ok(html.includes(value), template.file);
    }
    const expected = id === 'artist_drop' ? [links.unsubscribeArtistUrl, links.unsubscribeAllUrl] : [links.unsubscribeUrl];
    for (const url of expected) assert.ok(html.includes('href="' + url + '"'), template.file);
    assert.doesNotMatch(html, /DEV PREVIEW|Blank Seoul Box|OFF OFF|blank-seoul-storefront\.vercel\.app|\.invalid\/\//i);
    if (id === 'review_request') {
      assert.doesNotMatch(html, /coupon|voucher|% OFF|this offer/i);
      assert.match(html.replaceAll("<!-- -->", ""), /Your review link is valid for 60 days/);
    }
    if (id.startsWith('coupon')) {
      assert.ok(html.includes(COUPON_DISCOUNT_LABEL), template.file);
    }
    if (id === 'artist_drop') {
      assert.ok(html.includes(origin + '/product/real-product?'));
      assert.match(html, /Example Studio/);
      assert.doesNotMatch(html, /Soyo Studio|\$68\.00|hanji_paper_luxury_wrapping|<img\b/);
      const sample = await render(createElement(preview(template.file)));
      assert.ok(sample.includes('Soyo Studio'));
      assert.doesNotMatch(sample, /undefined/);
      const withPhoto = await render(createElement(component, {
        ...props, productImageUrl: origin + '/product.jpg', productPrice: '$42.00',
      }));
      assert.ok(withPhoto.includes(origin + '/product.jpg'));
      assert.ok(withPhoto.includes('$42.00'));
      assert.match(withPhoto, /<img\b[^>]*width="100%"/);
    }
  }
  const dev = await render(createElement(preview('ReviewRequestEmail', 'development')));
  assert.match(dev, /DEV PREVIEW/);
  assert.match(dev, /발송 중지/);
});

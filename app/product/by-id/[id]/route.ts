import { requestMarket } from '@/lib/markets/request';
import { countryProductPath } from '@/lib/markets/selection';
import { getPublishedProductHandle } from '@/lib/shopify/api';

const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };

function unavailable(status: 404 | 503) {
  const missing = status === 404;
  const message = missing ? '현재 스토어에서 볼 수 없는 상품입니다.' : '상품을 불러오지 못했습니다.';
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${message} | 블랭크서울</title>
    <style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#faf9f6;color:#1b2d25;
    font:16px/1.6 system-ui,sans-serif;text-align:center;word-break:keep-all}main{padding:24px}
    h1{font-size:21px}p{color:#4b5b55}a{color:#275f45;display:inline-block;padding:12px}</style>
    <main><strong>블랭크서울</strong><h1>${message}</h1>
    <p>${missing ? '상품이 공개되어 있는지, 선택한 배송 국가에서 볼 수 있는지 확인해 주세요.' : '잠시 후 다시 시도해 주세요.'}</p>
    ${missing ? '<a href="/">스토어 홈으로</a>' : '<a href="">다시 시도</a>'}</main></html>`, {
    status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// An artist link stays valid when the public handle changes. Resolve it in the buyer's market.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,19}$/.test(id)) return unavailable(404);
  try {
    const market = await requestMarket();
    if (!market) return unavailable(503);
    const handle = await getPublishedProductHandle(id, market.country);
    if (!handle) return unavailable(404);
    return new Response(null, {
      status: 307, headers: { ...headers, Location: countryProductPath(market.country, handle) },
    });
  } catch {
    return unavailable(503);
  }
}

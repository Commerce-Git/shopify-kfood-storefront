import { updateSession } from "@/lib/supabase/middleware";
import { countryCache } from '@/lib/markets/country-cache';
import { loadActiveCountries, unavailableHeaders } from '@/lib/markets/registry';
import { isProductPageVisit, marketCookie, preferenceOptions } from '@/lib/markets/selection';
import { NextResponse, type NextRequest } from "next/server";

const proxyCountries = countryCache(loadActiveCountries);

export async function proxy(request: NextRequest) {
  const marketLink = request.nextUrl.pathname.match(/^\/([a-z]{2})(\/product\/[^/]+\/?$)/);
  if (!marketLink) return updateSession(request);
  const country = marketLink[1].toUpperCase();
  const countries = await proxyCountries();
  if (!countries) {
    return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Shipping destinations unavailable | Blank Seoul</title>
      <style>body{margin:0;min-height:100svh;display:grid;place-items:center;background:#fbf9f5;color:#18181b;
      font:16px/1.6 system-ui,sans-serif;text-align:center}main{padding:24px}h1{font-size:21px}
      a{color:inherit;display:inline-block;padding:12px}</style>
      <main><strong>BLANK SEOUL</strong><h1>We couldn’t load shipping destinations</h1>
      <p>Products and checkout are temporarily unavailable. Your bag is saved.</p>
      <a href="">Try again</a> <a href="/cart">Bag</a> <a href="/account">Account</a></main></html>`, {
      status: 503, headers: { ...unavailableHeaders, 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  if (!countries.includes(country)) return new NextResponse(null, { status: 404 });
  const destination = request.nextUrl.clone();
  destination.pathname = marketLink[2];
  request.cookies.set(marketCookie, country);
  const headers = new Headers(request.headers);
  headers.set('x-bs-product-country', country);
  const response = NextResponse.rewrite(destination, { request: { headers } });
  if (isProductPageVisit(request)) {
    response.cookies.set(marketCookie, country, preferenceOptions);
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = { matcher: ['/account/:path*', '/:market([a-z]{2})/product/:handle'] };

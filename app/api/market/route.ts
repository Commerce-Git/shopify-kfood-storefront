import { NextResponse } from 'next/server';
import { activeCountries, marketUnavailable } from '@/lib/markets/registry';
import { marketCookie, preferenceOptions } from '@/lib/markets/selection';
import { requestMarket } from '@/lib/markets/request';

// The preference is HttpOnly and can change in a different tab during cartCreate.
export async function GET() {
  const market = await requestMarket();
  if (!market) return marketUnavailable();
  return NextResponse.json({ country: market.country }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  const country = (await request.json().catch(() => null))?.country;
  const countries = await activeCountries();
  if (!countries) return marketUnavailable();
  if (!countries.includes(country)) return NextResponse.json({ error: 'Unavailable destination' }, { status: 400 });
  const response = NextResponse.json({ country });
  response.cookies.set(marketCookie, country, preferenceOptions);
  return response;
}

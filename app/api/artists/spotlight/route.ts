import { artistDirectory } from '@/lib/artist-directory';
import { spotlightPage } from '@/lib/artist-pages';
import { requestMarket } from '@/lib/markets/request';
import { marketUnavailable } from '@/lib/markets/registry';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const after = new URL(request.url).searchParams.get('after');
  if (after !== null && !/^[a-z0-9가-힣-]{1,512}$/.test(after)) {
    return Response.json({ error: 'Invalid maker cursor.' }, { status: 400, headers });
  }
  const [market, directory] = await Promise.all([requestMarket(), artistDirectory()]);
  if (!market) return marketUnavailable();
  if (!directory) {
    return Response.json({ error: 'Makers are temporarily unavailable.' }, { status: 503, headers });
  }
  const page = spotlightPage(directory, after);
  if (!page) {
    return Response.json({ error: 'The maker list has changed.' }, { status: 409, headers });
  }
  return Response.json(page, { headers });
}

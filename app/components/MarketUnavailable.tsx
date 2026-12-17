'use client';

export function RetryMarket() {
  // Refresh the shared layout and the current route, retaining the URL and the saved bag.
  return <button type="button" onClick={() => window.location.reload()}
    className="min-h-11 px-1 font-semibold underline underline-offset-4">Try again</button>;
}

export default function MarketUnavailable() {
  return <section role="alert" className="mx-auto my-10 w-full max-w-lg px-5 py-8 text-center text-zinc-900">
    <h2 className="text-lg font-semibold">We couldn’t load shipping destinations</h2>
    <p className="mt-2 text-sm leading-6 text-zinc-600">Products and checkout are temporarily unavailable. Your bag is saved.</p>
    <RetryMarket />
  </section>;
}

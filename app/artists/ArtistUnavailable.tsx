import { RetryMarket } from '../components/MarketUnavailable';

export default function ArtistUnavailable() {
  return (
    <section role="alert" className="mx-auto my-10 max-w-lg p-6 text-center text-zinc-900">
      <h2 className="font-bold">We couldn’t load the studio information.</h2>
      <p>Please try again in a moment.</p>
      <RetryMarket />
    </section>
  );
}

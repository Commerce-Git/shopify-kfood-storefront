'use client';

import type { ComponentProps } from 'react';
import Link from 'next/link';
import { countryProductPath } from '@/lib/markets/selection';
import { useMarket } from './MarketProvider';

type Props = Omit<ComponentProps<typeof Link>, 'href'> & { handle: string };

/** Keep the displayed market price and the destination together, including shared links. */
export default function ProductLink({ handle, ...props }: Props) {
  const { country } = useMarket();
  // Product pages fetch live prices. A visible shelf should not fetch every detail page.
  return <Link prefetch={false} {...props} href={countryProductPath(country, handle)} />;
}

/** Canonicals, social cards, structured data and sitemaps must use the same public origin. */
export const siteOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://blankseoul.com').origin;

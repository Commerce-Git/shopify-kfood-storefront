import type { MetadataRoute } from "next";

import { siteOrigin } from '@/lib/config/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/cart",
          "/checkout",
          "/account/",
          "/review",
          "/order-lookup",
          "/unsubscribe",
          "/wishlist",
        ],
      },
      {
        // 2026 AI Search & Discovery Bots (Generative Engine Optimization)
        userAgent: [
          "GPTBot",
          "PerplexityBot",
          "ClaudeBot",
          "Amazonbot",
          "Bytespider",
          "Google-Extended",
          "Applebot-Extended",
        ],
        allow: "/",
        disallow: [
          "/api/",
          "/cart",
          "/checkout",
          "/account/",
          "/review",
          "/order-lookup",
          "/unsubscribe",
          "/wishlist",
        ],
      },
    ],
    sitemap: `${siteOrigin}/sitemap.xml`,
  };
}

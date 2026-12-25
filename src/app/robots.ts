import type { MetadataRoute } from "next";
import { resolveAppOrigin } from "@/lib/public-menu";

const PUBLIC_ALLOW = [
  "/",
  "/menu",
  "/llms.txt",
  "/llms-full.txt",
  "/api/menu",
  "/checkout",
  "/assistant",
];
const PRIVATE_DISALLOW = [
  "/admin",
  "/delivery",
  "/api/admin",
  "/api/orders",
  "/api/ocr",
  "/api/assistant",
];

export default function robots(): MetadataRoute.Robots {
  const origin = resolveAppOrigin();
  const aiAgents = [
    "ChatGPT-User",
    "OAI-SearchBot",
    "GPTBot",
    "Claude-User",
    "ClaudeBot",
    "Anthropic-AI",
    "PerplexityBot",
    "Google-Extended",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      },
      ...aiAgents.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_ALLOW,
        disallow: PRIVATE_DISALLOW,
      })),
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}

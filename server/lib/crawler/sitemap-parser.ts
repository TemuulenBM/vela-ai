import * as cheerio from "cheerio";
import { fetchPublicText } from "./safe-fetch";

export const DEFAULT_PRODUCT_PATTERNS = [
  "/product",
  "/products/",
  "/p/",
  "/shop/",
  "/item/",
  "/бүтээгдэхүүн",
  "/бараа",
  "/catalog/",
];

const MAX_URLS = 500;
const FETCH_TIMEOUT = 10_000;

function getSitemapUrlFromRobots(robotsTxt: string): string | null {
  for (const line of robotsTxt.split("\n")) {
    const match = line.match(/^Sitemap:\s*(.+)/i);
    if (match) return match[1].trim();
  }
  return null;
}

// The sitemap protocol only allows absolute addresses.
function isHttpUrl(text: string): boolean {
  return URL.canParse(text) && ["http:", "https:"].includes(new URL(text).protocol);
}

function extractUrlsFromSitemap(xml: string): string[] {
  const $ = cheerio.load(xml, { xml: true });
  const urls: string[] = [];

  // Sitemap index → child sitemaps
  const sitemapLocs = $("sitemapindex sitemap loc");
  if (sitemapLocs.length > 0) {
    sitemapLocs.each((_, el) => {
      const loc = $(el).text().trim();
      if (isHttpUrl(loc)) urls.push(loc);
    });
    return urls;
  }

  // Regular sitemap → URLs
  $("urlset url loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (isHttpUrl(loc)) urls.push(loc);
  });

  return urls;
}

// Decodes only non-ASCII escapes, so "%2F" and other ASCII escapes keep their meaning.
function decodeNonAscii(text: string): string {
  return text.replace(/(%[89a-f][0-9a-f])+/gi, (escapes) => {
    try {
      return decodeURIComponent(escapes);
    } catch {
      return escapes; // not valid UTF-8
    }
  });
}

export function isProductUrl(url: string, patterns: string[]): boolean {
  const path = decodeNonAscii(new URL(url).pathname).toLowerCase();
  return patterns.some((p) => path.includes(decodeNonAscii(p).toLowerCase()));
}

/**
 * Discover product URLs from a website's sitemap.
 * Strategy: robots.txt → sitemap.xml → filter product URLs
 */
export async function discoverProductUrls(
  baseUrl: string,
  customPatterns?: string[],
): Promise<string[]> {
  const origin = new URL(baseUrl).origin;
  const patterns = customPatterns?.length ? customPatterns : DEFAULT_PRODUCT_PATTERNS;
  const allUrls: string[] = [];

  // Step 1: Try robots.txt for sitemap location
  let sitemapUrl: string | null = null;
  const robotsTxt = await fetchPublicText(`${origin}/robots.txt`, FETCH_TIMEOUT);
  if (robotsTxt) {
    sitemapUrl = getSitemapUrlFromRobots(robotsTxt);
  }

  // Step 2: Fetch sitemap (fallback to /sitemap.xml)
  const sitemapUrls = sitemapUrl
    ? [sitemapUrl]
    : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];

  for (const url of sitemapUrls) {
    const xml = await fetchPublicText(url, FETCH_TIMEOUT);
    if (!xml) continue;

    const extracted = extractUrlsFromSitemap(xml);

    // Check if these are child sitemaps (sitemap index)
    const childSitemaps = extracted.filter((u) => u.endsWith(".xml") || u.includes("sitemap"));
    if (childSitemaps.length > 0 && childSitemaps.length === extracted.length) {
      // This is a sitemap index — fetch each child
      for (const childUrl of childSitemaps.slice(0, 10)) {
        const childXml = await fetchPublicText(childUrl, FETCH_TIMEOUT);
        if (childXml) {
          allUrls.push(...extractUrlsFromSitemap(childXml));
        }
        if (allUrls.length >= MAX_URLS) break;
      }
    } else {
      allUrls.push(...extracted);
    }

    if (allUrls.length > 0) break; // Found URLs, stop trying
  }

  // Step 3: Filter for product URLs
  const productUrls = allUrls.filter((u) => isProductUrl(u, patterns));

  // If no product-specific URLs found, return all URLs (user's site may not follow patterns)
  const result = productUrls.length > 0 ? productUrls : allUrls;
  return [...new Set(result)].slice(0, MAX_URLS);
}

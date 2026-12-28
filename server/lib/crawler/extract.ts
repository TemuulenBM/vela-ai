import * as cheerio from "cheerio";
import { fetchPublicText } from "./safe-fetch";
import type { ExtractedProduct } from "./types";

const FETCH_TIMEOUT = 8_000;
const PRODUCT_TYPES = new Set<unknown>([
  "Product",
  "http://schema.org/Product",
  "https://schema.org/Product",
]);

/**
 * Parse MNT price strings: "1,500,000₮" or "1.500.000₮" → "1500000"
 */
export function parsePrice(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  let cleaned = raw.replace(/[^\d.,]/g, "").replace(/,/g, "");
  // Groups of exactly three digits are thousands; "1500.50" is a decimal. The
  // trailing dots come from text such as "45.000 төг."
  if (/^[1-9]\d{0,2}(\.\d{3})+\.*$/.test(cleaned)) cleaned = cleaned.replace(/\./g, "");
  const num = parseFloat(cleaned);
  if (isNaN(num) || num <= 0) return undefined;
  return String(Math.round(num));
}

/**
 * Extract product data from JSON-LD structured data
 */
export function extractFromJsonLd($: cheerio.CheerioAPI): Partial<ExtractedProduct> | null {
  const scripts = $('script[type="application/ld+json"]');
  for (let i = 0; i < scripts.length; i++) {
    try {
      const text = $(scripts[i]).html();
      if (!text) continue;

      const data = JSON.parse(text);
      const items = Array.isArray(data) ? data : data["@graph"] ? data["@graph"] : [data];

      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        if (![item["@type"]].flat().some((type) => PRODUCT_TYPES.has(type))) continue;

        const offers = item.offers;
        const price =
          offers?.price ??
          offers?.lowPrice ??
          (Array.isArray(offers) ? offers[0]?.price : undefined);

        return {
          name: item.name,
          description: item.description,
          price: parsePrice(String(price)),
          category: item.category,
          brand: typeof item.brand === "string" ? item.brand : item.brand?.name,
          imageUrl: Array.isArray(item.image) ? item.image[0] : item.image,
        };
      }
    } catch {
      // Invalid JSON-LD, skip
    }
  }
  return null;
}

/**
 * Extract product data from Open Graph meta tags
 */
function extractFromOgTags($: cheerio.CheerioAPI): Partial<ExtractedProduct> | null {
  const ogTitle = $('meta[property="og:title"]').attr("content");
  if (!ogTitle) return null;

  return {
    name: ogTitle,
    description: $('meta[property="og:description"]').attr("content") ?? undefined,
    price:
      parsePrice($('meta[property="product:price:amount"]').attr("content")) ??
      parsePrice($('meta[property="og:price:amount"]').attr("content")),
    imageUrl: $('meta[property="og:image"]').attr("content") ?? undefined,
    brand: $('meta[property="product:brand"]').attr("content") ?? undefined,
  };
}

/**
 * Fallback: extract from HTML meta/title tags
 */
export function extractFromHtml($: cheerio.CheerioAPI): Partial<ExtractedProduct> | null {
  const title = $("title").text().trim();
  if (!title) return null;

  const description = $('meta[name="description"]').attr("content") ?? undefined;

  // Try to find price in page content with MNT patterns
  let price: string | undefined;
  // Dot grouping comes first, or "₮45.000" would match as the decimal "45.00".
  // The lookbehind stops a match from starting inside a longer number.
  const amount = String.raw`(?<!\d[.,，]?)(\d{1,3}(?:\.\d{3})+(?!\d)|(?:\d{1,3}(?:[,，]\d{3})+|\d+)(?:\.\d{1,2})?)`;
  const pricePatterns = [
    new RegExp(String.raw`${amount}\s*₮`),
    new RegExp(String.raw`₮\s*${amount}`),
    new RegExp(String.raw`${amount}\s*(?:MNT|төгрөг)`, "i"),
  ];

  const bodyText = $("body").text();
  for (const pattern of pricePatterns) {
    const match = bodyText.match(pattern);
    if (match) {
      price = parsePrice(match[1]);
      if (price) break;
    }
  }

  return { name: title, description, price };
}

/**
 * Extract product data from a single URL.
 * Priority: JSON-LD → Open Graph → HTML fallback
 */
export async function extractProduct(url: string): Promise<ExtractedProduct | null> {
  const html = await fetchPublicText(url, FETCH_TIMEOUT);
  if (html === null) return null;

  try {
    const $ = cheerio.load(html);

    // Try extraction in priority order
    const jsonLd = extractFromJsonLd($);
    const og = extractFromOgTags($);
    const htmlMeta = extractFromHtml($);

    // Merge: JSON-LD > OG > HTML (first non-null wins per field)
    const name = jsonLd?.name ?? og?.name ?? htmlMeta?.name;
    if (!name) return null;

    return {
      name,
      description: jsonLd?.description ?? og?.description ?? htmlMeta?.description,
      price: jsonLd?.price ?? og?.price ?? htmlMeta?.price,
      category: jsonLd?.category ?? og?.category,
      brand: jsonLd?.brand ?? og?.brand,
      imageUrl: jsonLd?.imageUrl ?? og?.imageUrl,
      sourceUrl: url,
    };
  } catch {
    return null;
  }
}

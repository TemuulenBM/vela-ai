import assert from "node:assert/strict";
import { mock, test, type TestContext } from "node:test";
import undici from "undici";
import {
  DEFAULT_PRODUCT_PATTERNS,
  discoverProductUrls,
  isProductUrl,
} from "@/server/lib/crawler/sitemap-parser";

const INVALID = [
  "/products/1",
  "products/2",
  "//shop.mn/products/3",
  "http://",
  "https://shop mn/products/4",
  "ftp://shop.mn/products/5",
  "mailto:shop@shop.mn",
];

const urlset = (locs: string[]) =>
  `<urlset>${locs.map((loc) => `<url><loc>${loc}</loc></url>`).join("")}</urlset>`;

/** Answers every fetch from `files`, so that no request leaves the machine. */
function serve(t: TestContext, files: Record<string, string>) {
  t.after(() => mock.restoreAll());
  mock.method(undici, "fetch", async (url: string) =>
    url in files ? new Response(files[url]) : new Response(null, { status: 404 }),
  );
}

test("default patterns match Cyrillic addresses, written plainly or percent-encoded", () => {
  for (const word of ["бүтээгдэхүүн", "бараа", "Бараа"]) {
    for (const url of [
      `https://shop.mn/${word}/1`,
      `https://shop.mn/${encodeURIComponent(word)}/1`,
    ]) {
      assert.equal(isProductUrl(url, DEFAULT_PRODUCT_PATTERNS), true, url);
    }
  }
  assert.equal(isProductUrl("https://shop.mn/мэдээ/1", DEFAULT_PRODUCT_PATTERNS), false);
});

test("a custom Cyrillic pattern matches in the same way", () => {
  for (const pattern of ["/дэлгүүр/", "/Дэлгүүр/", `/${encodeURIComponent("дэлгүүр")}/`]) {
    for (const url of [
      "https://shop.mn/дэлгүүр/1",
      `https://shop.mn/${encodeURIComponent("дэлгүүр")}/1`,
    ]) {
      assert.equal(isProductUrl(url, [pattern]), true, `${pattern} ${url}`);
    }
    assert.equal(isProductUrl("https://shop.mn/мэдээ/1", [pattern]), false, pattern);
  }
});

test("Latin patterns match as before", () => {
  assert.equal(isProductUrl("https://shop.mn/Products/1", ["/products/"]), true);
  assert.equal(isProductUrl("https://shop.mn/about", ["/products/"]), false);
  // An encoded slash does not split a path segment.
  assert.equal(isProductUrl("https://shop.mn/a%2Fproducts%2F1", ["/products/"]), false);
});

test("a malformed percent sequence does not throw or hide a match", () => {
  assert.equal(isProductUrl("https://shop.mn/products/%E0%A4%A", ["/products/"]), true);
  assert.equal(isProductUrl("https://shop.mn/бараа/50%", ["/бараа"]), true);
  assert.equal(isProductUrl("https://shop.mn/бараа/%FF", ["/бараа"]), true);
});

test("invalid addresses are skipped and the product addresses are returned", async (t) => {
  const products = ["https://shop.mn/products/1", "http://shop.mn/бараа/2"];
  serve(t, {
    "https://shop.mn/sitemap.xml": urlset([...INVALID, ...products, "https://shop.mn/about"]),
  });
  assert.deepEqual(await discoverProductUrls("https://shop.mn"), products);
});

test("invalid addresses are skipped when no address matches a product pattern", async (t) => {
  const pages = ["https://shop.mn/about", "http://shop.mn/contact"];
  serve(t, {
    "https://shop.mn/sitemap.xml": urlset(["/about", "http://", "ftp://shop.mn/a", ...pages]),
  });
  assert.deepEqual(await discoverProductUrls("https://shop.mn"), pages);
});

test("a sitemap with only invalid addresses gives an empty list", async (t) => {
  serve(t, { "https://shop.mn/sitemap.xml": urlset(INVALID) });
  assert.deepEqual(await discoverProductUrls("https://shop.mn"), []);
});

test("valid addresses are returned as written, without duplicates", async (t) => {
  const products = ["https://SHOP.mn/products/a b", "https://shop.mn/бараа/1"];
  serve(t, { "https://shop.mn/sitemap.xml": urlset([...products, products[0]]) });
  assert.deepEqual(await discoverProductUrls("https://shop.mn"), products);
});

test("an invalid entry in a sitemap index does not stop its child sitemaps being read", async (t) => {
  const locs = ["/sitemap-a.xml", "http://", "https://shop.mn/sitemap-b.xml"];
  serve(t, {
    "https://shop.mn/sitemap.xml": `<sitemapindex>${locs
      .map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`)
      .join("")}</sitemapindex>`,
    "https://shop.mn/sitemap-b.xml": urlset(["https://shop.mn/products/1"]),
  });
  assert.deepEqual(await discoverProductUrls("https://shop.mn"), ["https://shop.mn/products/1"]);
});

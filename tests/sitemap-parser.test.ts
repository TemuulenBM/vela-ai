import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PRODUCT_PATTERNS, isProductUrl } from "@/server/lib/crawler/sitemap-parser";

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

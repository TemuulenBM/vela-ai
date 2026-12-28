import assert from "node:assert/strict";
import { test } from "node:test";
import * as cheerio from "cheerio";
import { extractFromJsonLd } from "@/server/lib/crawler/extract";

function extract(data: unknown) {
  const json = JSON.stringify(data);
  return extractFromJsonLd(cheerio.load(`<script type="application/ld+json">${json}</script>`));
}

const product = (type: unknown) => ({
  "@type": type,
  name: "Phone",
  category: "Electronics",
  brand: { "@type": "Brand", name: "Acme" },
  offers: { price: "45000" },
});

const expected = {
  name: "Phone",
  description: undefined,
  price: "45000",
  category: "Electronics",
  brand: "Acme",
  imageUrl: undefined,
};

test("every spelling of the Product type is read, alone or in a list", () => {
  for (const type of ["Product", "http://schema.org/Product", "https://schema.org/Product"]) {
    assert.deepEqual(extract(product(type)), expected, type);
    assert.deepEqual(extract(product(["ProductGroup", type])), expected, `list with ${type}`);
  }
});

test("other types are skipped", () => {
  for (const type of [
    "BreadcrumbList",
    "ProductGroup",
    ["BreadcrumbList", "ProductGroup"],
    [],
    undefined,
  ]) {
    assert.equal(extract(product(type)), null, JSON.stringify(type));
  }
});

test("a product is found in a single object, a top-level array and @graph", () => {
  const item = product("Product");
  const other = { "@type": "BreadcrumbList" };
  assert.deepEqual(extract(item), expected);
  assert.deepEqual(extract([other, item]), expected);
  assert.deepEqual(extract({ "@graph": [other, item] }), expected);
});

test("null and non-object entries do not hide a later product", () => {
  const items = [null, 1, "text", true, [], product("Product")];
  assert.deepEqual(extract(items), expected);
  assert.deepEqual(extract({ "@graph": items }), expected);
});

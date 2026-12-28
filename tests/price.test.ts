import assert from "node:assert/strict";
import { test } from "node:test";
import * as cheerio from "cheerio";
import { extractFromHtml, parsePrice } from "@/server/lib/crawler/extract";

function assertPrices(cases: [string | undefined | null, string | undefined][]) {
  for (const [raw, price] of cases) {
    assert.equal(parsePrice(raw), price, String(raw));
  }
}

test("dots separate thousands", () => {
  assertPrices([
    ["1.500.000₮", "1500000"],
    ["45.000₮", "45000"],
    ["45.000 төг.", "45000"],
  ]);
});

test("comma-separated and plain prices keep their values", () => {
  assertPrices([
    ["1,500,000₮", "1500000"],
    ["1,500,000.50", "1500001"],
    ["45000", "45000"],
    ["45000.000", "45000"],
  ]);
});

test("a decimal part of one or two digits rounds to a whole number", () => {
  assertPrices([
    ["1500.5", "1501"],
    ["1500.50", "1501"],
    ["1500.49", "1500"],
  ]);
});

test("no number, zero and empty values give no price", () => {
  assertPrices([
    ["Үнэ тохиролцоно", undefined],
    ["0", undefined],
    ["0.000₮", undefined],
    ["", undefined],
    [undefined, undefined],
    [null, undefined],
  ]);
});

test("the HTML fallback finds dot-separated prices in the page text", () => {
  for (const [text, price] of [
    ["Үнэ: 1.500.000₮", "1500000"],
    ["Үнэ: 45.000 ₮", "45000"],
    ["₮45.000", "45000"],
    ["₮ 1.500.000", "1500000"],
    ["45.000 MNT", "45000"],
    ["45.000 төгрөг", "45000"],
    ["Үнэ: 1,500,000₮", "1500000"],
    ["₮1,500,000.50", "1500001"],
  ]) {
    const $ = cheerio.load(`<title>Бараа</title><body><p>${text}</p></body>`);
    assert.equal(extractFromHtml($)?.price, price, text);
  }
});

function assertHtmlPrices(cases: [string, string | undefined][]) {
  for (const [text, price] of cases) {
    const $ = cheerio.load(`<title>Бараа</title><body><p>${text}</p></body>`);
    assert.equal(extractFromHtml($)?.price, price, text);
  }
}

test("the HTML fallback reads prices without thousands separators", () => {
  assertHtmlPrices([
    ["45000₮", "45000"],
    ["₮45000", "45000"],
    ["₮ 45000", "45000"],
    ["45000 MNT", "45000"],
    ["45000 төгрөг", "45000"],
    ["1500000₮", "1500000"],
    ["45000.50₮", "45001"],
  ]);
});

test("the HTML fallback never reads the end of a longer number", () => {
  assertHtmlPrices([
    ["12345678,000₮", undefined],
    ["12345678，000 MNT", undefined],
    ["1500.000₮", undefined],
    ["45000.505 төгрөг", undefined],
  ]);
});

test("the HTML fallback needs a currency mark", () => {
  assertHtmlPrices([
    ["45000", undefined],
    ["Үнэ: 1,500,000", undefined],
  ]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatWidget } from "@/features/chat/components/chat-widget";

test("the closed chat widget names its buttons and keeps the window inert", () => {
  const html = renderToStaticMarkup(createElement(ChatWidget));

  assert.match(html, /^<div[^>]* inert=""/);
  for (const label of ["Шинэ яриа", "Чатыг хаах", "Илгээх"]) {
    assert.ok(html.includes(`aria-label="${label}"`), label);
  }
  assert.match(html, /<button[^>]*aria-label="Чат нээх"[^>]*aria-expanded="false"/);
});

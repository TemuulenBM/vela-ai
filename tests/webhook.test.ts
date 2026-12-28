import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import {
  extractTextMessages,
  parseWebhookPayload,
  verifyWebhookSignature,
} from "@/server/lib/meta/webhook";

const originalEnv = { ...process.env };
const appSecret = randomBytes(32).toString("hex");
const instagramSecret = randomBytes(32).toString("hex");
const body = JSON.stringify({ object: "page", entry: [{ id: "page-1" }] });

function sign(rawBody: string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
}

beforeEach(() => {
  process.env.META_APP_SECRET = appSecret;
  process.env.META_IG_APP_SECRET = instagramSecret;
});

after(() => {
  process.env = originalEnv;
});

test("a signature made with either app secret is accepted", () => {
  assert.equal(verifyWebhookSignature(body, sign(body, appSecret)), true);
  assert.equal(verifyWebhookSignature(body, sign(body, instagramSecret)), true);
});

test("a signature that does not match the body is refused", () => {
  const signature = sign(body, appSecret);
  const otherSecret = randomBytes(32).toString("hex");

  assert.equal(verifyWebhookSignature(body, null), false);
  assert.equal(verifyWebhookSignature(body, sign(body, otherSecret)), false);
  assert.equal(verifyWebhookSignature(body, signature.slice(0, -1)), false);
  assert.equal(verifyWebhookSignature(body, signature + "0"), false);
  assert.equal(verifyWebhookSignature(body + " ", signature), false);
});

test("the check throws when no app secret is set", () => {
  const signature = sign(body, appSecret);
  delete process.env.META_APP_SECRET;
  delete process.env.META_IG_APP_SECRET;

  assert.throws(() => verifyWebhookSignature(body, signature), /META_APP_SECRET/);
});

test("only text messages from customers are extracted", () => {
  const customer = { id: "customer-1" };
  const payload = parseWebhookPayload(
    JSON.stringify({
      object: "page",
      entry: [
        {
          id: "page-1",
          messaging: [
            { sender: customer, message: { mid: "m-echo", text: "echo", is_echo: true } },
            { sender: { id: "page-1" }, message: { mid: "m-own", text: "from the page" } },
            { sender: customer, message: { mid: "m-image" } },
            { sender: customer, postback: { title: "Start", payload: "start" } },
            { sender: customer, message: { mid: "m-text", text: "Сайн байна уу" } },
          ],
        },
      ],
    }),
  );
  assert.ok(payload);

  assert.deepEqual(extractTextMessages(payload), [
    {
      platform: "messenger",
      pageId: "page-1",
      senderId: "customer-1",
      messageId: "m-text",
      text: "Сайн байна уу",
    },
  ]);
});

test("broken JSON and a payload without entry are not parsed", () => {
  assert.equal(parseWebhookPayload("{"), null);
  assert.equal(parseWebhookPayload(JSON.stringify({ object: "page" })), null);
});

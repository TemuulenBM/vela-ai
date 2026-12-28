import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import { decryptToken, encryptToken } from "@/server/lib/meta/crypto";

const originalEnv = { ...process.env };
const key = randomBytes(32).toString("hex");

// An encrypted token is base64 of iv (16 bytes) + auth tag (16 bytes) + ciphertext.
const AUTH_TAG_START = 16;
const CIPHERTEXT_START = 32;

function flipByte(encoded: string, index: number): string {
  const data = Buffer.from(encoded, "base64");
  data[index] ^= 1;
  return data.toString("base64");
}

beforeEach(() => {
  process.env.META_TOKEN_ENCRYPTION_KEY = key;
});

after(() => {
  process.env = originalEnv;
});

test("a decrypted token is the one that was encrypted", () => {
  for (const token of [randomBytes(48).toString("base64url"), "Нууц түлхүүр Өү"]) {
    assert.equal(decryptToken(encryptToken(token)), token);
  }
});

test("the same token is encrypted differently each time", () => {
  const token = randomBytes(24).toString("hex");

  assert.notEqual(encryptToken(token), encryptToken(token));
});

test("a changed ciphertext or auth tag is refused", () => {
  const encrypted = encryptToken(randomBytes(24).toString("hex"));

  for (const index of [AUTH_TAG_START, CIPHERTEXT_START]) {
    assert.throws(() => decryptToken(flipByte(encrypted, index)), /unable to authenticate/);
  }
});

test("both directions throw without the encryption key", () => {
  const encrypted = encryptToken("token");
  delete process.env.META_TOKEN_ENCRYPTION_KEY;

  assert.throws(() => encryptToken("token"), /META_TOKEN_ENCRYPTION_KEY/);
  assert.throws(() => decryptToken(encrypted), /META_TOKEN_ENCRYPTION_KEY/);
});

test("a shortened auth tag is refused", () => {
  // With no ciphertext, the first bytes of the real tag are a valid shorter tag.
  const data = Buffer.from(encryptToken(""), "base64");

  for (const tagLength of [4, 8, 15]) {
    const shortened = data.subarray(0, AUTH_TAG_START + tagLength).toString("base64");

    assert.throws(() => decryptToken(shortened), /Invalid authentication tag length/);
  }
});

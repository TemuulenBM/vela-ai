import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fetchPublicText, isPublicAddress } from "@/server/lib/crawler/safe-fetch";

test("only public addresses are allowed", () => {
  for (const address of ["8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) {
    assert.equal(isPublicAddress(address), true, address);
  }
  for (const address of [
    "0.0.0.0",
    "10.1.2.3",
    "100.100.0.1",
    "127.0.0.2",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "255.255.255.255",
    "::1",
    "::ffff:127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "fd00::1",
    "fe80::1",
    "2002:7f00:1::",
    "example.com",
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test("a page on this machine is never requested", async () => {
  let requests = 0;
  const server = createServer((_, response) => {
    requests++;
    response.end("private");
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  for (const host of ["localhost", "127.0.0.1", "2130706433", "[::1]", "[::ffff:127.0.0.1]"]) {
    assert.equal(await fetchPublicText(`http://${host}:${port}/`, 2000), null, host);
  }
  server.close();
  assert.equal(requests, 0);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { consoleFixture } from "./console-fixture.ts";
import { createConsoleServer } from "../../scripts/serve-console.ts";

function get(port: number, method: string, path: string, host: string): Promise<{ status: number; text: string }> {
  return new Promise((resolveRequest, rejectRequest) => {
    const req = httpRequest({
      hostname: "127.0.0.1",
      port,
      method,
      path,
      signal: AbortSignal.timeout(30_000),
      headers: { host, origin: "http://" + host },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on("error", rejectRequest);
      res.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolveRequest({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", rejectRequest);
    req.end();
  });
}

// Read the route literals from the handler so a new route is covered without editing this list.
const apiSource = readFileSync(new URL("../../scripts/console-api.ts", import.meta.url), "utf8");
const apiRoutes = [...new Set([...apiSource.matchAll(/"(\/api\/[a-z0-9/-]+)"/g)].map((match) => match[1]!))];

test("every console route refuses a Host that is not loopback", async (t) => {
  const fixture = consoleFixture(t, "cgp-console-host-");
  const consoleRoot = fixture.root;
  const server = createConsoleServer({ storeDirectory: join(fixture.root, "store"), consoleRoot });
  await fixture.listen(server);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Server did not bind a port.");
  const port = address.port;

  assert.ok(apiRoutes.includes("/api/status") && apiRoutes.includes("/api/store/catalog"), apiRoutes.join(","));
  const paths = [...apiRoutes, "/", "/index.html", "/api/unknown"];
  const foreign = ["evil.example", "evil.example:" + port, "127.0.0.1.evil.example:" + port, "localhost.evil.example"];
  for (const host of foreign) {
    for (const path of paths) {
      for (const method of ["GET", "POST"]) {
        const refused = await get(port, method, path, host);
        assert.equal(refused.status, 403, method + " " + path + " with Host " + host + ": " + refused.text);
        assert.match(refused.text, /loopback/);
      }
    }
  }
  for (const host of ["127.0.0.1:" + port, "localhost:" + port, "[::1]:" + port]) {
    const accepted = await get(port, "GET", "/api/status", host);
    assert.equal(accepted.status, 200, host + ": " + accepted.text);
  }
});

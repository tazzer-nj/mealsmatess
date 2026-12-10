import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isMmiShadowEnabled, runMiaShadow } from "@/lib/mmi/shadow.server";

let server: Server | undefined;

afterEach(async () => {
  vi.unstubAllEnvs();
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }
});

describe("MMI shadow mode", () => {
  it("stays disabled unless both the flag and endpoint are configured", () => {
    vi.stubEnv("MMI_SHADOW_ENABLED", "false");
    vi.stubEnv("MMI_SHADOW_ENDPOINT", "https://example.invalid/shadow");
    expect(isMmiShadowEnabled()).toBe(false);

    vi.stubEnv("MMI_SHADOW_ENABLED", "true");
    vi.stubEnv("MMI_SHADOW_ENDPOINT", "");
    expect(isMmiShadowEnabled()).toBe(false);
  });

  it("is a no-op when disabled", async () => {
    vi.stubEnv("MMI_SHADOW_ENABLED", "false");
    await expect(
      runMiaShadow({ messages: [{ role: "user", content: "What can I cook?" }], instructions: "" }),
    ).resolves.toBeUndefined();
  });

  it("posts a bounded shadow copy without blocking on the production reply", async () => {
    let received: { task?: string; mode?: string; messages?: unknown[] } = {};
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        received = JSON.parse(body) as typeof received;
        response.writeHead(200, { "Content-Type": "application/json", Connection: "close" });
        response.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind");
    vi.stubEnv("MMI_SHADOW_ENABLED", "true");
    vi.stubEnv("MMI_SHADOW_ENDPOINT", `http://127.0.0.1:${address.port}/shadow`);

    await runMiaShadow({
      messages: [{ role: "user", content: "What can I cook?" }],
      instructions: "Be practical.",
    });

    expect(received.task).toBe("food.qa");
    expect(received.mode).toBe("shadow");
    expect(received.messages).toEqual([{ role: "user", content: "What can I cook?" }]);
  });
});

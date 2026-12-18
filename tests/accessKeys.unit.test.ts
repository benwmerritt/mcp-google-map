import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import test from "node:test";
import { BaseMcpServer } from "../src/core/BaseMcpServer.js";
import { ApiKeyManager } from "../src/utils/apiKeyManager.js";
import { getCurrentApiKey } from "../src/utils/requestContext.js";

const INITIALIZE = {
  protocolVersion: "2025-03-26",
  capabilities: {},
  clientInfo: { name: "access-key-test", version: "1.0.0" },
};

async function withServer(accessKeys: string | undefined, run: (endpoint: string) => Promise<void>) {
  const previousAccessKeys = process.env.MCP_ACCESS_KEYS;
  const previousDefault = process.env.GOOGLE_MAPS_API_KEY;
  if (accessKeys === undefined) delete process.env.MCP_ACCESS_KEYS;
  else process.env.MCP_ACCESS_KEYS = accessKeys;
  ApiKeyManager.getInstance().setDefaultApiKey("SERVER_GOOGLE_TEST_KEY");

  const mcpServer = new BaseMcpServer("access-key-test", [
    {
      name: "current_api_key",
      description: "Returns the Google key the tool would use",
      schema: {},
      action: async () => ({
        content: [{ type: "text" as const, text: getCurrentApiKey() ?? "<missing>" }],
      }),
    },
  ]);

  try {
    await mcpServer.startHttpServer(0, "127.0.0.1");
    const httpServer = (mcpServer as unknown as { httpServer: Server }).httpServer;
    if (!httpServer.listening) await once(httpServer, "listening");
    const address = httpServer.address();
    assert(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}/mcp`);
  } finally {
    await mcpServer.stopHttpServer();
    if (previousAccessKeys === undefined) delete process.env.MCP_ACCESS_KEYS;
    else process.env.MCP_ACCESS_KEYS = previousAccessKeys;
    if (previousDefault === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = previousDefault;
  }
}

async function post(url: string, body: object, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  const message = text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)))
    .at(-1);
  return { status: response.status, sessionId: response.headers.get("mcp-session-id"), message };
}

function initialize(url: string, headers?: Record<string, string>) {
  return post(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: INITIALIZE }, headers);
}

test("access keys reject requests without a matching ?key=", async () => {
  await withServer("first-access-key, second-access-key", async (endpoint) => {
    assert.equal((await initialize(endpoint)).status, 401);
    assert.equal((await initialize(`${endpoint}?key=wrong-access-key`)).status, 401);
    assert.equal((await initialize(`${endpoint}?key=`)).status, 401);
    assert.equal((await initialize(`${endpoint}?key=first-access-key&key=second-access-key`)).status, 401);
    assert.equal((await initialize(`${endpoint}?apiKey=first-access-key`)).status, 401);
    assert.equal(
      (await initialize(endpoint, { Authorization: "Bearer first-access-key" })).status,
      401,
      "the access key is accepted only in the URL"
    );

    const getResponse = await fetch(endpoint, { headers: { Accept: "text/event-stream" } });
    assert.equal(getResponse.status, 401);
    const deleteResponse = await fetch(endpoint, { method: "DELETE" });
    assert.equal(deleteResponse.status, 401);

    for (const key of ["first-access-key", "second-access-key"]) {
      const result = await initialize(`${endpoint}?key=${key}`);
      assert.equal(result.status, 200);
      assert(result.message?.result?.serverInfo);
    }
  });
});

test("access keys pin the server's Google key over client-supplied headers", async () => {
  await withServer("only-access-key", async (endpoint) => {
    const url = `${endpoint}?key=only-access-key`;
    const init = await initialize(url, { "X-Google-Maps-API-Key": "CLIENT_SWAPPED_KEY" });
    assert.equal(init.status, 200);
    assert(init.sessionId);

    const call = await post(
      url,
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "current_api_key", arguments: {} } },
      { "mcp-session-id": init.sessionId, Authorization: "Bearer CLIENT_SWAPPED_KEY" }
    );
    assert.equal(call.status, 200);
    assert.equal(call.message.result.content[0].text, "SERVER_GOOGLE_TEST_KEY");
  });
});

test("without access keys the endpoint stays open and honours client Google keys", async () => {
  await withServer(undefined, async (endpoint) => {
    const init = await initialize(endpoint, { "X-Google-Maps-API-Key": "CLIENT_TEST_KEY" });
    assert.equal(init.status, 200);
    assert(init.sessionId);

    const call = await post(
      endpoint,
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "current_api_key", arguments: {} } },
      { "mcp-session-id": init.sessionId }
    );
    assert.equal(call.message.result.content[0].text, "CLIENT_TEST_KEY");
  });
});

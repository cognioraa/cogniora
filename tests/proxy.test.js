"use strict";

const assert = require("assert");
const handler = require("../api/index");

function mockResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

async function run() {
  const saved = {
    GAS_WEB_APP_URL: process.env.GAS_WEB_APP_URL,
    GAS_URL: process.env.GAS_URL,
    GAS_API_KEY: process.env.GAS_API_KEY
  };
  const originalFetch = global.fetch;
  let checks = 0;
  const check = (name, fn) => {
    try { fn(); checks++; console.log("PASS  " + name); }
    catch (err) { console.error("FAIL  " + name + "\n      " + err.message); throw err; }
  };

  try {
    delete process.env.GAS_WEB_APP_URL;
    delete process.env.GAS_URL;
    delete process.env.GAS_API_KEY;

    let res = mockResponse();
    await handler({ method: "GET", query: { health: "1" } }, res);
    check("health endpoint identifies missing variables without exposing secrets", () => {
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.backend_configured, false);
      assert.deepStrictEqual(res.body.missing_env, ["GAS_WEB_APP_URL", "GAS_API_KEY"]);
    });

    res = mockResponse();
    await handler({ method: "POST", headers: {}, body: { action: "public.content" } }, res);
    check("POST reports exact missing environment variables", () => {
      assert.strictEqual(res.statusCode, 503);
      assert.strictEqual(res.body.code, "VERCEL_ENV_MISSING");
      assert.deepStrictEqual(res.body.missing_env, ["GAS_WEB_APP_URL", "GAS_API_KEY"]);
    });

    process.env.GAS_WEB_APP_URL = "not-a-gas-url";
    process.env.GAS_API_KEY = "test-secret";
    res = mockResponse();
    await handler({ method: "POST", headers: {}, body: { action: "public.content" } }, res);
    check("invalid GAS deployment URL is rejected before fetch", () => {
      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(res.body.code, "VERCEL_ENV_INVALID");
    });

    delete process.env.GAS_WEB_APP_URL;
    process.env.GAS_URL = "https://script.google.com/macros/s/TEST_DEPLOYMENT/exec";
    let forwarded;
    global.fetch = async (url, options) => {
      forwarded = { url, options };
      return { text: async () => JSON.stringify({ success: true, data: { programs: [] } }) };
    };
    res = mockResponse();
    await handler({ method: "POST", headers: {}, body: { action: "public.content", data: {}, session_token: "session" } }, res);
    check("legacy GAS_URL alias forwards request and injects API key server-side", () => {
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(forwarded.url, process.env.GAS_URL);
      const payload = JSON.parse(forwarded.options.body);
      assert.strictEqual(payload.api_key, "test-secret");
      assert.strictEqual(payload.action, "public.content");
    });

    console.log("\n" + checks + "/" + checks + " proxy checks passed");
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    global.fetch = originalFetch;
  }
}

run().catch(() => { process.exitCode = 1; });

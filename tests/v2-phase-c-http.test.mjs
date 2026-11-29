import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { issueSessionCookie } from "../server/session.mjs";
import { handleFounder } from "../server/v2/http.mjs";
import { loadV2Config } from "../server/v2/config.mjs";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { harness } from "./support/origin-play.mjs";
import { phaseCConfig, phaseCEnv, rollsFor, level, pickerForScore } from "./support/phase-c-suite.mjs";
import { seedWithRegimes } from "./support/phase-b-suite.mjs";

const SECRET = "h".repeat(48), NOW = 1_800_000_000_000, UID = "5300000001", SEED = seedWithRegimes([true, false, true, false, true]);
const cookie = (uid, now = NOW) => issueSessionCookie(uid, { secret: SECRET, now }).split(";")[0];
// Change a SIGNIFICANT signature character. The last base64url character of a 32-byte MAC carries two padding bits, so changing only it can
// leave the decoded signature identical (about one run in sixteen), which would make a "forged" cookie valid.
const tampered = (value) => { const dot = value.lastIndexOf("."); const at = dot + 1; return value.slice(0, at) + (value[at] === "A" ? "B" : "A") + value.slice(at + 1); };
const req = (method, body, headers = {}) => Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
  method, headers: { host: "app.example.test", origin: "https://app.example.test", "x-gwap-request": "1", "content-type": "application/json", cookie: cookie(UID), ...headers }
});
const res = () => { const h = {}; return { statusCode: 200, body: "", setHeader(n, v) { h[n.toLowerCase()] = v; }, end(b = "") { this.body = b; }, get json() { return JSON.parse(this.body); } }; };
const spy = () => { const calls = []; return { calls, transaction: (...a) => { calls.push(a); throw new Error("database must not be touched"); } }; };
const call = async (r, options) => { const out = res(); await handleFounder(r, out, { sessionSecret: SECRET, now: NOW, ...options }); return out; };

async function graduatedStore() {
  const store = createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
  const h = harness({ store, config: phaseCConfig, telegramUserId: UID, seed: SEED, startAt: NOW - 10_000_000 });
  await h.playRun(pickerForScore(1500)); await h.send("enter_hub");
  return store;
}
const post = (body) => req("POST", { requestId: `http-${Math.random().toString(36).slice(2, 10)}`, ...body });

test("market commands reach the service only with a valid session, origin and the exact key set", async () => {
  const config = phaseCConfig;
  for (const headers of [{ cookie: undefined }, { cookie: "" }, { cookie: tampered(cookie(UID)) }, { cookie: issueSessionCookie(UID, { secret: SECRET, now: NOW - 4_000_000 }).split(";")[0] }]) {
    const store = spy(); const out = await call(req("POST", { command: "market_commit", requestId: "r1", policyVersion: 2 }, headers), { config, store });
    assert.equal(out.statusCode, 401); assert.equal(store.calls.length, 0);
  }
  for (const headers of [{ origin: "https://evil.example" }, { "x-gwap-request": "0" }, { "content-type": "text/plain" }]) {
    const store = spy(); const out = await call(req("POST", { command: "market_commit", requestId: "r1", policyVersion: 2 }, headers), { config, store });
    assert.equal(out.statusCode, 403); assert.equal(store.calls.length, 0);
  }
});

test("a client cannot inject entropy, the market, a level, a balance, capacity or XP", async () => {
  const forbidden = [{ market: "strong" }, { actual: "strong" }, { marketRoll: 99 }, { forecastRoll: 0 }, { entropy: [1, 2] }, { forecast: "strong" }, { level: 30 }, { levelProvider: "x" },
    { marketRolls: [0, 0] }, { balanceG: 1e6 }, { capacity: 99 }, { xp: 500 }, { founderId: "x" }, { telegramUserId: "1" }, { supplier: "flexible" }, { now: 1 }, { unitsSold: 99 }];
  for (const command of ["market_commit", "market_resolve"]) {
    for (const extra of forbidden) {
      const store = spy(); const out = await call(post({ command, policyVersion: 2, opportunityNumber: 1, choiceId: "balanced", ...extra }), { config: phaseCConfig, store });
      assert.equal(out.statusCode, 400, `${command} ${JSON.stringify(extra)}`); assert.equal(store.calls.length, 0);
    }
  }
  const out = await call(post({ command: "market_nope" }), { config: phaseCConfig, store: spy() });
  assert.equal(out.statusCode, 400);
});

test("server-owned wiring (level provider, entropy) drives a full open, commit and resolve over HTTP", async () => {
  const store = await graduatedStore();
  const server = { config: phaseCConfig, store, levelProvider: level(5), marketRolls: () => rollsFor("normal", "weak") };
  let out = await call(post({ command: "business_open", businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" }), server);
  assert.equal(out.statusCode, 200, out.body); assert.equal(out.json.founder.capital.balanceG, 1000);
  out = await call(post({ command: "market_commit", policyVersion: 2 }), server);
  assert.equal(out.json.founder.hub.market.opportunity.forecast, "weak"); assert.ok(!out.body.includes("\"market\":\"normal\""));
  out = await call(post({ command: "market_resolve", choiceId: "conservative", opportunityNumber: 1, policyVersion: 2 }), { ...server, now: NOW + 1000 });
  assert.equal(out.statusCode, 200, out.body);
  assert.deepEqual([out.json.founder.hub.market.history[0].market, out.json.founder.hub.market.history[0].netG], ["normal", 10]);
});

test("without a server-owned level provider the opening fails closed over HTTP", async () => {
  const store = await graduatedStore();
  const out = await call(post({ command: "business_open", businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" }), { config: phaseCConfig, store });
  assert.equal(out.statusCode, 409); assert.equal(out.json.error, "level_required");
});

test("hosted, flag-off and default configurations expose nothing: bare 404 before any database access, or a market_unavailable refusal", async () => {
  for (const env of [{}, { GWAP_V2_ORIGIN_POLICY: "origin-v2-regime-normalized", NODE_ENV: "test", GWAP_V2_PHASE_C_TEST_ONLY: "isolated-local-test-only", GWAP_V2_MARKET_SCHEMA: "1" }]) {
    const store = spy(); const out = await call(req("GET"), { config: loadV2Config(env), store });
    assert.equal(out.statusCode, 404, "feature off: bare 404"); assert.equal(store.calls.length, 0, "and no database access");
  }
  const store = await graduatedStore();
  for (const hosted of [{ VERCEL: "1" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "production" }]) {
    const config = loadV2Config({ ...phaseCEnv, ...hosted });
    assert.equal(config.phaseC, null);
    const out = await call(post({ command: "market_commit", policyVersion: 2 }), { config, store, levelProvider: level(5), marketRolls: () => [0, 0] });
    assert.equal(out.statusCode, 409); assert.equal(out.json.error, "market_unavailable");
    const snap = await call(req("GET"), { config, store });
    assert.equal(snap.statusCode, 200); assert.equal(snap.json.founder.hub.market ?? null, null, "hosted snapshot has no market section");
  }
});

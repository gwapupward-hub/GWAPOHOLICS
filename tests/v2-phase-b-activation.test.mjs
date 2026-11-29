import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { issueSessionCookie } from "../server/session.mjs";
import { handleFounder } from "../server/v2/http.mjs";
import { loadV2Config } from "../server/v2/config.mjs";
import { REGIME_POLICY_VERSION, permitsRegimePolicy } from "../server/v2/origin-regime-policy.mjs";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { baseEnv } from "./support/founder-suite.mjs";

const KEY = "a".repeat(48);
const OPT_IN = { NODE_ENV: "test", GWAP_V2_PHASE_B_TEST_ONLY: "isolated-local-test-only" };
const hub = { GWAP_V2_FOUNDER_HUB: "1", GWAP_V2_ANALYTICS_KEY: KEY, GWAP_V2_ORIGIN_POLICY: REGIME_POLICY_VERSION };

test("default configuration activates nothing, including after the policy is approved as a design", () => {
  const empty = loadV2Config({});
  assert.equal(empty.policy, null); assert.equal(empty.founderHubEnabled, false);
  assert.equal(empty.businessSchemaEnabled, false); assert.equal(empty.starterOffer, null); assert.equal(empty.operatingPolicy, null);
  // Naming the new policy without the isolated-test opt-in must NOT activate it, even though its approval status is "approved".
  const named = loadV2Config(hub);
  assert.equal(named.policy, null); assert.equal(named.policyUnavailableReason, "policy_inactive");
  // The draft's acknowledgement does not unlock the new policy either.
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ALLOW_UNAPPROVED_POLICY: "isolated-preview-only" }).policy, null);
});

test("only the exact local-test opt-in activates the normalized policy", () => {
  const on = loadV2Config({ ...hub, ...OPT_IN });
  assert.equal(on.policy?.version, REGIME_POLICY_VERSION); assert.equal(on.policyUnavailableReason, null);
  for (const bad of ["1", "true", "yes", "isolated-local-test-only ", "ISOLATED-LOCAL-TEST-ONLY", "isolated-preview-only", ""])
    assert.equal(loadV2Config({ ...hub, ...OPT_IN, GWAP_V2_PHASE_B_TEST_ONLY: bad }).policy, null, `rejects ${JSON.stringify(bad)}`);
  for (const nodeEnv of [undefined, "production", "development", "preview", "Test"])
    assert.equal(loadV2Config({ ...hub, ...OPT_IN, NODE_ENV: nodeEnv }).policy, null, `rejects NODE_ENV ${nodeEnv}`);
});

test("hard production and hosted-environment denial, even with every override present", () => {
  const everything = { ...hub, ...OPT_IN, GWAP_V2_ALLOW_UNAPPROVED_POLICY: "isolated-preview-only", GWAP_V2_SHOW_ILLUSTRATIVE_ECONOMICS: "isolated-preview-only" };
  for (const vercel of [{ VERCEL_ENV: "production" }, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { VERCEL: "1" }, { VERCEL_ENV: "" , VERCEL: "1" }]) {
    const cfg = loadV2Config({ ...everything, ...vercel });
    assert.equal(cfg.policy, null, JSON.stringify(vercel)); assert.equal(cfg.policyUnavailableReason, "policy_inactive");
  }
  assert.equal(permitsRegimePolicy({ ...OPT_IN, VERCEL_ENV: "production" }), false);
});

test("malformed or unknown policy configuration fails closed and the draft keeps its previous gates", () => {
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "origin-v3-unknown", ...OPT_IN }).policyUnavailableReason, "policy_unknown");
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "constructor", ...OPT_IN }).policyUnavailableReason, "policy_unknown");
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "  " }).policyUnavailableReason, "policy_not_configured");
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "origin-v1-draft" }).policyUnavailableReason, "policy_unapproved");
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "origin-v1-draft", GWAP_V2_ALLOW_UNAPPROVED_POLICY: "isolated-preview-only" }).policy?.version, "origin-v1-draft");
  assert.equal(loadV2Config({ ...hub, GWAP_V2_ORIGIN_POLICY: "origin-v1-draft", GWAP_V2_ALLOW_UNAPPROVED_POLICY: "isolated-preview-only", VERCEL_ENV: "production" }).policy, null);
  // Phase B does not switch on any later-phase feature.
  const cfg = loadV2Config({ ...hub, ...OPT_IN });
  assert.equal(cfg.businessSchemaEnabled, false); assert.equal(cfg.operationsSchemaEnabled, false); assert.equal(cfg.starterOffer, null); assert.equal(cfg.operatingPolicy, null);
});

// --- HTTP boundary -------------------------------------------------------------------------------------------------
const SECRET = "h".repeat(48), NOW = 1_800_000_000_000;
const cookie = (uid) => issueSessionCookie(uid, { secret: SECRET, now: NOW }).split(";")[0];
const req = (method, body, headers = {}) => Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
  method, headers: { host: "app.example.test", origin: "https://app.example.test", "x-gwap-request": "1", "content-type": "application/json", cookie: cookie("5200000001"), ...headers }
});
const res = () => { const h = {}; return { statusCode: 200, body: "", setHeader(n, v) { h[n.toLowerCase()] = v; }, end(b = "") { this.body = b; }, get json() { return JSON.parse(this.body); } }; };
const spy = () => { const calls = []; return { calls, transaction: (...a) => { calls.push(a); throw new Error("database must not be touched"); } }; };

test("feature off: route is a bare 404 and the database is never called, whatever the policy says", async () => {
  for (const env of [{}, { GWAP_V2_ORIGIN_POLICY: REGIME_POLICY_VERSION, ...OPT_IN }]) {
    const store = spy(); const out = res();
    await handleFounder(req("GET"), out, { config: loadV2Config(env), sessionSecret: SECRET, store, now: NOW });
    assert.equal(out.statusCode, 404); assert.equal(store.calls.length, 0);
  }
});

test("the client cannot inject a score, seed, regime, bounds, balance or identity", async () => {
  const config = loadV2Config({ ...hub, ...OPT_IN });
  for (const extra of [{ seed: 7 }, { questScoreG: 500 }, { score: 2500 }, { verifiedScoreG: 2500 }, { shifted: true }, { regime: "shifted" }, { policyVersion: "origin-v1-draft" }, { rawBounds: {} }, { balanceG: 1e6 }, { founderId: "x" }, { telegramUserId: "1" }]) {
    const store = spy(); const out = res();
    await handleFounder(req("POST", { command: "origin_choose", requestId: "r1", caseId: "streaming-pivot", choiceId: "a", ...extra }), out, { config, sessionSecret: SECRET, store, now: NOW });
    assert.equal(out.statusCode, 400, JSON.stringify(extra)); assert.equal(store.calls.length, 0);
  }
});

test("legacy routes and the draft path are unchanged when the new policy is inactive", async () => {
  const store = createMemoryFounderStore({ commandBudget: { limit: 1000, windowSeconds: 60 } });
  const out = res();
  await handleFounder(req("GET"), out, { config: loadV2Config(baseEnv), sessionSecret: SECRET, store, now: NOW });
  assert.equal(out.statusCode, 200);
  assert.equal(out.json.founder.origin.policy.version, "origin-v1-draft");
  assert.equal(out.json.founder.origin.policy.approvalStatus, "unapproved");
});

test("authentication boundary under the normalized policy: no cookie, a forged cookie or an expired cookie never reach the store", async () => {
  const config = loadV2Config({ ...hub, ...OPT_IN });
  const forged = ((value) => { const at = value.lastIndexOf(".") + 1; return value.slice(0, at) + (value[at] === "A" ? "B" : "A") + value.slice(at + 1); })(cookie("5200000001"));   // first signature character: always significant
  const expired = issueSessionCookie("5200000001", { secret: SECRET, now: NOW - 4_000_000 }).split(";")[0];
  for (const headers of [{ cookie: undefined }, { cookie: forged }, { cookie: expired }, { cookie: "" }]) {
    const store = spy(); const out = res();
    await handleFounder(req("GET", undefined, headers), out, { config, sessionSecret: SECRET, store, now: NOW });
    assert.equal(out.statusCode, 401, JSON.stringify(headers)); assert.equal(store.calls.length, 0);
  }
  for (const headers of [{ origin: "https://evil.example" }, { "x-gwap-request": "0" }, { "content-type": "text/plain" }]) {
    const store = spy(); const out = res();
    await handleFounder(req("POST", { command: "origin_start_run", requestId: "r1" }, headers), out, { config, sessionSecret: SECRET, store, now: NOW });
    assert.equal(out.statusCode, 403, JSON.stringify(headers)); assert.equal(store.calls.length, 0);
  }
});

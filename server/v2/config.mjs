import { getOriginPolicy, isPolicyApproved } from "./origin-policy.mjs";
import { REGIME_POLICY_VERSION, permitsRegimePolicy } from "./origin-regime-policy.mjs";

/**
 * Server-side v2 configuration. Everything defaults to OFF/unavailable.
 *
 *   GWAP_V2_FOUNDER_HUB=1                       enable /api/v2/founder (else 404)
 *   GWAP_V2_ORIGIN_POLICY=<version>             policy used for Origin scoring
 *   GWAP_V2_ALLOW_UNAPPROVED_POLICY=isolated-preview-only
 *                                               explicit acknowledgement required to
 *                                               run a draft policy; never honoured when
 *                                               VERCEL_ENV=production
 *   GWAP_V2_ANALYTICS_KEY=<>=32 bytes>          HMAC key for pseudonymous analytics
 *                                               keys; telemetry is skipped without it
 *   GWAP_V2_MARKET_SCHEMA=1                     migration 005 is present (needed by Phase C only)
 *   GWAP_V2_PHASE_C_TEST_ONLY=isolated-local-test-only
 *                                               with NODE_ENV=test, enables the Streetwear & Resale
 *                                               template; refused in EVERY hosted environment
 *   GWAP_V2_XP_SCHEMA=1                         migration 006 is present (needed by Phase D only)
 *   GWAP_V2_PHASE_D_TEST_ONLY=isolated-local-test-only
 *                                               with NODE_ENV=test, enables the authoritative XP journal on top of the
 *                                               Phase B and Phase C guards; refused in EVERY hosted environment
 *   GWAP_V2_RECOVERY_SCHEMA=1                   draft migration 007 is present (recovery candidate only)
 *   GWAP_V2_RECOVERY_CANDIDATE_TEST_ONLY=isolated-local-test-only
 *                                               with NODE_ENV=test, adds the Comeback / Sponsored recovery commands on top
 *                                               of the Phase C guards; refused in EVERY hosted environment
 *   GWAP_V2_SHOW_ILLUSTRATIVE_ECONOMICS=isolated-preview-only
 *                                               show unapproved illustrative business
 *                                               prices in previews (default: hidden)
 */
import { BUSINESS_TEMPLATES, approvedStarterOffer } from "./business-templates.mjs";
import { permitsPhaseC } from "./phase-c-economics.mjs";
import { streetwearOffer } from "./phase-c-registry.mjs";
import { permitsPhaseD } from "./phase-d-xp.mjs";
import { XP_POLICY_VERSION } from "../v2-xp-policy.mjs";
import { permitsRecoveryCandidate } from "./recovery-service-candidate.mjs";

const ACK = "isolated-preview-only";

export function loadV2Config(env = process.env) {
  const production = env.VERCEL_ENV === "production";
  const founderHubEnabled = env.GWAP_V2_FOUNDER_HUB === "1";
  const requested = typeof env.GWAP_V2_ORIGIN_POLICY === "string" ? env.GWAP_V2_ORIGIN_POLICY.trim() : "";
  const acknowledged = env.GWAP_V2_ALLOW_UNAPPROVED_POLICY === ACK && !production;

  let policy = null;
  let policyUnavailableReason = "policy_not_configured";
  if (requested) {
    const found = getOriginPolicy(requested);
    if (!found) policyUnavailableReason = "policy_unknown";
    else if (found.version === REGIME_POLICY_VERSION && !permitsRegimePolicy(env)) policyUnavailableReason = "policy_inactive";
    else if (!isPolicyApproved(found) && !acknowledged) policyUnavailableReason = "policy_unapproved";
    else { policy = found; policyUnavailableReason = null; }
  }

  const key = env.GWAP_V2_ANALYTICS_KEY;
  const analyticsKey = typeof key === "string" && Buffer.byteLength(key, "utf8") >= 32 ? key : null;

  const businessSchemaEnabled = env.GWAP_V2_FIRST_BUSINESS_SCHEMA === "1";
  const operationsSchemaEnabled = businessSchemaEnabled && env.GWAP_V2_OPERATIONS_SCHEMA === "1";
  const marketSchemaEnabled = operationsSchemaEnabled && env.GWAP_V2_MARKET_SCHEMA === "1";
  // Phase C is a conjunction of independent gates; none of them is an approval flag, and VERCEL/VERCEL_ENV always deny.
  const phaseCEnabled = founderHubEnabled && marketSchemaEnabled && !production && !env.VERCEL && !env.VERCEL_ENV && permitsPhaseC(env);
  // Phase D (OC-A-001 D6) adds its own opt-in to BOTH earlier guards; it never replaces either of them, and nothing
  // here is an approval flag. A hosted variable, production or a missing schema/regime policy leaves it null.
  const xpSchemaEnabled = marketSchemaEnabled && env.GWAP_V2_XP_SCHEMA === "1";
  const phaseDEnabled = phaseCEnabled && xpSchemaEnabled && policy?.version === REGIME_POLICY_VERSION
    && !production && !env.VERCEL && !env.VERCEL_ENV && permitsPhaseD(env);
  // EA-02B: recovery is another conjunction on top of Phase C. Nothing here is an approval flag; migration 007 is a draft.
  const recoverySchemaEnabled = marketSchemaEnabled && env.GWAP_V2_RECOVERY_SCHEMA === "1";
  const recoveryEnabled = phaseCEnabled && recoverySchemaEnabled && !production && !env.VERCEL && !env.VERCEL_ENV && permitsRecoveryCandidate(env);
  const starterOffer = businessSchemaEnabled && !production ? approvedStarterOffer() : null;
  const template = BUSINESS_TEMPLATES.find(t => t.businessTypeId === starterOffer?.businessTypeId);
  return Object.freeze({
    founderHubEnabled,
    businessSchemaEnabled, starterOffer, operationsSchemaEnabled, marketSchemaEnabled, xpSchemaEnabled,
    phaseD: phaseDEnabled ? Object.freeze({ enabled: true, policyVersion: XP_POLICY_VERSION }) : null,
    recoverySchemaEnabled,
    recovery: recoveryEnabled ? Object.freeze({ enabled: true }) : null,
    // EA-03 FD-07: D5 capacity expansion. Another opt-in on top of Phase C (which already refuses every hosted or
    // non-test environment); off unless this isolated acknowledgement is present.
    expansion: phaseCEnabled && env.GWAP_V2_EXPANSION_TEST_ONLY === "isolated-local-test-only" ? Object.freeze({ enabled: true }) : null,
    phaseC: phaseCEnabled ? Object.freeze({ enabled: true, offer: streetwearOffer() }) : null,
    operatingPolicy: operationsSchemaEnabled ? template?.economics.operatingPolicy ?? null : null,
    policy,
    policyUnavailableReason,
    analyticsKey,
    showIllustrativeEconomics: env.GWAP_V2_SHOW_ILLUSTRATIVE_ECONOMICS === ACK && !production,
    production
  });
}

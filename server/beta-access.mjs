/**
 * EA-02F/G: founder-only beta admission, reconciled from draft PR #45 onto the v2.1 architecture.
 *
 * Off unless GWAP_BETA_MODE is set. GWAP_BETA_MODE=restricted admits ONLY the 1-15 numeric Telegram IDs in the
 * server-only GWAP_BETA_ALLOWED_IDS, on every surface that issues or honours a session: /api/session, /api/game AND
 * /api/v2/founder (PR #45 predates the founder API and left it open). Any other mode value, or a missing, empty,
 * malformed, duplicated or oversized list, fails closed with 503. Telegram IDs are sensitive: they live only in server
 * environment variables and never appear in responses, logs, cookies or client bundles.
 */
export class BetaConfigurationError extends Error {
  constructor() { super("Restricted beta is not safely configured"); this.name = "BetaConfigurationError"; }
}
const MAX_TESTERS = 15;
/** Returns null when beta admission is off, else the allowed IDs. Throws BetaConfigurationError to fail closed. */
export function readBetaAccess(env = {}) {
  const mode = env.GWAP_BETA_MODE;
  if (mode === undefined || mode === "") return null;
  if (mode !== "restricted") throw new BetaConfigurationError();
  const raw = env.GWAP_BETA_ALLOWED_IDS;
  if (typeof raw !== "string" || !raw.trim()) throw new BetaConfigurationError();
  const ids = raw.split(",").map((x) => x.trim());
  if (ids.length > MAX_TESTERS || ids.some((x) => !/^[1-9][0-9]{0,18}$/.test(x) || BigInt(x) > 9223372036854775807n)) throw new BetaConfigurationError();
  const unique = new Set(ids);
  if (unique.size !== ids.length) throw new BetaConfigurationError();
  return unique;
}
/** True when the session's user may proceed (admission off, or the user is invited). */
export function betaAdmits(allowed, userId) { return allowed === null || allowed === undefined || allowed.has(String(userId)); }
export function betaUnavailable(res) {
  res.statusCode = 503;
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify({ error: "beta_not_configured" }));
}

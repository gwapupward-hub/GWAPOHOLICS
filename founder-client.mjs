/**
 * v2.1-A Founder client. Server-authoritative: it sends only
 * {command, requestId, caseId, choiceId} and renders what the server returns.
 * Nothing about scores, capital or goals is ever computed or stored locally
 * (no localStorage, no cookies read; the session cookie is HttpOnly).
 */
function headers() { return { "Content-Type": "application/json", "X-GWAP-Request": "1" }; }

const MESSAGES = {
  401: "Telegram session expired. Reopen the game.",
  429: "Too many actions. Please try again in one minute.",
  409: "That move is not available right now."
};

export function hydrateFounder(body) {
  const f = body?.founder;
  if (!f || typeof f !== "object" || f.contract !== 1 || typeof f.enrolled !== "boolean" ||
      !f.capital || !Number.isSafeInteger(f.capital.balanceG) || f.capital.balanceG < 0) {
    throw new Error("Invalid founder response");
  }
  return f;
}

/**
 * Probe: resolves to the snapshot when the feature is on, or null when it is
 * off/unavailable (404, 401, 5xx, network). A disabled feature is invisible.
 */
export async function fetchFounder({ fetcher = fetch } = {}) {
  try {
    const r = await fetcher("/api/v2/founder", { method: "GET", credentials: "same-origin", cache: "no-store" });
    if (!r?.ok) return null;
    return hydrateFounder(await r.json());
  } catch { return null; }
}

export async function sendFounderCommand({ command, requestId, caseId, choiceId, businessTypeId, templateVersion, cycleNumber, policyVersion, opportunityNumber }, { fetcher = fetch } = {}) {
  if (!["origin_start_run", "origin_start_quest", "origin_choose", "enter_hub", "business_open", "operate", "reinvest", "market_commit", "market_resolve", "capacity_upgrade"].includes(command)) throw new Error("Unknown founder command");
  if (typeof requestId !== "string" || !requestId) throw new Error("Missing unique request ID");
  const body = { command, requestId };
  if (caseId !== undefined) body.caseId = caseId;
  if (choiceId !== undefined) body.choiceId = choiceId;
  if (command === "business_open") Object.assign(body, { businessTypeId, templateVersion });
  if (command === "reinvest" || command === "capacity_upgrade") body.policyVersion = policyVersion;
  if (command === "operate") Object.assign(body, { cycleNumber, policyVersion });
  if (command === "market_commit") body.policyVersion = policyVersion;
  if (command === "market_resolve") Object.assign(body, { opportunityNumber, policyVersion });
  const r = await fetcher("/api/v2/founder", { method: "POST", credentials: "same-origin", cache: "no-store", headers: headers(), body: JSON.stringify(body) });
  if (!r?.ok) {
    let code = "";
    try { code = (await r.json())?.error || ""; } catch { /* non-JSON error */ }
    const openingErrors = { cycle_wait: "Your next operating cycle is not open yet.", cycle_changed: "This cycle is already settled. Review the saved receipt.", cycle_closed: "Operating terms are unavailable.", insufficient_capital: command === "reinvest" ? "Your operating capital cannot cover that expansion." : command === "operate" ? "You need enough capital to cover operating costs before opening." : "Your capital must cover the setup cost and operating reserve.", already_open: "Your first business is already open.", offer_unavailable: "These opening terms are unavailable. Review the latest offer.", level_required: "Reach founder Level 5 before opening this business.", not_graduated: "Finish all five Origin quests first.", rolling_limit: "Two operations are already complete in the last 24 hours.", market_unavailable: "Market operations are unavailable.", market_review_required: "Your market history needs a review. Your saved progress is safe." };
    const error = new Error(openingErrors[code] || MESSAGES[r?.status] || "Founder service unavailable. Your confirmed progress is saved.");
    error.status = r?.status; error.code = code;
    throw error;
  }
  return hydrateFounder(await r.json());
}

const RECOVERY_ERRORS = Object.freeze({
  not_distressed: "Recovery opens only while your cash is below 100 G.",
  comeback_exhausted: "Both Comeback grants are used. Sponsored recovery is your route now.",
  comeback_cooldown: "Your next Comeback opens seven days after the last one.",
  comeback_route_available: "Use your Comeback first. Sponsored recovery opens after both Comeback grants.",
  sponsored_cooldown: "Sponsored recovery allows one claim every 24 hours.",
  sponsored_weekly_limit: "You have reached this week's Sponsored limit of 35 G.",
  assessment_retry_cooldown: "You can retake this lesson 24 hours after a failed attempt.",
  assessment_in_progress: "Finish the lesson you already started.",
  assessment_ready: "Your passed lesson is ready. Claim it before it expires.",
  assessment_failed: "A score of at least 80% is needed to claim.",
  assessment_expired: "This lesson expired after 30 minutes. Start a new one.",
  assessment_stale: "A passed lesson must be claimed within 60 minutes. Start a new one.",
  assessment_already_used: "This lesson has already been used for a claim.",
  discipline_lesson_required: "Complete the short risk lesson first. It is a lesson, not a penalty.",
  integrity_review_required: "Your capital record needs an operator review before recovery. Your saved progress is safe.",
  invalid_answers: "Answer every question before submitting."
});

/** EA-02B recovery commands. Returns { founder, recovery }; the client sends kind, attempt and letter answers only. */
export async function sendRecoveryCommand({ command, requestId, kind, attemptId, answers }, { fetcher = fetch } = {}) {
  if (!["recovery_assessment_start", "recovery_assessment_submit", "recovery_claim"].includes(command)) throw new Error("Unknown recovery command");
  if (typeof requestId !== "string" || !requestId) throw new Error("Missing unique request ID");
  const body = { command, requestId };
  if (command !== "recovery_assessment_submit") body.kind = kind;
  if (command !== "recovery_assessment_start") body.attemptId = attemptId;
  if (command === "recovery_assessment_submit") body.answers = answers;
  const r = await fetcher("/api/v2/founder", { method: "POST", credentials: "same-origin", cache: "no-store", headers: headers(), body: JSON.stringify(body) });
  if (!r?.ok) {
    let code = "";
    try { code = (await r.json())?.error || ""; } catch { /* non-JSON error */ }
    const error = new Error(RECOVERY_ERRORS[code] || MESSAGES[r?.status] || "Recovery is unavailable. Your confirmed progress is saved.");
    error.status = r?.status; error.code = code;
    throw error;
  }
  const json = await r.json();
  return { founder: hydrateFounder(json), recovery: json.recovery ?? null };
}

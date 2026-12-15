import { esc } from "./cinematic-view.mjs";
import { CHARACTER_ART, sceneDirection, storyAssetExt } from "./story-runtime.mjs";

/**
 * Presentation-only markup for the v2.1-A Origin flow and Founder Hub.
 * Receives the server's snapshot and never computes scores, capital, goals or
 * eligibility. Every server string is escaped. No purchase control exists for
 * upcoming businesses: previews render as information only.
 */
const fmt = (value) => new Intl.NumberFormat("en-US").format(value);

const CAPITAL_COPY = {
  zero: { chip: "ZERO CAPITAL", tone: "is-zero", text: "You start with 0 G. That is a starting line, not a verdict: replay the Origin to earn capital." },
  insufficient: { chip: "INSUFFICIENT STARTING CAPITAL", tone: "is-low", text: "Not enough yet to open a company. Replay the Origin to raise it. Only improvements pay." },
  unclassified: { chip: "CAPITAL VERIFIED", tone: "is-ok", text: "Your Origin capital is verified and held for your first company." }
};
const HERO_LINE = {
  zero: "Zero capital is a starting line, not a verdict. Beat your best and the Origin pays you for it.",
  insufficient: "Not enough to open a company yet. Replay the Origin. Only an improvement pays, and a worse run never costs you.",
  unclassified: "Your Origin is verified. Your first company is next. Until then, your capital waits for you."
};
const GOAL_CHIP = { completed: "DONE", in_progress: "IN PROGRESS", available: "UP NEXT", upcoming: "UPCOMING" };

/* ------------------------- Founder progression (Phase D) ------------------------- */
// Presentation only. Every value below arrives in the server snapshot (`state.progression`); nothing is computed, stored
// or inferred here, and every string is escaped. With no `progression` (journal disabled) all of these render nothing.
const ELIGIBILITY_COPY = { open: "OPEN", eligible: "READY", locked: "LOCKED" };
const pct = (n) => Math.max(0, Math.min(100, Number(n) || 0));

/** One compact line: used on the Origin gate. */
export function progressionStrip(p) {
  if (!p?.available) return "";
  return `<p class="fh-xp-strip" aria-label="Founder level"><b>LEVEL ${fmt(p.level)}</b> · ${esc(String(p.rank).toUpperCase())} · ${fmt(p.totalXp)} XP</p>`;
}

/** After a quest result. XP is earned once per quest, so a replay shows an explanation instead of a reward. */
export function questXpLine(state, caseId) {
  const p = state.progression;
  if (!p?.available) return "";
  if ((state.quest?.runNumber ?? 1) > 1) return `<p class="panel-fine fh-xp-line">XP is earned once per quest. Replays add none. Your XP: ${fmt(p.totalXp)}.</p>`;
  const a = p.accomplishments.find((x) => x.id === "quest:" + caseId);
  if (!a?.earned) return "";
  const finalized = state.quest?.status === "finalized";
  return `<div class="panel-balance fh-xp-line"><small>FOUNDER XP</small><b>+${fmt(a.xp)} XP${finalized ? "" : ` · ${fmt(p.totalXp)} TOTAL`}</b></div>`;
}

export function graduationXpLine(state, { replay }) {
  const p = state.progression;
  if (!p?.available) return "";
  if (replay) return `<p class="panel-fine fh-xp-line">XP is earned once per accomplishment. Replays add none. Your XP: ${fmt(p.totalXp)}.</p>`;
  const a = p.accomplishments.find((x) => x.id === "v1:graduated");
  return `<div class="panel-balance fh-xp-line"><small>FOUNDER XP · LEVEL ${fmt(p.level)} · ${esc(String(p.rank).toUpperCase())}</small><b>${a?.earned ? `+${fmt(a.xp)} XP · ` : ""}${fmt(p.totalXp)} TOTAL</b></div>`;
}

export function progressionPanel(p) {
  if (!p) return "";
  if (!p.available) {
    return `<section class="fh-progress is-unavailable" aria-labelledby="fh-progress-title"><div class="arcade-section-title"><strong id="fh-progress-title" tabindex="-1">FOUNDER PROGRESSION</strong><small>UNDER REVIEW</small></div>
      <p class="fh-note">${esc(p.message)}</p></section>`;
  }
  const next = p.nextLevelXp === null ? "You have reached the highest level." : `${fmt(p.xpToNext)} XP to Level ${fmt(p.level + 1)} (${fmt(p.nextLevelXp)} XP).`;
  const e = p.businessEligibility;
  return `<section class="fh-progress" aria-labelledby="fh-progress-title">
    <div class="arcade-section-title"><strong id="fh-progress-title" tabindex="-1">FOUNDER PROGRESSION</strong><small>LEVEL ${fmt(p.level)} · ${esc(String(p.rank).toUpperCase())}</small></div>
    <div class="fh-level"><div><span>LEVEL</span><strong>${fmt(p.level)}</strong></div><div><span>RANK</span><strong>${esc(p.rank)}</strong></div><div><span>TOTAL XP</span><strong>${fmt(p.totalXp)}</strong></div></div>
    <div class="fh-meter" role="progressbar" aria-label="Progress to Level ${fmt(p.level + 1)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(p.progressPercent)}"><i style="width:${pct(p.progressPercent)}%"></i></div>
    <p class="fh-note">${esc(next)} Levels run to ${fmt(p.levelCap)}.</p>
    <h3 class="fh-sub">VERIFIED ACCOMPLISHMENTS</h3>
    <ul class="fh-accomplish">${p.accomplishments.map((a) => `<li class="${a.earned ? "is-earned" : ""}"><span class="fh-tick" aria-hidden="true">${a.earned ? "✓" : "○"}</span>
      <span><strong>${esc(a.label)}</strong><small>${esc(a.detail)}</small></span><b>${a.earned ? "+" : ""}${fmt(a.xp)} XP<span class="sr-only">${a.earned ? " earned" : " available"}</span></b></li>`).join("")}</ul>
    <h3 class="fh-sub">BUSINESS ELIGIBILITY <em class="fh-chip">${ELIGIBILITY_COPY[e.status] ?? "LOCKED"}</em></h3>
    <ul class="fh-accomplish fh-req">${e.requirements.map((r) => `<li class="${r.met ? "is-earned" : ""}"><span class="fh-tick" aria-hidden="true">${r.met ? "✓" : "○"}</span>
      <span><strong>${esc(r.label)}</strong><small>${r.id === "level" ? `You are Level ${fmt(r.current)}.` : r.id === "capital" ? `You hold ${fmt(r.currentG)} G.` : r.met ? "Done." : "Not yet."}</small></span><b>${r.met ? "MET" : "NOT YET"}</b></li>`).join("")}</ul>
    <h3 class="fh-sub">LOCKED FOR LATER</h3>
    <ul class="fh-accomplish fh-locked">${p.locked.map((x) => `<li><span class="fh-tick" aria-hidden="true">–</span><span><strong>${esc(x.label)}</strong><small>${esc(x.note)}</small></span><b>LOCKED</b></li>`).join("")}</ul>
    ${p.message ? `<p class="fh-note fh-xp-message"><strong>${esc(p.message)}</strong></p>` : ""}
    <p class="fh-note">${esc(p.note)}</p></section>`;
}

/** Presentation-only: picks result art for a verified score (never used for any economic decision). */
export function storyBandForScore(scoreG, maxG) {
  const ratio = maxG > 0 ? scoreG / maxG : 0;
  return ratio >= 0.75 ? "strong" : ratio >= 0.5 ? "steady" : ratio >= 0.25 ? "rough" : "collapse";
}

function picture(base, cls, size) {
  const webp = storyAssetExt(base) === "webp" ? `<source type="image/webp" srcset="${esc(base)}.webp">` : "";
  return `<picture>${webp}<img class="${cls}" src="${esc(base)}.jpg" alt="" width="${size}" height="${size}" decoding="async"></picture>`;
}

function draftChip(state) {
  return state.origin?.policy?.approvalStatus === "unapproved"
    ? `<p class="fh-draft" role="note"><b>PREVIEW SCORING</b> Scoring numbers are not final and may change before launch.</p>`
    : "";
}

const FINE = `<p class="fh-fine">Fictional, non-transferable G · no cash value · educational simulation</p>`;

/* ----------------------------- Origin gate ----------------------------- */

export function originGatePage(state) {
  const o = state.origin;
  if (!o.available) {
    return `<div class="fh-page page-enter"><div class="eyebrow with-line">FOUNDER ENTRY <span>NOT OPEN YET</span></div>
      <div class="page-heading"><h1>THE ORIGIN<br><em>OPENS SOON.</em></h1><p>${esc(o.unavailableMessage || "Origin qualification is not open yet.")}</p></div>${FINE}</div>`;
  }
  const cta = state.nextStep?.action;
  // The button must do what its label says for every server-provided next step, not only "start".
  const ctaAction = { origin_start_run: "fh-start-run", enter_hub: "fh-enter-hub", open_origin: "fh-open-run" }[cta?.kind];
  return `<div class="fh-page page-enter"><div class="eyebrow with-line">FOUNDER ENTRY <span>THE BUSINESS UNDERWORLD</span></div>
    <div class="page-heading"><h1>START AT<br><em>ZERO.</em></h1><p>You begin with 0 G. Play five cinematic quests. Your verified Origin Score becomes your startup capital.</p></div>
    ${draftChip(state)}
    ${progressionStrip(state.progression)}
    <ol class="fh-rules">
      <li><b>1</b><span><strong>Five quests, four decisions each.</strong><small>Every choice changes what happens next.</small></span></li>
      <li><b>2</b><span><strong>Capital arrives when you finish all five.</strong><small>An unfinished run earns nothing, and you can pick it up later.</small></span></li>
      <li><b>3</b><span><strong>Replay as often as you like.</strong><small>Only a score above your personal best pays. A lower score never costs you.</small></span></li>
    </ol>
    <p class="fh-note">Played the original season? Your original coins stay exactly as they are and are completely separate from your founder capital.</p>
    ${cta && ctaAction ? `<button class="arcade-button" data-action="${ctaAction}">${esc(cta.label)} <b>→</b></button>` : ""}
    ${FINE}</div>`;
}

/* ---------------------------- Origin run page ---------------------------- */

export function originRunPage(state, quests) {
  const q = state.quest;
  const done = new Set(q.completed.map((c) => c.caseId));
  const openId = q.draft?.caseId ?? null;
  const next = quests.find((entry) => !done.has(entry.id));
  const max = state.origin.policy.maxScoreG;
  return `<div class="fh-page page-enter"><div class="eyebrow with-line">ORIGIN RUN ${q.runNumber} <span>${done.size} / ${q.questIds.length} QUESTS</span></div>
    <div class="page-heading"><h1>YOUR<br><em>ORIGIN.</em></h1><p>Finish all five to verify your score. Capital is credited once, when the run is complete.</p></div>
    ${draftChip(state)}
    ${progressionStrip(state.progression)}
    <div class="fh-score"><span>SCORE SO FAR</span><strong>${fmt(q.provisionalScoreG)}<small> / ${fmt(max)}</small></strong><em>Provisional until all five are done</em></div>
    <div class="case-list">${quests.map((entry) => {
      const row = q.completed.find((c) => c.caseId === entry.id);
      return `<button class="case-list-item ${row ? "done" : ""}" data-action="${row ? "fh-view-quest" : "fh-open-quest"}" data-case="${esc(entry.id)}">
        <div class="case-list-num">${esc(entry.number)}</div><div class="case-list-content"><span class="case-list-category">${esc(entry.category.toUpperCase())} <span>· ${entry.minutes} MIN</span></span><strong>${esc(entry.title)}</strong><small>${row ? `SCORED · ${fmt(row.questScoreG)} / ${fmt(row.maxQuestScoreG)}` : openId === entry.id ? "IN PROGRESS · RESUME" : esc(entry.hook)}</small></div><span class="case-list-arrow">${row ? "✓" : "↗"}</span>
      </button>`;
    }).join("")}</div>
    ${next ? `<button class="arcade-button" data-action="fh-open-quest" data-case="${esc(openId ?? next.id)}">${openId ? "RESUME QUEST" : "PLAY NEXT QUEST"} <b>→</b></button>` : ""}
    ${FINE}</div>`;
}

/* ------------------------- Cinematic quest panels ------------------------- */

export function originIntroPanel(entry, evidence, { index, total, maxScoreG }) {
  return `<p class="panel-kicker">ORIGIN QUEST ${index} OF ${total} <b aria-hidden="true">✦</b></p>
    <h1 class="panel-title" tabindex="-1">${esc(entry.title.toUpperCase())}<em>.</em></h1>
    <p class="panel-hook">${esc(entry.hook)}</p>
    <div class="panel-evidence">${evidence.slice(0, 3).map((e) => `<div><small>${esc(e.label)}</small><b>${esc(e.value)}</b></div>`).join("")}</div>
    <button type="button" class="story-cta" data-action="og-decide">LET'S DO BUSINESS <b aria-hidden="true">→</b></button>
    <p class="panel-fine">4 moves · up to ${fmt(maxScoreG)} Origin points · capital is credited when all five quests are done</p>`;
}

export function originDecisionPanel(step) {
  return `<p class="panel-kicker">⚡ WHAT'S YOUR MOVE? <small>TAP ONE</small></p>
    <h2 class="panel-prompt" tabindex="-1">${esc(step.prompt)}</h2>
    <div class="story-choices">${step.choices.map((c, i) => `<button type="button" class="story-choice" data-action="og-choose" data-choice="${esc(c.id)}"><span class="choice-letter" aria-hidden="true">${String.fromCharCode(65 + i)}</span><span class="choice-copy"><strong>${esc(c.label)}</strong><small>${esc(c.detail)}</small></span></button>`).join("")}</div>
    <p class="panel-fine">Your choice locks immediately. Your quest score comes after round ${step.total}.</p>`;
}

export function originConsequencePanel(movesMade, total) {
  return `<p class="panel-kicker">MOVE ${movesMade} LOCKED IN <b aria-hidden="true">✓</b></p>
    <h2 class="panel-title is-small" tabindex="-1">THAT HAD <em>CONSEQUENCES.</em></h2>
    <p class="panel-fine">Your quest score unlocks after all ${total} decisions.</p>
    <button type="button" class="story-cta" data-action="og-next">ROUND ${movesMade + 1} <b aria-hidden="true">→</b></button>
    <button type="button" class="story-text-btn" data-action="story-exit">Pause and keep my progress</button>`;
}

export function originScoreOverlay(row) {
  return `<div class="stage-score gain" role="status"><span class="score-sign">+</span><b class="count-value" data-target="${row.questScoreG}">${fmt(row.questScoreG)}</b><small>PTS</small><em>ORIGIN POINTS · OUT OF ${fmt(row.maxQuestScoreG)}</em></div>`;
}

export function originQuestResultPanel({ row, state, nextEntry }) {
  const finalized = state.quest.status === "finalized";
  const cta = finalized
    ? `<button type="button" class="story-cta" data-action="og-graduate">SEE YOUR VERIFIED SCORE <b aria-hidden="true">→</b></button>`
    : nextEntry
      ? `<button type="button" class="story-cta" data-action="og-next-quest" data-case="${esc(nextEntry.id)}">NEXT QUEST: ${esc(nextEntry.title.toUpperCase())} <b aria-hidden="true">→</b></button>`
      : `<button type="button" class="story-cta" data-action="story-exit">BACK TO YOUR ORIGIN <b aria-hidden="true">→</b></button>`;
  return `<p class="panel-kicker">★ QUEST COMPLETE ★</p>
    <h2 class="panel-title is-small" tabindex="-1">${row.band === "strong" || row.band === "steady" ? "NICE <em>MOVE!</em>" : "TOUGH <em>CALL.</em>"}</h2>
    <div class="panel-balance"><small>RUN SCORE SO FAR${finalized ? "" : " (PROVISIONAL)"}</small><b>${fmt(state.quest.provisionalScoreG)} PTS</b></div>
    ${questXpLine(state, row.caseId)}
    <details class="panel-details"><summary>REPLAY YOUR DECISIONS <b aria-hidden="true">⌄</b></summary>${row.result.steps.map((s, i) => `<div><small>ROUND ${i + 1}</small><strong>${esc(s.label)}</strong><p>${esc(s.outcome)}</p></div>`).join("")}</details>
    ${cta}
    <button type="button" class="story-text-btn" data-action="story-exit">Pause and keep my progress</button>
    <p class="panel-fine">Simulated educational outcomes only. Points are not G until your run is complete.</p>`;
}

/* ------------------------------ Graduation ------------------------------ */

export function graduationOverlay(scoreG, maxScoreG) {
  return `<div class="stage-score gain" role="status"><span class="score-sign"></span><b class="count-value" data-target="${scoreG}">${fmt(scoreG)}</b><small>/ ${fmt(maxScoreG)}</small><em>VERIFIED ORIGIN SCORE</em></div>`;
}

export function graduationLines(state, replay) {
  const r = state.receipts[0];
  if (!r) return ["Your Origin is verified."];
  if (r.outcome === "credited") {
    return [replay ? `A new personal best. ${fmt(r.creditDeltaG)} G added to your capital.` : `Your Origin is verified. ${fmt(r.creditDeltaG)} G is now your startup capital.`,
      "Only the part above your old best is paid. Next time, beat it again."];
  }
  return r.verifiedScoreG === 0 && !replay
    ? ["Your Origin is verified. You start with 0 G, and that is a real starting line.", "Every replay is free. Beat your best and the difference is yours."]
    : [`Verified: ${fmt(r.verifiedScoreG)}. Your best is ${fmt(r.bestAfterG)}, so no new capital this time.`, "A lower score never costs you anything. Try again whenever you want."];
}

export function graduationPanel(state, { replay }) {
  const r = state.receipts[0];
  const credited = r?.outcome === "credited";
  return `<p class="panel-kicker">${replay ? "REPLAY VERIFIED" : "ORIGIN VERIFIED"} <b aria-hidden="true">✓</b></p>
    <h2 class="panel-title is-small" tabindex="-1">${replay ? (credited ? "NEW <em>BEST!</em>" : "BEST <em>STANDS.</em>") : "YOU'RE A <em>FOUNDER.</em>"}</h2>
    <div class="panel-balance"><small>${credited ? "CAPITAL ADDED" : "CAPITAL ADDED THIS RUN"}</small><b>${credited ? "+" + fmt(r.creditDeltaG) : "0"} G</b></div>
    <div class="panel-balance"><small>STARTUP CAPITAL</small><b>◉ ${fmt(state.capital.balanceG)} G</b></div>
    ${graduationXpLine(state, { replay })}
    <button type="button" class="story-cta" data-action="${replay ? "og-hub" : "fh-enter-hub"}">${replay ? "BACK TO THE FOUNDER HUB" : "ENTER THE FOUNDER HUB"} <b aria-hidden="true">→</b></button>
    <p class="panel-fine">Fictional, non-transferable G. Verified on the server, recorded once.</p>`;
}

/* ------------------------------ Founder Hub ------------------------------ */

function goalCard(goal) {
  const pct = goal.progress ? Math.round((goal.progress.current / goal.progress.total) * 100) : 0;
  return `<li class="fh-goal is-${esc(goal.status)}" data-goal="${esc(goal.id)}">
    <b class="fh-goal-n">${goal.order}</b>
    <span class="fh-goal-copy"><strong>${esc(goal.title)}</strong><small>${esc(goal.why)}</small>
      ${goal.progress ? `<span class="fh-goal-bar" aria-hidden="true"><i style="width:${pct}%"></i></span><small>${goal.progress.current} of ${goal.progress.total} complete</small>` : ""}
      ${goal.nextAction ? `<small class="fh-goal-next">${esc(goal.nextAction)}</small>` : ""}</span>
    <em class="fh-chip">${GOAL_CHIP[goal.status] || "UPCOMING"}</em></li>`;
}

function previewCard(p) {
  return `<li class="fh-preview" data-business-type="${esc(p.businessTypeId)}">
    <span class="fh-preview-copy"><small>${esc(p.category.toUpperCase())}</small><strong>${esc(p.name)}</strong><small>${esc(p.blurb)}</small>
      <small class="fh-price">${esc(p.pricing.label)}${p.pricing.setupCostG != null ? ` Setup ${fmt(p.pricing.setupCostG)} G · reserve ${fmt(p.pricing.minimumOperatingReserveG)} G.` : ""}</small></span>
    <em class="fh-chip">UPCOMING</em></li>`;
}

function operationsPanel(operations) {
  if (!operations) return "";
  const { offer, history, totalXp } = operations;
  if (!offer && !history.length) return "";
  return `<section class="fh-next" aria-label="Business operations"><small>BUSINESS OPERATIONS · ${fmt(totalXp)} XP</small>
    ${offer ? `<h2>Plan cycle ${fmt(offer.cycleNumber)}</h2>
      <p>Pay for stock and overhead before sales. You can serve up to ${fmt(offer.capacity)} units. Unsold stock brings in no revenue this cycle.</p>
      ${offer.nextAt ? `<p>Next opening: ${esc(new Date(offer.nextAt).toLocaleString())}.</p>` : ""}
      ${offer.choices.map(o=>`<button type="button" class="cta secondary" data-action="fh-operate"
        data-choice="${esc(o.id)}" data-cycle="${offer.cycleNumber}" data-version="${offer.version}">${esc(o.label)} ·
        stock ${fmt(o.stock)}, pay ${fmt(o.costG)} G, sell at ${fmt(o.unitPriceG)} G each</button>`).join("")}` : ""}
    ${offer?.upgrade ? `<button type="button" class="cta secondary" data-action="fh-reinvest" data-choice="${esc(offer.upgrade.id)}"
      data-version="${offer.version}" ${offer.upgrade.affordable ? "" : "disabled"}>Expand capacity by ${fmt(offer.upgrade.extraCapacity)} · pay ${fmt(offer.upgrade.costG)} G</button>` : ""}
    ${operations.upgrades.map(u=>`<p>Capacity expansion · +${fmt(u.extraCapacity)} units · ${fmt(u.costG)} G paid · ${fmt(u.balanceAfterG)} G after purchase.</p>`).join("")}
    ${history.length ? `<h3 tabindex="-1" id="cycle-receipt">Latest operating receipts</h3>
      <ol>${history.map(r=>`<li>Cycle ${fmt(r.cycleNumber)} · ${fmt(r.unitsSold)} sold.
        Because you chose ${r.supplier === "scheduled" ? "scheduled deliveries" : "flexible orders"}, the supplier served this cycle under those terms.
        Revenue ${fmt(r.revenueG)} G − costs ${fmt(r.costG)} G = ${fmt(r.netG)} G.
        Capital ${fmt(r.balanceAfterG)} G · ${fmt(r.xp)} XP earned.</li>`).join("")}</ol>` : ""}</section>`;
}

const PLAN_LABEL = { conservative: "Conservative", balanced: "Balanced", aggressive: "Aggressive" };
const FORECAST_COPY = { weak: "WEAK", normal: "NORMAL", strong: "STRONG" };
const GATE_COPY = {
  cycle_wait: "The next opportunity is not open yet. Every operation or pause starts a six-hour wait.",
  rolling_limit: "Two operations are already complete in the last 24 hours.",
  review_required: "Your market history needs a review. Your saved progress is safe."
};
function marketReceipt(r) {
  if (r.kind === "paused") {
    return `<li>Opportunity ${fmt(r.opportunityNumber)} · Paused. The market turned out ${esc(r.market)} (forecast ${esc(r.forecast)}). No stock bought, no sales, no cost.</li>`;
  }
  return `<li>Opportunity ${fmt(r.opportunityNumber)} · ${esc(PLAN_LABEL[r.choiceId] ?? r.choiceId)} plan. The market turned out ${esc(r.market)} (forecast ${esc(r.forecast)}).
    ${fmt(r.unitsSold)} sold, ${fmt(r.unsoldUnits)} unsold and written down. Revenue ${fmt(r.revenueG)} G − costs ${fmt(r.costG)} G = ${r.netG < 0 ? "−" : ""}${fmt(Math.abs(r.netG))} G.
    Capital ${fmt(r.balanceAfterG)} G.</li>`;
}
/** Streetwear & Resale (OC-A-001 D3/D4). Shows the forecast only; the actual market appears in a receipt after the decision. */
function marketPanel(market) {
  if (!market || !market.supplier) return "";
  const { opportunity, gate, health, history, warnings, terms } = market;
  const opens = gate?.availableAt ? new Date(gate.availableAt).toLocaleString() : "";
  return `<section class="fh-next fh-market" id="fh-market" aria-label="Streetwear market">
    <small>${esc(market.template.name.toUpperCase())} · MARKET</small>
    <h2 tabindex="-1" id="fh-market-title">${opportunity ? `Opportunity ${fmt(opportunity.number)}` : "Next opportunity"}</h2>
    <p>Capital ${fmt(health.balanceG)} G · ${esc(health.status)}. Completed in the last ${fmt(terms.windowHours)} hours: ${fmt(gate?.completedInWindow ?? 0)} of ${fmt(terms.maxCompletedPerWindow)}.</p>
    ${warnings.map((w) => `<p class="fh-capital is-low" role="note" data-warning="${esc(w.id)}">${esc(w.text)}</p>`).join("")}
    <details class="fh-note"><summary>Market intelligence</summary><p>Baseline market probabilities: weak 25%, normal 50%, strong 25%. Forecast accuracy: 70%; each incorrect signal has a 15% chance given the actual market. The actual market remains hidden until you settle or pause. Profit is not guaranteed.</p></details>
    ${opportunity ? `<p class="fh-forecast">Forecast: <strong data-forecast="${esc(opportunity.forecast)}">${esc(FORECAST_COPY[opportunity.forecast] ?? "")}</strong>. ${esc(opportunity.disclosure)}</p>
      <p>Each plan is paid for before any sale. You can serve at most ${fmt(terms.capacity)} units. Unsold stock is written down with no carryover.</p>
      ${opportunity.strategies.map((o) => `<button type="button" class="cta secondary" data-action="fh-market-resolve" data-choice="${esc(o.id)}"
        data-opportunity="${opportunity.number}" data-version="${market.policyVersion}" ${o.affordable ? "" : "disabled"}>${esc(PLAN_LABEL[o.id] ?? o.id)} plan ·
        stock ${fmt(o.stock)}, pay ${fmt(o.costG)} G, sell at ${fmt(o.unitPriceG)} G each${Number.isSafeInteger(o.worstCaseNetG) ? ` · worst case ${o.worstCaseNetG < 0 ? "−" : ""}${fmt(Math.abs(o.worstCaseNetG))} G` : ""}</button>`).join("")}
      <button type="button" class="cta secondary" data-action="fh-market-resolve" data-choice="pause" data-opportunity="${opportunity.number}"
        data-version="${market.policyVersion}">Pause this opportunity · free</button>
      <p class="fh-note">${esc(terms.pause)}</p>` : gate?.open
      ? `<p>No opportunity is open. Ask for the next forecast when you are ready.</p>
         <button type="button" class="cta primary" data-action="fh-market-commit" data-version="${market.policyVersion}">See the next market forecast</button>`
      : `<p>${esc(GATE_COPY[gate?.reason] ?? GATE_COPY.review_required)}${opens && gate?.reason !== "review_required" ? ` Next opening: ${esc(opens)}.` : ""}</p>`}
    ${expansionPanel(market.expansion)}
    <h3 tabindex="-1" id="market-receipt">Operating receipts</h3>
    ${history.length ? `<ol>${history.map(marketReceipt).join("")}</ol>` : "<p>No opportunity has been settled yet. Profit is not guaranteed; a loss is possible.</p>"}</section>`;
}

const EXPANSION_REASON = Object.freeze({
  already_expanded: "Capacity is already expanded.", level_required: "Reach Level 6.", settled_cycles_required: "Settle at least five operating cycles.",
  cumulative_profit_required: "Earn at least 100 G cumulative net operating profit.", financial_distress: "Restore a healthy balance of 250 G or more.",
  unsettled_operation: "Resolve the open opportunity first.", insufficient_capital: "Keep at least 250 G after paying 300 G."
});
/** EA-03 FD-07: D5 expansion. Every missing condition is listed; past recovery help is never one of them. */
export function expansionPanel(ex) {
  if (!ex) return "";
  if (ex.reviewRequired) return `<section class="fh-note" id="fh-expansion"><h3>Capacity expansion</h3><p>Expansion needs a history review. Nothing was charged.</p></section>`;
  const p = ex.progress;
  return `<section class="fh-note" id="fh-expansion" aria-labelledby="fh-expansion-title"><h3 tabindex="-1" id="fh-expansion-title">Capacity expansion</h3>
    <p>Capacity now: ${fmt(ex.capacity)} units. One upgrade: pay ${fmt(ex.costG)} G for +${fmt(ex.extraCapacity)} units. It earns no XP and does not guarantee returns.</p>
    <p>Progress: Level ${p.level === null ? "unknown" : fmt(p.level)} of ${fmt(ex.requirements.minimumLevel)} · cycles ${fmt(p.settledCycles)} of ${fmt(ex.requirements.minimumSettledCycles)} · net profit ${p.cumulativeNetG < 0 ? "−" : ""}${fmt(Math.abs(p.cumulativeNetG))} of ${fmt(ex.requirements.minimumCumulativeNetG)} G.</p>
    ${ex.eligible ? `<button type="button" class="cta primary" data-action="fh-capacity-upgrade" data-choice="${esc(ex.upgradeId)}" data-version="${ex.policyVersion}">Expand capacity · pay ${fmt(ex.costG)} G</button>`
      : `<ul>${ex.reasons.map((r) => `<li data-reason="${esc(r)}">${esc(EXPANSION_REASON[r] ?? "Not available yet.")}</li>`).join("")}</ul>`}</section>`;
}
const PLAN_NAME = Object.freeze({ conservative: "Conservative", balanced: "Balanced", aggressive: "Aggressive" });
/** EA-03 FD-02: verified weak-market downside for each supplier and plan, from the engine. The founder still chooses freely. */
export function supplierRiskPanel(risk) {
  if (!risk) return "";
  const signed = (n) => `${n < 0 ? "−" : ""}${fmt(Math.abs(n))} G`;
  return `<section class="fh-note" id="fh-supplier-risk" aria-labelledby="fh-supplier-risk-title"><h3 id="fh-supplier-risk-title">Supplier risk in a weak market</h3>
    <p>${esc(risk.copy.recommendation)}</p><p>${esc(risk.copy.flexibleRisk)}</p><p>${esc(risk.copy.workingCapital)}</p>
    ${risk.downside.map((d) => `<table class="fh-risk" data-supplier="${esc(d.supplier)}"><caption>${d.supplier === "scheduled" ? "Scheduled (recommended)" : "Flexible"}</caption>
      <thead><tr><th scope="col">Plan</th><th scope="col">Weak-market result</th><th scope="col">Worst cases in a row from 250 G</th></tr></thead>
      <tbody>${d.plans.map((x) => `<tr><th scope="row">${esc(PLAN_NAME[x.choiceId] ?? x.choiceId)}</th><td>${fmt(x.weakUnitsSold)} sold · ${signed(x.weakNetG)}</td><td>${fmt(x.worstCaseRunFromReserve)}</td></tr>`).join("")}</tbody></table>`).join("")}
    <p class="fh-note">${esc(risk.copy.notAdvice)}</p></section>`;
}

const RECOVERY_REASON = Object.freeze({
  eligible: "Available now after a passed lesson.",
  not_distressed: "Opens only while your cash is below 100 G.",
  comeback_exhausted: "Both lifetime grants are used.",
  comeback_cooldown: "Opens again seven days after your last grant.",
  comeback_route_available: "Opens after both Comeback grants are used.",
  comeback_business_required: "For business owners. Before your first business, replay the Origin instead.",
  origin_replay_available: "Before your first business, replay the Origin: every new personal best adds G.",
  sponsored_cooldown: "One claim every 24 hours.",
  sponsored_weekly_limit: "This week's 35 G limit is reached.",
  integrity_review_required: "Your capital record needs an operator review first. Your saved progress is safe."
});
const KIND_LABEL = { comeback: "Comeback", sponsored: "Sponsored", discipline: "Risk lesson" };
const when = (ms) => esc(new Date(ms).toLocaleString());
function recoveryLesson(a) {
  return `<form class="fh-recovery-lesson" data-attempt="${esc(a.assessmentId)}" aria-label="${esc(KIND_LABEL[a.kind])} lesson">
    <p><strong>${esc(KIND_LABEL[a.kind])} lesson</strong> · ${fmt(a.questions.length)} questions · answer by ${when(a.expiresAt)}. You need 80% to pass.</p>
    ${a.questions.map((q, i) => `<fieldset><legend>${fmt(i + 1)}. ${esc(q.prompt)}</legend>
      ${q.options.map((o) => `<label class="quiz-option"><input type="radio" name="rq-${esc(q.questionId)}" value="${esc(o.id)}" required /><span>${esc(o.text)}</span></label>`).join("")}</fieldset>`).join("")}
    <button type="button" class="cta primary" data-action="fh-recovery-submit" data-attempt="${esc(a.assessmentId)}">Submit answers</button></form>`;
}
/** EA-02B. Server-derived recovery status: the client shows it and sends kind, attempt and letter answers only. */
export function recoveryPanel(rc) {
  if (!rc) return "";
  const busy = (k) => rc.openAssessments.some((a) => a.kind === k) || rc.readyAssessments.some((a) => a.kind === k);
  if (!rc.distressed && !rc.comeback.grantsUsed && !rc.sponsored.claimsInLast7Days && !rc.openAssessments.length && !rc.readyAssessments.length) return "";
  const start = (kind, label) => rc.retryAt?.[kind]
    ? `<p>You can retake the ${esc(KIND_LABEL[kind])} lesson after ${when(rc.retryAt[kind])}.</p>`
    : `<button type="button" class="cta secondary" data-action="fh-recovery-start" data-kind="${kind}">${esc(label)}</button>`;
  const route = (kind, reason, label) => `<li><strong>${esc(KIND_LABEL[kind])}</strong> · ${esc(RECOVERY_REASON[reason] ?? "Unavailable right now.")}
    ${rc.distressed && reason === "eligible" && !busy(kind) && !rc.disciplineLessonRequired ? start(kind, label) : ""}</li>`;
  return `<section class="fh-next fh-recovery" id="fh-recovery" aria-label="Recovery">
    <small>RECOVERY · NO XP</small>
    <h2 tabindex="-1" id="fh-recovery-title">${rc.distressed ? "Rebuild your working capital" : "Recovery record"}</h2>
    <p>Cash ${fmt(rc.balanceG)} G. A Comeback tops you up to 250 G: two in a lifetime, 500 G at most, seven days apart. After both, Sponsored recovery pays up to 20, 10 and 5 G per claim by your lesson score, at most 35 G a week and once a day. Every claim needs a lesson passed at 80% or more. Recovery never gives XP, and it never sells or takes anything you own.</p>
    <p>Comeback used: ${fmt(rc.comeback.grantsUsed)} of 2 · ${fmt(rc.comeback.grantedG)} of 500 G. Sponsored this week: ${fmt(rc.sponsored.grantedInLast7DaysG)} of 35 G.</p>
    ${rc.disciplineLessonRequired ? `<p class="fh-capital is-low" role="note">Your recent plans went bigger on weak forecasts and paused on better ones. Take one short risk lesson first. It is a lesson, not a penalty.</p>
      ${busy("discipline") ? "" : start("discipline", "Start the risk lesson")}` : ""}
    ${rc.openAssessments.map(recoveryLesson).join("")}
    ${rc.readyAssessments.map((a) => `<p>${esc(KIND_LABEL[a.kind])} lesson passed at ${fmt(a.score)}%. Claim by ${when(a.usableUntil)}.</p>
      <button type="button" class="cta primary" data-action="fh-recovery-claim" data-kind="${esc(a.kind)}" data-attempt="${esc(a.assessmentId)}">Claim ${esc(KIND_LABEL[a.kind])}</button>`).join("")}
    ${rc.originReplayRoute ? `<p class="fh-capital" role="note" data-route="origin-replay">You have not opened a business yet, so your way back is the Origin. Replay it as often as you like: only a new personal best adds G, and replays cost nothing.</p>` : ""}
    <ul class="fh-reqs" aria-label="Recovery routes">${route("comeback", rc.comebackPreview, "Start the Comeback lesson")}${route("sponsored", rc.sponsoredPreview, "Start the Sponsored lesson")}</ul>
    <p class="fh-note">Replaying the Origin is always free and is the other way to raise capital: only a new personal best adds G.</p></section>`;
}

function openingTerms(offer) {
  const r = offer.requirements;
  if (!r) return "";
  const yes = (ok) => (ok === true ? "✓ met" : ok === false ? "not yet" : "cannot be confirmed yet");
  return `<ul class="fh-reqs" aria-label="Opening requirements">
    <li>All five Origin quests complete: ${yes(r.graduated)}</li>
    <li>Founder level ${fmt(r.minimumLevel)} or higher: ${yes(r.levelMet)}</li>
    <li>${fmt(r.entryCapitalG)} G in cash (setup ${fmt(offer.setupCostG)} G, then ${fmt(offer.minimumOperatingReserveG)} G stays as your working reserve)</li></ul>`;
}

function receiptRow(r) {
  return `<li><span><strong>Run ${r.runNumber} · verified ${fmt(r.verifiedScoreG)}</strong><small>${r.outcome === "credited" ? `+${fmt(r.creditDeltaG)} G credited` : "No new capital (not above your best)"} · receipt ${esc(r.transactionId ? r.transactionId.slice(0, 8) : "none")}</small></span><b>${r.outcome === "credited" ? "+" + fmt(r.creditDeltaG) : "0"} G</b></li>`;
}

export function heroLine(state) {
  return HERO_LINE[state.capital.status] || HERO_LINE.unclassified;
}

export function founderHubPage(state, { name = "Founder" } = {}) {
  const o = state.origin, cap = state.capital, hub = state.hub, copy = CAPITAL_COPY[cap.status] || CAPITAL_COPY.unclassified;
  const heroBase = sceneDirection("founder-runway", "intro").base;
  const faceBase = CHARACTER_ART["future-you"].image;
  const business = hub.business;
  const offer = hub.openingOffer;
  const businessName = hub.market?.supplier ? hub.market.template.name : hub.businessPreviews.find(t => t.businessTypeId === business?.businessTypeId)?.name;
  const line = business ? "The doors are open. Your first company and its opening receipt are on file." : heroLine(state);
  const next = state.nextStep;
  return `<div class="fh-page page-enter"><h1 class="sr-only">Founder Hub</h1>
    <section class="fh-hero" aria-label="Founder Hub">
      ${picture(heroBase, "fh-hero-art", 896)}<div class="fh-hero-shade" aria-hidden="true"></div>
      <div class="fh-cast">
        <figure class="fh-face" aria-hidden="true">${picture(faceBase, "", 600)}</figure>
        <div class="fh-bubble" role="group" aria-label="Future You says"><strong>FUTURE YOU</strong>
          <div class="fh-bubble-text" aria-hidden="true"><p class="tw-line"><span class="tw-shown">${esc(line)}</span><span class="tw-rest"></span></p></div>
          <div class="sr-only"><p>${esc(line)}</p></div></div>
      </div>
    </section>
    <section class="fh-identity" aria-label="Founder identity"><div><small>FOUNDER</small><strong>${esc(name)}</strong></div><div><small>FOUNDER ID</small><strong>${esc(state.founder.code)}</strong></div><div><small>STATUS</small><strong class="fh-graduated">${o.graduation.status === "graduated" ? "GRADUATED ✓" : "QUALIFYING"}</strong></div></section>
    ${draftChip(state)}
    <section class="fh-stats">
      <div><span>VERIFIED ORIGIN SCORE (BEST)</span><strong>${fmt(o.personalBestScoreG)}<small> / ${fmt(o.policy?.maxScoreG ?? 0)}</small></strong></div>
      <div><span>STARTUP CAPITAL</span><strong>◉ ${fmt(cap.balanceG)}<small> G</small></strong></div>
    </section>
    ${business ? "" : `<p class="fh-capital ${copy.tone}"><em class="fh-chip">${copy.chip}</em> ${esc(copy.text)}</p>`}
    <section class="fh-next" aria-label="Your next step"><small>NEXT STEP</small><h2>${esc(next.title)}</h2><p>${esc(next.body)}</p>
      ${next.action ? `<button class="arcade-button${next.id === "replay_origin" ? "" : " is-orange"}" data-action="${next.action.kind === "preview_businesses" ? "fh-preview" : next.action.kind === "enter_hub" ? "fh-enter-hub" : next.action.kind === "open_origin" ? "fh-open-run" : "fh-replay"}">${esc(next.action.label)} <b>→</b></button>` : ""}
      ${next.milestone ? `<small class="fh-milestone">Next milestone: <b>${esc(hub.goals.find((g) => g.id === next.milestone.goalId)?.title ?? "")}</b> · ${esc(next.milestone.availableIn)}</small>` : ""}</section>
    <div class="arcade-section-title"><strong>YOUR GOALS</strong><small>${hub.goals.filter((g) => g.status === "completed").length} / ${hub.goals.length} DONE</small></div>
    <ol class="fh-goals">${hub.goals.map(goalCard).join("")}</ol>
    ${progressionPanel(state.progression)}
    ${business ? `<section class="fh-next" aria-label="Your business"><small>OPERATING</small>
      <h2 tabindex="-1" id="fh-company-name">${esc(businessName ?? business.businessTypeId)}</h2>
      <p>Opening cost: ${fmt(business.setupCostG)} G · Capital after opening: ${fmt(business.balanceAfterG)} G.</p>
      <p>Supplier commitment: ${business.decision.choiceId === "scheduled" ? "Reserved delivery slot" : "Flexible orders"}. Your choice is saved for your next supplier conversation.</p>
      <small>Opening receipt ${esc(business.transactionId)}</small></section>` : ""}
    ${operationsPanel(hub.operations)}
    ${recoveryPanel(hub.recoveryCenter)}
    ${marketPanel(hub.market)}
    ${offer ? `<details class="fh-receipts" id="fh-offer"><summary>Review ${esc(offer.name)} opening terms</summary>
      <p>Pay ${fmt(offer.setupCostG)} G once. Keep at least ${fmt(offer.minimumOperatingReserveG)} G in operating reserve.</p>
      ${openingTerms(offer)}
      ${supplierRiskPanel(hub.market?.supplierRisk)}
      <fieldset><legend>${esc(offer.supplierDecision.prompt)}</legend>
        ${offer.supplierDecision.options.map(option => `<label class="quiz-option"><input type="radio" name="supplier-choice" value="${esc(option.id)}" required />
          <span><strong>${esc(option.label)}</strong> · ${esc(option.detail)}</span></label>`).join("")}</fieldset>
      <button type="button" class="cta primary" data-action="fh-open-business" data-type="${esc(offer.businessTypeId)}"
        data-version="${offer.version}" ${offer.affordable ? "" : "disabled"}>Confirm opening · ${fmt(offer.setupCostG)} G</button>
      ${offer.affordable ? "" : `<p>${offer.requirements ? "Opening stays closed until every requirement above is met." : "Replay Origin and improve your personal best to earn more capital."}</p>`}</details>` : ""}
    <div class="arcade-section-title" id="fh-previews"><strong>STARTER BUSINESSES</strong><small>PREVIEW ONLY</small></div>
    <ul class="fh-previews">${hub.businessPreviews.filter(t => t.businessTypeId !== offer?.businessTypeId && t.businessTypeId !== business?.businessTypeId).map(previewCard).join("")}</ul>
    <p class="fh-note">These businesses open in an upcoming build. Nothing here can be bought yet, and no capital is spent by looking.</p>
    <div class="arcade-section-title"><strong>REPLAY THE ORIGIN</strong><small>ALWAYS FREE</small></div>
    <section class="fh-replay"><p>${esc(o.replay.rule)} Your best: <b>${fmt(o.personalBestScoreG)}</b>. Lifetime credited: <b>${fmt(o.lifetimeCreditedG)} G</b>.</p>
      ${o.replay.eligible ? `<button class="cta secondary" data-action="fh-replay">${o.openRun ? "CONTINUE ORIGIN RUN" : "REPLAY ORIGIN"} <span>↗</span></button>` : ""}
      <p class="fh-note">${esc(hub.recovery.educationalActivities.message)}</p></section>
    <details class="fh-receipts"><summary>CAPITAL RECEIPTS · ${state.receipts.length} <b aria-hidden="true">⌄</b></summary><ul>${state.receipts.map(receiptRow).join("") || "<li><span><small>No settled runs yet.</small></span></li>"}</ul></details>
    ${FINE}</div>`;
}

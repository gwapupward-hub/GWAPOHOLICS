import { BOT_USERNAME } from "./config.mjs";
import { createSensoryLayer } from "./sensory-layer.mjs";
import { createAudioDirector, AUDIO_EVENTS } from "./audio-director.mjs";
import { createToneAdapter } from "./tone-adapter.mjs";
import { createOpeningSplash } from "./opening-splash.mjs";
import { syncTelegramFrame } from "./telegram-frame.mjs";
import { loadPlayerSettings, savePlayerSettings, isManuallySignedOut, setManualSignout, renderPlayerSettings, renderPrivacyPage, renderTermsPage } from "./player-settings.mjs";
import { startTelegramSession, refreshPlayer, sendGameCommand, logoutTelegramSession } from "./server-client.mjs";
import { homeNarrator, cinematicMotionClass, toggleCinematicMotion, storyMotionEnabled, storyStage, introPanel, decisionPanel, consequencePanel, resultPanel, resultScore } from "./cinematic-view.mjs";
import { narrativeScene, sceneDirection, reactionFor, hasStoryMode, STORY_CHARACTERS, CHARACTER_ART, storyAssetExt } from "./story-runtime.mjs";
import { createSceneDirector, SCENE_STEPS, EXIT_STEPS } from "./story-director.mjs";
import { bindTypewriter, DEFAULT_TYPE_SPEED } from "./typewriter.mjs";
import { CASES, DIMENSIONS, RECOVERY_QUESTIONS } from "./cases.mjs";
import { fetchFounder, sendFounderCommand, sendRecoveryCommand } from "./founder-client.mjs";
import {
  originGatePage, originRunPage, founderHubPage, originIntroPanel, originDecisionPanel, originConsequencePanel,
  originScoreOverlay, originQuestResultPanel, graduationOverlay, graduationLines, graduationPanel, storyBandForScore
} from "./founder-hub-view.mjs";
import {
  STORAGE_KEY, MIN_PLAY_BALANCE, STARTING_COINS, RECOVERY_REWARD,
  createGame, startCase, chooseStep, completeChain, chainResult, stageView,
  completeRecovery, recoveryAvailable, isLocked, isValidGame, getDecisionStyle,
  playableCases, evidenceFor
} from "./game-core.mjs";

// Local layout and Telegram safe areas work before the optional web fonts arrive.
const fontSheet = document.getElementById("game-fonts");
if (fontSheet) fontSheet.media = "all";
const root = document.querySelector("#app");
// A single presentation-only controller handles every audio and haptic cue.
const sensory = createSensoryLayer({ renderControls: false });
const playerSettings = loadPlayerSettings();
// Disabled by default; a future locally bundled Tone namespace can be injected after device QA.
const audioDirector = createAudioDirector({ sensory, adapter: createToneAdapter({
  Tone: null,
  enabled: false,
  getSettings: () => sensory.settings,
  isVisible: () => document.visibilityState !== "hidden"
}) });
const tg = window.Telegram?.WebApp;
const isTelegram = Boolean(tg?.initData);
const localPreview = ["localhost", "127.0.0.1"].includes(location.hostname) || location.protocol === "file:";
const explicitDemo = localPreview && new URLSearchParams(location.search).get("demo") === "1";
const canPlay = isTelegram || localPreview;
const remoteRequested = isTelegram && !explicitDemo;
let remoteStatus = remoteRequested ? (isManuallySignedOut() ? "signedOut" : "connecting") : "demo";
let remoteFailure = '';
let pendingCommand = null;

const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const coins = (value) => new Intl.NumberFormat("en-US").format(value);
const dateText = (time) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(time));
const bestName = tg?.initDataUnsafe?.user?.first_name?.trim()?.slice(0, 16) || "Founder";

let game;
try {
  const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
  game = isValidGame(stored) ? stored : createGame();
} catch {
  game = createGame();
}

let view = "home";
let caseId = null;
let stage = "brief";
let selectedChoice = null;
let toast = null;
let resetArmed = false;
let moveBusy = false;
let logoutBusy = false;

// v2.1-A Founder Entry. `founder` is always the server's latest snapshot; null/disabled leaves v1 untouched.
let founder = null;
let founderEnabled = false;
let originCaseId = null;
let originStage = "brief";
let pendingFounderCommand = null;
let founderBusy = false;
let hubTyper = null;

function persist() {
  if (game.remote) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(game)); }
  catch { showToast("Device storage is unavailable; your progress may not persist."); }
}

function haptic(kind = "light") { sensory.hapticImpact(kind); }

function setupTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.("#0a0d0a");
    tg.setBackgroundColor?.("#0a0d0a");
    // Story Mode sizes itself to Telegram's stable viewport, so the stage never jumps while the sheet expands.
    const syncViewport = () => {
      const h = tg.viewportStableHeight || tg.viewportHeight;
      if (h) document.documentElement.style.setProperty("--app-height", `${h}px`);
      syncTelegramFrame(tg, document);
    };
    syncViewport();
    for (const event of ["viewportChanged", "safeAreaChanged", "contentSafeAreaChanged", "fullscreenChanged"]) {
      try { tg.onEvent?.(event, syncViewport); } catch { /* older Telegram clients */ }
    }
    tg.BackButton?.onClick(() => {
      if (view === "privacy" || view === "terms") { changeView("settings"); return; }
      if (view === "settings") { changeView("home"); return; }
      if (view === "origin" || view === "graduation") { openFounderHome(); return; }
      if (view === "scenario" && stage === "decide" && !game.draft?.path.length) { stage = "brief"; selectedChoice = null; render(); return; }
      changeView("home");
    });
  } catch { /* keep the prototype functional in older clients */ }
}

function backButton() {
  try { if (view === "scenario" || view === "recovery" || view === "origin" || view === "graduation" || view === "settings" || view === "privacy" || view === "terms") tg?.BackButton?.show(); else tg?.BackButton?.hide(); }
  catch { /* browser preview */ }
}

// Toasts live outside #app so showing one never re-renders (or restarts) a cinematic shot.
const toastHost = document.createElement("div");
toastHost.className = "toast-host";
document.body.append(toastHost);
// One polite live region announces each shot's full dialogue once, instead of every typed character.
const announcer = document.createElement("div");
announcer.className = "sr-only";
announcer.setAttribute("aria-live", "polite");
document.body.append(announcer);

function renderToast() {
  toastHost.innerHTML = toast ? `<div class="toast" role="alert">${esc(toast)}</div>` : "";
}

function showToast(message, { optional = false } = {}) {
  if (optional && !playerSettings.notifications) return;
  toast = message;
  renderToast();
  window.setTimeout(() => { if (toast === message) { toast = null; renderToast(); } }, 3800);
}


function visibleStage(entry){
  if(game.remote){
    const step=game.draft?.step;
    if(!step||game.draft.caseId!==entry.id)throw new Error('Secure step unavailable');
    return step;
  }
  return stageView(entry,game.draft.path,game.seed);
}
function visibleResult(entry,run){
  if(game.remote){
    if(!run?.result)throw new Error('Secure result unavailable');
    return run.result;
  }
  return chainResult(entry,run.path,game.seed);
}
function visibleEvidence(entry){
  return game.remote ? (game.evidence?.[entry.id] || []) : evidenceFor(entry,game.seed);
}
async function remoteCommand(command,extra={}){
  const signature=JSON.stringify({command,...extra});
  const requestId=pendingCommand?.signature===signature ? pendingCommand.requestId : crypto.randomUUID();
  pendingCommand={signature,requestId};
  const next=await sendGameCommand({command,...extra,requestId});
  pendingCommand=null;
  return next;
}
async function resyncRemote(){
  if(!game.remote)return;
  try{game=await refreshPlayer();leaveStory();render()}
  catch{showToast('Connection interrupted. Confirmed progress is saved on the server.')}
}
// Plain-language reason for a failed secure sign-in (kept from the settings integration, #55).
function authFailureMessage(error){
  if(error?.stage==='game_load' && error?.status===503) return 'Telegram verification could not finish loading the player account because this Preview game service is unavailable. An isolated test database connection is required for this branch. Your saved G progress has not been reset.';
  if(error?.stage==='telegram_auth' && error?.status===401) return 'Telegram verification failed. The Mini App and the Preview server must use the same bot token. Reopening will not help until the bot configuration is corrected.';
  if(error?.stage==='telegram_auth' && error?.status===403) return 'The Preview rejected the sign-in request. Open the Mini App through its Telegram bot and try again.';
  if(error?.stage==='game_load' && error?.status===401) return 'The game session did not persist. Close and reopen this Mini App inside Telegram.';
  return 'This Preview cannot complete secure sign-in. The player data service or Telegram authentication may be unavailable; your saved progress has not been reset.';
}
// Ignore stale auth replies when a slow request outlives a manual retry.
let authAttempt = 0;
async function authenticatePlayer(){
  const attempt = ++authAttempt;
  remoteFailure='';
  remoteStatus='connecting';render();
  const task = (async () => {
    try {
      const next = await startTelegramSession(tg?.initData);
      if (attempt !== authAttempt) return false;
      game=next;
      setManualSignout(false);
      remoteStatus='ready';view='home';caseId=null;stage='brief';
      render();
      // Founder-mode probing is optional: failure must not hide valid v1 gameplay.
      void loadFounder().catch(() => {});
      await warmOpeningAssets();
      return true;
    } catch (error) {
      if (attempt !== authAttempt) return false;
      remoteStatus='failed';
      remoteFailure=authFailureMessage(error);
      render();
      return false;
    }
  })();
  if (splash) void splash.track(task);
  return task;
}

// Fonts and the approved brand SVG should be warm for the first paint.
// Optional resources have a bounded budget; missing assets use CSS fallbacks.
async function warmOpeningAssets(){
  if (!splash) return;
  const logo = document.querySelector('#opening-splash .splash-badge img');
  const jobs = [document.fonts?.ready, logo?.decode?.()].filter(Boolean);
  await Promise.race([
    Promise.allSettled(jobs),
    new Promise(resolve => window.setTimeout(resolve, 650))
  ]);
}

function changeView(next) {
  view = next;
  caseId = null;
  originCaseId = null;
  selectedChoice = null;
  resetArmed = false;
  stage = "brief";
  haptic();
  render();
  window.scrollTo({ top: 0, behavior: storyMotionEnabled() ? "smooth" : "auto" });
}

function openCase(id) {
  if (isLocked(game)) { changeView("recovery"); return; }
  if (game.draft?.path.length && game.draft.caseId !== id) {
    showToast("Finish your open chain first. Coins count only when all four decisions are made.");
    id = game.draft.caseId;
  }
  if (game.played.some((run) => run.caseId === id)) { showToast("This case is already complete. Its coins cannot be earned twice."); return; }
  if (!CASES.some((entry) => entry.id === id)) return;
  caseId = id;
  view = "scenario";
  stage = game.draft?.caseId === id && game.draft.path.length ? "decide" : "brief";
  selectedChoice = null;
  haptic();
  render();
  window.scrollTo({ top: 0, behavior: storyMotionEnabled() ? "smooth" : "auto" });
}

function getCase() { return CASES.find((entry) => entry.id === caseId); }

// The chain you have open, or else the next case you have not played.
function activeCase() {
  if (game.draft) return CASES.find((entry) => entry.id === game.draft.caseId);
  return playableCases(game)[0];
}

function dotLogo(){return '<img src="./brand.svg" class="arcade-mark" alt="" width="42" height="42">';}

function topbar(wallet={balance:game.balance}){return `<header class="topbar arcade-top"><div class="brand-lockup">${dotLogo()}<div class="arcade-wordmark"><strong>GWAPOHOLICS</strong><small>THE BUSINESS GAME</small></div></div><div class="settings-top-controls"><div class="arcade-wallet" ${playerSettings.hideHeaderBalance?`aria-label="Header balance hidden"`:wallet.caption?`aria-label="${esc(wallet.caption)} ${coins(wallet.balance)} G"`:""}><b>◉</b> ${playerSettings.hideHeaderBalance?"••••":coins(wallet.balance)}<small>G</small>${wallet.caption?`<i class="arcade-wallet-cap">${esc(wallet.caption)}</i>`:""}</div><button type="button" class="settings-access" data-action="nav" data-view="settings" aria-label="Open game settings" ${["settings","privacy","terms"].includes(view)?'aria-current="page"':""}>⚙</button></div></header>`;}

function bottomnav(){return `<nav class="bottomnav arcade-nav${founderEnabled?" has-founder":""}">${[["home","PLAY","◆"],["cases","MISSIONS","▦"],...(founderEnabled?[["founder","FOUNDER","★"]]:[]),["profile","YOU","◉"]].map(([key,label,glyph])=>`<button class="tab ${view===key?"active":""}" data-action="nav" data-view="${key}"><span class="tab-icon">${glyph}</span><span>${label}</span></button>`).join("")}</nav>`;}

function miniBalance() {
  return `<div class="mini-balance"><span class="coin-glyph">◉</span><span>${coins(game.balance)}</span><small>G</small></div>`;
}

function welcome(){
const next=activeCase(),done=game.played.length,prog=done*20;
return `<div class="arcade-home page-enter">
<div class="arcade-kicker"><span><i></i> SEASON 01 · ${esc(bestName.toUpperCase())}</span><span>${done}/5 CLEARED</span></div>
<section class="arcade-hero"><div class="arcade-orbit">G</div><div class="arcade-star star-a">✦</div><div class="arcade-star star-b">✦</div>
<div class="arcade-hero-inside"><span>THE WORLD IS YOUR BOARDROOM</span><h1>MAKE<br>THE <em>CALL.</em></h1><p>Big decisions. Bigger consequences.<br>Think fast. Build smart.</p>
${isLocked(game)?`<button class="arcade-button is-orange" data-action="nav" data-view="recovery">START YOUR COMEBACK <b>→</b></button>`:next?`<button class="arcade-button" data-action="open-case" data-case="${next.id}">${game.draft?.path.length?"CONTINUE MISSION":"PLAY NOW"} <b>→</b></button>`:`<button class="arcade-button" data-action="nav" data-view="profile">YOUR LEGACY <b>→</b></button>`}</div></section>
${homeNarrator()}${founderEnabled?`<button class="fh-home-banner" data-action="nav" data-view="founder"><b>★</b><span><small>NEW · FOUNDER MODE</small><strong>START AT ZERO. BUILD FROM THERE.</strong></span><em>→</em></button>`:""}<div class="arcade-stats"><div><span>YOUR CAPITAL</span><strong>◉ ${coins(game.balance)}<small> G</small></strong></div><div><span>MISSIONS</span><strong>${done}<small> / 5</small></strong></div></div>
<div class="arcade-how"><div>⚡</div><span><b>HOW TO PLAY</b><small>Read the problem → make a call → watch what happens. Four moves finish a mission.</small></span></div>
<div class="arcade-section-title"><strong>UP NEXT</strong><small>${prog}% COMPLETE</small></div>
${next?`<button class="arcade-next" data-action="open-case" data-case="${next.id}"><b>${next.number}</b><span><small>${esc(next.category.toUpperCase())} · ${next.minutes} MIN</small><strong>${esc(next.title)}</strong><i>${esc(next.hook)}</i></span><em>↗</em></button>`:`<div class="arcade-next"><strong>Season 01 complete. Your choices shaped your legacy.</strong></div>`}
<div class="arcade-progress"><span style="width:${prog}%"></span></div><p class="arcade-fine">Educational simulation · virtual coins have no cash value</p></div>`;
}

function caseList() {
  return `<div class="page-enter"><div class="eyebrow with-line">SEASON 01 <span>5 CASE FILES</span></div><div class="page-heading"><h1>THE CASE<br><em>FILES.</em></h1><p>Five real-world-inspired pressure tests. Four linked decisions each, and every choice changes the next.</p></div>
    <div class="case-list">${CASES.map((entry) => {
      const run = game.played.find((item) => item.caseId === entry.id);
      return `<button class="case-list-item ${run ? "done" : ""}" data-action="${run ? "view-run" : "open-case"}" data-case="${entry.id}" ${isLocked(game) && !run ? "disabled" : ""}>
        <div class="case-list-num">${entry.number}</div><div class="case-list-content"><span class="case-list-category">${esc(entry.category.toUpperCase())} <span>· ${entry.minutes} MIN</span></span><strong>${esc(entry.title)}</strong><small>${run ? `DECIDED · ${run.delta >= 0 ? "+" : ""}${coins(run.delta)} G` : esc(entry.hook)}</small></div><span class="case-list-arrow">${run ? "✓" : "↗"}</span>
      </button>`;
    }).join("")}</div>
    ${isLocked(game) ? `<button class="cta primary" data-action="nav" data-view="recovery">UNLOCK GAMEPLAY <span>↗</span></button>` : ""}
    <div class="small-print">Historical inspiration ≠ historical outcome. Every payoff is a teaching simulation.</div>
  </div>`;
}

function caseBrief(entry){
return `<div class="arcade-flow page-enter"><div class="arcade-flowtop"><button data-action="nav" data-view="home">← BACK</button><span>MISSION ${entry.number} / 05</span></div>
<div class="arcade-new">NEW MISSION UNLOCKED <b>✦</b></div>
<div class="arcade-emblem"><strong>${entry.number}</strong><span>★</span></div><h1 class="arcade-title">${esc(entry.title.toUpperCase())}<em>.</em></h1><p class="arcade-hook">${esc(entry.hook)}</p>
<div class="arcade-story"><div><strong>THE SITUATION</strong><small>${esc(entry.era)}</small></div><p>${esc(entry.story)}</p></div>
<div class="arcade-evidence">${visibleEvidence(entry).slice(0,3).map(e=>`<div><small>${esc(e.label)}</small><b>${esc(e.value)}</b></div>`).join("")}</div>
<p class="arcade-tip">4 quick moves. Every decision changes what happens next.</p><button class="arcade-button" data-action="decide">LET'S DO BUSINESS <b>→</b></button><p class="arcade-fine">Your coins settle only after all four moves. All outcomes are fictional.</p></div>`;
}

function caseDecision(entry) {
const step=visibleStage(entry);
return `<div class="arcade-flow page-enter"><div class="arcade-flowtop"><button data-action="nav" data-view="home">← PAUSE</button><span>MISSION ${entry.number}</span></div>
<div class="arcade-round"><strong>ROUND ${step.index+1}</strong><span>OF ${step.total}</span></div>
<div class="arcade-meter">${Array.from({length:step.total},(_,i)=>`<i class="${i<step.index?"done":i===step.index?"now":""}"></i>`).join("")}</div>
<div class="arcade-label">⚡ ${step.index===0?"YOU'RE THE BOSS":"THE PLOT THICKENS"}</div><div class="arcade-prompt">${step.setup?`<p>${esc(step.setup)}</p>`:""}<h1>${esc(step.prompt)}</h1></div>
<div class="arcade-pick">WHAT'S YOUR MOVE? <small>TAP ONE</small></div>
<div class="arcade-choices">${step.choices.map((c,i)=>`<button class="arcade-choice" data-action="choose" data-choice="${esc(c.id)}"><span class="arcade-letter">${String.fromCharCode(65+i)}</span><span><strong>${esc(c.label)}</strong><small>${esc(c.detail)}</small></span><b>↗</b></button>`).join("")}</div>
<p class="arcade-fine">Your choice locks immediately. Coin results come after round 4.</p></div>`;
}

function beatPage(entry) {
const n=game.draft.path.length,step=visibleStage(entry);
return `<div class="arcade-beat page-enter"><div class="arcade-round"><strong>MOVE ${n} LOCKED IN</strong><span>✓</span></div><div class="arcade-meter">${Array.from({length:4},(_,i)=>`<i class="${i<n?"done":""}"></i>`).join("")}</div>
<div class="arcade-beat-icon"><div class="arcade-circle"></div><span>⚡</span></div>
<div class="arcade-new">THE STORY CHANGES</div><h1>THAT HAD<br><em>CONSEQUENCES.</em></h1>
<div class="arcade-story arcade-outcome"><p>${esc(step.opening||"Your move just changed the game.")}</p></div>
<p class="arcade-tip">Your cash result unlocks after all four decisions.</p><button class="arcade-button" data-action="next-step">ROUND ${n+1} <b>→</b></button><button class="arcade-text-button" data-action="nav" data-view="home">Pause and keep my progress</button></div>`;
}

function caseResult(entry,run){
const result=visibleResult(entry,run),win=run.delta>=0,next=playableCases(game)[0];
return `<div class="arcade-result ${win?"gain":"loss"} page-enter"><div class="arcade-result-label">★ MISSION COMPLETE ★</div><div class="arcade-confetti">${Array.from({length:17},(_,i)=>`<i style="--n:${i}"></i>`).join("")}</div><div class="arcade-medal">${win?"★":"↗"}</div><span>${esc(entry.title.toUpperCase())}</span><h1>${win?"NICE":"TOUGH"}<br><em>${win?"MOVE!":"CALL."}</em></h1>
<div class="arcade-result-delta">${run.delta>=0?"+":"−"}<b class="count-value" data-target="${Math.abs(run.delta)}">${coins(Math.abs(run.delta))}</b><small> G</small></div><p class="arcade-result-desc">SIMULATED COINS ${win?"GAINED":"LOST"}</p>
<div class="arcade-result-total"><small>NEW BALANCE</small><b>◉ ${coins(run.balanceAfter)} G</b></div>
<div class="arcade-takeaway"><small>YOUR TAKEAWAY</small><p>${esc(entry.takeaway)}</p></div>
<details class="arcade-details"><summary>REPLAY YOUR DECISIONS <b>⌄</b></summary>${result.steps.map((s,i)=>`<div><small>ROUND ${i+1} · ${s.delta>=0?"+":""}${coins(s.delta)} G</small><strong>${esc(s.label)}</strong><p>${esc(s.outcome)}</p></div>`).join("")}</details>
${isLocked(game)?`<button class="arcade-button is-orange" data-action="nav" data-view="recovery">START RECOVERY <b>→</b></button>`:next?`<button class="arcade-button" data-action="open-case" data-case="${next.id}">NEXT MISSION <b>→</b></button>`:`<button class="arcade-button" data-action="nav" data-view="profile">YOUR STRATEGY DNA <b>→</b></button>`}
<button class="arcade-text-button" data-action="nav" data-view="home">Back to game home</button><p class="arcade-fine">Simulated educational outcomes only. No cash or token redemptions.</p></div>`;
}

function profilePage() {
  const summary = getDecisionStyle(game);
  const count = game.played.length;
  const sorted = DIMENSIONS.map((dimension) => ({ ...dimension, score: game.profile[dimension.key] || 0 }));
  return `<div class="page-enter"><div class="eyebrow with-line">YOUR PLAYER FILE <span>DECISION INTELLIGENCE</span></div><div class="page-heading"><h1>STRATEGY<br><em>DNA.</em></h1><p>Your decisions leave patterns. Learn how you think, then challenge your habits.</p></div>
    <div class="profile-card"><div class="profile-card-top"><span>PLAYER ARCHETYPE</span><span class="profile-asterisk">✳</span></div><h2>${esc(summary.title.toUpperCase())}</h2><p>${esc(summary.subtitle)}</p><div class="profile-divider"></div><div class="profile-meta"><div><span>DECISIONS</span><strong>${count}</strong></div><div><span>CAPITAL</span><strong>${coins(game.balance)} G</strong></div><div><span>STATUS</span><strong>${isLocked(game) ? "RECOVERY" : "ACTIVE"}</strong></div></div></div>
    <div class="section-label"><h2>YOUR 10 DIMENSIONS</h2><span class="tiny-index">DEVELOPING</span></div>
    <div class="dimensions">${sorted.map((dim, i) => {
      const width = Math.max(6, Math.min(100, 50 + dim.score * 5));
      return `<div class="dimension"><div class="dimension-title"><span><b>${String(i + 1).padStart(2, "0")}</b> ${esc(dim.name)}</span><span>${dim.score > 0 ? "+" : ""}${dim.score}</span></div><div class="dimension-bar"><span style="width:${width}%"></span></div><small>${esc(dim.short)}</small></div>`;
    }).join("")}</div>
    <button type="button" class="settings-link" data-action="nav" data-view="settings" aria-label="Open game settings"><span><strong>GAME SETTINGS</strong><small>Sound, feedback, privacy and account</small></span><span aria-hidden="true">›</span></button>
    <div class="tip-panel">This is a reflection tool, not a financial aptitude test. Values represent the tendencies in your ${count || "future"} simulated decision${count === 1 ? "" : "s"}.</div>
    ${isTelegram ? "" : `<button class="cta secondary reset-button" data-action="reset">${resetArmed ? "TAP AGAIN TO RESET THE PREVIEW" : "RESET LOCAL PREVIEW DATA"}</button>`}
  </div>`;
}

function ledgerPage() {
  return `<div class="page-enter"><div class="eyebrow with-line">TRANSACTION HISTORY <span>VIRTUAL ONLY</span></div><div class="page-heading"><h1>THE<br><em>LEDGER.</em></h1><p>Every game coin has a story. Here are yours.</p></div>
    <div class="ledger-total"><span>AVAILABLE GAME CAPITAL</span><strong><span>◉</span> ${coins(game.balance)} <small>G</small></strong><p>Not money · not a crypto balance · not withdrawable</p></div>
    <div class="section-label"><h2>ALL ACTIVITY</h2><span class="tiny-index">${game.ledger.length} ENTRIES</span></div>
    <div class="ledger-list">${[...game.ledger].reverse().map((entry) => `<div class="ledger-item"><span class="ledger-icon ${entry.amount >= 0 ? "in" : "out"}">${entry.type === "welcome" ? "✳" : entry.type === "recovery" ? "↻" : "↗"}</span><div class="ledger-description"><strong>${esc(entry.label)}</strong><small>${dateText(entry.at)} · ${entry.type === "welcome" ? "STARTING CAPITAL" : entry.type === "recovery" ? "EDUCATIONAL REWARD" : "SIMULATED RESULT"}</small></div><div class="ledger-amount ${entry.amount >= 0 ? "in" : "out"}">${entry.amount >= 0 ? "+" : ""}${coins(entry.amount)} G<small>${coins(entry.balanceAfter)} AFTER</small></div></div>`).join("")}</div>
    <div class="tip-panel">${game.remote ? "Your virtual rewards are saved in your authenticated player ledger." : "This is only a local demo ledger. No verified account balance is changed."}</div>
  </div>`;
}

function recoveryPage() {
  if (!isLocked(game)) return `<div class="page-enter"><div class="page-heading"><h1>YOU'RE<br><em>ACTIVE.</em></h1><p>Your balance is at least ${MIN_PLAY_BALANCE} G. You don't need recovery.</p></div><button class="cta primary" data-action="nav" data-view="home">BACK TO GAME <span>↗</span></button></div>`;
  const ready = recoveryAvailable(game);
  const remainMs = game.lastRecoveryAt === null ? 0 : Math.max(0, 24 * 60 * 60 * 1000 - (Date.now() - game.lastRecoveryAt));
  const hours = Math.ceil(remainMs / (60 * 60 * 1000));
  return `<div class="page-enter"><div class="scenario-top"><button class="back-link" data-action="nav" data-view="home">← THE FLOOR</button>${miniBalance()}</div><div class="case-identifier"><span class="case-id-green">EDUCATIONAL RECOVERY</span><span>LEARN TO RETURN</span></div>
    <h1 class="scenario-title">GET BACK<br>IN THE <em>GAME.</em></h1><p class="scenario-hook">Your balance dropped below ${MIN_PLAY_BALANCE} G. Business has consequences. Recovery has lessons.</p>
    <div class="recovery-note"><span>↻</span><div><strong>${ready ? `EARN ${RECOVERY_REWARD} G` : "COOLDOWN ACTIVE"}</strong><small>${ready ? "Two correct answers unlock a controlled, nonwithdrawable education reward." : `Next recovery challenge in about ${hours} hour${hours === 1 ? "" : "s"}.`}</small></div></div>
    ${ready ? `<form id="recovery-form">${RECOVERY_QUESTIONS.map((question, index) => `<fieldset class="quiz-group"><legend><span>QUESTION ${index + 1}</span>${esc(question.prompt)}</legend>${question.options.map((option, optionIndex) => `<label class="quiz-option"><input type="radio" name="q${index}" value="${optionIndex}" required /><span>${esc(option)}</span></label>`).join("")}</fieldset>`).join("")}<button type="submit" class="cta primary">SUBMIT LEARNING CHECK <span>↗</span></button></form>` : `<button class="cta secondary" data-action="nav" data-view="profile">REVIEW YOUR STRATEGY PROFILE</button>`}
    <p class="under-cta">Recovery is limited to one successful reward per 24 hours. It may take more than one day to restore your minimum balance.</p>
  </div>`;
}

function gatePage() {
  const username = BOT_USERNAME.replace(/^@/, "").trim();
  const link = username ? `https://t.me/${encodeURIComponent(username)}?startapp` : null;
  return `<div class="gate-wrap">${dotLogo()}<span class="gate-label">TELEGRAM EXCLUSIVE</span><h1>THE GAME<br>LIVES IN<br><em>TELEGRAM.</em></h1><p>This game is built specifically for the Telegram Mini App experience. Open it inside Telegram to make your first move.</p>${link ? `<a class="cta primary" href="${link}">OPEN IN TELEGRAM <span>↗</span></a>` : `<div class="gate-missing">Bot link coming soon. The founder must configure a Telegram bot and a public HTTPS Mini App URL.</div>`}<small>Virtual economy only · No token or withdrawal</small></div>`;
}

// Set when a chain settles, so the result amount counts up once after the screen appears.
let countPending = false;

// Counts a settled amount up once. With motion off the static number from the markup stays.
function countUp(el = root.querySelector(".count-value"), animate = !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
  const target = Number(el?.dataset.target);
  if (!el || !target || !animate) return;
  const start = performance.now();
  const duration = 1100;
  el.textContent = "0";
  const step = (now) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / duration);
    el.textContent = coins(Math.round(target * (1 - Math.pow(1 - t, 3))));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ------------------------------------------------------------------------- *
 * Story Mode (Cinematic Sprint 1A). Only quests with exported art use it;
 * the other four quests keep the classic layout until the founder approves.
 * Every coin and decision still flows through game-core.mjs unchanged.
 * ------------------------------------------------------------------------- */

const story = {
  active: false,
  el: null,
  typer: null,
  previous: null,        // last background, so the next shot can crossfade from it
  countOnEnter: false,
  currentShot: null,
  keyboard: false,
  preloaded: new Map()
};

const director = createSceneDirector({ onStep: applyStoryStep });

function originEntry() { return CASES.find((entry) => entry.id === originCaseId); }

function storyEligible() {
  if (view === "graduation") return Boolean(founder?.receipts?.length);
  if (view === "origin") return Boolean(founder?.quest) && hasStoryMode(originCaseId) && Boolean(originEntry());
  return view === "scenario" && hasStoryMode(caseId) && Boolean(getCase());
}

function preloadImage(base) {
  // Warms the WebP that the <picture> elements choose (every supported Telegram WebView decodes WebP).
  if (!base || story.preloaded.has(base)) return;
  const img = new Image();
  img.decoding = "async";
  img.src = base + "." + storyAssetExt(base);
  story.preloaded.set(base, img);
}

function preloadShot(caseIdToLoad, phase, opts) {
  const direction = sceneDirection(caseIdToLoad, phase, opts);
  if (direction) preloadImage(direction.base);
  const speaker = phase === "result" ? "future-you" : narrativeScene(caseIdToLoad, phase, opts)?.speaker;
  if (speaker && CHARACTER_ART[speaker]) preloadImage(CHARACTER_ART[speaker].image);
}

function storyShot(entry) {
  const total = entry.stages.length;
  const run = game.played.find((item) => item.caseId === entry.id);
  const draftOpen = game.draft?.caseId === entry.id;
  const ribbon = (direction) => `MISSION ${entry.number} · ${direction.title.toUpperCase()}`;
  const base = { balance: game.balance };

  if (stage === "result" && run) {
    const result = visibleResult(entry, run);
    const direction = sceneDirection(entry.id, "result", { band: result.band });
    const scene = narrativeScene(entry.id, "result", { band: result.band });
    return { ...base, key: `${entry.id}:result`, phase: "result", delta: run.delta, direction, speaker: "future-you", emotion: direction.emotion, effect: direction.effect,
      lines: [scene.line, `Lesson: ${entry.takeaway}`], overlay: resultScore(run.delta),
      panel: resultPanel({ run, result, next: playableCases(game)[0], locked: isLocked(game) }),
      label: `${entry.title}: result`, ribbon: ribbon(direction), progress: { label: "MISSION COMPLETE", total, done: total, current: -1 } };
  }
  if (stage === "beat" && draftOpen && game.draft.path.length) {
    const made = game.draft.path.length;
    const step = visibleStage(entry);
    const direction = sceneDirection(entry.id, "consequence", { round: made - 1 });
    const emotion = reactionFor(entry.id, step.opening);
    const effect = emotion === "worried" ? "impact" : emotion === "celebrating" ? "glow" : emotion === "talking" ? "none" : "dim";
    return { ...base, key: `${entry.id}:beat:${made}`, phase: "consequence", direction, speaker: "gwap-o", emotion, effect,
      lines: [step.opening || "Your move just changed the game."], panel: consequencePanel(made, total),
      label: `${entry.title}: consequence of move ${made}`, ribbon: `MISSION ${entry.number} · THE FALLOUT`, progress: { label: `MOVE ${made} LOCKED`, total, done: made, current: -1 } };
  }
  if (stage === "decide" && draftOpen) {
    const step = visibleStage(entry);
    const direction = sceneDirection(entry.id, "decision", { round: step.index });
    const scene = narrativeScene(entry.id, "decision", { round: step.index });
    return { ...base, key: `${entry.id}:decide:${step.index}`, phase: "decision", direction, speaker: scene.speaker, emotion: direction.emotion, effect: "none",
      lines: [scene.line, step.setup], panel: decisionPanel(step),
      label: `${entry.title}: round ${step.index + 1} of ${total}`, ribbon: ribbon(direction), progress: { label: `ROUND ${step.index + 1} OF ${total}`, total, done: step.index, current: step.index } };
  }
  const direction = sceneDirection(entry.id, "intro");
  const scene = narrativeScene(entry.id, "intro");
  return { ...base, key: `${entry.id}:intro`, phase: "intro", direction, speaker: scene.speaker, emotion: direction.emotion, effect: "none",
    lines: [scene.line, entry.story], panel: introPanel(entry, visibleEvidence(entry)),
    label: `${entry.title}: mission brief`, ribbon: ribbon(direction), progress: { label: `MISSION ${entry.number} · BRIEFING`, total, done: 0, current: -1 } };
}

function preloadAfter(shot, entry) {
  if (shot.phase === "intro") preloadShot(entry.id, "decision", { round: 0 });
  else if (shot.phase === "decision" || shot.phase === "consequence") {
    const nextRound = game.draft ? game.draft.path.length + (shot.phase === "decision" ? 1 : 0) : 4;
    if (nextRound < entry.stages.length) preloadShot(entry.id, "decision", { round: nextRound });
  }
}

function setStoryChrome(on) {
  if (story.active === on) return;
  story.active = on;
  document.documentElement.classList.toggle("story-mode", on);
  try { on ? tg?.disableVerticalSwipes?.() : tg?.enableVerticalSwipes?.(); } catch { /* older clients */ }
}

function leaveStory() {
  director.dispose();
  story.typer?.dispose();
  story.typer = null;
  story.el = null;
  story.previous = null;
  story.currentShot = null;
  sensory.setMood(view === "founder" ? "founder" : "menu");
  setStoryChrome(false);
}

function renderStory() {
  const entry = view === "graduation" ? null : view === "origin" ? originEntry() : getCase();
  const shot = view === "graduation" ? graduationShot() : view === "origin" ? originStoryShot(entry) : storyShot(entry);
  shot.previous = story.previous;
  story.currentShot = shot;
  director.dispose();
  story.typer?.dispose();
  setStoryChrome(true);
  root.innerHTML = `<main class="story-shell">${storyStage(shot)}</main>`;
  story.el = root.querySelector(".story-stage");
  story.previous = shot.direction.base;
  const art = story.el.querySelector(".stage-art");
  if (art?.complete && art.naturalWidth) story.el.classList.add("art-ready");
  const motion = storyMotionEnabled();
  const speed = Number(new URLSearchParams(location.search).get("typespeed")) || DEFAULT_TYPE_SPEED;
  const bubbleText = story.el.querySelector(".bubble-text");
  story.typer = bindTypewriter(story.el.querySelector(".stage-bubble"), {
    speed,
    instant: !motion,
    // On short screens the bubble scrolls; keep the line being typed in view.
    onFrame: () => { if (bubbleText.scrollHeight > bubbleText.clientHeight) bubbleText.scrollTop = bubbleText.scrollHeight; },
    onDone: () => director.typingDone()
  });
  story.countOnEnter = shot.phase === "result" && countPending;
  countPending = false;
  const name = STORY_CHARACTERS[shot.speaker]?.name || "Narrator";
  announcer.textContent = `${shot.progress.label}. ${name}: ${shot.lines.filter(Boolean).join(" ")}`;
  director.play({ reducedMotion: !motion });
  if (view === "scenario") preloadAfter(shot, entry);
  backButton();
}

function applyStoryStep(step) {
  const el = story.el;
  if (!el || !el.isConnected) return;
  el.dataset.step = step;
  sensory.onSceneStep(story.currentShot, step);
  // Cumulative classes (at-details, at-enter, ...) let CSS stage each reveal once and keep it.
  const order = [...SCENE_STEPS, ...EXIT_STEPS];
  const reached = order.indexOf(step);
  order.forEach((name, i) => el.classList.toggle(`at-${name}`, i <= reached));
  if ((step === "enter" || step === "choices") && story.countOnEnter && story.currentShot?.phase === "result") {
    story.countOnEnter = false;
    // The result has already been confirmed by the game server or local simulation.
    // Celebrate only as its displayed money/score begins the visual count.
    sensory.onResultReveal(story.currentShot.delta ?? 0, story.currentShot.key);
    if (step === "enter") countUp(el.querySelector(".count-value"), true);
  }
  if (step === "typing") story.typer?.start();
  if (step === "choices") {
    if (story.countOnEnter) story.countOnEnter = false; // motion off: keep the static settled number
    story.typer?.complete();
    const panel = el.querySelector(".stage-panel");
    panel?.removeAttribute("inert");
    // Keyboard users land on the decision; touch and pointer users keep their place.
    if (story.keyboard && (!document.activeElement || document.activeElement === document.body)) panel?.querySelector("[tabindex='-1']")?.focus({ preventScroll: true });
  }
  if (step === "locked") el.querySelector(".stage-panel")?.setAttribute("aria-busy", "true");
}

function hurryStory() {
  if (!story.active) return;
  if (director.step === "typing") story.typer?.complete();
  else director.hurry();
}

function skipStory() {
  if (!story.active) return;
  director.skip();
  story.typer?.complete();
}

// Applies a decision through the existing game core, unchanged from the classic flow.
async function commitChoice(id) {
  try {
    const current = getCase();
    if (game.remote) {
      game = await remoteCommand("choose",{caseId,choiceId:id});
      if (game.played.some(run=>run.caseId===caseId)) {
        stage="result";countPending=true;
        sensory.onConfirmedOutcome(game.played.find((run) => run.caseId === caseId).delta, `v1:${caseId}`);
      } else {
        stage="beat";
        sensory.setDecisionProgress(game.draft?.path?.length ?? 0, current.stages.length, caseId);
        sensory.playEffect("confirm");
      }
    } else {
      game = chooseStep(game, caseId, id);
      if (game.draft.path.length === current.stages.length) {
        game = completeChain(game, caseId);
        stage = "result";countPending=true;
        sensory.onConfirmedOutcome(game.played.find((run) => run.caseId === caseId).delta, `v1:${caseId}`);
      } else {
        stage = "beat";
        sensory.setDecisionProgress(game.draft?.path?.length ?? 0, current.stages.length, caseId);
        sensory.playEffect("confirm");
      }
      persist();
    }
    if (stage === "result") showToast("Mission complete. Review your results.", { optional: true });
    render(); if (!story.active) window.scrollTo({ top: 0, behavior: storyMotionEnabled() ? "smooth" : "auto" });
  } catch (error) { showToast(error.message); if(game.remote)await resyncRemote(); }
  finally { moveBusy = false; }
}

function chooseInStory(button) {
  if (moveBusy || !caseId || !game.draft) return;
  const id = button.dataset.choice;
  const entry = getCase();
  // The director accepts exactly one selection, and only once decisions are visible.
  if (!director.select(() => commitChoice(id))) return;
  moveBusy = true;
  button.classList.add("is-chosen");
  button.setAttribute("aria-pressed", "true");
  story.el?.classList.add("has-choice");
  sensory.playEffect("choice");
  haptic("medium");
  // The last move settles the chain: warm up only the one result scene the player will see.
  if (!game.remote && game.draft.path.length === entry.stages.length - 1) {
    try { preloadShot(entry.id, "result", { band: chainResult(entry, [...game.draft.path, id], game.seed).band }); } catch { /* preload is optional */ }
  }
}

function render(options = {}) {
  hubTyper?.dispose(); hubTyper = null;
  if(remoteRequested && remoteStatus==='signedOut') {
    leaveStory();
    root.innerHTML='<main class="app-shell"><div class="app-inner"><section class="signed-out-page"><h1>SESSION ENDED.</h1><p>Your server-saved G coins and gameplay are preserved. Sign in again with this Telegram account to resume. This does not log out of Telegram itself.</p><button type="button" data-action="auth-retry">SIGN IN WITH TELEGRAM</button></section></div></main>';
    return;
  }
  if(remoteRequested && remoteStatus!=='ready'){
    leaveStory();
    const msg=remoteStatus==='connecting'
      ? 'Verifying your Telegram account and retrieving your progress.'
      : remoteFailure || 'Secure sign-in is unavailable. Your virtual coins have not changed.';
    root.innerHTML='<main class="app-shell"><div class="app-inner"><section class="arcade-flow page-enter boot-auth-gate" style="padding:28px 18px"><h1 class="arcade-title">GWAPOHOLICS.</h1><p class="arcade-hook">'+esc(msg)+'</p><button class="arcade-button" data-action="auth-retry">RETRY SECURE SIGN-IN →</button><p class="arcade-fine">For local playtesting only use ?demo=1. Demo coins do not become live account coins.</p></section></div></main>';
    return;
  }
  if (!canPlay) { leaveStory(); root.innerHTML = `<main class="app-shell"><div class="app-inner">${gatePage()}</div></main>`; return; }
  if (storyEligible()) { renderStory(); return; }
  leaveStory();
  let content;
  if (view === "home") content = welcome();
  else if (view === "cases") content = caseList();
  else if (view === "profile") content = profilePage();
  else if (view === "settings") content = renderPlayerSettings({ sound: sensory.settings, prefs: playerSettings, telegram: remoteRequested });
  else if (view === "privacy") content = renderPrivacyPage(playerSettings);
  else if (view === "terms") content = renderTermsPage();
  else if (view === "ledger") content = ledgerPage();
  else if (view === "recovery") content = recoveryPage();
  else if (view === "founder" || view === "origin" || view === "graduation") content = founderPage();
  else if (view === "scenario") {
    const entry = getCase();
    const run = entry && game.played.find((item) => item.caseId === entry.id);
    content = !entry ? welcome()
      : stage === "decide" && game.draft?.caseId === entry.id ? caseDecision(entry)
      : stage === "result" && run ? caseResult(entry, run)
      : stage === "beat" && game.draft?.caseId === entry.id ? beatPage(entry)
      : caseBrief(entry);
  }
  root.innerHTML = `<main class="app-shell ${cinematicMotionClass()}"><div class="app-inner">${topbar(view === "founder" && founder ? { balance: founder.capital.balanceG, caption: "STARTUP CAPITAL" } : undefined)}<div class="prototype-tag"><span>◉</span> ${game.remote ? "VERIFIED TELEGRAM PLAYER · VIRTUAL COINS" : "PLAYTEST · LOCAL-ONLY COINS"} · NO CASH VALUE</div><div class="page-content${options.quiet ? " quiet" : ""}">${content}</div>${view==="scenario" || view==="recovery" ? "" : bottomnav()}</div></main>`;
  backButton();
  if (view === "founder") bindHubTypewriter();
  if (countPending) {
    countPending = false;
    if (view === "scenario" && stage === "result") {
      const resultRun = game.played.find((item) => item.caseId === caseId);
      if (resultRun) sensory.onResultReveal(resultRun.delta, `v1:${caseId}:result`);
    }
    countUp();
  }
}

/* ------------------------------------------------------------------------- *
 * v2.1-A Founder Entry (feature-flagged on the server; invisible when off).
 * All numbers shown here come from the server snapshot. The client only sends
 * {command, requestId, caseId, choiceId}.
 * ------------------------------------------------------------------------- */

async function founderCommand(command, extra = {}) {
  const signature = JSON.stringify({ command, ...extra });
  const requestId = pendingFounderCommand?.signature === signature ? pendingFounderCommand.requestId : crypto.randomUUID();
  pendingFounderCommand = { signature, requestId };
  const next = await sendFounderCommand({ command, ...extra, requestId });
  pendingFounderCommand = null;
  return next;
}

/** EA-02B. Same retry-safe request id rule as founderCommand: a retried tap reuses the id, so a claim never pays twice. */
async function recoveryCommand(command, extra = {}) {
  const signature = JSON.stringify({ command, ...extra });
  const requestId = pendingFounderCommand?.signature === signature ? pendingFounderCommand.requestId : crypto.randomUUID();
  pendingFounderCommand = { signature, requestId };
  const next = await sendRecoveryCommand({ command, ...extra, requestId });
  pendingFounderCommand = null;
  return next;
}

async function loadFounder() {
  const snapshot = await fetchFounder();
  founderEnabled = Boolean(snapshot);
  if (!snapshot) { founder = null; return; }
  founder = snapshot;
  if (!story.active && ["home", "cases", "profile", "ledger"].includes(view)) render({ quiet: true });
}

async function resyncFounder() {
  const fresh = await fetchFounder();
  if (fresh) { founder = fresh; render({ quiet: true }); }
}

function founderQuests() { return (founder?.quest?.questIds ?? CASES.map((c) => c.id)).map((id) => CASES.find((c) => c.id === id)).filter(Boolean); }

function founderPage() {
  if (!founder) return `<div class="fh-page page-enter"><p class="fh-note">Loading your founder file…</p></div>`;
  if (!founder.enrolled) return originGatePage(founder);
  if (founder.quest?.status === "in_progress") return originRunPage(founder, founderQuests());
  if (founder.founder.enteredHub && founder.hub) return founderHubPage(founder, { name: bestName });
  return originGatePage(founder);
}

async function openFounderHome() {
  const fresh = await fetchFounder();
  if (fresh) founder = fresh;
  if (!founder) { changeView("home"); return; }
  const graduated = founder.origin?.graduation?.status === "graduated";
  view = graduated && founder.quest && founder.origin.policy && !founder.founder.enteredHub && !founder.origin.openRun ? "graduation" : "founder";
  originCaseId = null; caseId = null; selectedChoice = null; haptic();
  render();
  if (view === "founder") window.scrollTo({ top: 0, behavior: storyMotionEnabled() ? "smooth" : "auto" });
}

function bindHubTypewriter() {
  const bubble = root.querySelector(".fh-bubble");
  if (!bubble) return;
  const speed = Number(new URLSearchParams(location.search).get("typespeed")) || DEFAULT_TYPE_SPEED;
  hubTyper = bindTypewriter(bubble, { speed, instant: !storyMotionEnabled() });
  hubTyper.start();
}

function originStoryShot(entry) {
  const q = founder.quest;
  const total = entry.stages.length;
  const index = q.questIds.indexOf(entry.id) + 1;
  const row = q.completed.find((item) => item.caseId === entry.id);
  const draftOpen = q.status === "in_progress" && q.draft?.caseId === entry.id;
  const base = { balance: q.provisionalScoreG, balanceLabel: "PTS", balanceCaption: "Origin points so far" };
  const ribbon = (direction) => `ORIGIN ${index}/${q.questIds.length} · ${direction.title.toUpperCase()}`;

  if (originStage === "result" && row) {
    const direction = sceneDirection(entry.id, "result", { band: row.result.band });
    const scene = narrativeScene(entry.id, "result", { band: row.result.band });
    const nextEntry = founderQuests().find((item) => !q.completed.some((c) => c.caseId === item.id));
    return { ...base, key: `og:${entry.id}:result:${q.runNumber}`, phase: "result", delta: row.outcomeSign ?? 0, direction, speaker: "future-you", emotion: direction.emotion, effect: direction.effect,
      lines: [scene.line, `Lesson: ${entry.takeaway}`], overlay: originScoreOverlay(row),
      panel: originQuestResultPanel({ row, state: founder, nextEntry }),
      label: `${entry.title}: Origin result`, ribbon: ribbon(direction), progress: { label: "QUEST COMPLETE", total, done: total, current: -1 } };
  }
  if (originStage === "beat" && draftOpen && q.draft.round) {
    const made = q.draft.round;
    const step = q.draft.step;
    const direction = sceneDirection(entry.id, "consequence", { round: made - 1 });
    const emotion = reactionFor(entry.id, step.opening);
    const effect = emotion === "worried" ? "impact" : emotion === "celebrating" ? "glow" : emotion === "talking" ? "none" : "dim";
    return { ...base, key: `og:${entry.id}:beat:${made}`, phase: "consequence", direction, speaker: "gwap-o", emotion, effect,
      lines: [step.opening || "Your move just changed the game."], panel: originConsequencePanel(made, total),
      label: `${entry.title}: consequence of move ${made}`, ribbon: `ORIGIN ${index}/${q.questIds.length} · THE FALLOUT`, progress: { label: `MOVE ${made} LOCKED`, total, done: made, current: -1 } };
  }
  if (originStage === "decide" && draftOpen && q.draft.step) {
    const step = q.draft.step;
    const direction = sceneDirection(entry.id, "decision", { round: step.index });
    const scene = narrativeScene(entry.id, "decision", { round: step.index });
    return { ...base, key: `og:${entry.id}:decide:${step.index}`, phase: "decision", direction, speaker: scene.speaker, emotion: direction.emotion, effect: "none",
      lines: [scene.line, step.setup], panel: originDecisionPanel(step),
      label: `${entry.title}: round ${step.index + 1} of ${total}`, ribbon: ribbon(direction), progress: { label: `ROUND ${step.index + 1} OF ${total}`, total, done: step.index, current: step.index } };
  }
  const direction = sceneDirection(entry.id, "intro");
  const scene = narrativeScene(entry.id, "intro");
  return { ...base, key: `og:${entry.id}:intro`, phase: "intro", direction, speaker: scene.speaker, emotion: direction.emotion, effect: "none",
    lines: [scene.line, entry.story],
    panel: originIntroPanel(entry, founder.quest.evidence?.[entry.id] ?? [], { index, total: q.questIds.length, maxScoreG: founder.origin.policy.perQuestMaxG }),
    label: `${entry.title}: Origin brief`, ribbon: ribbon(direction), progress: { label: `ORIGIN QUEST ${index} · BRIEFING`, total, done: 0, current: -1 } };
}

function graduationShot() {
  const replay = founder.founder.enteredHub;
  const receipt = founder.receipts[0];
  const max = founder.origin.policy.maxScoreG;
  const band = storyBandForScore(receipt.verifiedScoreG, max);
  const direction = sceneDirection("founder-runway", "result", { band });
  return { balance: founder.capital.balanceG, balanceCaption: "Startup capital", key: `og:graduation:${receipt.runNumber}`, phase: "result", delta: receipt.creditDeltaG, direction,
    speaker: "future-you", emotion: direction.emotion, effect: direction.effect, lines: graduationLines(founder, replay),
    overlay: graduationOverlay(receipt.verifiedScoreG, max), panel: graduationPanel(founder, { replay }),
    label: replay ? "Replay verified" : "Origin verified", ribbon: replay ? "ORIGIN · REPLAY VERIFIED" : "ORIGIN · VERIFIED",
    progress: { label: "ORIGIN COMPLETE", total: founder.quest.questIds.length, done: founder.quest.questIds.length, current: -1 } };
}

async function commitOriginChoice(id) {
  try {
    founder = await founderCommand("origin_choose", { caseId: originCaseId, choiceId: id });
    const finished = founder.quest.completed.find((c) => c.caseId === originCaseId);
    if (finished) {
      originStage = "result"; countPending = true;
      sensory.onConfirmedOutcome(finished.outcomeSign ?? 0, `origin:${founder.quest.runNumber}:${originCaseId}`);
    } else {
      originStage = "beat";
      sensory.setDecisionProgress(founder?.quest?.draft?.round ?? 0, 4, `og:${originCaseId}`);
      sensory.playEffect("confirm");
    }
    render();
  } catch (error) { showToast(error.message); await resyncFounder(); }
  finally { moveBusy = false; }
}

function chooseInOrigin(button) {
  if (moveBusy || !originCaseId || !founder?.quest?.draft) return;
  const id = button.dataset.choice;
  if (!director.select(() => commitOriginChoice(id))) return;
  moveBusy = true;
  button.classList.add("is-chosen");
  button.setAttribute("aria-pressed", "true");
  story.el?.classList.add("has-choice");
  sensory.playEffect("choice");
  haptic("medium");
}

async function founderStep(work) {
  if (founderBusy) return;
  founderBusy = true;
  try { await work(); }
  catch (error) { showToast(error.message || "Founder service unavailable."); await resyncFounder(); }
  finally { founderBusy = false; }
}

function handleFounderAction(action, button) {
  if (!founder) return;
  if (action === "fh-start-run" || action === "fh-replay") {
    if (founder.origin.openRun) { view = "founder"; render(); window.scrollTo({ top: 0 }); return; }
    founderStep(async () => { founder = await founderCommand("origin_start_run"); view = "founder"; haptic("medium"); render(); window.scrollTo({ top: 0 }); });
  } else if (action === "fh-open-run") {
    view = "founder"; render();
  } else if (action === "fh-open-quest") {
    const open = founder.quest?.draft;
    originCaseId = open && open.path.length ? open.caseId : button.dataset.case;
    if (originCaseId !== button.dataset.case) showToast("Finish your open quest first. Its score counts only when all four decisions are made.");
    view = "origin"; originStage = founder.quest?.draft?.caseId === originCaseId && founder.quest.draft.step ? "decide" : "brief"; haptic(); render();
  } else if (action === "fh-view-quest") {
    originCaseId = button.dataset.case; view = "origin"; originStage = "result"; countPending = false; render();
  } else if (action === "og-decide") {
    founderStep(async () => { founder = await founderCommand("origin_start_quest", { caseId: originCaseId }); originStage = "decide"; haptic(); render(); });
  } else if (action === "og-choose") {
    chooseInOrigin(button);
  } else if (action === "og-next") {
    originStage = "decide"; haptic("light"); render();
  } else if (action === "og-next-quest") {
    originCaseId = button.dataset.case; originStage = "brief"; haptic(); render();
  } else if (action === "og-graduate") {
    view = "graduation"; originCaseId = null; countPending = true; render();
  } else if (action === "fh-enter-hub") {
    founderStep(async () => { founder = await founderCommand("enter_hub"); view = "founder"; haptic("medium"); render(); window.scrollTo({ top: 0 }); });
  } else if (action === "og-hub") {
    view = "founder"; render(); window.scrollTo({ top: 0 });
  } else if (action === "fh-reinvest") {
    founderStep(async () => {
      founder = await founderCommand("reinvest", { choiceId: button.dataset.choice, policyVersion: Number(button.dataset.version) });
      render();
      root.querySelector("#cycle-receipt")?.focus();
      announcer.textContent = "Your capacity expansion is saved.";
    });
  } else if (action === "fh-operate") {
    founderStep(async () => {
      founder = await founderCommand("operate", { choiceId: button.dataset.choice, cycleNumber: Number(button.dataset.cycle), policyVersion: Number(button.dataset.version) });
      render();
      const receipt = founder.hub.operations.history[0];
      sensory.onConfirmedOutcome(receipt.netG, receipt.transactionId);
      sensory.onResultReveal(receipt.netG, receipt.transactionId);
      root.querySelector("#cycle-receipt")?.focus();
    });
  } else if (action === "fh-open-business") {
    const choice = root.querySelector('input[name="supplier-choice"]:checked');
    if (!choice) { root.querySelector('input[name="supplier-choice"]')?.reportValidity(); return; }
    founderStep(async () => {
      founder = await founderCommand("business_open", { businessTypeId: button.dataset.type, templateVersion: Number(button.dataset.version), choiceId: choice.value });
      render();
      root.querySelector("#fh-company-name")?.focus();
      announcer.textContent = "Business opened. Your opening receipt is saved.";
    });
  } else if (action === "fh-recovery-start") {
    founderStep(async () => {
      ({ founder } = await recoveryCommand("recovery_assessment_start", { kind: button.dataset.kind }));
      render();
      root.querySelector(".fh-recovery-lesson legend")?.scrollIntoView({ block: "start" });
      announcer.textContent = "Your lesson is ready. Answer every question, then submit.";
    });
  } else if (action === "fh-recovery-submit") {
    const form = button.closest("form");
    const answers = {};
    for (const set of form?.querySelectorAll("fieldset") ?? []) {
      const picked = set.querySelector("input[type=radio]:checked");
      if (!picked) { set.querySelector("input[type=radio]")?.reportValidity(); return; }
      answers[picked.name.slice(3)] = picked.value;
    }
    founderStep(async () => {
      const out = await recoveryCommand("recovery_assessment_submit", { attemptId: button.dataset.attempt, answers });
      founder = out.founder;
      render();
      root.querySelector("#fh-recovery-title")?.focus();
      announcer.textContent = `Lesson score ${out.recovery.score}%. ${out.recovery.passed ? "Passed." : "Not passed. You can retake it in 24 hours."}`;
    });
  } else if (action === "fh-recovery-claim") {
    founderStep(async () => {
      const out = await recoveryCommand("recovery_claim", { kind: button.dataset.kind, attemptId: button.dataset.attempt });
      founder = out.founder;
      render();
      haptic("medium");
      root.querySelector("#fh-recovery-title")?.focus();
      announcer.textContent = `${out.recovery.creditG} G added. Cash is now ${out.recovery.balanceAfterG} G. No XP is given for recovery.`;
    });
  } else if (action === "fh-capacity-upgrade") {
    founderStep(async () => {
      founder = await founderCommand("capacity_upgrade", { choiceId: button.dataset.choice, policyVersion: Number(button.dataset.version) });
      render();
      haptic("medium");
      root.querySelector("#fh-market-title")?.focus();
      announcer.textContent = `Capacity expanded to ${founder.hub.market.terms.capacity} units. No XP is given for expansion.`;
    });
  } else if (action === "fh-market-commit") {
    founderStep(async () => {
      founder = await founderCommand("market_commit", { policyVersion: Number(button.dataset.version) });
      render();
      root.querySelector("#fh-market-title")?.focus();
      announcer.textContent = "Your next market forecast is ready.";
    });
  } else if (action === "fh-market-resolve") {
    founderStep(async () => {
      founder = await founderCommand("market_resolve", { choiceId: button.dataset.choice, opportunityNumber: Number(button.dataset.opportunity), policyVersion: Number(button.dataset.version) });
      render();
      const receipt = founder.hub.market.history[0];
      if (receipt.kind === "operated") {
        sensory.onConfirmedOutcome(receipt.netG, receipt.transactionId);
        sensory.onResultReveal(receipt.netG, receipt.transactionId);
      }
      root.querySelector("#market-receipt")?.focus();
      announcer.textContent = receipt.kind === "paused" ? "You paused. This opportunity is used." : "Your operating receipt is saved.";
    });
  } else if (action === "fh-preview") {
    const offer = root.querySelector("#fh-offer");
    if (offer) {
      offer.open = true;
      offer.querySelector("summary")?.focus();
      return;
    }
    document.getElementById("fh-previews")?.scrollIntoView({ behavior: storyMotionEnabled() ? "smooth" : "auto", block: "start" });
  }
}

root.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const { action } = button.dataset;
  if (action === "auth-retry") { if(remoteRequested)authenticatePlayer(); return; }
  if (action === "settings-logout") {
    if (!remoteRequested || remoteStatus !== "ready") return;
    const dialog = root.querySelector("#game-logout-dialog");
    if (dialog?.showModal) {
      // Escape and Cancel must return keyboard focus to the control that opened the dialog.
      dialog.addEventListener("close", () => {
        if (button.isConnected) button.focus({ preventScroll: true });
      }, { once: true });
      // Touch WebViews need an explicit focused opener for native dialog focus restoration.
      button.focus({ preventScroll: true });
      dialog.onkeydown = event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        dialog.close();
        button.focus({ preventScroll: true });
      };
      dialog.showModal();
      dialog.querySelector('[data-action="settings-logout-cancel"]')?.focus({ preventScroll: true });
    } else {
      dialog?.setAttribute("open", "");
      dialog?.querySelector('[data-action="settings-logout-cancel"]')?.focus?.({ preventScroll: true });
    }
    return;
  }
  if (action === "settings-logout-cancel") {
    const dialog = root.querySelector("#game-logout-dialog");
    if (dialog?.close) dialog.close();
    else dialog?.removeAttribute("open");
    root.querySelector('[data-action="settings-logout"]')?.focus();
    return;
  }
  if (action === "settings-logout-confirm") {
    if (!remoteRequested || remoteStatus !== "ready" || logoutBusy) return;
    if (moveBusy || founderBusy) { showToast("Finish the active game action before signing out."); return; }
    logoutBusy = true; button.disabled = true;
    try {
      await logoutTelegramSession();
      // Wipe authenticated snapshots from this page, but never delete server
      // progress or the separately persisted local demo.
      pendingCommand = null; pendingFounderCommand = null;
      founder = null; founderEnabled = false;
      game = createGame(); setManualSignout(true); remoteStatus = "signedOut"; view = "home"; caseId = null; originCaseId = null;
      leaveStory(); sensory.pause(); render();
    } catch (error) {
      button.disabled = false;
      showToast("Could not end the session. Please try again.");
    } finally { logoutBusy = false; }
    return;
  }
  if (action === "story-hurry") { hurryStory(); return; }
  if (action === "story-skip") { skipStory(); return; }
  if (action === "story-exit") { if (view === "origin" || view === "graduation") openFounderHome(); else changeView("home"); return; }
  if (action.startsWith("fh-") || action.startsWith("og-")) { handleFounderAction(action, button); return; }
  if (action === "toggle-story-motion") {
    const on = toggleCinematicMotion();
    haptic("light");
    if (story.active && story.el) {
      // Apply in place so the current shot is not restarted.
      story.el.classList.toggle("story-static", !on);
      button.setAttribute("aria-pressed", String(!on));
      button.setAttribute("aria-label", on ? "Turn story animation off" : "Turn story animation on");
      button.firstElementChild.textContent = on ? "✦" : "✧";
      if (!on) skipStory();
    } else render();
    return;
  }
  if (action === "nav") { if (button.dataset.view === "founder") openFounderHome(); else changeView(button.dataset.view); return; }
  if (action === "open-case") { openCase(button.dataset.case); return; }
  if (action === "decide") {
    try { if(game.remote) game=await remoteCommand("start",{caseId}); else {game=startCase(game,caseId);persist();} stage = "decide"; selectedChoice = null; haptic(); render(); }
    catch (error) { showToast(error.message); }
    return;
  }
  if (action === "back-stage") { stage = "brief"; selectedChoice = null; render(); return; }
  if (action === "choose") {
    if (story.active) { chooseInStory(button); return; }
    if (moveBusy || !caseId || !game.draft) return;
    moveBusy = true;
    const id = button.dataset.choice;
    button.classList.add("locked-choice");
    sensory.playEffect("choice");
    haptic("medium");
    window.setTimeout(() => commitChoice(id), 250);
    return;
  }
  if (action === "next-step") { stage = "decide"; haptic("light"); render(); if (!story.active) window.scrollTo({top:0,behavior:"smooth"}); return; }
  if (action === "confirm") {
    if (!selectedChoice || !caseId) return;
    try {
      const entry = getCase();
      if(game.remote){
        game=await remoteCommand("choose",{caseId,choiceId:selectedChoice});
        if(game.played.some(run=>run.caseId===caseId)){stage="result";countPending=true;}
        else stage="beat";
      }else{
        game = chooseStep(game, caseId, selectedChoice);
        if (game.draft.path.length === entry.stages.length) {
          game = completeChain(game, caseId);stage="result";countPending=true;
        }
        persist();
      }
      selectedChoice=null;
      if (stage === "result") {
        const run = game.played.find((item) => item.caseId === caseId);
        if (run) sensory.onConfirmedOutcome(run.delta, `v1:${caseId}`);
      } else {
        sensory.setDecisionProgress(game.draft?.path?.length ?? 0, entry.stages.length, caseId);
        sensory.playEffect("confirm");
      }
      haptic("medium");
      if (stage === "result") showToast("Mission complete. Review your results.", { optional: true });
      render();
      window.scrollTo({ top: 0, behavior: storyMotionEnabled() ? "smooth" : "auto" });
    } catch (error) { showToast(error.message); }
    return;
  }
  if (action === "view-run") { caseId=button.dataset.case; view="scenario"; stage="result"; countPending=false; render(); window.scrollTo(0,0); return; }
  if (action === "reset") {
    // Reset exists only in the browser preview, and needs a second tap instead of a native dialog.
    if (isTelegram) return;
    if (!resetArmed) { resetArmed = true; haptic(); render(); return; }
    game = createGame(); persist(); changeView("home"); showToast("Preview reset. You have 1,000 virtual coins again.");
  }
});

// Settings controls use delegated events so page rerenders never duplicate handlers.
root.addEventListener("change", (event) => {
  const target = event.target.closest?.("[data-settings-category]");
  if (!target) return;
  const { name } = target;
  if (target.dataset.settingsCategory === "player") {
    if (!["notifications", "hideHeaderBalance"].includes(name)) return;
    Object.assign(playerSettings, savePlayerSettings({ ...playerSettings, [name]: target.checked }));
    if (name === "hideHeaderBalance") {
      render();
      root.querySelector('[name="hideHeaderBalance"]')?.focus({ preventScroll: true });
    }
  } else if (target.dataset.settingsCategory === "sound") {
    if (!["music", "effects", "haptics", "musicVolume", "effectsVolume"].includes(name)) return;
    sensory.setSettings({ [name]: target.type === "checkbox" ? target.checked : Number(target.value) });
  }
});
root.addEventListener("input", (event) => {
  const target = event.target.closest?.('input[type="range"][data-settings-category="sound"]');
  if (!target || !["musicVolume", "effectsVolume"].includes(target.name)) return;
  sensory.setSettings({ [target.name]: Number(target.value) });
  const display = root.querySelector('[data-settings-output="' + target.name + '"]');
  if (display) display.textContent = Math.round(Number(target.value) * 100) + "%";
});

root.addEventListener("submit", async (event) => {
  // Founder recovery lessons submit only through their button (server-scored); an implicit form submit must never reload.
  if (event.target.classList?.contains("fh-recovery-lesson")) { event.preventDefault(); return; }
  if (event.target.id !== "recovery-form") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const answers = RECOVERY_QUESTIONS.map((_, i) => data.get(`q${i}`) === null ? -1 : Number(data.get(`q${i}`)));
  try {
    if(game.remote)game=await remoteCommand("recover",{answers});
    else {game=completeRecovery(game,answers);persist();}
    haptic("medium");
    if (isLocked(game)) showToast(`+${RECOVERY_REWARD} G earned. You're still below ${MIN_PLAY_BALANCE} G; return after your cooldown.`);
    else showToast(`+${RECOVERY_REWARD} G earned. You're back in the game!`);
    changeView(isLocked(game) ? "recovery" : "home");
  } catch (error) { showToast(error.message); }
});

// Hidden app: finish the current shot instantly and pause ambient loops; nothing runs in the background.
document.addEventListener("visibilitychange", () => {
  const hidden = document.visibilityState === "hidden";
  document.documentElement.classList.toggle("app-hidden", hidden);
  if (hidden) skipStory();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Tab") story.keyboard = true;
  if (!story.active) return;
  const onControl = event.target.closest?.("button, a, input, summary, details, [tabindex]");
  if ((event.key === " " || event.key === "Enter") && !onControl) { event.preventDefault(); hurryStory(); }
  if (event.key === "Escape") skipStory();
});
document.addEventListener("pointerdown", () => { story.keyboard = false; }, { passive: true });

// Pointer parallax (fine pointers only): background, light and cast layers drift by different amounts.
let parallaxFrame = 0;
document.addEventListener("pointermove", (event) => {
  if (!story.active || !story.el || event.pointerType !== "mouse" || !storyMotionEnabled() || parallaxFrame) return;
  parallaxFrame = requestAnimationFrame(() => {
    parallaxFrame = 0;
    if (!story.el) return;
    story.el.style.setProperty("--px", ((event.clientX / innerWidth) * 2 - 1).toFixed(3));
    story.el.style.setProperty("--py", ((event.clientY / innerHeight) * 2 - 1).toFixed(3));
  });
}, { passive: true });

// Images fade in when decoded; a failed scene keeps its readable gradient fallback.
root.addEventListener("load", (event) => {
  if (event.target.classList?.contains("stage-art")) event.target.closest(".story-stage")?.classList.add("art-ready");
}, true);
root.addEventListener("error", (event) => {
  const img = event.target;
  if (img.tagName !== "IMG") return;
  if (img.classList.contains("stage-art")) img.closest(".story-stage")?.classList.add("art-missing");
  else img.closest(".stage-character")?.classList.add("is-missing");
}, true);

setupTelegram();
const splash = canPlay ? createOpeningSplash({
  host: document.getElementById('opening-splash'),
  app: root,
  onBrandImpact: () => { haptic('medium'); audioDirector.emit(AUDIO_EVENTS.SPLASH_REVEAL); },
  onRetry: () => { if (remoteRequested) void authenticatePlayer(); },
  motionEnabled: storyMotionEnabled()
}) : null;
if (remoteRequested && remoteStatus === 'connecting') void authenticatePlayer();
else {
  render();
  if (splash) void splash.track(warmOpeningAssets().then(() => true));
}

import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryFounderStore } from "./support/memory-founder-store.mjs";
import { executeFounderCommand } from "../server/v2/founder-service.mjs";
import { originGatePage, founderHubPage, originQuestResultPanel, graduationPanel, progressionPanel, progressionStrip } from "../founder-hub-view.mjs";
import { QUEST_IDS, bestPath, harness } from "./support/origin-play.mjs";
import { seedWithRegimes } from "./support/phase-b-suite.mjs";
import { H, phaseCConfig, rollsFor } from "./support/phase-c-suite.mjs";
import { phaseDConfig } from "./support/phase-d-suite.mjs";

const SEED = seedWithRegimes([true, false, true, false, true]), START = 1_800_000_000_000;
const OPEN = { businessTypeId: "online-fashion-shop", templateVersion: 2, choiceId: "scheduled" };
const store = () => createMemoryFounderStore({ commandBudget: { limit: 100000, windowSeconds: 60 } });
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const without = (snapshot) => { const { progression, ...rest } = snapshot; return rest; };

/** One real founder driven through the real service; returns the snapshots a player would see at each stage. */
async function journey() {
  const s = store(), uid = "4800000001";
  const h = harness({ store: s, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: START });
  const stages = {};
  stages.start = await h.startRun();
  await h.send("origin_start_quest", { caseId: QUEST_IDS[0] });
  let snap;
  for (const choiceId of bestPath(QUEST_IDS[0], SEED)) snap = await h.send("origin_choose", { caseId: QUEST_IDS[0], choiceId });
  stages.firstQuest = snap;
  for (const id of QUEST_IDS.slice(1)) snap = await h.playQuest(id, bestPath(id, SEED));
  stages.graduated = snap;
  stages.hub = await h.send("enter_hub");
  const cmd = (command, extra, now, opts = {}) => executeFounderCommand({ store: s, config: phaseDConfig, telegramUserId: uid, command, requestId: `v-${command}-${Math.random().toString(36).slice(2, 9)}`, now, ...opts, ...extra });
  let now = h.now + 1000;
  stages.opened = await cmd("business_open", OPEN, now);
  now += 1000;
  await cmd("market_commit", { policyVersion: 2 }, now, { marketRolls: () => rollsFor("normal", "normal") });
  stages.profit = await cmd("market_resolve", { choiceId: "conservative", opportunityNumber: 1, policyVersion: 2 }, now);
  now += 30 * H;
  // a replay run, to see the replay copy
  const replay = harness({ store: s, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: now });
  await replay.startRun();
  for (const id of QUEST_IDS.slice(0, 1)) stages.replayQuest = await replay.playQuest(id, bestPath(id, SEED));
  for (const id of QUEST_IDS.slice(1)) stages.replayDone = await replay.playQuest(id, bestPath(id, SEED));
  return { stages, uid, s, now };
}

test("every stage of the approved journey renders the server's progression, and only the server's", async () => {
  const { stages } = await journey();
  assert.equal(text(progressionStrip(stages.start.progression)), "LEVEL 1 · BEGINNER · 0 XP");
  assert.match(originGatePage(stages.start), /LEVEL 1<\/b> · BEGINNER · 0 XP/);
  // first quest result: the exact reward, and the running total
  const row = stages.firstQuest.quest.completed[0];
  const panel = text(originQuestResultPanel({ row, state: stages.firstQuest, nextEntry: null }));
  assert.match(panel, /FOUNDER XP \+75 XP · 75 TOTAL/);
  // the fifth quest is already graduated on the server: the quest panel shows only that quest's 75, never the 400
  const fifth = stages.graduated.quest.completed.find((r) => r.caseId === QUEST_IDS[4]);
  const fifthPanel = text(originQuestResultPanel({ row: fifth, state: stages.graduated, nextEntry: null }));
  assert.match(fifthPanel, /\+75 XP/); assert.ok(!/TOTAL/.test(fifthPanel) && !/775/.test(fifthPanel));
  const grad = text(graduationPanel(stages.graduated, { replay: false }));
  assert.match(grad, /FOUNDER XP · LEVEL 5 · FOUNDER \+400 XP · 775 TOTAL/);

  const hub = founderHubPage(stages.hub, { name: "Ada" }), t = text(hub);
  assert.match(t, /FOUNDER PROGRESSION LEVEL 5 · FOUNDER/);
  assert.match(t, /LEVEL 5 RANK Founder TOTAL XP 775/);
  assert.match(t, /225 XP to Level 6 \(1,000 XP\)\. Levels run to 30\./);
  assert.match(hub, /role="progressbar" aria-label="Progress to Level 6" aria-valuemin="0" aria-valuemax="100" aria-valuenow="25"/);
  assert.match(t, /BUSINESS ELIGIBILITY READY/);
  assert.match(t, /Finish all five Origin quests Done\. MET/); assert.match(t, /Reach founder Level 5 You are Level 5\. MET/); assert.match(t, /Hold 750 G in cash You hold [\d,]+ G\. MET/);
  assert.match(t, /Origin quest completed The Streaming Pivot \+75 XP earned/); assert.match(t, /Origin graduation Finished all five quests \+400 XP earned/);
  assert.match(t, /First business opened Streetwear & Resale 200 XP available/); assert.match(t, /First profitable operation .* 100 XP available/);
  assert.match(t, /XP = verified learning attempt; capital = performance outcome\./, "the ratified copy is shown in the hub");
  for (const label of ["Business expansion", "Delegated operations", "Daily and weekly challenges"]) assert.match(t, new RegExp(`${label} Not available in this build\\. LOCKED`));

  assert.match(text(founderHubPage(stages.opened)), /FOUNDER PROGRESSION LEVEL 5 · FOUNDER.*TOTAL XP 975.*BUSINESS ELIGIBILITY OPEN/);
  const top = text(founderHubPage(stages.profit));
  assert.match(top, /FOUNDER PROGRESSION LEVEL 6 · OPERATOR/); assert.match(top, /TOTAL XP 1,075/); assert.match(top, /275 XP to Level 7 \(1,350 XP\)\./);
  assert.match(founderHubPage(stages.profit), /aria-valuenow="21"/);
  assert.equal((top.match(/\+\d+ XP earned/g) ?? []).length, 8, "all eight approved accomplishments are shown as earned");
  const section = text(progressionPanel(stages.profit.progression));
  assert.ok(!/unlock|opens at|Level 7 |Level [89]|Level [1-3]\d/i.test(section.replace(/Progress to Level 7|to Level 7 \(1,350 XP\)/g, "")), "no unapproved unlock or level is promised: " + section);
});

test("replays show an explanation, never a second reward", async () => {
  const { stages } = await journey();
  const row = stages.replayQuest.quest.completed[0];
  const replayPanel = text(originQuestResultPanel({ row, state: stages.replayQuest, nextEntry: null }));
  assert.match(replayPanel, /XP is earned once per quest\. Replays add none\. Your XP: 1,075\./);
  assert.ok(!/\+75 XP/.test(replayPanel));
  const grad = text(graduationPanel(stages.replayDone, { replay: true }));
  assert.match(grad, /XP is earned once per accomplishment\. Replays add none\. Your XP: 1,075\./);
  assert.ok(!/\+400 XP/.test(grad));
});

test("with the journal off every renderer is byte-identical to the earlier phases", async () => {
  const s = store(), uid = "4800000002";
  const h = harness({ store: s, config: phaseDConfig, telegramUserId: uid, seed: SEED, startAt: START });
  await h.playRun(bestPath); await h.send("enter_hub");
  const at = h.now + 5000;
  // Same server-owned level (5) on both sides, so the only difference between the two snapshots is the journal itself.
  const read = (config, levelProvider) => executeFounderCommand({ store: s, config, telegramUserId: uid, command: "snapshot", now: at, levelProvider });
  const off = await read(phaseCConfig, async () => 5), on = await read(phaseDConfig);
  assert.ok(!("progression" in off)); assert.ok("progression" in on);
  assert.deepEqual(without(on), off, "enabling the journal adds exactly one section to the snapshot");
  assert.equal(founderHubPage(off, { name: "Ada" }), founderHubPage(without(on), { name: "Ada" }));
  assert.ok(!/XP|PROGRESSION/.test(text(founderHubPage(off))), "no XP wording exists without the journal");
  assert.ok(!/XP/.test(text(originGatePage(off))));
  assert.equal(progressionPanel(undefined), ""); assert.equal(progressionPanel(null), ""); assert.equal(progressionStrip(undefined), "");
  const q = await (async () => { const g = harness({ store: store(), config: phaseCConfig, telegramUserId: "4800000003", seed: SEED, startAt: START }); await g.startRun(); await g.send("origin_start_quest", { caseId: QUEST_IDS[0] }); let r; for (const c of bestPath(QUEST_IDS[0], SEED)) r = await g.send("origin_choose", { caseId: QUEST_IDS[0], choiceId: c }); return r; })();
  assert.ok(!/XP/.test(text(originQuestResultPanel({ row: q.quest.completed[0], state: q, nextEntry: null }))));
});

test("an unavailable journal shows a message and no numbers, and every server string is escaped", () => {
  const unavailable = progressionPanel({ contract: 1, available: false, message: "<img src=x onerror=alert(a)> reviewing" });
  assert.ok(!/<img/.test(unavailable) && /&lt;img/.test(unavailable));
  assert.ok(!/\d/.test(text(unavailable.replace(/aria-[a-z]+="[^"]*"/g, ""))), "no level, XP or percentage is shown");
  assert.equal(progressionStrip({ contract: 1, available: false, message: "x" }), "");
  const hostile = progressionPanel({
    contract: 1, available: true, policyVersion: 1, totalXp: 5, level: 1, rank: "<script>alert(1)</script>", levelCap: 30, nextLevelXp: 100, xpToNext: 95, progressPercent: "50\" onmouseover=\"x",
    accomplishments: [{ id: "a", label: "<b>x</b>", detail: "\"><svg onload=alert(1)>", earned: true, xp: 75 }],
    businessEligibility: { status: "<i>", requirements: [{ id: "origin", label: "<u>y</u>", met: false }] },
    locked: [{ id: "z", label: "<em>z</em>", status: "locked", note: "<a href=javascript:1>n</a>" }], note: "<p>note</p>"
  });
  assert.ok(!/<script|<svg|<b>x|<u>y|<em>z|<a href|<i>|onmouseover=|<p>note/.test(hostile), hostile);
  assert.match(hostile, /aria-valuenow="0"/, "a non-numeric percentage collapses to zero");
});

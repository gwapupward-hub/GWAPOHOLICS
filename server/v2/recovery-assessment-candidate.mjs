// INACTIVE CANDIDATE (OC-E-001 E1-E3). Not imported by the API, the founder service or any store used in production.
// Canonical recovery assessment: questions are generated from the approved economy itself (so they can never drift from
// the rules), issued and scored ONLY on the server, and the client sees prompts and options but never the answers.
import { randomInt } from "node:crypto";
import { policy as SW } from "./phase-c-economics.mjs";

export const ASSESSMENT_VERSION = 1;
export const QUESTIONS_PER_ASSESSMENT = 10;
export const PASS_SCORE = 80;
export const SUBMIT_WITHIN_MS = 30 * 60_000;      // an issued assessment must be answered within 30 minutes (candidate)
export const USE_WITHIN_MS = 60 * 60_000;         // a passed assessment must be used by a claim within 60 minutes (candidate)
export const RETRY_AFTER_FAILURE_MS = 24 * 3_600_000;  // E1: a failed attempt may be retried after 24 hours
export const ASSESSMENT_KINDS = Object.freeze(["comeback", "sponsored", "discipline"]);

const SUPPLIER_LABEL = { scheduled: "scheduled (reserved delivery slot)", flexible: "flexible (order when needed)" };
const cost = (p) => SW.strategies[p].stock * SW.strategies[p].unitCostG + SW.strategies[p].overheadG;
const net = (supplier, plan, market) => Math.min(SW.strategies[plan].stock, SW.strategies[plan][supplier][SW.market.indexOf(market)], SW.capacity) * SW.strategies[plan].priceG - cost(plan);
const g = (n) => `${n > 0 ? "+" : ""}${n} G`;

function numericQuestion(id, prompt, correct, distractors, topics) {
  const values = [correct, ...distractors.filter((d, i, a) => d !== correct && a.indexOf(d) === i)].slice(0, 4);
  if (values.length !== 4) throw new Error(`question ${id} needs four distinct options`);
  return { id, prompt, topics, options: values.map((v, i) => ({ id: `o${i}`, text: typeof v === "number" ? g(v) : String(v) })), correctOptionId: "o0" };
}
function buildBank() {
  const bank = [];
  const nets = [];
  for (const supplier of ["scheduled", "flexible"]) for (const plan of ["conservative", "balanced", "aggressive"]) for (const market of SW.market) nets.push({ supplier, plan, market, value: net(supplier, plan, market) });
  for (const n of nets) {
    const others = nets.filter((x) => x.value !== n.value).map((x) => x.value).sort((a, b) => Math.abs(a - n.value) - Math.abs(b - n.value));
    bank.push(numericQuestion(`net-${n.supplier}-${n.plan}-${n.market}`,
      `With the ${SUPPLIER_LABEL[n.supplier]} supplier, you buy the ${n.plan} plan and the market turns out ${n.market}. What is your net result for that operation?`,
      n.value, others, n.market === "weak" ? ["weak-market", "risk"] : ["planning"]));
  }
  const fact = (id, prompt, correct, distractors, topics) => bank.push({ id, prompt, topics, options: [correct, ...distractors].map((t, i) => ({ id: `o${i}`, text: t })), correctOptionId: "o0" });
  fact("floor", "Below how much cash are risk-bearing operations blocked?", `${SW.minimumRiskBalanceG} G`, ["250 G", "50 G", "750 G"], ["risk"]);
  fact("pause", "What does pausing an opportunity cost?", "Nothing, but it uses that opportunity and starts the six-hour wait", ["100 G", "Nothing, and the next forecast opens at once", "It closes the business"], ["risk", "weak-market"]);
  fact("cadence", "How many completed operations are allowed in any rolling 24 hours?", String(SW.maxCompletedCycles), ["1", "4", "No limit"], ["planning"]);
  fact("unsold", "What happens to stock you could not sell?", "It is written down: nothing carries over", ["It carries over to the next operation", "It is refunded", "It is sold automatically the next day"], ["risk", "weak-market"]);
  fact("forecast", "Does a strong forecast guarantee a profit?", "No: forecasts can be wrong and profit is never guaranteed", ["Yes, always", "Yes, with the aggressive plan", "Yes, if you pause first"], ["risk", "weak-market"]);
  fact("setup", "How much does opening Streetwear & Resale cost?", `${SW.setupCostG} G`, ["750 G", "250 G", "100 G"], ["planning"]);
  fact("comeback", "What does a Comeback do?", "Tops cash up to 250 G, at most two times and 500 G in total, with no XP", ["Adds 750 G so you can open a second business", "Doubles your XP", "Refunds your last loss"], ["recovery"]);
  return Object.freeze(bank.map(Object.freeze));
}
export const QUESTION_BANK = buildBank();
const BY_ID = new Map(QUESTION_BANK.map((q) => [q.id, q]));
/** The discipline lesson covers weak-market risk specifically (the pattern the indicator detects). */
const poolFor = (kind) => (kind === "discipline" ? QUESTION_BANK.filter((q) => q.topics.includes("weak-market") || q.topics.includes("risk")) : QUESTION_BANK);

/** Server-side issue: a random sample of questions and a random option order for each. `rng(n)` returns 0..n-1. */
export function issueAssessment(kind, rng = randomInt) {
  if (!ASSESSMENT_KINDS.includes(kind)) throw new RangeError("unknown assessment kind");
  const pool = poolFor(kind).slice();
  if (pool.length < QUESTIONS_PER_ASSESSMENT) throw new Error("question pool too small");
  const chosen = [];
  while (chosen.length < QUESTIONS_PER_ASSESSMENT) chosen.push(pool.splice(rng(pool.length), 1)[0]);
  return chosen.map((q) => { const order = q.options.map((o) => o.id); for (let i = order.length - 1; i > 0; i--) { const j = rng(i + 1); [order[i], order[j]] = [order[j], order[i]]; } return { questionId: q.id, optionOrder: order }; });
}

// Clients see positional letters only. The canonical option ids never leave the server, so no id reveals the answer.
const LETTERS = ["a", "b", "c", "d"];
/** What the client may see: prompts and options in their shuffled order, never which option is correct. */
export function publicQuestions(issued) {
  return issued.map(({ questionId, optionOrder }) => { const q = BY_ID.get(questionId);
    return { questionId, prompt: q.prompt, options: optionOrder.map((id, i) => ({ id: LETTERS[i], text: q.options.find((o) => o.id === id).text })) }; });
}

/** Server-side scoring. Answers must name exactly the issued questions, each with one of its options. Integer score 0..100. */
export function scoreAssessment(issued, answers) {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) throw new RangeError("invalid answers");
  const ids = issued.map((q) => q.questionId);
  const keys = Object.keys(answers);
  if (keys.length !== ids.length || !keys.every((k) => ids.includes(k))) throw new RangeError("answers must cover exactly the issued questions");
  let correct = 0;
  for (const { questionId, optionOrder } of issued) {
    const position = LETTERS.indexOf(answers[questionId]);
    if (position < 0 || position >= optionOrder.length) throw new RangeError("invalid option");
    if (optionOrder[position] === BY_ID.get(questionId).correctOptionId) correct++;
  }
  const score = Math.round((100 * correct) / ids.length);
  return { correct, total: ids.length, score, passed: score >= PASS_SCORE };
}
/** Test support: the canonical correct answers (never exposed by the service). */
export function _answerKey(issued) { return Object.fromEntries(issued.map((q) => [q.questionId, LETTERS[q.optionOrder.indexOf(BY_ID.get(q.questionId).correctOptionId)]])); }
/** Test support: a deliberately wrong answer sheet with exactly `wrong` incorrect answers. */
export function _answersWithWrong(issued, wrong) {
  const key = _answerKey(issued);
  return Object.fromEntries(issued.map((q, i) => [q.questionId, i < wrong ? LETTERS[(LETTERS.indexOf(key[q.questionId]) + 1) % q.optionOrder.length] : key[q.questionId]]));
}

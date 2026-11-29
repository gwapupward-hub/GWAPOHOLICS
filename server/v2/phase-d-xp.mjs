// OC-A-001 D6 — pure test-only journal domain. No public endpoint, database or config wiring.
// Evidence must be loaded from canonical founder-owned persisted records by a trusted transaction adapter.
import { XP_POLICY_VERSION, V1_QUEST_IDS as quests, xpThreshold, levelFromXp } from "../v2-xp-policy.mjs";
const ranks=Object.freeze(["Beginner","Student","Apprentice","Hustler","Founder","Operator","Strategist","Entrepreneur","Executive","Mogul"]);
function deny(reason){throw Object.assign(new Error(reason),{code:reason})}

function validId(s){return typeof s==="string"&&/^[A-Za-z0-9_-]{1,96}$/.test(s)}

function time(n){return Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000}

function permitsPhaseD(env){return env?.NODE_ENV==="test"&&env.GWAP_V2_PHASE_D_TEST_ONLY==="isolated-local-test-only"&&env.GWAP_V2_XP_SCHEMA==="1"&&env.GWAP_V2_FOUNDER_HUB==="1"&&!env.VERCEL&&!env.VERCEL_ENV}

function terms(kind,questId){if(kind==="v1_quest_first_completion"&&quests.includes(questId))return {awardKey:"quest:"+questId,amount:75,sourceType:"origin_quest_result"};if(questId!==undefined&&questId!==null)deny("invalid_quest");if(kind==="v1_graduation")return {awardKey:"v1:graduated",amount:400,sourceType:"origin_finalization"};if(kind==="v2_first_business_opened")return {awardKey:"milestone:"+kind,amount:200,sourceType:"opening_milestone"};if(kind==="v2_first_positive_cashflow_cycle")return {awardKey:"milestone:"+kind,amount:100,sourceType:"first_profit_milestone"};deny("unsupported_xp_event")}

function requirePrerequisites(keys,kind){if(kind!=="v1_quest_first_completion"){if(!quests.every(q=>keys.has("quest:"+q)))deny("quests_required");if(kind!=="v1_graduation"&&!keys.has("v1:graduated"))deny("graduation_required");if(kind==="v2_first_positive_cashflow_cycle"&&!keys.has("milestone:v2_first_business_opened"))deny("business_required")}}

function validateJournal(founderId,rows){if(!validId(founderId)||!Array.isArray(rows)||rows.length>8)deny("invalid_xp_journal");let total=0;const keys=new Set();for(const row of rows){if(!row||row.founderId!==founderId||row.policyVersion!==XP_POLICY_VERSION||!time(row.awardedAt)||!time(row.evidenceAt)||row.evidenceAt>row.awardedAt||!validId(row.sourceId))deny("invalid_xp_receipt");const t=terms(row.kind,row.questId);if(row.sourceType!==t.sourceType||row.awardKey!==t.awardKey||row.amount!==t.amount||keys.has(row.awardKey))deny("invalid_xp_receipt");requirePrerequisites(keys,row.kind);keys.add(row.awardKey);total+=row.amount;}return Object.freeze({totalXp:total,level:levelFromXp(total)})}

function planAward({founderId,rows,evidence,now}){validateJournal(founderId,rows);if(!evidence||evidence.founderId!==founderId||!validId(evidence.sourceId)||!time(now)||!time(evidence.evidenceAt)||evidence.evidenceAt>now)deny("invalid_xp_evidence");const t=terms(evidence.kind,evidence.questId);if(evidence.sourceType!==t.sourceType)deny("invalid_xp_evidence");const prior=rows.find(r=>r.awardKey===t.awardKey);if(prior){return Object.freeze({receipt:null,reason:"already_awarded"})}requirePrerequisites(new Set(rows.map(r=>r.awardKey)),evidence.kind);const receipt=Object.freeze({founderId,kind:evidence.kind,questId:evidence.questId??null,sourceType:t.sourceType,sourceId:evidence.sourceId,evidenceAt:evidence.evidenceAt,awardKey:t.awardKey,amount:t.amount,policyVersion:XP_POLICY_VERSION,awardedAt:now});validateJournal(founderId,[...rows,receipt]);return Object.freeze({receipt,reason:"awarded"})}

function progressionView(founderId,rows){const {totalXp,level}=validateJournal(founderId,rows);const floor=xpThreshold(level);const next=level===30?null:xpThreshold(level+1);return Object.freeze({policyVersion:XP_POLICY_VERSION,totalXp,level,rank:ranks[level-1]??null,nextLevelXp:next,xpToNext:next===null?0:next-totalXp,progressPercent:next===null?100:Math.floor(100*(totalXp-floor)/(next-floor)),awards:Object.freeze(rows.map(r=>Object.freeze({awardKey:r.awardKey,kind:r.kind,questId:r.questId,amount:r.amount})))})}

async function journalLevelProvider({tx,founderId}){if(typeof tx?.listXpAwards!=="function")return null;try{return validateJournal(founderId,await tx.listXpAwards(founderId)).level}catch{return null}}
export { permitsPhaseD, validateJournal, planAward, progressionView, journalLevelProvider };

// OC-A-001 D3/D4. Isolated pure domain candidate. No route/store/config wiring.
function deepFreeze(x){if(x&&typeof x==="object"&&!Object.isFrozen(x)){for(const y of Object.values(x))deepFreeze(y);Object.freeze(x)}return x}
export const policy=deepFreeze({
  "reference": "OC-A-001:D3,D4",
  "version": 2,
  "businessTypeId": "online-fashion-shop",
  "templateVersion": 2,
  "name": "Streetwear & Resale",
  "setupCostG": 500,
  "minimumOperatingReserveG": 250,
  "entryCapitalG": 750,
  "minimumLevel": 5,
  "capacity": 10,
  "minimumRiskBalanceG": 100,
  "cooldownMs": 21600000,
  "windowMs": 86400000,
  "maxCompletedCycles": 2,
  "pauseStartsCooldown": true,
  "market": [
    "weak",
    "normal",
    "strong"
  ],
  "marketWeights": [
    25,
    50,
    25
  ],
  "forecastWeights": [
    70,
    15,
    15
  ],
  "strategies": {
    "conservative": {
      "stock": 6,
      "unitCostG": 12,
      "overheadG": 28,
      "priceG": 22,
      "scheduled": [
        4,
        5,
        6
      ],
      "flexible": [
        3,
        5,
        6
      ]
    },
    "balanced": {
      "stock": 10,
      "unitCostG": 12,
      "overheadG": 30,
      "priceG": 24,
      "scheduled": [
        4,
        7,
        10
      ],
      "flexible": [
        3,
        7,
        11
      ]
    },
    "aggressive": {
      "stock": 12,
      "unitCostG": 12,
      "overheadG": 36,
      "priceG": 29,
      "scheduled": [
        3,
        7,
        12
      ],
      "flexible": [
        2,
        8,
        13
      ]
    }
  }
});
function reject(code){throw Object.assign(new Error(code),{code})}
// OC-A-001 D5: the single approved upgrade raises capacity 10 -> 14 (server/v2/expansion.mjs). Sales stay min(stock,demand,capacity).
const EXPANDED_CAPACITY=14;

function whole(n){return Number.isSafeInteger(n)&&n>=0}

function checkTime(n){if(!whole(n)||n>8640000000000000-policy.windowMs)reject("invalid_server_time")}

function permitsPhaseC(env){return env?.NODE_ENV==="test"&&env.GWAP_V2_PHASE_C_TEST_ONLY==="isolated-local-test-only"&&!env.VERCEL&&!env.VERCEL_ENV}

function openingDecision({graduated,level,balanceG,existingBusiness,supplier}){if(graduated!==true)reject("origin_required");if(!whole(level)||level<5||level>30)reject("level_required");if(existingBusiness!==false)reject("already_open_or_unknown");if(!whole(balanceG)||balanceG<750)reject("insufficient_capital");if(!["scheduled","flexible"].includes(supplier))reject("invalid_supplier");return deepFreeze({businessTypeId:policy.businessTypeId,templateVersion:policy.templateVersion,supplier,setupCostG:500,reserveG:250,balanceBeforeG:balanceG,balanceAfterG:balanceG-500,capacity:10,xp:0})}

function marketFromRolls(marketRoll,forecastRoll){if(!whole(marketRoll)||marketRoll>=100||!whole(forecastRoll)||forecastRoll>=100)reject("invalid_server_entropy");const index=marketRoll<25?0:marketRoll<75?1:2;const alternatives=[0,1,2].filter(i=>i!==index);const forecastIndex=forecastRoll<70?index:alternatives[forecastRoll<85?0:1];return Object.freeze({market:policy.market[index],forecast:policy.market[forecastIndex]})}

function validateTimeline(history,now){checkTime(now);if(!Array.isArray(history))reject("history_unavailable");let previous=-1;for(let i=0;i<history.length;i++){const h=history[i];if(!h||h.number!==i+1||!["operated","paused"].includes(h.kind)||!whole(h.at)||h.at>now||(previous>=0&&h.at-previous<policy.cooldownMs))reject("invalid_history");previous=h.at}return history}

function nextOpportunity(history,now){validateTimeline(history,now);const latest=history.at(-1);const recent=history.filter(h=>h.kind==="operated"&&h.at>now-policy.windowMs);if(latest&&now-latest.at<policy.cooldownMs)reject("cycle_wait");if(recent.length>=policy.maxCompletedCycles)reject("rolling_limit");return history.length+1}

function requireId(s){if(typeof s!=="string"||!/^[a-zA-Z0-9_-]{1,96}$/.test(s))reject("invalid_id")}

function commitOpportunity({founderId,businessId,history,gate,gateOptions,existing,now,marketRoll,forecastRoll}){requireId(founderId);requireId(businessId);const number=gate?opportunityGate(gate,now,gateOptions):nextOpportunity(history,now);if(existing!==null&&existing!==undefined){if(existing.founderId!==founderId||existing.businessId!==businessId||existing.number!==number||existing.version!==policy.version||!whole(existing.committedAt)||existing.committedAt>now||!policy.market.includes(existing.market)||!policy.market.includes(existing.forecast))reject("invalid_commitment");return deepFreeze({...existing})}const terms=marketFromRolls(marketRoll,forecastRoll);return deepFreeze({founderId,businessId,number,version:policy.version,committedAt:now,...terms})}

function publicOpportunity(commitment){if(!commitment||!policy.market.includes(commitment.forecast))reject("invalid_commitment");return deepFreeze({number:commitment.number,version:commitment.version,forecast:commitment.forecast,disclosure:"Forecasts can be wrong. Unsold stock is written down; no carryover. Profit is not guaranteed.",strategies:Object.entries(policy.strategies).map(([id,o])=>({id,stock:o.stock,costG:o.stock*o.unitCostG+o.overheadG,unitPriceG:o.priceG})),canPause:true})}

function settleOpportunity({founderId,businessId,businessTypeId,templateVersion,supplier,capacity,balanceG,history,gate,gateOptions,commitment,number,version,choiceId,now}){requireId(founderId);requireId(businessId);const expected=gate?opportunityGate(gate,now,gateOptions):nextOpportunity(history,now);if(businessTypeId!==policy.businessTypeId||templateVersion!==policy.templateVersion||![policy.capacity,EXPANDED_CAPACITY].includes(capacity)||!["scheduled","flexible"].includes(supplier))reject("business_terms_mismatch");if(!whole(balanceG))reject("invalid_capital");if(number!==expected||version!==policy.version||!commitment)reject("cycle_changed");const committed=commitOpportunity({founderId,businessId,history,gate,gateOptions,existing:commitment,now});if(choiceId==="pause")return deepFreeze({number,version,kind:"paused",at:now,market:committed.market,forecast:committed.forecast,choiceId,costG:0,revenueG:0,netG:0,balanceBeforeG:balanceG,balanceAfterG:balanceG,xp:0,nextAt:now+policy.cooldownMs});if(!Object.hasOwn(policy.strategies,choiceId))reject("invalid_choice");const o=policy.strategies[choiceId],costG=o.stock*o.unitCostG+o.overheadG;if(balanceG<Math.max(policy.minimumRiskBalanceG,costG))reject("insufficient_capital");const unitsSold=Math.min(o.stock,o[supplier][policy.market.indexOf(committed.market)],capacity);const revenueG=unitsSold*o.priceG,netG=revenueG-costG,balanceAfterG=balanceG+netG;if(!whole(balanceAfterG))reject("invalid_capital");return deepFreeze({number,version,kind:"operated",at:now,market:committed.market,forecast:committed.forecast,choiceId,supplier,stock:o.stock,unitsSold,unsoldUnits:o.stock-unitsSold,unitPriceG:o.priceG,costG,revenueG,netG,balanceBeforeG:balanceG,balanceAfterG,xp:0,nextAt:now+policy.cooldownMs})}

function milestoneIntent({founderId,businessId,kind,sourceId,netG,priorProfitable}){requireId(founderId);requireId(businessId);requireId(sourceId);if(kind==="v2_first_positive_cashflow_cycle"){if(typeof priorProfitable!=="boolean"||!Number.isSafeInteger(netG))reject("unverified_profit_evidence");if(priorProfitable||netG<=0)return null}else if(kind!=="v2_first_business_opened")reject("invalid_milestone");return deepFreeze({founderId,businessId,kind,awardKey:"milestone:"+kind,sourceId,policyReference:policy.reference})}

function health(balanceG){if(!whole(balanceG))reject("invalid_capital");return balanceG>=250?"healthy":balanceG>=100?"vulnerable":balanceG>0?"insolvent":"depleted"}

/**
 * Bounded, snapshot-based gate for stores that must not load unbounded history.
 *   state = { lastNumber,        highest committed opportunity number (0 when none)
 *             lastResolvedAt,    time of the latest resolution of ANY kind, or of the latest completed operating cycle if later (null when none)
 *             lastOperatedAts }  the (at most two) most recent COMPLETED operating cycle times, newest first, including cycles recorded before this policy
 * The rolling limit counts only completed operations. Whether a pause starts the six-hour wait is the provisional
 * interpretation recorded in policy.pauseStartsCooldown (founder decision FD-C1); the alternative is available for analysis only.
 */
function opportunityGate(state,now,{pauseStartsCooldown=policy.pauseStartsCooldown}={}){
  checkTime(now);
  if(!state||!whole(state.lastNumber)||!Array.isArray(state.lastOperatedAts)||state.lastOperatedAts.length>policy.maxCompletedCycles)reject("history_unavailable");
  const ops=state.lastOperatedAts,last=state.lastResolvedAt;
  for(let i=0;i<ops.length;i++)if(!whole(ops[i])||ops[i]>now||(i>0&&ops[i]>ops[i-1]))reject("invalid_history");
  if(last!==null&&(!whole(last)||last>now||(ops.length&&last<ops[0])))reject("invalid_history");
  if(last===null&&(ops.length||state.lastNumber>0))reject("invalid_history");
  const anchor=pauseStartsCooldown?last:(ops[0]??null);
  if(anchor!==null&&now-anchor<policy.cooldownMs)reject("cycle_wait");
  if(ops.filter(t=>t>now-policy.windowMs).length>=policy.maxCompletedCycles)reject("rolling_limit");
  return state.lastNumber+1
}
/** Non-throwing view of the same gate for the player UI: { open, reason, number, availableAt }. */
function gateStatus(state,now,options){
  try{return Object.freeze({open:true,reason:null,number:opportunityGate(state,now,options),availableAt:now})}
  catch(e){
    if(e.code==="cycle_wait"||e.code==="rolling_limit"){
      const pause=options?.pauseStartsCooldown??policy.pauseStartsCooldown,ops=state.lastOperatedAts,anchor=pause?state.lastResolvedAt:(ops[0]??null);
      const cooldown=anchor===null?0:anchor+policy.cooldownMs;
      const rolling=ops.length>=policy.maxCompletedCycles?ops[policy.maxCompletedCycles-1]+policy.windowMs:0;
      return Object.freeze({open:false,reason:e.code,number:null,availableAt:Math.max(cooldown,rolling)})
    }
    throw e
  }
}
export { permitsPhaseC, openingDecision, marketFromRolls, nextOpportunity, opportunityGate, gateStatus, commitOpportunity, publicOpportunity, settleOpportunity, milestoneIntent, health };

// OC-A-001: design approved; execution restricted to local test harness until separately authorized.
export const REGIME_POLICY_VERSION = 'origin-v2-regime-normalized';
export const REGIME_BOUNDS = Object.freeze(Object.fromEntries(Object.entries({
  'streaming-pivot': [[-430,480],[-320,580]],
  'brand-backlash': [[-400,550],[-400,550]],
  'supply-shock': [[-910,620],[-910,700]],
  'founder-runway': [[-890,660],[-320,730]],
  'inflation-trap': [[-960,600],[-960,640]]
}).map(([id, pairs])=>[id,Object.freeze({unshifted:Object.freeze({min:pairs[0][0],max:pairs[0][1]}),shifted:Object.freeze({min:pairs[1][0],max:pairs[1][1]})})])));
export function scoreRegimeQuest(caseId, rawDelta, shifted) {
  if (!Object.hasOwn(REGIME_BOUNDS,caseId) || typeof shifted !== 'boolean' || !Number.isSafeInteger(rawDelta)) throw new Error('Invalid authoritative regime result');
  const {min,max}=REGIME_BOUNDS[caseId][shifted?'shifted':'unshifted'];
  if(rawDelta<min||rawDelta>max||max<=min) throw new Error('Origin result outside audited regime bounds');
  const span=max-min;
  return Math.floor((1000*(rawDelta-min)+span)/(2*span));
}
export function assertOriginEntitlement({bestScoreG,totalCreditedG}) {
  if(!Number.isSafeInteger(bestScoreG)||bestScoreG<0||bestScoreG>2500||totalCreditedG!==bestScoreG) throw new Error('Origin entitlement requires reconciliation');
}
// Deliberately rejects every hosted Vercel environment, even a test Preview.
export function permitsRegimePolicy(env) {
  return env.NODE_ENV==='test' && env.GWAP_V2_PHASE_B_TEST_ONLY==='isolated-local-test-only' && !env.VERCEL_ENV && !env.VERCEL;
}

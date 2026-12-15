// INACTIVE pure policy candidate. No API, store, database or award authority.
// Trusted adapter must verify history, assessment, clocks, economic eligibility, business ownership and retry evidence.
// EA-03 (FD-03): Comeback requires VERIFIED business ownership ("existing founder" = business owner). Before a business
// exists the balance can only fall below 100 G through an Origin run score, and unlimited best-score-only Origin replay is
// the route back (CE-13: a deliberate 0 G run must not buy a 250 G grant that a replay then adds to).
const DAY=86400000,WEEK=7*DAY;
export function sponsoredPayout(score,ceiling){if(!Number.isInteger(score)||score<0||score>100||![0,5,10,20].includes(ceiling))throw new RangeError("invalid score or ceiling");return score<80?0:Math.floor(ceiling*(score-60)/40);}
export function recoveryDecision(input){
 const {founderId,balanceG,now,kind,history,assessment,disciplineRequired=false,integrityVerified,economicDenial=null,businessOwner}=input??{};
 const deny=reason=>Object.freeze({allowed:false,reason,creditG:0,xp:0});
 const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
 const id=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,96}$/.test(x);
 const time=x=>int(x,0,8640000000000000);
 if(!id(founderId)||!int(balanceG,0,Number.MAX_SAFE_INTEGER)||!time(now)||!["comeback","sponsored"].includes(kind)||!Array.isArray(history)||typeof disciplineRequired!=="boolean"||typeof businessOwner!=="boolean"||![null,"economic_ineligibility"].includes(economicDenial))return deny("invalid_input");
 if(integrityVerified!==true)return deny("integrity_review_required");
 let grants=0,total=0,lastGrant=null,lastSponsor=null,previous=-1;const seen=new Set(),sponsors=[];
 for(const r of history){
  if(!r||r.founderId!==founderId||!id(r.assessmentId)||seen.has(r.assessmentId)||!time(r.at)||r.at>now||r.at<previous||!int(r.balanceBeforeG,0,99)||!int(r.creditG,1,250)||!int(r.score,80,100)||r.xp!==0||r.policyVersion!==1)return deny("invalid_history");
  previous=r.at;seen.add(r.assessmentId);
  if(r.kind==="comeback"){
   if(grants>=2||total+r.creditG>500||(lastGrant!==null&&r.at-lastGrant<WEEK)||r.creditG!==Math.min(250-r.balanceBeforeG,500-total)||r.economicDenial!==null)return deny("invalid_history");
   grants++;total+=r.creditG;lastGrant=r.at;
  }else if(r.kind==="sponsored"){
   if(![null,"economic_ineligibility"].includes(r.economicDenial)||(!(grants>=2||total>=500)&&r.economicDenial!=="economic_ineligibility")||(lastSponsor!==null&&r.at-lastSponsor<DAY))return deny("invalid_history");
   const active=sponsors.filter(s=>r.at-s.at<WEEK),ceiling=[20,10,5][active.length]??0,remaining=35-active.reduce((a,s)=>a+s.creditG,0);
   if(r.creditG!==Math.min(remaining,sponsoredPayout(r.score,ceiling)))return deny("invalid_history");
   sponsors.push(r);lastSponsor=r.at;
  }else return deny("invalid_history");
 }
 if(balanceG>=100)return deny("not_distressed");
 const exhausted=grants>=2||total>=500;
 if(kind==="comeback"){
  if(exhausted)return deny("comeback_exhausted");
  if(!businessOwner)return deny("comeback_business_required");
  if(economicDenial)return deny("comeback_economically_ineligible");
  if(lastGrant!==null&&now-lastGrant<WEEK)return deny("comeback_cooldown");
 }else{
  if(!exhausted&&!economicDenial)return deny(businessOwner?"comeback_route_available":"origin_replay_available");
  if(lastSponsor!==null&&now-lastSponsor<DAY)return deny("sponsored_cooldown");
 }
 if(!assessment||assessment.founderId!==founderId||assessment.kind!==kind||assessment.verified!==true||!id(assessment.id)||seen.has(assessment.id)||!int(assessment.score,0,100)||!time(assessment.completedAt)||assessment.completedAt>now||!time(assessment.issuedAt)||assessment.issuedAt>assessment.completedAt||assessment.issuedAt<previous)return deny("invalid_assessment");
 if(assessment.retryAllowed!==true)return deny("assessment_retry_cooldown");
 if(disciplineRequired&&assessment.disciplineVerified!==true)return deny("discipline_lesson_required");
 if(assessment.score<80)return deny("assessment_failed");
 let creditG;
 if(kind==="comeback")creditG=Math.min(250-balanceG,500-total);
 else {const active=sponsors.filter(s=>now-s.at<WEEK);creditG=Math.min(35-active.reduce((a,s)=>a+s.creditG,0),sponsoredPayout(assessment.score,[20,10,5][active.length]??0));}
 if(creditG<=0)return deny("sponsored_weekly_limit");
 return Object.freeze({allowed:true,reason:"eligible",creditG,xp:0,balanceAfterG:balanceG+creditG,receipt:Object.freeze({policyVersion:1,founderId,kind,assessmentId:assessment.id,score:assessment.score,at:now,balanceBeforeG:balanceG,creditG,xp:0,economicDenial})});
}

import test from "node:test";
import assert from "node:assert/strict";
import { recoveryDecision, sponsoredPayout } from "../server/v2/recovery-policy-candidate.mjs";
import { pairedRegression } from "../scripts/gwap-econometrics-paired-risk.mjs";
const DAY=86400000,T=10*DAY;
const input=(kind,balanceG,now,history=[],extra={})=>({founderId:"f",kind,balanceG,now,history,integrityVerified:true,businessOwner:true,assessment:{id:"a"+now,founderId:"f",kind,score:100,verified:true,issuedAt:now,completedAt:now,retryAllowed:true},...extra});
test("score curve exhaustive monotonic and bounded",()=>{
 for(const c of [0,5,10,20]){let prev=0;for(let s=0;s<=100;s++){const p=sponsoredPayout(s,c);assert.ok(p>=prev&&p<=c);if(s<80)assert.equal(p,0);prev=p;}assert.equal(prev,c);}
 assert.deepEqual([20,10,5].map(c=>sponsoredPayout(80,c)),[10,5,2]);
 assert.deepEqual([20,10,5].map(c=>sponsoredPayout(90,c)),[15,7,3]);
});
test("all distressed balances, partial grants, lifetime and cooldown",()=>{
 for(let b=0;b<100;b++){const r=recoveryDecision(input("comeback",b,T));assert.equal(r.creditG,250-b);assert.equal(r.balanceAfterG,250);assert.equal(r.xp,0);}
 const a=recoveryDecision(input("comeback",95,T)),h=[a.receipt];
 assert.equal(recoveryDecision(input("comeback",0,T+7*DAY-1,h)).reason,"comeback_cooldown");
 const b=recoveryDecision(input("comeback",0,T+7*DAY,h));assert.equal(b.creditG,250);
 assert.equal(recoveryDecision(input("comeback",0,T+14*DAY,[...h,b.receipt])).reason,"comeback_exhausted");
 assert.equal(recoveryDecision(input("sponsored",0,T+14*DAY,[...h,b.receipt])).creditG,20);
 assert.equal(recoveryDecision(input("comeback",100,T)).reason,"not_distressed");
});
test("fallback cannot bypass temporary cooldown, assessment or integrity restrictions",()=>{
 const a=recoveryDecision(input("comeback",50,T));
 assert.equal(recoveryDecision(input("sponsored",0,T+DAY,[a.receipt])).reason,"comeback_route_available");
 const q=input("sponsored",0,T,[],{economicDenial:"economic_ineligibility"});
 assert.equal(recoveryDecision(q).creditG,20);
 assert.equal(recoveryDecision({...q,integrityVerified:false}).reason,"integrity_review_required");
 q.assessment.score=79;assert.equal(recoveryDecision(q).reason,"assessment_failed");
 q.assessment.score=100;q.assessment.retryAllowed=false;assert.equal(recoveryDecision(q).reason,"assessment_retry_cooldown");
 q.assessment.retryAllowed=true;q.disciplineRequired=true;assert.equal(recoveryDecision(q).reason,"discipline_lesson_required");
 q.assessment.disciplineVerified=true;assert.equal(recoveryDecision(q).creditG,20);
});
test("rolling limits, exact expiry, tampered and duplicate evidence",()=>{
 const h=[];const claim=(t)=>input("sponsored",0,t,h,{economicDenial:"economic_ineligibility"});
 for(const [d,v] of [[0,20],[1,10],[2,5]]){const r=recoveryDecision(claim(T+d*DAY));assert.equal(r.creditG,v);h.push(r.receipt);}
 assert.equal(recoveryDecision(claim(T+2*DAY+1)).reason,"sponsored_cooldown");
 assert.equal(recoveryDecision(claim(T+3*DAY)).reason,"sponsored_weekly_limit");
 assert.equal(recoveryDecision(claim(T+7*DAY)).creditG,5);
 const q=claim(T+9*DAY);q.assessment.id=h[0].assessmentId;assert.equal(recoveryDecision(q).reason,"invalid_assessment");
 assert.equal(recoveryDecision({...q,history:[{...h[0],creditG:21}]}).reason,"invalid_history");
 assert.equal(recoveryDecision({...q,history:[{...h[0],economicDenial:null}]}).reason,"invalid_history");
});
test("constructive floor route for all balances, minimum passing score, empty claim history",()=>{
 for(let b=0;b<100;b++)for(const interval of [1,7]){let balance=b,h=[],d=0;
 for(;d<=150&&balance<100;d+=interval){const q=input("sponsored",balance,T+d*DAY,h,{economicDenial:"economic_ineligibility"});q.assessment.score=80;const r=recoveryDecision(q);if(r.allowed){h.push(r.receipt);balance=r.balanceAfterG;}}
 assert.ok(balance>=100);assert.ok(d-interval<=(interval===7?63:100));}
});
test("raw paired tolerance and absolute target remain separate",()=>{
 assert.equal(pairedRegression({n:10000,worse:60,better:10,baselineFailures:200,candidateFailures:250}).blockPendingReview,false);
 assert.equal(pairedRegression({n:10000,worse:61,better:10,baselineFailures:200,candidateFailures:251}).blockPendingReview,true);
 assert.equal(pairedRegression({n:10000,worse:0,better:0,baselineFailures:1000,candidateFailures:1000}).absoluteTargetMet,false);
 assert.throws(()=>pairedRegression({n:100,worse:10,better:0,baselineFailures:5,candidateFailures:6}));
});

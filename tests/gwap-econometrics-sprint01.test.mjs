import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { baseline } from "../scripts/gwap-econometrics-baseline.mjs";
import { insolvencyPosterior } from "../scripts/gwap-econometrics-bayes.mjs";
const near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,`${x} != ${y}`);
test("uniform prior, analytic zero failures and symmetric posterior",()=>{
 const u=insolvencyPosterior(0,0);near(u.mean,0.5);near(u.credibleInterval95[0],0.025);near(u.credibleInterval95[1],0.975);near(u.probabilityAboveTarget,0.95);
 const z=insolvencyPosterior(0,10000);near(z.probabilityAboveTarget,Math.pow(0.95,10001));near(z.credibleInterval95[1],1-Math.pow(0.025,1/10001));
 const s=insolvencyPosterior(50,100,0.5);near(s.mean,0.5);near(s.probabilityAboveTarget,0.5);near(s.credibleInterval95[0]+s.credibleInterval95[1],1);
 for(const pair of [[-1,10],[11,10],[1.5,10],[1,100001]])assert.throws(()=>insolvencyPosterior(...pair),RangeError);
});
test("G1 exact 40,000 canonical engine paths reproduce pinned Phase C evidence",()=>{
 const prior=JSON.parse(readFileSync(new URL("../docs/operation-capital/evidence/phase-c-simulation.json",import.meta.url),"utf8"));
 const r=baseline({founders:10000,seed:20261129,days:30});
 assert.equal(r.cells.length,4);
 for(const c of r.cells){
  const p=prior.cells[`baseline|${c.supplier}|minimum|${c.strategy}`];
  assert.equal(c.insolvencies,Math.round(p.insolvencyEverBelow100Pct*100));
  assert.equal(c.firstProfit,Math.round(p.firstProfitWithin30DaysPct*100));
  assert.equal(c.depleted,Math.round(p.depletedEverPct*100));
  assert.ok(c.bayesian.credibleInterval95[0]<=c.bayesian.mean&&c.bayesian.mean<=c.bayesian.credibleInterval95[1]);
 }
 assert.equal(r.allCellsMeetTarget,false,"known supplier target miss must stay visible");
 assert.equal(r.releaseReady,false);
 console.log("GWAP_ECONOMETRICS_G1_EVIDENCE",JSON.stringify(r));
});

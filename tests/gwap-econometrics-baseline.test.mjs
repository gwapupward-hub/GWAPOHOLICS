import test from "node:test";
import assert from "node:assert/strict";
import { baseline } from "../scripts/gwap-econometrics-baseline.mjs";
test("paired canonical baseline is reproducible and never claims release readiness",()=>{
 const options={founders:12,days:2,seed:123};
 const a=baseline(options);assert.deepEqual(a,baseline(options));
 assert.equal(a.cells.length,4);assert.equal(a.releaseReady,false);
 assert.equal(a.permanentLockoutProof,"NOT_RUN");
 for(const c of a.cells){assert.equal(c.founders,12);assert.equal(c.rate,c.insolvencies/12);assert.equal(c.targetMet,c.rate<0.05);}
 assert.equal(a.phaseDMaxLevel,6);assert.equal(a.phaseDPlusIntroStoryMaxLevel,7);
});
test("rejects invalid parameters",()=>{for(const options of [{founders:0},{founders:100001},{seed:-1},{days:31},{days:NaN}])assert.throws(()=>baseline(options),RangeError);});

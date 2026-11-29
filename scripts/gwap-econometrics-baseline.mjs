// GwapEconometrics G1: offline synthetic baseline. No API, DB, awards, or policy changes.
import { runFounderPure } from "./simulate-phase-c-business.mjs";
import { policy } from "../server/v2/phase-c-economics.mjs";
import { levelFromXp, xpThreshold } from "../server/v2-xp-policy.mjs";
import { pathToFileURL } from "node:url";
import { insolvencyPosterior } from "./gwap-econometrics-bayes.mjs";
export function baseline({founders=10000,seed=20261129,days=30}={}) {
 if(!Number.isSafeInteger(founders)||founders<1||founders>100000||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||!Number.isSafeInteger(days)||days<1||days>30) throw new RangeError("Invalid simulation parameters");
 const cells=[];
 for(const supplier of ["scheduled","flexible"]) for(const strategy of ["conservative","adaptive"]){
  let insolvencies=0,firstProfit=0,depleted=0;
  for(let founder=0;founder<founders;founder++){
   const r=runFounderPure({seed,founder,regime:"baseline",supplier,capitalG:policy.entryCapitalG,strategy,days});
   if(r.belowRisk) insolvencies++;
   if(r.depleted) depleted++;
   if(r.firstProfitOperated!==null) firstProfit++;
   if(!Number.isSafeInteger(r.endBalance)||r.endBalance<0) throw new Error("capital invariant violated");
  }
  cells.push({supplier,strategy,founders,insolvencies,depleted,firstProfit,rate:insolvencies/founders,targetMet:insolvencies/founders<0.05,bayesian:insolvencyPosterior(insolvencies,founders)});
 }
 return {kind:"synthetic-not-telemetry",seed,days,entryCapitalG:policy.entryCapitalG,foundersPerCell:founders,cells,
  allCellsMeetTarget:cells.every(c=>c.targetMet),phaseDMaxXp:1075,phaseDMaxLevel:levelFromXp(1075),
  phaseDPlusIntroStoryMaxXp:1450,phaseDPlusIntroStoryMaxLevel:levelFromXp(1450),
  levelThresholds:Object.fromEntries([6,7,8,9,10].map(l=>[l,xpThreshold(l)])),
  permanentLockoutProof:"NOT_RUN",fullLifecycleCoverage:"NOT_RUN",releaseReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);
 if(args.length%2!==0||args.some((a,i)=>i%2===0&&!["--founders","--seed","--days"].includes(a))) throw new Error("Expected --founders N --seed N --days N");
 const opts=Object.fromEntries(args.filter((_,i)=>i%2===0).map((a,i)=>[a.slice(2),Number(args[2*i+1])]));
 if(opts.founders!==undefined&&opts.founders<10000) throw new Error("CLI requires >=10000 founders per cell");
 const result=baseline(opts);console.log(JSON.stringify(result,null,2));
 if(!result.allCellsMeetTarget) process.exitCode=2;
}

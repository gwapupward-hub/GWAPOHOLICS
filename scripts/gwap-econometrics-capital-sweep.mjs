// Offline sweep; uses actual Phase C engine and paired seed/founder/opportunity.
import { runFounderPure } from "./simulate-phase-c-business.mjs";
import { policy } from "../server/v2/phase-c-economics.mjs";
import { pairedRegression } from "./gwap-econometrics-paired-risk.mjs";
import { insolvencyPosterior } from "./gwap-econometrics-bayes.mjs";
import { pathToFileURL } from "node:url";
export const CAPITAL_GRID=Object.freeze([750,850,950,1050,1150,1250,1360]);
export function capitalSweep({founders=10000,seed=20261129,days=30,grid=CAPITAL_GRID}={}){
 if(!Number.isSafeInteger(founders)||founders<1||founders>100000||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||!Number.isSafeInteger(days)||days<1||days>30||!Array.isArray(grid)||grid[0]!==policy.entryCapitalG||new Set(grid).size!==grid.length||grid.some(c=>!Number.isSafeInteger(c)||c<policy.entryCapitalG||c>2500))throw new RangeError("invalid sweep parameters");
 const cells=[];
 for(const supplier of ["scheduled","flexible"])for(const strategy of ["conservative","adaptive"]){
  const baseline=new Uint8Array(founders);let baselineFailures=0;
  for(const capitalG of grid){
   let failures=0,worse=0,better=0,firstProfit=0;
   for(let founder=0;founder<founders;founder++){
    const r=runFounderPure({founder,seed,days,regime:"baseline",supplier,strategy,capitalG});
    const f=Number(r.belowRisk);failures+=f;firstProfit+=Number(r.firstProfitOperated!==null);
    if(!Number.isSafeInteger(r.endBalance)||r.endBalance<0||r.revenueG-r.costG!==r.netG)throw Error("economy invariant");
    if(capitalG===grid[0])baseline[founder]=f;else{worse+=Number(f===1&&baseline[founder]===0);better+=Number(f===0&&baseline[founder]===1);}
   }
   if(capitalG===grid[0])baselineFailures=failures;
   cells.push({supplier,strategy,capitalG,reserveG:capitalG-policy.setupCostG,founders,failures,firstProfit,rate:failures/founders,paired:pairedRegression({n:founders,worse,better,baselineFailures,candidateFailures:failures}),posterior:insolvencyPosterior(failures,founders)});
  }
 }
 return {kind:"synthetic-model-not-player-evidence",seed,days,grid,cells,policyChanged:false,releaseReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2);if(args.length>1)throw Error("usage: node script [founders]");const founders=args.length?Number(args[0]):10000;if(founders<10000)throw Error("full run requires >=10000 per cell");console.log(JSON.stringify(capitalSweep({founders}),null,2));
}

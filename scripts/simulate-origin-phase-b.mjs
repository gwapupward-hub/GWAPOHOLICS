import assert from 'node:assert/strict';
import {scoreRegimeQuest, REGIME_BOUNDS} from '../server/v2/origin-regime-policy.mjs';
const projection=process.argv.includes('--projection');
const {CASES}=await import(projection?'../evidence/extracted-engine.mjs':'../cases.mjs');
const {isShifted,chainResult}=await import(projection?'../evidence/extracted-engine.mjs':'../game-core.mjs');
const cases=CASES.filter(q=>Object.hasOwn(REGIME_BOUNDS,q.id)); assert.equal(cases.length,5);
const legacy={'streaming-pivot':[-430,580],'brand-backlash':[-400,550],'supply-shock':[-910,700],'founder-runway':[-890,730],'inflation-trap':[-960,640]};
const old=(id,raw)=>{const [lo,hi]=legacy[id];return Math.floor((1000*(Math.max(lo,Math.min(hi,raw))-lo)+hi-lo)/(2*(hi-lo)))};
let enumerated=0,replicateChecks=0;
const rows=cases.map(q=>{
  const paths=q.stages.reduce((p,s)=>p.flatMap(x=>s.options.map(o=>[...x,o.id])),[[]]);assert.equal(paths.length,81);
  const regimes=[false,true].map(shifted=>{
    const seeds=[];for(let s=0;seeds.length<16;s++){if(isShifted(q,s)===shifted)seeds.push(s);if(s>100000)throw Error('seed search exhausted')}
    const raw=paths.map(p=>chainResult(q,p,seeds[0]).delta);enumerated+=raw.length;
    for(const seed of seeds.slice(1))for(let i=0;i<paths.length;i++){assert.equal(chainResult(q,paths[i],seed).delta,raw[i]);replicateChecks++}
    const min=Math.min(...raw),max=Math.max(...raw);assert.deepEqual({min,max},REGIME_BOUNDS[q.id][shifted?'shifted':'unshifted']);
    const normalized=raw.map(x=>scoreRegimeQuest(q.id,x,shifted));assert.equal(Math.min(...normalized),0);assert.equal(Math.max(...normalized),500);
    const order=raw.map((_,i)=>i).sort((a,b)=>raw[a]-raw[b]);for(let i=1;i<81;i++)assert.ok(normalized[order[i]]>=normalized[order[i-1]]);
    return {raw,normalized,draft:raw.map(x=>old(q.id,x)),min,max,medianIndex:order[40],worstIndex:order[0],bestIndex:order[80]};
  });
  const {min,max,shiftWhen,threshold}=q.driver;let count=0;for(let v=min;v<=max;v++)if(shiftWhen==='below'?v<threshold:v>=threshold)count++;
  const p=count/(max-min+1);let blind=0;for(let i=1;i<81;i++)if((1-p)*regimes[0].raw[i]+p*regimes[1].raw[i]>(1-p)*regimes[0].raw[blind]+p*regimes[1].raw[blind])blind=i;
  return {q,regimes,blind};
});assert.equal(enumerated,810);
// 200k paired full runs per strategy, using identical seeds and paths for both scoring versions.
// A single xorshift stream provides shared actual engine seeds and random paths; no real user data.
let rng=123456789;function next(){rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return rng>>>0}
const N=200000,strategies=['worst','median','oracle','blind','random'];
const samples=Object.fromEntries(strategies.map(k=>[k,{draft:new Uint16Array(N),normalized:new Uint16Array(N)}]));
for(let i=0;i<N;i++){
  const seed=next();for(const {q,regimes,blind} of rows){const r=regimes[Number(isShifted(q,seed))];const picks={worst:r.worstIndex,median:r.medianIndex,oracle:r.bestIndex,blind,random:Math.floor(next()/4294967296*81)};
    for(const k of strategies){samples[k].draft[i]+=r.draft[picks[k]];samples[k].normalized[i]+=r.normalized[picks[k]];}
  }
}
function summarize(a){const hist=new Uint32Array(2501);let sum=0,afford=0,perfect=0;for(const x of a){assert.ok(x<=2500);hist[x]++;sum+=x;afford+=x>=750;perfect+=x===2500}
const pct=p=>{let c=0;for(let i=0;i<2501;i++){c+=hist[i];if(c>=Math.ceil(p*N))return i}};
const bestOf=k=>{let c=0,previous=0,e=0;for(let i=0;i<2501;i++){c+=hist[i];const f=(c/N)**k;e+=i*(f-previous);previous=f;}return +e.toFixed(2)};
return {min:pct(1/N),p10:pct(.1),p50:pct(.5),p90:pct(.9),max:pct(1),mean:+(sum/N).toFixed(2),affordablePct:+(100*afford/N).toFixed(3),perfectPct:+(100*perfect/N).toFixed(3),expectedBestOf:Object.fromEntries([1,3,10,25].map(k=>[k,bestOf(k)]))};}
console.log(JSON.stringify({baseline:'3e6fc4ce70830c280780c414e2d58a87b61ccec1',mode:projection?'source-derived projection; not full checkout':'actual checkout engine',seed:123456789,pairedRunsPerStrategy:N,enumerated,replicateChecks,bounds:Object.fromEntries(rows.map(({q,regimes})=>[q.id,regimes.map(({min,max})=>({min,max}))])),strategies:Object.fromEntries(strategies.map(k=>[k,{draft:summarize(samples[k].draft),normalized:summarize(samples[k].normalized)}]))},null,2));

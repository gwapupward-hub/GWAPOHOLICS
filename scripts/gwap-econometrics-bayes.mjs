// GwapEconometrics: uniform-prior Beta-Binomial posterior, independent cells.
// Uses integer-shape beta/binomial identity; no RNG, dependencies, or player data.
function validate(f,n){
 if(!Number.isSafeInteger(n)||n<0||n>100000||!Number.isSafeInteger(f)||f<0||f>n) throw new RangeError("Invalid cell counts");
}
// log-sum-exp recurrence avoids underflow for the tails, including zero failures.
function binomialLower(n,k,p){
 if(p===0)return 1;if(p===1)return k===n?1:0;
 const lp=Math.log(p),lq=Math.log1p(-p);
 let term=n*lq,max=term,sum=1;
 for(let j=1;j<=k;j++){
  term+=Math.log(n-j+1)-Math.log(j)+lp-lq;
  if(term>max){sum=sum*Math.exp(max-term)+1;max=term;}else sum+=Math.exp(term-max);
 }
 return Math.min(1,Math.exp(max+Math.log(sum)));
}
// For Beta(a,b), P(P>x) = P(Bin(a+b-1,x) <= a-1).
function upper(a,b,x){return binomialLower(a+b-1,a-1,x);}
function lower(a,b,x){return upper(b,a,1-x);}
function quantile(a,b,q){
 let lo=0,hi=1;
 for(let i=0;i<42;i++){const m=(lo+hi)/2;if(lower(a,b,m)<q)lo=m;else hi=m;}
 return (lo+hi)/2;
}
export function insolvencyPosterior(failures,founders,target=0.05){
 validate(failures,founders);
 if(!Number.isFinite(target)||target<=0||target>=1)throw new RangeError("Invalid target");
 const a=1+failures,b=1+founders-failures;
 return {prior:{alpha:1,beta:1},posterior:{alpha:a,beta:b},mean:a/(a+b),credibleInterval95:[quantile(a,b,0.025),quantile(a,b,0.975)],target,probabilityAboveTarget:upper(a,b,target)};
}

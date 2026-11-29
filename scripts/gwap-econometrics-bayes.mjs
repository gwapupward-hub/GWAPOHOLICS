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

// ---------------------------------------------------------------------------------------------------------------
// G4: a second, independent algorithm for ANY positive prior (Jeffreys, weakly informative), used for prior
// sensitivity and to cross-check the integer-shape identity above. Regularised incomplete beta by Lentz's continued
// fraction (Numerical Recipes betacf) with a Lanczos log-gamma. Validated against pinned SciPy values in the tests.
const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function logGamma(z) {
  if (!(z > 0)) throw new RangeError("logGamma needs z > 0");
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1; let x = LANCZOS[0]; for (let i = 1; i < 9; i++) x += LANCZOS[i] / (z + i);
  const t = z + 7.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
function continuedFraction(a, b, x) {
  const TINY = 1e-300, EPS = 1e-16; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < TINY) d = TINY; d = 1 / d; let h = d;
  for (let m = 1; m <= 20000; m++) {
    const m2 = 2 * m; let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY; d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY; c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < EPS) return h;
  }
  throw new Error("incomplete beta did not converge");
}
/** I_x(a, b): the Beta(a, b) CDF at x. */
export function betaCdf(a, b, x) {
  if (!(a > 0) || !(b > 0) || !(x >= 0 && x <= 1)) throw new RangeError("Invalid Beta CDF arguments");
  if (x === 0 || x === 1) return x;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2) ? (front * continuedFraction(a, b, x)) / a : 1 - (front * continuedFraction(b, a, 1 - x)) / b;
}
/** 1 - I_x(a, b), computed on the far side so tiny upper tails do not cancel to zero. */
export function betaSf(a, b, x) { return x === 0 ? 1 : x === 1 ? 0 : betaCdf(b, a, 1 - x); }
export function betaQuantile(a, b, p) {
  if (!(p >= 0 && p <= 1)) throw new RangeError("Invalid probability");
  let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (betaCdf(a, b, m) < p) lo = m; else hi = m; } return (lo + hi) / 2;
}
export const PRIORS = Object.freeze({ uniform: Object.freeze({ alpha: 1, beta: 1 }), jeffreys: Object.freeze({ alpha: 0.5, beta: 0.5 }), "target-centred-weak": Object.freeze({ alpha: 1, beta: 19 }) });
/** Posterior for one independent cell under a named or explicit prior. Synthetic cells describe model uncertainty only. */
export function betaPosterior(failures, founders, { prior = "uniform", target = 0.05, review = 0.08 } = {}) {
  validate(failures, founders);
  const p0 = typeof prior === "string" ? PRIORS[prior] : prior;
  if (!p0 || !(p0.alpha > 0) || !(p0.beta > 0)) throw new RangeError("Invalid prior");
  const a = p0.alpha + failures, b = p0.beta + founders - failures;
  return { prior: { ...p0, name: typeof prior === "string" ? prior : "custom" }, posterior: { alpha: a, beta: b }, mean: a / (a + b),
    credibleInterval95: [betaQuantile(a, b, 0.025), betaQuantile(a, b, 0.975)], target, probabilityAboveTarget: betaSf(a, b, target), probabilityAboveReview: betaSf(a, b, review) };
}

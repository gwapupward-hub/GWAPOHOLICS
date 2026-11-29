// Offline paired comparison; normal interval is descriptive; sparse discordance requires separate review.
export function pairedRegression({n,worse,better,baselineFailures,candidateFailures}){
 if(![n,worse,better,baselineFailures,candidateFailures].every(Number.isSafeInteger)||n<1||[worse,better,baselineFailures,candidateFailures].some(x=>x<0||x>n)||worse+better>n||worse>candidateFailures||better>baselineFailures||candidateFailures-baselineFailures!==worse-better||baselineFailures-better>n-worse-better)throw new RangeError("invalid paired counts");
 const delta=(worse-better)/n,variance=Math.max(0,(worse+better)/n-delta*delta),se=n>1?Math.sqrt(variance/(n-1)):null;
 return {n,worse,better,baselineFailures,candidateFailures,delta,interval95:se!==null&&worse+better>=30?[Math.max(-1,delta-1.96*se),Math.min(1,delta+1.96*se)]:null,blockPendingReview:delta>0.005,absoluteTargetMet:candidateFailures/n<0.05};
}

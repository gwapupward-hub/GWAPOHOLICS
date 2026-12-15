import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHmac} from 'node:crypto';
import {readBetaAccess,BetaConfigurationError} from '../server/beta-access.mjs';
import {handleFounder} from '../server/v2/http.mjs';
import {loadV2Config} from '../server/v2/config.mjs';
import {baseEnv} from './support/founder-suite.mjs';
import {handleSession,handleGame} from '../server/http.mjs';
import {createGame} from '../game-core.mjs';

const NOW=1800000000000,BOT='TEST_BETA_TOKEN_1234567890',SECRET='s'.repeat(48);
function signedLaunch(id){
 const q=new URLSearchParams({user:JSON.stringify({id,first_name:'Beta'}),auth_date:String(Math.floor(NOW/1000)),query_id:'synthetic'});
 const data=[...q.entries()].map(([key,value])=>key+'='+value).sort().join('\n');
 const secret=createHmac('sha256','WebAppData').update(BOT).digest();
 q.set('hash',createHmac('sha256',secret).update(data).digest('hex'));
 return q.toString();
}
function request(method,body,headers={}){
 return Object.assign(Readable.from(body==null?[]:[Buffer.from(JSON.stringify(body))]),{
   method,headers:{host:'beta.example.test',origin:'https://beta.example.test','x-gwap-request':'1',
   'content-type':'application/json',...headers}
 });
}
function response(){
 const headers={};
 return {statusCode:200,body:'',setHeader(k,v){headers[k.toLowerCase()]=v},getHeader(k){return headers[k.toLowerCase()]},
   end(x=''){this.body=x}};
}
// EA-02F/G: reconciled from draft PR #45. On main admission is opt-in (GWAP_BETA_MODE unset = unchanged behaviour); once
// set, every surface is restricted and any misconfiguration fails closed. The founder API is now covered too.
test('beta config is off when unset, and fails closed for any other mode or a bad list',()=>{
 assert.equal(readBetaAccess({}),null);
 assert.equal(readBetaAccess({GWAP_BETA_MODE:''}),null);
 for(const env of [{GWAP_BETA_MODE:'public',GWAP_BETA_ALLOWED_IDS:'1001'},{GWAP_BETA_MODE:'Restricted',GWAP_BETA_ALLOWED_IDS:'1001'},
   {GWAP_BETA_MODE:'restricted'}, {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:''},
   {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:'1001,1001'},
   {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:'0,1001'},
   {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:'1001,abc'},
   {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:'9223372036854775808'},
   {GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:Array.from({length:16},(_,i)=>String(i+1)).join(',')}
 ]) assert.throws(()=>readBetaAccess(env),BetaConfigurationError);
 assert.deepEqual([...readBetaAccess({GWAP_BETA_MODE:'restricted',GWAP_BETA_ALLOWED_IDS:'1001, 1002'})],['1001','1002']);
});
test('allowlist permits signed invited identity only',async()=>{
 const allowed=new Set(['1234567']);
 const out=response();
 await handleSession(request('POST',{initData:signedLaunch(1234567)}),out,{botToken:BOT,sessionSecret:SECRET,betaAllowedUserIds:allowed,now:NOW});
 assert.equal(out.statusCode,200);
 assert.match(out.getHeader('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.doesNotMatch(out.body,/1234567/);
 const denied=response();
 await handleSession(request('POST',{initData:signedLaunch(7654321)}),denied,{botToken:BOT,sessionSecret:SECRET,betaAllowedUserIds:allowed,now:NOW});
 assert.equal(denied.statusCode,403);
 assert.deepEqual(JSON.parse(denied.body),{error:'beta_invite_required'});
 assert.equal(denied.getHeader('set-cookie'),undefined);
 assert.doesNotMatch(denied.body,/7654321/);
});
test('previously signed session cannot read or mutate beta game if not on current list',async()=>{
 const accepted=response();
 await handleSession(request('POST',{initData:signedLaunch(7654321)}),accepted,{botToken:BOT,sessionSecret:SECRET,now:NOW});
 assert.equal(accepted.statusCode,200);
 const cookie=accepted.getHeader('set-cookie').split(';')[0];
 let transactions=0;
 const store={transaction(){transactions++;return Promise.resolve({})}};
 const blockedRead=response();
 await handleGame(request('GET',null,{cookie}),blockedRead,{sessionSecret:SECRET,store,betaAllowedUserIds:new Set(['1234567']),now:NOW});
 assert.equal(blockedRead.statusCode,403);
 const blockedWrite=response();
 await handleGame(request('POST',{command:'start',caseId:'streaming-pivot',requestId:'x'},{cookie}),blockedWrite,{sessionSecret:SECRET,store,betaAllowedUserIds:new Set(['1234567']),now:NOW});
 assert.equal(blockedWrite.statusCode,403);
 assert.equal(transactions,0);
});
test('invited session can access authoritative snapshot',async()=>{
 const invited=response();
 await handleSession(request('POST',{initData:signedLaunch(1234567)}),invited,{botToken:BOT,sessionSecret:SECRET,betaAllowedUserIds:new Set(['1234567']),now:NOW});
 const cookie=invited.getHeader('set-cookie').split(';')[0];
 const game=createGame(NOW,123);
 const store={transaction(_uid,fn){return fn({async getGame(){return game}})}};
 const snap=response();
 await handleGame(request('GET',null,{cookie}),snap,{sessionSecret:SECRET,store,betaAllowedUserIds:new Set(['1234567']),now:NOW});
 assert.equal(snap.statusCode,200);
 assert.equal(JSON.parse(snap.body).state.balance,1000);
});
test('the founder API (missing from PR #45) refuses uninvited sessions before any database access',async()=>{
 const config=loadV2Config(baseEnv);
 const accepted=response();
 await handleSession(request('POST',{initData:signedLaunch(7654321)}),accepted,{botToken:BOT,sessionSecret:SECRET,now:NOW});
 const cookie=accepted.getHeader('set-cookie').split(';')[0];
 let transactions=0;
 const store={transaction(){transactions++;return Promise.resolve({})}};
 for(const req of [request('GET',null,{cookie}),request('POST',{command:'origin_start_run',requestId:'beta-1'},{cookie})]){
  const out=response();
  await handleFounder(req,out,{config,sessionSecret:SECRET,store,betaAllowedUserIds:new Set(['1234567']),now:NOW});
  assert.equal(out.statusCode,403);
  assert.deepEqual(JSON.parse(out.body),{error:'beta_invite_required'});
  assert.doesNotMatch(out.body,/7654321/);
 }
 assert.equal(transactions,0);
 // Admission off (null) leaves the founder API exactly as before: the signed session reaches the store.
 const open=response();
 await handleFounder(request('GET',null,{cookie}),open,{config,sessionSecret:SECRET,store:{transaction:async()=>{transactions++;return {contract:1}}},betaAllowedUserIds:null,now:NOW});
 assert.equal(transactions,1);
});
test('every API entry point reads the beta configuration and fails closed on a bad one',async()=>{
 const {readFile}=await import('node:fs/promises');
 for(const f of ['api/session.js','api/game.js','api/v2/founder.js']){
  const src=await readFile(new URL('../'+f,import.meta.url),'utf8');
  assert.match(src,/readBetaAccess\(process\.env\)\}catch\{betaUnavailable\(res\);return\}/,f);
  assert.match(src,/betaAllowedUserIds\}\)/,f);
 }
});

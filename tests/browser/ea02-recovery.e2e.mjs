import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../../game-core.mjs';
import {publicGameView} from '../../server/game-service.mjs';
import {executeFounderCommand} from '../../server/v2/founder-service.mjs';
import {runFounderRequest} from '../../server/v2/http.mjs';
import {_answerKey} from '../../server/v2/recovery-assessment-candidate.mjs';
import {createMemoryFounderStore} from '../support/memory-founder-store.mjs';
import {createMemoryRecoveryStore} from '../support/memory-recovery-store.mjs';
import {harness} from '../support/origin-play.mjs';
import {pickerForScore,rollsFor} from '../support/phase-c-suite.mjs';
import {seedWithRegimes} from '../support/phase-b-suite.mjs';
import {RECOVERY_ENV,config} from '../support/ea02-recovery-suite.mjs';
import {ENGINES,launch} from './engines.mjs';

// EA-02B: the recovery candidate in a real browser (Chromium locally, Chromium and WebKit in CI). Distress comes from real
// market operations; the page then takes a server-scored lesson, claims the Comeback and shows the new balance. The server
// side is the REAL founder controller logic (runFounderRequest) on the in-memory stores behind route mocks. Test-only.
const BASE='http://127.0.0.1:4173/';
const H=3600000,MIN=60000,SEED=seedWithRegimes([true,false,true,false,true]);
let uidCounter=6900000000;

function mockTelegram(){
 window.Telegram={WebApp:{
  initData:'test-signed-launch-validated-by-mocked-server',initDataUnsafe:{user:{first_name:'Ada'}},
  ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},onEvent(){},
  BackButton:{onClick(){},show(){},hide(){}},HapticFeedback:{impactOccurred(){},notificationOccurred(){}}
 }};
}
async function distressed(){
 const store=createMemoryFounderStore({commandBudget:{limit:100000,windowSeconds:60}});
 const recoveryStore=createMemoryRecoveryStore(store);
 const UID=String(++uidCounter);
 const h=harness({store,config,telegramUserId:UID,seed:SEED,startAt:1_800_000_000_000});
 await h.playRun(pickerForScore(750));await h.send('enter_hub');
 let now=h.now+MIN;
 const play=(command,extra)=>executeFounderCommand({store,config,telegramUserId:UID,command,requestId:crypto.randomUUID(),now,levelProvider:async()=>5,...extra});
 await play('business_open',{businessTypeId:'online-fashion-shop',templateVersion:2,choiceId:'scheduled'});
 for(const plan of ['aggressive','balanced','conservative']){
  now+=MIN;
  await play('market_commit',{policyVersion:2,marketRolls:()=>rollsFor('weak','weak')});
  const f=await play('snapshot',{});
  await play('market_resolve',{choiceId:plan,opportunityNumber:f.hub.market.opportunity.number,policyVersion:2});
  now+=12*H;
 }
 return {store,recoveryStore,UID,now};
}
async function open(engine,viewport={width:320,height:640}){
 const s=await distressed();
 const browser=await launch(engine);
 const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
 await context.addInitScript(mockTelegram);
 const server={clock:s.now,posts:[]};
 await context.route('**/api/session',r=>r.fulfill({status:200,contentType:'application/json',body:'{"authenticated":true}'}));
 await context.route('**/api/game',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:publicGameView(createGame(server.clock,12345),server.clock)})}));
 await context.route('**/api/v2/founder',async route=>{
  const req=route.request();let input={command:'snapshot'};
  if(req.method()==='POST'){input=JSON.parse(req.postData());server.posts.push(input)}
  server.clock+=MIN;
  try{
   const body=await runFounderRequest({config,store:s.store,recoveryStore:s.recoveryStore,env:RECOVERY_ENV,telegramUserId:s.UID,input,now:server.clock,levelProvider:async()=>5});
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  }catch(e){
   await route.fulfill({status:e.status??503,contentType:'application/json',body:JSON.stringify({error:e.code||'founder_service_unavailable'})});
  }
 });
 const page=await context.newPage();
 await page.route('https://telegram.org/js/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:'/* mocked */'}));
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(String(e)));
 await page.goto(BASE,{waitUntil:'domcontentloaded'});
 return {browser,page,server,s,pageErrors};
}
const text=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ');
async function noHorizontalScroll(page){
 const w=await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
 assert.ok(w[0]<=w[1]+1,`horizontal overflow ${w[0]} > ${w[1]}`);
}

for(const engine of ENGINES){
 test(`[${engine.name}] EA-02B recovery: a distressed founder passes a lesson, claims a Comeback and can operate again`,async()=>{
  const {browser,page,server,s,pageErrors}=await open(engine);
  try{
   await page.locator('.bottomnav [data-view="founder"]').tap();
   await page.locator('#fh-recovery').waitFor();
   const panel=await text(page,'#fh-recovery');
   assert.match(panel,/Rebuild your working capital/);assert.match(panel,/Cash 91 G/);
   assert.match(panel,/Recovery never gives XP, and it never sells or takes anything you own/);
   assert.match(panel,/Comeback used: 0 of 2 · 0 of 500 G/);
   assert.match(panel,/Sponsored · Opens after both Comeback grants are used/);
   await noHorizontalScroll(page);

   await page.getByRole('button',{name:/start the comeback lesson/i}).tap();
   await page.locator('.fh-recovery-lesson').waitFor();
   assert.equal(await page.locator('.fh-recovery-lesson fieldset').count(),10);
   const body=JSON.stringify(server.posts.at(-1));
   assert.deepEqual(Object.keys(server.posts.at(-1)).sort(),['command','kind','requestId']);
   assert.ok(!/balance|score|credit/i.test(body),'the client sends no balance, score or credit');
   // Answer from the server's own key (test-only): the page itself never receives it.
   const attemptId=await page.locator('.fh-recovery-lesson').getAttribute('data-attempt');
   const issued=s.store.db.recovery.assessments.find(a=>a.assessmentId===attemptId).questions;
   for(const [questionId,letter] of Object.entries(_answerKey(issued))){
    await page.locator(`input[name="rq-${questionId}"][value="${letter}"]`).check();
   }
   await noHorizontalScroll(page);
   await page.getByRole('button',{name:/submit answers/i}).tap();
   await page.getByRole('button',{name:/claim comeback/i}).waitFor();
   assert.match(await text(page,'#fh-recovery'),/Comeback lesson passed at 100%/);
   const submitted=server.posts.at(-1);
   assert.deepEqual(Object.keys(submitted).sort(),['answers','attemptId','command','requestId']);
   assert.ok(Object.values(submitted.answers).every(v=>/^[a-d]$/.test(v)),'only letter answers leave the page');

   await page.getByRole('button',{name:/claim comeback/i}).tap();
   await page.waitForFunction(()=>/250\s*G/.test(document.querySelector('.fh-stats')?.innerText||''));
   assert.equal(await page.locator('#fh-recovery').count(),1);
   assert.match(await text(page,'#fh-recovery'),/Comeback used: 1 of 2 · 159 of 500 G/);
   assert.equal(await page.locator('[data-action="fh-recovery-start"]').count(),0,'not distressed any more: no new lesson is offered');
   // Back to operating: the market panel offers the next forecast again.
   await page.getByRole('button',{name:/see the next market forecast/i}).waitFor();
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });
}

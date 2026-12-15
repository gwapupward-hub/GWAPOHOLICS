import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../../game-core.mjs';
import {publicGameView} from '../../server/game-service.mjs';
import {executeFounderCommand,FounderError} from '../../server/v2/founder-service.mjs';
import {createMemoryFounderStore} from '../support/memory-founder-store.mjs';
import {harness} from '../support/origin-play.mjs';
import {phaseCConfig,pickerForScore,rollsFor} from '../support/phase-c-suite.mjs';
import {seedWithRegimes} from '../support/phase-b-suite.mjs';
import {ea03Config} from '../support/ea03-suite.mjs';
import {ENGINES,launch} from './engines.mjs';

// EA-03 in a real browser (Chromium locally, Chromium and WebKit in CI): the FD-02 supplier-risk disclosure before the
// opening choice, and the FD-07 capacity expansion for a healthy owner. The server side is the REAL founder service on
// the in-memory store behind route mocks, with the test-only expansion configuration. Nothing here is deployed.
const BASE='http://127.0.0.1:4173/';
const H=3600000,MIN=60000,SEED=seedWithRegimes([true,false,true,false,true]);
let uidCounter=6950000000;

function mockTelegram(){
 window.Telegram={WebApp:{
  initData:'test-signed-launch-validated-by-mocked-server',initDataUnsafe:{user:{first_name:'Ada'}},
  ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},onEvent(){},
  BackButton:{onClick(){},show(){},hide(){}},HapticFeedback:{impactOccurred(){},notificationOccurred(){}}
 }};
}
async function founder({operate}){
 const store=createMemoryFounderStore({commandBudget:{limit:100000,windowSeconds:60}});
 const UID=String(++uidCounter);
 const h=harness({store,config:phaseCConfig,telegramUserId:UID,seed:SEED,startAt:1_800_000_000_000});
 await h.playRun(pickerForScore(1000));await h.send('enter_hub');
 let now=h.now+MIN;
 const play=(command,extra)=>executeFounderCommand({store,config:ea03Config,telegramUserId:UID,command,requestId:crypto.randomUUID(),now,levelProvider:async()=>6,...extra});
 if(operate){
  await play('business_open',{businessTypeId:'online-fashion-shop',templateVersion:2,choiceId:'scheduled'});
  for(let i=0;i<5;i++){                                         // five aggressive cycles in strong markets: +110 G each
   const c=await play('market_commit',{policyVersion:2,marketRolls:()=>rollsFor('strong','strong')});
   await play('market_resolve',{choiceId:'aggressive',opportunityNumber:c.hub.market.opportunity.number,policyVersion:2});
   now+=25*H;
  }
 }
 return {store,UID,now};
}
async function open(engine,opts){
 const s=await founder(opts);
 const browser=await launch(engine);
 const context=await browser.newContext({viewport:{width:320,height:640},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
 await context.addInitScript(mockTelegram);
 const server={clock:s.now,posts:[]};
 await context.route('**/api/session',r=>r.fulfill({status:200,contentType:'application/json',body:'{"authenticated":true}'}));
 await context.route('**/api/game',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:publicGameView(createGame(server.clock,12345),server.clock)})}));
 await context.route('**/api/v2/founder',async route=>{
  const req=route.request();let input={command:'snapshot'};
  if(req.method()==='POST'){input=JSON.parse(req.postData());server.posts.push(input)}
  server.clock+=MIN;
  try{
   const founder=await executeFounderCommand({store:s.store,config:ea03Config,telegramUserId:s.UID,now:server.clock,levelProvider:async()=>6,...input});
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({founder})});
  }catch(e){
   await route.fulfill({status:e instanceof FounderError?e.status:503,contentType:'application/json',body:JSON.stringify({error:e.code||'founder_service_unavailable'})});
  }
 });
 const page=await context.newPage();
 await page.route('https://telegram.org/js/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:'/* mocked */'}));
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(String(e)));
 await page.goto(BASE,{waitUntil:'domcontentloaded'});
 return {browser,page,server,pageErrors};
}
const text=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ');
async function noHorizontalScroll(page){
 const w=await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
 assert.ok(w[0]<=w[1]+1,`horizontal overflow ${w[0]} > ${w[1]}`);
}

for(const engine of ENGINES){
 test(`[${engine.name}] EA-03 FD-02: verified weak-market downside for both suppliers is shown before the opening choice`,async()=>{
  const {browser,page,pageErrors}=await open(engine,{operate:false});
  try{
   await page.locator('.bottomnav [data-view="founder"]').tap();
   await page.locator('#fh-offer').waitFor();
   await page.locator('#fh-offer summary').tap();
   await page.locator('#fh-supplier-risk').waitFor();
   const risk=await text(page,'#fh-supplier-risk');
   assert.match(risk,/Recommended for new founders: Scheduled/);
   assert.match(risk,/Flexible can sell more in strong markets but sells less in weak ones/);
   assert.match(risk,/no cash value/);
   assert.equal(await page.locator('#fh-supplier-risk table[data-supplier]').count(),2,'both suppliers are disclosed; Flexible is not hidden');
   assert.match(await text(page,'#fh-supplier-risk table[data-supplier="scheduled"]'),/Conservative.*−12 G.*Balanced.*−54 G.*Aggressive.*−93 G/);
   assert.match(await text(page,'#fh-supplier-risk table[data-supplier="flexible"]'),/Conservative.*−34 G.*Balanced.*−78 G.*Aggressive.*−122 G/);
   assert.equal(await page.locator('input[name="supplier-choice"]:checked').count(),0,'nothing is pre-selected');
   await noHorizontalScroll(page);
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });

 test(`[${engine.name}] EA-03 FD-07: a healthy owner expands capacity once, paying 300 G for +4 units and no XP`,async()=>{
  const {browser,page,server,pageErrors}=await open(engine,{operate:true});
  try{
   await page.locator('.bottomnav [data-view="founder"]').tap();
   await page.locator('#fh-expansion').waitFor();
   const panel=await text(page,'#fh-expansion');
   assert.match(panel,/Capacity now: 10 units\. One upgrade: pay 300 G for \+4 units\. It earns no XP/);
   assert.match(panel,/cycles 5 of 5 · net profit 550 of 100 G/);
   await noHorizontalScroll(page);
   await page.getByRole('button',{name:/expand capacity/i}).tap();
   await page.waitForFunction(()=>/Capacity now: 14 units/.test(document.querySelector('#fh-expansion')?.innerText||''));
   assert.match(await text(page,'.fh-stats'),/750\s*G/);
   assert.match(await text(page,'#fh-expansion'),/Capacity is already expanded/);
   assert.equal(await page.locator('[data-action="fh-capacity-upgrade"]').count(),0);
   const sent=server.posts.find(p=>p.command==='capacity_upgrade');
   assert.deepEqual(Object.keys(sent).sort(),['choiceId','command','policyVersion','requestId']);
   assert.ok(!/balance|cost|capacity"/i.test(JSON.stringify(sent)),'the client sends no balance, cost or capacity');
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../../game-core.mjs';
import {publicGameView} from '../../server/game-service.mjs';
import {executeFounderCommand,FounderError} from '../../server/v2/founder-service.mjs';
import {createMemoryFounderStore} from '../support/memory-founder-store.mjs';
import {QUEST_IDS,bestPath,harness} from '../support/origin-play.mjs';
import {phaseCConfig,rollsFor} from '../support/phase-c-suite.mjs';
import {phaseDConfig} from '../support/phase-d-suite.mjs';
import {seedWithRegimes} from '../support/phase-b-suite.mjs';
import {ENGINES,launch} from './engines.mjs';

// Operation Capital Phase D: the authoritative XP journal in the real Origin experience and Founder Hub, end to end in a
// real browser (Chromium and WebKit in CI). The server side is the REAL founder service + in-memory store behind route
// mocks, with scripted entropy and NO level provider: the journal is the only level source. Test-only; nothing is deployed.
const BASE='http://127.0.0.1:4173/';
const UID='6300000001',H=3600000,SEED=seedWithRegimes([true,false,true,false,true]);

function mockTelegram(){
 window.Telegram={WebApp:{
  initData:'test-signed-launch-validated-by-mocked-server',initDataUnsafe:{user:{first_name:'Ada'}},
  ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},onEvent(){},
  BackButton:{onClick(){},show(){},hide(){}},HapticFeedback:{impactOccurred(){},notificationOccurred(){}}
 }};
}
async function open(engine,{config=phaseDConfig,graduate=false,viewport={width:320,height:640}}={}){
 const browser=await launch(engine);
 const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
 await context.addInitScript(mockTelegram);
 const store=createMemoryFounderStore({commandBudget:{limit:100000,windowSeconds:60}});
 let start=1_800_000_000_000;
 if(graduate){
  const g=harness({store,config,telegramUserId:UID,seed:SEED,startAt:start});
  await g.playRun(bestPath);await g.send('enter_hub');start=g.now+100*H;
 }
 const server={clock:start,rolls:[],bodies:[]};
 await context.route('**/api/session',r=>r.fulfill({status:200,contentType:'application/json',body:'{"authenticated":true}'}));
 await context.route('**/api/game',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:publicGameView(createGame(server.clock,12345),server.clock)})}));
 await context.route('**/api/v2/founder',async route=>{
  const req=route.request();let input={command:'snapshot'};
  if(req.method()==='POST')input=JSON.parse(req.postData());
  try{
   const founder=await executeFounderCommand({store,config,telegramUserId:UID,now:(server.clock+=1000),newSeed:()=>SEED,marketRolls:()=>server.rolls.shift(),...input});
   const body=JSON.stringify({founder});server.bodies.push(body);
   await route.fulfill({status:200,contentType:'application/json',body});
  }catch(e){
   await route.fulfill({status:e instanceof FounderError?e.status:503,contentType:'application/json',body:JSON.stringify({error:e.code||'founder_service_unavailable'})});
  }
 });
 const page=await context.newPage();
 await page.route('https://telegram.org/js/**',r=>r.fulfill({status:200,contentType:'application/javascript',body:'/* mocked */'}));
 const pageErrors=[];page.on('pageerror',e=>pageErrors.push(String(e)));
 await page.goto(BASE,{waitUntil:'domcontentloaded'});
 return {browser,context,page,store,server,pageErrors};
}
const press=loc=>loc.tap();
async function openFounderTab(page){await press(page.locator('.bottomnav [data-view="founder"]'))}
async function noHorizontalScroll(page){
 const w=await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
 assert.ok(w[0]<=w[1]+1,`horizontal overflow ${w[0]} > ${w[1]}`);
}
async function playQuest(page,caseId,path,{last=false}={}){
 await press(page.locator(`[data-action="fh-open-quest"][data-case="${caseId}"]`).first());
 await page.locator('.story-stage.phase-intro').waitFor();
 await press(page.locator('[data-action="og-decide"]'));
 for(let i=0;i<path.length;i++){
  await page.locator('.story-stage.phase-decision').waitFor();
  await press(page.locator(`[data-action="og-choose"][data-choice="${path[i]}"]`));
  if(i<path.length-1){await page.locator('.story-stage.phase-consequence').waitFor();await press(page.locator('[data-action="og-next"]'))}
 }
 await page.locator('.story-stage.phase-result').waitFor();
 const panel=(await page.locator('.story-stage.phase-result .stage-panel').innerText()).replace(/\s+/g,' ');
 if(!last)await press(page.locator('[data-action="story-exit"]').first());
 return panel;
}
const text=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ');
async function accessible(page){
 const unnamed=await page.evaluate(()=>[...document.querySelectorAll('button,a[href],[role="progressbar"]')].filter(el=>!((el.textContent||'').trim()||el.getAttribute('aria-label'))).map(el=>el.outerHTML.slice(0,160)));
 assert.deepEqual(unnamed,[],'every control has an accessible name');
}

for(const engine of ENGINES){
 const t=(name,fn)=>test(`[${engine.name}] Phase D ${name}`,fn);

 t('Origin experience: 0 XP, +75 per first quest, +400 on graduation, Level 5 at 775 XP, then the hub panel',async()=>{
  const {browser,page,store,server,pageErrors}=await open(engine,{viewport:{width:320,height:640}});
  try{
   await openFounderTab(page);
   assert.equal(await page.locator('.fh-xp-strip').count(),0,'a visitor who has not started has no progression to show');
   await noHorizontalScroll(page);
   await press(page.locator('[data-action="fh-start-run"]'));
   await page.locator('.fh-page .case-list-item').first().waitFor();
   assert.match(await text(page,'.fh-xp-strip'),/LEVEL 1 · BEGINNER · 0 XP/);
   await noHorizontalScroll(page);
   let result='';
   for(let i=0;i<QUEST_IDS.length;i++){
    result=await playQuest(page,QUEST_IDS[i],bestPath(QUEST_IDS[i],SEED),{last:i===QUEST_IDS.length-1});
    if(i<QUEST_IDS.length-1){
     assert.match(result,new RegExp(`FOUNDER XP \\+75 XP · ${75*(i+1)} TOTAL`),`quest ${i+1} reward`);
     await page.locator('.fh-page .case-list-item.done').nth(i).waitFor();
     assert.match(await text(page,'.fh-xp-strip'),new RegExp(`${75*(i+1)} XP`),'the run page shows the server total');
    }
   }
   assert.match(result,/\+75 XP/);assert.ok(!/TOTAL/.test(result),'the final quest panel shows only its own reward');
   assert.equal(store.db.xp.get(store.db.tgAccounts.get(UID)).length,6,'five quest awards and the graduation award, written server-side');
   await press(page.locator('[data-action="og-graduate"]'));
   await page.locator('[data-action="fh-enter-hub"]').waitFor();
   const grad=await text(page,'.story-stage .stage-panel');
   assert.match(grad,/FOUNDER XP · LEVEL 5 · FOUNDER \+400 XP · 775 TOTAL/);
   await press(page.locator('[data-action="fh-enter-hub"]'));

   await page.locator('.fh-progress').waitFor();
   const panel=await text(page,'.fh-progress');
   assert.match(panel,/FOUNDER PROGRESSION LEVEL 5 · FOUNDER/);assert.match(panel,/LEVEL 5 RANK Founder TOTAL XP 775/);
   assert.match(panel,/225 XP to Level 6 \(1,000 XP\)/);assert.match(panel,/BUSINESS ELIGIBILITY READY/);
   assert.match(panel,/Reach founder Level 5 You are Level 5\. MET/);assert.match(panel,/Hold 750 G in cash/);
   assert.match(panel,/Business expansion Not available in this build\. LOCKED/);
   assert.equal(await page.locator('.fh-progress [role="progressbar"]').getAttribute('aria-valuenow'),'25');
   assert.equal(await page.locator('.fh-progress [role="progressbar"]').getAttribute('aria-label'),'Progress to Level 6');
   assert.equal(await page.locator('.fh-progress .fh-accomplish li.is-earned').count()-await page.locator('.fh-progress .fh-req li.is-earned').count(),6,'six verified accomplishments (the requirement list is separate)');
   assert.equal(await page.locator('.fh-progress h3.fh-sub').count(),3);
   await noHorizontalScroll(page);await accessible(page);
   // nothing the player sees was computed locally: the XP text equals the server's last response
   const last=JSON.parse(server.bodies.at(-1)).founder.progression;
   assert.equal(last.totalXp,775);assert.ok(!/sourceId|founderId|transactionId|awardKey/.test(JSON.stringify(last)));
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });

 t('Founder Hub: opening pays 200 XP, a loss pays nothing, the first profit after a loss pays 100 XP and reaches Level 6',async()=>{
  const {browser,page,server,store,pageErrors}=await open(engine,{graduate:true,viewport:{width:320,height:640}});
  try{
   await openFounderTab(page);
   await page.locator('.fh-progress').waitFor();
   assert.match(await text(page,'.fh-progress'),/LEVEL 5 · FOUNDER.*TOTAL XP 775.*BUSINESS ELIGIBILITY READY/);
   await press(page.locator('#fh-offer summary'));
   assert.match(await text(page,'#fh-offer'),/Founder level 5 or higher: ✓ met/,'the opening offer is driven by the journal, with no injected level');
   await page.getByRole('radio',{name:/reserve a delivery slot/i}).check();
   await press(page.getByRole('button',{name:/confirm opening/i}));
   await page.locator('#fh-company-name').waitFor();
   assert.match(await text(page,'.fh-progress'),/TOTAL XP 975.*BUSINESS ELIGIBILITY OPEN/);
   assert.match(await text(page,'.fh-progress'),/First business opened Streetwear & Resale \+200 XP earned/);

   server.rolls.push(rollsFor('weak','weak'));
   await press(page.getByRole('button',{name:/see the next market forecast/i}));
   await page.locator('[data-forecast="weak"]').waitFor();
   await press(page.locator('[data-action="fh-market-resolve"][data-choice="balanced"]'));
   await page.locator('#market-receipt').waitFor();
   assert.match(await text(page,'#fh-market ol'),/Revenue .* costs .* = -?\d+ G|−\d+ G/);
   assert.match(await text(page,'.fh-progress'),/TOTAL XP 975/,'a loss pays no XP');
   assert.match(await text(page,'.fh-progress'),/First profitable operation .* 100 XP available/);

   server.clock+=6*H;await page.reload({waitUntil:'domcontentloaded'});await openFounderTab(page);
   server.rolls.push(rollsFor('normal','normal'));
   await press(page.getByRole('button',{name:/see the next market forecast/i}));
   await page.locator('[data-forecast="normal"]').waitFor();
   await press(page.locator('[data-action="fh-market-resolve"][data-choice="conservative"]'));
   await page.waitForFunction(()=>/TOTAL XP\s*1,075/.test(document.querySelector('.fh-progress')?.innerText||''));
   const panel=await text(page,'.fh-progress');
   assert.match(panel,/LEVEL 6 · OPERATOR/);assert.match(panel,/275 XP to Level 7 \(1,350 XP\)/);
   assert.match(panel,/First profitable operation .* \+100 XP earned/);
   assert.equal(await page.locator('.fh-progress [role="progressbar"]').getAttribute('aria-valuenow'),'21');
   assert.equal((panel.match(/\+\d+ XP earned/g)??[]).length,8,'all eight approved accomplishments');
   assert.ok(!/unlock|expansion is open/i.test(panel.replace(/Business expansion Not available in this build\./,'')),'no later phase is activated');
   assert.equal(store.db.xp.get(store.db.tgAccounts.get(UID)).length,8);
   // a later profit pays nothing more
   server.clock+=24*H;await page.reload({waitUntil:'domcontentloaded'});await openFounderTab(page);
   server.rolls.push(rollsFor('strong','strong'));
   await press(page.getByRole('button',{name:/see the next market forecast/i}));
   await page.locator('[data-forecast="strong"]').waitFor();
   await press(page.locator('[data-action="fh-market-resolve"][data-choice="balanced"]'));
   await page.locator('#market-receipt').waitFor();
   assert.match(await text(page,'.fh-progress'),/TOTAL XP 1,075/);
   await noHorizontalScroll(page);await accessible(page);
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });

 t('with the journal off the Origin experience and Founder Hub show no XP at all',async()=>{
  const {browser,page,pageErrors}=await open(engine,{config:phaseCConfig,graduate:true,viewport:{width:390,height:844}});
  try{
   await openFounderTab(page);
   await page.locator('.fh-page').waitFor();
   assert.equal(await page.locator('.fh-progress, .fh-xp-strip').count(),0);
   assert.ok(!/ XP|PROGRESSION/.test(await text(page,'.fh-page')),'no XP wording');
   await noHorizontalScroll(page);
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });
}

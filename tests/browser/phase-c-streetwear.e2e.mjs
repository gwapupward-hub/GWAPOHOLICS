import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../../game-core.mjs';
import {publicGameView} from '../../server/game-service.mjs';
import {executeFounderCommand,FounderError} from '../../server/v2/founder-service.mjs';
import {createMemoryFounderStore} from '../support/memory-founder-store.mjs';
import {harness} from '../support/origin-play.mjs';
import {phaseCConfig,pickerForScore,rollsFor} from '../support/phase-c-suite.mjs';
import {seedWithRegimes} from '../support/phase-b-suite.mjs';
import {ENGINES,launch} from './engines.mjs';

// Operation Capital Phase C: the isolated Streetwear & Resale Founder Hub, end to end in a real browser (Chromium and
// WebKit in CI). The server side is the REAL founder service + in-memory store behind route mocks, with a fixture level
// provider and scripted entropy. This is a test-only configuration: nothing here is deployed or reachable in production.
const BASE='http://127.0.0.1:4173/';
const UID='6200000001',H=3600000,SEED=seedWithRegimes([true,false,true,false,true]);

function mockTelegram(){
 window.Telegram={WebApp:{
  initData:'test-signed-launch-validated-by-mocked-server',initDataUnsafe:{user:{first_name:'Ada'}},
  ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},onEvent(){},
  BackButton:{onClick(){},show(){},hide(){}},HapticFeedback:{impactOccurred(){},notificationOccurred(){}}
 }};
}
async function open(engine,{level=5,viewport={width:390,height:844}}={}){
 const browser=await launch(engine);
 const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
 await context.addInitScript(mockTelegram);
 const store=createMemoryFounderStore({commandBudget:{limit:100000,windowSeconds:60}});
 const grad=harness({store,config:phaseCConfig,telegramUserId:UID,seed:SEED,startAt:1_800_000_000_000});
 await grad.playRun(pickerForScore(1500)); await grad.send('enter_hub');
 const server={clock:grad.now+100*H,rolls:[],posts:[]};
 await context.route('**/api/session',r=>r.fulfill({status:200,contentType:'application/json',body:'{"authenticated":true}'}));
 await context.route('**/api/game',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:publicGameView(createGame(server.clock,12345),server.clock)})}));
 await context.route('**/api/v2/founder',async route=>{
  const req=route.request();let input={command:'snapshot'};
  if(req.method()==='POST'){input=JSON.parse(req.postData());server.posts.push(input)}
  try{
   const founder=await executeFounderCommand({store,config:phaseCConfig,telegramUserId:UID,now:server.clock,levelProvider:async()=>level,marketRolls:()=>server.rolls.shift(),...input});
   const body=JSON.stringify({founder});server.last=body;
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
const text=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ');

for(const engine of ENGINES){
 const t=(name,fn)=>test(`[${engine.name}] Phase C ${name}`,fn);

 t('Streetwear & Resale: open, see only the forecast, operate, pause, and recover a lost response',async()=>{
  const {browser,page,server,store,pageErrors}=await open(engine,{viewport:{width:320,height:640}});
  try{
   await openFounderTab(page);
   await page.locator('#fh-offer').waitFor();
   // opening terms, with every requirement shown and met
   await press(page.locator('#fh-offer summary'));
   const terms=await text(page,'#fh-offer');
   assert.match(terms,/Streetwear & Resale/);assert.match(terms,/Pay 500 G once\. Keep at least 250 G/);
   // the ratified supplier-risk disclosure is visible BEFORE the choice is made
   assert.match(terms,/Recommended for new and low-capital founders\. More protection in weak markets and higher expected returns for conservative and balanced plans under baseline conditions\. Your choice is fixed in v2\.1\./);
   assert.match(terms,/Higher downside risk in weak markets, with higher expected returns for the aggressive plan under baseline conditions\. Not recommended for low-capital founders\. Your choice is fixed in v2\.1\./);
   assert.match(terms,/All five Origin quests complete: ✓ met/);assert.match(terms,/Founder level 5 or higher: ✓ met/);assert.match(terms,/750 G in cash/);
   await page.getByRole('radio',{name:/reserve a delivery slot/i}).check();
   await press(page.getByRole('button',{name:/confirm opening/i}));
   await page.locator('#fh-company-name').waitFor();
   assert.match(await text(page,'#fh-company-name'),/Streetwear & Resale/);
   assert.match(await text(page,'.fh-stats'),/1,000\s*G/);
   assert.equal(await page.locator('[data-action="fh-operate"]').count(),0,'the legacy per-cycle XP panel never appears');
   assert.ok(!/ XP/.test(await text(page,'.fh-page')),'no XP is shown or issued');

   // commit: forecast WEAK shown, the actual (strong) market never rendered before the decision
   server.rolls.push(rollsFor('strong','weak'));
   await press(page.getByRole('button',{name:/see the next market forecast/i}));
   await page.locator('[data-forecast="weak"]').waitFor();
   const panel=await text(page,'#fh-market');
   assert.match(panel,/Forecast: WEAK/);assert.match(panel,/Forecasts can be wrong/);assert.match(panel,/Unsold stock is written down/);
   // The ratified disclosure legitimately names the three markets ("strong 25%"), so the no-leak proof is made on the
   // response body (the actual market is simply not in it) and on the visible panel with the disclosure removed.
   const visible=await page.evaluate(()=>{const c=document.querySelector('#fh-market').cloneNode(true);c.querySelectorAll('details.fh-note').forEach(d=>d.remove());return c.textContent.replace(/\s+/g,' ')});
   assert.ok(!/turned out/i.test(visible)&&!/strong/i.test(visible.replace(/Streetwear/gi,'')),'the actual market is not disclosed before settlement');
   assert.ok(!/"market":"/.test(server.last),'the response body carries no actual market before settlement');
   assert.ok(!/"(marketRoll|forecastRoll|demand|roll)"/.test(server.last),'and no roll or demand table');
   assert.equal(await page.locator('[data-action="fh-market-resolve"]').count(),4,'three plans and a pause');
   assert.match(panel,/Conservative plan · stock 6, pay 100 G, sell at 22 G each/);assert.match(panel,/Balanced plan · stock 10, pay 150 G/);assert.match(panel,/Aggressive plan · stock 12, pay 180 G/);
   await noHorizontalScroll(page);
   assert.equal(await page.evaluate(()=>document.activeElement?.id),'fh-market-title','focus moves to the opportunity heading');
   // the ratified market-probability disclosure, opened, at 320 px
   await press(page.locator('#fh-market details.fh-note summary'));
   const intel=await text(page,'#fh-market details.fh-note');
   assert.match(intel,/Market intelligence Baseline market probabilities: weak 25%, normal 50%, strong 25%\. Forecast accuracy: 70%; each incorrect signal has a 15% chance given the actual market\. The actual market remains hidden until you settle or pause\. Profit is not guaranteed\./);
   await noHorizontalScroll(page);

   // the response to the settlement is lost after the server committed; the page resyncs and shows the one saved receipt
   let aborted=0;
   await page.route('**/api/v2/founder',async route=>{
    if(route.request().method()==='GET'||aborted>0)return route.fallback();
    aborted+=1;
    const input=JSON.parse(route.request().postData());
    await executeFounderCommand({store,config:phaseCConfig,telegramUserId:UID,now:server.clock,levelProvider:async()=>5,...input});
    await route.abort('failed');
   });
   await press(page.locator('[data-action="fh-market-resolve"][data-choice="balanced"]'));
   await page.locator('#market-receipt').waitFor();
   await page.waitForFunction(()=>/turned out strong/.test(document.querySelector('#fh-market')?.innerText||''));
   const receipt=await text(page,'#fh-market ol');
   assert.match(receipt,/The market turned out strong \(forecast weak\)/);assert.match(receipt,/10 sold, 0 unsold/);assert.match(receipt,/Revenue 240 G − costs 150 G = 90 G/);assert.match(receipt,/Capital 1,090 G/);
   assert.equal(aborted,1,'the response was lost once');
   assert.equal((store.db.cycles.get(store.db.tgAccounts.get(UID))??[]).length,1,'the server settled exactly once and the page recovered from server state');
   assert.match(await text(page,'.fh-stats'),/1,090\s*G/);

   // the six-hour wait is enforced and explained; nothing can be committed early
   assert.equal(await page.locator('[data-action="fh-market-commit"]').count(),0);
   assert.match(await text(page,'#fh-market'),/not open yet.*Next opening/);
   server.clock+=6*H;await page.reload({waitUntil:'domcontentloaded'});await openFounderTab(page);
   server.rolls.push(rollsFor('weak','weak'));
   await press(page.getByRole('button',{name:/see the next market forecast/i}));
   await page.locator('[data-forecast="weak"]').waitFor();
   assert.match(await text(page,'#fh-market'),/weak forecast can be wrong|smaller plan or a pause/i);
   await press(page.getByRole('button',{name:/pause this opportunity/i}));
   await page.waitForFunction(()=>/Paused\./.test(document.querySelector('#fh-market')?.innerText||''));
   assert.match(await text(page,'#fh-market ol'),/Paused\. The market turned out weak \(forecast weak\)\. No stock bought, no sales, no cost\./);
   assert.match(await text(page,'.fh-stats'),/1,090\s*G/,'a pause never changes capital');
   await noHorizontalScroll(page);
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });

 t('opening stays closed until the level is authoritative, with every requirement explained',async()=>{
  const {browser,page,pageErrors}=await open(engine,{level:4});
  try{
   await openFounderTab(page);
   await page.locator('#fh-offer').waitFor();
   await press(page.locator('#fh-offer summary'));
   const terms=await text(page,'#fh-offer');
   assert.match(terms,/Founder level 5 or higher: not yet/);assert.match(terms,/Opening stays closed until every requirement above is met/);
   assert.ok(await page.getByRole('button',{name:/confirm opening/i}).isDisabled(),'the confirm control is disabled');
   assert.match(await text(page,'.fh-next'),/nearly ready|Streetwear/i);
   assert.equal(await page.locator('#fh-market').count(),0,'no market before a business exists');
   await noHorizontalScroll(page);
   const unnamed=await page.evaluate(()=>[...document.querySelectorAll('button,a[href]')].filter(el=>!((el.innerText||'').trim()||el.getAttribute('aria-label'))).length);
   assert.equal(unnamed,0,'every control has an accessible name');
   assert.deepEqual(pageErrors,[]);
  }finally{await browser.close()}
 });
}

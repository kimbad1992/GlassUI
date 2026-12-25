#!/usr/bin/env node
// Record actual Chromium output from the portable HTML. No application test hooks.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire(resolve('package.json'));
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
if(!process.argv[2])throw Error('Usage: node tools/capture.mjs NEW_DIRECTORY [skyline alpine forest slider]');
const target=resolve(process.argv[2]);
const requested=process.argv.slice(3);
const scenes=['skyline','alpine','forest'];
assert(requested.every(s=>scenes.includes(s)||s==='slider'),'Choose skyline, alpine, forest or slider');
const skill=fileURLToPath(new URL('../skills/glassomui/',import.meta.url));
mkdirSync(target);
const doc=join(target,'GlassomUI.html');
execFileSync(process.env.PYTHON||'python3',[join(skill,'scripts/export.py'),'demo',doc]);
const html=readFileSync(doc,'utf8');
const browser=await chromium.launch({
  headless:process.env.HEADED!=='1',
  executablePath:process.env.CHROMIUM_PATH||undefined,
  args:[...JSON.parse(process.env.EXTRA_FLAGS||'[]'),'--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND']
});
const errors=[];
const frame=async p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
async function screen(width,height,dpr,clock=false){
  const p=await browser.newPage({
    viewport:{width,height},deviceScaleFactor:dpr,isMobile:width<500,hasTouch:width<500,
    locale:'ko-KR',reducedMotion:'no-preference',serviceWorkers:'block'
  });
  p.setDefaultTimeout(12000);
  await p.route(/^https?:/,r=>{errors.push('Unexpected request');return r.abort()});
  p.on('pageerror',e=>errors.push(e.message));
  if(clock)await p.clock.install();
  await p.setContent(html);
  await p.evaluate(()=>document.fonts.ready);
  await p.waitForFunction(()=>!document.querySelector('#gallery').disabled);
  await frame(p);
  assert.equal(await p.locator('#app').getAttribute('data-xg-render'),'lens');
  assert.equal(await p.locator('#app').getAttribute('data-xg-engine'),'webgl2');
  return p;
}
async function settle(p){
  await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
  await p.evaluate(()=>Promise.allSettled(document.getAnimations().map(a=>a.finished)));
  await frame(p);
}
async function shot(p,name,clip){
  await settle(p);
  await p.screenshot({path:join(target,name+'.png'),clip});
  console.log(name,await p.locator('#app').getAttribute('data-xg-engine'));
}
async function choose(p,scene){
  await p.click('#photo');
  await p.click('[data-scene="'+scene+'"]');
  await settle(p);
}
async function showcase(p){
  await p.click('#photo');await p.click('#gallery');
  await p.waitForSelector('#poster');
  await settle(p);
}
async function stills(){
  const p=await screen(393,844,2);
  await shot(p,'home');
  await choose(p,'alpine');
  await p.click('[data-go=today]');await p.click('#theme');
  await shot(p,'today');
  await p.click('[data-go=house]');await choose(p,'forest');
  await shot(p,'forest-light');
  await p.click('#theme');await shot(p,'forest-dark');
  await p.click('[data-go=lens]');
  await p.click('[data-pattern=grid]');
  await p.click('#spectrum');
  await p.locator('#haze').press('Home');
  await p.click('[data-pattern=grid]');
  await shot(p,'grid');
  await p.close();

  const d=await screen(1366,880,1);
  await choose(d,'alpine');
  await d.click('#settings');
  await d.click('#reset');
  await choose(d,'alpine');
  await shot(d,'desktop');
  await d.close();

  const g=await screen(896,550,1.5);
  await showcase(g);
  const clip=await g.locator('#landscape').boundingBox();
  await shot(g,'showcase');
  for(const name of scenes){
    if(name!=='skyline')await g.click('#next');
    await g.mouse.move(0,0);
    await shot(g,name,clip);
  }
  await g.close();

  const h=await screen(1040,574,3);
  await showcase(h);
  const block=await h.locator('.poster-tools .material').boundingBox();
  const crop={x:Math.floor(block.x-7),y:Math.floor(block.y-6),width:Math.ceil(block.width+14),height:60};
  await shot(h,'slider-idle',crop);
  const track=await h.locator('.poster-tools .xg-line').boundingBox();
  const x=f=>track.x+track.width*f,y=track.y+track.height/2;
  await h.mouse.move(x(.22),y);await h.mouse.down();
  await h.mouse.move(x(.47),y,{steps:8});
  await shot(h,'slider',crop);
  await h.mouse.up();await h.close();
}
async function drag() {
  const p=await screen(1040,574,2);
  await showcase(p);
  const panel=p.locator('.poster-tools .material');
  const block=await panel.boundingBox();
  const clip={x:Math.floor(block.x-7),y:Math.floor(block.y-6),width:Math.ceil(block.width+14),height:60};
  const rail=await panel.locator('.xg-line').boundingBox();
  const input=panel.locator('input');
  const x=percent=>rail.x+rail.width*percent/100,y=rail.y+rail.height/2;
  const folder=join(target,'slider-frames');
  mkdirSync(folder);
  await p.mouse.move(x(22),y);
  await p.mouse.down();await settle(p);
  let last=22;
  const ease=(t,a,b)=>a+(b-a)*(.5-.5*Math.cos(t*Math.PI));
  for(let i=0;i<140;i++){
    const value=i<55?ease(i/55,22,86):i<118?ease((i-55)/63,86,6):ease((i-118)/22,6,22);
    await p.mouse.move(x(value),y);
    await frame(p);
    const actual=Number(await input.inputValue());
    const box=await panel.locator('.xg-thumb').boundingBox();
    assert(Math.abs(actual-last)<=3 && Math.abs(actual-value)<1.2);
    assert(Math.abs(x(actual)-box.x-box.width/2)<.1 && Math.abs(y-box.y-box.height/2)<.1);
    assert.equal(await panel.locator('output').innerText(),actual+'%');
    await p.screenshot({path:join(folder,String(i).padStart(4,'0')+'.png'),clip});
    if(i%35===0)console.log('slider',i,'/ 140',actual+'%');
    last=actual;
  }
  await p.mouse.up();await p.close();
}
async function motion(scene) {
  if(scene==='slider')return drag();
  const p=await screen(896,550,1.5,true);
  await choose(p,scene);await showcase(p);
  await p.mouse.move(0,0);
  const clip=await p.locator('#landscape').boundingBox();
  const folder=join(target,scene+'-frames');
  mkdirSync(folder);
  const freeze=await p.evaluate(()=>Date.now()+2000);
  await p.clock.pauseAt(new Date(freeze));
  await p.locator('#float').evaluate(button=>button.click());
  // Skip the fade-in. Sample a full 8.4 s period, at 25 frames per second.
  const points=[];
  for(let i=0;i<210;i++){
    await p.clock.fastForward(i?40:8400);
    const pos=await p.locator('#wordmark').boundingBox();
    points.push(pos);
    await p.screenshot({path:join(folder,String(i).padStart(4,'0')+'.png'),clip});
    if(i%35===0)console.log(scene,i,'/ 210',Math.round(pos.x),Math.round(pos.y));
  }
  const delta=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const steps=points.map((a,i)=>delta(a,points[(i+1)%points.length]));
  assert(Math.max(...points.map(a=>a.x))-Math.min(...points.map(a=>a.x))>195);
  assert(Math.max(...steps)<10 && Math.min(...steps)>.05,'Unexpected jump or dropped frame');
  await p.close();
}
try{
  if(requested.length)for(const scene of requested)await motion(scene);
  else await stills();
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
}

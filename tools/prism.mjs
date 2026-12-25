#!/usr/bin/env node
// Capture the standalone study, using only the controls visible to visitors.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=createRequire(resolve('package.json'))(process.env.PLAYWRIGHT_MODULE||'playwright');
const [input,target]=process.argv.slice(2);
if(!target)throw Error('Usage: node tools/prism.mjs GlassomUI-Prism.html NEW_DIRECTORY');
mkdirSync(target);
const errors=[];
const browser=await chromium.launch({
  headless:process.env.HEADED!=='1',executablePath:process.env.CHROMIUM_PATH||undefined,
  args:[...JSON.parse(process.env.EXTRA_FLAGS||'[]'),'--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND']});
const url=pathToFileURL(resolve(input)).href;
const queue=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
async function open(width,height,dpr,software=false){
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,isMobile:width<550,
    hasTouch:width<550,reducedMotion:'reduce',locale:'ko-KR',serviceWorkers:'block'});
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>{errors.push('Unexpected network access');return r.abort()});
  if(software)await p.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:original.call(this,type,...args);
    };
  });
  await p.goto(url);
  await p.waitForSelector('#prism-glassom[data-ready][data-surface]');
  await p.evaluate(()=>document.fonts.ready);await queue(p);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow');
  return p;
}
async function exercise(p){
  const q=s=>p.locator(s);
  const grip=q('.pg-grip');
  const rect=()=>q('.pg-deck').boundingBox();
  const start=await rect();
  await grip.press('ArrowDown');await queue(p);
  assert((await rect()).y>start.y+10);
  await grip.press('Home');await queue(p);
  assert(Math.abs((await rect()).y-start.y)<1);
  const compare=q('.pg-compare');
  await compare.click();await queue(p);
  assert.equal(await compare.getAttribute('aria-pressed'),'false');
  await compare.click();
  for(const name of ['home','devices','appearance','study']){
    await q('[data-go='+name+']').click();await queue(p);
    assert.equal(await q('.pg-deck').getAttribute('data-mode'),name);
    if(name==='appearance'){
      await q('.pg-scenes button').nth(1).click();
      await p.waitForFunction(()=>document.querySelector('.pg-name').textContent==='설산');
      await q('#pg-val').press('End');await queue(p);
      assert.equal(await q('.pg-readout output').textContent(),'100%');
    }
  }
  await q('.pg-sun').press('End');await queue(p);
  assert.equal(await q('.pg-sun').getAttribute('aria-checked'),'true');
  await p.close();
}
try{
  const p=await open(390,844,3);
  const files=[];
  let centre;
  for(const [i,name] of ['pane','pill','disk'].entries()){
    if(i)await p.locator('.pg-form').nth(i).click();
    await queue(p);
    const box=await p.locator('.pg-deck').boundingBox();
    const c={x:box.x+box.width/2,y:box.y+box.height/2};
    if(!i)centre=c;
    assert(Math.abs(c.x-centre.x)<1&&Math.abs(c.y-centre.y)<1,'Shape changed the centre');
    const file=join(target,name+'.png');
    await p.screenshot({path:file,clip:{x:0,y:Math.round(centre.y)-132,width:390,height:264}});
    files.push('data:image/png;base64,'+readFileSync(file).toString('base64'));
  }
  assert.equal(new Set(files).size,3);
  await p.locator('.pg-form').first().click();await queue(p);await exercise(p);
  await exercise(await open(360,740,1,true));
  await exercise(await open(1440,900,1));
  const board=await browser.newPage({viewport:{width:1246,height:500},deviceScaleFactor:2});
  const font=readFileSync(input,'utf8').match(/@font-face\s*\{[^}]*\}/g);
  assert(font?.length);
  await board.setContent('<!doctype html><html lang="ko"><style>'+font.join('\n')+`
    *{box-sizing:border-box}body{background:#111721;color:#f4f7fd;margin:0;padding:26px;
    font:530 15px "Pretendard Variable",sans-serif;letter-spacing:-.03em}
    header{display:flex;align-items:center;justify-content:space-between;margin:0 2px 24px}
    h1{font-size:21px;font-weight:690;letter-spacing:-.041em;margin:0}span{color:#c5d1e2}
    section{display:grid;grid-template-columns:repeat(3,390px);gap:12px}
    section img{border-radius:14px;width:390px;height:auto;display:block}
    b{font-size:16px;font-weight:600;padding-left:3px}</style>
    <header><h1>GlassomUI Prism</h1><span>같은 위치 · 색수차 적용</span></header>
    <section><b>유리판</b><b>캡슐</b><b>원형</b>`+files.map(src=>'<img src="'+src+'">').join('')+'</section></html>');
  await board.evaluate(()=>Promise.all([...document.images].map(i=>i.decode()).concat(document.fonts.ready)));
  const end=await board.locator('section').boundingBox();
  await board.screenshot({path:join(target,'prism.png'),clip:{x:0,y:0,width:1246,height:Math.ceil(end.y+end.height+26)}});
  assert.deepEqual(errors,[]);
  console.log('OK. Three shapes, fixed centre, keyboard, theme, photo, tabs and fallback.');
}finally{await browser.close()}

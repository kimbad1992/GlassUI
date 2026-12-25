#!/usr/bin/env node
// Run only with the local GlassomUI demo. No trace files or photos leave the browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=createRequire(resolve('package.json'))(process.env.PLAYWRIGHT_MODULE||'playwright');
const [file,photo,flag,...extra]=process.argv.slice(2);
if(!file||!photo||extra.length||(flag!==undefined&&flag!=='--steady'))
  throw Error('Usage: node tools/measure.mjs GlassomUI.html city.jpg [--steady]');
const steady=flag==='--steady';
const url=pathToFileURL(resolve(file)).href;
const jpg=readFileSync(photo);
assert(jpg[0]===255&&jpg[1]===216,'Supply a JPEG');
const args=['--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND'];
if(process.env.WAYLAND_DISPLAY)args.push('--ozone-platform=wayland');
if(process.env.GL_EGL==='1')args.push('--use-angle=gl-egl','--ignore-gpu-blocklist');
const browser=await chromium.launch({headless:false,executablePath:process.env.CHROMIUM_PATH||undefined,args});
const say=data=>console.log(JSON.stringify(data,(key,n)=>key!=='deviceScaleFactor'&&typeof n==='number'?Math.round(n*100)/100:n));
const profiles=[['phone',393,660,2.625],['desktop',1440,540,1]];
function intervals(stamps){
  // Two frames can arrive in the same refresh of the display. Only the later one is visible, so count them once.
  const shown=stamps.filter((t,i)=>i===stamps.length-1||stamps[i+1]-t>1000);
  const overlapped=stamps.length-shown.length;
  if(shown.length<3)return {count:shown.length,overlapped,fps:null};
  const gaps=shown.slice(1).map((t,i)=>(t-shown[i])/1000).sort((a,b)=>a-b);
  return {count:shown.length,overlapped,fps:gaps.length*1e6/(shown.at(-1)-shown[0]),
    p95:gaps[Math.ceil(gaps.length*.95)-1],maxMs:gaps.at(-1),over60:gaps.filter(t=>t>1000/60).length};
}
async function run([device,width,height,deviceScaleFactor]){
  const phone=device==='phone';
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor,isMobile:phone,hasTouch:phone,
    serviceWorkers:'block',locale:'ko-KR',colorScheme:'dark',reducedMotion:'no-preference'});
  page.setDefaultTimeout(18000);
  const issues=[];
  page.on('pageerror',e=>issues.push(e.message));
  await page.route(/^https?:/,r=>{issues.push('Unexpected request');return r.abort()});
  await page.goto(url);
  await page.waitForFunction(()=>!document.querySelector('#gallery').disabled);
  await page.evaluate(()=>document.fonts.ready);
  const surfaceWidth=()=>page.locator('#app > .xg-surface:not(.xg-previous)').evaluate(el=>el.clientWidth);
  const closedWidth=await surfaceWidth();
  await page.click('#photo');
  const dialogShift=await surfaceWidth()-closedWidth;
  await page.locator('#upload').setInputFiles({name:'landscape.jpg',mimeType:'image/jpeg',buffer:jpg});
  await page.waitForFunction(()=>!document.querySelector('#sheet').open&&!document.querySelector('.xg-previous'));
  const details=await page.evaluate(()=>{
    const root=document.querySelector('#app');
    const slider=document.querySelector('#glass');
    slider.value=28;slider.dispatchEvent(new Event('input',{bubbles:true}));
    window.delays=[];
    if(PerformanceObserver.supportedEntryTypes.includes('event')){
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())if(e.name==='click')window.delays.push([e.startTime,e.duration]);
      }).observe({type:'event',durationThreshold:16});
    }
    return {engine:root.dataset.xgEngine,mode:root.dataset.xgRender,span:document.scrollingElement.scrollHeight-innerHeight};
  });
  assert.equal(details.mode,'lens');
  if(process.env.REQUIRE_WEBGL==='1')assert.equal(details.engine,'webgl2');
  say({device,width,height,deviceScaleFactor,dialogShift,trajectory:steady?'steady':'eased',...details});
  await page.waitForTimeout(1300);
  const cdp=await page.context().newCDPSession(page),marks=[],frames=[],phases=[];
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const row of value){
      if(row.name==='Display::FrameDisplayed')frames.push(row.ts);
      if(row.name==='measure-start'||row.name==='measure-stop')marks.push(row.ts);
    }
  });
  await cdp.send('Tracing.start',{categories:'blink.user_timing,disabled-by-default-display.framedisplayed'});
  // The baseline moves a small square on every tick. It shows how many frames this display can present at all.
  for(const phase of ['baseline','scroll','opacity','sheet']){
    if(phase==='scroll'&&details.span<24)continue;
    if(phase==='sheet'){
      await page.click('#settings');
      await page.waitForSelector('#sheet-haze');
      await page.waitForTimeout(650);
    }
    const counts=await page.evaluate(({phase,steady})=>new Promise(resolve=>{
      const slider=document.querySelector(phase==='sheet'?'#sheet-haze':'#glass');
      const probe=document.createElement('i');
      if(phase==='baseline'){
        probe.style.cssText='position:fixed;left:0;top:0;z-index:99;width:9px;height:9px;background:#789;will-change:transform';
        document.body.append(probe);
      }
      const distance=Math.min(700,document.scrollingElement.scrollHeight-innerHeight);
      // Integer coordinates can repeat around the ends of an eased path.
      // The steady control uses a different setting or pixel at every tick.
      const steps=2*(phase==='scroll'?Math.min(90,distance):90);
      let t0,n=0,previous,distinct=0;
      function tick(t){
        if(!n){performance.mark('measure-start');t0=t}
        const fraction=steady?n/steps:Math.min((t-t0)/1800,1);
        const progress=steady?1-Math.abs(2*fraction-1):(1-Math.cos(2*Math.PI*fraction))*.5;
        const value=phase==='baseline'?n:Math.round(phase==='scroll'?distance*progress:5+90*progress);
        if(previous!==value)distinct++;
        previous=value;
        if(phase==='baseline')probe.style.transform='translateX('+n%90+'px)';
        else if(phase==='scroll')scrollTo(0,value);
        else {
          slider.value=value;
          slider.dispatchEvent(new Event('input',{bubbles:true}));
        }
        n++;
        if(fraction<1)requestAnimationFrame(tick);
        else {performance.mark('measure-stop');probe.remove();resolve({callbackCount:n,distinct})}
      }
      requestAnimationFrame(tick);
    }),{phase,steady});
    if(steady)assert.equal(counts.callbackCount,counts.distinct);
    phases.push({phase,...counts});
    if(phase==='sheet'){
      const ok=await page.evaluate(()=>document.querySelector('#sheet').open &&
        document.querySelector('#sheet-haze').value===document.querySelector('#glass').value);
      assert(ok,'mirrored sheet value');
      await page.click('#close');
      await page.waitForTimeout(350);
    }
    await page.evaluate(()=>{
      scrollTo(0,0);
      const slider=document.querySelector('#glass');
      slider.value=28;slider.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.waitForTimeout(460);
  }
  for(let n=1;!steady&&n<=4;n++){
    const {x,y}=await page.evaluate(()=>{
      const btn=document.querySelector('#theme');
      const box=btn.getBoundingClientRect();
      const result=window.report={};
      window.addEventListener('click',e=>{
        performance.mark('measure-start');
        result.start=e.timeStamp;
        requestAnimationFrame(()=>{result.callbackMs=performance.now()-e.timeStamp});
      },{capture:true,once:true});
      window.addEventListener('click',()=>{result.dispatchMs=performance.now()-result.start},{once:true});
      return {x:box.x+box.width/2,y:box.y+box.height/2};
    });
    if(phone)await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    await page.waitForFunction(()=>window.report?.dispatchMs!==undefined&&!document.querySelector('.xg-previous'));
    const data=await page.evaluate(()=>{
      performance.mark('measure-stop');
      const {start,...times}=window.report;
      const match=window.delays.find(([at])=>Math.abs(at-start)<1);
      return {...times,eventMs:match?.[1]??null,theme:document.querySelector('#app').dataset.xgTheme};
    });
    assert.equal(data.theme,n%2?'light':'dark');
    phases.push({phase:'theme',round:n,...data});
    await page.waitForTimeout(560);
  }
  const stopped=new Promise(done=>cdp.once('Tracing.tracingComplete',done));
  await cdp.send('Tracing.end');await stopped;
  marks.sort((a,b)=>a-b);frames.sort((a,b)=>a-b);
  assert.equal(marks.length,phases.length*2,'Expected start and end markers');
  assert(frames.length>2,'No Display::FrameDisplayed events on this browser');
  phases.forEach((p,i)=>say({device,...p,...intervals(frames.filter(t=>t>=marks[2*i]&&t<=marks[2*i+1]))}));
  assert.deepEqual(issues,[]);
  await cdp.detach();await page.close();
}
try{
  say({chromium:browser.version()});
  for(const profile of profiles)await run(profile);
}finally{await browser.close()}

#!/usr/bin/env node
// Use the actual portable page. Never capture the locally chosen fourth photo.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=createRequire(resolve('package.json'))(process.env.PLAYWRIGHT_MODULE||'playwright');
const motion=process.argv[4]==='--motion';
if(!process.argv[3] || (process.argv[4]&&!motion))throw Error('Usage: node tools/gallery.mjs STILL.html NEW_DIRECTORY [--motion]');
const url=pathToFileURL(resolve(process.argv[2])).href;
const target=resolve(process.argv[3]);
mkdirSync(target);
const example=fileURLToPath(new URL('../skills/glassomui/assets/demo/wallpapers/forest.webp',import.meta.url));
const browser=await chromium.launch({
  headless:process.env.HEADED!=='1',
  executablePath:process.env.CHROMIUM_PATH||undefined,
  args:[...JSON.parse(process.env.EXTRA_FLAGS||'[]'),'--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND']
});
const issues=[];
// Each frame is a screenshot after a real pointer move. Exercise the same
// controls as an ordinary visit, without a separate rendering path.
async function record(page, name, lens, settle) {
  const dir=join(target,name+'-frames');
  mkdirSync(dir);
  await settle();
  const stage=await page.locator('#stage').boundingBox(), origin=await lens.boundingBox();
  const cx=stage.x+stage.width/2, cy=stage.y+stage.height/2;
  const rx=(stage.width-origin.width)*.39, ry=(stage.height-origin.height)*.34;
  assert(rx>200&&ry>32);
  await page.mouse.move(origin.x+origin.width/2,origin.y+origin.height/2);
  await page.mouse.down();
  for(let i=0;i<150;i++){
    const a=2*Math.PI*i/150;
    const x=cx-rx*Math.cos(a),y=cy+ry*Math.sin(2*a);
    await page.mouse.move(x,y);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const r=await lens.boundingBox();
    assert(Math.abs(r.x+r.width/2-x)<1.6 && Math.abs(r.y+r.height/2-y)<1.6,'The lens must track the pointer');
    await page.screenshot({path:join(dir,String(i).padStart(4,'0')+'.png')});
    if(i%50===0) console.log(name,i,'/ 150');
  }
  await page.mouse.up();
}
try{
 for(const [width,height] of motion?[[1200,750]]:[[393,810],[1440,900],[320,640],[844,390],[768,1024]]){
  const mobile=width<900;
  const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
    deviceScaleFactor:motion?1.2:width===393?2.625:1});
  page.setDefaultTimeout(16000);
  page.on('pageerror',e=>issues.push(e.message));
  await page.route(/^https?:/,r=>{issues.push('unexpected network access');return r.abort()});
  await page.goto(url);
  await page.waitForFunction(()=>document.querySelector('#album')?.dataset.xgRender==='lens');
  await page.evaluate(()=>document.fonts.ready);
  const q=selector=>page.locator(selector);
  const lens=q('#lens'),opacity=q('#opacity');
  const pick=async i=>{
    await q('#sets button').nth(i).click();
    await page.waitForFunction(i=>document.querySelectorAll('#sets button')[i].ariaPressed==='true',i);
    await page.waitForFunction(()=>!document.querySelector('.xg-previous'));
  };
  async function settle(){
    await page.evaluate(()=>Promise.allSettled(document.getAnimations().map(a=>a.finished)));
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const bad=await page.evaluate(()=>{
      const items=[...document.querySelectorAll('button, h1, #credit, #frost, #counter')];
      return items.filter(item=>{
        const r=item.getBoundingClientRect();
        return r.width<1 || r.left<-.75 || r.right>innerWidth+.75 ||
         item.tagName==='BUTTON' && r.bottom<=innerHeight &&
           !item.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }).map(item=>item.id||item.tagName);
    });
    assert.deepEqual(bad,[],'Clipped or covered controls at '+width+'px: '+bad);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await q('.xg-surface').count(),1);
  }
  async function shot(name){
    await settle();
    if(width===393||width===1440&&name==='city'){
      await page.screenshot({path:join(target,name+'-'+width+'.png')});
    }
  }
  if(motion){
    for(const [i,name] of ['mountain','city','forest'].entries()){
      if(i){
        await pick(i);
        await q('#shape').click();
      }
      if(i===1){
        await opacity.focus();
        await page.keyboard.press('Home');
        await page.keyboard.press('PageUp');
        await page.keyboard.press('PageUp');
        await opacity.blur();
      }
      if(i===2){
        await q('#tone').click();
        await page.waitForFunction(()=>document.querySelector('#album').dataset.xgTheme==='light'&&!document.querySelector('.xg-previous'));
      }
      await q('#reset').click();
      await record(page,name,lens,settle);
    }
    await page.close();
    continue;
  }
  await shot('mountain');
  if(width===393||width===1440){
    await pick(1);
    await q('#shape').click();
    await q('#reset').click();
    await opacity.focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    assert.equal(await opacity.inputValue(),'20');
    await opacity.blur();
    await shot('city');
    const pos=await lens.boundingBox();
    await page.mouse.move(pos.x+pos.width/2,pos.y+pos.height/2);
    await page.mouse.down();
    await page.mouse.move(pos.x+pos.width/2-35,pos.y+pos.height/2+9,{steps:5});
    await page.mouse.up();
    assert.equal(await lens.getAttribute('data-form'),'round');
    assert((await lens.boundingBox()).x<=pos.x-32);
    await lens.press('ArrowRight');
    assert((await lens.boundingBox()).x>pos.x-31);
    await lens.click();
    assert.equal(await lens.getAttribute('data-form'),'rect');
    await pick(2);
    await q('#tone').click();
    await page.waitForFunction(()=>document.querySelector('#album').dataset.xgTheme==='light'&&!document.querySelector('.xg-previous'));
    await shot('forest');
    await q('#upload').setInputFiles(process.env.GALLERY_LOCAL||example);
    await page.waitForFunction(()=>document.querySelector('h1').textContent==='My Photo'&&!document.querySelector('.xg-previous'));
    await settle();
    assert.equal(await q('#credit').getAttribute('href'),null);
    await q('#next').click();
    await page.waitForFunction(()=>document.querySelector('#sets button').ariaPressed==='true');
    await q('#prev').click();
    await page.waitForFunction(()=>document.querySelector('h1').textContent==='My Photo'&&!document.querySelector('.xg-previous'));
    assert.equal(await opacity.inputValue(),'20');
    await settle();
  }else{
    await pick(1);await settle();
  }
  console.log(width,height,await q('#album').getAttribute('data-xg-engine'));
  await page.close();
 }
 assert.deepEqual(issues,[]);
}finally{await browser.close()}

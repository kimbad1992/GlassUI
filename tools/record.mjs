// Film the v4 examples. Only the comparison captions are drawn outside the examples.
// Usage: node tools/record.mjs DIST OUTPUT [stills styles shapes catalog]
import {strict as assert} from 'node:assert';
import {mkdirSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [dist,out,...scenes]=process.argv.slice(2);
if(!out)throw Error('Expected a release directory and a destination');
const {chromium}=createRequire(resolve('package.json'))(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,
  headless:process.env.HEADED!=='1',args:[...JSON.parse(process.env.EXTRA_FLAGS||'[]'),
    '--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND']});
const file=name=>join(out,name);
mkdirSync(out,{recursive:true});
const src=name=>resolve(dist,'GlassomUI'+name+'.html');
const fonts=readFileSync(src(''),'utf8').match(/@font-face\s*\{[^}]*\}/g).join('\n');
const errors=[];
const frames=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const settle=async p=>{
  await p.evaluate(()=>Promise.allSettled(document.getAnimations().filter(a=>isFinite(a.effect.getTiming().iterations)).map(a=>a.finished)));
  await frames(p);
};
async function open(name,w,h,dpr=1,motion=false){
  const p=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:dpr,isMobile:w<500,hasTouch:w<500,
    locale:'ko-KR',reducedMotion:motion?'no-preference':'reduce',serviceWorkers:'block'});
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(14000);
  await p.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
  await p.goto(pathToFileURL(src(name)).href);
  await p.evaluate(()=>document.fonts.ready);
  if(name==='-Prism')await p.waitForSelector('#prism-glassom[data-ready][data-surface]');
  else {
    await p.waitForSelector('[data-xg-engine=webgl2][data-xg-render=lens]');
    assert.equal(await p.evaluate(()=>GlassomUI.version),'4.0.0');
    if(!name)await p.waitForFunction(()=>!document.querySelector('#gallery').disabled);
  }
  await settle(p);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  return p;
}
const shot=async(p,name,clip)=>{
  await settle(p);
  await p.screenshot({path:file(name+'.png'),clip});
};
async function click(p,sel){
  await p.locator(sel).click();
  await p.mouse.move(0,0);
  await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
  await settle(p);
}
async function style(p,mode){
  await click(p,'#settings');
  await click(p,'[data-style='+mode+']');
  assert.equal(await p.locator('#app').getAttribute('data-xg-style'),mode);
  await click(p,'#close');
}
async function setOpacity(p,percent){
  const q=p.locator('#glass');
  await q.evaluate((el,v)=>{el.valueAsNumber=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))},percent);
  await settle(p);
  assert.equal(await q.inputValue(),String(percent));
}
async function woods(p){
  await click(p,'#photo');await click(p,'[data-scene=forest]');await click(p,'#theme');
  assert.equal(await p.locator('#app').getAttribute('data-xg-theme'),'light');
}
// Reproducible comparison boards use the same bundled font as the keyboard controls.
async function board(name,columns,rows,w,h,gap,top,bottom,labels,images=[],scale=1){
  const width=columns*w+(columns+1)*gap,height=top+h*rows+(rows-1)*gap+bottom;
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:scale});
  const css=fonts+'*{box-sizing:border-box}body{margin:0;background:#0a121f;color:#f5f9ff;font:610 24px "Pretendard Variable",sans-serif;letter-spacing:-.02em}'+
    'header,main{display:grid;grid-template-columns:repeat('+columns+','+w+'px);gap:'+gap+'px;margin:0 '+gap+'px}'+
    'header{height:'+top+'px;align-items:center}section{display:flex;align-items:baseline;gap:14px;justify-content:space-between;padding:0 5px}b{font-weight:700;font-size:'+Math.round(top*.36)+'px}'+
    'span{font-size:'+Math.round(top*.22)+'px;font-weight:520;color:#a9c1dd;letter-spacing:-.015em}img{display:block;border-radius:18px;width:100%}';
  const pictures=images.map(n=>'<img src="data:image/png;base64,'+readFileSync(file(n+'.png')).toString('base64')+'">').join('');
  await p.setContent('<!doctype html><html lang="ko"><meta charset="utf-8"><style>'+css+'</style><header>'+
    labels.map(([title,caption])=>'<section><b>'+title+'</b><span>'+caption+'</span></section>').join('')+'</header><main>'+pictures+'</main></html>');
  await p.evaluate(async()=>{await Promise.all([...document.images].map(img=>img.decode()));await document.fonts.ready});
  assert(await p.evaluate(()=>[...document.querySelectorAll('img,header,section')].every(n=>n.getBoundingClientRect().bottom<=innerHeight+.5&&n.scrollWidth<=n.clientWidth+1)));
  await p.screenshot({path:file(name+'.png')});
  await p.close();
}
async function stills(){
  for(const mode of ['prism','dew']){
    const p=await open('',400,860,2,true);
    await style(p,mode);
    await setOpacity(p,50);
    await p.waitForTimeout(550);
    await shot(p,mode+'-city');
    await click(p,'#settings');
    await shot(p,mode+'-sheet');
    await click(p,'#close');
    await woods(p);
    await p.waitForTimeout(550);
    await shot(p,mode+'-forest');
    if(mode==='prism'){
      await setOpacity(p,22);
      for(const bg of ['skyline','alpine']){
        await click(p,'#photo');
        await click(p,'[data-scene='+bg+']');
        await shot(p,bg+'-light');
      }
    }
    await p.close();
    console.log('OK',mode,'dark, sheet, light');
  }
  const a=['Prism','도시 · 50%'],b=['Dew','도시 · 50%'];
  await board('styles',4,1,328,706,16,62,16,[a,b,['Prism','숲 · 50%'],['Dew','숲 · 50%']],
    ['prism-city','dew-city','prism-forest','dew-forest'],1.5);
  await board('sheet-before-after',2,1,400,860,20,64,20,[a,b],['prism-sheet','dew-sheet'],2);
  const p=await open('-Catalog',1344,864,1.5);
  await shot(p,'catalog');
  await click(p,'[data-style=dew]');
  await click(p,'[data-bg=pastel]');await click(p,'#cat-theme');
  await shot(p,'catalog-dew');
  await click(p,'#cat-sheet-open');
  await shot(p,'catalog-sheet');
  await p.close();
  console.log('OK catalog');
}
const image=(p,dir,i,clip)=>p.screenshot({type:'jpeg',quality:97,path:join(dir,String(i).padStart(4,'0')+'.jpg'),clip});
async function styles(){
  await board('styles-frame',2,1,600,1290,28,106,44,[['Prism','GlassomUI 4.0'],['Dew','GlassomUI 4.0']]);
  for(const mode of ['prism','dew']){
    const p=await open('',400,860,1.5,true);
    const dir=file(mode+'-frames');mkdirSync(dir);
    if(mode==='dew')await style(p,mode);
    await setOpacity(p,50);
    for(const light of [false,true]){
      if(light){await woods(p);await p.waitForTimeout(850)}
      const rail=await p.locator('#glass').locator('..').locator('.xg-line').boundingBox();
      const x=val=>rail.x+rail.width*val/100,y=rail.y+rail.height/2;
      await p.mouse.move(x(50),y);
      await p.mouse.down();
      await p.waitForTimeout(340);
      for(let i=0;i<125;i++){
        const v=Math.round(50+(light?-46:46)*Math.sin(2*Math.PI*i/125));
        await p.mouse.move(x(v),y);
        await frames(p);
        const got=Number(await p.locator('#glass').inputValue());
        assert(Math.abs(got-v)<=1,'Track bounds');
        await image(p,dir,i+(light?125:0));
      }
      await p.mouse.move(x(50),y);
      await p.mouse.up();await p.mouse.move(0,0);await p.waitForTimeout(500);
      console.log('OK',mode,light?'light':'dark','125 frames');
    }
    await p.close();
  }
}
async function shapes(){
  for(const on of [true,false])
    await board(on?'split-on':'split-off',3,1,600,570,30,96,24,
      ['유리판','캡슐','원형'].map(n=>[n,'Prism  /  색수차 '+(on?'켜짐':'꺼짐')]));
  for(const [i,name] of ['pane','pill','disk'].entries()){
    const p=await open('-Prism',390,844,2);
    const dir=file(name+'-frames');mkdirSync(dir);
    if(i)await click(p,'.pg-form:nth-of-type('+(i+1)+')');
    const grip=p.locator('.pg-grip'),deck=p.locator('.pg-deck');
    const box=await deck.boundingBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
    console.log('start',name,JSON.stringify(box));
    for(const pass of [0,1]){
      if(pass)await click(p,'.pg-compare');
      assert.equal(await p.locator('.pg-compare').getAttribute('aria-pressed'),String(!pass));
      // Reset before recording, then leave keyboard focus for the pointer drag.
      await grip.press('Home');await grip.blur();await frames(p);
      const h=await grip.boundingBox(),x=h.x+h.width/2,y=h.y+h.height/2;
      await p.mouse.move(x,y);await p.mouse.down();
      assert(!await grip.evaluate(el=>el.matches(':focus-visible')),'Keyboard focus obscures the lens');
      for(let j=0;j<150;j++){
        const t=j*2*Math.PI/150,dx=14*Math.sin(2*t),dy=69*Math.sin(t);
        await p.mouse.move(x+dx,y+dy);
        await frames(p);
        const pos=await deck.boundingBox();
        assert(Math.abs(pos.y+pos.height/2-cy-dy)<4.5&&Math.abs(pos.x+pos.width/2-cx-dx)<4.5,'Grip tracking');
        await image(p,dir,pass*150+j,{x:0,y:Math.round(cy)-185,width:390,height:370});
      }
      await p.mouse.up();
      console.log('OK',name,pass,'150 frames');
    }
    await p.close();
  }
}
// Advance the page clock in real 40 ms intervals, so file I/O cannot change the ripple speed.
async function catalog(){
  const p=await open('-Catalog',1344,864,1,true);
  await p.waitForTimeout(700);
  await p.clock.install();
  const at=await p.evaluate(()=>Date.now()+1200);
  await p.clock.pauseAt(new Date(at));
  const dir=file('catalog-frames');mkdirSync(dir);
  const cues=new Map([[22,'[data-style=dew]'],[59,'[data-bg=forest]'],[96,'#cat-theme'],
    [134,'[data-bg=pastel]'],[169,'[data-style=prism]'],[206,'#cat-sheet-open'],
    [238,'#cat-sheet-close'],[245,'#cat-theme'],[278,'[data-bg=skyline]']]);
  for(let i=0;i<312;i++){
    if(cues.has(i)){
      const sel=cues.get(i);
      const ripple=await p.evaluate(s=>{
        const button=document.querySelector(s);
        if(!button?.offsetWidth||button.disabled)throw Error('Unavailable control '+s);
        button.click();
        return !!document.querySelector('.xg-previous');
      },sel);
      if(!sel.includes('sheet'))assert(ripple,sel);
      console.log('catalog',i,sel);
    }
    await p.clock.fastForward(40);
    await image(p,dir,i);
  }
  assert.equal(await p.locator('#catalog').getAttribute('data-xg-style'),'prism');
  await p.close();
}
try{
  const tasks={stills,styles,shapes,catalog};
  for(const name of (scenes.length?scenes:Object.keys(tasks))){
    console.log('Recording',name);
    await tasks[name]();
    assert.deepEqual(errors,[]);
  }
}finally{await browser.close()}

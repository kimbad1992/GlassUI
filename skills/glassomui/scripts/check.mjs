#!/usr/bin/env node
// Run from a project with Playwright and Chromium installed. No application server is required.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(resolve('package.json'));
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const asset = file => fileURLToPath(new URL('../assets/web/' + file, import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'glassomui-'));
const demo = process.argv[2] ? resolve(process.argv[2]) : join(temp, 'sample.html');
const errors = [];
let browser;

async function page(width, height, mode = '') {
  const mobile = width < 500;
  const p = await browser.newPage({
    viewport:{width,height}, deviceScaleFactor:1, hasTouch:mobile, isMobile:mobile,
    locale:'ko-KR', reducedMotion:'no-preference', serviceWorkers:'block'
  });
  p.setDefaultTimeout(8500);
  await p.route(/^https?:/, route => {
    errors.push('Unexpected network request');
    return route.abort();
  });
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(mode => {
    window.addEventListener('xg-error', e => { throw e.detail; }, true);
    if (!mode) return;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (mode === 'solid' || type === 'webgl2') return null;
      return get.call(this,type,...args);
    };
  },mode);
  return p;
}

async function optics(mode) {
  const p = await page(680,380,mode);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const data = await p.evaluate(() => {
    const root = document.createElement('main');
    root.style.cssText = 'width:390px;height:210px;position:relative;margin:21px';
    document.body.append(root);
    root.innerHTML = '<div data-xg-pane="pill" style="position:absolute;left:16px;top:50px;width:358px;height:100px"></div>';
    const X = 205;
    const diagonal = (c,w,h) => {
      c.fillStyle='#045df1'; c.fillRect(0,0,w,h);
      c.fillStyle='#ed184b'; c.beginPath();
      c.moveTo(X+66,0);c.lineTo(w,0);c.lineTo(w,h);c.lineTo(X-(h-100)*.66,h);
      c.closePath();c.fill();
    };
    const opt={local:true, theme:'dark', opacity:50, contrast:true,background:diagonal};
    const glass=GlassomUI.mount(root,opt);
    const dest=document.createElement('canvas');dest.width=390;dest.height=210;
    const ctx=dest.getContext('2d',{willReadFrequently:true});
    function take(patch) {
      glass.update(patch);glass.render();
      if (root.dataset.xgRender !== 'lens') throw Error('Missing optical surface');
      ctx.drawImage(root.querySelector('.xg-surface'),0,0);
      return ctx.getImageData(0,0,390,210).data;
    }
    function displacements(opacity) {
      const bytes=take({opacity});
      return [65,71,100,128,134].map(y=>{
        const diff=x=>bytes[(y*390+x)*4]-bytes[(y*390+x)*4+2];
        const middle=(diff(80)+diff(306))/2;
        let x=80;
        while(x<306 && diff(x)<middle)x++;
        return Math.round(x-(X-(y+.5-100)*.66));
      });
    }
    const bends=[displacements(0),displacements(50)];
    // A vertical edge isolates the lateral component. Measure past the radius.
    const pane=root.querySelector('[data-xg-pane]');
    const vertical=ctx=>{
      ctx.fillStyle='#121212';ctx.fillRect(0,0,390,210);
      ctx.fillStyle='#efefef';ctx.fillRect(X,0,390-X,210);
    };
    const scan=()=>{
      const bytes=take({background:vertical,opacity:0,contrast:true});
      const y0=pane.offsetTop,h=pane.offsetHeight;
      return [2,9,21,30,h/2,h-31,h-22,h-10,h-3].map(y=>{
        const g=x=>bytes[((y+y0)*390+x)*4+1];
        const mid=(g(134)+g(255))/2;
        for(let x=135;x<255;x++)if(g(x)>=mid)return x-X;
        return null;
      });
    };
    const caps=scan(),original=pane.style.cssText;
    pane.dataset.xgPane='';
    pane.style.cssText='position:absolute;left:66px;top:23px;width:258px;height:164px;border-radius:26px';
    const slab=scan();
    pane.dataset.xgPane='pill';pane.style.cssText=original;
    let center=100;
    const beam=(g,w,h)=>{
      const stops=g.createLinearGradient(center-32,34,center+32,66);
      ['#202943','#236999','#15efff','#236999','#202943'].forEach((v,i)=>
        stops.addColorStop([0,.32,.5,.68,1][i],v));
      g.fillStyle=stops;g.fillRect(0,0,w,h);
    };
    const peaks=[];
    const gray=(g,w,h)=>{g.fillStyle='#666';g.fillRect(0,0,w,h)};
    for(const [at,background] of [[116,beam],[288,beam],[0,gray]]){
      center=at;
      const ref=take({background,opacity:24,contrast:true});
      const lit=take({contrast:false});
      const halves=[0,0];
      for(let y=50;y<61;y++)for(let x=70;x<320;x++) {
        const i=(390*y+x)*4;
        const delta=[0,1,2].map(k=>lit[i+k]-ref[i+k]);
        const side=Number(x>=195);
        halves[side]=Math.max(halves[side],Math.max(...delta)-Math.min(...delta));
      }
      peaks.push(halves);
    }
    const stripes=(c,w,h)=>{
      c.fillStyle='#fff';c.fillRect(0,0,w,h);
      c.fillStyle='#111';
      for(let y=0;y<h;y+=37)c.fillRect(0,y,w,12);
    };
    const striped=take({background:stripes,opacity:50,contrast:false});
    let fringe=0;
    for(let y=51;y<149;y++){
      const index=(y*390+195)*4;
      fringe=Math.max(fringe,Math.abs(striped[index]-striped[index+2]));
    }
    // A sheet needs the same lateral displacement, even without WebGL.
    const panel=document.createElement('section');
    panel.dataset.xgFloat='';
    panel.style.cssText='position:absolute;left:66px;top:23px;width:258px;height:164px;border-radius:26px';
    pane.replaceWith(panel);
    glass.refresh();
    take({background:vertical,opacity:0,contrast:true});
    const wash=panel.querySelector('.xg-wash');
    if(!wash?.hasAttribute('data-xg-painted'))throw Error('Missing panel optics');
    ctx.drawImage(wash,0,0,258,164);
    const pixels=ctx.getImageData(0,0,258,164).data;
    const sheet=[2,9,21,30,82,133,142,154,161].map(y=>{
      const g=x=>pixels[(y*258+x)*4+1];
      const mid=(g(68)+g(189))/2;
      for(let x=69;x<189;x++)if(g(x)>=mid)return x-139;
      return null;
    });
    const copy=root.cloneNode(false);
    copy.removeAttribute('data-xg-root');copy.removeAttribute('style');
    copy.innerHTML='<div data-xg-tabs><button aria-pressed="true">Test</button></div>';
    document.body.append(copy);
    const sibling=GlassomUI.mount(copy,{local:true});
    let refused=false;
    try { GlassomUI.mount(root); } catch { refused=true; }
    const engine=glass.engine;
    const wrap=document.createElement('div');
    wrap.setAttribute('data-xg-opacity','');
    wrap.innerHTML='<input type="range" min="0" max="100" aria-label="Opacity">';
    const input=wrap.firstChild;
    root.append(wrap);
    glass.render();
    input.disabled=true;glass.update({theme:'light'});glass.render();
    if(!input.disabled)throw Error('The host disabled its slider');
    input.disabled=false;glass.render();
    if(input.disabled)throw Error('The host enabled its slider');
    input.disabled=true;

    glass.destroy();sibling.destroy();
    if(!input.disabled)throw Error('Host state lost on unmount');
    const next=GlassomUI.mount(root,opt);next.destroy();
    const left=document.querySelectorAll('svg filter,.xg-surface,[data-xg-own],[data-xg-root]').length;
    return {engine,bends,caps,slab,sheet,fringe,peaks,left,refused};
  });
  console.log('Lens', JSON.stringify(data));
  if(mode) assert.equal(data.engine,'canvas2d');
  if(!mode && process.env.REQUIRE_WEBGL)assert.equal(data.engine,'webgl2');
  for(const [t,u,m,v,b] of data.bends) {
    assert(t<=-9 && u<=-4 && t<u && Math.abs(m)<=2 && v>=4 && b>v && b>=9,
      'Refraction must bend across the inner surface with dispersion disabled');
  }
  for(const [values,profile] of [
    [data.caps,[-11,-8,-3,-1,0,1,4,10,14]],
    [data.slab,[-19,-15,-8,-4,0,6,11,20,24]]
  ])assert(values.every((x,i)=>Number.isFinite(x)&&Math.abs(x-profile[i])<=2),
    'A vertical edge must sweep in opposite directions above and below the centre');
  assert(data.slab[3]<-1&&data.slab[5]>2&&Math.abs(data.slab[4])<2,'No straight rail inside a rectangular pane');
  assert(data.sheet.every((x,i)=>Number.isFinite(x)&&Math.abs(x-data.slab[i])<=1),
    'Floating panel must use the same rays as the underlying pane');
  assert(data.fringe<40,'Neutral stripes must not turn into a colour band');
  const [[a,b],[c,d],gray]=data.peaks;
  assert(a>=15 && a>2*b && d>=15 && d>2*c,'Highlights must follow the moving light');
  assert(Math.max(...gray)<=3,'A flat gray background must stay neutral');
  assert(data.refused && !data.left,'Mount and destroy must clean up all generated nodes');
  await p.close();
}

// Use the renderer's output, not the displacement formula, as the oracle for incremental updates.
async function incremental(mode) {
  const p=await page(680,440,mode);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const result=await p.evaluate(()=>{
    const root=document.createElement('main');
    root.style.cssText='width:620px;height:380px;position:relative;overflow:hidden';
    document.body.append(root);
    const plate=document.createElement('section');
    plate.dataset.xgPane='';
    plate.style.cssText='position:absolute;left:38px;width:310px;height:212px;border-radius:34px';
    const disk=document.createElement('aside');
    disk.dataset.xgPane='circle';
    disk.style.cssText='position:absolute;top:75px;left:419px;width:86px;height:86px';
    root.append(plate,disk);
    let paints=0,shift=0;
    const scene=(c,w,h)=>{
      paints++;
      c.fillStyle='#192638';c.fillRect(0,0,w,h);
      for(let x=shift-20;x<w;x+=22){
        c.fillStyle=x%44<22?'#09afd9':'#f8d466';c.fillRect(x,0,8,h);
      }
      c.fillStyle='#ee235f';
      for(let y=20;y<h;y+=47)c.fillRect(0,y,w,6);
    };
    const api=GlassomUI.mount(root,{local:true,theme:'dark',background:scene,opacity:28});
    const canvas=document.createElement('canvas'),src=root.querySelector('.xg-surface');
    canvas.width=src.width;canvas.height=src.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const read=()=>{
      api.render();
      ctx.drawImage(src,0,0);
      return ctx.getImageData(0,0,canvas.width,canvas.height).data;
    };
    let worst=0,restores=0;
    for(const y of [0,1.5,12,56.25,151,211,195.75,1,-37,-80,-254,53]){
      plate.style.top=y+'px';
      const before=paints,partial=read();
      if(paints!==before)restores++;
      api.invalidate();
      const full=read();
      for(let i=0;i<full.length;i++)worst=Math.max(worst,Math.abs(full[i]-partial[i]));
    }
    const a=read();
    shift=11;
    api.invalidate();
    const b=read(),changed=a.some((v,i)=>Math.abs(v-b[i])>50);
    const ctxBytes=read();
    const stable=b.every((v,i)=>v===ctxBytes[i]);
    api.destroy();
    return {worst,restores,changed,stable,surfaces:root.querySelectorAll('canvas').length};
  });
  assert(result.worst<=1,JSON.stringify(result));
  assert(result.changed && result.stable && !result.restores && !result.surfaces,JSON.stringify(result));
  console.log('Incremental updates',mode||'default',result);
  await p.close();
}

// Background import and floating panels, compared through rendered pixels only.
async function scenes() {
  const p=await page(700,460);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const result=await p.evaluate(async()=>{
    const root=document.createElement('main');
    root.style.cssText='width:600px;height:400px;position:relative';
    document.body.style.margin=0;document.body.append(root);
    root.innerHTML='<div data-xg-pane style="position:absolute;left:20px;top:20px;width:220px;height:160px;border-radius:20px"></div>'+
      '<aside data-xg-float style="position:absolute;left:300px;top:20px;width:220px;height:900px;border-radius:20px"></aside>';
    const [pane,float]=root.children;
    const bytes=canvas=>{
      const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;
      const c=copy.getContext('2d',{willReadFrequently:true});c.drawImage(canvas,0,0);
      return (x,y,w=1,h=1)=>c.getImageData(x,y,w,h).data;
    };
    const holes=(c,w,h)=>{c.clearRect(0,0,w,h);c.fillStyle='#f80';c.fillRect(0,0,40,40)};
    const ui=GlassomUI.mount(root,{local:true,theme:'dark',background:holes,opacity:0,contrast:true});
    if(ui.engine!=='webgl2'){ui.destroy();return {engine:'skipped'}}
    const surface=()=>bytes(root.querySelector('.xg-surface')),wash=()=>bytes(float.querySelector('.xg-wash'));
    ui.render();
    // Cleared pixels look the same through clear glass and beside it.
    const seen=surface(),outside=seen(270,300),inside=seen(130,100);
    const hole=Math.max(...[0,1,2].map(i=>Math.abs(outside[i]-inside[i])));
    // A panel longer than the canvas keeps one canvas pixel per device pixel.
    const size=[float.querySelector('.xg-wash').width,float.querySelector('.xg-wash').height];
    // Moving panes and panels incrementally ends in the same pixels as a full redraw.
    const lines=(c,w,h)=>{c.fillStyle='#123';c.fillRect(0,0,w,h);c.fillStyle='#fc6';for(let x=0;x<w;x+=14)c.fillRect(x,0,5,h)};
    ui.update({background:lines,contrast:false,opacity:28});ui.render();
    let worst=0;
    for(const [a,b] of [[24,20],[61,20],[61,-37.5],[20,12]]){
      pane.style.top=a+'px';float.style.top=b+'px';ui.render();
      const partial=[surface()(0,0,600,400),wash()(0,0,220,900)];
      ui.invalidate();ui.render();
      [surface()(0,0,600,400),wash()(0,0,220,900)].forEach((full,k)=>full.forEach((v,i)=>{worst=Math.max(worst,Math.abs(v-partial[k][i]))}));
    }
    // Four grey columns stay in place for plain, density-corrected and vector sources.
    const chart=document.createElement('canvas');chart.width=1200;chart.height=800;
    const c=chart.getContext('2d');[20,90,160,230].forEach((v,i)=>{c.fillStyle=`rgb(${v} ${v} ${v})`;c.fillRect(i*300,0,300,800)});
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 8">'+[20,90,160,230].map((v,i)=>`<path fill="rgb(${v},${v},${v})" d="M${i*3} 0h3v8h-3z"/>`).join('')+'</svg>';
    const load=async set=>{const image=new Image();set(image);await image.decode();return image};
    const sources=[chart,await load(i=>{i.src=chart.toDataURL()}),await load(i=>{i.srcset=chart.toDataURL()+' 2x'}),
      await load(i=>{i.src=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))})];
    pane.style.top='420px';float.style.left='900px';
    const columns=sources.map(background=>{
      ui.update({background});ui.render();
      const at=surface();return [75,225,375,525].map(x=>at(x,390)[0]);
    });
    ui.destroy();
    return {engine:'webgl2',hole,size,worst,columns};
  });
  console.log('Scenes',JSON.stringify(result));
  if(result.engine==='webgl2'){
    assert(result.hole<=1,'Glass and page must read the same background');
    assert.deepEqual(result.size,[220,900],'A long panel must keep device resolution');
    assert(result.worst<=1,'Partial and full redraw must agree');
    for(const row of result.columns){
      assert(row.every((v,i)=>!i||v>row[i-1]+4),'The whole picture must stay in frame '+row);
      assert(row.every((v,i)=>Math.abs(v-result.columns[0][i])<=3),'Every source type must map alike '+row);
    }
  }
  await p.close();
}

async function trackProfile(input) {
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  const host=input.parentElement;
  const canvas=host.querySelector('.xg-curve');
  if(!canvas)return {ok:false};
  const box=canvas.getBoundingClientRect(), knob=host.querySelector('.xg-thumb').getBoundingClientRect();
  const rail=host.querySelector('.xg-line').getBoundingClientRect();
  const w=canvas.width,h=canvas.height,scale=w/box.width;
  const pixels=canvas.getContext('2d').getImageData(0,0,w,h).data;
  const axis=knob.left+knob.width/2, midY=knob.top+knob.height/2;
  const depth=x=>{
    const col=Math.floor((x-box.left)*scale);
    let mass=0,sum=0;
    for(let y=0;y<h;y++){
      const alpha=pixels[4*(y*w+col)+3]/255;
      mass+=alpha;sum+=(y+.5)*alpha;
    }
    return {size:mass*box.height/h,y:box.top+sum*box.height/(h*mass)};
  };
  const base=depth(knob.left-4).size, edge=depth(knob.left).size;
  const inside=depth(axis-knob.width*.19).size;
  let offset=0,jump=0,prev=base;
  for(let x=knob.left-3;x<=axis-knob.width*.18;x++){
    const line=depth(x);
    offset=Math.max(offset,Math.abs(line.y-midY));
    jump=Math.max(jump,Math.abs(prev-line.size));
    prev=line.size;
  }
  const delta=Math.abs(axis-(rail.left+input.valueAsNumber/100*rail.width));
  const ok=Math.abs(base-rail.height)<.45 && Math.abs(base-edge)<.45 &&
    inside>base*1.13 && inside<base*1.52 && offset<.3 && jump<.85 && delta<.1;
  return {ok,base,edge,inside,offset,jump,delta};
}

const settled = p => p.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
async function fit(p, name) {
  await settled(p);
  const bad=await p.evaluate(()=>{
    const list=[document.documentElement,...document.querySelectorAll(
      'nav,.material,.panel,.row,.hero,.bar,.sheet-body,.poster-tools,#landscape,button')];
    return list.filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+2)
      .map(el=>[el.id||el.className||el.tagName,el.scrollWidth-el.clientWidth]);
  });
  assert.deepEqual(bad,[],name+' overflow');
}
async function demoFlow(width,height,mode='') {
  const p=await page(width,height,mode);
  // Load the exact document in memory, even when the browser has a private temp folder.
  await p.goto('about:blank');
  await p.setContent(readFileSync(demo,'utf8'));
  await p.evaluate(()=>document.fonts.ready);
  const q=s=>p.locator(s);
  const click=s=>width<500?q(s).tap():q(s).click();
  const render=()=>q('#app').getAttribute('data-xg-render');
  if(mode==='solid') {
    assert.equal(await render(),'solid');
    assert(await q('#glass').isDisabled());
    await click('[data-go=today]');
    assert(await q('#today').isVisible());
    await p.close();return;
  }
  await p.waitForFunction(()=>!document.querySelector('#gallery').disabled);
  assert.equal(await render(),'lens');
  await fit(p,'home');
  await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
  await p.evaluate(()=>Promise.allSettled(document.getAnimations()
    .filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished)));
  await settled(p);
  const idle=await p.evaluate(async()=>{
    const counts={hidden:0,requested:0};
    const observer=new MutationObserver(list=>{counts.hidden+=list.length});
    observer.observe(document.querySelector('#app'),{subtree:true,attributes:true,attributeFilter:['hidden']});
    const orig=window.requestAnimationFrame;
    window.requestAnimationFrame=fn=>{counts.requested++;return orig.call(window,fn)};
    try{
      await new Promise(done=>setTimeout(done,220));
      return counts;
    }finally{window.requestAnimationFrame=orig;observer.disconnect()}
  });
  assert.deepEqual(idle,{hidden:0,requested:0},'A hidden tab or idle control restarted drawing: '+JSON.stringify(idle));
  if(await q('#app').getAttribute('data-xg-engine')==='webgl2'){
    // Compare two visits to the same theme, including a forced trip to
    // the other one. Re-entering a cached theme must not sample the photo.
    await p.evaluate(()=>{
      const prototype=CanvasRenderingContext2D.prototype;
      const original=prototype.drawImage;
      window.sceneReads=0;
      prototype.drawImage=function(source,...args){
        if(source instanceof HTMLImageElement&&source.naturalWidth>300)window.sceneReads++;
        return original.call(this,source,...args);
      };
      window.releaseReadCounter=()=>{prototype.drawImage=original};
    });
    await click('#theme');
    await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
    const reads=await p.evaluate(()=>window.sceneReads);
    await click('#theme');
    await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
    assert.equal(await q('#app').getAttribute('data-xg-theme'),'dark');
    assert.equal(await p.evaluate(()=>window.sceneReads),reads,'Returning to a cached theme resampled the image');
    await p.evaluate(()=>window.releaseReadCounter());
  }
  await click('[data-device=desk]');
  assert.equal(await q('[data-device=desk]').getAttribute('aria-pressed'),'true');
  await click('#detail');
  assert.equal(await q('#running').textContent(),'2대');
  await click('#close');
  await q('#glass').press('End');
  await q('#glass').press('ArrowLeft');
  assert((await q('[data-xg-output]').allTextContents()).every(t=>t==='99%'));
  if(width<500) {
    const box=await q('#glass').boundingBox();
    const session=await p.context().newCDPSession(p);
    const touch=(type,x)=>session.send('Input.dispatchTouchEvent',{
      type,touchPoints:x==null?[]:[{x:box.x+box.width*x,y:box.y+box.height/2}]
    });
    await touch('touchStart',.3);await touch('touchMove',.5);await touch('touchEnd');
    assert(Math.abs(Number(await q('#glass').inputValue())-50)<=2,'Touch did not follow thumb');
    await session.detach();
  }
  await click('#settings');await fit(p,'settings');
  await click('#contrast');
  assert.equal(await q('#app').getAttribute('data-xg-contrast'),'more');
  await click('#motion');
  assert.equal(await q('#app').getAttribute('data-xg-motion'),'off');
  await click('#reset');
  assert.equal(await q('#glass').inputValue(),'50');
  await click('#photo');await fit(p,'photos');
  await click('[data-scene=alpine]');
  await click('#photo');await click('#gallery');
  await fit(p,'landscape');
  assert.equal(await q('#location').textContent(),'설산');
  await q('#poster-haze').focus();
  const profile=await q('#poster-haze').evaluate(trackProfile);
  assert(profile.ok,'Knob seam '+JSON.stringify(profile));
  // Drag the actual control. The opaque toolbar must stay stable while the glass changes.
  const track=q('.poster-tools .xg-line'), line=await track.boundingBox();
  const x=value=>line.x+line.width*value/100, y=line.y+line.height/2;
  const palette=()=>track.evaluate(el=>[getComputedStyle(el).color,
    getComputedStyle(el.closest('.poster-tools')).backgroundColor]);
  const startColors=await palette();
  const ink=()=>q('#wordmark').evaluate(el=>getComputedStyle(el).color);
  const startInk=await ink();
  await p.mouse.move(x(50),y);await p.mouse.down();
  for (const value of [22,35,36,50,78,50]) {
    await p.mouse.move(x(value),y,{steps:2});
    await settled(p);
    const actual=Number(await q('#poster-haze').inputValue());
    assert(Math.abs(value-actual)<=1,'Drag position '+actual);
    assert.equal(await q('.poster-tools output').innerText(),actual+'%');
    assert.deepEqual(await palette(),startColors,'Stable controls while changing opacity');
    assert.equal(await ink(),startInk,'Glass text changed color while dragging');
    // A seam measurement needs a straight segment outside the left side of the thumb.
    if(line.width*actual/100>34){
      const moved=await q('#poster-haze').evaluate(trackProfile);
      assert(moved.ok,'Moving knob seam at '+actual+'% '+JSON.stringify(moved));
    }
  }
  await p.mouse.up();
  await click('#next');
  assert.equal(await q('#location').textContent(),'숲길');
  const from=await q('#wordmark').boundingBox();
  await p.keyboard.press('ArrowUp');
  assert((await q('#wordmark').boundingBox()).y<from.y);
  await click('#float');await settled(p);
  await click('#float');
  await p.keyboard.press('Escape');
  assert(!await q('#poster').isVisible());
  await click('[data-go=today]');await fit(p,'tasks');
  await q('#add input').fill('추가한 할 일');
  await q('#add input').press('Enter');
  await q('#tasks input').last().check();
  const filterColors=await p.evaluate(async()=>{
    const active=()=>document.querySelector('[data-filter][aria-pressed=true]');
    const read=()=>getComputedStyle(active()).color;
    const colors=new Set([read()]);
    document.querySelector('[data-filter=done]').click();
    colors.add(read());
    for(let i=0;i<6;i++){await new Promise(ok=>requestAnimationFrame(ok));colors.add(read())}
    return [...colors];
  });
  assert.equal(filterColors.length,1,'A filter label flashed during selection');
  assert.equal(await q('#tasks input').count(),2);
  await click('#theme');await click('#theme');await click('#theme');
  assert.equal(await q('#app').getAttribute('data-xg-theme'),'light');
  await click('[data-go=lens]');await click('[data-pattern=grid]');
  await click('#spectrum');
  assert.equal(await q('#app').getAttribute('data-xg-contrast'),'more');
  await fit(p,'optics lab');
  await q('#pan').press('Home');await click('#play');
  await p.waitForFunction(()=>document.querySelector('#pan').valueAsNumber>0);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.waitForFunction(()=>document.querySelector('#play').disabled);
  await q('#glass').evaluate(el=>el.disabled=true);
  await p.emulateMedia({forcedColors:'active'});
  await p.waitForFunction(()=>document.querySelector('#app').dataset.xgRender==='solid');
  assert(await q('#glass').isDisabled());
  assert(await q('#haze').isDisabled());
  assert.equal(await q('[data-xg-optics]').count(),0);
  await p.emulateMedia({forcedColors:'none',reducedMotion:'no-preference'});
  await p.waitForFunction(()=>document.querySelector('#app').dataset.xgRender==='lens');
  assert(await q('#glass').isDisabled(),'Host disabled state must survive system changes');
  assert(await q('#haze').isEnabled(),'Release temporary accessibility lock');
  await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
  console.log('Demo',width,height,await q('#app').getAttribute('data-xg-engine'));
  await p.close();
}

try {
  if(!process.argv[2])execFileSync(process.env.PYTHON||'python3',
    [fileURLToPath(new URL('./export.py',import.meta.url)),'demo',demo]);
  browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--disable-background-networking','--disable-dev-shm-usage','--host-resolver-rules=MAP * ~NOTFOUND']
  });
  await optics('');await optics('cpu');
  await incremental('');await incremental('cpu');
  await scenes();
  await demoFlow(320,688);
  await demoFlow(393,844,'cpu');
  await demoFlow(1440,900);
  await demoFlow(393,844,'solid');
  assert.deepEqual(errors,[]);
  console.log('OK. Geometry, dispersion, controls, accessibility, fallback and cleanup.');
} finally {
  await browser?.close();
  rmSync(temp,{recursive:true,force:true});
}

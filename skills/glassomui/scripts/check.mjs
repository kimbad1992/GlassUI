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

async function page(width, height, mode = '', style='') {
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
  // The scenes below mount without naming a style. This opens the same scene in another one.
  if(style)await p.addInitScript(style => {
    let real;
    Object.defineProperty(window,'GlassomUI',{configurable:true,get:()=>real,
      set(kit){real={...kit,mount:(root,options)=>kit.mount(root,{style,...options})}}});
  },style);
  if(style==='dew'){
    const add=p.addStyleTag.bind(p);
    p.addStyleTag=async options=>{await add(options);if(options.path===asset('glassomui.css'))await add({path:asset('glassomui-dew.css')})};
  }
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
  for(const [values,label] of [
    [data.caps,'capsule'],
    [data.slab,'slab']
  ])assert(values.every(x=>Number.isFinite(x)&&Math.abs(x)<=2),
    `Vertical edge must stay symmetric without S-twist on ${label}`);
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
async function incremental(mode,style) {
  const p=await page(680,440,mode,style);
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
  console.log('Incremental updates',style||mode||'default',result);
  await p.close();
}

// A light theme must keep the photo intact between panes. Only shadows seen
// through glass need lifting. Cover the cached return path as well as transparent input.
async function daylight(mode,style){
  const p=await page(540,360,mode,style);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const test=await p.evaluate(()=>{
    const root=document.createElement('main');
    document.body.style.margin=0;document.body.append(root);
    root.style.cssText='position:relative;width:540px;height:360px';
    root.innerHTML='<div data-xg-pane style="position:absolute;left:140px;top:84px;width:260px;height:192px;border-radius:20px"></div>';
    const photo=document.createElement('canvas'),probe=document.createElement('canvas');
    photo.width=probe.width=540;photo.height=probe.height=360;
    const ctx=photo.getContext('2d'),read=probe.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#123456';ctx.fillRect(0,0,540,360);
    ctx.fillStyle='#4ac886';ctx.fillRect(430,0,110,360);
    ctx.clearRect(0,280,95,80);
    const ui=GlassomUI.mount(root,{local:true,background:photo,theme:'light',motion:false,opacity:22});
    const sample=()=>{
      ui.render();
      read.drawImage(root.querySelector('.xg-surface'),0,0);
      const at=(x,y)=>Array.from(read.getImageData(x,y,1,1).data);
      return [at(34,22),at(482,306),at(270,180),at(42,310)];
    };
    const first=sample();
    ui.update({theme:'dark'});ui.render();
    ui.update({theme:'light'});
    const again=sample(),engine=ui.engine,actual=ui.style;
    ui.destroy();
    return {first,again,engine,actual,leaked:root.hasAttribute('data-xg-background')};
  });
  await p.close();
  if(test.engine==='basic'||(style==='dew'&&test.engine!=='webgl2'))return;
  assert.equal(test.actual,style);
  const [shade,sun,pane,hole]=test.first;
  for(const [pixel,color] of [[shade,[18,52,86,255]],[sun,[74,200,134,255]]])
    assert(pixel.every((c,i)=>Math.abs(c-color[i])<=2),'Photo washed out '+pixel);
  assert(pane[1]>=125&&pane[1]<231,'Keep shadows legible under glass '+pane);
  assert(hole[0]>180&&hole[2]>215&&hole[3]===255,'Transparent image lost its backing '+hole);
  assert.deepEqual(test.again,test.first,'Re-entering light mode changed photo colors');
  assert.equal(test.leaked,false);
  console.log('Daylight',test.engine,test.actual,shade,sun,pane);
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

// With WebGL 2 the renderer also draws the lenses of the controls. While the opacity moves, the legibility tint is a layer of its own.
async function controls() {
  const p=await page(520,420);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addStyleTag({content:'.turned>.xg-knob{transform:translateX(12px) rotate(180deg)!important}'});
  await p.addScriptTag({path:asset('glassomui.js')});
  const result=await p.evaluate(async()=>{
    // Changes that follow each other quickly are one movement. A clock of its own keeps slow computers from splitting it.
    let clock=0;performance.now=()=>clock;
    const root=document.createElement('main');
    root.style.cssText='width:480px;height:400px;position:relative';
    document.body.style.margin=0;document.body.append(root);
    const box=(top,extra='')=>`position:absolute;left:20px;top:${top}px;width:440px;height:80px;border-radius:20px;${extra}`;
    root.innerHTML=`<section data-xg-pane style="${box(20)}"></section>
      <section data-xg-pane style="${box(120,'background:transparent')}"></section>
      <section data-xg-pane style="${box(220,'--xg-shade:.5')}"></section>
      <div style="position:absolute;left:40px;top:310px"><p id="note" style="margin:0;font:10px/10px sans-serif"></p>
        <div data-xg-tabs style="width:400px;height:56px;display:flex">
        <button aria-pressed="true" style="flex:1">A</button><button aria-pressed="false" style="flex:1">B</button></div></div>
      <button data-xg-switch role="switch" aria-checked="false" aria-label="S" class="turned" style="position:absolute;left:200px;top:38px"></button>
      <div data-xg-opacity style="position:absolute;left:280px;top:38px;width:160px"><input type="range" min="0" max="100" value="0" aria-label="O"></div>`;
    const stripes=(c,w,h)=>{c.fillStyle='#777';c.fillRect(0,0,w,h);c.fillStyle='#fff';for(let x=0;x<w;x+=16)c.fillRect(x,300,8,100)};
    const ui=GlassomUI.mount(root,{local:true,theme:'dark',background:stripes,opacity:0,motion:false});
    if(ui.engine!=='webgl2'){ui.destroy();return {engine:'skipped'}}
    const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const surface=root.querySelector('.xg-surface'),copy=document.createElement('canvas');
    copy.width=surface.width;copy.height=surface.height;
    const c=copy.getContext('2d',{willReadFrequently:true});
    const read=()=>{ui.render();c.drawImage(surface,0,0);return (x,y,w=1,h=1)=>c.getImageData(x,y,w,h).data};
    await frame();await frame();
    // No control may ask the browser to filter whatever is behind it.
    const filters=document.querySelectorAll('svg filter').length+
      [...root.querySelectorAll('.xg-glass')].filter(el=>getComputedStyle(el,'::before').backdropFilter!=='none').length;
    // The selection lens bends the stripes below it and leaves the rest alone.
    const row=()=>[...read()(20,338,440,1)],drop=root.querySelector('.xg-lens');
    const bent=row();drop.style.visibility='hidden';
    const straight=row();drop.style.visibility='';
    const moved=(from,to)=>Math.max(...bent.slice(4*from,4*to).map((v,i)=>Math.abs(v-straight[4*from+i])));
    const lens=[moved(24,216),moved(224,416)];
    // An app may turn the knob of its switch or put a symbol inside. The library adds nothing that could cover it.
    const button=root.querySelector('.turned'),symbol=document.createElement('i');
    symbol.textContent='+';button.prepend(symbol);ui.refresh();await frame();await frame();
    const decorated=[root.dataset.xgRender,!!button.querySelector('.xg-field'),button.firstElementChild===symbol];
    // While the opacity moves, default panes carry their tint in a layer. Panes with their own background stay with CSS.
    const input=root.querySelector('input'),thumb=root.querySelector('.xg-thumb'),panes=[...root.querySelectorAll('[data-xg-pane]')];
    const tinted=()=>panes.map(el=>el.hasAttribute('data-xg-tinted'));
    const start=root.style.getPropertyValue('--xg-veil'),from=thumb.getBoundingClientRect().left;
    const set=async v=>{clock+=20;input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(done=>requestAnimationFrame(done))};
    const once=(await set(10),tinted());
    await set(30);await set(40);
    const during=[tinted(),root.style.getPropertyValue('--xg-veil')!=='0.4',thumb.getBoundingClientRect().left-from>30];
    // The bent bar is drawn in the same frame as the thumb it belongs to, also when a frame without input lies in between.
    const bar=()=>root.querySelector('.xg-curve').toDataURL();
    let late=0;
    for(const v of [44,52,60,48]){await set(v);const seen=bar();await frame();if(seen!==bar())late++}
    await new Promise(done=>setTimeout(done,320));
    const settled=[tinted(),root.style.getPropertyValue('--xg-veil'),panes.map(el=>getComputedStyle(el).backgroundColor!=='rgba(0, 0, 0, 0)')];
    ui.destroy();
    return {engine:'webgl2',start,filters,lens,decorated,once,during,late,settled,
      left:[...root.querySelector('[data-xg-opacity]').style].filter(name=>name.startsWith('--xg')).length+root.querySelectorAll('[data-xg-tinted]').length+
        panes.filter(el=>el.style.getPropertyValue('--xg-tint')).length};
  });
  console.log('Controls',JSON.stringify(result));
  if(result.engine==='webgl2'){
    assert.equal(result.filters,0,'Controls must not need a backdrop filter');
    assert(result.lens[0]>40 && result.lens[1]<=1,'Only the selected tab may bend the background '+result.lens);
    assert.deepEqual(result.decorated,['lens',false,true],'A decorated switch must keep its symbol and the glass');
    assert.deepEqual(result.once,[false,false,false],'A single change must stay with CSS');
    assert.deepEqual(result.during,[[true,false,true],true,true],'Only default panes may get a tint layer while dragging');
    assert.equal(result.late,0,'The bar must be drawn for the present position of the thumb');
    assert.deepEqual(result.settled,[[false,false,false],'0.48',[true,false,true]],'CSS must take over after the movement');
    assert.equal(result.left,0,'Unmount must clean the page');
  }
  await p.close();
}

// The end of a movement hands the tint back to CSS. Nobody may see that, whatever the app has made of its panes.
async function tint() {
  const p=await page(640,1010);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addStyleTag({path:asset('glassomui-kit.css')});
  await p.addStyleTag({content:`body{margin:0}main{position:relative;width:640px;height:1010px;color:#fff;font:14px/1.3 sans-serif}
    main>:not(canvas){position:absolute!important;width:180px;height:110px;box-sizing:border-box}.photo{background:linear-gradient(#ffd24a,#ff6a3d)}
    .mark::before{content:"";position:absolute;right:12px;top:12px;width:20px;height:20px;background:#3d6}.tile[aria-pressed=true]{background:#fff}
    .slow{transition:all .4s}.drag .slow{transition:none}.ring{box-shadow:inset 0 0 0 4px #fff}.odd{display:flex}.odd::before{position:relative}.pale::before{opacity:1}`});
  await p.addScriptTag({path:asset('glassomui.js')});
  const seen=await p.evaluate(async()=>{
    // Keep the picture of the movement until the test releases it.
    let clock=0;performance.now=()=>clock;
    const later=window.setTimeout;window.finish=()=>{};
    window.setTimeout=(fn,ms,...rest)=>ms===160?(window.finish=fn,0):later(fn,ms,...rest);
    const root=document.createElement('main');root.className='drag';document.body.append(root);
    const box=(x,y,style='',attributes='data-xg-pane',inside='Text')=>`<div ${attributes} style="left:${x}px;top:${y}px;${style}">${inside}</div>`;
    root.innerHTML=box(20.4,20.6)+box(150,90,'width:80px;height:80px','data-xg-pane="circle"')+
      box(250,20,'','class="photo"')+box(260,80,'width:150px;height:40px','data-xg-pane="pill"')+
      box(450,20,'background:transparent')+box(20,200,'--xg-shade:.4')+box(230,200,'overflow:hidden;border-radius:40px')+
      box(450,200,'','data-xg-pane class="mark"')+box(20,330,'border:4px solid rgb(255 255 255/.4)')+box(230,330,'rotate:.3deg')+
      box(450,330,'clip-path:circle(40%)')+box(20,460,'height:60px','data-xg-pane class="tile" aria-pressed="false"')+
      box(230,460,'height:60px;border:2px solid rgb(255 255 255/.4)','data-xg-float')+
      box(450,460,'height:60px;opacity:.7')+box(20,540,'height:60px','data-xg-pane class="ring"')+
      box(230,540,'height:60px;border-radius:0','data-xg-pane id="basic"')+box(450,540,'height:60px','data-xg-pane class="slow"')+
      box(20,620,'height:60px;padding:16px','data-xg-pane','<p data-xg-float style="margin:0;height:28px">Text</p>')+
      box(230,620,'height:60px','data-xg-pane id="hide"')+box(450,620.3,'height:40.4px','data-xg-pane id="move"')+
      `<input data-xg-pane value="Text" aria-label="I" style="left:20px;top:692px;height:44px;border:0">`+box(230,692,'height:50px','data-xg-pane id="frame"')+
      box(20,756,'height:50px;overflow-x:clip')+box(230,756,'height:50px;translate:.4px .4px')+box(450,756,'height:50px','data-xg-pane id="dark"')+
      box(20,820,'height:50px','data-xg-pane class="xg-card" id="card"')+
      box(230,820,'height:50px','data-xg-pane id="holder"','<div class="xg-opacity-bar">Bar</div>')+box(450,820,'height:50px','data-xg-pane="pill" class="xg-hero"')+
      box(20,880,'height:50px','data-xg-pane class="odd"')+box(230,880,'height:50px','data-xg-pane class="pale"')+
      box(450,880,'height:50px;padding:0;background:none','class="xg-card"','<div data-xg-pane id="inner" style="height:40px">In</div>')+
      box(20,940,'height:56px;width:300px','data-xg-pane="pill" data-xg-tabs class="xg-nav xg-nav--inline"','<button aria-pressed="true">A</button><button aria-pressed="false">B</button>');
    const sky=(c,w,h)=>{const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#7fb4e8');g.addColorStop(1,'#e8a06a');c.fillStyle=g;c.fillRect(0,0,w,h)};
    const ui=window.ui=GlassomUI.mount(root,{local:true,theme:'dark',opacity:0,background:sky});
    if(ui.engine!=='webgl2')return null;
    const frame=()=>new Promise(done=>requestAnimationFrame(done)),step=async opacity=>{clock+=20;ui.update({opacity});await frame()};
    await frame();await frame();
    for(const opacity of [1,2,4,9,18,30,44])await step(opacity);
    const tinted=root.querySelectorAll('[data-xg-tinted]').length;
    // The kit paints its own tint on cards. It may move into the layer. A bar or a bed that reads the tint keeps its pane
    // with CSS, and so does a rule of the app that would change the layer.
    const kit=['#card','.xg-hero','#inner','#holder','.xg-nav','.odd','.pale'].map(name=>root.querySelector(name).hasAttribute('data-xg-tinted'));
    // An app may restyle, hide, move and copy panes during the movement, or write their whole style attribute.
    const [hide,move,edge]=['#hide','#move','#frame'].map(id=>root.querySelector(id)),copy=move.cloneNode(true);
    root.querySelector('.tile').ariaPressed='true';hide.style.visibility='hidden';move.style.top='620.7px';edge.className='ring';
    root.querySelector('#dark').style.setProperty('--xg-shade','.5');
    copy.id='';copy.style.top='692px';root.append(copy);
    await step(52);
    const first=root.querySelector('[data-xg-tinted]');first.style.cssText=first.style.cssText.replace(/--xg-tint:[^;]*;/,'');
    await null;const kept=first.style.getPropertyValue('--xg-tint')!=='';
    await step(60);await frame();await frame();
    return {tinted,kept,kit};
  });
  if(!seen){await p.close();return}
  const session=await p.context().newCDPSession(p),shot=async()=>(await session.send('Page.captureScreenshot',{format:'png'})).data;
  const moving=await shot();
  await p.evaluate(()=>{document.querySelector('main').className='';finish();return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
  // Browsers smooth round corners a little differently in a layer, most of all in a clipped one. A few pixels may differ.
  const result=await p.evaluate(compare,[moving,await shot(),[230,200,180,110]]);
  const left=await p.evaluate(()=>document.querySelectorAll('[data-xg-tinted],[style*="--xg-tint"]').length);
  console.log('Tint layers',JSON.stringify(seen),JSON.stringify(result),left);
  assert(seen.tinted>=10,'Default panes must get a tint layer '+seen.tinted);
  assert.deepEqual(seen.kit,[true,true,true,false,false,false,false],'Only panes that look the same may get a tint layer');
  assert(seen.kept,'A tint that the app has erased must be back before the next picture');
  assert(!result.count && result.faint<=300 && result.apart<=20,'The picture must not change when a movement ends '+JSON.stringify(result));
  assert.equal(left,0,'Nothing of the movement may stay on the panes');
  const tones=await p.evaluate(()=>['#basic','#inner','#card'].map(name=>getComputedStyle(document.querySelector(name)).backgroundColor));
  assert(tones[0]===tones[1] && tones[0]!==tones[2],'The extra tint of a card must not reach the panes inside it '+tones);
  // Pressing the slider makes the layers ready before the first movement. They stay while the finger rests.
  await p.evaluate(async()=>{
    window.after=async()=>{for(let n=0;n<2;n++)await new Promise(done=>requestAnimationFrame(done));return document.querySelectorAll('[data-xg-tinted]').length};
    const hide=document.querySelector('#hide');
    hide.insertAdjacentHTML('afterend','<div data-xg-opacity style="left:230px;top:620px;height:44px"><input type="range" min="0" max="100" value="50" aria-label="O"></div>');
    hide.remove();ui.update({opacity:50});await after();finish();
  });
  const press={before:await p.evaluate(()=>after())};
  await p.mouse.move(320,642);await p.mouse.down();
  press.down=await p.evaluate(()=>after());
  press.opacity=await p.evaluate(()=>ui.opacity);
  await p.mouse.move(350,642);
  press.moved=await p.evaluate(async()=>{await after();return ui.opacity});
  // While the finger rests, app elements outside the glass must already read the new value.
  // The thumb has a short animation. Wait for it, because its frames would hide a missing redraw.
  press.rest=await p.evaluate(async()=>{await new Promise(done=>setTimeout(done,450));finish();return after()});
  press.veil=await p.evaluate(()=>100*getComputedStyle(document.querySelector('main')).getPropertyValue('--xg-veil'));
  await p.mouse.up();
  press.up=await p.evaluate(()=>{finish();return after()});
  console.log('Pressed slider',JSON.stringify(press));
  assert.deepEqual([press.before,press.up,press.opacity],[0,0,50],'Pressing alone changes nothing that stays');
  assert(press.down>=10,'Pressing the slider must prepare the tint layers');
  assert.equal(press.rest,press.down,'The tint layers must stay until the slider is released');
  assert(press.moved>50&&Math.abs(press.veil-press.moved)<.01,'A resting finger must not keep the root on the old opacity '+JSON.stringify(press));
  await p.close();
}
// The optional area is judged apart from the rest of the picture.
async function compare([before,after,area]) {
  const [a,b]=await Promise.all([before,after].map(async data=>{
    const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
    const g=c.getContext('2d');g.drawImage(image,0,0);return g.getImageData(0,0,c.width,c.height);
  }));
  let worst=0,count=0,faint=0,apart=0;
  for(let i=0;i<a.data.length;i++){
    const d=Math.abs(a.data[i]-b.data[i]),x=(i>>2)%a.width,y=Math.floor((i>>2)/a.width);
    if(area&&x>=area[0]&&x<area[0]+area[2]&&y>=area[1]&&y<area[1]+area[3]){apart=Math.max(apart,d);continue}
    if(d>worst)worst=d;if(d>24)count++;if(d>6)faint++;
  }
  return area?{worst,count,faint,apart}:{worst,count,faint};
}

// The library decides by itself when to draw. After every change its picture must match a forced redraw.
async function redraws(style) {
  const p=await page(560,470,'',style);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addStyleTag({content:`body{margin:0}main{position:relative;width:560px;height:470px;overflow:hidden}
    main *{box-sizing:border-box}[data-xg-tabs]{display:flex;width:300px;height:50px}[data-xg-tabs] button{flex:1;border:0;background:none}
    .card{position:absolute;left:20px;top:16px;width:340px;height:280px;border-radius:26px;padding:18px}.card.low{top:60px}
    .box{height:46px;overflow:auto;width:100px}.box i{display:block;height:20px}aside{position:absolute!important;left:20px;top:380px;width:330px;height:70px;padding:10px 15px}
    *,::before,::after{border:0 solid}.wide #group{margin-left:18px}#group[data-state=open]{margin-left:30px}.closed{height:0;overflow:hidden}`});
  await p.addScriptTag({path:asset('glassomui.js')});
  const engine=await p.evaluate(()=>{
    const root=document.createElement('main');document.body.append(root);
    const tabs=n=>`<div data-xg-tabs>${Array.from({length:n},(_,i)=>`<button aria-pressed="${!i}">${i}</button>`).join('')}</div>`;
    root.innerHTML=`<section data-xg-pane class="card"><p id="note" style="margin:0 0 8px;font:14px/20px sans-serif">One line</p><div id="shell"></div><div id="group">${tabs(3)}
      <button data-xg-switch role="switch" aria-checked="false" aria-label="S"></button></div>
      <div data-xg-opacity style="width:200px"><input type="range" min="0" max="100" aria-label="O"></div>
      <div class="box"><i></i><button data-xg-switch role="switch" aria-checked="true" aria-label="T"></button><i></i><i></i></div></section>
      <aside data-xg-float="pill">${tabs(2)}</aside>
      <div id="free" style="position:absolute;left:390px;top:150px;width:150px;height:0;overflow-x:clip">${tabs(2)}</div>`;
    root.querySelector('#shell').attachShadow({mode:'open'}).innerHTML='<div></div>';
    window.stripes=(c,w,h)=>{c.fillStyle='#31577c';c.fillRect(0,0,w,h);for(let x=0;x<w;x+=18){c.fillStyle=x%36?'#ffd36a':'#f4f8ff';c.fillRect(x,0,7,h)}};
    window.ui=GlassomUI.mount(root,{local:true,theme:'dark',opacity:12,background:stripes});
    window.root=root;window.$=s=>root.querySelector(s);
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    window.settle=async()=>{
      await frame();await frame();
      await Promise.allSettled(document.getAnimations().map(a=>a.finished));
      await new Promise(done=>setTimeout(done,200));await frame();await frame();
      // A raised knob of Dew sinks back after it has arrived.
      for(let calm=0;ui.style==='dew'&&calm<6;){const drawn=draws;await frame();calm=drawn===draws&&!document.getAnimations().some(a=>a.playState==='running')?calm+1:0}
    };
    // Count drawn frames through WebGL itself.
    window.draws=0;
    const proto=WebGL2RenderingContext.prototype,draw=proto.drawArraysInstanced;
    proto.drawArraysInstanced=function(...a){window.draws++;return draw.apply(this,a)};
    return ui.engine;
  });
  if(engine!=='webgl2'){await p.close();return}
  // page.screenshot() edits styles while it works. That would wake the library and hide a missing redraw.
  const session=await p.context().newCDPSession(p);
  const shot=async()=>(await session.send('Page.captureScreenshot',{format:'png'})).data;
  const settle=()=>p.evaluate(()=>settle());
  const steps={
    'a class that moves a pane':()=>$('.card').classList.add('low'),
    'a rounder pane of the same size':()=>{$('.card').style.borderRadius='64px'},
    'a longer text above the controls':()=>{$('#note').firstChild.data='Several words that need more than a single line because the message has grown'},
    'another tab':()=>{const [a,,c]=root.querySelectorAll('.card [data-xg-tabs] button');a.ariaPressed='false';c.ariaPressed='true'},
    'another tab in a float':()=>{const [a,b]=root.querySelectorAll('aside button');a.ariaPressed='false';b.ariaPressed='true'},
    'a switch':()=>{$('[data-xg-switch]').ariaChecked='true'},
    'an inner scroll':()=>{$('.box').scrollTop=24},
    'an inner scroll together with the page':()=>{document.body.style.height='1500px';$('.box').scrollTop-=7;scrollTo(0,30)},
    'the page back at its top':()=>{scrollTo(0,0);document.body.style.height=''},
    'a class outside the root':()=>{document.documentElement.className='wide'},
    'a state attribute':()=>{$('#group').dataset.state='open'},
    'an animation started by a script':()=>{$('#note').before(document.createElement('hr'));$('hr').style.height='20px';
      $('#group').animate([{transform:'translateY(-20px)'},{transform:'none'}],240)},
    'an animation that no event announces':()=>{$('#group').animate([{translate:'0 0'},{translate:'14px 0'}],{duration:200,fill:'forwards'})},
    'a web component that grows':()=>{$('#shell').shadowRoot.firstChild.style.height='14px'},
    'a new style sheet':()=>{const sheet=new CSSStyleSheet();sheet.replaceSync('#group{padding-top:9px}');document.adoptedStyleSheets=[sheet]},
    'a scripted reveal':()=>{$('#group').style.marginTop='7px';$('#group').animate([{clipPath:'inset(0 0 100% 0)'},{clipPath:'inset(0)'}],200)},
    'a scripted fade on a busy page':async()=>{
      $('#group').style.marginTop='13px';$('#group').animate([{opacity:0},{opacity:1}],200);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      for(const end=performance.now()+260;performance.now()<end;);
    },
    'a collapsed group':()=>$('#group').classList.add('closed'),
    'an open group':()=>$('#group').classList.remove('closed'),
    'a clipped group':()=>{$('#group').style.clipPath='inset(0 0 100% 0)'},
    'a visible group':()=>{$('#group').style.clipPath=''},
    'a faded group':()=>{$('#group').style.opacity=.4},
    'the opacity':()=>ui.update({opacity:45}),
    'contrast at full opacity':()=>ui.update({opacity:100,contrast:true}),
    'the theme':()=>ui.update({theme:'light',opacity:12,contrast:false}),
    'a removed control':()=>$('.card [data-xg-tabs]').remove(),
    'a new background':()=>ui.update({background:(c,w,h)=>{stripes(c,w,h);c.fillStyle='#b33';c.fillRect(0,h/2,w,30)}})
  };
  await settle();
  const seen=[];
  for(const [name,change] of Object.entries(steps)){
    const before=await shot();
    await p.evaluate(change);await settle();
    const own=await shot();
    await p.evaluate(()=>{ui.render()});await settle();
    const forced=await p.evaluate(compare,[own,await shot()]),visible=await p.evaluate(compare,[before,own]);
    seen.push([name,forced.worst,visible.count]);
    assert(forced.worst<=2,`${name} left a stale picture ${JSON.stringify(forced)}`);
    assert(visible.count>40,name+' did not change the picture');
  }
  if(style){console.log('Redraws',style,JSON.stringify(seen));await p.close();return}
  // The library draws the bar of a slider itself. It must take the colour that the app sets while it runs.
  const bar=await p.evaluate(async()=>{
    ui.update({opacity:60});await settle();
    document.documentElement.style.setProperty('--xg-brand-progress','#0a7d4f');await settle();
    const field=$('[data-xg-opacity] .xg-field'),scale=field.width/field.clientWidth;
    const [r,g,b]=field.getContext('2d').getImageData(Math.round(30*scale),Math.round(field.height/2),1,1).data;
    const colours=[`rgb(${r}, ${g}, ${b})`,getComputedStyle($('.xg-line')).color];
    document.documentElement.style.removeProperty('--xg-brand-progress');ui.update({opacity:12});await settle();
    return colours;
  });
  assert.deepEqual(bar,['rgb(10, 125, 79)','rgb(10, 125, 79)'],'The bar of a slider must follow the brand colour');
  // Lenses keep up with their controls while they slide, and rest afterwards.
  const slide=await p.evaluate(async()=>{
    const [a,b]=root.querySelectorAll('aside button');await settle();
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    a.ariaPressed='true';b.ariaPressed='false';await frame();await frame();
    let frames=0,drawn=0;
    while($('aside .xg-lens').getAnimations().length){window.draws=0;await frame();frames++;if(window.draws)drawn++}
    await settle();
    window.draws=0;await new Promise(done=>setTimeout(done,150));
    return {frames,drawn,idle:window.draws};
  });
  assert(slide.frames>1 && slide.drawn>=slide.frames-2 && !slide.idle,'Drawing must follow a sliding lens and then stop '+JSON.stringify(slide));
  // A web component may push the controls far away, frame by frame and without any event. The library has to keep looking until it stops.
  const pushed=await p.evaluate(async()=>{
    const inner=$('#shell').shadowRoot.firstChild,height=inner.style.height,frame=()=>new Promise(done=>requestAnimationFrame(done));
    let drawn=0;await settle();
    for(let n=0;n<44;n++){inner.style.height=14+4*n+'px';window.draws=0;await frame();if(window.draws)drawn++}
    inner.style.height=height;await settle();
    return drawn;
  });
  console.log('Pushed',pushed);
  assert(pushed>=30,'Drawing must follow controls that move without an event '+pushed);
  // The same for controls that a script moves step by step, also while something else keeps the library busy.
  // What a frame shows must equal a forced drawing in that frame.
  const late=await p.evaluate(async()=>{
    const row=$('aside [data-xg-tabs]'),button=$('.box [data-xg-switch]'),copy=document.createElement('canvas'),late=[];
    const c=copy.getContext('2d',{willReadFrequently:true}),after=new MessageChannel();
    const read=canvas=>{copy.width=canvas.width;copy.height=canvas.height;c.drawImage(canvas,0,0);return c.getImageData(0,0,copy.width,copy.height).data};
    const look=(name,canvas)=>{
      const seen=read(canvas);ui.render();
      if(read(canvas).some((v,i)=>Math.abs(v-seen[i])>3))late.push(name);
    };
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    for(const busy of [false,true])for(const last of [3,4,5,6]){
      if(busy){button.ariaChecked=String(button.ariaChecked!=='true');await frame()}
      await new Promise(done=>{
        let n=0;
        // Look when every callback of the last frame has run.
        after.port1.onmessage=()=>{look([busy,last],$('aside .xg-wash'));done()};
        requestAnimationFrame(function push(){row.style.translate=6*++n+'px';if(n<last)requestAnimationFrame(push);else after.port2.postMessage(0)});
      });
      row.style.translate='';await settle();
    }
    // Whatever the page itself announces is drawn in the very next frame.
    const changes={text:()=>{$('#note').firstChild.data='Short'},state:()=>{$('#group').dataset.state=''},
      outside:()=>{document.documentElement.className=''},style:()=>{$('#group').style.marginTop='12px'}};
    for(const [name,change] of Object.entries(changes)){
      // The library hears of it in a microtask and draws first. The WebGL canvas can only be read in that frame.
      change();await null;await null;await frame();look(name,$('.xg-surface'));await settle();
    }
    return late;
  });
  assert.deepEqual(late,[],'A lens must not trail its control');
  // An app may call render() on every frame of an animation. A local canvas scrolls with the page. Neither may cost extra drawings.
  const passes=await p.evaluate(async()=>{
    const frame=()=>new Promise(done=>requestAnimationFrame(done)),card=$('.card');
    window.draws=0;ui.render();const once=window.draws;await settle();
    const slide=card.animate([{transform:'none'},{transform:'translateY(30px)'}],{duration:4e3});
    await frame();await frame();window.draws=0;let n=0;
    await new Promise(done=>requestAnimationFrame(function loop(){ui.render();if(++n<12)requestAnimationFrame(loop);else done()}));
    const loop=window.draws/once/n;
    slide.cancel();await settle();
    document.body.style.height='1500px';await settle();window.draws=0;
    for(const y of [30,60,90,45,0]){scrollTo(0,y);await frame();await frame()}
    const scroll=window.draws;document.body.style.height='';await settle();
    // The canvas is carried along when the whole root floats.
    const float=root.animate([{transform:'none'},{transform:'translateY(-9px) rotate(1deg)'}],{duration:900,iterations:Infinity,direction:'alternate'});
    ui.refresh();await new Promise(done=>setTimeout(done,400));window.draws=0;await new Promise(done=>setTimeout(done,500));
    const floating=window.draws;float.cancel();await settle();
    return {loop,scroll,floating};
  });
  console.log('Passes',JSON.stringify(passes));
  assert(passes.loop<1.2,'One render() call per frame must draw once per frame '+passes.loop);
  assert.equal(passes.scroll,0,'A local root must not draw while the page scrolls');
  assert.equal(passes.floating,0,'A root that floats as a whole must not draw');
  // Every kind of lens bends the stripes, also in a float, and never outside the box that clips it.
  const lenses=await p.evaluate(async()=>{
    ui.update({theme:'dark',opacity:0,contrast:true,background:stripes});await settle();
    const surface=$('.xg-surface'),copy=document.createElement('canvas'),c=copy.getContext('2d',{willReadFrequently:true});
    const area=(canvas,x,y,w,h)=>{ui.render();copy.width=canvas.width;copy.height=canvas.height;c.drawImage(canvas,0,0);return c.getImageData(x,y,w,h).data};
    const change=(lens,canvas,origin,grow=0)=>{
      const o=origin.getBoundingClientRect(),r=lens.getBoundingClientRect(),box=[r.left-o.left-grow,r.top-o.top-grow,r.width+2*grow,r.height+2*grow].map(Math.round);
      const on=area(canvas,...box);lens.style.visibility='hidden';const off=area(canvas,...box);lens.style.visibility='';
      let worst=0,row=-1;on.forEach((v,i)=>{const d=Math.abs(v-off[i]);if(d>worst)worst=d;if(d>8)row=Math.max(row,Math.floor(i/4/box[2]))});
      return {worst,last:box[1]+row};
    };
    const [first,second]=root.querySelectorAll('.card .xg-knob'),aside=$('aside');
    const box=$('.box');box.scrollTop=0;await settle();
    const inner=second.getBoundingClientRect().bottom>box.getBoundingClientRect().bottom+2;
    return {knob:change(first,surface,root).worst,thumb:change($('.xg-thumb'),surface,root).worst,free:change($('#free .xg-lens'),surface,root).worst,
      float:change($('aside .xg-lens'),$('aside .xg-wash'),aside).worst,
      clipped:inner&&change(second,surface,root,3).last<=Math.ceil(box.getBoundingClientRect().bottom-root.getBoundingClientRect().top)};
  });
  console.log('Redraws',JSON.stringify(seen),JSON.stringify(slide),JSON.stringify(lenses));
  assert(lenses.knob>20 && lenses.thumb>20 && lenses.float>20 && lenses.free>20,'Every lens must bend the background '+JSON.stringify(lenses));
  assert(lenses.clipped,'A lens must stay inside its scroll container');
  // At rest every element of the app reads the same values as the root.
  const stale=await p.evaluate(()=>{
    const names=['--xg-veil','--xg-frost','--xg-legibility'],value=(el,name)=>getComputedStyle(el).getPropertyValue(name).trim();
    return [...root.querySelectorAll('[data-xg-pane],[data-xg-float],[data-xg-tabs],[data-xg-opacity]')].flatMap(el=>
      names.filter(name=>value(el,name)!==value(root,name)).map(name=>[el.className||el.tagName,name,value(el,name),value(root,name)]));
  });
  assert.deepEqual(stale,[],'No element may keep a variable of an earlier opacity');
  // A hidden control leaves nothing behind. In a scaled float the lens stays below its control.
  const placed=await p.evaluate(async()=>{
    const aside=$('aside'),wash=$('aside .xg-wash'),tabs=$('aside [data-xg-tabs]'),lens=$('aside .xg-lens'),copy=document.createElement('canvas');
    const c=copy.getContext('2d',{willReadFrequently:true});
    const read=async()=>{await settle();ui.render();copy.width=wash.width;copy.height=wash.height;c.drawImage(wash,0,0);return c.getImageData(0,0,copy.width,copy.height).data};
    // Fine stripes show the bend up to the very edge of the lens.
    ui.update({background:(g,w,h)=>{for(let x=0;x<w;x+=4){g.fillStyle=x%8?'#31577c':'#ffd36a';g.fillRect(x,0,4,h)}}});
    const columns=(a,b)=>{let l=1e9,r=-1;for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])>8){const x=i/4%copy.width;l=Math.min(l,x);r=Math.max(r,x)}return [l,r]};
    aside.style.transform='scale(.8)';
    const on=await read();tabs.style.display='none';const gone=await read();tabs.style.display='';
    // Whatever way the app hides a control. A half transparent one keeps half of the effect.
    const ghosts=[],strongest=a=>a.reduce((worst,v,i)=>Math.max(worst,Math.abs(v-gone[i])),0);
    for(const [name,value] of [['visibility','hidden'],['opacity','0'],['filter','opacity(0)'],['clipPath','inset(0 0 100% 0)'],['maskImage','linear-gradient(transparent,transparent)']]){
      tabs.style[name]=value;if(strongest(await read())>2)ghosts.push(name);tabs.style[name]='';
    }
    tabs.style.opacity=.5;const half=strongest(await read())/strongest(on);tabs.style.opacity='';await settle();
    const left=tabs.offsetLeft+lens.offsetLeft,seen=columns(on,gone);
    return {ghosts,half,offset:[seen[0]-left,seen[1]-left-lens.offsetWidth]};
  });
  console.log('Placed',JSON.stringify(placed));
  assert.deepEqual(placed.ghosts,[],'A hidden control must not bend the background');
  assert(Math.abs(placed.half-.5)<.08,'A lens must fade with its control '+placed.half);
  assert(placed.offset.every(v=>Math.abs(v)<=4),'A lens must stay below its control in a scaled float '+placed.offset);
  await p.close();
}

// Neighbouring pieces must meet exactly. Every scene is drawn over two clear colours. A pixel that is not fully painted differs.
async function gaps(deviceScaleFactor) {
  const p=await browser.newPage({viewport:{width:640,height:460},deviceScaleFactor});
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const result=await p.evaluate(()=>{
    document.body.style.margin=0;
    const root=document.createElement('main');
    root.style.cssText='position:relative;width:611px;height:433px;overflow:hidden';document.body.append(root);
    const panes=Array.from({length:4},()=>{const el=document.createElement('div');el.dataset.xgPane='';el.style.position='absolute';root.append(el);return el});
    const ui=GlassomUI.mount(root,{local:true,theme:'light',opacity:30,background:(g,w,h)=>{g.fillStyle='#bcd';g.fillRect(0,0,w,h)}});
    if(ui.engine!=='webgl2'){ui.destroy();return 0}
    const canvas=root.querySelector('.xg-surface'),gl=canvas.getContext('webgl2');
    const bytes=[0,1].map(()=>new Uint8Array(4*canvas.width*canvas.height));
    let seed=7,count=0;
    const random=(a,b)=>{seed=(seed*1103515245+12345)&0x7fffffff;return a+(b-a)*seed/0x7fffffff};
    for(let n=0;n<260;n++){
      panes.forEach((el,i)=>{
        // Put the inner edge of the glass on the rounding limit of a pixel centre. Offsets are multiples of 1/64 px.
        const at=[random(0,350),random(0,230)].map(v=>Math.round(v*64)/64),from=at[i%2],q=devicePixelRatio;
        const edge=(Math.floor((from+random(2,24))*q)+.5+(i%3-1)/512)/q;
        const radius=(edge-from-1.5*Math.max(611/canvas.width,433/canvas.height))/.293;
        Object.assign(el.style,{left:at[0]+'px',top:at[1]+'px',width:'230px',height:'190px',borderRadius:Math.max(1,radius)+'px'});
      });
      bytes.forEach((out,green)=>{
        gl.clearColor(1-green,green,1-green,1);gl.clear(gl.COLOR_BUFFER_BIT);
        ui.render();
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,out);
      });
      for(let i=1;i<bytes[0].length;i+=4)if(Math.abs(bytes[0][i]-bytes[1][i])>2)count++;
    }
    ui.destroy();
    return count;
  });
  console.log('Unpainted pixels at',deviceScaleFactor,result);
  assert.equal(result,0,'Every pixel must be painted');
  await p.close();
}

// A new theme spreads from the click over the old scene. The picture must be right in the middle, at the end and without WebGL errors.
async function ripple(style) {
  const p=await page(420,640,'',style),warnings=[];
  p.on('console',m=>{if(/INVALID_/.test(m.text()))warnings.push(m.text())});
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const engine=await p.evaluate(()=>{
    window.clock=0;performance.now=()=>clock;
    document.body.style.margin=0;
    const root=document.createElement('main');root.style.height='640px';document.body.append(root);
    root.innerHTML=`<section data-xg-pane style="margin:20px;height:90px;padding:20px;box-sizing:border-box"><button data-xg-switch role="switch" aria-checked="false" aria-label="T"></button><div data-xg-opacity style="display:inline-grid;width:220px;margin-left:20px"><input type="range" aria-label="O"></div></section>`;
    // The bright picture takes a while to draw. That time must not be taken from the transition.
    window.ui=GlassomUI.mount(root,{theme:'dark',opacity:10,background:(c,w,h,light)=>{
      if(light)clock+=500;
      c.fillStyle=light?'#e0c878':'#285078';c.fillRect(0,0,w,h);c.fillStyle='#fff';for(let x=0;x<w;x+=20)c.fillRect(x,0,5,200)}});
    window.wait=async()=>{for(let n=0;n<4;n++)await new Promise(done=>requestAnimationFrame(done))};
    return ui.engine;
  });
  if(engine!=='webgl2'){await p.close();return}
  const session=await p.context().newCDPSession(p),shot=async()=>(await session.send('Page.captureScreenshot',{format:'png'})).data;
  const pixel=(image,x,y)=>p.evaluate(async([data,x,y])=>{
    const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
    const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const g=c.getContext('2d');g.drawImage(image,0,0);
    return [...g.getImageData(x,y,1,1).data].slice(0,3);
  },[image,x,y]);
  const forced=async()=>{await p.evaluate(async()=>{ui.render();await wait()});return shot()};
  await p.evaluate(()=>wait());
  const old=await pixel(await shot(),400,620);
  const late=await p.evaluate(async()=>{
    const button=document.querySelector('[data-xg-switch]'),root=button.closest('main');
    // Once the theme has changed, reading the layout recalculates the styles of the whole page inside the click.
    let late=0;
    const undo=[[Element.prototype,'getBoundingClientRect'],[Element.prototype,'clientWidth'],[HTMLElement.prototype,'offsetWidth'],[window,'getComputedStyle']].map(([owner,name])=>{
      const real=Object.getOwnPropertyDescriptor(owner,name),key=real.get?'get':'value';
      Object.defineProperty(owner,name,{...real,[key](...args){late+=root.dataset.xgTheme==='light';return real[key].apply(this,args)}});
      return ()=>Object.defineProperty(owner,name,real);
    });
    button.ariaChecked='true';ui.transition({theme:'light'},button);
    undo.forEach(restore=>restore());
    clock+=150;await wait();
    // A raised knob comes down after it has arrived. That is another animation.
    for(let n=0;n<40&&document.getAnimations().length;n++){await Promise.allSettled(document.getAnimations().map(a=>a.finished));await wait()}
    return late;
  });
  // The knob has moved while the scene spreads. Its lens must have moved as well.
  const middle=await shot(),still=await p.evaluate(compare,[middle,await forced()]);
  const near=await pixel(middle,8,140),far=await pixel(middle,400,620);
  await p.evaluate(async()=>{clock+=2000;await wait()});
  const end=await shot(),rest=await p.evaluate(compare,[end,await forced()]),now=await pixel(end,400,620);
  const left=await p.evaluate(()=>document.querySelectorAll('.xg-previous').length);
  console.log('Ripple',style||'',JSON.stringify({late,old,near,far,now,still,rest,left}));
  const close=(a,b,tolerance=8)=>a.every((v,i)=>Math.abs(v-b[i])<=tolerance);
  assert.deepEqual(warnings,[],'The transition must not cause WebGL errors');
  assert.equal(late,0,'A theme click must not read the layout after it has changed the theme');
  assert(close(near,now),'The new scene must start at the click '+near);
  assert(close(far,old.map((v,i)=>v*.39+now[i]*.61)),'The old scene must stay visible until the new one arrives '+far);
  assert(now[0]>180 && now[0]>now[2]+60,'The new theme must be complete at the end '+now);
  assert(still.worst<=3 && rest.worst<=2,'A transition must not leave a stale picture '+JSON.stringify([still,rest]));
  assert.equal(left,0,'A transition must end');
  await p.close();
}

// The frosted top layer blurs the scene and is whiter than an ordinary float. An app may switch it on and off.
async function frosted() {
  const p=await page(520,260);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const result=await p.evaluate(async()=>{
    document.body.style.margin=0;
    const root=document.createElement('main');root.style.cssText='position:relative;width:520px;height:260px';document.body.append(root);
    const box=(x,extra)=>`<aside data-xg-float ${extra} style="position:absolute;left:${x}px;top:30px;width:220px;height:200px;border-radius:30px"></aside>`;
    root.innerHTML=box(20,'')+box(280,'data-xg-layer="frosted"');
    const ui=GlassomUI.mount(root,{local:true,theme:'dark',opacity:20,background:(c,w,h)=>{
      c.fillStyle='#24486e';c.fillRect(0,0,w,h);c.fillStyle='#e8c070';for(let x=0;x<w;x+=8)c.fillRect(x,0,4,h)}});
    if(ui.engine!=='webgl2'){ui.destroy();return null}
    const frame=()=>new Promise(done=>requestAnimationFrame(done)),copy=document.createElement('canvas'),c=copy.getContext('2d',{willReadFrequently:true});
    const read=async float=>{
      await frame();await frame();
      const wash=float.querySelector('.xg-wash');copy.width=wash.width;copy.height=wash.height;c.drawImage(wash,0,0);
      const row=[...c.getImageData(80,100,60,1).data].filter((_,i)=>i%4===0);
      return {range:Math.max(...row)-Math.min(...row),mean:row.reduce((a,b)=>a+b)/row.length};
    };
    const [plain,top]=root.querySelectorAll('aside'),seen={plain:await read(plain),frosted:await read(top)};
    plain.dataset.xgLayer='frosted';ui.refresh();seen.on=await read(plain);
    delete plain.dataset.xgLayer;ui.refresh();seen.off=await read(plain);
    ui.destroy();return seen;
  });
  if(result){
    console.log('Frosted',JSON.stringify(result));
    assert(result.plain.range>60 && result.frosted.range<result.plain.range*.35,'The frosted layer must blur the scene');
    assert(result.frosted.mean>result.plain.mean+10,'The frosted layer must be whiter');
    assert(result.on.range<result.plain.range*.35 && Math.abs(result.off.range-result.plain.range)<=2,'The layer must follow its attribute');
  }
  await p.close();
}

// A script may let the whole app slide or turn in. While its root is transformed, a fixed canvas has another origin
// and the parts of a slider have other sizes.
async function entrance(local,style) {
  const p=await page(420,360,'',style);
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const engine=await p.evaluate(local=>{
    document.body.style.margin=0;
    document.body.innerHTML=`<header style="height:60px"></header><main style="position:relative;height:300px">
      <section data-xg-pane style="position:absolute;left:40px;top:40px;width:260px;height:160px;border-radius:30px"></section>
      <div data-xg-opacity style="position:absolute;left:40px;top:220px;width:260px;height:44px"><input type="range" min="0" max="100" aria-label="O"></div></main>`;
    const root=document.querySelector('main');
    window.ui=GlassomUI.mount(root,{local,theme:'dark',opacity:30,background:(c,w,h)=>{
      c.fillStyle='#2c4f73';c.fillRect(0,0,w,h);c.fillStyle='#ffcf5c';for(let x=0;x<w;x+=18)c.fillRect(x,0,6,h)}});
    window.slide=root.animate([{transform:local?'rotate(-6deg) scale(.9)':'translateY(24px)'},{transform:'none'}],300);
    return ui.engine;
  },local);
  if(engine==='webgl2'){
    const session=await p.context().newCDPSession(p),shot=async()=>(await session.send('Page.captureScreenshot',{format:'png'})).data;
    await p.evaluate(async()=>{await slide.finished;await new Promise(done=>setTimeout(done,250))});
    const own=await shot();
    await p.evaluate(async()=>{ui.refresh();ui.render();await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
    const forced=await p.evaluate(compare,[own,await shot()]);
    console.log('Entrance',local,JSON.stringify(forced));
    assert(forced.worst<=2,'Nothing may stay where it was drawn while the root came in '+JSON.stringify([local,forced]));
  }
  await p.close();
}

// When a background cannot be drawn, the app may answer the event with another one.
async function recovery() {
  const p=await browser.newPage({viewport:{width:320,height:200}});
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const states=await p.evaluate(async()=>{
    const frames=async()=>{for(let n=0;n<4;n++)await new Promise(done=>requestAnimationFrame(done))};
    const broken=()=>{throw new Error('No picture')},states=[];
    for(const answer of [ui=>ui.update({background:'graphite'}),ui=>ui.destroy()]){
      const root=document.createElement('main');root.style.cssText='position:relative;width:300px;height:180px';
      root.innerHTML='<section data-xg-pane style="height:90px"></section>';document.body.append(root);
      const ui=GlassomUI.mount(root,{local:true});await frames();
      root.addEventListener('xg-error',()=>answer(ui));
      ui.update({background:broken});await frames();
      states.push(root.dataset.xgRender??root.getAttributeNames().join());
      ui.destroy();root.remove();
    }
    return states;
  });
  assert.deepEqual(states,['lens','style'],'An app must be able to answer xg-error');
  await p.close();
}

// Dew reads the scene with one formula: flat in the middle, folded within H of the edge. Decode it from the picture itself.
async function dewOptics() {
  const p=await page(680,380,'','dew');
  await p.goto('about:blank');
  await p.addStyleTag({path:asset('glassomui.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const data=await p.evaluate(()=>{
    document.body.style.margin=0;
    const root=document.createElement('main');root.style.cssText='width:390px;height:210px;position:relative';document.body.append(root);
    root.innerHTML='<div data-xg-pane="pill" style="position:absolute;left:16px;top:50px;width:358px;height:100px"></div>';
    const ramp=vertical=>(g,w,h)=>{const c=vertical?g.createLinearGradient(0,0,0,h):g.createLinearGradient(0,0,w,0);c.addColorStop(0,'#000');c.addColorStop(1,'#fff');g.fillStyle=c;g.fillRect(0,0,w,h)};
    const ui=GlassomUI.mount(root,{local:true,theme:'dark',opacity:0,background:ramp(true)});
    if(ui.engine!=='webgl2'){const style=ui.style;ui.destroy();return {engine:'skipped',style}}
    const copy=document.createElement('canvas');copy.width=390;copy.height=210;const c=copy.getContext('2d',{willReadFrequently:true});
    const take=patch=>{ui.update(patch);ui.render();c.drawImage(root.querySelector('.xg-surface'),0,0);return c.getImageData(0,0,390,210).data};
    const bend=d=>60*(1-Math.sqrt(1-Math.max(0,1-d/20)**2));
    // Clear glass maps a grey l to .1255+.957*l. Undo that to learn which row or column each pixel shows.
    const rows=take({background:ramp(true)}),columns=take({background:ramp(false)}),errors=[];
    const from=(bytes,x,y,size)=>(bytes[(y*390+x)*4]/255-.1255)/.957*size-.5;
    for(let d=8.5;d<48;d+=1.5){
      const at=Math.floor(d);
      errors.push(['top',d,from(rows,195,50+at,210)-(50+at+bend(at+.5))],['bottom',d,from(rows,195,149-at,210)-(149-at-bend(at+.5))],
        ['left',d,from(columns,16+at,100,390)-(16+at+bend(at+.5))]);
    }
    const worst=errors.reduce((a,b)=>Math.abs(b[2])>Math.abs(a[2])?b:a);
    // Grey stays grey at every strength. The only light is a line at the top and the bottom.
    const grey=(g,w,h)=>{g.fillStyle='#666';g.fillRect(0,0,w,h)};
    let tinge=0;const middle=[],line=[];
    for(const theme of ['dark','light'])for(const opacity of [0,25,50]){
      const bytes=take({background:grey,theme,opacity}),at=(x,y)=>bytes[(y*390+x)*4];
      for(let i=0;i<bytes.length;i+=4)tinge=Math.max(tinge,Math.max(bytes[i],bytes[i+1],bytes[i+2])-Math.min(bytes[i],bytes[i+1],bytes[i+2]));
      middle.push(at(195,100));line.push(at(195,50)-at(195,100),at(195,149)-at(195,100),at(16,100)-at(30,100));
    }
    const full=take({opacity:100,theme:'dark'}),cover=[...full.slice((100*390+195)*4,(100*390+195)*4+3)];
    ui.destroy();
    return {engine:'webgl2',worst,tinge,middle,line,cover};
  });
  console.log('Dew',JSON.stringify(data));
  if(data.engine==='webgl2'){
    assert(Math.abs(data.worst[2])<=1.6,'Dew must read the scene where its formula says '+data.worst);
    assert(data.tinge<=1,'A flat gray background must stay neutral '+data.tinge);
    assert(data.line.every((v,i)=>i%3===2?v<=0:v>8),'Light must come from above and below only '+data.line);
    assert(data.cover.every((v,i)=>Math.abs(v-[27,28,32][i])<=1),'Full opacity must hide the scene '+data.cover);
  }else assert.equal(data.style,'prism');
  await p.close();
}

// Changing the style of a running app must end in the same picture, and leave the same nodes, as starting with it.
async function styles() {
  const p=await page(520,420);
  await p.goto('about:blank');
  for(const name of ['glassomui-tokens','glassomui','glassomui-kit','glassomui-dew'])await p.addStyleTag({path:asset(name+'.css')});
  await p.addScriptTag({path:asset('glassomui.js')});
  const engine=await p.evaluate(()=>{
    document.body.style.margin=0;
    window.open=options=>{
      document.querySelector('main')?.remove();
      const root=document.createElement('main');root.style.cssText='position:relative;width:520px;height:420px;overflow:hidden';document.body.append(root);
      root.innerHTML=`<section data-xg-pane class="xg-card" style="position:absolute;left:20px;top:20px;width:300px;height:220px"><button data-xg-switch role="switch" aria-checked="true" aria-label="S"></button>
        <div data-xg-opacity style="width:220px"><input type="range" min="0" max="100" aria-label="O"></div><output data-xg-output></output>
        <div data-xg-tabs style="display:flex;width:240px;height:50px"><button aria-pressed="false" style="flex:1">A</button><button aria-pressed="true" style="flex:1">B</button></div></section>
        <i id="under" style="position:absolute;left:60px;top:320px;width:60px;height:60px;background:#fff"></i>
        <nav data-xg-float="pill" data-xg-tabs class="xg-nav xg-nav--inline" style="position:absolute;left:20px;top:320px;width:300px"><button aria-current="page" style="flex:1">C</button><button style="flex:1">D</button></nav>
        <aside data-xg-float data-xg-layer="frosted" style="position:absolute;left:350px;top:20px;width:140px;height:160px;border-radius:24px">Top</aside>`;
      window.ui=GlassomUI.mount(root,{local:true,theme:'dark',opacity:30,background:(c,w,h)=>{c.fillStyle='#24486e';c.fillRect(0,0,w,h);c.fillStyle='#e8c070';for(let x=0;x<w;x+=26)c.fillRect(x,0,9,h)},...options});
      return ui.engine;
    };
    window.rest=async()=>{
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      for(let calm=0;calm<30;){await frame();calm=document.getAnimations().some(a=>a.playState==='running')||document.querySelector('.xg-previous,[data-xg-lifted]')?0:calm+1}
    };
    window.nodes=()=>[...document.querySelectorAll('main *,svg')].map(el=>el.tagName+'.'+(el.getAttribute('class')??'')).sort().join();
    return open({});
  });
  if(engine!=='webgl2'){await p.close();return}
  const session=await p.context().newCDPSession(p),shot=async()=>(await session.send('Page.captureScreenshot',{format:'png'})).data;
  const seen={};
  for(const theme of ['dark','light'])for(const style of ['prism','dew']){
    await p.evaluate(async options=>{open(options);await rest()},{style,theme});
    seen[style+theme]={picture:await shot(),nodes:await p.evaluate(()=>nodes()),root:await p.evaluate(()=>[ui.style,document.querySelector('main').dataset.xgStyle].join())};
    assert.equal(seen[style+theme].root,style+','+style);
  }
  assert((await p.evaluate(compare,[seen.prismdark.picture,seen.dewdark.picture])).count>2000,'The two styles must look different');
  const results=[];
  for(const [theme,from,to,how] of [['dark','prism','dew','update'],['dark','dew','prism','transition'],['light','prism','dew','transition'],['light','dew','prism','update']]){
    await p.evaluate(async({theme,from,to,how})=>{open({style:from,theme});await rest();ui[how]({style:to,opacity:30});await rest()},{theme,from,to,how});
    const same=await p.evaluate(compare,[seen[to+theme].picture,await shot()]);
    results.push([theme,from,to,how,same.worst]);
    assert(same.worst<=2,'A changed style must match a fresh start '+JSON.stringify(results.at(-1)));
    assert.equal(await p.evaluate(()=>nodes()),seen[to+theme].nodes,'A changed style must leave no nodes of the old one');
  }
  // Every style keeps the opacity it was left with. The slider follows before the call returns.
  const kept=await p.evaluate(()=>{
    open({opacity:22});const list=[],input=document.querySelector('input'),read=()=>list.push([ui.style,ui.opacity,input.valueAsNumber].join());
    ui.update({style:'dew'});read();input.value=35;input.dispatchEvent(new Event('input',{bubbles:true}));
    ui.update({style:'prism'});read();ui.update({style:'dew'});read();ui.update({style:'prism',opacity:64});read();
    try{ui.update({style:'nope'})}catch(error){list.push(error.name)}
    read();return list;
  });
  assert.deepEqual(kept,['dew,50,50','prism,22,22','dew,35,35','prism,64,64','TypeError','prism,64,64'],'Each style keeps its own opacity');
  // The knob of Dew rises while it moves. It must come down again, and then the page asks for no more frames.
  const risen=await p.evaluate(async()=>{
    open({style:'dew'});await rest();
    const button=document.querySelector('[data-xg-switch]'),real=requestAnimationFrame,frame=()=>new Promise(done=>real(done)),seen=[];
    for(const [name,change] of [['.xg-knob',()=>{button.ariaChecked='false'}],['.xg-knob',()=>{button.ariaChecked='true'}],
      // A window that is being resized moves the thumb for a while. No event says when it ends.
      ['.xg-thumb',async()=>{for(let v=0;v<40;v++){document.querySelector('[data-xg-opacity]').style.width=180+2*v+'px';await frame()}}]]){
      const knob=document.querySelector(name);let up=0,asked=0;
      change();
      for(const end=performance.now()+1500;performance.now()<end;up+=knob.hasAttribute('data-xg-lifted'))await frame();
      window.requestAnimationFrame=fn=>{asked++;return real(fn)};
      await new Promise(done=>setTimeout(done,300));window.requestAnimationFrame=real;
      seen.push([up>3,knob.hasAttribute('data-xg-lifted'),asked]);
    }
    return seen;
  });
  assert.deepEqual(risen,Array(3).fill([true,false,0]),'A raised knob must come to rest');
  // What scrolls below a bar of Dew shines through it. Its canvas could not read that.
  const bar=await p.evaluate(async()=>{open({style:'dew'});await rest();return [getComputedStyle(document.querySelector('.xg-panel[data-xg-live]')).backdropFilter,!!document.querySelector('nav .xg-wash'),!!document.querySelector('aside .xg-wash')]});
  const covered=await shot();
  await p.evaluate(async()=>{document.querySelector('#under').style.left='210px';await rest()});
  const through=await p.evaluate(compare,[covered,await shot()]);
  assert(/url\(/.test(bar[0]) && !bar[1] && bar[2],'Only bars above scrolling content use a filter '+bar);
  assert(through.count>600,'Content must shine through a bar of Dew '+JSON.stringify(through));
  // Without backdrop filters the bar falls back to a canvas of its own.
  const plain=await p.evaluate(async()=>{const real=CSS.supports;CSS.supports=(...a)=>/backdrop-filter:\s*blur/.test(a.join(':'))?false:real.apply(CSS,a);open({style:'dew'});await rest();CSS.supports=real;return !!document.querySelector('nav .xg-wash[data-xg-painted]')});
  assert(plain,'A bar needs a canvas when the browser cannot filter what is behind it');
  // Two roots may use different styles at the same time.
  const pair=await p.evaluate(async()=>{
    const main=document.querySelector('main'),other=document.createElement('section');other.style.cssText='position:relative;width:200px;height:80px';
    other.innerHTML='<button data-xg-switch role="switch" aria-checked="true" aria-label="S"></button>';main.after(other);
    const second=GlassomUI.mount(other,{local:true,theme:'dark'}),width=el=>el.querySelector('.xg-knob').offsetWidth,sizes=[width(main),width(other)];
    second.destroy();other.remove();ui.destroy();
    return [...sizes,main.getAttributeNames().join(),document.querySelectorAll('svg filter,[data-xg-own],.xg-surface').length];
  });
  assert.deepEqual(pair,[37,29,'style',0],'Styles belong to their root and leave nothing behind');
  console.log('Styles',JSON.stringify(results),JSON.stringify(through));
  await p.close();
  const cpu=await page(300,200,'cpu','dew');
  await cpu.goto('about:blank');await cpu.addStyleTag({path:asset('glassomui.css')});await cpu.addScriptTag({path:asset('glassomui.js')});
  assert.deepEqual(await cpu.evaluate(()=>{const root=document.createElement('main');root.style.cssText='width:200px;height:100px';document.body.append(root);const ui=GlassomUI.mount(root,{local:true});return [ui.engine,ui.style,root.dataset.xgStyle]}),
    ['canvas2d','prism','prism'],'Without WebGL 2 the library draws Prism');
  await cpu.close();
  // A device that cannot build the shaders of Dew keeps drawing Prism, also when the style changes later.
  const weak=await page(300,200);
  await weak.goto('about:blank');await weak.addStyleTag({path:asset('glassomui.css')});await weak.addScriptTag({path:asset('glassomui.js')});
  const fallen=await weak.evaluate(()=>{
    const proto=WebGL2RenderingContext.prototype,real=proto.shaderSource;
    proto.shaderSource=function(shader,text){return real.call(this,shader,/glassTone/.test(text)?'broken':text)};
    const seen=[];
    for(const options of [{},{style:'dew'}]){
      const root=document.createElement('main');root.style.cssText='position:relative;width:200px;height:100px';root.innerHTML='<section data-xg-pane style="height:60px"></section>';document.body.append(root);
      const ui=GlassomUI.mount(root,{local:true,...options});ui.update({style:'dew'});ui.render();ui.update({theme:'light'});ui.render();
      seen.push([ui.engine,ui.style,root.dataset.xgRender].join());ui.destroy();root.remove();
    }
    proto.shaderSource=real;return seen;
  });
  assert.deepEqual(fallen,Array(2).fill('webgl2,prism,lens'),'A device that cannot build Dew must keep Prism');
  await weak.waitForTimeout(50);
  assert.equal(errors.splice(0).length,2,'Every root must report once that it could not build Dew');
  await weak.close();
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
// A still page asks for no frames at all, whatever was opened, closed or hidden before.
async function resting(p, name) {
  await p.evaluate(()=>Promise.allSettled(document.getAnimations()
    .filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished)));
  await settled(p);await settled(p);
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
  assert.deepEqual(idle,{hidden:0,requested:0},'A still page kept drawing: '+name+' '+JSON.stringify(idle));
}
async function demoFlow(width,height,mode='',style='') {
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
  await resting(p,'home');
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
  const choose=async()=>{
    if(!style)return;
    await click('#settings');
    // Inspect the same event turn. An immediate update() would cancel this transition.
    const wave=await q('[data-style="'+style+'"]').evaluate(button=>{
      const root=document.querySelector('#app');
      const expected=root.dataset.xgEngine==='webgl2'&&root.dataset.xgMotion==='on'&&
        root.dataset.xgStyle!==button.dataset.style;
      button.click();
      return !expected||!!root.querySelector('.xg-previous');
    });
    assert(wave,'The demo must keep the style ripple until the next frame');
    assert.equal(await q('#app').getAttribute('data-xg-style'),style);
    assert.equal(await q(`[data-style=${style}]`).getAttribute('aria-pressed'),'true');
    await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
    await fit(p,'settings in '+style);await click('#close');
  };
  await choose();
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
  assert.equal(await q('#app').getAttribute('data-xg-style'),'prism');
  await choose();
  await click('#photo');await fit(p,'photos');
  await click('[data-scene=alpine]');
  await click('#photo');await click('#gallery');
  await fit(p,'landscape');
  assert.equal(await q('#location').textContent(),'설산');
  await q('#poster-haze').focus();
  // Prism bends the bar below its knob. The knob of Dew is opaque at rest.
  if(!style){
    const profile=await q('#poster-haze').evaluate(trackProfile);
    assert(profile.ok,'Knob seam '+JSON.stringify(profile));
  }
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
    if(!style&&line.width*actual/100>34){
      const moved=await q('#poster-haze').evaluate(trackProfile);
      assert(moved.ok,'Moving knob seam at '+actual+'% '+JSON.stringify(moved));
    }
  }
  await p.mouse.up();
  await click('#next');
  assert.equal(await q('#location').textContent(),'숲');
  const from=await q('#wordmark').boundingBox();
  await p.keyboard.press('ArrowUp');
  assert((await q('#wordmark').boundingBox()).y<from.y);
  await click('#float');await settled(p);
  await click('#float');
  await p.keyboard.press('Escape');
  assert(!await q('#poster').isVisible());
  await click('[data-go=today]');await fit(p,'tasks');
  await p.waitForTimeout(style?650:200);await resting(p,'after closing the dialogs and leaving the home page');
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
  // Dew has no dispersion to compare.
  assert.equal(await q('#spectrum').isVisible(),!style);
  if(!style){
    await click('#spectrum');
    assert.equal(await q('#app').getAttribute('data-xg-contrast'),'more');
  }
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
  await resting(p,'opaque theme');
  await p.emulateMedia({forcedColors:'none',reducedMotion:'no-preference'});
  await p.waitForFunction(()=>document.querySelector('#app').dataset.xgRender==='lens');
  assert(await q('#glass').isDisabled(),'Host disabled state must survive system changes');
  assert(await q('#haze').isEnabled(),'Release temporary accessibility lock');
  await p.waitForFunction(()=>!document.querySelector('.xg-previous'));
  console.log('Demo',width,height,await q('#app').getAttribute('data-xg-engine'),await q('#app').getAttribute('data-xg-style'));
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
  await daylight('','prism');await daylight('cpu','prism');await daylight('','dew');
  await controls();
  await tint();
  await redraws();
  await gaps(1);await gaps(2);
  await ripple();
  await entrance(false);await entrance(true);
  await frosted();
  await recovery();
  await demoFlow(320,688);
  await demoFlow(393,844,'cpu');
  await demoFlow(1440,900);
  await demoFlow(393,844,'solid');
  await dewOptics();await styles();
  await incremental('','dew');await ripple('dew');await entrance(false,'dew');await entrance(true,'dew');
  await redraws('dew');
  await demoFlow(393,844,'','dew');
  assert.deepEqual(errors,[]);
  console.log('OK. Geometry, dispersion, controls, accessibility, fallback and cleanup.');
} finally {
  await browser?.close();
  rmSync(temp,{recursive:true,force:true});
}

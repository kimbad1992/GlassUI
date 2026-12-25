/** GlassomUI 4.0.0 | 실제 배경, 굴절 유리, 전경을 별도 레이어에서 합성한다.
 * 의존성과 네트워크 요청 없음. DOM이 준비된 뒤 GlassomUI.mount(root, options).
 * 공개 API와 적용 예시는 references/web.md 및 assets/demo/를 참조한다.
 */
(function (global) {
'use strict';
const instances = new WeakMap();
let sequence = 0;
const ns = 'http://www.w3.org/2000/svg';
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const smooth = x => x * x * (3 - 2 * x);
const dispersion = true;
const paneSelector='[data-xg-pane],[data-xg-float]';
const query='[data-xg-opacity],[data-xg-switch],[data-xg-tabs],[data-xg-float],[data-xg-pane]';
const isPhoto=source=>source instanceof HTMLImageElement || source instanceof HTMLCanvasElement ||
  (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap);

function options(current, patch) {
  const cfg={...current,...patch};
  if (!Number.isFinite(cfg.opacity)) throw new TypeError('opacity must be a number from 0 to 100');
  cfg.opacity = clamp(Math.round(cfg.opacity),0,100);
  if (!['auto','light','dark'].includes(cfg.theme)) throw new TypeError('theme must be auto, light or dark');
  if (!['prism','dew'].includes(cfg.style)) throw new TypeError('style must be prism or dew');
  const source=cfg.background;
  if (isPhoto(source)) {
    if (!(source.naturalWidth ?? source.width) || !(source.naturalHeight ?? source.height))
      throw new Error('Decode the background before applying it');
    // 원본과 교차 출처 정책이 맞지 않으면 기존 캔버스와 설정을 그대로 보존한다.
    if(current.background===source)return cfg;
    const test=document.createElement('canvas');
    const ctx=test.getContext('2d');
    ctx?.drawImage(source,0,0,1,1);
    ctx?.getImageData(0,0,1,1);
  } else if (typeof source!=='function' && !['azure','graphite'].includes(source)) {
    throw new TypeError('background must be azure, graphite, a loaded image, a canvas or a drawing function');
  }
  return cfg;
}

function mount(root, config={}) {
  if (!(root instanceof HTMLElement) || !root.isConnected) throw new Error('Supply a connected element');
  if (instances.has(root) || root.closest('[data-xg-root]') || root.querySelector('[data-xg-root]'))
    throw new Error('Use separate roots, or update the existing GlassomUI instance');
  let state=options({style:'prism',opacity:50,theme:'auto',background:'azure',motion:true,contrast:false},config);
  const controller=new AbortController(), {signal}=controller;
  const listen=(el,name,fn,opts={})=>el.addEventListener(name,fn,{...opts,signal});
  const scheme=matchMedia('(prefers-color-scheme: light)');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const enabledMotion=()=>state.motion && !reduce.matches;
  const local=!!config.local;
  const variables=['--xg-veil','--xg-frost','--xg-legibility'];
  const properties=variables.map(k=>[k,root.style.getPropertyValue(k),root.style.getPropertyPriority(k)]);
  const hasCanvas=!!document.createElement('canvas').getContext('2d');
  let surfaceCanvas=document.createElement('canvas');
  surfaceCanvas.className='xg-surface';surfaceCanvas.setAttribute('aria-hidden','true');
  root.dataset.xgRoot=local?'local':'viewport';
  root.prepend(surfaceCanvas);
  const generated=(tag,cls)=>{
    const el=document.createElement(tag);el.className=cls;el.dataset.xgOwn='';el.setAttribute('aria-hidden','true');return el;
  };
  const assign=(node,name,value)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value)};
  let revision=0, dead=false, scheduled=0, layoutNeeded=true;
  // 지금 Dew로 그리는가. WebGL 2가 없거나 Dew의 셰이더를 만들지 못하는 기기에서는 Dew를 골라도 Prism으로 그린다.
  let dew=state.style==='dew';
  // 같은 숫자라도 두 스타일의 진하기가 다르다. 떠난 스타일의 불투명도를 적어 두었다가 돌아오면 되살린다.
  const opacities={prism:50,dew:50};
  const items=new Map();

  // 작은 SVG와 캔버스에는 좌표만 보관한다. 실제 재질은 프레임마다 그 좌표에서 읽는다.
  const panes = new WeakMap();
  const distortions = new Map();
  function peak(x) {
    const y = Math.max(0, 1 - x * x);
    return y * y;
  }

  // 글자색은 테마가 정한다. 유리의 흰 확산광만 연속적으로 보정한다.
  // 맑은 구간은 원본을 그대로 두고, 25%부터 보정량의 기울기를 줄여
  // 100%에서도 먹색으로 닫히지 않게 한다. 두 구간은 값과 기울기가 이어진다.
  function shadeAlpha(light, veil, contrast) {
    // Dew는 유리의 톤이 글자 뒤의 명암까지 맡는다. CSS 배경으로 덧칠하지 않는다.
    if (dew) return 0;
    if (light) return contrast ? .11 : 0;
    const shade = .96 * Math.max(0, veil - .035) - .40 * Math.max(0, veil - .25) ** 2;
    return shade + (contrast ? .14 : 0);
  }
  function legibility(light, veil, contrast) {
    const alpha=shadeAlpha(light,veil,contrast);
    return light ? (alpha ? `rgb(243 249 255 / ${alpha})` : 'transparent') : `rgb(7 21 42 / ${alpha})`;
  }

  // 손잡이와 도크는 실제로 밑을 지나가는 그림을 분산한다. 좌표 지도 B는
  // 가장자리에서의 혼합률만 담고 화면의 색이나 반사 이미지를 보관하지 않는다.
  let spectralPower = dispersion ? .375 : 0;
  let haze = '4px', level, mood, changed = -1e4, shownOnce = false, settling, adjusting = false, paused = false;
  // 불투명도가 이어서 바뀌는 동안에만 채운다. tints에는 보정을 레이어로 나눈 판의 --xg-shade를, CSS에 맡기는 판은 -1을 적는다.
  // spots에는 나눌 때의 자리를, merged에는 방금 CSS로 되돌린 판을 적는다.
  const tints = new Map(), spots = new WeakMap(), merged = new Set();
  let checked;
  const isLight = () => state.theme==='auto' ? scheme.matches : state.theme==='light';
  function maskMatrix(power) {
    return '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 ' + power + ' 0 0';
  }
  function write(el, name, value) {
    if(el.style.getPropertyValue(name)!==value)el.style.setProperty(name,value);
  }
  function erase(el, names) {
    for(const name of names)el.style.removeProperty(name);
    // 크롬은 읽은 적 없는 style을 지우면 빈 속성을 남긴다.
    if(el.getAttribute('style')==='')el.removeAttribute('style');
  }
  // 움직이는 동안 나눠 둔 보정을 모두 거두고 판의 CSS 배경으로 돌아간다.
  function release() {
    for(const [el,shade] of tints)if(shade>=0)merge(el);
    tints.clear();
  }
  function settle() {
    clearTimeout(settling);
    adjusting=false;
  }
  // 손을 떼기 전에는 멈춰도 나눈 채로 두고 루트의 값만 맞춘다. 다시 움직이는 첫 화면이 늦지 않는다.
  function hold(rest=false) {
    settle();
    adjusting=true;paused=rest;
    settling=setTimeout(()=>{
      if(!root.querySelector('[data-xg-opacity]>input:is(:active,.xg-dragging)')){adjusting=false;request();return}
      if(!rest)request();
      hold(true);
    },160);
  }
  function opacity(percent, contrast) {
    const a = percent / 100;
    const next = dispersion && !contrast ? .5 * (1 - a * a) : 0;
    if (next !== spectralPower) {
      spectralPower = next;
      const values=maskMatrix(next);
      for (const data of distortions.values()) for(const mask of data.masks||[])mask.setAttribute('values',values);
    }
    if(level!==undefined&&level!==a){
      // 한 번만 바뀌면 CSS가 그대로 칠한다. 바뀐 화면이 나온 직후 또 바뀌면 끌고 있는 것이다.
      const now=performance.now();
      if(adjusting||shownOnce&&now-changed<160&&root.dataset.xgRender==='lens'){
        hold();
      }
      changed=now;shownOnce=false;
    }
    level=a;
    haze=(2.35 * smooth(clamp((a - .22) / .78, 0, 1)) * .56).toFixed(3) + 'px';
    palette();
    requestPaint(true);
  }
  // 루트의 변수가 바뀌면 그 안의 모든 요소가 스타일을 다시 계산한다. 불투명도가 이어서 바뀌는 동안에는 유리 요소에만 쓰고,
  // 멈춘 뒤 루트에 한 번 쓴다. 한 프레임에 한 번만 계산하도록 좌표를 읽기 전에 모두 써 둔다.
  function palette() {
    const light=isLight(),{contrast}=state,alpha=shadeAlpha(light,level,contrast);
    const [veil,frost,tint]=[String(level),haze,legibility(light,level,contrast)];
    assign(root,'data-xg-tone',light?'dark':'light');
    // 테마나 대비가 함께 바뀌면 끌기 전의 방식으로 돌아간다.
    if(mood!==(light+'/'+contrast)){mood=light+'/'+contrast;settle()}
    if(!adjusting)release();
    if(!adjusting||paused)[veil,frost,tint].forEach((value,i)=>write(root,variables[i],value));
    for(const [node,{input,wash,covered,shaded}] of items){
      // 떠 있는 판은 렌더러가 그린 바탕이 다 덮지 못할 때만 CSS가 유백색을 읽는다. 그 밖에는 루트의 값을 따르게 둔다.
      if(input||wash&&!covered)write(node,'--xg-veil',veil);
      if(wash&&!covered)write(node,'--xg-frost',frost);
      else if(wash&&node.style.getPropertyValue('--xg-frost'))erase(node,variables.slice(input?1:0,2));
      const shade=tints.get(node);
      if(shade>=0)write(node,'--xg-tint',String(alpha+(1-alpha)*shade));
      else if(shaded)write(node,'--xg-legibility',tint);
    }
    // 끄는 동안에만 전환을 꺼 두는 앱에서는 되돌린 배경이 투명한 표시색에서부터 서서히 돌아온다. 그 전환은 건너뛴다.
    for(const el of merged)for(const move of el.getAnimations())if(move.transitionProperty==='background-color')move.cancel();
    merged.clear();
  }

  // 명암 보정은 판의 CSS 배경이다. 불투명도를 끄는 동안 배경색을 바꾸면 판 위의 글자까지 매번 다시 칠한다.
  // 그동안만 보정을 판의 ::before 레이어로 나누고 투명도를 바꾼다. 칠하는 순서와 모양이 같아 화면은 달라지지 않는다.
  const channels = color => {
    const v=(color.match(/[\d.]+(e-?\d+)?/g)||[]).map(Number),k=color.startsWith('color(')?1:255;
    return [v[0]/k,v[1]/k,v[2]/k,v[3]??1];
  };
  const shadeOf = style => clamp(parseFloat(style.getPropertyValue('--xg-shade'))||0,0,1);
  // 돌리거나 늘이거나 물리 화소의 격자에 맞지 않게 옮긴 판은 레이어를 나누면 글자의 윤곽과 가장자리가 달라진다.
  const uneven = v => Math.abs(v*devicePixelRatio-Math.round(v*devicePixelRatio))>.04;
  const upright = ({transform,translate='none',rotate='none',scale='none'}) =>
    /^(none$|matrix\(1, 0, 0, 1, )/.test(transform)&&/^(none|0deg)$/.test(rotate)&&/^(none|1)$/.test(scale)&&!translate.includes('%')&&
    ![...transform.split(',').slice(4),...translate.split(' ')].some(v=>uneven(parseFloat(v)||0));
  // 판 안쪽 전체를 덮는 레이어를 따로 두어도 모양이 같은 판인지 확인한다. 안쪽 그림자가 있으면 그림자까지 어두워진다.
  function whole(el, style, {width,height}) {
    return upright(style)&&/^(padding|border)-box$/.test(style.backgroundClip)&&
      !/inset/.test(style.boxShadow)&&/^(0px)?$/.test(style.overflowClipMargin??'')&&
      style.position!=='static'&&style.isolation==='isolate'&&!/^(inline$|contents|table-(row|column|header|footer))/.test(style.display)&&
      !/auto|scroll/.test(style.overflowX+style.overflowY)&&!el.scrollTop&&!el.scrollLeft&&
      el.offsetWidth===el.clientWidth&&el.offsetHeight===el.clientHeight&&
      Math.abs(width-el.offsetWidth)<1&&Math.abs(height-el.offsetHeight)<1;
  }
  // 내용을 두 방향으로 자르는 판은 그 경계가 레이어의 모서리도 둥글게 자른다.
  const cuts = style => style.overflowX!=='visible'&&style.overflowY!=='visible'||/paint|strict|content/.test(style.contain);
  // 라이브러리가 남긴 표시가 그대로 보이는지. 앱이 그 사이에 배경이나 모양, ::before를 바꾸었으면 다르다.
  function divided(el, area, unchanged) {
    if(el.scrollTop||el.scrollLeft)return false;
    if(unchanged)return true;
    const style=getComputedStyle(el),layer=getComputedStyle(el,'::before');
    return style.backgroundColor==='rgba(1, 2, 3, 0)'&&style.backgroundImage==='none'&&
      layer.content==='""'&&layer.backgroundColor==='rgb(7, 21, 42)'&&layer.position==='absolute'&&layer.display==='block'&&
      layer.zIndex==='-2147483647'&&whole(el,style,area)&&
      (el.getAttribute('data-xg-tinted')==='clip')===cuts(style);
  }
  // 브라우저는 따로 합성한 레이어가 소수 화소만큼 밀려도 다시 칠하지 않아 가장자리에 선이 남는다.
  const shifted = (at, spot) => uneven(at.left-spot[0])||uneven(at.top-spot[1]);
  // 키트의 이 요소들은 판이 아니어도 --xg-legibility로 바탕을 칠한다. 이것을 담은 판을 나누면 드래그하는 동안 그 바탕만 멈춘다.
  const surfaces = ':is(.xg-card,.xg-hero,.xg-opacity-bar,.xg-input-pill):not([data-xg-pane],[data-xg-float]),.xg-nav>.xg-bed';
  // 배경이 기본 보정 그대로이고, ::before를 새로 만들 수 있는 판인지 확인한다.
  function plain(el, style, area, base) {
    const shade=shadeOf(style),want=[...base.slice(0,3),base[3]+(1-base[3])*shade],seen=channels(style.backgroundColor);
    return want.every((v,i)=>Math.abs(v-seen[i])<.01)&&style.backgroundImage==='none'&&whole(el,style,area)&&
      !(/all|background/.test(style.transitionProperty)&&/[1-9]/.test(style.transitionDuration))&&
      !el.matches('input,select,textarea,img,video,canvas,iframe,object,embed,progress,meter,table,fieldset')&&!el.querySelector(surfaces)&&
      getComputedStyle(el,'::before').content==='none';
  }
  function merge(el) {
    el.removeAttribute('data-xg-tinted');
    erase(el,['--xg-tint']);
    merged.add(el);
  }
  // 화면에 보이는 판마다 나눌지 정하고, 그 사이에 앱이 바꾼 판은 CSS에 돌려준다. 밝은 테마의 보정은 불투명도에 따라 변하지 않는다.
  function divide(list) {
    if(isLight())return;
    const fresh=[],unchanged=checked===styled;
    let late=false;
    checked=styled;
    for(const [el,area] of list){
      const shade=tints.get(el);
      if(shade===-1)continue;
      if(shade>=0){
        if(shifted(area,spots.get(el))||!divided(el,area,unchanged)){merge(el);tints.set(el,-1);late=true}
        else if(!unchanged){
          const next=shadeOf(getComputedStyle(el));
          if(next!==shade){tints.set(el,next);late=true}
        }
        continue;
      }
      const base=channels(el.style.getPropertyValue('--xg-legibility'));
      // 보정이 거의 없을 때에는 앱이 지운 배경과 구분할 수 없다. 조금 더 진해진 뒤에 정한다.
      if(!(base[3]>=.02))continue;
      const style=getComputedStyle(el),fits=plain(el,style,area,base);
      tints.set(el,fits?shadeOf(style):-1);
      if(fits){fresh.push([el,area,cuts(style)?'clip':'']);spots.set(el,[area.left,area.top]);late=true}
    }
    for(const [el,,mark] of fresh)el.setAttribute('data-xg-tinted',mark);
    if(late)palette();
    // 앱의 CSS가 더 우선하면 표시가 보이지 않는다. 보정을 두 번 칠하기 전에 되돌린다.
    // 투명도는 지금만 확인한다. Safari는 끄는 동안 가상 요소의 투명도를 한 단계 늦게 알려 준다.
    const lost=fresh.filter(([el,area])=>!divided(el,area)||
      Math.abs(parseFloat(getComputedStyle(el,'::before').opacity)-parseFloat(el.style.getPropertyValue('--xg-tint')))>.01);
    for(const [el] of lost){merge(el);tints.set(el,-1)}
    if(lost.length)palette();
  }

  function create(tag, attrs) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }

  // 판마다 한 번만 화면 중심에 대한 시선과 반사광의 각도를 구한다.
  // 창 안에서 사용하는 돋보기의 좌표계는 그 창에 고정된다.
  function incidence(width,height,r,vx=0,vy=0){
    const k=1/Math.sqrt(1+vx*vx+vy*vy),x=vx*k,y=vy*k;
    const angle=.32*x-.18*y,norm=1/Math.sqrt(1+angle*angle);
    return {x,y,lx:(.56-.83*angle)*norm,ly:(.83+.56*angle)*norm,
      stretch:(width-height)/(width+height),plate:1-2*r/Math.min(width,height)};
  }

  // 모든 입력은 중심 기준 CSS px. Canvas 2D와 SVG가 같은 광선과 반사광을 쓴다.
  // 매 픽셀마다 새 객체를 만들지 않도록 결과는 호출자가 한 번만 준비한다.
  // 조작부는 바로 아래의 합성 영역 안에서만 빛을 굽힌다.
  function controlRay(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent, view) {
    out.shadow = out.shine = 0;
    let sx = cap ? -.13 * u : 0, sy = cap ? -.13 * v : 0;
    if (len > r - bevel && len > 0) {
      const nx = ex / len, ny = ey / len;
      const f=Math.min(1,1-(r-len)/bevel);
      const s=Math.pow(f,1.75)*.88,c=Math.sqrt(Math.max(0,1-s*s));
      const st=s/1.50,ct=Math.sqrt(Math.max(0,1-st*st));
      const raw=1.947368*bevel*(.48+.52*c)*(s*ct-c*st)/Math.max(.001,c*ct+s*st);
      const capPx=Math.max(.5,.58*bevel);
      const offset=raw*capPx/Math.sqrt(raw*raw+capPx*capPx);
      const d=Math.max(0,r-len),line=Math.exp(-d/.52),inner=Math.exp(-Math.abs(d-1.04)/2.08);
      const ax=2*u/width, ay=2*v/height, along=-ny*ax+nx*ay;
      sx -= nx * offset;
      sy -= ny * offset;
      // Specular light is a separate transparent ring, above the user's tint.
      const f2 = f * f;
      const h = Math.min(1, Math.abs(nx*view.lx+ny*view.ly+along*.28));
      const spec = h*h*h*h*h;
      const gleam = clamp(.1 + spec * .92 + .26*smooth(clamp((-.15-ny)*2,0,1)), 0, 1);
      const shadow = line * (1 - gleam) * .37 + smooth(Math.min(1, f * 1.65)) * .045 * (1 - spec) + inner * (.038 + .057 * Math.max(ny, 0));
      const shine = Math.min(1, line * gleam + .099 * spec * f2 + .036 * (1 - ny) * f);
      out.shine = accent ? Math.min(1,shine + Math.max(ny,0) * f2 * f2 * f2 * .21) : shine;
      out.shadow = shadow;
    }
    out.x = sx;
    out.y = sy;
  }

  // 손잡이의 축별 확대량. 수평축과 수직축의 중심은 고정한다.
  const knobX = .18, knobY = .32;
  function vectors(width, height, corner, cap, accent, flat, knob, svg) {
    const r = Math.min(width / 2, height / 2, corner);
    // 가느다란 막대 위의 손잡이는 얕은 확대 렌즈다. 막대를 유리 끝까지 늘리지 않는다.
    const depth = (knob ? .33 : cap ? 1.82 : 1.48) * r * 100 / 76;
    const bevel = Math.max(.5, Math.min(r * .80, cap ? 16 : 28));
    const range = depth * .625 + ((cap ? .065 : knob ? .050 : 0) * Math.max(width, height));
    const density = Math.min(devicePixelRatio || 1, 3, Math.sqrt(340000 / (width * height)));
    const canvas = document.createElement('canvas');
    const w = canvas.width = Math.max(1, Math.round(width * density));
    const h = canvas.height = Math.max(1, Math.round(height * density));
    // 곧바로 PNG로 읽는 좌표 지도만 CPU에 둔다. GPU의 페이지 합성이 끝날 때까지
    // 작은 선택 렌즈의 인코딩이 기다려야 하는 일을 피한다.
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const map = ctx.createImageData(w, h);
    const rim = ctx.createImageData(w, h);
    const split = dispersion ? Math.min(.22, 3.2 / range) : 0;
    const out = {},view=incidence(width,height,r);
    const dx = width / w, dy = height / h;
    // 화면 위나 아래에 붙은 시트는 그 방향으로 계속 이어진다.
    // 열린 쪽의 직각 모서리에는 둥근 끝이나 반사선을 그리지 않는다.
    const first = -height / 2 + (flat === 'top' ? 0 : r);
    const last = height / 2 - (flat === 'bottom' ? 0 : r);
    for (let y = 0, index = 0; y < h; y++) {
      const v = (y + .5) * dy - height / 2;
      const ey = v - clamp(v, first, last);
      for (let x = 0; x < w; x++, index += 4) {
        const u = (x + .5) * dx - width / 2;
        const ex = u - clamp(u, -width / 2 + r, width / 2 - r);
        const len = Math.sqrt(ex * ex + ey * ey);
        if(!cap&&!knob&&len<=r-Math.max(bevel,5.75)){
          map.data[index]=map.data[index+1]=128;
          map.data[index+3]=255;
          continue;
        }
        if (len <= r) controlRay(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent, view);
        else { out.x = out.y = out.shadow = out.shine = 0; }
        if (knob && len <= r) {
          // 얕은 비구면 렌즈. 유리 끝에서 변위와 기울기가 모두 0이 된다.
          const lens = peak(len / r);
          out.x = -knobX * u * lens;
          out.y = -knobY * v * lens;
        }
        const {x:sx, y:sy, shadow, shine} = out;
        const alpha = 1 - (1 - shadow) * (1 - shine);
        if (alpha > .001) {
          rim.data[index] = rim.data[index + 1] = rim.data[index + 2] = 255 * shine / alpha;
          rim.data[index + 3] = 255 * alpha;
        }
        map.data[index] = 128 + 127 * sx / range;
        map.data[index + 1] = 128 + 127 * sy / range;
        map.data[index + 2] = len<=r ? 205 * peak((r-len-1.65)/4.1) : 0;
        map.data[index + 3] = svg || len <= r ? 255 : 0;
      }
    }
    let url;
    if (svg) {
      ctx.putImageData(map, 0, 0);
      url = canvas.toDataURL();
    }
    ctx.putImageData(rim, 0, 0);
    return {url, map, split, rim: canvas, scale: range * 255 / 127};
  }

  // 고정판은 캔버스의 물리 화소, 움직이는 물방울은 CSS 좌표로 같은 광선을 읽는다.
  function opticalFilter(defs, data, id, url, w, h, knob, ratio) {
    const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio);
    const {split,scale}=data;
    const filter = create('filter', {id, x: 0, y: 0, width, height,
      filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB'});
    filter.append(create('feImage', {href: url, width, height, preserveAspectRatio: 'none', result: 'map'}));
    const neutral = create('feComponentTransfer', {in: 'map', result: 'centered'});
    for (const ch of ['R', 'G']) neutral.append(create('feFunc' + ch, {type:'linear', slope:1, intercept:-.5 / 255}));
    filter.append(neutral);
    function bend(factor, result) {
      filter.append(create('feDisplacementMap', {
        in:'SourceGraphic', in2:'centered', scale:scale*factor*ratio,
        xChannelSelector:'R', yChannelSelector:'G', result
      }));
    }
    bend(1,'base');
    let mask;
    // 얕은 손잡이에서는 색 분산으로 어긋나는 폭이 0.1px보다 작다. 보이지 않는 분산에 필터 열 단계를 쓰지 않는다.
    if (split && !knob) {
      bend(1+split,'far');
      bend(1-split,'near');
      // 세 광선의 채널을 합치고 B에 기록한 곡면에만 원래 굴절과 섞는다.
      for (const [i,source] of ['far','base','near'].entries()) {
        const matrix = new Array(20).fill(0);
        matrix[i*6] = matrix[18] = 1;
        filter.append(create('feColorMatrix',{in:source,values:matrix.join(' '),result:'ch'+i}));
      }
      mask = create('feColorMatrix',{in:'map',values:maskMatrix(spectralPower),result:'bevel'});
      filter.append(create('feBlend',{in:'ch0',in2:'ch1',mode:'screen',result:'rg'}),
        create('feBlend',{in:'rg',in2:'ch2',mode:'screen',result:'rgb'}), mask,
        create('feComposite',{in:'rgb',in2:'bevel',operator:'in',result:'edge'}),
        create('feComposite',{in:'edge',in2:'base',operator:'over'}));
    }
    if (w*h<50000) filter.append(create('feGaussianBlur',{stdDeviation:(knob ? .33 : .40)*ratio,edgeMode:'duplicate'}));
    defs.append(filter);
    if(mask)data.masks.push(mask);
  }
  function retain(key, width, height, radius, cap, accent, flat, knob, kind, drawn) {
    if (distortions.has(key)) {
      const cached = distortions.get(key);
      cached.refs++;
      return cached;
    }
    const {url, split, scale, map, rim} = vectors(width, height, radius, cap, accent, flat, knob, native&&!drawn);
    const data = {key, split, scale, rim, refs:1, masks:[]};
    if(!native&&!drawn)data.map=map;
    else if(!drawn){
      const id=data.id='xg-displacement-' + (++sequence);
      const svg=data.svg=create('svg', {width: 0, height: 0, 'aria-hidden': 'true', focusable: false});
      svg.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none';
      const defs=create('defs',{});
      data.ratio=kind==='panel'?Math.min(devicePixelRatio,3):1;
      opticalFilter(defs,data,id,url,width,height,knob,data.ratio);
      svg.append(defs);document.body.append(svg);
    }
    distortions.set(key, data);
    return data;
  }
  function drop(ref) {
    if (ref && --ref.refs === 0) {
      ref.svg?.remove();
      distortions.delete(ref.key);
    }
  }
  // Dew의 막대. 유리와 같은 굴절식을 변위 지도로 바꾼 배경 필터다. 밝은 화면과 어두운 화면의 톤만 다르다.
  // 변위 필터를 배경에 쓰지 못하는 브라우저에서는 CSS가 흐림과 톤만 입힌다.
  function see(el, w, h, old) {
    const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2), key = ['live', w, h, r].join('/');
    if (!native || old?.key === key) return old ?? {key: '', refs: 1};
    old?.svg?.remove();
    const side = Math.min(w, h) * .75, reach = Math.min(20, .36 * side), pull = Math.min(60, .65 * side), k = 2;
    const map = document.createElement('canvas'), W = map.width = Math.round(w * k), H = map.height = Math.round(h * k);
    const g = map.getContext('2d'), image = g.createImageData(W, H);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const ax = (x + .5) / k - w / 2, ay = (y + .5) / k - h / 2, qx = Math.abs(ax) - w / 2 + r, qy = Math.abs(ay) - h / 2 + r;
      const len = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)), d = Math.max(0, r - len - Math.min(Math.max(qx, qy), 0));
      const t = Math.max(0, 1 - d / reach), f = (1 - Math.sqrt(1 - t * t)) / 2, round = qx > 0 && qy > 0;
      image.data[i] = Math.round(255 * (.5 - Math.sign(ax) * (round ? qx / len : qx > qy ? 1 : 0) * f));
      image.data[i + 1] = Math.round(255 * (.5 - Math.sign(ay) * (round ? qy / len : qx > qy ? 0 : 1) * f));
      image.data[i + 2] = 128;image.data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    const svg = create('svg', {width: 0, height: 0, 'aria-hidden': 'true', 'data-xg-own': '', style: 'position:absolute'}), href = map.toDataURL();
    // 밝기만 곡선으로 옮기고 색은 남긴다: 결과 = 색 * chroma + (curve(밝기) - 밝기 * chroma). 표에는 음수를 못 적어 .4를 더했다가 뺀다.
    for (const [name, chroma, curve] of [['night', 1.12, v => .1255 + v - .4 * v * v], ['day', .95, v => .5216 + .47 * v]]) {
      const id = 'xg-' + name + '-' + (++seen), box = {x: 0, y: 0, width: w, height: h}, table = Array.from({length: 17}, (_, i) => (curve(i / 16) - chroma * i / 16 + .4).toFixed(4)).join(' ');
      const filter = create('filter', {id, ...box, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB'}), tone = create('feComponentTransfer', {result: 'shift'});
      for (const c of 'RGB') tone.append(create('feFunc' + c, {type: 'table', tableValues: table}));
      filter.append(create('feGaussianBlur', {in: 'SourceGraphic', stdDeviation: 10, result: 'far'}), create('feGaussianBlur', {in: 'SourceGraphic', stdDeviation: 1.3, result: 'near'}),
        create('feComposite', {in: 'far', in2: 'near', operator: 'arithmetic', k2: .72, k3: .28, result: 'scene'}), create('feImage', {href, ...box, preserveAspectRatio: 'none', result: 'map'}),
        create('feDisplacementMap', {in: 'scene', in2: 'map', scale: 2 * pull, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent'}),
        create('feColorMatrix', {values: '.2126 .7152 .0722 0 0 '.repeat(3) + '0 0 0 1 0'}), tone, create('feComposite', {in: 'bent', in2: 'shift', operator: 'arithmetic', k2: chroma, k3: 1, k4: -.4}));
      svg.append(filter);
      el.style.setProperty('--xg-live-' + name, 'url(#' + id + ')');
    }
    root.append(svg);
    return {key, refs: 1, svg};
  }
  let seen = 0;
  function clearPane(el) {
    el.style.removeProperty('--xg-warp');
    el.querySelector(':scope > .xg-shine')?.remove();
    el.removeAttribute('data-xg-optics');
  }
  // 반사광은 모양이 같으면 같은 화소다. 매 단계마다 긴 PNG 문자열을
  // 스타일에서 다시 읽지 않도록 원래 해상도의 그림을 한 번만 붙인다.
  function reflect(el,rim) {
    let layer=el.querySelector(':scope > .xg-shine');
    if(!layer){
      layer=document.createElement('canvas');
      layer.className='xg-shine';layer.dataset.xgOwn='';
      layer.setAttribute('aria-hidden','true');
      el.append(layer);
    }
    layer.width=rim.width;
    layer.height=rim.height;
    layer.getContext('2d',{willReadFrequently:true}).drawImage(rim,0,0);
  }
  function shapeKey(...shape){return [...shape,devicePixelRatio].join('/')}
  function mountPane(el) {
    if (panes.has(el)) return panes.get(el);
    // 고정판은 위치나 배경, 농도가 바뀔 때만 세 광선으로 다시 그린다.
    const kind=el.matches('.xg-panel')?'panel':'';
    // WebGL에서는 라이브러리가 만든 조작부의 굴절도 렌더러가 그린다. 여기서는 반사만 붙인다.
    const drawn=renderer.accelerated&&!kind&&'xgOwn' in el.dataset;
    let ref,radius;
    function refresh() {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h || opaque.matches) {
        clearPane(el);
        drop(ref); ref = null;
        return;
      }
      // 떠 있는 판은 광선, 유백색, 반사까지 렌더러가 한 번에 그린다.
      if (kind && !el.parentElement.parentElement?.closest(paneSelector)) {
        el.setAttribute('data-xg-optics', '');
        if ('xgLive' in el.dataset) ref = see(el, w, h, ref);
        return;
      }
      const cap = el.classList.contains('xg-lens');
      const style = getComputedStyle(el);
      const px = corner => parseFloat(corner) * (corner.endsWith('%') ? Math.min(w,h) / 100 : 1);
      const top = px(style.borderTopLeftRadius), bottom = px(style.borderBottomLeftRadius);
      const flat = !top ? 'top' : !bottom ? 'bottom' : '';
      const r = radius = Math.min(Math.max(top,bottom,1), w / 2, h / 2);
      const knob = el.parentElement.matches('[data-xg-opacity],[data-xg-switch]');
      const accent = knob || el.classList.contains('xg-accent');
      const key = shapeKey(w,h,r,cap,accent,flat,knob,kind,drawn);
      if (ref && ref.key === key) return;
      const prev = ref;
      ref = retain(key, w, h, r, cap, accent, flat, knob, kind, drawn);
      if(native&&!kind&&!drawn)el.style.setProperty('--xg-warp','url(#'+ref.id+')');
      reflect(el,ref.rim);
      el.setAttribute('data-xg-optics', '');
      drop(prev);
    }
    const fallback=el.classList.contains('xg-lens') ? (native||drawn ? null : paintedLens(el)) : paintedTrack(el);
    const api = {get field(){return ref}, get radius(){return radius}, refresh, destroy() {
      fallback?.destroy();

      watcher.unobserve(el);
      drop(ref);
      clearPane(el);
      panes.delete(el);
    }};
    panes.set(el, api);
    watcher.observe(el);
    refresh();
    return api;
  }

  // WebKit과 Firefox 일부 버전은 CSS.supports만 통과하고 배경은 변형하지 않는다.
  // 실제 HTML을 뒤에 둔 경우에만 CSS 합성기를 이용한다. 배경 사진은 항상 별도 렌더러로 그린다.
  const native = CSS.supports('backdrop-filter','url(#xg)') && /Chrom(e|ium)\//.test(navigator.userAgent)
    && 'filter' in CanvasRenderingContext2D.prototype;
  root.dataset.xg = native ? 'svg' : 'canvas';
  const watcher = new ResizeObserver(list => {
    for (const {target} of list) panes.get(target)?.refresh();
    if(renderer.accelerated||list.some(({target})=>target.matches('.xg-panel')))request();
    requestPaint();
  });
  const mounted = new Set();
  const opaque = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
  let dpr = devicePixelRatio;
  function refreshAll() {
    for (const el of mounted) panes.get(el)?.refresh();
    request();
    requestPaint();
  }
  listen(opaque,'change',refreshAll);
  listen(global,'resize', () => {
    if (dpr !== devicePixelRatio) { dpr = devicePixelRatio; refreshAll(); }
  });

  // 같은 크기의 새 컨트롤을 먼저 붙인다. 탭을 옮길 때도 기존 지도를 재사용한다.
  function syncPanes() {
    for (const el of root.querySelectorAll('.xg-glass')) {
      if (!mounted.has(el)) { mounted.add(el); mountPane(el); }
    }
    for (const el of mounted) {
      if (root.contains(el)) continue;
      panes.get(el).destroy();
      mounted.delete(el);
    }
    if (!renderer.accelerated) requestPaint();
  }

  // Safari 등 backdrop-filter의 SVG 변위가 없는 환경. 작은 조작부의 바탕을
  // 캔버스에 직접 그리고, 같은 형상 지도를 그 바탕에 적용한다. 화면 캡처는 하지 않는다.
  // WebKit의 소프트웨어 합성에서도 유리 안쪽만 부드럽게 만든다. 투명한 바탕의
  // 가장자리에 검은색이 섞이지 않도록 두 방향의 가중치를 premultiplied RGBA로 더한다.
  const buffers = [document.createElement('canvas'),document.createElement('canvas')];
  function frost(source, sigma) {
    const radius = Math.ceil(sigma*3), taps=[];
    let sum=0;
    for(let i=-radius;i<=radius;i++){
      const weight=Math.exp(-.5*i*i/(sigma*sigma));
      sum+=weight;taps.push([i,weight]);
    }
    let g;
    for(const [i,target] of buffers.entries()){
      target.width=source.width;target.height=source.height;
      g=target.getContext('2d',{willReadFrequently:true});
      g.globalCompositeOperation='lighter';
      for(const [at,weight] of taps){
        g.globalAlpha=weight/sum;
        g.drawImage(source,i===0?at:0,i===1?at:0);
      }
      source=target;
    }
    return g.getImageData(0,0,source.width,source.height).data;
  }

  // 조작부와 유리판은 한 좌표 지도를 공유하고 네 이웃 화소를 선형 보간한다.
  function distort(out,src,field,w,h,left,top,kw,kh,width,height,frosted,solid=false) {
    const W=out.width,H=out.height;
    function sample(sx,sy,c) {
      sx=clamp(sx,0,W-1);sy=clamp(sy,0,H-1);
      const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
      const a=(iy*W+ix)*4+c,b=ix<W-1?a+4:a,d=iy<H-1?a+4*W:a;
      return ((1-fx)*src[a]+fx*src[b])*(1-fy)+((1-fx)*src[d]+fx*src[d+b-a])*fy;
    }
    const map=field.map, xs=W/w, ys=H/h;
    const l=Math.round(left*xs),t=Math.round(top*ys);
    const mx=map.width/(kw*xs), my=map.height/(kh*ys);
    const dxScale=field.scale*kw*xs/(255*width),dyScale=field.scale*kh*ys/(255*height);
    for(let y=Math.max(0,t);y<Math.min(H,t+kh*ys);y++){
      const row=Math.floor((y-t)*my)*map.width;
      for(let x=Math.max(0,l);x<Math.min(W,l+kw*xs);x++){
        const j=(row+Math.floor((x-l)*mx))*4;
        const dx=map.data[j]-128,dy=map.data[j+1]-128;
        if(!map.data[j+3]||(!dx&&!dy&&!frosted))continue;
        const sx=x+dx*dxScale,sy=y+dy*dyScale;
        const mix=map.data[j+2]/255*spectralPower;
        const k=(y*W+x)*4;
        // RGB가 공유하는 기본 광선의 좌표·가중치는 한 번만 계산한다.
        const cx=clamp(sx,0,W-1),cy=clamp(sy,0,H-1);
        const ix=cx|0,iy=cy|0,fx=cx-ix,fy=cy-iy;
        const a=4*(iy*W+ix),b=ix<W-1?a+4:a,d=iy<H-1?a+4*W:a,e=d+b-a;
        const tl=(1-fx)*(1-fy),tr=fx*(1-fy),bl=(1-fx)*fy,br=fx*fy;
        for(let i=0;i<(solid?3:4);i++){
          let value=tl*src[a+i]+tr*src[b+i]+bl*src[d+i]+br*src[e+i];
          if(mix && (i===0||i===2)){
            const delta=(1-i)*field.split;
            value+=mix*(sample(sx+dx*dxScale*delta,sy+dy*dyScale*delta,i)-value);
          }
          out.data[k+i]=value;
        }
      }
    }
  }

  const tracks = new Map();
  let requested = 0;
  // WebGL에서는 장면과 같은 프레임에 이어서 그린다. 손잡이와 막대가 서로 다른 순간의 위치를 쓰지 않게 한다.
  // 불투명도만 바뀌면 슬라이더만 다시 잰다.
  function requestPaint(sliders) {
    if (renderer.accelerated) {
      for (const track of tracks.values()) if (sliders!==true || track.slider) track.stale = true;
      request();
    } else if (!dead && tracks.size && !requested) requested = requestAnimationFrame(paintTracks);
  }
  // 모두 잰 다음에 그린다. 캔버스를 붙이면서 재면 그때마다 레이아웃을 다시 계산한다.
  function paintTracks() {
    requested = 0;
    const strokes = [];
    for (const track of tracks.values()) strokes.push(track.paint());
    for (const stroke of strokes) stroke?.();
  }
  // CSS 배경 변위를 지원하지 않아도 이미 그린 부모 유리에서 작은 선택 영역만 다시 읽는다.
  // 움직임, 스크롤, 배경 변경이 없을 때에는 새 프레임도 화면 복사도 요청하지 않는다.
  let frameKey;
  function paintSelections(key) {
    if(native)return;
    frameKey=key;
    for(const track of tracks.values())if(track.lens)track.paint();
  }
  function paintedLens(el) {
    const canvas=document.createElement('canvas');
    canvas.className='xg-field';canvas.setAttribute('aria-hidden','true');
    const g=canvas.getContext('2d',{willReadFrequently:true});
    let key;
    function paint() {
      const field=panes.get(el)?.field;
      const bg=el.closest('[data-xg-float]')?.querySelector(':scope > .xg-wash');
      const source=bg?.offsetWidth?bg:surfaceCanvas;
      if(!field||!source||!frameKey||root.dataset.xgRender!=='lens') {
        canvas.remove();key=null;return;
      }
      const a=el.getBoundingClientRect(),b=source.getBoundingClientRect();
      if(!a.width||!a.height||!b.width||!b.height||a.bottom<0||a.top>innerHeight)return;
      if(el.getAnimations().some(anim=>anim.playState==='running'))requestPaint();
      const x=(a.left-b.left)*source.width/b.width,y=(a.top-b.top)*source.height/b.height;
      const width=a.width*source.width/b.width,height=a.height*source.height/b.height;
      const css=getComputedStyle(el);
      const finished=source===bg&&bg?.hasAttribute('data-xg-painted');
      const veil=source===bg&&!finished?parseFloat(css.getPropertyValue('--xg-veil')):0;
      const tint=finished?'':css.getPropertyValue('--xg-legibility').trim();
      const id=[frameKey,field.key,source.dataset.at,x,y,width,height,veil,spectralPower,tint].join('/');
      if(id===key)return;
      key=id;
      const W=canvas.width=field.map.width,H=canvas.height=field.map.height;
      g.drawImage(source,x,y,width,height,0,0,W,H);
      if(veil){
        // 가림판은 유백색을 섞기 전의 영상이다. 부모와 같은 색을 이 한 번만 혼합한다.
        g.fillStyle='rgba(251,251,254,'+veil+')';g.fillRect(0,0,W,H);
      }
      // 배경 캔버스에 없는 부모의 CSS 대비 보정도 이동 렌즈에 한 번만 반영한다.
      if(tint && tint!=='transparent'){
        g.fillStyle=tint;g.fillRect(0,0,W,H);
      }
      const out=g.getImageData(0,0,W,H);
      distort(out,out.data.slice(),field,W,H,0,0,W,H,el.offsetWidth,el.offsetHeight,false);
      g.putImageData(out,0,0);
      if(!canvas.isConnected)el.append(canvas);
    }
    const api={lens:true,paint,destroy(){tracks.delete(el);canvas.remove()}};
    tracks.set(el,api);
    requestPaint();
    return api;
  }

  // 손잡이와 같은 렌즈를 거꾸로 풀어 막대 윤곽을 구한다. SVG 변위가 얇은 선을
  // 정수 화소로 반올림하는 브라우저에서도 손잡이 양쪽의 위치와 접선이 이어진다.
  function refractedTrack(ctx, cx, cy, kw, kh, start, length, thickness, value, style) {
    const r = kh / 2, flat = Math.max(0, kw / 2 - r);
    function point(x, y) {
      const u = x - cx;
      if (Math.abs(u) >= kw / 2) { ctx.lineTo(x,cy+y); return; }
      // 광선이 읽는 점을 고정하고, 그 점이 보이는 표면 위치를 이분법으로 찾는다.
      let lo = 0, hi = 1, dx, dy;
      for (let i = 0; i < 6; i++) {
        const k = (lo + hi) * .5;
        dx = u / (1 - knobX * k);
        dy = y / (1 - knobY * k);
        const end = Math.max(0, Math.abs(dx) - flat);
        if (peak(Math.hypot(end,dy) / r) > k) lo = k;
        else hi = k;
      }
      ctx.lineTo(cx+dx,cy+dy);
    }
    function paint(span, color) {
      if (span <= 0) return;
      const cap = Math.min(thickness / 2,span / 2), a = start+cap, b = start+span-cap;
      const from = Math.max(a,cx-kw/2), to = Math.min(b,cx+kw/2);
      const step = Math.max(1, (to - from) / Math.max(1, Math.ceil((to - from) / 1.5)));
      ctx.beginPath();
      for (let side = 0; side < 2; side++) {
        const v = side ? cap : -cap;
        point(side ? b : a,v);
        if (to > from) {
          for (let pos = 0; pos <= to - from + .01; pos += step) {
            const p = Math.min(pos, to - from);
            point(side ? to - p : from + p, v);
          }
        }
        for (let i = 0; i <= 14; i++) {
          const t = Math.PI * (i / 14 + side - .5);
          point((side ? a : b) + cap*Math.cos(t),cap*Math.sin(t));
        }
      }
      ctx.closePath();
      ctx.fillStyle=color;
      ctx.fill();
    }
    paint(length,style.backgroundColor);
    paint(length*value/100,style.color);
  }

  function paintedTrack(el) {
    const box = el.parentElement;
    const slider=box.matches('[data-xg-opacity]');
    const drawn=renderer.accelerated;
    // 스위치의 손잡이는 한 가지 색인 캡슐 안에 있다. CSS나 WebGL이 뒤를 굴절시킬 수 있으면 덧그릴 것이 없다.
    // Dew의 막대는 CSS만으로 그린다.
    if(dew||!slider&&(native||drawn||!box.matches('[data-xg-switch]')))return;
    const canvas = document.createElement('canvas');
    canvas.className = slider ? 'xg-field xg-curve' : 'xg-field';
    canvas.setAttribute('aria-hidden','true');
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const switching = box.matches('[data-xg-switch]');
    const input = box.querySelector('input');
    let key = '', look = null, lookAt;
    function paint() {
      if (drawn && !api.stale) return;
      api.stale = false;
      const field = panes.get(el)?.field;
      if (!field || !box.offsetWidth || !el.offsetWidth) {
        // 숨어 있는 동안 class를 되풀이해 쓰면 앱의 변경으로 보여 프레임을 계속 요청하게 된다.
        if (key) { box.classList.remove('xg-painted'); canvas.remove(); key = ''; }
        return;
      }
      const w = box.clientWidth, h = box.clientHeight;
      const track = input && box.querySelector('.xg-line');
      if (slider && !track) return;
      const on = box.getAttribute('aria-checked') === 'true';
      const value = input?.valueAsNumber;
      const rect = box.getBoundingClientRect(), knob = el.getBoundingClientRect();
      // 막대의 색과 두께는 앱의 스타일이나 크기가 바뀐 뒤에만 다시 읽는다.
      const sig = [styled,root.dataset.xgTone,root.dataset.xgContrast,w,h,on].join();
      if (!look || lookAt !== sig) {
        lookAt = sig;
        const css = track && getComputedStyle(track), line = track?.getBoundingClientRect();
        look = track ? {backgroundColor:css.backgroundColor, color:css.color, start:(line.left - rect.left) * w / rect.width,
          length:line.width * w / rect.width, thickness:line.height * h / rect.height} : {};
        if (switching) {
          const css = getComputedStyle(box), brand = name => css.getPropertyValue('--xg-brand-progress'+name).trim();
          look.color = root.dataset.xgTone === 'light' && brand('-dark') || brand('') || '#1686da';
          look.sigma = parseFloat(getComputedStyle(el).getPropertyValue('--xg-frost')) || 0;
        }
      }
      const left = (knob.left - rect.left) * w / rect.width, top = (knob.top - rect.top) * h / rect.height;
      const kw = knob.width * w / rect.width, kh = knob.height * h / rect.height;
      const id = [w,h,left,top,kw,kh,on,value,look.backgroundColor,look.color,look.start,look.length,look.thickness,slider||[look.sigma,spectralPower],field.key].join('/');
      if (!drawn && el.getAnimations().some(a => a.playState === 'running')) requestPaint();
      if (key === id) return;
      key = id;
      return () => stroke({w,h,left,top,kw,kh,on,value,field,sigma:look.sigma});
    }
    function stroke({w,h,left,top,kw,kh,on,value,field,sigma}) {
      if (!canvas.isConnected) box.insertBefore(canvas,el);
      box.classList.add('xg-painted');
      const scale = slider ? clamp(devicePixelRatio,2,3) : Math.min(devicePixelRatio,2);
      const W = Math.round(w*scale), H = Math.round(h*scale);
      if(canvas.width!==W||canvas.height!==H){
        canvas.width=W;canvas.height=H;
      }else{
        ctx.resetTransform();
        ctx.globalCompositeOperation='source-over';
        ctx.clearRect(0,0,W,H);
      }
      ctx.scale(W/w,H/h);
      if (slider) {
        refractedTrack(ctx,left+kw/2,top+kh/2,kw,kh,look.start,look.length,look.thickness,value,look);
        // 막대와 겹친 부분에도 손잡이와 같은 반사를 한 번만 입힌다.
        ctx.globalCompositeOperation='source-atop';
        ctx.drawImage(field.rim,left,top,kw,kh);
        return;
      }
      const fill = (x,length,height,paint) => {
        ctx.beginPath();
        ctx.roundRect(x,(h-height)/2,length,height,height/2);
        ctx.fillStyle=paint;
        ctx.fill();
      };
      if (switching) {
        const width = 60, start = (w - width) / 2;
        ctx.save();
        ctx.globalAlpha = on ? 0.66 : 0.36;
        fill(start, width, 31, on ? look.color : '#7b8ca2');
        ctx.restore();
      }
      const out=ctx.getImageData(0,0,W,H);
      const src=sigma>.12?frost(canvas,sigma*scale):out.data.slice();
      distort(out,src,field,w,h,left,top,kw,kh,el.offsetWidth,el.offsetHeight,sigma>.12);
      ctx.putImageData(out,0,0);
    }
    const resize = new ResizeObserver(requestPaint);
    resize.observe(box);
    const changes=new MutationObserver(requestPaint);
    changes.observe(box,{attributes:true,attributeFilter:['aria-checked']});
    changes.observe(el,{attributes:true,attributeFilter:['aria-valuenow']});
    box.addEventListener('transitionrun',requestPaint);
    const api = {paint, slider, stale:true, destroy() {
      tracks.delete(el); resize.disconnect(); changes.disconnect(); box.removeEventListener('transitionrun',requestPaint);
      box.classList.remove('xg-painted'); canvas.remove();
    }};
    tracks.set(el,api);
    requestPaint();
    return api;
  }

  function bindGlassTouch(input,signal){
   let drag;
   const place=x=>{
     const value=clamp(Math.round((x-drag.origin)*100/drag.length),0,100);
     if(input.valueAsNumber===value)return;
     input.valueAsNumber=value;
     input.dispatchEvent(new Event('input',{bubbles:true}));
   };
   input.addEventListener('touchstart',e=>{
     if(input.disabled||e.touches.length!==1||!e.cancelable)return;
     const knob=input.parentElement.querySelector('.xg-thumb').offsetWidth;
     const {left,width}=input.getBoundingClientRect(),length=width-knob;
     if(!knob||length<=0)return; // 강제 색상 모드에서는 시스템 손잡이를 사용한다.
     e.preventDefault();
     const {identifier,clientX}=e.changedTouches[0],start=input.valueAsNumber;
     const origin=left+knob/2,offset=clientX-origin-start*length/100;
     drag={identifier,start,length,origin:origin+(Math.abs(offset)<=knob/2?offset:0)};
     input.classList.add('xg-dragging');
     place(clientX);
   },{signal,passive:false});
   const current=e=>drag&&Array.from(e.changedTouches).find(t=>t.identifier===drag.identifier);
   input.addEventListener('touchmove',e=>{
     const touch=current(e);
     if(touch)place(touch.clientX);
   },{signal,passive:true});
   const end=e=>{
     if(!current(e))return;
     const {start}=drag;drag=null;
     input.classList.remove('xg-dragging');
     if(input.valueAsNumber!==start)input.dispatchEvent(new Event('change',{bubbles:true}));
   };
   input.addEventListener('touchend',end,{signal});
   input.addEventListener('touchcancel',end,{signal});
  }

const Wallpaper=(()=>{
  const makeCanvas=()=>document.createElement('canvas');
  const passX = makeCanvas();
  function diffuse(source, width, height, amount, precise = false) {
    // 세로 합성 결과는 해당 장면의 텍스처 원본이다. 같은 스레드에서
    // 다음 밝기를 준비할 때도 가로 작업판만 공유한다.
    const passY=makeCanvas();
    const step = Math.max(1, amount / 2.75), sigma = amount / step;
    const w = Math.ceil(width / step), h = Math.ceil(height / step);
    const weight = i => Math.exp(-i * i / (2 * sigma * sigma));
    passY.width = passX.width = w;
    passY.height = passX.height = h;
    const scaled = passY.getContext('2d', {alpha:false});
    scaled.imageSmoothingQuality = 'high';
    scaled.drawImage(source, 0, 0, w, h);
    // 소프트웨어 캔버스에서 반투명한 사본을 차례로 겹치면 매번 8비트로
    // 반올림돼 색이 어두워진다. 축마다 더한 뒤 한 번만 반올림한다.
    if (precise) {
      const image = scaled.getImageData(0,0,w,h);
      const scratch = new Uint8ClampedArray(image.data.length);
      const kernel = Array.from({length: 1 + Math.floor(3*sigma)}, (_,i)=>weight(i));
      const sum = 2*kernel.reduce((a,b)=>a+b) - 1;
      function convolve(src,dst,step,length) {
        for (let i=0; i<src.length; i+=4) {
          const pos = Math.floor(i/step)%length;
          let r=src[i], g=src[i+1], b=src[i+2];
          for (let t=1;t<kernel.length;t++) {
            const l=i-step*Math.min(pos,t), h=i+step*Math.min(length-1-pos,t);
            r+=(src[l]+src[h])*kernel[t];
            g+=(src[l+1]+src[h+1])*kernel[t];
            b+=(src[l+2]+src[h+2])*kernel[t];
          }
          dst[i]=r/sum; dst[i+1]=g/sum; dst[i+2]=b/sum;
        }
      }
      convolve(image.data,scratch,4,w);
      convolve(scratch,image.data,4*w,h);
      scaled.putImageData(image,0,0);
      return passY;
    }
    function sweep(from, to, dx, dy) {
      const g = to.getContext('2d', {alpha:false});
      g.imageSmoothingQuality = 'low'; // 1:1에서 이웃한 두 점을 선형 보간한다.
      g.drawImage(from, 0, 0);
      let sum = 1;
      for (let i = 1; i <= 3 * sigma; i += 2) {
        const pair = weight(i) + weight(i+1), offset = i + weight(i+1) / pair;
        for (const sign of [-1, 1]) {
          sum += pair;
          g.globalAlpha = pair / sum;
          g.drawImage(from, sign * dx * offset, sign * dy * offset);
        }
      }
      g.globalAlpha = 1;
    }
    sweep(passY, passX, 1, 0);
    sweep(passX, passY, 0, 1);
    return passY;
  }
  // 휴대폰을 길게 잡아도 같은 위치에 물빛이 걸리도록 짧은 변을 기준으로 그린다.
  function azure(ctx, width, height, light) {
    const wide = width > 880 && width > height;
    const scale = wide ? height : Math.min(width, height);
    ctx.save();
    ctx.scale(width, scale);
    function paint(gradient, stops) {
      for (const [at, dark, day] of stops) gradient.addColorStop(at, light ? day : dark);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1, height / scale);
    }
    paint(ctx.createLinearGradient(.03, .08, 1, 1.8), [
      [0,'#0868bd','#addefc'],[.43,'#133782','#aac4ff'],[.76,'#272965','#c9c6f6'],[1,'#101d46','#e2e1ff']
    ]);
    function pool(x, y, w, h, skew, stops) {
      ctx.save();
      ctx.transform(w, 0, skew * h, h, x, y);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [at, dark, day] of stops) gradient.addColorStop(at, light ? day : dark);
      ctx.fillStyle = gradient;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    pool(wide ? .55 : 1.05, -.10, wide ? .355 : .94, 1.49, -.07, [
      [0,wide?'#d95589':'#fc7ba0','#ffcecc'],[.35,wide?'#a73c7c':'#d05a8c','#ffb8d2'],[.70,'#874389','#f7c6f9'],[1,'#59338700','#dbd4ff00']
    ]);
    // 얇고 밝은 지점 양옆으로 서로 다른 폭의 반그림자를 둔다.
    const drift = wide ? -.78 : -.556;
    const radius = wide ? 1.58 : 1.77;
    pool(wide ? -.62 : -.23, 0, 1.26, radius * 1.17, drift + (wide ? .10 : .17), [
      [0,'#06449b','#86cdff'],[.76,'#06449b','#86cdff'],[.80,'#1556a6db','#89cdffff'],
      [.91,'#38469d55','#b0b8fd55'],[1,'#4c479600','#d5cfff00']
    ]);
    pool(wide ? -.55 : -.16, 0, 1.1, radius, drift, [
      [0,'#0c2057','#e4f5ff'],[.42,'#08226a','#b3d6ff'],[.65,'#062670','#87bafa'],
      [.78,'#073687','#66bcff'],[.86,'#085eac','#53c2ff'],[.901,'#117ec5','#69d6ff'],
      [.92,'#19a9f0','#a8ebff'],[.93,'#28ceff','#ebffff'],[.947,'#49b3dec0','#c9ffffba'],
      [.966,'#618bc897','#d9f6ff6e'],[1,'#856ab200','#edeaff00']
    ]);
    paint(ctx.createLinearGradient(0,.55,0,1.27), [
      [0,'#12317900','#b7d7ff00'],[.46,'#1d3b9126','#b2baf522'],[1,'#142c7670','#b6b6ff85']
    ]);
    ctx.restore();
  }
  // 사진을 바꾸거나 창 크기가 바뀔 때만 부드러운 노출 마스크를 만든다.
  // 명암 경계를 가로지르는 글자에도 같은 색을 쓸 수 있도록 어두운 모드의
  // 밝은 안개와 밝은 모드의 진한 그늘만 눌러 준다. 원본의 해상도는 유지한다.
  function balancePhoto(ctx,width,height,light) {
    const mask=makeCanvas();
    const w=mask.width=Math.ceil(width/5),h=mask.height=Math.ceil(height/5);
    const g=mask.getContext('2d',{willReadFrequently:true});
    g.imageSmoothingQuality='high';
    g.drawImage(ctx.canvas,0,0,w,h);
    const data=g.getImageData(0,0,w,h),raw=data.data;
    for(let i=0;i<raw.length;i+=4){
      const luma=Math.sqrt(.213*raw[i]**2+.715*raw[i+1]**2+.072*raw[i+2]**2);
      const level=light ? 255-luma : luma;
      // 밝은 사진은 유리 안의 깊은 그늘만 들어 올린다. WebGL exposure와 같은 곡선.
      const target=light ? (level<=108 ? level : 108+15*(1-Math.exp((108-level)/25)))
                         : (level<=64 ? level : 64+34*(1-Math.exp((64-level)/53)));
      const tint=light ? 255 : 0;
      raw[i]=raw[i+1]=raw[i+2]=tint;
      raw[i+3]=level?255*(1-target/level):0;
    }
    g.putImageData(data,0,0);
    ctx.drawImage(mask,0,0,width,height);
  }
  // 밝기 보정 전의 원본만 그린다.
  function original(ctx,width,height,light) {
    const source=state.background;
    if(source==='azure') return azure(ctx,width,height,light);
    const grad=ctx.createLinearGradient(0,0,width*.9,height);
    grad.addColorStop(0,light?'#f1f7ff':'#162538');
    grad.addColorStop(.89,light?'#bacde4':'#303951');
    ctx.fillStyle=grad;ctx.fillRect(0,0,width,height);
    if (typeof source==='function') {
      ctx.save();
      try { source(ctx,width,height,light); } finally { ctx.restore(); }
    } else if (isPhoto(source)) {
      const iw=source.naturalWidth ?? source.width,ih=source.naturalHeight ?? source.height;
      const k=Math.max(width/iw,height/ih), w=iw*k,h=ih*k;
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(source,(width-w)/2,(height-h)/2,w,h);
    }
  }
  function draw(ctx,width,height,light,captureSource) {
    original(ctx,width,height,light);
    if(!isPhoto(state.background))return;
    captureSource(ctx.canvas);
    if(!light){
      const shade=ctx.createLinearGradient(0,0,0,Math.min(height*.4,190));
      shade.addColorStop(.32,'#05132771');
      shade.addColorStop(1,'#0611243d');
      ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
    }
    balancePhoto(ctx,width,height,light);
  }
  // Canvas 2D에서 쓰는 원본·흐림·조명. WebGL 2는 같은 계산을 GPU에서 한다.
  function scene({w,h,res,light,balance,dispersion}){
    const width=Math.round(w*res),height=Math.round(h*res);
    function copyOf(src,x=width,y=height){
      const c=makeCanvas();
      c.width=x;c.height=y;
      if(src)c.getContext('2d',{alpha:false}).drawImage(src,0,0,x,y);
      return c;
    }
    const surface=copyOf(),g=surface.getContext('2d',{alpha:false});
    let backdrop=surface,radiance=null;
    g.setTransform(width/w,0,0,height/h,0,0);
    // 명암 보정 전 저주파만 보존해 글자와 가는 무늬에 가짜 색이 생기지 않게 한다.
    draw(g,w,h,light,src=>{
      if(light)backdrop=copyOf(src);
      if(dispersion)radiance=copyOf(diffuse(src,w,h,5.2,true));
    });
    if(balance&&!light){
      backdrop=copyOf(surface);
      balancePhoto(g,w,h,false);
      g.globalAlpha=.16;g.drawImage(backdrop,0,0,w,h);g.globalAlpha=1;
    }
    return {surface,soft:copyOf(diffuse(surface,w,h,2.35,!!dispersion)),backdrop,radiance};
  }
  const release=()=>{passX.width=passX.height=1};
  return {scene,original,release,get hasImage(){return isPhoto(state.background)}};
})();

const renderer=(()=>{
// The optical field of a slab extends beyond its corner radius. Only this
// inset is guaranteed to be flat in both the old and new scroll positions.
function prismBand(width,height,r) {
  const short=Math.min(width,height)*.5;
  const ratio=r/Math.max(.5,short);
  const aspect=Math.abs(width-height)/Math.max(1,2*short);
  // Circles, squircles, and pills carry smooth full-body curvature across their short axis.
  if(ratio>.79||((ratio>.29&&ratio<.97&&aspect<.66)))return short;
  const R=clamp(.62*r+22,26,48);
  const bCorner=clamp(.96*r+26,38,56);
  const slabBand=Math.max(bCorner+6,R*1.24);
  return Math.min(short,Math.max(slabBand,28));
}
function flatInset(width,height,r) {
  const band=prismBand(width,height,r);
  return band+Math.max(0,r-band)*(1-Math.SQRT1_2);
}

const ramp=(lo,hi,x)=>{
  const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));
  return t*t*(3-2*t);
};
function paneField(w,h,r,view) {
  const small=Math.min(w,h)*.5;
  const ratio=r/Math.max(.5,small);
  const aspect=Math.abs(w-h)/Math.max(1,2*small);
  const slab=1-ramp(.36,.82,ratio);
  const disk=ramp(.80,.99,ratio)*(1-ramp(.02,.78,aspect));
  const squircle=ramp(.30,.62,ratio)*(1-ramp(.78,.96,ratio))*(1-ramp(.08,.65,aspect));
  const R=clamp(.62*r+22,26,48)*(1-squircle)+Math.min(56,.88*r+12)*squircle;
  const depth=Math.max(.5,Math.min(34,.92*r)*(1-slab)+clamp(.65*r+14,18,36)*slab);
  return {w:w*.5,h:h*.5,r,view,slab,disk,squircle,R,depth};
}
function meniscusOffset(f,bevel,lip,pExp,capRatio) {
  if(f<=0)return 0;
  const s=Math.pow(f,pExp)*.90;
  const c=Math.sqrt(Math.max(0,1-s*s));
  const st=s/1.50,ct=Math.sqrt(Math.max(0,1-st*st));
  const bend=(s*ct-c*st)/Math.max(.001,c*ct+s*st);
  const raw=1.947368*bevel*lip*(.48+.52*c)*bend;
  const cap=Math.max(.5,capRatio*bevel);
  return raw*cap/Math.sqrt(raw*raw+cap*cap);
}
// Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
function tracePane(out,field,b,a,nx,ny,d) {
  const {w,h,r,slab,disk,squircle,R,view}=field,vx=view.x,vy=view.y;
  const x=Math.max(-1,Math.min(1,b/w)),y=Math.max(-1,Math.min(1,a/h));
  let dx=0,dy=0,slope=0,bend=0;
  if(slab<1){
    const horiz=w>=h;
    const endCap=Math.pow(Math.abs(horiz?nx:ny),1.5);
    const bFlank=Math.max(.5,Math.min(.95*r,50));
    const bEnd=Math.max(.5,Math.min(r,54));
    const bevel=bFlank+(bEnd-bFlank)*endCap;
    const f=Math.max(0,Math.min(1,1-d/bevel));
    const lip=1.38+(1.28-1.38)*endCap;
    const pExp=1.38+(1.34-1.38)*endCap;
    const capR=.54+(.48-.54)*endCap;
    const off=meniscusOffset(f,bevel,lip,pExp,capR);
    // Smooth full-height cylindrical barrel curvature along the short axis (zero S-twist along long axis).
    const sCoord=horiz?a:b, sNorm=Math.abs(horiz?y:x);
    const barrel=sCoord*.115*(1-.34*sNorm)*(1-.55*endCap);
    const endCore=ramp(.05,.95,endCap);
    const pull=.065*endCore*f*(1-.45*f);
    const z=nx*y-ny*x;
    dx=nx*off+b*pull+(horiz?0:barrel);
    dy=ny*off+a*pull+(horiz?barrel:0);
    slope=Math.max(f,.28*sNorm*(1-endCap));
    bend=ramp(0,1,.88*endCap+.52*z*z);
    if(disk>0){
      const radNorm=Math.min(1,Math.hypot(b,a)/Math.max(1,r));
      const qb=Math.max(.5,Math.min(r,56));
      const q=Math.max(0,Math.min(1,1-d/qb));
      const domePull=.24*Math.min(r,72)*radNorm*(1-.28*radNorm*radNorm);
      const size=-(domePull+meniscusOffset(q,qb,1.68,1.32,.72));
      const skew=nx*vy-ny*vx;
      const sweep=.04*skew*q;
      const factor=size/Math.sqrt(1+sweep*sweep);
      dx+=((nx-ny*sweep)*factor-dx)*disk;
      dy+=((ny+nx*sweep)*factor-dy)*disk;
      slope+=(Math.max(q,.44*radNorm)-slope)*disk;bend+=(1-bend)*disk;
    }
  }
  if(slab>0){
    const ex=Math.max(0,w-Math.abs(b)),ey=Math.max(0,h-Math.abs(a));
    const ax=Math.max(.5,Math.min(w*.94,R)),ay=Math.max(.5,Math.min(h*.94,R));
    const u=1-ex/ax,v=1-ey/ay;
    const rx=.5*(u+Math.sqrt(u*u+.028)),ry=.5*(v+Math.sqrt(v*v+.028));
    const length=Math.max(.0001,Math.sqrt(rx*rx+ry*ry));
    const mx=Math.sign(b)*ramp(0,.15,Math.abs(x))*rx/length;
    const my=Math.sign(a)*ramp(0,.15,Math.abs(y))*ry/length;
    const corner=2*Math.abs(mx*my),near=Math.min(ex,ey);
    const face=near+(d-near)*ramp(0,1,corner);
    const dist=face+(Math.max(0,(1-length)*R)-face)*.46*(1-ramp(.55,1.05,length));
    const bEdge=clamp(.72*r+22,28,46),bCorner=clamp(.96*r+26,38,56);
    const cMix=ramp(0,.85,corner);
    const bevelBase=bEdge+(bCorner-bEdge)*cMix;
    const bevel=Math.max(.5,bevelBase+(Math.min(.90*r,50)-bevelBase)*squircle);
    const f=Math.max(0,Math.min(1,1-dist/bevel));
    const lip=(.95+(1.30-.95)*corner)*(1-squircle)+1.34*squircle;
    const pExp=(1.44+(1.34-1.44)*corner)*(1-squircle)+1.32*squircle;
    const capR=(.38+(.48-.38)*corner)*(1-squircle)+.54*squircle;
    const off=meniscusOffset(f,bevel,lip,pExp,capR);
    const cDome=Math.max(0,1-(x*x+y*y));
    const cush=-.085*squircle*cDome;
    const moveX=mx*off+b*cush,moveY=my*off+a*cush;
    const slabSlope=Math.max(f,.32*squircle*cDome);
    const slabTurn=Math.min(1,corner*.92+.32*squircle+.14*Math.abs(x)*(1-Math.abs(y)));
    dx+=(moveX-dx)*slab;dy+=(moveY-dy)*slab;
    slope+=(slabSlope-slope)*slab;bend+=(slabTurn-bend)*slab;
  }
  out.x=dx;out.y=dy;out.slope=slope;out.turn=bend;
}

const RasterLens=(()=>{
 let scene,sharp,blurred,environment,out,pix,W,H,baseKey;
 function frame(raw,soft,ctx,key,under,light,partial=false){
   if(baseKey!==key||!out){
     W=raw.width; H=raw.height;
     sharp=raw.getContext('2d').getImageData(0,0,W,H).data;
     scene=under===raw?sharp:under.getContext('2d').getImageData(0,0,W,H).data;
     blurred=soft.getContext('2d').getImageData(0,0,W,H).data;
     environment=light?light.getContext('2d').getImageData(0,0,W,H).data:scene===sharp?blurred:scene;
     out=ctx.createImageData(W,H); pix=out.data; baseKey=key;
   }
   if(!partial)pix.set(scene);
 }
 function restore({x,y,x2,y2}){
   for(let row=y;row<y2;row++){
     const start=4*(row*W+x);
     pix.set(scene.subarray(start,start+4*(x2-x)),start);
   }
 }
 const mid=[0,0,0],red=[0,0,0],blue=[0,0,0],envOut=[0,0,0],envL1=[0,0,0],envR1=[0,0,0],envL2=[0,0,0],envR2=[0,0,0],envL=[0,0,0],envR=[0,0,0],glow=[0,0,0],halo=[0,0,0],rimTint=[1,1,1];
 const luma=c=>c[0]*.224+c[1]*.693+c[2]*.083;
 function spectrum(target,src,x,y,dx,dy,scale){
   sample(src,red,x+dx,y+dy);
   sample(src,blue,x-dx*scale,y-dy*scale);
   const base=luma(mid),lr=luma(red)-base,lb=luma(blue)-base;
   let chroma=0;
   for(let c=0;c<3;c++)chroma=Math.max(chroma,Math.abs(red[c]-mid[c]-lr),Math.abs(blue[c]-mid[c]-lb));
   const bound=.205+.755*ramp(.024,.069,chroma);
   const dr=Math.max(-.48,Math.min(.48,.74*(red[0]-mid[0])+.53*lr));
   const db=Math.max(-.48,Math.min(.48,.74*(blue[2]-mid[2])+.53*lb));
   const weight=ramp(.004,.087,Math.max(Math.abs(lr),Math.abs(lb)))*bound/Math.max(bound,Math.abs(dr-db));
   target[0]=dr*weight;target[1]=0;target[2]=db*weight;
 }
 function sample(src,out,x,y){
   x=Math.min(W-1,Math.max(0,x));y=Math.min(H-1,Math.max(0,y));
   const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy;
   const a=4*(iy*W+ix),b=ix===W-1?a:a+4,d=iy===H-1?a:a+4*W,e=d+b-a;
   const tl=(1-fx)*(1-fy)/255,tr=fx*(1-fy)/255,bl=(1-fx)*fy/255,br=fx*fy/255;
   for(let i=0;i<3;i++)out[i]=src[a+i]*tl+src[b+i]*tr+src[d+i]*bl+src[e+i]*br;
 }
  // Contour-sliding 2-stage TIR rim waveguide + delicate 1-pass chromatic dispersion (matches WebGL2).
  function probeRim(resObj,rgb,opt,field,d,ratio,power,veil,x,y,cx,cy,ox,oy,u,v,nx,ny,axDir,ayDir){
   const len=Math.hypot(opt.x,opt.y),rnX=len>.001?opt.x/len:nx,rnY=len>.001?opt.y/len:ny;
   const signOut=(rnX*nx+rnY*ny)<0?-1:1;
   const oX=rnX*signOut,oY=rnY*signOut,tX=-oY,tY=oX;
   const wrapCurve=ramp(.06,.85,opt.turn);
   const rC=Math.max(18,field.r);
   const coreX=Math.max(0,field.w-field.r),coreY=Math.max(0,field.h-field.r);
   const probeR=clamp(.42*field.r+8,10,34)*ratio;
   const arc1=clamp((.38+.42*wrapCurve)*rC,18,44);
   const arc2=clamp((.85+.85*wrapCurve)*rC,42,158);
   const drop1=Math.min(rC*.30,wrapCurve*arc1*.22);
   const drop2=Math.min(rC*.46,wrapCurve*arc2*.30);
   const axLoc=ox/ratio,ayLoc=oy/ratio;
   function sampleContour(out,stepX,stepY){
     const qx=axLoc+stepX,qy=ayLoc+stepY;
     const ccx=clamp(qx,-coreX,coreX),ccy=clamp(qy,-coreY,coreY);
     const vx=qx-ccx,vy=qy-ccy,vl=Math.hypot(vx,vy);
     const rx=vl>.001?ccx+vx*(field.r/vl):qx,ry=vl>.001?ccy+vy*(field.r/vl):qy;
     sample(environment,out,cx+rx*ratio,cy+ry*ratio);
   }
   sample(environment,envOut,x+oX*probeR,y+oY*probeR);
   sampleContour(envL1,tX*arc1+oX*(3-drop1),tY*arc1+oY*(3-drop1));
   sampleContour(envR1,-tX*arc1+oX*(3-drop1),-tY*arc1+oY*(3-drop1));
   sampleContour(envL2,tX*arc2+oX*(3-drop2),tY*arc2+oY*(3-drop2));
   sampleContour(envR2,-tX*arc2+oX*(3-drop2),-tY*arc2+oY*(3-drop2));
   const sx=x-opt.x*ratio,sy=y-opt.y*ratio;
   sample(sharp,mid,sx,sy);
   const scoreOf=c=>{
     const sat=Math.max(c[0],c[1],c[2])-Math.min(c[0],c[1],c[2]);
     const diff=Math.max(Math.abs(c[0]-mid[0]),Math.abs(c[1]-mid[1]),Math.abs(c[2]-mid[2]));
     return sat*.85+luma(c)*.72+diff*1.65;
   };
   const eL1=scoreOf(envL1)**3,eL2=scoreOf(envL2)**3,wL2=(eL2+.001)/(eL1+eL2+.002);
   const eR1=scoreOf(envR1)**3,eR2=scoreOf(envR2)**3,wR2=(eR2+.001)/(eR1+eR2+.002);
   for(let c=0;c<3;c++){
     envL[c]=envL1[c]+(envL2[c]-envL1[c])*wL2;
     envR[c]=envR1[c]+(envR2[c]-envR1[c])*wR2;
   }
   const lMid=luma(mid),lOut=luma(envOut),lL=luma(envL),lR=luma(envR);
   const peakLum=Math.max(lOut,lL,lR);
   const lumRange=Math.max(Math.abs(lOut-lMid),Math.abs(lL-lR)*.92);
   const bgBright=ramp(.20,.86,peakLum);
   const gX=oX*(lOut-lMid)*1.6+tX*(lL-lR)*1.5,gY=oY*(lOut-lMid)*1.6+tY*(lL-lR)*1.5;
   const gMag=Math.hypot(gX,gY);
   const llX=axDir*.36+gX*2.3,llY=ayDir*.36+gY*2.3,llLen=Math.max(.0001,Math.hypot(llX,llY));
   const ldX=llX/llLen,ldY=llY/llLen;
   const align=Math.min(1,Math.abs(oX*ldX+oY*ldY))**2.0;
   const sceneHot=clamp(bgBright*(.46+.54*align)+ramp(.03,.30,gMag)*.48,0,1);
   const sOut=scoreOf(envOut),sL=scoreOf(envL),sR=scoreOf(envR);
   const sideW=(sL**3+.001)/(sL**3+sR**3+.002);
   const waveW=clamp(.52+.40*wrapCurve+.34*(Math.max(sL,sR)-sOut),.38,.96);
   const rimC=[0,0,0];
   for(let c=0;c<3;c++){
     const side=envR[c]+(envL[c]-envR[c])*sideW;
     rimC[c]=envOut[c]+(side-envOut[c])*waveW;
   }
   const rLum=luma(rimC);
   let chromaContrast=0;
   for(let c=0;c<3;c++){
     rimTint[c]=clamp(rLum+(rimC[c]-rLum)*1.62,0,1);
     chromaContrast=Math.max(chromaContrast,Math.abs(rimTint[c]-mid[c]));
   }
   const focus=ramp(.014,.22,Math.max(lumRange,chromaContrast*.98));
   const compactScale=ramp(16,56,Math.min(field.w,field.h));
   const rimScale=.30+.70*compactScale;
   const smallGlow=.24+.76*compactScale;
   const pastelGuard=1-ramp(.64,.94,lMid)*.72;
   halo[0]=halo[1]=halo[2]=0;
   let finish=0;
   if(power>0){
     const shapeDisp=(.46+.52*opt.turn)*field.slab+.98*(1-field.slab);
     const dispReach=(11+11*clamp(.35+.45*opt.turn+.25*sceneHot,0,1))*(.48+.52*compactScale);
     if(d<dispReach){
       const span=Math.min(3.2,len*.10+.26*opt.slope)*(.78+.38*sceneHot)*ratio;
       const along=v*oX-u*oY;
       const dx=(rnX+.28*along*tX)*span,dy=(rnY+.28*along*tY)*span;
       spectrum(glow,sharp,sx,sy,dx*.88,dy*.88,1.08/.88);
       const shoulder=(1-ramp(.35,dispReach,d))*ramp(.02,.24,opt.slope);
       const gain=power*.52*shoulder*shapeDisp*(.74+.50*focus);
       rgb[0]+=glow[0]*gain;rgb[2]+=glow[2]*gain;
     }
     // Translucent chromatic TIR waveguide ribbon scaled to element thickness (no milky donut on compact buttons).
     const maxLipW=6+16*compactScale;
     const lipFade=1-ramp(maxLipW*.45,maxLipW,d);
     const tubeW=(3.8+3.8*wrapCurve+2.0*sceneHot)*rimScale;
     const rimBand=Math.exp(-d/Math.max(1.2,tubeW))*lipFade;
     const wrapAmt=power*rimBand*focus*pastelGuard*smallGlow*(.38+.44*wrapCurve)*(.58+.42*sceneHot)*(1-veil*.45);
     const lift=(.15+.32*sceneHot)*(.42+.58*focus)*(.68+.42*opt.turn)*pastelGuard*smallGlow;
     const bounce=power*peak((d-1.4*rimScale)/Math.max(1.8,tubeW))*lift;
     for(let c=0;c<3;c++){
       rgb[c]+=wrapAmt*(rimTint[c]-rgb[c]);
       halo[c]=bounce*rimTint[c];
     }
     finish=power*focus*smallGlow*(.20+.32*sceneHot+.20*opt.turn);
   }
   resObj.ldX=ldX;resObj.ldY=ldY;resObj.bgBright=bgBright;resObj.sceneHot=sceneHot;resObj.focus=focus;resObj.finish=finish;resObj.pastelGuard=pastelGuard;resObj.compactScale=compactScale;
  }
 // A floating layer has its own destination. Its rays still read the complete
 // scene, including the pixels outside the layer, just like the GPU path.
 function panel({layer,x,y,width,height,rad,open,rail},key,tint,ratio,veil,power){
   const cols=Math.max(1,Math.round(width*ratio)),rows=Math.max(1,Math.round(height*ratio));
   if(layer.width!==cols)layer.width=cols;
   if(layer.height!==rows)layer.height=rows;
   const g=layer.getContext('2d',{alpha:false}),image=g.createImageData(cols,rows);
   const left=Math.round(x*ratio),top=Math.round(y*ratio);
   const ext=rad+110;
   const box={left:left/ratio,top:top/ratio-open[0]*ext,width,height:height+(open[0]+open[1])*ext};
   const dst={image,left,top,x:x+width*.5,y:y+height*.5,rail,tint};
   tile(box,rad,ratio,veil,power,null,dst);
   g.putImageData(image,0,0);
   layer.dataset.at=key;
   assign(layer,'data-xg-painted','');
 }
 function tile(r,radius,ratio,veil,power,clip,dst){
   const x0=r.left*ratio,y0=r.top*ratio,wide=r.width*ratio,tall=r.height*ratio;
   const x1=dst?dst.left:Math.max(clip?.x??0,Math.floor(x0)-1);
   const x2=dst?x1+dst.image.width:Math.min(clip?.x2??W,Math.ceil(x0+wide)+1);
   const y1=dst?dst.top:Math.max(clip?.y??0,Math.floor(y0)-1);
   const y2=dst?y1+dst.image.height:Math.min(clip?.y2??H,Math.ceil(y0+tall)+1);
   const cx=x0+wide/2,cy=y0+tall/2,rad=radius*ratio;
   const band=prismBand(r.width,r.height,radius)*ratio;
   const pcx=dst?dst.x:r.left+r.width*.5,pcy=dst?dst.y:r.top+r.height*.5;
   const view=incidence(r.width,r.height,radius,2*(pcx*ratio)/W-1,2*(pcy*ratio)/H-1);
   const drift=.42*Math.sin(pcx*.0065+pcy*.0042)+.24*Math.cos(pcx*.0031-pcy*.0079);
   const cd=Math.cos(drift),sd_=Math.sin(drift);
   const axDir=view.lx*cd-view.ly*sd_,ayDir=view.lx*sd_+view.ly*cd;
   const output=dst?dst.image.data:pix,alpha=dst?.rail?0:veil,shade=dst&&!dst.rail?dst.tint[3]:0;
   const restoreLight=scene!==sharp&&!isLight();
   const field=paneField(r.width,r.height,radius,view);
   const edgeX=wide*.5-rad,edgeY=tall*.5-rad,opt={},rimInfo={};
   const mist=ramp(.22,1,veil)*.56,milk=[251,251,254],rgb=[0,0,0],soft=[0,0,0];
   const clear=(1-mist)*(1-veil),haze=mist*(1-veil);
   const inset=flatInset(r.width,r.height,radius)*ratio;
   const flatL=Math.max(x1,Math.ceil(x0+inset)),flatR=Math.min(x2,Math.floor(x0+wide-inset));
   for(let y=y1;y<y2;y++){
     const oy=y+.5-cy,dy=Math.abs(oy)-edgeY,vd=Math.max(0,dy);
     let dest=dst?(y-y1)*(x2-x1)*4:(y*W+x1)*4;
     for(let x=x1;x<x2;x++,dest+=4){
       if(!dst&&x===flatL&&x<flatR&&Math.abs(oy)<=tall*.5-inset){
         const end=dest+4*(flatR-x);
         if(veil||sharp!==scene)for(let i=dest;i<end;i+=4){
           pix[i]=sharp[i]*clear+blurred[i]*haze+251*veil;
           pix[i+1]=sharp[i+1]*clear+blurred[i+1]*haze+251*veil;
           pix[i+2]=sharp[i+2]*clear+blurred[i+2]*haze+254*veil;
         }
         x=flatR-1;dest=end-4;continue;
       }
       const ox=x+.5-cx,dx=Math.abs(ox)-edgeX,hd=Math.max(0,dx);
       const n=hd&&vd?Math.sqrt(hd*hd+vd*vd):hd+vd,edge=rad-n-Math.min(0,Math.max(dx,dy));
       if(dst){
         const ix=Math.max(0,Math.min(W-1,x)),iy=Math.max(0,Math.min(H-1,y)),k=4*(iy*W+ix);
         output[dest+3]=255;
         if(edge>=band){
           for(let c=0;c<3;c++){
             const background=sharp[k+c]+(blurred[k+c]-sharp[k+c])*mist;
             const glass=background+(milk[c]-background)*alpha;
             output[dest+c]=glass*(1-shade)+dst.tint[c]*255*shade;
           }
           continue;
         }
         if(edge<.86)for(let c=0;c<3;c++)output[dest+c]=scene[k+c];
       }
       if(edge<=-.86)continue;
       if(edge>=band){
         if(veil||sharp!==scene)for(let c=0;c<3;c++)pix[dest+c]=sharp[dest+c]*clear+blurred[dest+c]*haze+milk[c]*veil;
         continue;
       }
       const nx=n?Math.sign(ox)*hd/n:0,ny=n?Math.sign(oy)*vd/n:0;
       const d=Math.max(0,edge/ratio),u=2*ox/wide,v=2*oy/tall;
       tracePane(opt,field,ox/ratio,oy/ratio,nx,ny,d);
       const sx=x-opt.x*ratio,sy=y-opt.y*ratio;
       const fog=mist*ramp(.16,field.depth,d);
       sample(sharp,rgb,sx,sy);
       if(fog>0){
         sample(blurred,soft,sx,sy);
         for(let c=0;c<3;c++)rgb[c]+=fog*(soft[c]-rgb[c]);
       }
       if(restoreLight&&opt.slope>.16){
         sample(scene,soft,sx,sy);
         const intensity=.65*ramp(.16,.88,opt.slope);
         for(let c=0;c<3;c++)rgb[c]+=intensity*(soft[c]-rgb[c]);
       }
       let cut=0,shine=0,pinAdd=0,tintMix=0;
       halo[0]=halo[1]=halo[2]=0;
       if(d<24){
         probeRim(rimInfo,rgb,opt,field,d,ratio,power,veil,x,y,cx,cy,ox,oy,u,v,nx,ny,axDir,ayDir);
         const {ldX,ldY,bgBright,sceneHot,focus,finish,pastelGuard,compactScale}=rimInfo;
         const along=v*nx-u*ny;
         const specBroad=Math.min(1,Math.abs(nx*ldX+ny*ldY+along*.22))**5.5;
         const specPin=Math.min(1,Math.abs(nx*ldX+ny*ldY+along*.18))**20;
         const cushionW=(2.2+3.4*clamp(.25+.45*opt.turn+.30*sceneHot,0,1))*(.30+.70*compactScale);
         const lipFade=1-ramp(2.2+4.8*compactScale,5.5+10.5*compactScale,d);
         const innerGlow=Math.exp(-d/Math.max(1,cushionW))*lipFade;
         const line=Math.exp(-(((d-.56)/Math.max(.50/ratio,.52))**2));
         const contact=Math.exp(-(((d-1.35)/Math.max(.62/ratio,.88))**2));
         cut=(.035+.065*Math.max(0,ny))*(1.42-.42*compactScale)*(1-.55*sceneHot*compactScale)*contact;
         const brightLine=bgBright*((.45+.55*pastelGuard)*(1-compactScale)+compactScale);
         const hairline=line*clamp(.14+.14*Math.max(0,-ny)+.42*brightLine+.50*specBroad*(.32+.68*sceneHot)+.38*specPin*(.38+.62*bgBright)+finish,0,.97);
         const cushion=innerGlow*pastelGuard*(.28+.72*compactScale)*(.022+.13*sceneHot*(.42+.58*opt.turn)+.08*specBroad*(.28+.72*bgBright));
         shine=clamp(hairline+cushion,0,.96);
         pinAdd=specPin*line*(.24+.36*sceneHot)*(.65+.35*compactScale)*(1-veil*.32);
         tintMix=.66*power*focus;
       }
       const coverage=ramp(-.86,.86,edge);
       for(let c=0;c<3;c++){
         const coat=255*rgb[c]*(1-alpha)+milk[c]*alpha;
         const channel=((shade?coat+(255*dst.tint[c]-coat)*shade:coat)+255*halo[c])*(1-cut);
         const tinted=Math.min(1,rimTint[c]*1.18+.14);
         const sc=255*(1+(tinted-1)*tintMix);
         const lit=Math.min(255,channel*(1-shine)+sc*shine+sc*pinAdd);
         output[dest+c]+=coverage*(lit-output[dest+c]);
       }
     }
   }
 }
 return {frame,tile,panel,restore,paint:(ctx,x=0,width=W,height=H)=>ctx.putImageData(out,-x,0,x,0,width,height)};
})();

function mergeClips(areas,w){
  // 겹치는 범위를 가로 띠별로 합쳐 경계 화소가 두 번 반투명해지지 않게 한다.
  const rows=[...new Set(areas.flatMap(a=>[a.y,a.y2]))].sort((a,b)=>a-b);
  const clips=[];
  areas.sort((a,b)=>a.x-b.x);
  for(let i=1;i<rows.length;i++){
    const y=rows[i-1],y2=rows[i];
    let last;
    for(const a of areas){
      if(a.y>y||a.y2<y2)continue;
      if(last&&a.x<=last.x2)last.x2=Math.max(last.x2,a.x2);
      else clips.push(last={x:a.x,x2:a.x2,y,y2});
    }
  }
  // 같은 폭으로 맞닿은 띠는 한 번에 그린다. 사이에 비어 있는 부분이나
  // 겹치는 화소를 추가하지 않아 반투명한 모서리도 한 번씩만 칠해진다.
  const merged=[],bottoms=new Map();
  for(const part of clips){
    const id=part.x*w+part.x2;
    const above=bottoms.get(id);
    if(above?.y2===part.y)above.y2=part.y2;
    else {merged.push(part);bottoms.set(id,part)}
  }
  return merged;
}
function paneClips(list,w,h,sx,sy,spoiled=[]){
  const areas=[...spoiled];
  for(const {r} of list){
    const x=Math.max(0,Math.floor(r.left*sx)-2),y=Math.max(0,Math.floor(r.top*sy)-2);
    const x2=Math.min(w,Math.ceil(r.right*sx)+2),y2=Math.min(h,Math.ceil(r.bottom*sy)+2);
    if(x2>x&&y2>y)areas.push({x,y,x2,y2});
  }
  return mergeClips(areas,w);
}
// 배경은 화면에 고정되어 있다. 이전과 현재 위치 모두 유리의 평평한
// 중앙인 화소는 스크롤해도 같다. 양옆은 광선의 접선 방향이 달라져
// 긴 카드 한가운데에서도 매 프레임 다시 계산한다.
function damage(before,after,w,h,sx,sy){
 const old=new Map(before.map(p=>[p.el,p])),areas=[];
 function add(x,y,x2,y2){
   x=Math.max(0,x);y=Math.max(0,y);x2=Math.min(w,x2);y2=Math.min(h,y2);
   if(x2>x&&y2>y)areas.push({x,y,x2,y2});
 }
 function whole(r){
   add(Math.floor(r.left*sx)-2,Math.floor(r.top*sy)-2,Math.ceil(r.right*sx)+2,Math.ceil(r.bottom*sy)+2);
 }
 for(const {el,r,rad} of after){
   const prev=old.get(el),a=prev?.r;
   old.delete(el);
   if(!a){whole(r);continue}
   if(r.left!==a.left||r.width!==a.width||r.height!==a.height||prev.rad!==rad){
     whole(a);whole(r);continue;
   }
   if(r.top===a.top)continue;
   const left=Math.floor(r.left*sx)-2,right=Math.ceil(r.right*sx)+2;
   const top=Math.floor(Math.min(a.top,r.top)*sy)-2,bottom=Math.ceil(Math.max(a.bottom,r.bottom)*sy)+2;
   const inset=flatInset(r.width,r.height,rad);
   const l=Math.ceil((r.left+inset)*sx)+2,t=Math.ceil((Math.max(a.top,r.top)+inset)*sy)+2;
   const b=Math.floor((Math.min(a.bottom,r.bottom)-inset)*sy)-2,q=Math.floor((r.right-inset)*sx)-2;
   if(l>=q||t>=b){add(left,top,right,bottom);continue}
   add(left,top,right,t);add(left,b,right,bottom);
   add(left,t,l,b);add(q,t,right,b);
 }
 for(const {r} of old.values())whole(r);
 return mergeClips(areas,w);
}

 let surface,soft,backdrop,radiance;
 let w=1,h=1,res=1,gl=null,base,loc,lens,rippleProg,gen='',ctx2;
 let previous,shown,places,spot,wave=null,warmTimer=0;
 // 한 번의 호출로 그리는 사각형과 판의 최대 개수
 const TILES=48,PLATES=16;
 const project=`gl_Position=vec4((px-frame.xy)/frame.zw*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);`;
 // 배경 조각과 판의 평평한 가운데
 const tiles=`#version 300 es
 uniform vec4 area[${TILES}],frame;
 void main(){
   // 왼쪽, 위, 오른쪽, 아래. 이웃한 조각이 경계의 같은 숫자를 그대로 써야 빈 줄이 생기지 않는다.
   vec4 side=area[gl_InstanceID];
   vec2 px=vec2(gl_VertexID%2>0?side.z:side.x,gl_VertexID>1?side.w:side.y);
   ${project}
 }`;
 // 조작부의 렌즈 하나
 const quad=`#version 300 es
 uniform vec4 rect,frame;
 uniform float pixel;
 void main(){
   vec2 px=rect.xy-pixel+vec2(gl_VertexID%2,gl_VertexID/2)*(rect.zw+2.*pixel);
   ${project}
 }`;
 const vert=`#version 300 es
 flat out vec2 view,ambientDir;
 flat out vec4 rect;
 flat out float radius;
 uniform vec4 area[${PLATES}],frame;
 uniform vec2 shape[${PLATES}],size;
 uniform float pixel;
 void main(){
   // 열 꼭짓점으로 바깥 사각형과 안쪽 사각형을 잇는다. 평면이 없는 모양은 안쪽 사각형이 한 줄로 모여 전체를 덮는다.
   rect=area[gl_InstanceID];radius=shape[gl_InstanceID].x;
   int i=gl_VertexID,corner=(i/2)%4;
   vec2 unit=vec2(corner==1 || corner==2 ? 1. : 0.,corner>=2 ? 1. : 0.);
   vec2 px=rect.xy+unit*rect.zw+(1.-2.*unit)*(i%2==0 ? -pixel : shape[gl_InstanceID].y);
   // 판 안에서 변하지 않는 값은 모서리에서만 계산한다.
   vec2 center=rect.xy+rect.zw*.5;
   view=2.*center/size-1.;
   view*=inversesqrt(1.+dot(view,view));
   float angle=dot(view,vec2(.32,-.18));
   vec2 baseDir=vec2(.56-.83*angle,.83+.56*angle)*inversesqrt(1.+angle*angle);
   // Smooth deterministic spatial light-angle field: gives organic per-pane variety without popping on scroll.
   float drift=.42*sin(center.x*.0065+center.y*.0042)+.24*cos(center.x*.0031-center.y*.0079);
   float cd=cos(drift),sd=sin(drift);
   ambientDir=vec2(baseDir.x*cd-baseDir.y*sd,baseDir.x*sd+baseDir.y*cd);
   ${project}
 }`;
 // 평면은 광선 셰이더와 분리해 모바일 GPU에서도 큰 판 전체에
 // 가장자리 조명 계산용 레지스터와 텍스처를 할당하지 않게 한다.
 // 유백색과 도크의 명암 보정은 곱하는 값과 더하는 값 하나씩으로 미리 합쳐 둔다.
 // 밝은 테마의 사진은 유리 밖에서 원본을 그대로 읽는다. 투명 화소만 원래의 바탕색에 합성한다.
 const barePhoto=`
   if(bare>0.){
     vec4 c=textureLod(bg,uv,0.);
     if(c.a<1.){
       vec2 axis=vec2(size.x*.9,size.y);
       float t=clamp(dot(uv*size,axis)/dot(axis,axis)/.89,0.,1.);
       c.rgb+=(1.-c.a)*mix(vec3(241.,247.,255.),vec3(186.,205.,228.),t)/255.;
     }
     outCol=vec4(c.rgb,1.);
     return;
   }`;
 const flat=`#version 300 es
 precision highp float;
 uniform vec4 frame,coat;
 uniform vec3 grid;
 out vec4 outCol;
 uniform vec2 size;
 uniform sampler2D photo,soft,bg;
 uniform float fog,bare,frostBoost;
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 uv=px/size;
   ${barePhoto}
   vec3 center=textureLod(photo,uv,0.).rgb;
   if(fog>0.)center=mix(center,textureLod(soft,uv,0.).rgb,fog);
   if(frostBoost>.001)center=mix(center,textureLod(soft,uv,2.15).rgb,clamp(frostBoost*.94,0.,.94));
   outCol=vec4(center*coat.a+coat.rgb,1.);
 }`;
 const frag=`#version 300 es
 precision highp float;
 uniform vec4 frame;
 uniform vec3 grid;
 flat in vec2 view,ambientDir;
 flat in vec4 rect;
 flat in float radius;
 out vec4 outCol;
 uniform vec2 size;
 uniform sampler2D photo,soft,environment;
 uniform float pixel,veil,power,restoreLight,frostBoost;
 uniform vec4 tint;
 uniform vec2 open;
 const vec3 LUMA=vec3(.224,.693,.083);
 float peak(float x){
   float t=max(0.,1.-x*x);
   return t*t;
 }
 float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
   if (f <= 0.) return 0.;
   float s = pow(f, pExp) * .90;
   float c = sqrt(max(0., 1. - s * s));
   float st = s / 1.50, ct = sqrt(max(0., 1. - st * st));
   float bend = (s * ct - c * st) / max(.001, c * ct + s * st);
   float raw = 1.947368 * bevel * lip * (.48 + .52 * c) * bend;
   float cap = max(.5, capRatio * bevel);
   return raw * cap * inversesqrt(raw * raw + cap * cap);
 }
 // Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
 vec4 prismRay(vec2 a, vec2 h, vec2 n, float d, float r, vec2 eye) {
     float halfShort=min(h.x,h.y);
     float ratio=r/max(.5,halfShort);
     float aspect=abs(h.x-h.y)/max(.5,halfShort);
     float slab=1.-smoothstep(.36,.82,ratio);
     float disk=smoothstep(.80,.99,ratio)*(1.-smoothstep(.02,.78,aspect));
     float squircle=smoothstep(.30,.62,ratio)*(1.-smoothstep(.78,.96,ratio))*(1.-smoothstep(.08,.65,aspect));
     vec2 v=clamp(a/h,vec2(-1.),vec2(1.));
     vec4 path=vec4(0.);
     if(slab<1.){
         bool horiz=h.x>=h.y;
         vec2 longAxis=horiz?vec2(1.,0.):vec2(0.,1.);
         vec2 shortAxis=horiz?vec2(0.,1.):vec2(1.,0.);
         float endCap=pow(abs(dot(n,longAxis)),1.5);
         float bFlank=max(.5,min(.95*r,50.));
         float bEnd=max(.5,min(r,54.));
         float bevel=mix(bFlank,bEnd,endCap);
         float f=clamp(1.-d/bevel,0.,1.);
         float off=meniscusOffset(f,bevel,mix(1.38,1.28,endCap),mix(1.38,1.34,endCap),mix(.54,.48,endCap));
         float sCoord=dot(a,shortAxis),sNorm=abs(dot(v,shortAxis));
         vec2 barrel=shortAxis*(sCoord*.115*(1.-.34*sNorm)*(1.-.55*endCap));
         vec2 tangent=vec2(-n.y,n.x);
         float z=dot(v,tangent);
         float endCore=smoothstep(.05,.95,endCap);
         vec2 capPull=a*(.065*endCore*f*(1.-.45*f));
         float turn=smoothstep(0.,1.,.88*endCap+.52*z*z);
         path=vec4(n*off+barrel+capPull,max(f,.28*sNorm*(1.-endCap)),turn);
         if(disk>0.){
             float radNorm=clamp(length(a)/max(1.,r),0.,1.);
             float qb=max(.5,min(r,56.));
             float q=clamp(1.-d/qb,0.,1.);
             float domePull=.24*min(r,72.)*radNorm*(1.-.28*radNorm*radNorm);
             float size=-(domePull+meniscusOffset(q,qb,1.68,1.32,.72));
             float sweep=.04*dot(tangent,eye)*q;
             vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
             path=mix(path,vec4(sphere,max(q,.44*radNorm),1.),disk);
         }
     }
     if(slab>0.){
         vec2 e=max(vec2(0.),h-abs(a));
         float R=mix(clamp(.62*r+22.,26.,48.),min(56.,.88*r+12.),squircle);
         vec2 axis=max(vec2(.5),min(h*.94,vec2(R)));
         vec2 u=1.-e/axis;
         vec2 rim=.5*(u+sqrt(u*u+.028));
         float len=length(rim);
         vec2 m=sign(a)*smoothstep(vec2(0.),vec2(.15),abs(v))*rim/max(.0001,len);
         float corner=2.*abs(m.x*m.y);
         float face=mix(min(e.x,e.y),d,smoothstep(0.,1.,corner));
         float dist=mix(face,max(0.,(1.-len)*R),.46*(1.-smoothstep(.55,1.05,len)));
         float bEdge=clamp(.72*r+22.,28.,46.);
         float bCorner=clamp(.96*r+26.,38.,56.);
         float bevel=max(.5,mix(mix(bEdge,bCorner,smoothstep(0.,.85,corner)),min(.90*r,50.),squircle));
         float f=clamp(1.-dist/bevel,0.,1.);
         float lip=mix(mix(.95,1.30,corner),1.34,squircle);
         float pExp=mix(mix(1.44,1.34,corner),1.32,squircle);
         float capR=mix(mix(.38,.48,corner),.54,squircle);
         float off=meniscusOffset(f,bevel,lip,pExp,capR);
         float cDome=max(0.,1.-dot(v,v));
         vec2 cushion=-a*(.085*squircle*cDome);
         float slabTurn=clamp(corner*.92+.32*squircle+.14*abs(v.x)*(1.-abs(v.y)),0.,1.);
         path=mix(path,vec4(m*off+cushion,max(f,.32*squircle*cDome),slabTurn),slab);
     }
     return path;
 }
 vec2 contourAt(vec2 a, vec2 core, float r, vec2 stepVec) {
     vec2 q=a+stepVec;
     vec2 c=clamp(q,-core,core);
     vec2 v=q-c;
     float l=length(v);
     return l>.001?c+v*(r/l):q;
 }
 float rimEnergy(vec3 c, vec3 ref) {
     float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
     vec3 df=abs(c-ref);
     return sat*.85+dot(c,LUMA)*.72+max(df.r,max(df.g,df.b))*1.65;
 }
 // 확대되는 곡면에서 두 화소 사이가 뭉개지지 않게 이웃 네 줄을 다섯 번의 읽기로 잇는다.
 vec3 fine(vec2 uv){
   vec2 dim=vec2(textureSize(photo,0)),at=uv*dim,c=floor(at-.5)+.5,t=at-c;
   vec2 a=t*(-.5+t*(1.-.5*t)),b=1.+t*t*(1.5*t-2.5),d=t*t*(.5*t-.5),m=1.-a-d;
   vec2 mid=(c+(m-b)/m)/dim,low=(c-1.)/dim,high=(c+2.)/dim;
   vec4 sum=vec4(textureLod(photo,mid,0.).rgb,1.)*m.x*m.y
     +vec4(textureLod(photo,vec2(mid.x,low.y),0.).rgb,1.)*m.x*a.y
     +vec4(textureLod(photo,vec2(low.x,mid.y),0.).rgb,1.)*a.x*m.y
     +vec4(textureLod(photo,vec2(high.x,mid.y),0.).rgb,1.)*d.x*m.y
     +vec4(textureLod(photo,vec2(mid.x,high.y),0.).rgb,1.)*m.x*d.y;
   return clamp(sum.rgb/sum.a,0.,1.);
 }
 // Read all three channels in the scene's coordinate system. Uniform light
 // yields zero separation, even at a corner where the displacement is large.
 vec3 spectrum(vec3 center, vec3 red, vec3 blue) {
   vec3 dr=red-center,db=blue-center;
   vec2 d=vec2(dot(dr,LUMA),dot(db,LUMA));
   vec3 diff=clamp(vec3(dr.r,0.,db.b)*.74+vec3(d.x,0.,d.y)*.53,vec3(-.48),vec3(.48));
   vec3 chroma=max(abs(dr-d.x),abs(db-d.y));
   float bound=mix(.205,.96,smoothstep(.024,.069,max(chroma.x,max(chroma.y,chroma.z))));
   float span=abs(diff.r-diff.b);
   return diff*(bound/max(span,bound))*smoothstep(.004,.087,max(abs(d.x),abs(d.y)));
 }
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 halfSize=rect.zw*.5;
   vec2 a=px-rect.xy-halfSize;
   vec2 ext=vec2(0.,(.5*(open.x+open.y))*(radius+110.));
   a.y+=(open.x-open.y)*ext.y;
   halfSize+=ext;
   vec2 core=halfSize-radius;
   vec2 edge=a-clamp(a,-core,core);
   float len=length(edge);
   vec2 n=edge/max(.001,len);
   float sd=len+min(max(abs(a.x)-core.x,abs(a.y)-core.y),0.)-radius;
   float d=max(0.,-sd);
   vec4 optic=prismRay(a,halfSize,n,d,radius,view);
   vec2 ray=optic.xy;
   float slope=optic.z,turn=optic.w;
   vec2 uv=(px-ray)/size;
   vec2 dx=dFdx(uv),dy=dFdy(uv);
   if(sd>=.86*pixel)discard;
   float coverage=1.-smoothstep(-.86*pixel,.86*pixel,sd);
   vec2 texels=vec2(textureSize(photo,0));
   float xx=dot(dx*texels,dx*texels),yy=dot(dy*texels,dy*texels);
   float reach=max(xx,yy);
   vec2 major=xx>yy?dx:dy;
   float lod=.5*log2(max(1.,max(min(xx,yy)*.81,reach*.09)));
   vec3 sharp=textureLod(photo,uv,lod).rgb;
   if(reach>2.65){
     sharp=.42*sharp+.29*(textureLod(photo,uv+major*.328,lod).rgb+textureLod(photo,uv-major*.328,lod).rgb);
   }else if(reach<.72 && slope>.05){
     // Only run 5-tap Catmull-Rom under genuine lens magnification to keep 120fps bandwidth lean.
     sharp=mix(fine(uv),sharp,smoothstep(.45,.72,reach));
   }
   float halfShort=min(halfSize.x,halfSize.y);
   float compactScale=smoothstep(16.,56.,halfShort);
   float rimScale=mix(.30,1.,compactScale);
   float smallGlow=mix(.24,1.,compactScale);
   float slab=1.-smoothstep(.36,.82,radius/max(.5,halfShort));
   float depth=mix(min(34.,.92*radius),clamp(.65*radius+14.,18.,36.),slab);
   float frost=smoothstep(.22,1.,veil)*.56*smoothstep(.16,max(.5,depth),d);
   vec3 scene=frost>.001?mix(sharp,textureLod(soft,uv,0.).rgb,frost):sharp;
   if(frostBoost>.001)scene=mix(scene,textureLod(soft,uv,2.15).rgb,clamp(frostBoost*mix(.32,.94,smoothstep(1.2,11.,d)),0.,.94));
   if(restoreLight>0. && slope>.16)
     scene=mix(scene,textureLod(environment,uv,0.).rgb,.65*smoothstep(.16,.88,slope));
   float finish=0.,bgBright=0.,sceneHot=0.,focus=0.,pastelGuard=1.;
   vec2 localLightDir=ambientDir;
   vec3 rimTint=vec3(1.),light=vec3(0.);
   if(d<24.){
     float rLen=length(ray);
     vec2 rn=rLen>.001?ray/rLen:n;
     vec2 outN=dot(rn,n)<0.?-rn:rn;
     vec2 tang=vec2(-outN.y,outN.x);
     float wrapCurve=smoothstep(.06,.85,turn);
     // Contour-sliding 2-stage TIR rim waveguide (0 trig calls): guides bright & vivid color around the rim.
     float rC=max(18.,radius);
     float probeR=clamp(.42*radius+8.,10.,34.);
     float arc1=clamp((.38+.42*wrapCurve)*rC,18.,44.);
     float arc2=clamp((.85+.85*wrapCurve)*rC,42.,158.);
     float drop1=min(rC*.30,wrapCurve*arc1*.22);
     float drop2=min(rC*.46,wrapCurve*arc2*.30);
     vec2 ctr=px-a;
     vec3 envOut=textureLod(environment,clamp((px+outN*probeR)/size,vec2(0.),vec2(1.)),1.8).rgb;
     vec3 envL1=textureLod(environment,clamp((ctr+contourAt(a,core,radius,tang*arc1+outN*(3.-drop1)))/size,vec2(0.),vec2(1.)),2.0).rgb;
     vec3 envR1=textureLod(environment,clamp((ctr+contourAt(a,core,radius,-tang*arc1+outN*(3.-drop1)))/size,vec2(0.),vec2(1.)),2.0).rgb;
     vec3 envL2=textureLod(environment,clamp((ctr+contourAt(a,core,radius,tang*arc2+outN*(3.-drop2)))/size,vec2(0.),vec2(1.)),2.5).rgb;
     vec3 envR2=textureLod(environment,clamp((ctr+contourAt(a,core,radius,-tang*arc2+outN*(3.-drop2)))/size,vec2(0.),vec2(1.)),2.5).rgb;
     float eL1=rimEnergy(envL1,sharp),eL2=rimEnergy(envL2,sharp);
     float eR1=rimEnergy(envR1,sharp),eR2=rimEnergy(envR2,sharp);
     float wL1=eL1*eL1*eL1,wL2=eL2*eL2*eL2,wR1=eR1*eR1*eR1,wR2=eR2*eR2*eR2;
     vec3 envL=mix(envL1,envL2,(wL2+.001)/(wL1+wL2+.002));
     vec3 envR=mix(envR1,envR2,(wR2+.001)/(wR1+wR2+.002));
     float lMid=dot(sharp,LUMA),lOut=dot(envOut,LUMA),lL=dot(envL,LUMA),lR=dot(envR,LUMA);
     float peakLum=max(lOut,max(lL,lR));
     float lumRange=max(abs(lOut-lMid),abs(lL-lR)*.92);
     bgBright=smoothstep(.20,.86,peakLum);
     vec2 gradLight=outN*(lOut-lMid)*1.6+tang*(lL-lR)*1.5;
     float gradMag=length(gradLight);
     localLightDir=normalize(ambientDir*.36+gradLight*2.3);
     float lightAlign=pow(clamp(abs(dot(outN,localLightDir)),0.,1.),2.0);
     sceneHot=clamp(bgBright*(.46+.54*lightAlign)+smoothstep(.03,.30,gradMag)*.48,0.,1.);
     float sOut=rimEnergy(envOut,sharp),sL=rimEnergy(envL,sharp),sR=rimEnergy(envR,sharp);
     float pL=sL*sL*sL,pR=sR*sR*sR;
     vec3 sideCol=mix(envR,envL,(pL+.001)/(pL+pR+.002));
     float waveW=clamp(.52+.40*wrapCurve+.34*(max(sL,sR)-sOut),.38,.96);
     vec3 rimCol=mix(envOut,sideCol,waveW);
     float rimLum=dot(rimCol,LUMA);
     rimTint=clamp(mix(vec3(rimLum),rimCol,1.62),0.,1.);
     vec3 rimDelta=abs(rimTint-sharp);
     float chromaContrast=max(rimDelta.r,max(rimDelta.g,rimDelta.b));
     focus=smoothstep(.014,.22,max(lumRange,chromaContrast*.98));
     pastelGuard=1.-smoothstep(.64,.94,lMid)*.72;
     if(power>0.){
       // Delicate 1-pass crystalline chromatic dispersion modulated by shape curvature & bright edges.
       float shapeDisp=mix(.46+.52*turn,.98,1.-slab);
       float dispReach=mix(11.,22.,clamp(.35+.45*turn+.25*sceneHot,0.,1.))*mix(.48,1.,compactScale);
       if(d<dispReach){
         float span=min(3.2,rLen*.10+.26*slope)*(.78+.38*sceneHot);
         float along=dot(a/halfSize,tang);
         vec2 dispOff=(rn+.28*along*tang)*span/size;
         float dLod=max(lod,log2(max(1.,texels.x/size.x*(.82+.35*slope))));
         vec3 disp=spectrum(sharp,textureLod(photo,uv+dispOff*.88,dLod).rgb,textureLod(photo,uv-dispOff*1.08,dLod).rgb);
         float shoulder=(1.-smoothstep(.35,dispReach,d))*smoothstep(.02,.24,slope);
         scene+=disp*power*.52*shoulder*shapeDisp*(.74+.50*focus);
       }
       // Translucent chromatic TIR waveguide ribbon scaled to element thickness (no milky donut on compact buttons).
       float maxLipW=mix(6.,22.,compactScale);
       float lipFadeW=1.-smoothstep(maxLipW*.45,maxLipW,d);
       float tubeW=(3.8+3.8*wrapCurve+2.0*sceneHot)*rimScale;
       float rimBand=exp(-d/max(1.2,tubeW))*lipFadeW;
       float wrapAmt=power*rimBand*focus*pastelGuard*smallGlow*(.38+.44*wrapCurve)*(.58+.42*sceneHot)*(1.-veil*.45);
       scene=mix(scene,rimTint,wrapAmt);
       light=power*rimTint*peak((d-1.4*rimScale)/max(1.8,tubeW))*smallGlow*(.15+.32*sceneHot)*(.42+.58*focus)*(.68+.42*turn)*pastelGuard;
       finish=power*focus*smallGlow*(.20+.32*sceneHot+.20*turn);
     }
   }
   vec3 rgb=mix(scene,vec3(251.,251.,254.)/255.,veil);
   rgb=mix(rgb,tint.rgb,tint.a)+light;
   if(d<22.){
     float along=dot(a/halfSize,vec2(-n.y,n.x));
     float specBroad=pow(clamp(abs(dot(n,localLightDir)+along*.22),0.,1.),5.5);
     float specPin=pow(clamp(abs(dot(n,localLightDir)+along*.18),0.,1.),20.);
     float cushionW=mix(2.2,5.6,clamp(.25+.45*turn+.30*sceneHot,0.,1.))*mix(.30,1.,compactScale);
     float lipFade=1.-smoothstep(mix(2.2,7.,compactScale),mix(5.5,16.,compactScale),d);
     float innerGlow=exp(-d/max(1.,cushionW))*lipFade;
     float contact=(d-1.35)/max(.62*pixel,.88);
     float line=(d-.56)/max(.50*pixel,.52);
     float linePeak=exp(-line*line);
     float shadeCut=(.035+.065*max(0.,n.y))*mix(1.42,1.,compactScale)*(1.-.55*sceneHot*compactScale)*exp(-contact*contact);
     rgb*=1.-shadeCut;
     float brightLine=bgBright*mix(.45+.55*pastelGuard,1.,compactScale);
     float hairline=linePeak*clamp(.14+.14*max(0.,-n.y)+.42*brightLine+.50*specBroad*(.32+.68*sceneHot)+.38*specPin*(.38+.62*bgBright)+finish,0.,.97);
     float cushion=innerGlow*pastelGuard*mix(.28,1.,compactScale)*(.022+.13*sceneHot*(.42+.58*turn)+.08*specBroad*(.28+.72*bgBright));
     vec3 specColor=mix(vec3(1.),clamp(rimTint*1.18+.14,0.,1.),.66*power*focus);
     rgb=mix(rgb,specColor,clamp(hairline+cushion,0.,.96));
     rgb+=specColor*(specPin*linePeak*(.24+.36*sceneHot)*mix(.65,1.,compactScale)*(1.-veil*.32));
   }
   outCol=vec4(rgb,coverage);
 }`;
 // 손잡이와 선택 렌즈. 방금 그린 판에서 렌즈 자리만 복사해 굴절시킨다. 식은 controlRay와 같다.
 const bubble=`#version 300 es
 precision highp float;
 out vec4 outCol;
 uniform vec4 frame,rect,from,within,bar;
 uniform vec3 grid;
 uniform sampler2D below;
 uniform float radius,pixel,power,knob,corner,strength;
 float peak(float x){
   float t=max(0.,1.-x*x);
   return t*t;
 }
 vec3 read(vec2 p){return textureLod(below,clamp(p*from.xy+from.zw,within.xy,within.zw),0.).rgb;}
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 halfSize=rect.zw*.5,a=px-rect.xy-halfSize,core=halfSize-radius;
   vec2 edge=a-clamp(a,-core,core);
   float len=length(edge),d=radius-len-min(max(abs(a.x)-core.x,abs(a.y)-core.y),0.);
   if(d<=-.86*pixel)discard;
   // 렌즈를 담은 막대의 둥근 끝을 넘어가지 않게 하고, 앱이 흐리게 만든 조작부에서는 같은 만큼 옅게 한다.
   vec2 over=abs(px-bar.xy)-bar.zw+corner;
   float coverage=strength*smoothstep(-.86*pixel,.86*pixel,d)
     *clamp(.5-(length(max(over,0.))+min(max(over.x,over.y),0.)-corner)/pixel,0.,1.);
   if(knob>0.){
     // 얕은 비구면. 유리 끝에서 변위와 기울기가 모두 0이 된다.
     outCol=vec4(read(px-a*vec2(${knobX.toFixed(2)},${knobY.toFixed(2)})*peak(len/radius)),coverage);
     return;
   }
   d=max(0.,d);
   vec2 n=edge/max(.001,len);
   float bevel=max(.5,min(.80*radius,16.)),f=clamp(1.-d/bevel,0.,1.);
   float s=pow(f,1.75)*.88,c=sqrt(1.-s*s),st=s/1.50,ct=sqrt(1.-st*st);
   float raw=1.947368*bevel*(.48+.52*c)*(s*ct-c*st)/max(.001,c*ct+s*st),cap=max(.5,.58*bevel);
   vec2 ray=n*raw*cap*inversesqrt(raw*raw+cap*cap)+.13*a;
   vec3 rgb=read(px-ray);
   if(power>0.){
     vec2 shift=ray*min(.22,3.2/max(.01,1.82*radius*62.5/76.+.065*max(rect.z,rect.w)));
     rgb.rb=mix(rgb.rb,vec2(read(px-ray-shift).r,read(px-ray+shift).b),power*.804*peak((d-1.65)/4.1));
   }
   outCol=vec4(rgb,coverage);
 }`;
 // ── Dew ──
 // 가운데는 평평하고 가장자리에서만 배경을 접는 유리. 좌표와 묶어 그리는 방식은 Prism과 같다.
 const dewTiles=`#version 300 es
 uniform vec4 area[${TILES}],frame,wide[${TILES/4}];
 flat out float big;
 void main(){
   // 왼쪽, 위, 오른쪽, 아래. 이웃한 조각이 경계의 같은 숫자를 그대로 써야 빈 줄이 생기지 않는다.
   vec4 side=area[gl_InstanceID];
   big=wide[gl_InstanceID/4][gl_InstanceID%4];
   vec2 px=vec2(gl_VertexID%2>0?side.z:side.x,gl_VertexID>1?side.w:side.y);
   ${project}
 }`;
 const dewVert=`#version 300 es
 flat out vec4 rect;
 flat out float radius;
 uniform vec4 area[${PLATES}],frame;
 uniform vec2 shape[${PLATES}];
 uniform float pixel;
 void main(){
   // 열 꼭짓점으로 바깥 사각형과 안쪽 사각형을 잇는다. 평면이 없는 모양은 안쪽 사각형이 한 줄로 모여 전체를 덮는다.
   rect=area[gl_InstanceID];radius=shape[gl_InstanceID].x;
   int i=gl_VertexID,corner=(i/2)%4;
   vec2 unit=vec2(corner==1 || corner==2 ? 1. : 0.,corner>=2 ? 1. : 0.);
   vec2 px=rect.xy+unit*rect.zw+(1.-2.*unit)*(i%2==0 ? -max(pixel,.8) : shape[gl_InstanceID].y);
   ${project}
 }`;
 // 유리의 색. iOS 27의 투명한 유리(clear)와 기본 유리(regular)를 재서 얻은 식이다.
 // near는 거의 흐리지 않은 배경, far는 크게 흐린 배경, big은 유리의 크기에 따라 0~1이다.
 const dewTone=`
 uniform float mist,solid,night,grain;
 uniform vec3 wall;
 const vec3 LUMA=vec3(.2126,.7152,.0722);
 vec3 glassTone(vec3 near,vec3 far,float big){
   vec3 c=mix(near,far,mix(.72,.775,big)*mist);
   float l=dot(c,LUMA);
   vec3 hue=c-l;
   vec3 clear=.1255+.957*(l+1.11*hue);
   // 배경이 밝을수록, 유리가 클수록 더 눌러 글자가 읽히게 한다.
   float dark=.1255+l*(mix(1.,.984,big)-mix(.40,.635,big)*l);
   float lit=mix(.5216+.47*l,.5294+l*(.53-.063*l),big);
   vec3 regular=night>0. ? dark+mix(1.12,.98,big)*hue : lit+.95*hue;
   return mix(clamp(mix(clear,regular,mist),0.,1.),wall,solid);
 }
 float sizeOf(vec2 box){return smoothstep(60.,106.,min(box.x,box.y));}
 `;
 const dewFlat=`#version 300 es
 precision highp float;
 uniform vec4 frame;
 uniform vec3 grid;
 flat in float big;
 out vec4 outCol;
 uniform vec2 size;
 uniform sampler2D soft,deep,bg;
 uniform float bare;
 ${dewTone}
 void main(){
   vec2 uv=(frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy)/size;
   ${barePhoto}
   outCol=vec4(glassTone(textureLod(soft,uv,log2(max(1.,5.*big*mist*grain))).rgb,textureLod(deep,uv,0.).rgb,big),1.);
 }`;
 const dewFrag=`#version 300 es
 precision highp float;
 uniform vec4 frame;
 uniform vec3 grid;
 flat in vec4 rect;
 flat in float radius;
 out vec4 outCol;
 uniform vec2 size,open;
 uniform sampler2D soft,deep;
 uniform float pixel;
 ${dewTone}
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 halfSize=rect.zw*.5,a=px-rect.xy-halfSize;
   float side=min(rect.z,rect.w);
   vec2 ext=vec2(0.,(.5*(open.x+open.y))*(radius+110.));
   a.y+=(open.x-open.y)*ext.y;
   vec2 q=abs(a)-halfSize-ext+radius,o=max(q,0.);
   float len=length(o),sd=len+min(max(q.x,q.y),0.)-radius;
   if(sd>=max(.5*pixel,.8))discard;
   float d=max(0.,-sd);
   // 가장자리의 바깥쪽 방향. 모서리에서만 둥글게 돌고 나머지는 가까운 변을 향한다.
   vec2 n=(q.x>0. && q.y>0. ? o/len : q.x>q.y ? vec2(1.,0.) : vec2(0.,1.))*vec2(a.x<0. ? -1. : 1.,a.y<0. ? -1. : 1.);
   // 굴절은 가장자리까지의 거리만으로 정해진다. 원의 단면을 따라 안쪽을 끌어와 배경이 접히고 뒤집힌다.
   float k=side*mix(1.,.75,mist),H=min(20.,.36*k),A=min(60.,.65*k);
   float t=max(0.,1.-d/H),root=sqrt(max(0.,1.-t*t)),shift=A*(1.-root);
   vec2 uv=(px-n*shift)/size;
   // 접히는 자리에서는 배경이 한 방향으로만 촘촘해진다. 그 방향으로만 넓게 읽어 거친 점이 생기지 않게 한다.
   float squeeze=abs(1.-A/H*t/max(root,.06))*pixel,bow=(len>0. ? abs(1.-shift/max(len,shift+.01)) : 1.)*pixel;
   // 큰 기본 유리에서는 덜 흐린 층도 조금 흐리다. 5px 넓이로 읽으면 그만큼 부드러워진다.
   float big=sizeOf(rect.zw),least=5.*big*mist;
   vec3 near=textureGrad(soft,uv,n*max(squeeze,least)/size,vec2(-n.y,n.x)*max(bow,least)/size).rgb;
   vec3 c=glassTone(near,textureLod(deep,uv,0.).rgb,big);
   // 빛은 위아래에서 온다. 가장자리에 가는 줄 하나와 안쪽으로 스러지는 빛을 더한다. 색은 넣지 않는다.
   float up=n.y*n.y,top=up*up*up*up,edge=.25*max(0.,1.-d/1.3)*(.65*up+.35*top*top)+.1*exp(-d/2.2)*top;
   c+=edge*mix(1.+1.2*dot(c,LUMA),night>0. ? .55 : .4,mist)*(1.-.7*solid);
   float cover=1.-smoothstep(-.5*pixel,.5*pixel,sd);
   // 빛이 없는 좌우에는 유리 바로 바깥에 가는 그늘이 진다.
   float rim=mix(.78,.95,mist)*(1.-up)*(.9+.5*up)*max(0.,1.-abs(sd-.3)/.45),alpha=cover+(1.-cover)*rim;
   outCol=vec4(c*cover/max(alpha,.001),alpha);
 }`;
 // 누르거나 움직이는 손잡이와 선택 렌즈. 방금 그린 판에서 렌즈 자리만 복사해 판과 같은 식으로 굴절시킨다.
 const dewBubble=`#version 300 es
 precision highp float;
 out vec4 outCol;
 uniform vec4 frame,rect,from,within,bar;
 uniform vec3 grid;
 uniform sampler2D below;
 uniform float radius,pixel,corner,strength;
 vec3 read(vec2 p){return textureLod(below,clamp(p*from.xy+from.zw,within.xy,within.zw),0.).rgb;}
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 halfSize=rect.zw*.5,a=px-rect.xy-halfSize,q=abs(a)-halfSize+radius,o=max(q,0.);
   float len=length(o),sd=len+min(max(q.x,q.y),0.)-radius;
   if(sd>=.5*pixel)discard;
   // 렌즈를 담은 막대의 둥근 끝을 넘어가지 않게 하고, 앱이 흐리게 만든 조작부에서는 같은 만큼 옅게 한다.
   vec2 over=abs(px-bar.xy)-bar.zw+corner;
   float coverage=strength*(1.-smoothstep(-.5*pixel,.5*pixel,sd))
     *clamp(.5-(length(max(over,0.))+min(max(over.x,over.y),0.)-corner)/pixel,0.,1.);
   float d=max(0.,-sd),side=min(rect.z,rect.w),H=min(20.,.36*side),A=min(60.,.65*side);
   vec2 n=(q.x>0. && q.y>0. ? o/len : q.x>q.y ? vec2(1.,0.) : vec2(0.,1.))*vec2(a.x<0. ? -1. : 1.,a.y<0. ? -1. : 1.);
   float t=max(0.,1.-d/H),up=n.y*n.y,top=up*up*up*up;
   vec3 c=read(px-n*A*(1.-sqrt(max(0.,1.-t*t))))*.957+.06;
   c+=(.25*max(0.,1.-d/1.3)*(.65*up+.35*top*top)+.1*exp(-d/2.2)*top)*(1.+1.2*dot(c,vec3(.2126,.7152,.0722)));
   outCol=vec4(min(c,1.),coverage);
 }`;
 const rippleFrag=`#version 300 es
 precision highp float;
 in vec2 uv;
 out vec4 outCol;
 uniform sampler2D prevTex,currTex;
 uniform vec2 size,origin;
 uniform float radiusPx,preBlend;
 void main(){
   vec2 p=vec2(uv.x*size.x,(1.-uv.y)*size.y);
   float dist=length(p-origin);
   float mask=1.-smoothstep(radiusPx-1.25,radiusPx+1.25,dist);
   vec3 a=textureLod(prevTex,uv,0.).rgb;
   vec3 b=textureLod(currTex,uv,0.).rgb;
   vec3 oldCol=mix(a,b,preBlend);
   outCol=vec4(mix(oldCol,b,mask),1.);
 }`;
 // 배경 준비용 셰이더. 원본 한 장에서 명암 보정과 두 흐림을 10비트로 만든다.
 // 테마만 바뀌면 원본을 다시 읽지 않고 이 단계만 되풀이한다.
 const fill=`#version 300 es
 out vec2 uv;
 void main(){
   uv=vec2(gl_VertexID%2,gl_VertexID/2)*2.;
   gl_Position=vec4(uv*2.-1.,0.,1.);
 }`;
 const source=`#version 300 es
 precision highp float;
 in vec2 uv;
 out vec4 outCol;
 uniform sampler2D from,mask;
 uniform vec2 size;
 uniform vec3 near,far;
 uniform vec4 top,bottom;
 uniform float lod,light,photo;
 // 투명한 사진 뒤의 바탕색. 불투명한 화소에서는 원본이 그대로 남는다.
 vec3 read(vec2 at){
   vec4 c=textureLod(from,at,lod);
   vec2 axis=vec2(size.x*.9,size.y);
   return c.rgb+(1.-c.a)*mix(near,far,clamp(dot(at*size,axis)/dot(axis,axis)/.89,0.,1.));
 }
 vec3 shaded(vec3 c){
   vec4 veil=mix(top,bottom,clamp((uv.y*size.y/min(size.y*.4,190.)-.32)/.68,0.,1.));
   return photo>0.&&light==0.?mix(c,veil.rgb,veil.a):c;
 }`;
 // 확대는 Catmull-Rom으로 잇고, 축소는 같은 곡선을 출력 화소의 폭만큼 넓혀 빠지는 화소가 없게 한다.
 const resample=`#version 300 es
 precision highp float;
 in vec2 uv;
 out vec4 outCol;
 uniform sampler2D from;
 uniform vec4 area;
 uniform vec2 size;
 uniform int level;
 const vec4 A=vec4(-3.,-2.,-1.,0.),B=vec4(1.,2.,3.,4.);
 vec4 cubic(vec4 x){
   x=abs(x);
   return mix(mix(((2.5-.5*x)*x-4.)*x+2.,(1.5*x-2.5)*x*x+1.,step(x,vec4(1.))),vec4(0.),step(2.,x));
 }
 vec4 four(ivec2 at,ivec2 last,vec4 w){
   ivec2 zero=ivec2(0);
   return w.x*texelFetch(from,clamp(at,zero,last),level)+w.y*texelFetch(from,clamp(at+ivec2(1,0),zero,last),level)
     +w.z*texelFetch(from,clamp(at+ivec2(2,0),zero,last),level)+w.w*texelFetch(from,clamp(at+ivec2(3,0),zero,last),level);
 }
 void main(){
   ivec2 dim=textureSize(from,level),last=dim-1;
   vec2 ratio=vec2(dim)/vec2(textureSize(from,0));
   vec2 at=(area.xy+uv*area.zw)*ratio-.5,first=floor(at),part=at-first,scale=max(vec2(1.),area.zw*ratio/size);
   ivec2 o=ivec2(first);
   vec4 xa=cubic((A-part.x)/scale.x),xb=cubic((B-part.x)/scale.x);
   vec4 ya=cubic((A-part.y)/scale.y),yb=cubic((B-part.y)/scale.y);
   if(max(scale.x,scale.y)<=1.){
     vec4 x=vec4(xa.zw,xb.xy);
     outCol=ya.z*four(o-1,last,x)+ya.w*four(o+ivec2(-1,0),last,x)+yb.x*four(o+ivec2(-1,1),last,x)+yb.y*four(o+ivec2(-1,2),last,x);
   }else{
     vec4 sum=vec4(0.);
     for(int j=0;j<4;j++){
       sum+=ya[j]*(four(o+ivec2(-3,j-3),last,xa)+four(o+ivec2(1,j-3),last,xb));
       sum+=yb[j]*(four(o+ivec2(-3,j+1),last,xa)+four(o+ivec2(1,j+1),last,xb));
     }
     const vec4 one=vec4(1.);
     outCol=sum/((dot(xa,one)+dot(xb,one))*(dot(ya,one)+dot(yb,one)));
   }
   outCol=clamp(outCol,0.,1.);
   outCol.rgb=min(outCol.rgb,outCol.a);
 }`;
 const exposure=source+`
 void main(){
   // 한 칸의 면적 평균. 몇 화소만 골라 읽으면 글자와 건물 둘레에 얼룩이 생긴다.
   vec3 c=vec3(0.);
   vec2 cell=(abs(dFdx(uv))+abs(dFdy(uv)))*.25;
   for(int y=0;y<4;y++)for(int x=0;x<4;x++)c+=read(uv+(vec2(x,y)-1.5)*cell);
   c=shaded(c/16.);
   float level=255.*sqrt(dot(c*c,vec3(.213,.715,.072)));
   if(light>0.)level=255.-level;
   float target=light>0. ? (level<=108.?level:108.+15.*(1.-exp((108.-level)/25.)))
                         : (level<=64.?level:64.+34.*(1.-exp((64.-level)/53.)));
   outCol=vec4(level>0.?1.-target/level:0.);
 }`;
 const grade=source+`
 void main(){
   vec3 c=shaded(read(uv)),graded=mix(c,vec3(light),texture(mask,uv).r);
   outCol=vec4(photo>0.?graded:mix(graded,c,.16),1.);
 }`;
 const diffusion=source+`
 uniform vec2 taps[12];
 uniform vec2 axis;
 uniform float center;
 void main(){
   vec3 sum=read(uv)*center;
   for(int i=0;i<12;i++){
     if(taps[i].y==0.)break;
     sum+=(read(uv+axis*taps[i].x)+read(uv-axis*taps[i].x))*taps[i].y;
   }
   outCol=vec4(sum,1.);
 }`;
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
 // LIGHT 자리에 Prism은 가장자리 빛에 쓰는 넓은 흐림을, Dew는 유리 안쪽의 큰 흐림을 담는다.
 const PHOTO=0,SOFT=1,LIGHT=2,RAW=3,MASK=4,SCRATCH=5,INPUT=6,PREV=7,CURR=8,BELOW=9;
 let steps,equip,refused=false,textures,target,rawKey,lightKey,themeSlots,paper,limits,snapFmt,epoch=0;
 function makeTex(width,height,format=gl.RGB10_A2,levels=1){
   const id=gl.createTexture();
   gl.bindTexture(gl.TEXTURE_2D,id);
   gl.texStorage2D(gl.TEXTURE_2D,levels,format,width,height);
   for(const c of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,c,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,levels>1?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   return {id,width,height,format,levels};
 }
 function allocate(unit,width,height,format=gl.RGB10_A2,levels=1){
   const old=textures[unit];
   gl.activeTexture(gl.TEXTURE0+unit);
   if(old?.width===width&&old.height===height&&old.format===format&&old.levels===levels){
     gl.bindTexture(gl.TEXTURE_2D,old.id);return old;
   }
   if(old)gl.deleteTexture(old.id);
   return textures[unit]=makeTex(width,height,format,levels);
 }
 function dropThemes(){
   if(!themeSlots)return;
   for(const s of themeSlots){
     if(!s)continue;
     if(s.photo&&s.photo!==textures[PHOTO])gl.deleteTexture(s.photo.id);
     if(s.soft&&s.soft!==textures[SOFT])gl.deleteTexture(s.soft.id);
     if(s.deep&&s.deep!==textures[LIGHT])gl.deleteTexture(s.deep.id);
   }
   themeSlots=[null,null];
 }
 // 화면을 채우는 부분만 원본 화소 그대로 올린다. 크게 줄일 사진은 밉맵에서 정확히 절반씩 줄이고
 // 남은 배율은 셰이더가 맡는다. 벡터이거나 배율이 보정된 그림을 키울 때는 출력 크기로 바로 그린다.
 function importPhoto(width,height,levels){
   const image=state.background,iw=image.naturalWidth ?? image.width,ih=image.naturalHeight ?? image.height;
   const k=Math.max(width/iw,height/ih),sw=width/k,sh=height/k;
   const x=Math.max(0,(iw-sw)/2),y=Math.max(0,(ih-sh)/2),left=Math.floor(x),top=Math.floor(y);
   const cw=Math.min(iw,Math.ceil(x+sw))-left,ch=Math.min(ih,Math.ceil(y+sh))-top;
   const raster=!(image instanceof HTMLImageElement)||!image.srcset&&!image.closest('picture')&&
     /^data:image\/(?!svg)|\.(jpe?g|png|webp|avif)([?#]|$)/i.test(image.currentSrc);
   // 출력의 네 배를 넘는 화소는 결과에 보이지 않는다. 메모리를 아끼되 출력보다 작게 줄이지 않는다.
   const budget=clamp(4*width*height,16e6,36e6);
   const q=Math.min(k>1&&!raster?k:1,Math.sqrt(budget/(cw*ch)),limits.size/Math.max(cw,ch));
   const W=Math.max(1,Math.round(cw*q)),H=Math.max(1,Math.round(ch*q)),kx=W/cw,ky=H/ch;
   const level=Math.max(0,Math.floor(Math.log2(q/k)+1e-6));
   allocate(INPUT,W,H,gl.RGBA8,level+1);
   // 캔버스 한 장의 넓이가 제한된 브라우저에서도 큰 사진을 줄이지 않도록 띠로 나눠 옮긴다.
   const strip=document.createElement('canvas'),g=strip.getContext('2d');
   strip.width=W;strip.height=Math.min(H,Math.max(1,Math.floor(16e6/W)));
   g.imageSmoothingQuality=q===1||q<.5?'medium':'high';
   for(let at=0;at<H;at+=strip.height){
     g.clearRect(0,0,W,strip.height);
     // 원본 좌표로 잘라 읽으면 srcset 이미지의 배율을 잃는다. 그림 전체를 옮겨 그린다.
     g.drawImage(image,-left*kx,-top*ky-at,iw*kx,ih*ky);
     gl.texSubImage2D(gl.TEXTURE_2D,0,0,at,W,Math.min(strip.height,H-at),gl.RGBA,gl.UNSIGNED_BYTE,strip);
   }
   strip.width=strip.height=1;
   if(level)gl.generateMipmap(gl.TEXTURE_2D);
   const raw=allocate(RAW,width,height,gl.RGBA8,levels);
   gl.bindFramebuffer(gl.FRAMEBUFFER,target);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,raw.id,0);
   gl.viewport(0,0,width,height);
   gl.useProgram(steps.resample.program);
   gl.uniform1i(steps.resample.from,INPUT);
   gl.uniform1i(steps.resample.level,level);
   gl.uniform2f(steps.resample.size,width,height);
   gl.uniform4f(steps.resample.area,(x-left)*kx,(y-top)*ky,sw*kx,sh*ky);
   gl.drawArrays(gl.TRIANGLES,0,3);
   gl.deleteTexture(textures[INPUT].id);textures[INPUT]=null;
   gl.activeTexture(gl.TEXTURE0+RAW);
 }
 function prepareScene(width,height,light,limit,prewarm=false){
   const photo=Wallpaper.hasImage,levels=1+Math.floor(Math.log2(Math.max(width,height)));
   // 사진의 원본은 두 테마가 함께 쓴다. 그 밖의 배경은 밝기에 따라 그림 자체가 다르다.
   const key=[width,height,w,h,revision,photo||light].join('/');
   const slotKey=[width,height,w,h,revision,limit].join('/');
   const slotIdx=light?1:0;
   if(rawKey!==key){
     clearTimeout(warmTimer);warmTimer=0;
     if(photo)dropThemes();
     gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
     if(photo)importPhoto(width,height,levels);
     else{
       // 그리기 함수가 화소를 지워도 유리 안팎에서 같은 색이 보이도록 불투명한 캔버스를 쓴다.
       paper??=document.createElement('canvas');
       const g=paper.getContext('2d',{alpha:false});
       paper.width=width;paper.height=height;
       g.setTransform(width/w,0,0,height/h,0,0);
       Wallpaper.original(g,w,h,light);
       allocate(RAW,width,height,gl.RGBA8,levels);
       gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,paper);
     }
     gl.generateMipmap(gl.TEXTURE_2D);
     // 매 프레임 다시 그리는 배경이 아니면 같은 크기의 사본을 남기지 않는다.
     if(paper&&typeof state.background!=='function')paper.width=paper.height=1;
     rawKey=key;
   }
   // Instant dual-theme GPU cache hit for photo scenes: 0 passes on dark/light toggle.
   const cached=photo&&themeSlots[slotIdx];
   if(cached&&cached.key===slotKey&&(dew||!dispersion||lightKey===rawKey)){
     textures[PHOTO]=cached.photo;
     gl.activeTexture(gl.TEXTURE0+PHOTO);gl.bindTexture(gl.TEXTURE_2D,cached.photo.id);
     textures[SOFT]=cached.soft;
     gl.activeTexture(gl.TEXTURE0+SOFT);gl.bindTexture(gl.TEXTURE_2D,cached.soft.id);
     if(cached.deep){
       textures[LIGHT]=cached.deep;
       gl.activeTexture(gl.TEXTURE0+LIGHT);gl.bindTexture(gl.TEXTURE_2D,cached.deep.id);
     }
     return limit?RAW:photo&&dispersion?LIGHT:SOFT;
   }
   gl.bindFramebuffer(gl.FRAMEBUFFER,target);
   function pass(step,from,to,lod,extra){
     gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,to.id,0);
     gl.viewport(0,0,to.width,to.height);
     gl.useProgram(step.program);
     gl.uniform1i(step.from,from);
     gl.uniform1i(step.mask,MASK);
     gl.uniform2f(step.size,w,h);
     gl.uniform1f(step.lod,lod);
     gl.uniform1f(step.light,light?1:0);
     gl.uniform1f(step.photo,photo?1:0);
     gl.uniform3f(step.near,...rgb(light?'#f1f7ff':'#162538'));
     gl.uniform3f(step.far,...rgb(light?'#bacde4':'#303951'));
     gl.uniform4f(step.top,...rgb('#051327'),113/255);
     gl.uniform4f(step.bottom,...rgb('#061124'),61/255);
     extra?.(step);
     gl.drawArrays(gl.TRIANGLES,0,3);
   }
   // SOFT uses crisp liquid-glass softening (2.35px); LIGHT uses wide 5.2px + 4 mip levels for smooth rim light wrap.
   // Dew의 SOFT는 투명한 유리의 옅은 흐림(1.3px)이다. 접히는 가장자리에서 넓게 읽도록 밉맵을 한 단계 더 둔다.
   // 안쪽의 큰 흐림(14px)에는 세밀한 것이 남지 않으므로 4px에 한 칸이면 충분하다.
   const half=res>1?1:0,sw=Math.ceil(width/(1+half)),sh=Math.ceil(height/(1+half)),dw=Math.ceil(w/4),dh=Math.ceil(h/4);
   const mipLevels=Math.min(dew?5:4,1+Math.floor(Math.log2(Math.max(1,Math.min(sw,sh)))));
   function blur(from,lod,unit,out,radius){
     const {width:bw,height:bh,levels}=out,sigma=radius*bw/w,taps=new Float32Array(24);
     const weight=i=>Math.exp(-i*i/(2*sigma*sigma));
     let total=1;
     for(let i=1,n=0;i<=3*sigma&&n<12;i+=2,n++){
       const pair=weight(i)+weight(i+1);
       taps[2*n]=i+weight(i+1)/pair;taps[2*n+1]=pair;total+=2*pair;
     }
     for(let i=1;i<24;i+=2)taps[i]/=total;
     const line=allocate(SCRATCH,bw,bh,gl.RGB10_A2,1);
     const along=(x,y)=>step=>{
       gl.uniform2fv(step.taps,taps);gl.uniform1f(step.center,1/total);gl.uniform2f(step.axis,x,y);
     };
     pass(steps.diffusion,from,line,lod,along(1/bw,0));
     pass(steps.diffusion,SCRATCH,out,0,along(0,1/bh));
     gl.activeTexture(gl.TEXTURE0+unit);
     gl.bindTexture(gl.TEXTURE_2D,out.id);
     if(levels>1)gl.generateMipmap(gl.TEXTURE_2D);
   }
   const graded=photo||limit;
   if(graded){
     const mask=allocate(MASK,Math.ceil(w/5),Math.ceil(h/5),gl.R8);
     pass(steps.exposure,RAW,mask,Math.max(0,Math.log2(5*res/4)));
   }else{
     const mask=allocate(MASK,1,1,gl.R8);
     gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,mask.id,0);
     gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
   }
   let sharp,softOut,deepOut;
   if(photo){
     const prevSlot=themeSlots[slotIdx];
     if(prevSlot?.photo)gl.deleteTexture(prevSlot.photo.id);
     if(prevSlot?.soft)gl.deleteTexture(prevSlot.soft.id);
     if(prevSlot?.deep)gl.deleteTexture(prevSlot.deep.id);
     gl.activeTexture(gl.TEXTURE0+PHOTO);
     sharp=makeTex(width,height,gl.RGB10_A2,levels);
     gl.activeTexture(gl.TEXTURE0+SOFT);
     softOut=makeTex(sw,sh,gl.RGB10_A2,mipLevels);
     if(dew){
       gl.activeTexture(gl.TEXTURE0+LIGHT);
       deepOut=makeTex(dw,dh);
     }
     if(!prewarm){textures[PHOTO]=sharp;textures[SOFT]=softOut;if(dew)textures[LIGHT]=deepOut;}
     themeSlots[slotIdx]={key:slotKey,photo:sharp,soft:softOut,deep:deepOut};
   }else{
     sharp=allocate(PHOTO,width,height,gl.RGB10_A2,levels);
     softOut=allocate(SOFT,sw,sh,gl.RGB10_A2,mipLevels);
     if(dew)deepOut=allocate(LIGHT,dw,dh);
   }
   pass(steps.grade,RAW,sharp,0);
   gl.activeTexture(gl.TEXTURE0+PHOTO);
   gl.bindTexture(gl.TEXTURE_2D,sharp.id);
   gl.generateMipmap(gl.TEXTURE_2D);
   // 곡면은 한 방향으로만 압축된다. 압축되지 않은 방향까지 흐려지지 않게 한다. 가장자리에서 Prism은 원본을, Dew는 SOFT를 읽는다.
   const slender=()=>{if(limits.wide)gl.texParameterf(gl.TEXTURE_2D,limits.wide.TEXTURE_MAX_ANISOTROPY_EXT,limits.taps)};
   if(dew){
     blur(PHOTO,half,SOFT,softOut,1.3);
     if(mipLevels>1)slender();
     blur(PHOTO,Math.log2(Math.max(1,4*res)),LIGHT,deepOut,14);
   }else{
     slender();
     blur(PHOTO,half,SOFT,softOut,2.35);
     // Skip re-blurring RAW -> LIGHT on theme toggles when RAW is unchanged.
     if(photo&&dispersion&&lightKey!==rawKey){
       blur(RAW,half,LIGHT,allocate(LIGHT,sw,sh,gl.RGB10_A2,mipLevels),5.2);
       lightKey=rawKey;
     }
   }
   if(prewarm&&textures[PHOTO]&&textures[SOFT])for(const unit of dew?[PHOTO,SOFT,LIGHT]:[PHOTO,SOFT]){
     gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[unit].id);
   }
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.viewport(0,0,width,height);
   // Pre-warm opposite theme off-path once (no rAF, bounded VRAM <= 4.5MP) so even the 1st click is <10ms.
   if(!prewarm&&photo&&width*height<=4500000){
     const otherIdx=1-slotIdx;
     if(!themeSlots[otherIdx]||themeSlots[otherIdx].key!==slotKey){
       const expectedKey=rawKey;
       clearTimeout(warmTimer);
       warmTimer=setTimeout(()=>{
         warmTimer=0;
         if(dead||!gl||gl.isContextLost()||rawKey!==expectedKey)return;
         if(themeSlots[otherIdx]?.key===slotKey)return;
         prepareScene(width,height,!light,false,true);
       },45);
     }
   }
   // 보정 전의 광원. 어두운 그림은 원본, 사진은 보정 전의 흐림, 나머지는 흐린 장면이다.
   return limit?RAW:photo&&dispersion?LIGHT:SOFT;
 }
 function init(){
   const canvas=surfaceCanvas;
   gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,alpha:false,powerPreference:'default'});
   if(!gl){ctx2=canvas.getContext('2d',{alpha:false});return}
   const sh=(type,src)=>{
     const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
     if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
     return s;
   };
   const cover=sh(gl.VERTEX_SHADER,fill);
   function link(source,names,shape){
     const program=gl.createProgram(),uniforms={program};
     gl.attachShader(program,shape);gl.attachShader(program,sh(gl.FRAGMENT_SHADER,source));
     gl.linkProgram(program);
     if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
     gl.useProgram(program);
     for(const key of names)uniforms[key]=gl.getUniformLocation(program,key);
     return uniforms;
   }
   const drop=['rect','frame','grid','pixel','radius','from','within','bar','corner','strength','below'],kits={};
   const recipes={
     prism(){
       const material=['area','frame','grid','size','photo','soft','frostBoost'];
       return {base:link(flat,[...material,'bg','bare','fog','coat'],sh(gl.VERTEX_SHADER,tiles)),
         loc:link(frag,[...material,'shape','pixel','veil','power','environment','restoreLight','tint','open'],sh(gl.VERTEX_SHADER,vert)),
         lens:link(bubble,[...drop,'power','knob'],sh(gl.VERTEX_SHADER,quad))};
     },
     dew(){
       const material=['area','frame','grid','size','soft','deep','mist','solid','night','wall','grain'];
       return {base:link(dewFlat,[...material,'bg','bare','wide'],sh(gl.VERTEX_SHADER,dewTiles)),
         loc:link(dewFrag,[...material,'shape','pixel','open'],sh(gl.VERTEX_SHADER,dewVert)),
         lens:link(dewBubble,drop,sh(gl.VERTEX_SHADER,quad))};
     }
   };
   // 고른 스타일의 셰이더만 컴파일한다. 한 번 만든 것은 되돌아올 때 다시 쓴다.
   equip=()=>{
     const name=dew?'dew':'prism',made=kits[name];
     try{({base,loc,lens}=made||(kits[name]=recipes[name]()))}catch(error){
       if(!dew)throw error;
       dew=false;refused=true;reportError(error);
       return equip();
     }
     if(made)return;
     gl.useProgram(lens.program);gl.uniform1i(lens.below,BELOW);
     for(const u of [base,loc]){
       gl.useProgram(u.program);
       gl.uniform1i(u.soft,SOFT);gl.uniform1i(dew?u.deep:u.photo,dew?LIGHT:PHOTO);
     }
   };
   equip();
   rippleProg=link(rippleFrag,['prevTex','currTex','size','origin','radiusPx','preBlend'],cover);
   gl.useProgram(rippleProg.program);
   gl.uniform1i(rippleProg.prevTex,PREV);gl.uniform1i(rippleProg.currTex,CURR);
   const wide=gl.getExtension('EXT_texture_filter_anisotropic');
   limits={size:gl.getParameter(gl.MAX_TEXTURE_SIZE),wide,
     taps:wide?Math.min(8,gl.getParameter(wide.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1};
   const optics=['area','level','from','mask','size','near','far','top','bottom','lod','light','photo','taps','axis','center'];
   steps={exposure:link(exposure,optics,cover),grade:link(grade,optics,cover),diffusion:link(diffusion,optics,cover),
     resample:link(resample,optics,cover)};
   textures=[];themeSlots=[null,null];target=gl.createFramebuffer();rawKey='';lightKey='';shown='';
   snapFmt=gl.getContextAttributes()?.alpha?gl.RGBA8:gl.RGB8;
   gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 }
 // 화면에 표시된 뒤의 캔버스는 비어 있을 수 있다. 그린 직후에만 부른다.
 // 불투명한 캔버스에는 알파가 없어서 RGBA 텍스처로 복사하면 실패하는 환경이 있다.
 function snapshot(unit){
   if(!gl||gl.isContextLost())return false;
   const cw=surfaceCanvas.width,ch=surfaceCanvas.height;
   if(!cw||!ch)return false;
   allocate(unit,cw,ch,snapFmt);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,cw,ch);
   return true;
 }
 // 클릭한 곳에서 새 장면이 퍼진다. 그동안 조작부가 움직이면 새 장면을 다시 그려 담는다.
 function drawRipple({x,y,extent,blend},u){
   gl.useProgram(rippleProg.program);
   gl.uniform2f(rippleProg.size,w,h);
   gl.uniform2f(rippleProg.origin,x,y);
   gl.uniform1f(rippleProg.radiusPx,extent*easeRipple(u));
   gl.uniform1f(rippleProg.preBlend,blend);
   gl.drawArrays(gl.TRIANGLES,0,3);
 }
 // 평평한 가운데와 휘어진 둘레를 나눠 그린다. 서로 겹치지 않는 판은 한 번의 호출로 묶고, 겹치면 문서의 순서를 지킨다.
 function plates(list,pixel){
   for(let from=0;from<list.length;){
     const flats=[],sizes=[],areas=[],shapes=[],batch=[];
     for(let p;(p=list[from])&&batch.length<PLATES&&
       !batch.some(q=>p.x<q.x+q.width&&q.x<p.x+p.width&&p.y<q.y+q.height&&q.y<p.y+p.height);from++){
       const {x,y,width,height,rad,open}=p,short=Math.min(width,height)/2;
       // 45도 모서리까지 굴절 폭 바깥인 평면만 잘라 낸다. Prism의 원형과 캡슐은 전부 곡면이다.
       const reach=Math.min(20,.72*short),center=2*pixel+(dew?Math.max(reach,rad-(rad-reach)*.7071):
         flatInset(width,height+(open?(open[0]+open[1])*(rad+110):0),rad)),inset=short>center+1?center:short;
       batch.push(p);
       areas.push(x,y,width,height);shapes.push(rad,inset);
       if(inset<short){
         // 곡면이 위에 덮이므로 그 밑으로 조금 넣어 두 셰이더의 반올림이 달라도 틈이 없게 한다.
         const k=inset-1;
         flats.push(x+k,y+k,x+width-k,y+height-k);
         sizes.push(smooth(clamp((2*short-60)/46,0,1)));
       }
     }
     if(flats.length){
       gl.useProgram(base.program);
       gl.uniform4fv(base.area,flats);
       // Dew의 색은 유리의 크기에 따라 조금 다르다.
       if(dew){
         while(sizes.length%4)sizes.push(0);
         gl.uniform4fv(base.wide,sizes);
       }
       gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,flats.length/4);
     }
     gl.useProgram(loc.program);
     gl.uniform4fv(loc.area,areas);gl.uniform2fv(loc.shape,shapes);
     gl.enable(gl.BLEND);
     gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,10,batch.length);
     gl.disable(gl.BLEND);
   }
 }
 // 유리 밖의 배경. 판이 완전히 덮는 자리는 빼고 남은 곳을 가로 띠로 나눠 한 번에 칠한다.
 function scenery(x,y,width,height,list,pixel){
   const holes=[],right=x+width,bottom=y+height;
   for(const p of list){
     // 둥근 모서리의 부드러운 경계에도 닿지 않는 안쪽 사각형
     const k=.293*p.rad+1.5*pixel;
     const l=Math.max(x,p.x+k),t=Math.max(y,p.y+k),r=Math.min(right,p.x+p.width-k),b=Math.min(bottom,p.y+p.height-k);
     if(r>l&&b>t&&(r-l)*(b-t)>1600)holes.push({l,t,r,b});
   }
   holes.sort((a,b)=>a.l-b.l);
   const rows=[...new Set([y,bottom,...holes.flatMap(a=>[a.t,a.b])])].sort((a,b)=>a-b);
   let areas=[];
   for(let i=1;i<rows.length;i++){
     const t=rows[i-1],b=rows[i];
     let at=x;
     for(const hole of holes){
       if(hole.t>t||hole.b<b)continue;
       if(hole.l>at)areas.push(at,t,hole.l,b);
       at=Math.max(at,hole.r);
     }
     if(at<right)areas.push(at,t,right,b);
   }
   if(!areas.length)return;
   if(areas.length>4*TILES)areas=[x,y,right,bottom];
   gl.useProgram(base.program);
   gl.uniform1f(base.bare,1);
   gl.uniform4fv(base.area,areas);
   gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,areas.length/4);
   gl.uniform1f(base.bare,0);
 }
 // 장면의 어느 영역을 몇 배로 그리고 무엇을 입힐지 정한다. 세 셰이더는 항상 같은 값을 쓴다.
 function stage(x,y,width,height,pixel,coat){
   const {width:W,height:H}=surfaceCanvas;
   for(const u of [lens,base,loc]){
     gl.useProgram(u.program);
     gl.uniform4f(u.frame,x,y,width,height);
     // 같은 화소는 정점과 삼각형 분할에 관계없이 같은 광선을 읽는다.
     gl.uniform3f(u.grid,width/W,height/H,H);
     if(u!==base)gl.uniform1f(u.pixel,pixel);
   }
   if(dew)mistOver(coat);else frostOver(coat);
 }
 // 가장 위에 뜨는 시트(top)는 아래 유리보다 진하고 더 흐리다.
 function frostOver({veil,ink,alpha,top}){
   if(top)veil=Math.min(.86,veil+.22);
   for(const u of [base,loc]){gl.useProgram(u.program);gl.uniform1f(u.frostBoost,top?.90:0)}
   gl.uniform1f(loc.veil,veil);gl.uniform4f(loc.tint,...ink,alpha);
   gl.useProgram(base.program);gl.uniform1f(base.fog,.56*smooth(clamp((veil-.22)/.78,0,1)));
   gl.uniform4f(base.coat,...[251,251,254].map((c,i)=>c/255*veil*(1-alpha)+ink[i]*alpha),(1-veil)*(1-alpha));
 }
 // Dew는 불투명도 하나로 유리를 정한다. 0은 투명한 유리, 50은 기본 유리이고 그 위로는 바탕색으로 덮어 간다.
 function mistOver({veil,light,top}){
   const {contrast}=state,mist=top||contrast?1:Math.min(1,2*veil);
   const solid=Math.max(clamp(2*veil-1,0,1),contrast?.72:top?.3:0);
   for(const u of [base,loc]){
     gl.useProgram(u.program);
     gl.uniform1f(u.mist,mist);gl.uniform1f(u.solid,solid);
     gl.uniform1f(u.grain,textures[SOFT].width/w);gl.uniform1f(u.night,light?0:1);
     gl.uniform3f(u.wall,...(light?[.955,.96,.975]:[.105,.11,.125]));
   }
 }
 // 손잡이와 탭의 렌즈는 이미 그린 판을 다시 읽는다. 여러 개의 자리를 한 번에 복사한 뒤 그린다.
 function refract(list,power,x,y,kx,ky){
   const {width:W,height:H}=surfaceCanvas;
   for(let from=0;from<list.length;){
     const spots=[];
     let wide=0,tall=0;
     for(;from<list.length;from++){
       const {r}=list[from];
       const left=Math.max(0,Math.floor((r.left-x)*kx)-1),right=Math.min(W,Math.ceil((r.right-x)*kx)+1);
       const top=Math.max(0,Math.floor((r.top-y)*ky)-1),bottom=Math.min(H,Math.ceil((r.bottom-y)*ky)+1);
       if(right<=left||bottom<=top)continue;
       if(wide+right-left>limits.size)break;
       spots.push({...list[from],left,right,top,bottom,at:wide});
       wide+=right-left;tall=Math.max(tall,bottom-top);
     }
     if(!spots.length)return;
     const old=textures[BELOW];
     allocate(BELOW,Math.max(wide,old?.width??0),Math.max(tall,old?.height??0),snapFmt);
     for(const s of spots)gl.copyTexSubImage2D(gl.TEXTURE_2D,0,s.at,0,s.left,H-s.bottom,s.right-s.left,s.bottom-s.top);
     const {width:tw,height:th}=textures[BELOW];
     gl.useProgram(lens.program);gl.enable(gl.BLEND);
     if(!dew)gl.uniform1f(lens.power,dispersion?.5*power:0);
     for(const {r,rad,knob,clip,bar,strength,left,right,top,bottom,at} of spots){
       gl.uniform4f(lens.rect,r.left,r.top,r.right-r.left,r.bottom-r.top);
       gl.uniform1f(lens.radius,rad);gl.uniform1f(lens.strength,strength);
       if(!dew)gl.uniform1f(lens.knob,knob?1:0);
       gl.uniform4f(lens.bar,(bar.left+bar.right)/2,(bar.top+bar.bottom)/2,(bar.right-bar.left)/2,(bar.bottom-bar.top)/2);
       gl.uniform1f(lens.corner,bar.rad);
       gl.uniform4f(lens.from,kx/tw,-ky/th,(at-left-x*kx)/tw,(bottom+y*ky)/th);
       gl.uniform4f(lens.within,(at+.5)/tw,.5/th,(at+right-left-.5)/tw,(bottom-top-.5)/th);
       // 스크롤 영역에 가려진 손잡이는 보이는 부분만 그린다.
       if(clip){
         const l=Math.max(0,Math.round((clip.left-x)*kx)),t=Math.max(0,Math.round((clip.top-y)*ky));
         const r=Math.round((clip.right-x)*kx),b=Math.round((clip.bottom-y)*ky);
         gl.enable(gl.SCISSOR_TEST);gl.scissor(l,H-b,Math.max(0,r-l),Math.max(0,b-t));
       }
       gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
       if(clip)gl.disable(gl.SCISSOR_TEST);
     }
     gl.disable(gl.BLEND);
   }
 }
 // 떠 있는 판은 스크롤되는 글자를 가려야 하므로 자기 캔버스가 따로 필요하다.
 // 같은 텍스처로 이 캔버스의 왼쪽 위에 그린 뒤 GPU에서 옮긴다. 장면은 그다음에 다시 그린다.
 function paintDock({layer,x,y,width,height,rad,open,frosted,lenses},key,power,coat){
   const {width:cw,height:ch}=surfaceCanvas;
   const W=Math.max(1,Math.round(width*res)),H=Math.max(1,Math.round(height*res)),kx=W/width,ky=H/height;
   // 브라우저가 레이어를 물리 화소에 맞추므로 배경도 같은 화소에서 읽는다.
   x=Math.round(x*kx)/kx;y=Math.round(y*ky)/ky;
   if(layer.width!==W)layer.width=W;
   if(layer.height!==H)layer.height=H;
   const g=layer.getContext('2d',{alpha:false});
   // 화면보다 긴 판도 배율을 낮추지 않고 화면 크기의 조각으로 나눠 그린다.
   // 조각의 경계에 걸친 렌즈는 양쪽을 다 읽을 수 있게 그 자리를 마지막에 따로 그린다.
   const parts=[];
   for(let top=0;top<H;top+=ch)for(let left=0;left<W;left+=cw)parts.push([left,top,cw,ch]);
   if(parts.length>1)for(const {r} of lenses){
     const left=clamp(Math.floor((r.left-x)*kx)-1,0,W-1),top=clamp(Math.floor((r.top-y)*ky)-1,0,H-1);
     const right=Math.ceil((r.right-x)*kx)+1,bottom=Math.ceil((r.bottom-y)*ky)+1;
     if(Math.floor(left/cw)!==Math.floor((right-1)/cw)||Math.floor(top/ch)!==Math.floor((bottom-1)/ch))
       parts.push([left,top,Math.min(cw,right-left),Math.min(ch,bottom-top)]);
   }
   for(const [left,top,wide,tall] of parts){
     const tw=Math.min(wide,W-left),th=Math.min(tall,H-top),at=x+left/kx,from=y+top/ky;
     const pixel=Math.max(1/kx,1/ky),self=[{x,y,width,height,rad,open}];
     stage(at,from,cw/kx,ch/ky,pixel,{...coat,top:frosted});
     gl.useProgram(loc.program);
     gl.uniform2f(loc.open,...open);
     scenery(x,y,width,height,self,pixel);
     plates(self,pixel);
     refract(lenses,power,at,from,kx,ky);
     g.drawImage(surfaceCanvas,0,0,tw,th,left,top,tw,th);
   }
   gl.useProgram(loc.program);gl.uniform2f(loc.open,0,0);
   // 그리는 도중 컨텍스트를 잃었다면 빈 그림이다. 복구한 뒤 다시 그리게 둔다.
   if(!gl.isContextLost()){layer.dataset.at=key;assign(layer,'data-xg-painted','')}
 }
 // 달라진 것이 있을 때만 장면 전체를 한 번에 그린다. 바뀐 조각만 골라 그리면 호출이 늘고,
 // 브라우저가 이전 화면을 보존하느라 캔버스 전체를 매번 복사한다.
 function compose({key,light,veil,power,body,docks,lenses},force){
   const ink=(light?[243,249,255]:[7,21,42]).map(c=>c/255),coat={veil,light,ink,alpha:0};
   const pass=wave?(performance.now()-wave.start)/660:0;
   if(pass>=1)wave.end();
   if(!dew){gl.useProgram(loc.program);gl.uniform1f(loc.power,dispersion?power:0)}
   let dirty=force;
   for(const dock of docks){
     const {layer,x,y,width,height,rad,open,frosted,lenses}=dock;
     const at=[key,epoch,state.contrast,x,y,width,height,rad,open,frosted?1:0,...lenses.map(l=>l.key)].join('/');
     if(layer.dataset.at===at)continue;
     dirty=true;
     paintDock(dock,at,power,{...coat,alpha:shadeAlpha(light,veil,state.contrast)});
   }
   const now=[key,...body.map(({r,rad})=>[r.left,r.top,r.width,r.height,rad]),...lenses.map(l=>l.key)].join('/');
   if(dirty||now!==shown){
     const pixel=Math.max(w/surfaceCanvas.width,h/surfaceCanvas.height);
     const list=body.map(({r,rad})=>({x:r.left,y:r.top,width:r.width,height:r.height,rad}));
     stage(0,0,w,h,pixel,coat);
     scenery(0,0,w,h,list,pixel);
     plates(list,pixel);
     refract(lenses,power,0,0,surfaceCanvas.width/w,surfaceCanvas.height/h);
     shown=gl.isContextLost()?'':now;
     if(wave)snapshot(CURR);
   }
   if(wave)drawRipple(wave,pass);
 }
 // CSS 레이아웃이 좌표의 유일한 기준이다. 스타일을 모두 쓴 뒤에 한 번에 읽는다.
 function readGeometry(){
   w=surfaceCanvas.clientWidth;h=surfaceCanvas.clientHeight;
   if(!w||!h)return null;
   const origin=surfaceCanvas.getBoundingClientRect();
   if(!origin.width||!origin.height)return null;
   const factorX=w/origin.width,factorY=h/origin.height;
   // 조상이 움직이면 같은 자리도 끝자리가 흔들린다. 브라우저의 배치 단위보다 작은 값은 버린다.
   const fine=v=>Math.round(v*256)/256;
   const place=area=>{
     const r={left:fine((area.left-origin.left)*factorX), top:fine((area.top-origin.top)*factorY),
              width:fine(area.width*factorX), height:fine(area.height*factorY)};
     r.right=r.left+r.width;
     r.bottom=r.top+r.height;
     return r;
   };
   const screen={top:0,left:0,right:innerWidth,bottom:innerHeight};
   const again=!!gl&&animating(),flow=scrolled;
   scrolled=false;
   const body=[],docks=[],tinted=[],lenses=new Map([[null,[]]]);
   for(const [el,entry] of items){
     if(gl&&entry.lens){
       const spot=lensAt(entry,place,entry.host?screen:origin,flow);
       if(spot){
         if(!lenses.has(entry.host))lenses.set(entry.host,[]);
         lenses.get(entry.host).push(spot);
       }
     }
     if(entry.live)continue;
     if(entry.isPane===undefined)entry.isPane=el.matches(paneSelector)&&!el.parentElement?.closest(paneSelector);
     if(!entry.isPane)continue;
     const area=el.getBoundingClientRect();
     // 떠 있는 판은 자기 캔버스를 가지므로 local 영역 밖에 있어도 화면에 보이면 그린다.
     const seen=entry.wash?screen:origin;
     if(!area.width||!area.height || area.bottom<seen.top || area.top>seen.bottom ||
        area.left>seen.right||area.right<seen.left)continue;
     const r=place(area);
     // 모서리와 숨김 여부는 앱의 스타일이나 크기가 바뀐 뒤에만 다시 읽는다.
     const fresh=entry.styleDirty||entry.read!==styled||entry.lastW!==r.width||entry.lastH!==r.height;
     if(fresh){entry.lastW=r.width;entry.lastH=r.height;entry.styleDirty=false;entry.read=styled}
     if(entry.wash){
       if(fresh){
         const cw=el.clientWidth,ch=el.clientHeight,style=getComputedStyle(el);
         const px=v=>parseFloat(v)*(v.endsWith('%')?Math.min(cw,ch)/100:1)||0;
         const top=px(style.borderTopLeftRadius),bottom=px(style.borderBottomLeftRadius);
         entry.dockW=cw;entry.dockH=ch;entry.dockL=el.clientLeft;entry.dockT=el.clientTop;
         entry.covered=cw===el.offsetWidth&&ch===el.offsetHeight;
         entry.rad=Math.min(Math.max(top,bottom,1),cw/2,ch/2);
         entry.open=[top?0:1,top&&!bottom?1:0];
       }
       if(!entry.dockW||!entry.dockH)continue;
       docks.push({entry,r,fitX:el.offsetWidth/r.width,fitY:el.offsetHeight/r.height,
         layer:entry.wash,x:r.left+entry.dockL,y:r.top+entry.dockT,width:entry.dockW,height:entry.dockH,
         rad:entry.rad,open:entry.open,frosted:el.classList.contains('xg-sheet')||el.dataset.xgLayer==='frosted'});
       continue;
     }
     if(fresh){
       const style=getComputedStyle(el);
       entry.hiddenVis=style.visibility==='hidden';
       const corner=style.borderTopLeftRadius;
       entry.rad=Math.min(parseFloat(corner)*(corner.endsWith('%')?Math.min(r.width,r.height)/100:1),r.width/2,r.height/2);
     }
     if(entry.hiddenVis)continue;
     if(adjusting)tinted.push([el,area]);
     if(!Number.isFinite(entry.rad)||entry.rad<.5)continue;
     body.push({el,r,rad:entry.rad});
   }
   // 모두 잰 다음에 쓴다. 떠오르고 내려앉을 때 한 번씩만 바뀐다.
   for(const entry of raising.splice(0))entry.lens.toggleAttribute('data-xg-lifted',entry.raised);
   // 떠 있는 판은 줄거나 커져 보여도 제 크기로 그린다. 그 안의 렌즈도 같은 크기로 되돌린다.
   for(const dock of docks)dock.lenses=(lenses.get(dock.entry)??[]).map(spot=>{
     const {r,fitX,fitY}=dock,k=Math.min(fitX,fitY),fit=q=>q&&{left:r.left+(q.left-r.left)*fitX,right:r.left+(q.right-r.left)*fitX,
       top:r.top+(q.top-r.top)*fitY,bottom:r.top+(q.bottom-r.top)*fitY,rad:q.rad*k};
     return {...spot,r:fit(spot.r),clip:fit(spot.clip),bar:fit(spot.bar),rad:spot.rad*k};
   });
   return {w,h,origin,body,docks,tinted,lenses:lenses.get(null),again};
 }
 function draw(force=false,preRead=null) {
   const canvas=surfaceCanvas,light=isLight();
   const veil=state.opacity/100;
   const power=state.contrast?0:1-veil*veil;
   const renderGL=gl&&!gl.isContextLost(),renderCPU=!gl&&ctx2;
   const enabled=!opaque.matches && !!(renderGL || renderCPU);
   clearTimeout(resting);
   const geom=preRead??(enabled?readGeometry():null);
   if(geom){w=geom.w;h=geom.h}
   else if(!enabled){w=canvas.clientWidth;h=canvas.clientHeight}
   if(!w||!h)return;
   assign(root,'data-xg-render',enabled?'lens':'solid');
   assign(root,'data-xg-engine',renderGL?'webgl2':renderCPU?'canvas2d':'basic');
   if(!enabled||!geom){previous=null;shown='';if(enabled)layoutNeeded=true;else disperse();return}
   const {body,docks,tinted,lenses,again}=geom;
   // 뷰포트가 고정된 동안 스크롤 위치 때문에 재질이나 배율을 바꾸지 않는다.
   res=Math.min(devicePixelRatio||1,gl?3:2,Math.sqrt((gl?5120*2880:1920*1080)/(w*h)));
   if(gl)res=Math.min(res,limits.size/Math.max(w,h));
   // Dew는 밝은 그림도 미리 누르지 않는다. 글자 뒤의 밝기는 유리의 톤이 맞춘다.
   const limit=!dew&&!Wallpaper.hasImage&&!light;
   const id=[w,h,res,light,limit,revision].join('/');
   const width=Math.round(w*res),height=Math.round(h*res);
   if(canvas.width!==width||canvas.height!==height){
     canvas.width=width;canvas.height=height;
     if(gl)gl.viewport(0,0,width,height);
   }
   if(gen!==id){
     if(gl){
       const env=prepareScene(width,height,light,limit);
       gl.useProgram(base.program);
       gl.uniform1i(base.bg,limit||(light&&Wallpaper.hasImage)?RAW:PHOTO);
       gl.uniform2f(base.size,w,h);
       gl.useProgram(loc.program);
       gl.uniform2f(loc.size,w,h);
       if(!dew){gl.uniform1f(loc.restoreLight,limit?1:0);gl.uniform1i(loc.environment,env)}
     }else ({surface,soft,backdrop,radiance}=Wallpaper.scene({w,h,res,light,balance:!Wallpaper.hasImage,dispersion}));
     gen=id;
   }
   const key=[id,veil,power].join('/');
   if(renderGL){
     if(tinted.length)divide(tinted);
     compose({key,light,veil,power,body,docks,lenses},force);
     // 자바스크립트로 옮기는 조작부는 시작을 알 수 없다. 자리가 달라졌으면 한 번 더 보고, 그대로면 멈춘다.
     const now=[...body.map(({r})=>[r.left,r.top]),...docks.map(({x,y})=>[x,y]),...[lenses,...docks.map(d=>d.lenses)].flat().map(({key})=>key)].join('/');
     // 캔버스가 통째로 실려 움직이는 동안의 차이는 조작부가 움직인 것이 아니다.
     const {origin}=geom,carried=!!spot&&[origin.left-spot.left,origin.top-spot.top].some(Boolean);
     if(carried)disperse();
     if(again||wave||now!==places&&!carried)request();
     else if(!adjusting)resting=setTimeout(guard,120);
     places=now;spot=origin;
     return;
   }
   if(docks.length){
     RasterLens.frame(surface,soft,ctx2,id,backdrop,radiance,true);
     const tint=[...(light?[243,249,255]:[7,21,42]).map(c=>c/255),shadeAlpha(light,veil,state.contrast)];
     for(const dock of docks){
       const {layer,x,y,width,height,rad,open,frosted}=dock;
       const at=[key,epoch,state.contrast,x,y,width,height,rad,open,frosted?1:0].join('/');
       if(layer.dataset.at!==at)RasterLens.panel(dock,at,tint,res,frosted?Math.min(.86,veil+.22):veil,power);
     }
   }
   const sameLayout=previous?.id===id&&body.length===previous.body.length&&body.every(({r,rad,el},i)=>{
     const old=previous.body[i];
     return el===old.el&&rad===old.rad&&r.left===old.r.left&&r.top===old.r.top&&
       r.width===old.r.width&&r.height===old.r.height;
   });
   if(previous?.key===key&&sameLayout){
     paintSelections(key);
     return;
   }
   // 겹친 판의 순서가 달라지면 같은 사각형도 다른 색일 수 있다.
   const sameOrder=previous?.key===key&&body.length===previous.body.length&&
     body.every(({el},i)=>el===previous.body[i].el);
   const changed=sameOrder?damage(previous.body,body,width,height,res,res):
     sameLayout?paneClips(body,width,height,res,res):null;
   const partial=changed?.length&&changed.length<=18&&
     changed.reduce((n,c)=>n+(c.x2-c.x)*(c.y2-c.y),0)<.78*width*height;
   RasterLens.frame(surface,soft,ctx2,id,backdrop,radiance,partial);
   for(const clip of partial?changed:[null]){
     if(clip)RasterLens.restore(clip);
     for(const {r,rad} of body)
       if(!clip||r.left*res<clip.x2+2&&r.right*res>clip.x-2&&r.top*res<clip.y2+2&&r.bottom*res>clip.y-2)
         RasterLens.tile(r,rad,res,veil,power,clip);
   }
   RasterLens.paint(ctx2);
   previous={key,id,body};
   paintSelections(key);
 }
 // 웹 컴포넌트 안의 변화나 스타일시트 교체처럼 이벤트로 알 수 없는 것도 조작부를 밀 수 있다. 화면이 멈추면 렌즈마다
 // 그 자리에 꼭 맞는 창을 둔다. 무엇이 밀었든 겹치는 비율이 달라져 알 수 있다. 화면 밖의 렌즈는 들어오는 것만 본다.
 const raising=[];
 const guards=new Map(),ratios=Array.from({length:101},(_,i)=>i/100);
 let resting,horizon;
 const stir=()=>{if(!scheduled)wake()};
 function guard(){
   const {clientWidth,clientHeight}=document.scrollingElement||document.documentElement;
   const {left,top}=surfaceCanvas.getBoundingClientRect();
   if(left!==spot.left||top!==spot.top)return disperse();
   for(const entry of guards.keys())if(items.get(entry.node)!==entry)leave(entry);
   for(const entry of items.values())if(entry.lens){
     const {lens,area}=entry,inside=entry.near&&area.bottom>0&&area.right>0&&area.top<clientHeight&&area.left<clientWidth;
     if(inside&&!(entry.strength&&entry.lift)){leave(entry);continue}
     const at=inside?[area.top,clientWidth-area.right,clientHeight-area.bottom,area.left].map(v=>-Math.floor(v)+'px').join(' '):'';
     if(guards.get(entry)?.at===at)continue;
     leave(entry);
     let placed=false;
     const observer=inside?new IntersectionObserver(list=>{
       // 처음 한 번은 바뀐 것이 없어도 지금 상태를 알려 준다.
       const {left,top}=list[0].boundingClientRect;
       if(placed||list.length>1||Math.abs(left-area.left)>=1||Math.abs(top-area.top)>=1)stir();
       placed=true;
     },{root:document,rootMargin:at,threshold:ratios}):
       horizon??=new IntersectionObserver(list=>{if(list.some(({isIntersecting})=>isIntersecting))stir()},{root:document});
     observer.observe(lens);
     guards.set(entry,{at,observer});
   }
 }
 function leave(entry){
   guards.get(entry)?.observer.unobserve(entry.lens);
   guards.delete(entry);
 }
 function disperse(){for(const entry of [...guards.keys()])leave(entry)}
 // 손잡이나 선택 렌즈의 현재 자리. 스크롤 영역에 걸친 부분과 이동 중인 위치도 화면과 맞춘다.
 function lensAt(entry,place,seen,flow){
   const {lens:el,glass}=entry,area=entry.area=el.getBoundingClientRect();
   entry.near=area.width>0&&area.height>0&&area.bottom>=seen.top&&area.top<=seen.bottom&&area.right>=seen.left&&area.left<=seen.right;
   if(!entry.near){entry.at=null;return}
   if(entry.styled!==styled)surround(entry);
   // 스크롤은 브라우저가 화면을 먼저 옮기고 캔버스가 한 프레임 늦게 따라간다. 유리 위에서 빠르게 지나가는 렌즈는
   // 조작부와 어긋나 보이므로 그동안 옅게 하고, 멈추면 몇 프레임에 걸쳐 되돌린다.
   const base=glass?.getBoundingClientRect()??seen,x=(area.left+area.right)/2-base.left,y=(area.top+area.bottom)/2-base.top;
   const step=flow&&entry.at?Math.hypot(x-entry.at.x,y-entry.at.y):0;
   entry.at={x,y};
   entry.calm=Math.min(clamp((12-step)/10,0,1),(entry.calm??1)+.2);
   entry.lift=dew?rise(entry,area):1;
   // 아래를 비추는 막대 위의 선택 표시는 CSS가 그린다. 캔버스는 막대보다 뒤에 있어 그 위에 그릴 수 없다.
   if(glass&&items.get(glass)?.live)return;
   const {clips,bed}=entry,strength=entry.strength*entry.calm*entry.lift;
   if(entry.calm<1)request();
   if(!strength)return;
   let clip;
   for(const [box,wide,tall] of clips){
     const c=box.getBoundingClientRect(),left=c.left-wide,top=c.top-tall,right=c.right+wide,bottom=c.bottom+tall;
     if(left<=area.left&&top<=area.top&&right>=area.right&&bottom>=area.bottom)continue;
     clip={left:Math.max(left,clip?.left??-1e5),top:Math.max(top,clip?.top??-1e5),
       right:Math.min(right,clip?.right??1e5),bottom:Math.min(bottom,clip?.bottom??1e5)};
   }
   if(clip){
     if(clip.right<=clip.left||clip.bottom<=clip.top)return;
     clip=place({...clip,width:clip.right-clip.left,height:clip.bottom-clip.top});
   }
   const r=place(area),corner=(panes.get(el)?.radius??1e4)*r.width/(el.offsetWidth||r.width);
   const rad=Math.min(corner,r.width/2,r.height/2);
   // 선택 렌즈는 막대의 둥근 끝을 넘어가지 않는다.
   const bar=bed?place(bed.getBoundingClientRect()):{left:-1e5,top:-1e5,right:1e5,bottom:1e5};
   bar.rad=bed?Math.min(entry.corner*bar.width/(bed.offsetWidth||bar.width),bar.width/2,bar.height/2):0;
   return {r,clip,bar,knob:!entry.drop,rad,strength,
     key:[r.left,r.top,r.width,r.height,rad,strength,bed&&[bar.left,bar.top,bar.right,bar.bottom],clip&&[clip.left,clip.top,clip.right,clip.bottom]].join()};
 }
 // Dew의 손잡이는 평소에 CSS가 그린 흰 알약이다. 누르거나 제자리를 옮기는 동안에만 유리로 떠오른다. 떠오른 정도를 0~1로 돌려준다.
 function rise(entry,area){
   const {node,input,drop,lift=0}=entry,now=performance.now();
   const held=!drop&&(input?input.matches(':enabled:is(:active,.xg-dragging)'):node.matches(':enabled:active'));
   // 창이 열리거나 화면이 밀리는 것은 조작부의 이동이 아니다. 조작부 자신을 기준으로 중심이 옮겨졌는지만 본다.
   const own=node.getBoundingClientRect(),at=((area.left+area.right)/2-own.left)*node.offsetWidth/(own.width||1);
   const slid=Math.abs(at-(entry.seat??at))>.25,up=enabledMotion()&&(held||slid)?1:0;
   entry.seat=at;
   if(entry.raised!==!!up){entry.raised=!!up;raising.push(entry);entry.clock=now}
   let next=lift;
   if(lift!==up){
     next=lift+(up-lift)*(1-Math.exp((entry.clock-now)/(up?45:90)));
     if(Math.abs(up-next)<.02)next=up;
     entry.clock=now;
   }
   // 멈췄는지는 다음 프레임에 알 수 있다.
   if(next!==up||up&&!held)request();
   return next;
 }
 // 조작부를 자르거나 흐리게 하는 조상을 찾아 둔다. 앱의 스타일이 바뀐 뒤 처음 그릴 때에만 다시 찾는다.
 // 절대 위치나 고정 위치인 요소는 기준이 되는 조상에 닿을 때까지 자르지 않는다.
 function surround(entry){
   const {lens:el,bed,host}=entry;
   entry.styled=styled;entry.clips=[];
   entry.strength=el.checkVisibility?.()===false||getComputedStyle(el).visibility!=='visible'?0:1;
   if(bed)entry.corner=parseFloat(getComputedStyle(bed).borderTopLeftRadius)||0;
   let free='';
   for(let up=el;entry.strength&&up&&up!==root&&up!==host?.node;up=up.parentElement){
     const {strength,holds,clips,position,top}=trait(up);
     entry.strength*=strength;
     if(holds||free==='absolute'&&position!=='static')free='';
     if(!free){
       if(clips&&up!==bed)entry.clips.push([up,...clips]);
       if(/absolute|fixed/.test(position))free=position;
     }
     if(top)break;
   }
 }
 // 여러 조작부가 함께 쓰는 조상은 한 번만 읽는다.
 const traits=new Map(),pulsing=new Set();
 let traitsAt;
 function trait(el){
   if(traitsAt!==styled){traitsAt=styled;traits.clear()}
   let found=traits.get(el);
   if(!found){
     const css=getComputedStyle(el),set=name=>(css[name]||'none')!=='none';
     const [,value=1,percent]=/opacity\(([\d.]+)(%?)\)/.exec(css.filter)||[];
     // 앱이 도려내거나 가리는 모양, 끝없이 깜빡이는 모양은 캔버스에 옮길 수 없다. 그 안에서는 굴절을 그리지 않는다.
     const strength=set('clipPath')||set('maskImage')||set('webkitMaskImage')||pulsing.has(el) ? 0 : css.opacity*value/(percent?100:1);
     // 가로와 세로 중 한쪽만 자를 수 있다. 자르지 않는 쪽과 잘라도 남기는 폭만큼 넓혀 둔다.
     const all=/paint|strict|content/.test(css.contain),ways=[css.overflowX,css.overflowY];
     const cut=way=>all||!/visible|clip/.test(way)?0:way==='visible'?1e5:Number(/([\d.]+)px/.exec(css.overflowClipMargin)?.[1])||0;
     traits.set(el,found={strength,position:css.position,top:topLayer(el),
       clips:/^(contents|inline)$/.test(css.display)||!all&&ways.every(way=>way==='visible')?null:ways.map(cut),
       holds:['transform','translate','scale','rotate','perspective','filter','backdropFilter'].some(set)||
         /paint|layout|strict|content/.test(css.contain)||/transform|translate|scale|rotate|perspective|filter/.test(css.willChange)});
   }
   return found;
 }
 // 조작부나 판을 옮기거나 드러내는 애니메이션이 도는 동안에는 다음 프레임도 이어서 본다.
 // 끝이 없는 애니메이션은 화면에 보이는 조작부를 직접 옮길 때만 따라간다. 스크롤에 연결된 애니메이션은 스크롤할 때 그린다.
 const kinds=new Map(),named=new WeakMap();
 function kindOf(name){
   let kind=kinds.get(name);
   if(!kind)kinds.set(name,kind={
     moves:/^(transform|translate|scale|rotate|perspective|cssOffset|offset-?(path|distance|rotate|anchor|position))/i.test(name),
     sizes:/^(zoom|top|right|bottom|left|inset|width|height|block-?size|inline-?size|min|max|margin|padding|border.*width|flex|grid|gap|row-?gap|column|font|line-?height|letter|word|text-?indent|display|--)/i.test(name),
     fades:/^(opacity|visibility|display|filter|clip-?path|mask|overflow|content-?visibility)/i.test(name)});
   return kind;
 }
 let faded=false,moved=false;
 function animating(){
   let again=false,fading=false,moving=false;
   pulsing.clear();
   for(const animation of root.getAnimations({subtree:true})){
     const {effect}=animation,el=effect?.target;
     if(!el||animation.playState!=='running')continue;
     const track=!effect.pseudoElement&&tracks.get(el);
     let names=named.get(animation);
     if(!names)named.set(animation,names=animation.transitionProperty?[animation.transitionProperty]:[...new Set(effect.getKeyframes().flatMap(Object.keys))]);
     const is=what=>!effect.pseudoElement&&names.some(name=>kindOf(name)[what]);
     // 루트가 통째로 떠다니거나 깜박이면 캔버스도 함께 그렇게 된다. 언젠가 끝나는 움직임은 캔버스의 기준을 바꿀 수 있어 끝까지 따라간다.
     const endless=effect.getComputedTiming().endTime===Infinity,own=el===root&&endless;
     const sizes=is('sizes'),moves=sizes||!own&&is('moves'),fades=!own&&is('fades');
     if(!track&&!moves&&!fades)continue;
     let holds=false,shows=false;
     for(const {node,lens,near,strength} of items.values())if(el.contains(lens||node)){holds=true;shows||=!!lens&&near&&strength!==0}
     const timed=animation.timeline===document.timeline;
     if(fades&&holds){if(timed&&endless)pulsing.add(el);else fading=true}
     if(moves&&holds&&!endless)moving=true;
     if(track)track.stale=true;
     if(timed&&(endless ? shows&&(moves||track) : sizes||holds||track))again=true;
   }
   // 끝난 다음 프레임에 한 번 더 읽어야 마지막 값이 남는다. 스크립트로 시작한 움직임은 끝을 알리는 이벤트가 없다.
   const still=moved&&!moving;
   if(fading||faded||still)styled++;
   if(still)for(const track of tracks.values())track.stale=true;
   faded=fading;moved=moving;
   return again;
 }
 function setup() {
   if(!hasCanvas)return;
   try { init() } catch {
     const next=surfaceCanvas.cloneNode(false);
     surfaceCanvas.replaceWith(next);
     surfaceCanvas=next;gl=null;ctx2=next.getContext('2d',{alpha:false});
   }
   listen(surfaceCanvas,'webglcontextlost',event=>{
     event.preventDefault();clearTimeout(warmTimer);warmTimer=0;cancelWave?.();root.dataset.xgRender='solid';request();
   });
   listen(surfaceCanvas,'webglcontextrestored',()=>{gen='';epoch++;init();request()});
 }
 // 두 스타일은 같은 자리에 다른 흐림을 담는다. 원본 사진은 함께 쓰므로 남긴다.
 function swapStyle(){
   clearTimeout(warmTimer);warmTimer=0;
   disperse();raising.length=0;gen='';shown='';
   if(!gl||gl.isContextLost())return;
   dropThemes();
   for(const unit of [PHOTO,SOFT,LIGHT])if(textures[unit]){gl.deleteTexture(textures[unit].id);textures[unit]=null}
   lightKey='';
   equip();
 }
 return {setup,draw,readGeometry,swapStyle,get dewable(){return !!gl&&!refused},get accelerated(){return !!gl},get hasGL(){return !!(gl&&!gl.isContextLost())},
   // 지금 그린 장면을 이전 장면으로 담아 두고, 다음에 그리는 장면부터 물결로 드러낸다. 값이 없으면 전환을 끝낸다.
   keep:()=>snapshot(PREV),ripple(next){wave=next;shown=''},
   dispose(){
     clearTimeout(warmTimer);warmTimer=0;clearTimeout(resting);
     disperse();traits.clear();pulsing.clear();
     dropThemes();
     gl?.getExtension('WEBGL_lose_context')?.loseContext();
     Wallpaper.release();previous=null;surface=null;gl=null;ctx2=null;paper=null;soft=null;radiance=null;backdrop=null;
   }};
})();

const selected='[aria-pressed="true"],[aria-selected="true"],[aria-current]:not([aria-current="false"])';
function move(entry) {
  const {node,drop}=entry;
  const target=[...node.children].find(el=>el.matches(selected)&&el.offsetWidth);
  if(!target){
    entry.slide?.cancel();
    // Writing hidden again would wake the host observer every animation frame.
    if(!drop.hidden)drop.hidden=true;
    entry.last=null;
    return;
  }
  const b=entry.bed.getBoundingClientRect(),box=target.getBoundingClientRect();
  if (!b.width||!b.height)return;
  const kx=entry.bed.offsetWidth/b.width,ky=entry.bed.offsetHeight/b.height;
  const x=(box.left-b.left)*kx,y=(box.top-b.top)*ky,width=box.width*kx,height=box.height*ky;
  const key=[x,y,width,height].map(v=>v.toFixed(1)).join('/');
  if(entry.last===key) {
    if(!enabledMotion())entry.slide?.cancel();
    return;
  }
  const old=drop.getBoundingClientRect();
  const shouldAnimate=entry.last && entry.target!==target && enabledMotion() && old.width && old.height;
  entry.last=key;entry.target=target;
  const dx=(old.left-box.left+(old.width-box.width)*.5)*kx,dy=(old.top-box.top+(old.height-box.height)*.5)*ky;
  const dist=Math.hypot(dx,dy);
  entry.slide?.cancel();
  drop.hidden=false;
  Object.assign(drop.style,{left:x+'px',top:y+'px',width:width+'px',height:height+'px'});
  if(shouldAnimate&&dist>1&&drop.animate) {
    const hor=Math.abs(dx)>Math.abs(dy);
    const frames=Array.from({length:27},(_,i)=>{
      const u=i/26, rest=Math.pow(1-u,3.1)*Math.cos(3.5*u);
      const stretch=Math.min(10,.11*dist)*Math.sin(Math.PI*u)*Math.pow(1-u,.65);
      const a=1+(old.width/box.width-1)*rest+stretch*(hor?1:-.32)/width;
      const b=1+(old.height/box.height-1)*rest+stretch*(hor?-.32:1)/height;
      return {offset:u,transform:'translate('+dx*rest+'px,'+dy*rest+'px) scale('+a+','+b+')'};
    });
    entry.slide=drop.animate(frames,{duration:Math.min(520,340+.65*dist),easing:'linear'});
    entry.slide.onfinish=requestPaint;requestPaint();
  }
}
// 호스트가 바꾸는 disabled와 일시적인 시스템 잠금을 구분한다.
function syncDisabled(entry,restore=false) {
  const {input,watchDisabled}=entry;
  if(watchDisabled.takeRecords().length)entry.disabled=input.disabled;
  const disabled=entry.disabled||(!restore&&(opaque.matches||!hasCanvas||failed));
  if(input.disabled===disabled)return;
  input.disabled=disabled;
  watchDisabled.takeRecords();
}
function register(node) {
  const entry={node,added:[],signature:signature(node),styleDirty:true,
    shaded:node.matches(paneSelector+',[data-xg-tabs]')};
  items.set(node,entry);
  // 끄는 도중에 앱이 복사한 판에는 라이브러리가 잠시 써 둔 표시가 함께 들어 있다.
  if(node.hasAttribute('data-xg-tinted'))merge(node);
  const add=(tag,cls,host=node)=>{
    const el=generated(tag,cls);
    host.append(el);entry.added.push(el);return el;
  };
  if(node.hasAttribute('data-xg-float')){
    const panel=add('span','xg-glass xg-panel');
    // 스크롤되는 글자 위의 Dew 막대는 아래로 지나가는 내용을 비춘다. WebGL은 글자를 읽을 수 없으므로 브라우저의 배경 필터를 쓴다.
    // 화면을 넓게 덮는 창과 시트는 비용이 커서 Prism처럼 자기 캔버스에 그린다.
    entry.live=dew&&!node.matches('dialog,.xg-sheet,[data-xg-layer=frosted]')&&CSS.supports('(backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))');
    if(entry.live)panel.dataset.xgLive='';
    else entry.wash=add('canvas','xg-wash');
    node.prepend(...entry.live?[panel]:[entry.wash,panel]);
  }
  if(node.hasAttribute('data-xg-tabs')){
    entry.bed=add('span','xg-bed');
    entry.lens=entry.drop=add('span','xg-glass xg-lens xg-accent',entry.bed);
    entry.drop.hidden=true;
  }
  if(node.hasAttribute('data-xg-switch'))entry.lens=add('span','xg-glass xg-knob');
  if(node.hasAttribute('data-xg-opacity')){
    const input=node.querySelector('input[type=range]');
    if(input){
      entry.input=input;
      entry.disabled=input.disabled;
      entry.watchDisabled=new MutationObserver(()=>{
        entry.disabled=input.disabled;
        syncDisabled(entry);
      });
      entry.watchDisabled.observe(input,{attributes:true,attributeFilter:['disabled']});
      entry.text=input.getAttribute('aria-valuetext');
      entry.stop=new AbortController();
      add('span','xg-line');entry.lens=add('span','xg-glass xg-thumb');
      bindGlassTouch(input,entry.stop.signal);
    }
  }
  sizeObserver.observe(node);
  return entry;
}
const signature=el=>['pane','float','switch','tabs','opacity'].map(key=>el.getAttribute('data-xg-'+key)??'!').join('|');
function unregister(entry) {
  entry.slide?.cancel();entry.stop?.abort();
  sizeObserver.unobserve(entry.node);
  erase(entry.node,variables);
  for(const child of entry.added)child.remove();
  if(entry.input) {
    syncDisabled(entry,true);entry.watchDisabled.disconnect();
    entry.input.classList.remove('xg-dragging');
    if(entry.text==null)entry.input.removeAttribute('aria-valuetext');
    else entry.input.setAttribute('aria-valuetext',entry.text);
  }
  if(tints.get(entry.node)>=0)merge(entry.node);
  tints.delete(entry.node);
  items.delete(entry.node);
}
function syncOptions() {
  noticed(looks.takeRecords());
  assign(root,'data-xg-theme',isLight()?'light':'dark');
  assign(root,'data-xg-background',Wallpaper.hasImage?'photo':'paint');
  if(!enabledMotion())cancelWave?.();
  assign(root,'data-xg-motion',enabledMotion()?'on':'off');
  assign(root,'data-xg-contrast',state.contrast?'more':'normal');
  opacity(state.opacity,state.contrast);
  const percent=state.opacity+'%';
  for (const entry of items.values()) {
    const {input}=entry;
    if (!input)continue;
    if(input.valueAsNumber!==state.opacity)input.valueAsNumber=state.opacity;
    assign(input,'aria-valuetext',percent);
    syncDisabled(entry);
  }
  for(const out of root.querySelectorAll('[data-xg-output]'))if(out.textContent!==percent)out.textContent=percent;
  // 라이브러리가 스스로 바꾼 속성은 앱의 변경으로 세지 않는다.
  looks.takeRecords();
}
const topLayer=el=>[':modal',':popover-open'].some(name=>{try{return el.matches(name)}catch{return false}});
function layout() {
  layoutNeeded=false;
  for(const [node,entry] of items){
    if(!root.contains(node)||signature(node)!==entry.signature||
       entry.added.some(n=>!node.contains(n))||(node.hasAttribute('data-xg-opacity')&&node.querySelector('input[type=range]')!==(entry.input||null)))
      unregister(entry);
    else {entry.styleDirty=true;entry.isPane=undefined;}
  }
  for(const node of root.querySelectorAll(query)){
    const entry=items.get(node)||register(node);
    entry.styleDirty=true;entry.isPane=undefined;
    if(entry.drop)move(entry);
  }
  // 가장 바깥의 판이 떠 있는 판이면 그 안의 렌즈는 그 판의 캔버스에 그린다.
  for(const entry of items.values())if(entry.lens){
    let top=null;
    for(let el=entry.node;el&&el!==root;el=el.parentElement)if(el.matches(paneSelector))top=el;
    const host=items.get(entry.glass=top);
    entry.host=host?.wash?host:null;
  }
  syncOptions();
  if(hasCanvas)syncPanes();
}
function frame(force,geom){
  if(dead)return;
  // 그리기 전에 생긴 요청은 이 프레임이 함께 처리한다.
  cancelAnimationFrame(scheduled);scheduled=-1;
  try{
    noticed(looks.takeRecords());
    if(layoutNeeded&&!geom)layout();else palette();
  }finally{scheduled=0}
  if(force!==true)shownOnce=true;
  try {
    renderer.draw(force===true,geom);
    if(failed){failed=false;syncOptions()}
  } catch(error) {
    if(dead)return;
    root.dataset.xgRender='solid';
    const first=!failed;
    if(first){failed=true;syncOptions()}
    // 같은 그림을 다시 그려도 실패한다. 무언가 바뀔 때까지 기다린다. 앱이 이 이벤트에서 배경을 바꾸면 다시 그린다.
    cancelAnimationFrame(scheduled);scheduled=0;
    if(first)root.dispatchEvent(new CustomEvent('xg-error',{detail:error}));
  }
  // 막대를 덧그리다 실패해도 유리는 그대로 둔다. 전환을 시작하는 클릭에서는 막대를 이어지는 프레임에 맡긴다.
  // 테마를 바꾼 직후에 재면 브라우저가 페이지 전체의 스타일을 그 자리에서 다시 계산한다.
  if(renderer.accelerated&&!failed&&!geom)try{paintTracks()}catch(error){reportError(error)}
  looks.takeRecords();
  drawnAt=document.timeline.currentTime;
}
let failed=false,drawnAt;
function request(layoutChange=false) {
  if(dead)return;
  if(layoutChange===true)layoutNeeded=true;
  // 이번 화면을 이미 그렸으면 앱이 그사이 등록한 콜백 뒤로 다시 선다. 앱이 프레임마다 조작부를 옮기면 옮긴 뒤에 재고,
  // 앱이 프레임마다 render()를 부르면 두 번 그리지 않는다.
  if(scheduled>0&&document.timeline.currentTime===drawnAt){cancelAnimationFrame(scheduled);scheduled=0}
  if(!scheduled)scheduled=requestAnimationFrame(frame);
}
function refresh(){styled++;requestPaint();request(true)}
function invalidate(){revision++;request()}
// 스타일을 바꾸면서 불투명도를 주지 않으면 그 스타일에서 마지막으로 쓰던 값을 쓴다. 스타일이 바뀌었는지 돌려준다.
function apply(patch){
  const {style,opacity}=state;
  opacities[style]=opacity;
  state=options(patch.style&&patch.style!==style?{...state,opacity:opacities[patch.style]??opacity}:state,patch);
  if('background' in patch)revision++;
  return restyle();
}
// 스타일마다 조작부에 붙이는 요소가 다르다. 모두 떼었다가 다시 붙이면 처음부터 그 스타일로 연 화면과 같아진다.
function restyle(){
  const next=state.style==='dew'&&renderer.dewable,changed=next!==dew;
  if(changed){
    dew=next;layoutNeeded=true;
    settle();
    for(const entry of [...items.values()])unregister(entry);
    renderer.swapStyle();
  }
  assign(root,'data-xg-style',dew?'dew':'prism');
  return changed;
}
function update(patch={}) {
  if(dead)throw new Error('GlassomUI was destroyed');
  cancelWave?.();
  if('local' in patch&&!!patch.local!==local)throw new Error('Remount when changing local mode');
  const swapped=apply(patch);
  syncOptions();
  // 새로 붙인 슬라이더의 값도 돌아가기 전에 맞춘다.
  if(swapped)layout();
  request(true);
}
const sizeObserver=new ResizeObserver(refresh);
const changes=new MutationObserver(list=>{
  if(list.some(m=>m.type==='attributes' ? !m.target.hasAttribute('data-xg-own') :
    [...m.addedNodes,...m.removedNodes].some(
      n=>n.nodeType===1&&!n.matches('[data-xg-own],.xg-field,svg[aria-hidden]'))))refresh();
  else if(follows())request(); // 글자만 바뀌어도 아래의 조작부는 밀릴 수 있다.
});
// 조작부의 렌즈는 렌더러가 그리므로 앱의 CSS가 조작부를 옮기거나 바꾸는 순간을 알아야 한다.
// 달라진 것이 없으면 그리지 않는다. 정지한 화면에서는 아무것도 요청하지 않는다.
let styled=0,scrolled=false;
function follows(){return renderer.accelerated&&(adjusting||[...items.values()].some(({lens})=>lens))}
function wake(event){
  // 불투명도를 끄는 입력은 아래의 input 처리기가 맡는다.
  if(follows()&&!(/^(input|change)$/.test(event?.type)&&event.target.closest('[data-xg-opacity]'))){styled++;requestPaint()}
}
function noticed(list){
  // 끄는 동안 앱이 style을 통째로 바꾸면 써 둔 값도 지워진다. 이번 화면이 나오기 전에 다시 쓴다.
  if(adjusting&&list.some(({target,attributeName})=>attributeName==='style'&&items.has(target))){palette();looks.takeRecords()}
  if(list.some(({target})=>!target.hasAttribute('data-xg-own')&&!target.ownerSVGElement))wake();
}
const looks=new MutationObserver(noticed);
function destroy() {
  if(dead)return;
  dead=true;controller.abort();cancelWave?.();
  changes.disconnect();looks.disconnect();sizeObserver.disconnect();watcher.disconnect();
  for(const el of mounted) panes.get(el)?.destroy();
  mounted.clear();
  for(const item of items.values())unregister(item);
  cancelAnimationFrame(scheduled);cancelAnimationFrame(requested);settle();release();
  renderer.dispose();surfaceCanvas.remove();
  for(const name of ['Root','Style','Motion','Theme','Background','Tone','Engine','Render','Contrast',''])delete root.dataset['xg'+name];
  for(const [name,value,priority] of properties){
    if(value)root.style.setProperty(name,value,priority);else root.style.removeProperty(name);
  }
  instances.delete(root);
}
function present(geom){
  if(dead)return;
  styled++;requestPaint();
  if(!geom)layoutNeeded=true;
  frame(true,geom);
  if(scheduled)queueMicrotask(request);
}
function render(){present()}
// Exact cubic-bezier(.16, .58, .26, 1) evaluator for zero-readback GPU ripple transitions.
function easeRipple(u){
  if(u<=0)return 0;if(u>=1)return 1;
  let t=u;
  for(let i=0;i<5;i++){
    const mt=1-t;
    const x=3*mt*mt*t*.16+3*mt*t*t*.26+t*t*t;
    const dx=3*mt*mt*.16+6*mt*t*(.26-.16)+3*t*t*(1-.26);
    if(Math.abs(dx)<1e-5)break;
    t=clamp(t-(x-u)/dx,0,1);
  }
  const mt=1-t;
  return 3*mt*mt*t*.58+3*mt*t*t+t*t*t;
}
// 클릭한 곳부터 새 바탕이 드러난다. 문자열과 입력 요소는 한 번도 복제하지 않는다.
let cancelWave;
function transition(patch,from) {
  cancelWave?.();
  if(dead||!enabledMotion()||patch.motion===false||root.dataset.xgRender!=='lens'||!surfaceCanvas.animate||!surfaceCanvas.offsetWidth){
    update(patch);render();return;
  }
  // Read ALL layout geometry BEFORE mutating data-xg-theme to avoid forced synchronous style recalc.
  const geom=items.size&&!layoutNeeded?renderer.readGeometry():null;
  const r=geom?geom.origin:surfaceCanvas.getBoundingClientRect();
  const anchor=from?.getBoundingClientRect?.()||r;
  const x=(from?.clientX??(anchor.left+anchor.width/2))-r.left;
  const y=(from?.clientY??(anchor.top+anchor.height/2))-r.top;
  const extent=Math.ceil(Math.hypot(Math.max(x,r.width-x),Math.max(y,r.height-y)))+2;
  const before=root.dataset.xgTheme;
  // Pure-WebGL GPU-to-GPU ripple transition: eliminates 2x synchronous 2D drawImage(webgl) stalls.
  if(renderer.hasGL){
    // 표시가 끝난 캔버스는 비어 있을 수 있다. 지금 장면을 다시 그려 담아 둔다.
    present(geom);
    if(!renderer.keep()){update(patch);render();return}
    // 스타일이 바뀌면 조작부를 다시 붙이므로 미리 잰 좌표를 쓸 수 없다.
    const swapped=apply(patch);
    syncOptions();
    const marker=generated('span','xg-previous');
    marker.style.display='none';
    surfaceCanvas.before(marker);
    const stop=()=>{
      if(cancelWave!==stop)return;
      cancelWave=null;renderer.ripple(null);marker.remove();request();
    };
    cancelWave=stop;
    // 클릭한 순간의 첫 장면까지 이 자리에서 그린다. 새 배경을 준비하는 시간은 전환에서 빼지 않는다.
    const ring={x,y,extent,blend:before!==root.dataset.xgTheme?.61:0,start:Infinity,end:stop};
    renderer.ripple(ring);
    present(swapped?null:geom);
    ring.start=performance.now();
    if(root.dataset.xgRender!=='lens'||!enabledMotion())stop();
    return;
  }
  const ghost=generated('canvas','xg-surface xg-previous');
  ghost.width=surfaceCanvas.width;ghost.height=surfaceCanvas.height;
  const g=ghost.getContext('2d',{alpha:false});
  if(!g){update(patch);render();return}
  g.drawImage(surfaceCanvas,0,0);
  update(patch);render();
  if(root.dataset.xgRender!=='lens'||!enabledMotion())return;
  if(before!==root.dataset.xgTheme){
    // 바뀐 글자가 전환 중에도 읽히도록 두 바탕을 먼저 섞어 둔다.
    g.globalAlpha=.61;g.drawImage(surfaceCanvas,0,0);
  }
  surfaceCanvas.before(ghost);
  const circle=n=>'circle('+n+'px at '+x+'px '+y+'px)';
  const wave=surfaceCanvas.animate([{clipPath:circle(0)},{clipPath:circle(extent)}],
    {duration:660,easing:'cubic-bezier(.16,.58,.26,1)'});
  const stop=()=>{
    if(cancelWave!==stop)return;
    cancelWave=null;wave.cancel();ghost.remove();
  };
  cancelWave=stop;
  wave.finished.then(stop,stop);
}
const api=Object.freeze({refresh,invalidate,update,transition,render,destroy,
  get style(){return dew?'dew':'prism'},get opacity(){return state.opacity},get engine(){return root.dataset.xgEngine},
  get motion(){return enabledMotion()}});
instances.set(root,api);
try {
  renderer.setup();restyle();
  sizeObserver.observe(root);sizeObserver.observe(surfaceCanvas);
  changes.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,
    attributeFilter:['aria-checked','aria-current','aria-pressed','aria-selected','hidden','open',
      'data-xg-pane','data-xg-float','data-xg-tabs','data-xg-opacity','data-xg-switch']});
  for(const media of [scheme,opaque,reduce])listen(media,'change',refresh);
  listen(global,'resize',()=>{cancelWave?.();refresh()});
  listen(global,'scroll',()=>{cancelWave?.();scrolled=true;request()},{capture:true,passive:true});
  if(renderer.accelerated){
    for(const name of ['pointerover','pointerout','pointerdown','pointerup','pointercancel','focusin','focusout','click','input','change',
      'transitionrun','transitionend','transitioncancel','animationstart','animationend','animationcancel'])listen(root,name,wake,{passive:true});
    for(const name of ['load','toggle'])listen(root,name,wake,{capture:true});
    if(document.fonts)listen(document.fonts,'loadingdone',wake);
    looks.observe(root,{subtree:true,attributes:true});
    // 바깥의 테마 클래스나 변수도 안쪽의 조작부를 옮기거나 바꿀 수 있다.
    for(let up=root;up=up.parentElement||up.getRootNode().host;)looks.observe(up,{attributes:true});
  }
  // 끌기 시작한 화면에서 레이어를 나누면 그 화면이 늦는다. 손잡이를 누를 때 미리 나눠 둔다.
  listen(root,'pointerdown',({target})=>{
    if(renderer.accelerated&&root.dataset.xgRender==='lens'&&target.matches?.('[data-xg-opacity] > input[type=range]:enabled')){hold();request()}
  },{passive:true});
  listen(root,'input',event=>{
    const input=event.target;
    if(!input.matches?.('[data-xg-opacity] > input[type=range]') || input.disabled)return;
    cancelWave?.();
    state.opacity=clamp(Math.round(input.valueAsNumber),0,100);
    syncOptions();request();
  });
  document.fonts?.ready.then(refresh);
  frame();
} catch(error) {destroy();throw error}
return api;
}
global.GlassomUI=Object.freeze({mount,version:'4.0.0'});
})(window);

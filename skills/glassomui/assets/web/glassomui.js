/** GlassomUI 3.1 | 실제 배경, 굴절 유리, 전경을 별도 레이어에서 합성한다.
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
  let state=options({opacity:50,theme:'auto',background:'azure',motion:true,contrast:false},config);
  const controller=new AbortController(), {signal}=controller;
  const listen=(el,name,fn,opts={})=>el.addEventListener(name,fn,{...opts,signal});
  const scheme=matchMedia('(prefers-color-scheme: light)');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const enabledMotion=()=>state.motion && !reduce.matches;
  const local=!!config.local;
  const properties=['--xg-frost','--xg-veil','--xg-legibility'].map(k=>[k,root.style.getPropertyValue(k),root.style.getPropertyPriority(k)]);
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
  let level,haze = '4px';
  function maskMatrix(power) {
    return '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 ' + power + ' 0 0';
  }
  function opacity(el, percent, contrast = false) {
    if (!Number.isFinite(percent)) throw new TypeError('Use a percentage from 0 to 100');
    const a = clamp(percent, 0, 100) / 100;
    const next = dispersion && !contrast ? .5 * (1 - a * a) : 0;
    if (next !== spectralPower) {
      spectralPower = next;
      const values=maskMatrix(next);
      for (const data of distortions.values()) for(const mask of data.masks||[])mask.setAttribute('values',values);
    }
    if(level!==a){
      level=a;
      haze=(4.65 * smooth(clamp(a / .62, 0, 1))).toFixed(3) + 'px';
      root.style.setProperty('--xg-veil',String(a));
      root.style.setProperty('--xg-frost',haze);
    }
    requestPaint();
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
  function retain(key, width, height, radius, cap, accent, flat, knob, kind) {
    if (distortions.has(key)) {
      const cached = distortions.get(key);
      cached.refs++;
      return cached;
    }
    const {url, split, scale, map, rim} = vectors(width, height, radius, cap, accent, flat, knob, native);
    const data = {key, split, scale, rim, refs:1, masks:[]};
    if(!native)data.map=map;
    else {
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
    let ref;
    function refresh() {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h || opaque.matches) {
        clearPane(el);
        drop(ref); ref = null;
        return;
      }
      // 떠 있는 판은 광선, 유백색, 반사까지 렌더러가 한 번에 그린다.
      if (kind && !el.parentElement.parentElement?.closest(paneSelector)) { el.setAttribute('data-xg-optics', ''); return; }
      const cap = el.classList.contains('xg-lens');
      const style = getComputedStyle(el);
      const px = corner => parseFloat(corner) * (corner.endsWith('%') ? Math.min(w,h) / 100 : 1);
      const top = px(style.borderTopLeftRadius), bottom = px(style.borderBottomLeftRadius);
      const flat = !top ? 'top' : !bottom ? 'bottom' : '';
      const r = Math.min(Math.max(top,bottom,1), w / 2, h / 2);
      const knob = el.parentElement.matches('[data-xg-opacity],[data-xg-switch]');
      const accent = knob || el.classList.contains('xg-accent');
      const key = shapeKey(w,h,r,cap,accent,flat,knob,kind);
      if (ref && ref.key === key) return;
      const prev = ref;
      ref = retain(key, w, h, r, cap, accent, flat, knob, kind);
      if(native&&!kind)el.style.setProperty('--xg-warp','url(#'+ref.id+')');
      reflect(el,ref.rim);
      el.setAttribute('data-xg-optics', '');
      drop(prev);
    }
    const fallback=el.classList.contains('xg-lens') ? (native ? null : paintedLens(el)) : paintedTrack(el);
    const api = {get field(){return ref}, refresh, destroy() {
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
    if(list.some(({target})=>target.matches('.xg-panel')))request();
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
    requestPaint();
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

  const tracks = new Set();
  let requested = 0;
  function requestPaint() {
    if (!dead && tracks.size && !requested) requested = requestAnimationFrame(paintTracks);
  }
  function paintTracks() {
    requested = 0;
    for (const track of tracks) track.paint();
  }
  // CSS 배경 변위를 지원하지 않아도 이미 그린 부모 유리에서 작은 선택 영역만 다시 읽는다.
  // 움직임, 스크롤, 배경 변경이 없을 때에는 새 프레임도 화면 복사도 요청하지 않는다.
  let frameKey;
  function paintSelections(key) {
    if(native)return;
    frameKey=key;
    for(const track of tracks)if(track.lens)track.paint();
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
    const api={lens:true,paint,destroy(){tracks.delete(api);canvas.remove()}};
    tracks.add(api);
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
      for (let i = 0; i < 10; i++) {
        const k = (lo + hi) / 2;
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
      ctx.beginPath();
      for (let side = 0; side < 2; side++) {
        const v = side ? cap : -cap;
        point(side ? b : a,v);
        for (let i = 0; i <= to-from; i++) point(side ? to-i : from+i,v);
        for (let i = 0; i <= 20; i++) {
          const t = Math.PI * (i / 20 + side - .5);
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
    if(!slider&&(native||!box.matches('[data-xg-switch]')))return;
    const canvas = document.createElement('canvas');
    canvas.className = slider ? 'xg-field xg-curve' : 'xg-field';
    canvas.setAttribute('aria-hidden','true');
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const switching = box.matches('[data-xg-switch]');
    const input = box.querySelector('input');
    let key = '';
    function paint() {
      const field = panes.get(el)?.field;
      if (!field || !box.offsetWidth || !el.offsetWidth) {
        box.classList.remove('xg-painted'); canvas.remove(); key = ''; return;
      }
      const rect = box.getBoundingClientRect(), knob = el.getBoundingClientRect();
      const w = box.clientWidth, h = box.clientHeight;
      const left = (knob.left - rect.left) * w / rect.width;
      const top = (knob.top - rect.top) * h / rect.height;
      const kw = knob.width * w / rect.width, kh = knob.height * h / rect.height;
      const on = box.getAttribute('aria-checked') === 'true';
      const value = input?.valueAsNumber;
      const track = input && box.querySelector('.xg-line');
      const style = track && getComputedStyle(track);
      if (slider && !track) return;
      const line = track?.getBoundingClientRect();
      const sigma=parseFloat(getComputedStyle(el).getPropertyValue('--xg-frost'))||0;
      const id = [w,h,left,top,kw,kh,on,value,style?.backgroundColor,style?.color,line?.width,line?.height,sigma,spectralPower,field?.key].join('/');
      if (el.getAnimations().some(a => a.playState === 'running')) requestPaint();
      if (key === id) return;
      key = id;
      if (!canvas.isConnected) box.insertBefore(canvas,el);
      box.classList.toggle('xg-painted',!native||slider);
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
        refractedTrack(ctx,left+kw/2,top+kh/2,kw,kh,(line.left-rect.left)*w/rect.width,
          line.width*w/rect.width,line.height*h/rect.height,value,style);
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
        const width = 49, start=(w-width)/2;
        fill(start,width,22,on?'#1686da':'#8291a5');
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
    const api = {paint, destroy() {
      tracks.delete(api); resize.disconnect(); changes.disconnect(); box.removeEventListener('transitionrun',requestPaint);
      box.classList.remove('xg-painted'); canvas.remove();
    }};
    tracks.add(api);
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
      const target=level<=64 ? level : 64+34*(1-Math.exp((64-level)/53));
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
  function draw(ctx,width,height,light,captureLight) {
    original(ctx,width,height,light);
    if(!isPhoto(state.background))return;
    captureLight?.(ctx.canvas);
    const shade=ctx.createLinearGradient(0,0,0,Math.min(height*.4,190));
    shade.addColorStop(.32,light?'#f2f6ff84':'#05132771');
    shade.addColorStop(1,light?'#f2f6ff52':'#0611243d');
    ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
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
    draw(g,w,h,light,dispersion?src=>{radiance=copyOf(diffuse(src,w,h,4.65,true))}:null);
    if(balance&&!light){
      backdrop=copyOf(surface);
      balancePhoto(g,w,h,false);
      g.globalAlpha=.16;g.drawImage(backdrop,0,0,w,h);g.globalAlpha=1;
    }
    return {surface,soft:copyOf(diffuse(surface,w,h,4.65,!!dispersion)),backdrop,radiance};
  }
  const release=()=>{passX.width=passX.height=1};
  return {scene,original,release,get hasImage(){return isPhoto(state.background)}};
})();

const renderer=(()=>{
// The optical field of a slab extends beyond its corner radius. Only this
// inset is guaranteed to be flat in both the old and new scroll positions.
function prismBand(width,height,r) {
  const short=Math.min(width,height)*.5;
  if(short<125)return short;
  const reach=r<.84*short?Math.min(76,1.38*Math.min(72,.67*short+.21*r)):0;
  return Math.max(Math.min(.98*r,48),reach,Math.min(28,short));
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
  const small=Math.min(w,h)/2;
  const slab=1-ramp(.39,.84,r/small);
  const R=Math.min(72,.67*small+.21*r);
  return {w:w*.5,h:h*.5,r,view,slab,R,
    disk:ramp(.81,1,r/small)*(1-ramp(.02,.84,Math.abs(w-h)/(2*small))),
    depth:Math.max(.5,Math.min(34,.94*r)*(1-slab)+R*.706*slab)};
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
// Same three surfaces as prismRay in the fragment shader. No per-pixel
// allocation, no dependence on the number of frames or the order of panes.
function tracePane(out,field,b,a,nx,ny,d) {
  const {w,h,r,slab,disk,R,view}=field,vx=view.x,vy=view.y;
  const x=Math.max(-1,Math.min(1,b/w)),y=Math.max(-1,Math.min(1,a/h));
  const halfShort=Math.min(w,h);
  const dome=(1-ramp(95,125,halfShort))*.04*Math.max(0,1-(x*x+y*y));
  let dx=0,dy=0,slope=0,bend=0;
  if(slab<1){
    const bevel=Math.max(.5,Math.min(.98*r,48));
    const f=Math.max(0,Math.min(1,1-d/bevel));
    const off=meniscusOffset(f,bevel,1.75,1.70,.72);
    const z=nx*y-ny*x,diag=2*nx*ny;
    dx=nx*off+b*dome;dy=ny*off+a*dome;
    slope=f;bend=ramp(0,1,1.38*z*z+diag*diag);
    if(disk>0){
      const qb=Math.max(.5,Math.min(.96*r,48));
      const q=Math.max(0,Math.min(1,1-d/qb));
      const size=-meniscusOffset(q,qb,1.65,1.45,.74);
      const skew=nx*vy-ny*vx;
      const sweep=.05*skew*q;
      const factor=size/Math.sqrt(1+sweep*sweep);
      dx+=((nx-ny*sweep)*factor-dx)*disk;
      dy+=((ny+nx*sweep)*factor-dy)*disk;
      slope+=(q-slope)*disk;bend+=(1-bend)*disk;
    }
  }
  if(slab>0){
    const ex=Math.max(0,w-Math.abs(b)),ey=Math.max(0,h-Math.abs(a));
    const ax=Math.max(.5,Math.min(w*.945,R)),ay=Math.max(.5,Math.min(h*.945,R));
    const u=1-ex/ax,v=1-ey/ay;
    const rx=.5*(u+Math.sqrt(u*u+.034)),ry=.5*(v+Math.sqrt(v*v+.034));
    const length=Math.max(.0001,Math.sqrt(rx*rx+ry*ry));
    const mx=Math.sign(b)*ramp(0,.175,Math.abs(x))*rx/length;
    const my=Math.sign(a)*ramp(0,.175,Math.abs(y))*ry/length;
    const curve=2*Math.abs(mx*my),near=Math.min(ex,ey);
    const face=near+(d-near)*ramp(0,1,curve);
    const dist=face+(Math.max(0,(1-length)*R)-face)*.48*(1-ramp(.55,1.06,length));
    const bevel=Math.max(.5,Math.min(62,R*.884));
    const f=Math.max(0,Math.min(1,1-dist/bevel));
    const off=meniscusOffset(f,bevel,1.75,1.75,.72);
    const moveX=mx*off+b*dome,moveY=my*off+a*dome;
    dx+=(moveX-dx)*slab;dy+=(moveY-dy)*slab;
    slope+=(f-slope)*slab;bend+=(Math.min(1,curve+.58*mx*mx+.166*Math.abs(x))-bend)*slab;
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
 const mid=[0,0,0],red=[0,0,0],blue=[0,0,0],mirror=[0,0,0],glow=[0,0,0],halo=[0,0,0];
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
  function transmit(rgb,opt,radius,d,ratio,power,x,y,u,v,rimW,view){
   const len=Math.sqrt(opt.x*opt.x+opt.y*opt.y),denom=Math.max(.0001,len);
   const ax=opt.x/denom,ay=opt.y/denom,along=v*ax-u*ay;
   const dispW=rimW*1.35;
   const span=Math.min(5.2,len*(.14+.004*rimW)+.38*opt.slope)*ratio;
   const dx=(ax-.36*along*ay)*span,dy=(ay+.36*along*ax)*span;
   const sx=x-opt.x*ratio,sy=y-opt.y*ratio;
   sample(sharp,mid,sx,sy);
   const path=Math.min(radius*.92,40)*(.30+opt.slope*opt.slope*(.52+.38*opt.turn))*ratio;
   const ex=x+(ax-ay*along*.18)*path,ey=y+(ay+ax*along*.18)*path;
   const base=luma(mid);
   sample(environment,mirror,ex,ey);
   const focus=ramp(.016,.32,Math.abs(luma(mirror)-base));
   const reach=dispW+6*focus;
   spectrum(glow,sharp,sx,sy,dx*.91,dy*.91,1.073/.91);
   const gain=power*.5*(1-ramp(.35,reach,d))*(.88+.22*opt.turn)*(1+.15*(rimW/18));
   rgb[0]+=glow[0]*gain;rgb[2]+=glow[2]*gain;
   if(d>=reach)return 0;
   const scale=.62+.72*opt.slope,shift=1.85*opt.slope*ratio;
   const baseMid=[mid[0],mid[1],mid[2]];
   for(let c=0;c<3;c++){const e=mirror[c];glow[c]+=mid[c];mid[c]=e;}
   spectrum(mirror,environment,ex,ey,ay*shift-dx*scale,-ax*shift-dy*scale,1);
   // Polar-arc fiber-optic rim-wrap: ensure inward curve hugs circle, pill ends and rect corners.
   const wrapCurve=ramp(.04,.85,opt.turn);
   const lipFade=1-ramp(14,28,d);
   const wrapEnv=Math.exp(-d/Math.max(4.6,rimW*.84))*lipFade;
   const diagLit=Math.min(1,Math.abs(ax*view.lx+ay*view.ly))**1.8;
   const rC=Math.max(18,radius)*ratio;
   const maxArc=Math.min(84*ratio,(.40+.82*wrapCurve)*rC);
   const outSign=(ax*(u)+ay*(v))<0?-1:1;
   const oX=ax*outSign,oY=ay*outSign;
   const tx=-oY,ty=oX;
   const th1=maxArc*.34/rC,th2=maxArc*.68/rC,th3=maxArc/rC;
   const s1=Math.sin(th1)*rC,c1=(1-Math.cos(th1))*wrapCurve*rC;
   const s2=Math.sin(th2)*rC,c2=(1-Math.cos(th2))*wrapCurve*rC;
   const s3=Math.sin(th3)*rC,c3=(1-Math.cos(th3))*wrapCurve*rC;
   const p1=[0,0,0],p2=[0,0,0],p3=[0,0,0],p4=[0,0,0],p5=[0,0,0],p6=[0,0,0];
   sample(environment,p1,x+tx*s1-oX*c1,y+ty*s1-oY*c1);
   sample(environment,p2,x-tx*s1-oX*c1,y-ty*s1-oY*c1);
   sample(environment,p3,x+tx*s2-oX*c2,y+ty*s2-oY*c2);
   sample(environment,p4,x-tx*s2-oX*c2,y-ty*s2-oY*c2);
   sample(environment,p5,x+tx*s3-oX*c3,y+ty*s3-oY*c3);
   sample(environment,p6,x-tx*s3-oX*c3,y-ty*s3-oY*c3);
   const wL=[0,0,0],wR=[0,0,0],wrapCol=[0,0,0],wrapSat=[0,0,0];
   for(let c=0;c<3;c++){
     wL[c]=.45*p1[c]+.35*p3[c]+.20*p5[c];
     wR[c]=.45*p2[c]+.35*p4[c]+.20*p6[c];
   }
   const cL=Math.max(wL[0],wL[1],wL[2])-Math.min(wL[0],wL[1],wL[2])+luma(wL)*.35;
   const cR=Math.max(wR[0],wR[1],wR[2])-Math.min(wR[0],wR[1],wR[2])+luma(wR)*.35;
   const sideW=(cL+.08)/(cL+cR+.16);
   for(let c=0;c<3;c++)wrapCol[c]=wR[c]+(wL[c]-wR[c])*sideW;
   const wLum=luma(wrapCol);
   let wDiff=0;
   for(let c=0;c<3;c++){
     wrapSat[c]=Math.max(0,Math.min(1,wLum+(wrapCol[c]-wLum)*1.38));
     wDiff=Math.max(wDiff,Math.abs(wrapSat[c]-baseMid[c]));
   }
   const wrapFocus=ramp(.015,.22,wDiff);
   const rimLift=(.18+.26*diagLit)*wrapEnv*wrapFocus;
   const wrapAmt=power*wrapEnv*(.46+.40*wrapCurve)*wrapFocus;
   const coat=peak((d-2.2)/Math.max(6,reach*.82))*(.20+.34*opt.turn)*focus*power;
   const at=4*(Math.min(H-1,Math.max(0,y))*W+Math.min(W-1,Math.max(0,x)));
   const flare=power*peak((d-2.8)/Math.max(5.5,reach*.72))*.32*focus*(.78+.42*opt.turn);
   for(let c=0;c<3;c++){
     const env=mid[c]+.48*power*mirror[c];
     const wrapped=Math.max(0,Math.min(1,wrapSat[c]+rimLift*(.45+.55*wrapSat[c])));
     rgb[c]+=coat*(env-rgb[c]);
     rgb[c]+=wrapAmt*(wrapped-rgb[c]);
     halo[c]=flare*Math.max(0,.54*env+.74*glow[c]-.38*sharp[at+c]/255);
   }
   return power*focus*(.26+.30*opt.turn);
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
   const view=incidence(r.width,r.height,radius,2*(dst?dst.x*ratio:cx)/W-1,2*(dst?dst.y*ratio:cy)/H-1);
   const output=dst?dst.image.data:pix,alpha=dst?.rail?0:veil,shade=dst&&!dst.rail?dst.tint[3]:0;
   const field=paneField(r.width,r.height,radius,view);
   const edgeX=wide*.5-rad,edgeY=tall*.5-rad,opt={};
   const mist=ramp(0,.62,veil),milk=[251,251,254],rgb=[0,0,0],soft=[0,0,0];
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
       if(scene!==sharp&&opt.slope>.16){
         sample(scene,soft,sx,sy);
         const intensity=.65*ramp(.16,.88,opt.slope);
         for(let c=0;c<3;c++)rgb[c]+=intensity*(soft[c]-rgb[c]);
       }
       const rLen=Math.hypot(opt.x,opt.y),dirX=rLen>.001?opt.x/rLen:nx,dirY=rLen>.001?opt.y/rLen:ny;
       const diagLit=Math.min(1,Math.abs(dirX*view.lx+dirY*view.ly))**1.8;
       const rimShape=.55+.45*opt.turn;
       const rimW=5.5+14*Math.min(1,rimShape*(.35+.65*diagLit));
       const reach=rimW*1.35+6;
       const finish=power&&d<reach?transmit(rgb,opt,radius,d,ratio,power,x,y,u,v,rimW,view):0;
       let cut=0,shine=0;
       if(d<28){
         const spec=Math.min(1,Math.abs(nx*view.lx+ny*view.ly+(v*nx-u*ny)*.28))**7;
         const lipFade=1-ramp(14,28,d);
         const lipBand=Math.exp(-d/Math.max(2.5,rimW*.48))*lipFade,lipSoft=Math.exp(-d/Math.max(4.5,rimW))*lipFade;
         const contact=(d-1.25)/Math.max(.62/ratio,.92),line=(d-.58)/Math.max(.62/ratio,.68);
         const beam=Math.min(1,.14+.22*Math.max(0,-ny)+.56*spec+finish);
         const thick=(d-2.6)/(1.6+.12*rimW);
         cut=(.065+.10*Math.max(0,ny))*Math.exp(-contact*contact)+.075*Math.exp(-thick*thick);
         shine=Math.min(1,.92*Math.exp(-line*line)*beam+(.08+.28*diagLit)*lipBand+(.02+.08*diagLit)*lipSoft);
       }
       const coverage=ramp(-.86,.86,edge);
       for(let c=0;c<3;c++){
         const light=power&&d<reach?halo[c]:0;
         const coat=255*rgb[c]*(1-alpha)+milk[c]*alpha;
         const channel=((shade?coat+(255*dst.tint[c]-coat)*shade:coat)+255*light)*(1-cut);
         output[dest+c]+=coverage*(channel*(1-shine)+255*shine-output[dest+c]);
       }
     }
   }
 }
 return {frame,tile,panel,restore,paint:(ctx,x=0,width=W,height=H)=>ctx.putImageData(out,-x,0,x,0,width,height)};
})();

// 배경은 화면에 고정되어 있다. 이전과 현재 위치 모두 유리의 평평한
// 중앙인 화소는 스크롤해도 같다. 양옆은 광선의 접선 방향이 달라져
// 긴 카드 한가운데에서도 매 프레임 다시 계산한다.
function damage(before,after,w,h,sx,sy,spoiled=[]){
 const old=new Map(before.map(p=>[p.el,p])),areas=[...spoiled];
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

 let surface,soft,backdrop,radiance;
 let w=1,h=1,res=1,gl=null,base,loc,gen='',ctx2;
 let previous,texel=1;
 const vert=`#version 300 es
 flat out vec2 view,lightDir;
 uniform vec4 rect;
 uniform vec2 size;
 uniform vec4 frame;
 uniform float radius,pixel,inset,dock;
 void main(){
   // 열 꼭짓점으로 바깥 사각형과 안쪽 사각형을 잇는다. 평면과 곡면이
   // 만나는 위치를 공유하므로 소수 배율에서도 중복이나 빈 줄이 생기지 않는다.
   bool ring=radius>0. && inset>0.;
   int i=gl_VertexID;
   int corner=ring ? (i/2)%4 : i;
   vec2 unit=vec2((ring ? corner==1 || corner==2 : corner%2==1) ? 1. : 0.,
                  corner>=2 ? 1. : 0.);
   float pad=radius>0. && (!ring || i%2==0) ? -pixel : inset;
   vec2 px=rect.xy+unit*rect.zw+(1.-2.*unit)*pad;
   // 판 안에서 변하지 않는 값은 모서리에서만 계산한다.
   view=(2.*rect.xy+rect.zw)/size-1.;
   view*=inversesqrt(1.+dot(view,view));
   float angle=dot(view,vec2(.32,-.18));
   lightDir=vec2(.56-.83*angle,.83+.56*angle)*inversesqrt(1.+angle*angle);
   gl_Position=vec4((px-frame.xy)/frame.zw*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 // 평면은 광선 셰이더와 분리해 모바일 GPU에서도 큰 판 전체에
 // 가장자리 조명 계산용 레지스터와 텍스처를 할당하지 않게 한다.
 const flat=`#version 300 es
 precision highp float;
 uniform vec4 frame;
 uniform vec3 grid;
 out vec4 outCol;
 uniform vec2 size;
 uniform sampler2D photo,soft,bg;
 uniform float radius,veil;
 uniform vec4 tint;
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 uv=px/size;
   if(radius<0.){outCol=texture(bg,uv);return;}
   vec3 center=mix(textureLod(photo,uv,0.).rgb,textureLod(soft,uv,0.).rgb,smoothstep(0.,.62,veil));
   outCol=vec4(mix(mix(center,vec3(251.,251.,254.)/255.,veil),tint.rgb,tint.a),1.);
 }`;
 const frag=`#version 300 es
 precision highp float;
 uniform vec4 frame;
 uniform vec3 grid;
 flat in vec2 view,lightDir;
 out vec4 outCol;
 uniform vec4 rect;
 uniform vec2 size;
 uniform sampler2D photo,soft,environment;
 uniform float radius,pixel,veil,power,restoreLight,dock;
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
 // GlassomUI Prism hybrid. Smooth 3-shape rim/slab transition with monotonic
 // soft-capped Snell meniscus (no S-twist, inverse-S or fold-over loop).
 vec4 prismRay(vec2 a, vec2 h, vec2 n, float d, float r, vec2 eye) {
     float halfShort=min(h.x,h.y);
     float ratio=r/halfShort;
     float slab=1.-smoothstep(.39,.84,ratio);
     vec2 v=clamp(a/h,vec2(-1.),vec2(1.));
     float x=v.x,y=v.y;
     float dome=(1.-smoothstep(95.,125.,halfShort))*.04*max(0.,1.-dot(v,v));
     vec4 path=vec4(0.);
     if(slab<1.){
         float disk=smoothstep(.81,1.,ratio)*(1.-smoothstep(.02,.84,abs(h.x-h.y)/halfShort));
         float bevel=max(.5,min(.98*r,48.));
         float f=clamp(1.-d/bevel,0.,1.);
         float off=meniscusOffset(f,bevel,1.75,1.70,.72);
         vec2 tangent=vec2(-n.y,n.x);
         float z=dot(v,tangent),diagonal=2.*n.x*n.y;
         float turn=smoothstep(0.,1.,1.38*z*z+diagonal*diagonal);
         path=vec4(n*off+a*dome,f,turn);
         if(disk>0.){
             float qb=max(.5,min(.96*r,48.));
             float q=clamp(1.-d/qb,0.,1.);
             float size=-meniscusOffset(q,qb,1.65,1.45,.74);
             float sweep=.05*dot(tangent,eye)*q;
             vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
             path=mix(path,vec4(sphere,q,1.),disk);
         }
     }
     if(slab>0.){
         vec2 e=max(vec2(0.),h-abs(a));
         float R=min(72.,.67*halfShort+.21*r);
         vec2 axis=max(vec2(.5),min(h*.945,vec2(R)));
         vec2 u=1.-e/axis;
         vec2 rim=.5*(u+sqrt(u*u+.034));
         float len=length(rim);
         vec2 m=sign(a)*smoothstep(vec2(0.),vec2(.175),abs(v))*rim/max(.0001,len);
         float turn=2.*abs(m.x*m.y);
         float face=mix(min(e.x,e.y),d,smoothstep(0.,1.,turn));
         float dist=mix(face,max(0.,(1.-len)*R),.48*(1.-smoothstep(.55,1.06,len)));
         float bevel=max(.5,min(62.,R*.884));
         float f=clamp(1.-dist/bevel,0.,1.);
         float off=meniscusOffset(f,bevel,1.75,1.75,.72);
         path=mix(path,vec4(m*off+a*dome,f,min(1.,turn+.58*m.x*m.x+.166*abs(x))),slab);
     }
     return path;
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
   // A neutral line can cross a tinted sheet. Limit only the extra
   // red/blue separation where the two colour changes are nearly gray.
   vec3 chroma=max(abs(dr-d.x),abs(db-d.y));
   float bound=mix(.205,.96,smoothstep(.024,.069,max(chroma.x,max(chroma.y,chroma.z))));
   float span=abs(diff.r-diff.b);
   return diff*(bound/max(span,bound))*smoothstep(.004,.087,max(abs(d.x),abs(d.y)));
 }
 void main(){
   vec2 px=frame.xy+vec2(gl_FragCoord.x,grid.z-gl_FragCoord.y)*grid.xy;
   vec2 halfSize=rect.zw*.5;
   vec2 a=px-rect.xy-halfSize;
   // Continue a bottom sheet past its open edge. Neither the underlying
   // plate nor its polish may introduce a seam at that edge.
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
   // Keep the full resolution of the photo. Take two extra samples only
   // when the footprint is long enough to cover multiple window frames.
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
   }else if(reach<1.8 && slope>.001){
     sharp=mix(fine(uv),sharp,smoothstep(1.2,1.8,reach));
   }
   float halfShort=min(halfSize.x,halfSize.y);
   float slab=1.-smoothstep(.39,.84,radius/halfShort);
   float depth=mix(min(34.,.94*radius),min(72.,.67*halfShort+.21*radius)*.706,slab);
   float frost=smoothstep(0.,.62,veil)*smoothstep(.16,max(.5,depth),d);
   vec3 scene=mix(sharp,textureLod(soft,uv,0.).rgb,frost);
   if(restoreLight>0. && slope>.16)
     scene=mix(scene,textureLod(environment,uv,0.).rgb,.65*smoothstep(.16,.88,slope));
   float finish=0.;
   vec3 light=vec3(0.);
   float rLen=length(ray);
   vec2 rn=rLen>.001?ray/rLen:n;
   float diagLit=pow(min(1.,abs(dot(rn,lightDir))),1.8);
   float rimShape=.55+.45*turn;
   float rimW=mix(5.5,19.5,clamp(rimShape*(.35+.65*diagLit),0.,1.));
   float baseReach=rimW*1.35+6.;
   if(power>0. && d<baseReach){
     vec2 axis=rn;
     vec2 tangent=vec2(-axis.y,axis.x);
     float along=dot(a/halfSize,tangent);
     float path=min(radius*.92,40.)*(.30+slope*slope*(.52+.38*turn));
     vec2 outside=(px+(axis+tangent*along*.18)*path)/size;
     float level=max(lod,log2(max(1.,texels.x/size.x*(.79+.49*slope))));
     vec3 mid=textureLod(photo,uv,level).rgb;
     vec3 env=textureLod(environment,outside,0.).rgb;
     float delta=abs(dot(env-mid,LUMA));
     float focus=smoothstep(.016,.32,delta);
     float reach=rimW*1.35+6.*focus;
     float span=min(5.2,rLen*(.14+.004*rimW)+.38*slope);
     vec2 offset=(axis+.36*along*tangent)*span/size;
     vec3 disp=spectrum(mid,textureLod(photo,uv+offset*.91,level).rgb,textureLod(photo,uv-offset*1.073,level).rgb);
     float shoulder=1.-smoothstep(.35,reach,d);
     scene+=disp*power*.5*shoulder*(.88+.22*turn)*(1.+.15*(rimW/18.));
     if(d<reach){
       vec2 second=offset*(.62+.72*slope)+tangent*(1.85*slope)/size;
       vec3 mirror=env+power*.48*spectrum(env,textureLod(environment,outside-second,0.).rgb,
         textureLod(environment,outside+second,0.).rgb);
       float coat=peak((d-2.2)/max(6.,reach*.82))*(.20+.34*turn)*focus;
       scene=mix(scene,mirror,coat*power);
       // Polar-arc fiber-optic rim-wrap: ensure inward normal hugs circle, pill ends and rect corners.
       float wrapCurve=smoothstep(.04,.85,turn);
       float lipFadeW=1.-smoothstep(14.,28.,d);
       float wrapEnv=exp(-d/max(4.6,rimW*.84))*lipFadeW;
       vec2 outN=dot(axis,a)<0.?-axis:axis;
       vec2 wTang=vec2(-outN.y,outN.x);
       float rC=max(18.,radius);
       float maxArc=min(84.,(.40+.82*wrapCurve)*rC);
       float th1=maxArc*.34/rC,th2=maxArc*.68/rC,th3=maxArc/rC;
       vec2 p1=clamp((px+rC*(sin(th1)*wTang-(1.-cos(th1))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec2 p2=clamp((px-rC*(sin(th1)*wTang+(1.-cos(th1))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec2 p3=clamp((px+rC*(sin(th2)*wTang-(1.-cos(th2))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec2 p4=clamp((px-rC*(sin(th2)*wTang+(1.-cos(th2))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec2 p5=clamp((px+rC*(sin(th3)*wTang-(1.-cos(th3))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec2 p6=clamp((px-rC*(sin(th3)*wTang+(1.-cos(th3))*wrapCurve*outN))/size,vec2(0.),vec2(1.));
       vec3 wL=.45*textureLod(environment,p1,0.).rgb+.35*textureLod(environment,p3,0.).rgb+.20*textureLod(environment,p5,0.).rgb;
       vec3 wR=.45*textureLod(environment,p2,0.).rgb+.35*textureLod(environment,p4,0.).rgb+.20*textureLod(environment,p6,0.).rgb;
       float cL=max(wL.r,max(wL.g,wL.b))-min(wL.r,min(wL.g,wL.b))+dot(wL,LUMA)*.35;
       float cR=max(wR.r,max(wR.g,wR.b))-min(wR.r,min(wR.g,wR.b))+dot(wR,LUMA)*.35;
       vec3 wrapCol=mix(wR,wL,(cL+.08)/(cL+cR+.16));
       float wLum=dot(wrapCol,LUMA);
       vec3 wrapSat=clamp(mix(vec3(wLum),wrapCol,1.38),0.,1.);
       vec3 wrapDiff=abs(wrapSat-mid);
       float wrapFocus=smoothstep(.015,.22,max(wrapDiff.r,max(wrapDiff.g,wrapDiff.b)));
       vec3 wrapPrism=spectrum(wrapSat,wL,wR)*(.46*wrapFocus);
       float rimLift=(1.-veil*.55)*(.18+.26*diagLit)*wrapEnv*wrapFocus;
       vec3 wrapped=clamp(wrapSat+power*wrapPrism+rimLift*mix(vec3(1.),wrapSat,.55),0.,1.);
       float wrapAmt=power*wrapEnv*(.46+.40*wrapCurve)*wrapFocus*(1.-veil*.55);
       scene=mix(scene,wrapped,wrapAmt);
       light=power*max(vec3(0.),.54*mirror+.74*(mid+disp)-.38*textureLod(photo,px/size,0.).rgb)
         *peak((d-2.8)/max(5.5,reach*.72))*(.32*focus)*(.78+.42*turn);
       finish=power*focus*(.26+.30*turn);
     }
   }
   vec3 rgb=mix(scene,vec3(251.,251.,254.)/255.,dock>1.5?0.:veil);
   rgb=mix(rgb,tint.rgb,tint.a)+light;
   if(d<28.){
     float along=dot(a/halfSize,vec2(-n.y,n.x));
     float spec=pow(min(1.,abs(dot(n,lightDir)+along*.28)),7.);
     float lipFade=1.-smoothstep(14.,28.,d);
     float lipBand=exp(-d/max(2.5,rimW*.48))*lipFade;
     float lipSoft=exp(-d/max(4.5,rimW))*lipFade;
     float contact=(d-1.25)/max(.62*pixel,.92);
     float line=(d-.58)/max(.62*pixel,.68);
     float beam=min(1.,.14+.22*max(0.,-n.y)+.56*spec+finish);
     float thick=(d-2.6)/(1.6+.12*rimW);
     rgb*=1.-(.065+.10*max(0.,n.y))*exp(-contact*contact)-.075*exp(-thick*thick);
     float shine=min(1.,.92*exp(-line*line)*beam+(.08+.28*diagLit)*lipBand+(.02+.08*diagLit)*lipSoft);
     rgb=mix(rgb,vec3(1.),shine);
   }
   outCol=vec4(rgb,coverage);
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
   return photo>0.?mix(c,veil.rgb,veil.a):c;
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
   float target=level<=64.?level:64.+34.*(1.-exp((64.-level)/53.));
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
 const PHOTO=0,SOFT=1,LIGHT=2,RAW=3,MASK=4,SCRATCH=5,INPUT=6;
 let steps,textures,target,rawKey,paper,limits,epoch=0;
 function allocate(unit,width,height,format=gl.RGB10_A2,levels=1){
   const old=textures[unit];
   gl.activeTexture(gl.TEXTURE0+unit);
   if(old?.width===width&&old.height===height){gl.bindTexture(gl.TEXTURE_2D,old.id);return old}
   if(old)gl.deleteTexture(old.id);
   const id=gl.createTexture();
   gl.bindTexture(gl.TEXTURE_2D,id);
   gl.texStorage2D(gl.TEXTURE_2D,levels,format,width,height);
   for(const c of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,c,gl.CLAMP_TO_EDGE);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,levels>1?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   return textures[unit]={id,width,height};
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
 function prepareScene(width,height,light,limit){
   const photo=Wallpaper.hasImage,levels=1+Math.floor(Math.log2(Math.max(width,height)));
   // 사진의 원본은 두 테마가 함께 쓴다. 그 밖의 배경은 밝기에 따라 그림 자체가 다르다.
   const key=[width,height,w,h,revision,photo||light].join('/');
   if(rawKey!==key){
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
     gl.uniform4f(step.top,...rgb(light?'#f2f6ff':'#051327'),(light?132:113)/255);
     gl.uniform4f(step.bottom,...rgb(light?'#f2f6ff':'#061124'),(light?82:61)/255);
     extra?.(step);
     gl.drawArrays(gl.TRIANGLES,0,3);
   }
   // 흐림은 물리 화소의 절반 간격으로 계산한다. 고해상도 화면에서도 격자가 보이지 않는다.
   const half=res>1?1:0,sw=Math.ceil(width/(1+half)),sh=Math.ceil(height/(1+half));
   const sigma=4.65*sw/w,taps=new Float32Array(24);
   const weight=i=>Math.exp(-i*i/(2*sigma*sigma));
   let total=1;
   for(let i=1,n=0;i<=3*sigma&&n<12;i+=2,n++){
     const pair=weight(i)+weight(i+1);
     taps[2*n]=i+weight(i+1)/pair;taps[2*n+1]=pair;total+=2*pair;
   }
   for(let i=1;i<24;i+=2)taps[i]/=total;
   function blur(from,unit){
     const line=allocate(SCRATCH,sw,sh),out=allocate(unit,sw,sh);
     const along=(x,y)=>step=>{
       gl.uniform2fv(step.taps,taps);gl.uniform1f(step.center,1/total);gl.uniform2f(step.axis,x,y);
     };
     pass(steps.diffusion,from,line,half,along(1/sw,0));
     pass(steps.diffusion,SCRATCH,out,0,along(0,1/sh));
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
   const sharp=allocate(PHOTO,width,height,gl.RGB10_A2,levels);
   pass(steps.grade,RAW,sharp,0);
   gl.activeTexture(gl.TEXTURE0+PHOTO);
   gl.generateMipmap(gl.TEXTURE_2D);
   // 곡면은 한 방향으로만 압축된다. 압축되지 않은 방향까지 흐려지지 않게 한다.
   if(limits.wide)gl.texParameterf(gl.TEXTURE_2D,limits.wide.TEXTURE_MAX_ANISOTROPY_EXT,limits.taps);
   blur(PHOTO,SOFT);
   if(photo&&dispersion)blur(RAW,LIGHT);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.viewport(0,0,width,height);
   // 보정 전의 광원. 어두운 그림은 원본, 사진은 보정 전의 흐림, 나머지는 흐린 장면이다.
   return limit?RAW:photo&&dispersion?LIGHT:SOFT;
 }
 function init(){
   const canvas=surfaceCanvas;
   gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'low-power'});
   if(!gl){ctx2=canvas.getContext('2d',{alpha:false});return}
   const sh=(type,src)=>{
     const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
     if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
     return s;
   };
   const vertex=sh(gl.VERTEX_SHADER,vert),cover=sh(gl.VERTEX_SHADER,fill);
   function link(source,names,shape=vertex){
     const program=gl.createProgram(),uniforms={program};
     gl.attachShader(program,shape);gl.attachShader(program,sh(gl.FRAGMENT_SHADER,source));
     gl.linkProgram(program);
     if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));
     gl.useProgram(program);
     for(const key of names)uniforms[key]=gl.getUniformLocation(program,key);
     return uniforms;
   }
   const material=['rect','size','radius','photo','soft','bg','pixel','veil','power','environment','restoreLight','inset','frame','grid','dock','tint','open'];
   base=link(flat,material);
   loc=link(frag,material);
   for(const u of [base,loc]){
     gl.useProgram(u.program);
     gl.uniform1i(u.photo,PHOTO);gl.uniform1i(u.soft,SOFT);
   }
   const wide=gl.getExtension('EXT_texture_filter_anisotropic');
   limits={size:gl.getParameter(gl.MAX_TEXTURE_SIZE),wide,
     taps:wide?Math.min(8,gl.getParameter(wide.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1};
   const optics=['area','level','from','mask','size','near','far','top','bottom','lod','light','photo','taps','axis','center'];
   steps={exposure:link(exposure,optics,cover),grade:link(grade,optics,cover),diffusion:link(diffusion,optics,cover),
     resample:link(resample,optics,cover)};
   textures=[];target=gl.createFramebuffer();rawKey='';
   gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 }
 function rect(x,y,width,height,radius,extension=0){
   // 45도 모서리까지 굴절 폭 바깥인 평면만 잘라 낸다. 원형은 전부 곡면이다.
   const center=radius>0?flatInset(width,height+extension,radius)+2*texel:0;
   const inset=radius>0&&Math.min(width,height)>2*center+2 ? center : 0;
   if(inset||radius<0){
     gl.useProgram(base.program);
     gl.uniform4f(base.rect,x,y,width,height);
     gl.uniform1f(base.inset,inset);
     gl.uniform1f(base.radius,radius<0?-1:0);
     gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
     gl.useProgram(loc.program);
     if(radius<0)return;
   }
   gl.uniform4f(loc.rect,x,y,width,height);
   gl.uniform1f(loc.inset,inset);
   gl.uniform1f(loc.radius,radius);
   gl.drawArrays(gl.TRIANGLE_STRIP,0,inset?10:4);
 }
 // 장면의 어느 영역을 몇 배로 그릴지 정한다. 두 셰이더는 항상 같은 값을 쓴다.
 function stage(x,y,width,height,pixel,dock=0,tint=[0,0,0,0]){
   texel=pixel;
   for(const u of [base,loc]){
     gl.useProgram(u.program);
     gl.uniform4f(u.frame,x,y,width,height);
     // 같은 화소는 정점과 삼각형 분할에 관계없이 같은 광선을 읽는다.
     gl.uniform3f(u.grid,width/surfaceCanvas.width,height/surfaceCanvas.height,surfaceCanvas.height);
     gl.uniform1f(u.pixel,pixel);
     gl.uniform1f(u.dock,dock);
     gl.uniform4f(u.tint,...tint);
   }
 }
 // 떠 있는 판은 스크롤되는 글자를 가려야 하므로 자기 캔버스가 따로 필요하다.
 // 같은 텍스처로 이 캔버스의 왼쪽 위에 그린 뒤 GPU에서 옮긴다. 그 자리는 호출한 쪽이 복원한다.
 function paintDock({layer,x,y,width,height,rad,open},key,tint){
   const {width:cw,height:ch}=surfaceCanvas;
   const W=Math.max(1,Math.round(width*res)),H=Math.max(1,Math.round(height*res)),kx=W/width,ky=H/height;
   // 브라우저가 레이어를 물리 화소에 맞추므로 배경도 같은 화소에서 읽는다.
   x=Math.round(x*kx)/kx;y=Math.round(y*ky)/ky;
   if(layer.width!==W)layer.width=W;
   if(layer.height!==H)layer.height=H;
   const g=layer.getContext('2d',{alpha:false});
   // 화면보다 긴 판도 배율을 낮추지 않고 화면 크기의 조각으로 나눠 그린다.
   for(let top=0;top<H;top+=ch)for(let left=0;left<W;left+=cw){
     const tw=Math.min(cw,W-left),th=Math.min(ch,H-top);
     stage(x+left/kx,y+top/ky,cw/kx,ch/ky,Math.max(1/kx,1/ky),1,tint);
     gl.uniform2f(loc.open,...open);
     gl.enable(gl.SCISSOR_TEST);gl.scissor(0,ch-th,tw,th);
     rect(x,y,width,height,-1);
     gl.enable(gl.BLEND);
     rect(x,y,width,height,rad,(open[0]+open[1])*(rad+110));
     gl.disable(gl.BLEND);gl.disable(gl.SCISSOR_TEST);
     g.drawImage(surfaceCanvas,0,0,tw,th,left,top,tw,th);
   }
   gl.uniform2f(loc.open,0,0);
   // 그리는 도중 컨텍스트를 잃었다면 빈 그림이다. 복구한 뒤 다시 그리게 둔다.
   if(!gl.isContextLost()){layer.dataset.at=key;assign(layer,'data-xg-painted','')}
   return {x:0,y:0,x2:Math.min(W,cw),y2:Math.min(H,ch)};
 }
 function paint(list,veil,power,clip){
   if(gl)gl.enable(gl.BLEND);
   for(const {r,rad} of list){
     if(ctx2)RasterLens.tile(r,rad,res,veil,power,clip);
     else rect(r.left,r.top,r.width,r.height,rad);
   }
   if(gl)gl.disable(gl.BLEND);
 }
// CSS 레이아웃이 좌표의 유일한 기준이다. 같은 위치의 바탕은 한 번만 그린다.
 function palette(light,veil,contrast) {
   const tint=legibility(light,veil,contrast);
   assign(root,'data-xg-tone',light?'dark':'light');
   if(root.style.getPropertyValue('--xg-legibility')!==tint)root.style.setProperty('--xg-legibility',tint);
 }
 function draw() {
   const canvas=surfaceCanvas;
   w=canvas.clientWidth;h=canvas.clientHeight;
   if(!w||!h)return;
   const light=state.theme==='auto'?scheme.matches:state.theme==='light';
   const veil=state.opacity/100;
   const power=state.contrast?0:1-veil*veil;
   palette(light,veil,state.contrast);
   const renderGL=gl&&!gl.isContextLost(),renderCPU=!gl&&ctx2;
   const enabled=!opaque.matches && !!(renderGL || renderCPU);
   assign(root,'data-xg-render',enabled?'lens':'solid');
   assign(root,'data-xg-engine',renderGL?'webgl2':renderCPU?'canvas2d':'basic');
   if(!enabled){previous=null;return;}
   // 뷰포트가 고정된 동안 스크롤 위치 때문에 재질이나 배율을 바꾸지 않는다.
   res=Math.min(devicePixelRatio||1,gl?3:2,Math.sqrt((gl?5120*2880:1920*1080)/(w*h)));
   if(gl)res=Math.min(res,limits.size/Math.max(w,h));
   const limit=!Wallpaper.hasImage&&!light;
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
       gl.uniform1i(base.bg,limit?RAW:PHOTO);
       gl.uniform2f(base.size,w,h);
       gl.useProgram(loc.program);
       gl.uniform1f(loc.restoreLight,limit?1:0);
       gl.uniform1i(loc.environment,env);
     }else ({surface,soft,backdrop,radiance}=Wallpaper.scene({w,h,res,light,balance:!Wallpaper.hasImage,dispersion}));
     gen=id;
   }
   const origin=canvas.getBoundingClientRect();
   if(!origin.width||!origin.height){previous=null;return}
   const factorX=w/origin.width,factorY=h/origin.height;
   const body=[],docks=[];
   for(const [el,entry] of items){
     if(!el.matches(paneSelector) || el.parentElement?.closest(paneSelector))continue;
     const area=el.getBoundingClientRect();
     // 떠 있는 판은 자기 캔버스를 가지므로 local 영역 밖에 있어도 화면에 보이면 그린다.
     const seen=entry.wash?{top:0,left:0,right:innerWidth,bottom:innerHeight}:origin;
     if(!area.width||!area.height || area.bottom<seen.top || area.top>seen.bottom ||
        area.left>seen.right||area.right<seen.left)continue;
     const r={left:(area.left-origin.left)*factorX, top:(area.top-origin.top)*factorY,
              width:area.width*factorX, height:area.height*factorY};
     r.right=r.left+r.width;
     r.bottom=r.top+r.height;
     if(entry.wash){
       const width=el.clientWidth,height=el.clientHeight,style=getComputedStyle(el);
       if(!width||!height)continue;
       const px=v=>parseFloat(v)*(v.endsWith('%')?Math.min(width,height)/100:1)||0;
       const top=px(style.borderTopLeftRadius),bottom=px(style.borderBottomLeftRadius);
       docks.push({layer:entry.wash,x:r.left+el.clientLeft,y:r.top+el.clientTop,width,height,
         rad:Math.min(Math.max(top,bottom,1),width/2,height/2),open:[top?0:1,top&&!bottom?1:0]});
       continue;
     }
     const style=getComputedStyle(el);
     if(style.visibility==='hidden')continue;
     const corner=style.borderTopLeftRadius;
     const rad=Math.min(parseFloat(corner)*(corner.endsWith('%')?Math.min(r.width,r.height)/100:1),r.width/2,r.height/2);
     if(!Number.isFinite(rad)||rad<.5)continue;
     body.push({el,r,rad});
   }
   const key=[id,veil,power].join('/');
   const spoiled=[];
   if(renderGL){
     gl.useProgram(base.program);
     gl.uniform1f(base.veil,veil);
     gl.useProgram(loc.program);
     gl.uniform2f(loc.size,w,h);
     gl.uniform1f(loc.veil,veil);
     if(dispersion)gl.uniform1f(loc.power,power);
   }
   if(docks.length){
     if(renderCPU)RasterLens.frame(surface,soft,ctx2,id,backdrop,radiance,true);
     const tint=[...(light?[243,249,255]:[7,21,42]).map(c=>c/255),shadeAlpha(light,veil,state.contrast)];
     for(const dock of docks){
       const {layer,x,y,width,height,rad,open}=dock;
       const at=[key,epoch,state.contrast,x,y,width,height,rad,open].join('/');
       if(layer.dataset.at===at)continue;
       if(renderGL)spoiled.push(paintDock(dock,at,tint));
       else RasterLens.panel(dock,at,tint,res,veil,power);
     }
   }
   if(!spoiled.length&&previous?.key===key&&body.length===previous.body.length&&body.every(({r,rad,el},i)=>{
     const old=previous.body[i];
     return el===old.el&&rad===old.rad&&r.left===old.r.left&&r.top===old.r.top&&
       r.width===old.r.width&&r.height===old.r.height;
   })){
     paintSelections(key);
     return;
   }
   const sx=renderGL?width/w:res,sy=renderGL?height/h:res;
   // 겹친 판의 순서가 달라지면 같은 사각형도 다른 색일 수 있다.
   const sameOrder=previous?.key===key&&body.length===previous.body.length&&
     body.every(({el},i)=>el===previous.body[i].el);
   const changed=sameOrder?damage(previous.body,body,width,height,sx,sy,spoiled):null;
   const partial=changed?.length&&changed.length<=18&&
     changed.reduce((n,c)=>n+(c.x2-c.x)*(c.y2-c.y),0)<.78*width*height;
   if(renderCPU)RasterLens.frame(surface,soft,ctx2,id,backdrop,radiance,partial);
   if(renderGL)stage(0,0,w,h,Math.max(w/width,h/height));
   if(partial){
     if(renderGL)gl.enable(gl.SCISSOR_TEST);
     for(const clip of changed){
       const {x,y,x2,y2}=clip;
       if(renderGL){
         gl.scissor(x,height-y2,x2-x,y2-y);
         rect(0,0,w,h,-1);
       }else RasterLens.restore(clip);
       paint(body.filter(({r})=>r.left*sx<x2+2&&r.right*sx>x-2&&r.top*sy<y2+2&&r.bottom*sy>y-2),veil,power,clip);
     }
     if(renderGL)gl.disable(gl.SCISSOR_TEST);
   }else{
     if(renderGL)rect(0,0,w,h,-1);
     paint(body,veil,power);
   }
   if(renderCPU)RasterLens.paint(ctx2);
   previous={key,body};
   paintSelections(key);
 }
 function setup() {
   if(!hasCanvas)return;
   try { init() } catch {
     const next=surfaceCanvas.cloneNode(false);
     surfaceCanvas.replaceWith(next);
     surfaceCanvas=next;gl=null;ctx2=next.getContext('2d',{alpha:false});
   }
   listen(surfaceCanvas,'webglcontextlost',event=>{
     event.preventDefault();root.dataset.xgRender='solid';request();
   });
   listen(surfaceCanvas,'webglcontextrestored',()=>{gen='';previous=null;epoch++;init();request()});
 }
 return {setup,draw,dispose(){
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
  const entry={node,added:[],signature:signature(node)};
  items.set(node,entry);
  const add=(tag,cls,host=node)=>{
    const el=generated(tag,cls);
    host.append(el);entry.added.push(el);return el;
  };
  if(node.hasAttribute('data-xg-float')){
    const panel=add('span','xg-glass xg-panel');
    entry.wash=add('canvas','xg-wash');
    node.prepend(entry.wash,panel);
  }
  if(node.hasAttribute('data-xg-tabs')){
    entry.bed=add('span','xg-bed');
    entry.drop=add('span','xg-glass xg-lens xg-accent',entry.bed);
    entry.drop.hidden=true;
  }
  if(node.hasAttribute('data-xg-switch'))add('span','xg-glass xg-knob');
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
      add('span','xg-line');add('span','xg-glass xg-thumb');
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
  for(const child of entry.added)child.remove();
  if(entry.input) {
    syncDisabled(entry,true);entry.watchDisabled.disconnect();
    entry.input.classList.remove('xg-dragging');
    if(entry.text==null)entry.input.removeAttribute('aria-valuetext');
    else entry.input.setAttribute('aria-valuetext',entry.text);
  }
  items.delete(entry.node);
}
function syncOptions() {
  assign(root,'data-xg-theme',(state.theme==='auto'?scheme.matches:state.theme==='light')?'light':'dark');
  if(!enabledMotion())cancelWave?.();
  assign(root,'data-xg-motion',enabledMotion()?'on':'off');
  assign(root,'data-xg-contrast',state.contrast?'more':'normal');
  opacity(root,state.opacity,state.contrast);
  const percent=state.opacity+'%';
  for (const entry of items.values()) {
    const {input}=entry;
    if (!input)continue;
    if(input.valueAsNumber!==state.opacity)input.valueAsNumber=state.opacity;
    assign(input,'aria-valuetext',percent);
    syncDisabled(entry);
  }
  for(const out of root.querySelectorAll('[data-xg-output]'))if(out.textContent!==percent)out.textContent=percent;
}
function layout() {
  layoutNeeded=false;
  for(const [node,entry] of items){
    if(!root.contains(node)||signature(node)!==entry.signature||
       entry.added.some(n=>!node.contains(n))||(node.hasAttribute('data-xg-opacity')&&node.querySelector('input[type=range]')!==(entry.input||null)))
      unregister(entry);
  }
  for(const node of root.querySelectorAll(query)){
    const entry=items.get(node)||register(node);
    if(entry.drop)move(entry);
  }
  syncOptions();
  if(hasCanvas)syncPanes();
}
function frame(){
  scheduled=0;
  if(dead)return;
  if(layoutNeeded)layout();
  try { renderer.draw(); } catch(error) {
    root.dataset.xgRender='solid';
    if(!failed)root.dispatchEvent(new CustomEvent('xg-error',{detail:error}));
    failed=true;syncOptions();
    return;
  }
  if(failed){failed=false;syncOptions()}
}
let failed=false;
function request(layoutChange=false) {
  if(dead)return;
  if(layoutChange===true)layoutNeeded=true;
  if(!scheduled)scheduled=requestAnimationFrame(frame);
}
function refresh(){request(true)}
function invalidate(){revision++;request()}
function update(patch={}) {
  if(dead)throw new Error('GlassomUI was destroyed');
  cancelWave?.();
  if('local' in patch&&!!patch.local!==local)throw new Error('Remount when changing local mode');
  state=options(state,patch);
  if('background' in patch)revision++;
  syncOptions();request(true);
}
const sizeObserver=new ResizeObserver(refresh);
const changes=new MutationObserver(list=>{
  if(list.some(m=>m.type==='attributes' ? !m.target.hasAttribute('data-xg-own') :
    [...m.addedNodes,...m.removedNodes].some(
      n=>n.nodeType===1&&!n.matches('[data-xg-own],.xg-field,svg[aria-hidden]'))))refresh();
});
function destroy() {
  if(dead)return;
  dead=true;controller.abort();cancelWave?.();
  changes.disconnect();sizeObserver.disconnect();watcher.disconnect();
  for(const el of mounted) panes.get(el)?.destroy();
  mounted.clear();
  for(const item of items.values())unregister(item);
  cancelAnimationFrame(scheduled);cancelAnimationFrame(requested);
  renderer.dispose();surfaceCanvas.remove();
  for(const name of ['Root','Motion','Theme','Tone','Engine','Render','Contrast',''])delete root.dataset['xg'+name];
  for(const [name,value,priority] of properties){
    if(value)root.style.setProperty(name,value,priority);else root.style.removeProperty(name);
  }
  instances.delete(root);
}
function render(){
  if(dead)return;
  cancelAnimationFrame(scheduled);
  layoutNeeded=true;frame();
}
// 클릭한 곳부터 새 바탕이 드러난다. 문자열과 입력 요소는 한 번도 복제하지 않는다.
let cancelWave;
function transition(patch,from) {
  cancelWave?.();
  if(dead||!enabledMotion()||patch.motion===false||root.dataset.xgRender!=='lens'||!surfaceCanvas.animate){
    update(patch);render();return;
  }
  const r=surfaceCanvas.getBoundingClientRect();
  const anchor=from?.getBoundingClientRect?.()||r;
  const x=(from?.clientX??(anchor.left+anchor.width/2))-r.left;
  const y=(from?.clientY??(anchor.top+anchor.height/2))-r.top;
  const extent=Math.ceil(Math.hypot(Math.max(x,r.width-x),Math.max(y,r.height-y)))+2;
  const ghost=generated('canvas','xg-surface xg-previous');
  ghost.width=surfaceCanvas.width;ghost.height=surfaceCanvas.height;
  const g=ghost.getContext('2d',{alpha:false});
  if(!g){update(patch);render();return}
  const before=root.dataset.xgTheme;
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
  get opacity(){return state.opacity},get engine(){return root.dataset.xgEngine},
  get motion(){return enabledMotion()}});
instances.set(root,api);
try {
  renderer.setup();
  sizeObserver.observe(root);sizeObserver.observe(surfaceCanvas);
  changes.observe(root,{subtree:true,childList:true,attributes:true,
    attributeFilter:['aria-checked','aria-current','aria-pressed','aria-selected','hidden','open',
      'data-xg-pane','data-xg-float','data-xg-tabs','data-xg-opacity','data-xg-switch']});
  for(const media of [scheme,opaque,reduce])listen(media,'change',refresh);
  listen(global,'resize',()=>{cancelWave?.();refresh()});
  listen(global,'scroll',()=>{cancelWave?.();request()},{capture:true,passive:true});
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
global.GlassomUI=Object.freeze({mount,version:'3.1.0'});
})(window);

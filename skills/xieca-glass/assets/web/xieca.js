/** Xieca Glass 2.1 | 실제 배경, 굴절 유리, 전경을 별도 레이어에서 합성한다.
 * 의존성과 네트워크 요청 없음. DOM이 준비된 뒤 XiecaGlass.mount(root, options).
 * 공개 API와 적용 예시는 references/web.md 및 assets/demo/를 참조한다.
 */
(function (global) {
'use strict';
const instances = new WeakMap();
let sequence = 0;
const ns = 'http://www.w3.org/2000/svg';
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const smooth = x => x * x * (3 - 2 * x);
const dispersion = .021;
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
    throw new Error('Use separate roots, or update the existing Xieca Glass instance');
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
  let spectralPower = dispersion ? .75 : 0;
  let level,haze = '4px';
  function maskMatrix(power) {
    return '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 ' + power + ' 0 0';
  }
  function opacity(el, percent, contrast = false) {
    if (!Number.isFinite(percent)) throw new TypeError('Use a percentage from 0 to 100');
    const a = clamp(percent, 0, 100) / 100;
    const next = dispersion && !contrast ? 1 - a * a : 0;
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
  // 바탕은 화면 전체를 읽을 수 있고 조작부는 바로 아래의 합성 영역만 읽을 수 있다.
  // shape 0 = 조작부, 1 = 넓은 유리판, -1 = 바깥의 빛을 모으는 구면.
  function ray(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent, shape=0, profile, view=incidence(width,height,r)) {
    out.shadow = out.shine = out.offset = out.f = out.spec = out.turn = out.nx = out.ny = out.sweep = 0;
    let sx = cap ? -.13 * u : 0, sy = cap ? -.13 * v : 0;
    if (len > r - bevel && len > 0) {
      const nx = ex / len, ny = ey / len;
      // 직선 가장자리에서 법선 깊이가 같은 화소는 광로 길이와 감쇠가 같다.
      // 접선, 반사 방향, 실제로 읽는 배경색은 각 화소의 위치에서 다시 구한다.
      let f,offset,line,inner;
      if(profile?.len===len){
        ({f,offset,line,inner}=profile);
      }else{
        f = Math.min(1, 1 - (r - len) / bevel);
        const s = f * f * (shape ? 2.32 - 1.32 * f : 1.50 - .50 * f), c = Math.sqrt(Math.max(0, 1 - s * s));
        const st = s / 1.48, ct = Math.sqrt(1 - st * st);
        offset = depth * (.565 + .435 * c) * (s * ct - c * st) / (c * ct + s * st);
        const d = Math.max(0, r - len);
        line = Math.exp(-d / .52);
        inner = Math.exp(-Math.abs(d - 1.04) / 2.08);
        if(profile){
          profile.len=len;profile.f=f;profile.offset=offset;profile.line=line;profile.inner=inner;
        }
      }
      const ax=2*u/width, ay=2*v/height, along=-ny*ax+nx*ay;
      let sweep = shape
        ? along * (.32 - .12 * along * along) + (.24 + .29 * f) * nx * ny
          + (ny * ny - nx * nx) * (-.015 - .34 * f * f * f)
        : along * (.82 - .28 * along * along) + (.20 + .28 * f) * nx * ny
          + (ny * ny - nx * nx) * (.22 - .40 * f);
      // 바깥 윤곽과 평면 사이의 둥근 어깨. 창의 중심을 바라보는 면과
      // 바깥쪽의 경로가 조금 다르다. 시간과 무작위 값은 사용하지 않는다.
      const shoulder=4*f*(1-f), cross=2*nx*ny;
      const tilt=nx*view.x+ny*view.y, skew=nx*view.y-ny*view.x;
      const turn=shape<0 ? 1 : smooth(Math.min(1,1.38*along*along+cross*cross));
      if(shape<0){
        // 원은 바깥 풍경을 감아 들인다. 빛을 받는 쪽이 조금 더 두껍다.
        offset*=.80*(1+(.10*cross-.29*tilt)*(.42+.58*shoulder));
        sweep+=(.48*skew-.20*cross)*(.34+.66*shoulder);
      }else{
        // 넓은 판의 직선은 보존하고, 양 끝과 모서리로 갈수록 접선을 따라 모은다.
        const {stretch,plate}=view;
        const end=Math.max(0,stretch*(nx*nx-ny*ny));
        const fold=turn*(.45+.55*shoulder);
        offset*=1+shoulder*(.26*turn+.14*end-.21*turn*tilt-plate*(.52-.28*tilt));
        sweep+=fold*(.54*skew-.62*along+.36*cross*stretch)+.21*end*shoulder
          +plate*shoulder*(.54*skew+.34*along-.46*tilt);
      }
      out.offset=offset; out.f=f;
      out.turn=turn;
      out.nx=nx;out.ny=ny;out.sweep=sweep;
      const ray = (shape < 0 ? -out.offset : out.offset) / Math.sqrt(1 + sweep * sweep);
      sx -= (nx - ny * sweep) * ray;
      sy -= (ny + nx * sweep) * ray;
      // Specular light is a separate transparent ring, above the user's tint.
      const f2 = f * f;
      const h = Math.min(1, Math.abs(nx*view.lx+ny*view.ly+along*.28));
      const spec = h*h*h*h*h;
      const gleam = clamp(.1 + spec * .92 + .26*smooth(clamp((-.15-ny)*2,0,1)), 0, 1);
      const shadow = line * (1 - gleam) * .37 + smooth(Math.min(1, f * 1.65)) * .045 * (1 - spec) + inner * (.038 + .057 * Math.max(ny, 0));
      const shine = Math.min(1, line * gleam + .099 * spec * f2 + .036 * (1 - ny) * f);
      out.spec = spec;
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
        if (len <= r) ray(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent, 0, null, view);
        else { out.x = out.y = out.shadow = out.shine = out.offset = out.f = out.spec = 0; }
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
      if (kind && renderer.accelerated && !el.parentElement.parentElement?.closest(paneSelector)) { el.setAttribute('data-xg-optics', ''); return; }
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

  // 고정 메뉴와 대화상자의 가림판에는 같은 프레임의 같은 위치에 있는 배경만 그린다.
  function paintBacking(layer,gen,surface,soft,w,h,x,y,width,height,veil) {
    const field=panes.get(layer.nextElementSibling)?.field;
    const key=[gen,x,y,width,height,veil,spectralPower,field?.key].join('/');
    if(layer.dataset.at===key)return;
    const W=field?.ratio?Math.round(width*field.ratio):Math.ceil(width*surface.width/w);
    const H=field?.ratio?Math.round(height*field.ratio):Math.ceil(height*surface.height/h);
    if(layer.width!==W)layer.width=W;
    if(layer.height!==H)layer.height=H;
    const g=layer.getContext('2d',{alpha:false,willReadFrequently:!native});
    const draw=src=>g.drawImage(src,x*src.width/w,y*src.height/h,width*src.width/w,height*src.height/h,0,0,W,H);
    draw(surface);
    if(field?.id){
      const sigma=parseFloat(haze)*field.ratio;
      g.filter=(sigma?'blur('+sigma+'px) ':'')+'url(#'+field.id+')';
      draw(surface);
      g.filter='none';
    }else if(field){
      if(veil>0){
        g.globalAlpha=smooth(Math.min(1,veil/.62));
        draw(soft);
        g.globalAlpha=1;
      }
      const out=g.getImageData(0,0,W,H);
      distort(out,out.data.slice(),field,width,height,0,0,width,height,width,height,false,true);
      g.putImageData(out,0,0);
    }
    layer.dataset.at=key;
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
      const finished=source===bg&&renderer.accelerated;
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
 // 비스듬히 굴절된 가는 선이 계단처럼 꺾이지 않게 반경 안에서 네 점을 보간한다.
 function channel(x,y,c){
   const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy;
   const tl=4*(iy*W+ix)+c,tr=ix===W-1?tl:tl+4,bl=iy===H-1?tl:tl+4*W;
   return (sharp[tl]*(1-fx)+sharp[tr]*fx)*(1-fy)+(sharp[bl]*(1-fx)+sharp[bl+tr-tl]*fx)*fy;
 }
 function smooth(v){
   v=Math.min(1,Math.max(0,v));
   return v*v*(3-2*v);
 }
 // 캔버스의 원본·흐린 배경 중 셰이더와 동일한 광원을 선형 보간한다.
 const near=[0,0,0],far=[0,0,0],front=[0,0,0],mid=[0,0,0],high=[0,0,0],low=[0,0,0];
 const left=[0,0,0],right=[0,0,0],outside=[0,0,0];
 const delta=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]),Math.abs(a[2]-b[2]));
 const luma=c=>c[0]*.23+c[1]*.64+c[2]*.13;
 function sample(src,out,x,y){
   x=Math.min(W-1,Math.max(0,x));y=Math.min(H-1,Math.max(0,y));
   const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy;
   const a=4*(iy*W+ix),b=ix===W-1?a:a+4,d=iy===H-1?a:a+4*W;
   const e=d+b-a,tl=(1-fx)*(1-fy)/255,tr=fx*(1-fy)/255,bl=(1-fx)*fy/255,br=fx*fy/255;
   out[0]=src[a]*tl+src[b]*tr+src[d]*bl+src[e]*br;
   out[1]=src[a+1]*tl+src[b+1]*tr+src[d+1]*bl+src[e+1]*br;
   out[2]=src[a+2]*tl+src[b+2]*tr+src[d+2]*bl+src[e+2]*br;
 }
 function highlight(rgb,i,power,d,normal,radius,sx,sy,ratio,x,y,veil){
   const src=environment;
   // 경계의 바깥쪽을 한 번 더 읽는다. 맞은편의 밝은 면이 둥근 부분에
   // 넓게 비치고, 직선으로 접어들며 가늘어진다. 같은 색에서는 사라진다.
   const {nx,ny,sweep,turn,f}=normal;
   const path=Math.min(radius*.90,36)*ratio*(.26+f*f*(.52+.42*turn));
   sample(src,outside,x+(nx-ny*sweep)*path,y+(ny+nx*sweep)*path);
   sample(src,mid,sx,sy);
   const edge=delta(outside,mid), slope=Math.abs(luma(outside)-luma(mid));
   const reflection=power*peak(d/Math.min(19,radius*.72))*(.28+.56*turn)
     *smooth((edge-.025)/.22)*smooth((slope/Math.max(.003,edge)-.18)/.32);
   // 반투명한 두꺼운 부분은 양쪽 환경의 색을 모은다. 두 환경광이
   // 같거나 유리가 완전히 맑거나 불투명하면 이 두 번째 반사는 없다.
   const crest=4*veil*(1-veil)*power*peak((d-3)/16)*smooth((edge-.025)/.28);
   const facing=(.34+.25*turn)*crest*smooth(f/.35);
   for(let c=0;c<3;c++){
     rgb[c]+=reflection*(255*outside[c]-rgb[c]);
     rgb[c]+=facing*(255*Math.min(1,mid[c]*1.15+outside[c]*.19)-rgb[c]);
   }
   if(d>=11.86)return;
   const width=Math.max(6,Math.min(19,radius*.39))*(.37+.63*normal.f)*(1+.55*normal.turn)*ratio/Math.max(.001,normal.offset);
   // ray()가 반환하는 이동량은 셰이더의 -ray다.
   const dx=normal.x*width,dy=normal.y*width;
   sample(src,near,sx-dx,sy-dy);
   sample(src,far,sx+dx,sy+dy);
   // 배경의 선과 광선이 나란해질 때에는 곡면의 폭 안에서 좌우 빛도 모인다.
   sample(src,left,sx+dy*.73,sy-dx*.73);
   sample(src,right,sx-dy*.73,sy+dx*.73);
   const side=.68*smooth((Math.max(delta(left,mid),delta(right,mid))-Math.max(delta(near,mid),delta(far,mid)))/.20);
   let span=0;
   for(let c=0;c<3;c++){
     near[c]+=(left[c]-near[c])*side;
     far[c]+=(right[c]-far[c])*side;
     front[c]=src[i+c]/255;
     high[c]=Math.max(front[c],mid[c],near[c],far[c]);
     low[c]=Math.min(front[c],mid[c],near[c],far[c]);
     span=Math.max(span,high[c]-low[c]);
   }
   const strength=smooth((span-.006)/.132);
   const chroma=smooth((Math.max(mid[0],mid[1],mid[2])-Math.min(mid[0],mid[1],mid[2])-.04)/.22);
   // 명도 차이가 작은 두 원색이 만날 때 새 색이 경계 위치를 바꾸지 않게 한다.
   const lm=luma(mid),ln=luma(near),lf=luma(far),lp=luma(front);
   const flux=(Math.max(ln,lf,lm,lp)-Math.min(ln,lf,lm,lp))/Math.max(.003,span);
   const transmittance=.12+.88*smooth((flux-.1)/.40);
   const gain=power*strength*(.16+.84*chroma)*transmittance;
   const band=peak((d-1.97)/3.93)*gain*.92;
   const focus=Math.min(1,Math.max(0,(lm-.5*(ln+lf))*4));
   const pool=peak((d-2.12)/9.7);
   const caustic=power*pool*(.26+.39*normal.turn)*smooth((Math.abs(ln-lf)-.035)/.32);
   const glare=gain*peak((d-.68)/1.42)*(.14+.5*focus);
   const white=power*normal.spec*(.38+.48*luma(high))*(.71+.29*strength)
     *(.84*peak((d-.80)/1.35)+.16*peak((d-1.32)/6))
     +crest*normal.spec*(.55*peak((d-.82)/1.39)+.20*peak((d-2.2)/7.8));
   for(let c=0;c<3;c++){
     const split=c===0?far[0]-mid[0]+.90*(lf-lm):c===2?near[2]-mid[2]+.90*(ln-lm):0;
     const light=mid[c]+.59*(mid[c]-.46*low[c])+2.20*split;
     let v=rgb[c]/255;
     v+=band*(Math.max(.74*v,Math.min(1,light))-v);
     const ridge=Math.max(0,mid[c]-.5*(near[c]+far[c]));
     const energy=pool*(gain*(.70*Math.max(0,mid[c]-front[c])+1.72*ridge)+chroma*power*focus*.42*mid[c]*transmittance)
       +caustic*Math.max(0,(ln>lf?near[c]:far[c])-mid[c]);
     v+=(1-v)*energy/(.64+energy);
     rgb[c]=255*(1-(1-v)*(1-glare)*Math.max(0,1-white));
   }
 }
 function tile(r,radius,ratio,veil,power,clip){
   const x0=r.left*ratio,y0=r.top*ratio,wide=r.width*ratio,tall=r.height*ratio;
   const x1=Math.max(clip?.x??0,Math.floor(x0)-1),x2=Math.min(clip?.x2??W,Math.ceil(x0+wide)+1);
   const y1=Math.max(clip?.y??0,Math.floor(y0)-1),y2=Math.min(clip?.y2??H,Math.ceil(y0+tall)+1);
   const cx=x0+wide/2,cy=y0+tall/2,rad=radius*ratio;
   // 곡면은 전체 반경에 걸쳐 휜다. 분산광을 더하는 좁은 경계와 분리한다.
   const bevel=Math.min(.90*rad,43*ratio),depth=1.48*rad*100/76;
   const disk=Math.max(r.width,r.height)-2*radius<1;
   const view=incidence(r.width,r.height,radius,2*cx/W-1,2*cy/H-1);
   const edgeX=wide*.5-rad,edgeY=tall*.5-rad,opt={};
   const mist=smooth(veil/.62),milk=[251,251,254];
   const clear=(1-mist)*(1-veil),soft=mist*(1-veil);
   const rgb=[0,0,0],row={},columns=[];
   const flatL=Math.max(x1,Math.ceil(x0+rad)),flatR=Math.min(x2,Math.floor(x0+wide-rad));
   const left=disk?0:Math.max(0,x0),top=disk?0:Math.max(0,y0);
   const right=disk?W-1:Math.min(W-1,x0+wide-1),bottom=disk?H-1:Math.min(H-1,y0+tall-1);
   for(let y=y1;y<y2;y++){
     const oy=y+.5-cy,dy=Math.abs(oy)-edgeY,vd=Math.max(0,dy);
     let dest=(y*W+x1)*4;
     for(let x=x1;x<x2;x++,dest+=4){
       if(x===flatL&&x<flatR&&dy<=rad-bevel){
         const end=dest+4*(flatR-x);
         if(veil||sharp!==scene)for(let i=dest;i<end;i+=4){
           pix[i]=sharp[i]*clear+blurred[i]*soft+251*veil;
           pix[i+1]=sharp[i+1]*clear+blurred[i+1]*soft+251*veil;
           pix[i+2]=sharp[i+2]*clear+blurred[i+2]*soft+254*veil;
         }
         x=flatR-1;dest=end-4;continue;
       }
       const ox=x+.5-cx,dx=Math.abs(ox)-edgeX,hd=Math.max(0,dx);
       const n=hd&&vd?Math.sqrt(hd*hd+vd*vd):hd+vd,d=rad-n-Math.min(0,Math.max(dx,dy));
       if(d<=-.86)continue;
       if(d>=bevel){
         if(veil||sharp!==scene)for(let c=0;c<3;c++)pix[dest+c]=sharp[dest+c]*clear+blurred[dest+c]*soft+milk[c]*veil;
         continue;
       }
       const profile=hd===0?row:vd===0?(columns[x-x1]??={}):null;
       ray(opt,ox/ratio,oy/ratio,Math.sign(ox)*hd/ratio,Math.sign(oy)*vd/ratio,n/ratio,
         r.width,r.height,radius,bevel/ratio,depth/ratio,false,false,disk?-1:1,profile,view);
       const sx=Math.min(right,Math.max(left,x+opt.x*ratio)),sy=Math.min(bottom,Math.max(top,y+opt.y*ratio));
       const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy;
       const tl=4*(iy*W+ix),tr=ix===W-1?tl:tl+4,bl=iy===H-1?tl:tl+4*W,br=bl+tr-tl;
       const a0=(1-fy)*(1-fx),a1=(1-fy)*fx,a2=fy*(1-fx),a3=fy*fx;
       const t=Math.min(1,.5+d/1.72),coverage=t*t*(3-2*t);
       const gain=(1-opt.shadow)*(1-opt.shine);
       const transmitted=scene!==sharp ? .65*smooth((opt.f-.16)/.72) : 0;
       const split=power && clear && opt.offset>.4 ? Math.min(dispersion,1/opt.offset) : 0;
       for(let c=0;c<3;c++){
         let color=sharp[tl+c]*a0+sharp[tr+c]*a1+sharp[bl+c]*a2+sharp[br+c]*a3;
         if(split && c!==1){
           const scale=ratio*(1+(1-c)*split);
           const side=channel(Math.min(right,Math.max(left,x+opt.x*scale)),
             Math.min(bottom,Math.max(top,y+opt.y*scale)),c);
           color+=Math.max(-.064*255,Math.min(.064*255,side-color));
         }
         const haze=blurred[tl+c]*a0+blurred[tr+c]*a1+blurred[bl+c]*a2+blurred[br+c]*a3;
         let light=color*clear+haze*soft;
         if(transmitted){
           const original=scene[tl+c]*a0+scene[tr+c]*a1+scene[bl+c]*a2+scene[br+c]*a3;
           light+=transmitted*(original*(1-veil)-light);
         }
         rgb[c]=(light+milk[c]*veil)*gain+255*opt.shine;
       }
       if(power&&d<19*ratio)highlight(rgb,dest,power,Math.max(0,d)/ratio,opt,radius,sx,sy,ratio,x,y,veil);
       for(let c=0;c<3;c++)pix[dest+c]+=coverage*(rgb[c]-pix[dest+c]);
     }
   }
 }
 return {frame,tile,restore,paint:(ctx,x=0,width=W,height=H)=>ctx.putImageData(out,-x,0,x,0,width,height)};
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
   const l=Math.ceil((r.left+rad)*sx)+2,t=Math.ceil((Math.max(a.top,r.top)+rad)*sy)+2;
   const b=Math.floor((Math.min(a.bottom,r.bottom)-rad)*sy)-2,q=Math.floor((r.right-rad)*sx)-2;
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
 return clips;
}

 let surface,soft,backdrop,radiance;
 let w=1,h=1,res=1,gl=null,base,loc,gen='',ctx2;
 let previous,texel=1;
 const vert=`#version 300 es
 out vec2 px;
 flat out vec2 view,lightDir;
 flat out float stretch,plate;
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
   px=rect.xy+unit*rect.zw+(1.-2.*unit)*pad;
   // 판 안에서 변하지 않는 값은 모서리에서만 계산한다.
   // 도크는 어디에 놓여도 제 중심을 기준으로 빛을 받는다.
   view=dock>0. ? vec2(0.) : (2.*rect.xy+rect.zw)/size-1.;
   view*=inversesqrt(1.+dot(view,view));
   float angle=dot(view,vec2(.32,-.18));
   lightDir=vec2(.56-.83*angle,.83+.56*angle)*inversesqrt(1.+angle*angle);
   stretch=(rect.z-rect.w)/(rect.z+rect.w);
   plate=1.-2.*radius/min(rect.z,rect.w);
   gl_Position=vec4((px-frame.xy)/frame.zw*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 // 평면은 광선 셰이더와 분리해 모바일 GPU에서도 큰 판 전체에
 // 가장자리 조명 계산용 레지스터와 텍스처를 할당하지 않게 한다.
 const flat=`#version 300 es
 precision highp float;
 in vec2 px;
 out vec4 outCol;
 uniform vec2 size;
 uniform sampler2D photo,soft,bg;
 uniform float radius,veil;
 uniform vec4 tint;
 void main(){
   vec2 uv=px/size;
   if(radius<0.){outCol=texture(bg,uv);return;}
   vec3 center=mix(textureLod(photo,uv,0.).rgb,textureLod(soft,uv,0.).rgb,smoothstep(0.,.62,veil));
   outCol=vec4(mix(mix(center,vec3(251.,251.,254.)/255.,veil),tint.rgb,tint.a),1.);
 }`;
 const frag=`#version 300 es
 precision highp float;
 in vec2 px;
 flat in vec2 view,lightDir;
 flat in float stretch,plate;
 out vec4 outCol;
 uniform vec4 rect;
 uniform vec2 size;
 uniform sampler2D photo,soft,environment;
 uniform float radius,pixel,veil,power,restoreLight,dock;
 uniform vec4 tint;
 uniform vec2 open;
 const vec3 LUMA=vec3(.23,.64,.13);
 const float spread=${dispersion.toFixed(3)};
 float peak(float x) {
   float t=max(0.,1.-x*x);
   return t*t;
 }
 vec2 sourceAt(vec2 p){
   if(dock==0. && max(rect.z,rect.w)-2.*radius<1.)return (rect.xy+p)/size;
   return (rect.xy+clamp(p,vec2(.5*pixel),rect.zw-.5*pixel))/size;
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
 void main(){
   // Xieca glass.frag의 광선과 반사. 좌표는 화면의 왼쪽 위부터 CSS px다.
   vec2 halfSize=rect.zw*.5;
   vec2 a=px-rect.xy-halfSize;
   // 화면 끝에 붙은 시트는 열린 방향으로 계속 이어진다.
   vec2 core=halfSize-radius;
   vec2 edge=a-clamp(a,-core-vec2(0.,radius*open.x),core+vec2(0.,radius*open.y));
   float len=length(edge);
   vec2 n=edge/max(.001,len);
   float sd=len+min(max(abs(a.x)-core.x,abs(a.y)-core.y),0.)-radius;
   if(sd>=.86*pixel)discard;
   float coverage=1.-smoothstep(-.86*pixel,.86*pixel,sd);
   float d=max(0.,-sd);
   bool plain=dock==0.;
   float bevel=plain?min(.90*radius,43.):min(.80*radius,28.);
   bool disk=plain && max(rect.z,rect.w)-2.*radius<1.;
   float f=clamp(1.-d/max(.5,bevel),0.,1.);
   float s=f*f*(plain?2.32-1.32*f:1.50-.50*f);
   float c=sqrt(max(0.,1.-s*s));
   float st=s/1.48;
   float ct=sqrt(1.-st*st);
   float depth=1.48*radius*100./76.;
   float offset=depth*(.565+.435*c)*(s*ct-c*st)/max(.001,c*ct+s*st);
   vec2 tangent=vec2(-n.y,n.x);
   float along=dot(a/halfSize,tangent);
   float sweep=plain
     ? along*(.32-.12*along*along)+(.24+.29*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(-.015-.34*f*f*f)
     : along*(.82-.28*along*along)+(.20+.28*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(.22-.40*f);
   // 같은 위치의 배경은 항상 같은 곳으로 굽힌다. 화면 중심에 대한
   // 입사 방향은 한 판 안에서 일정하고, 접선은 곡면을 따라 변한다.
   float tilt=dot(n,view), skew=dot(tangent,view);
   float shoulder=4.*f*(1.-f), diagonal=2.*n.x*n.y;
   float turn=disk?1.:smoothstep(0.,1.,1.38*along*along+diagonal*diagonal);
   if(disk){
     offset*=.80*(1.+(.10*diagonal-.29*tilt)*(.42+.58*shoulder));
     sweep+=(.48*skew-.20*diagonal)*(.34+.66*shoulder);
   }else{
     float end=max(0.,stretch*(n.x*n.x-n.y*n.y));
     float fold=turn*(.45+.55*shoulder);
     offset*=1.+shoulder*(.26*turn+.14*end-.21*turn*tilt-plate*(.52-.28*tilt));
     sweep+=fold*(.54*skew-.62*along+.36*diagonal*stretch)+.21*end*shoulder
       +plate*shoulder*(.54*skew+.34*along-.46*tilt);
   }
   vec2 ray=(n+tangent*sweep)*inversesqrt(1.+sweep*sweep)*(disk?-offset:offset);
   vec2 p=halfSize+a-ray, uv=sourceAt(p);
   vec3 sharp=texture(photo,uv,-.7).rgb;
   // 세 광선은 같은 밉맵을 쓴다. 이동 폭은 한쪽당 CSS 1px 이내,
   // 색 변화는 16/255 안팎으로 제한해 흑백 사진의 가는 선을 보호한다.
   vec2 dx=dFdx(uv)*exp2(-.7),dy=dFdy(uv)*exp2(-.7);
   // 한 출력 화소가 원본 한 화소보다 넓게 읽는 곳은 밉맵과 비등방 필터에 맡긴다.
   vec2 texels=vec2(textureSize(photo,0));
   float reach=max(length(dFdx(uv)*texels),length(dFdy(uv)*texels));
   vec3 detail=veil<.62 && reach<1.8 ? (fine(uv)-sharp)*(1.-smoothstep(1.2,1.8,reach)) : vec3(0.);
   if(spread>0. && power>0. && offset>.4 && veil<.62){
     vec2 shift=ray*(plain?min(spread,1./offset):min(.22,3.2/max(.01,depth*.625)));
     vec2 sides=vec2(textureGrad(photo,sourceAt(p-shift),dx,dy).r,
                     textureGrad(photo,sourceAt(p+shift),dx,dy).b);
     if(plain)sharp.rb+=clamp(sides-sharp.rb,-.064,.064);
     else sharp.rb=mix(sharp.rb,sides,power*.804*peak((d-1.65)/4.1));
   }
   sharp+=detail;
   vec3 haze=texture(soft,uv).rgb;
   vec3 scene=mix(sharp,haze,smoothstep(0.,.62,veil));
   if(plain && restoreLight>0. && f>.16)
     scene=mix(scene,textureLod(environment,uv,0.).rgb,.65*smoothstep(.16,.88,f));
   vec3 rgb=mix(scene,vec3(251.,251.,254.)/255.,veil);
   rgb=mix(rgb,tint.rgb,tint.a);
   if(f>0.){
     float line=exp(-d/.52);
     float spec=pow(min(1.,abs(dot(n,lightDir)+along*.28)),5.);
     float gleam=clamp(.1+spec*.92+smoothstep(.15,.65,-n.y)*.26,0.,1.);
     float inner=exp(-abs(d-1.04)/2.08)*(.038+.057*max(n.y,0.));
     rgb*=1.-line*(1.-gleam)*.37-smoothstep(0.,1.,f*1.65)*.045*(1.-spec)-inner;
     rgb=mix(rgb,vec3(1.),clamp(line*gleam+.099*spec*f*f+.036*(1.-n.y)*f,0.,1.));
     if(plain && spread>0. && power>0. && d<19.){
       // 바깥 환경의 반사각도 곡률에 따라 변한다. 유리 중앙은 건드리지 않는다.
       float path=min(radius*.90,36.)*(.26+f*f*(.52+.42*turn));
       vec3 outer=textureLod(environment,(px+(n+tangent*sweep)*path)/size,0.).rgb;
       vec3 mid=textureLod(environment,uv,0.).rgb;
       vec3 contrast=abs(outer-mid);
       float edgeSpan=max(contrast.r,max(contrast.g,contrast.b));
       float slope=abs(dot(outer-mid,LUMA));
       float reflection=power*peak(d/min(19.,radius*.72))*(.28+.56*turn)
         *smoothstep(.025,.245,edgeSpan)*smoothstep(.18,.50,slope/max(.003,edgeSpan));
       rgb=mix(rgb,outer,reflection);
       float crest=4.*veil*(1.-veil)*power*peak((d-3.)/16.)*smoothstep(.025,.305,edgeSpan);
       rgb=mix(rgb,min(vec3(1.),mid*1.15+outer*.19),(.34+.25*turn)*crest*smoothstep(0.,.35,f));
       if(d<11.86){
         // 실제 굴절점의 양쪽 환경광을 읽는다. 고정된 색상표나 시간 축은 없다.
         vec2 axis=ray/max(offset,.001);
         vec2 lobe=axis*clamp(radius*.39,6.,19.)*(.37+.63*f)*(1.+.55*turn)/size;
         vec3 nearRay=textureLod(environment,uv+lobe,0.).rgb;
         vec3 farRay=textureLod(environment,uv-lobe,0.).rgb;
         vec2 tangentLobe=vec2(-lobe.y,lobe.x)*(.73*size.yx/size);
         vec3 leftRay=textureLod(environment,uv+tangentLobe,0.).rgb;
         vec3 rightRay=textureLod(environment,uv-tangentLobe,0.).rgb;
         vec3 across=max(abs(leftRay-mid),abs(rightRay-mid));
         vec3 axial=max(abs(nearRay-mid),abs(farRay-mid));
         float side=.68*smoothstep(0.,.20,max(across.r,max(across.g,across.b))-max(axial.r,max(axial.g,axial.b)));
         nearRay=mix(nearRay,leftRay,side);
         farRay=mix(farRay,rightRay,side);
         vec3 front=textureLod(environment,px/size,0.).rgb;
         vec3 low=min(min(front,mid),min(farRay,nearRay));
         vec3 high=max(max(front,mid),max(farRay,nearRay));
         vec3 span=high-low;
         float strength=smoothstep(.006,.138,max(span.r,max(span.g,span.b)));
         float chroma=smoothstep(.04,.26,max(mid.r,max(mid.g,mid.b))-min(mid.r,min(mid.g,mid.b)));
         vec3 split=vec3(farRay.r-mid.r,0.,nearRay.b-mid.b);
         split+=vec3(dot(farRay-mid,LUMA),0.,dot(nearRay-mid,LUMA))*.90;
         vec4 light=vec4(dot(nearRay,LUMA),dot(farRay,LUMA),dot(mid,LUMA),dot(front,LUMA));
         float flux=max(max(light.x,light.y),max(light.z,light.w))-min(min(light.x,light.y),min(light.z,light.w));
         float transmittance=.12+.88*smoothstep(.10,.50,flux/max(.003,max(span.r,max(span.g,span.b))));
         float gain=power*strength*(.16+.84*chroma)*transmittance;
         float band=peak((d-1.97)/3.93);
         vec3 radiance=max(vec3(0.),mid-.46*low);
         vec3 dispersed=clamp(mid+.59*radiance+2.20*split,0.,1.);
         rgb=mix(rgb,max(rgb*.74,dispersed),gain*band*.92);
         float focus=clamp(dot(mid-.5*(nearRay+farRay),LUMA)*4.,0.,1.);
         vec3 ridge=max(mid-.5*(nearRay+farRay),vec3(0.));
         float pool=peak((d-2.12)/9.7);
         vec3 energy=pool*(gain*(.70*max(vec3(0.),mid-front)+1.72*ridge)+chroma*power*focus*.42*mid*transmittance);
         // 같은 광원 표본으로 명암 경계의 집광을 계산한다. 단색에서는 0이다.
         float caustic=power*pool*(.26+.39*turn)*smoothstep(.035,.355,abs(light.x-light.y));
         energy+=caustic*max(vec3(0.),(light.x>light.y?nearRay:farRay)-mid);
         rgb+=(1.-rgb)*energy/(.64+energy);
         rgb=mix(rgb,vec3(1.),gain*peak((d-.68)/1.42)*(.14+.50*focus));
         // 광원과 무관하게 남는 흰 반사도 주변 밝기를 따른다.
         float white=power*spec*(.38+.48*dot(high,LUMA))*(.71+.29*strength);
         float glint=crest*spec*(.55*peak((d-.82)/1.39)+.20*peak((d-2.2)/7.8));
         rgb=mix(rgb,vec3(1.),min(1.,white*(.84*peak((d-.80)/1.35)+.16*peak((d-1.32)/6.))+glint));
       }
     }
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
   const material=['rect','size','radius','photo','soft','bg','pixel','veil','power','environment','restoreLight','inset','frame','dock','tint','open'];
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
 function rect(x,y,width,height,radius){
   // 45도 모서리까지 굴절 폭 바깥인 평면만 잘라 낸다. 원형은 전부 곡면이다.
   const center=radius-.70*Math.max(0,radius-43)+texel;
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
     rect(x,y,width,height,rad);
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
     const seen=entry.wash&&renderGL?{top:0,left:0,right:innerWidth,bottom:innerHeight}:origin;
     if(!area.width||!area.height || area.bottom<seen.top || area.top>seen.bottom ||
        area.left>seen.right||area.right<seen.left)continue;
     const r={left:(area.left-origin.left)*factorX, top:(area.top-origin.top)*factorY,
              width:area.width*factorX, height:area.height*factorY};
     r.right=r.left+r.width;
     r.bottom=r.top+r.height;
     if(entry.wash&&renderGL){
       const width=el.clientWidth,height=el.clientHeight,style=getComputedStyle(el);
       if(!width||!height)continue;
       const px=v=>parseFloat(v)*(v.endsWith('%')?Math.min(width,height)/100:1)||0;
       const top=px(style.borderTopLeftRadius),bottom=px(style.borderBottomLeftRadius);
       docks.push({layer:entry.wash,x:r.left+el.clientLeft,y:r.top+el.clientTop,width,height,
         rad:Math.min(Math.max(top,bottom,1),width/2,height/2),open:[top?0:1,top&&!bottom?1:0]});
       continue;
     }
     if(entry.wash){
       paintBacking(entry.wash,gen,surface,soft,w,h,r.left+el.clientLeft,r.top+el.clientTop,
         el.clientWidth,el.clientHeight,veil);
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
     const tint=[...(light?[243,249,255]:[7,21,42]).map(c=>c/255),shadeAlpha(light,veil,state.contrast)];
     for(const dock of docks){
       const {layer,x,y,width,height,rad,open}=dock;
       const at=[key,epoch,state.contrast,x,y,width,height,rad,open].join('/');
       if(layer.dataset.at!==at)spoiled.push(paintDock(dock,at,tint));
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
 return {setup,draw,get accelerated(){return !!gl},dispose(){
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
  if(dead)throw new Error('Xieca Glass was destroyed');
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
global.XiecaGlass=Object.freeze({mount,version:'2.1.0'});
})(window);

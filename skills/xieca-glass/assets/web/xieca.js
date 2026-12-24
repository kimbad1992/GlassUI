/** Xieca Glass 2.0 | 실제 배경, 굴절 유리, 전경을 별도 레이어에서 합성한다.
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
  function legibility(light, veil, contrast) {
    if (light) return contrast ? 'rgb(243 249 255 / .11)' : 'transparent';
    const shade = .96 * Math.max(0, veil - .035) - .40 * Math.max(0, veil - .25) ** 2;
    return `rgb(7 21 42 / ${shade + (contrast ? .14 : 0)})`;
  }

  // 손잡이와 도크는 실제로 밑을 지나가는 그림을 분산한다. 좌표 지도 B는
  // 가장자리에서의 혼합률만 담고 화면의 색이나 반사 이미지를 보관하지 않는다.
  let spectralPower = dispersion ? .75 : 0;
  function maskMatrix(power) {
    return '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 ' + power + ' 0 0';
  }
  function opacity(el, percent, contrast = false) {
    if (!Number.isFinite(percent)) throw new TypeError('Use a percentage from 0 to 100');
    const a = clamp(percent, 0, 100) / 100;
    const next = dispersion && !contrast ? 1 - a * a : 0;
    if (next !== spectralPower) {
      spectralPower = next;
      for (const data of distortions.values()) data.mask?.setAttribute('values', maskMatrix(next));
    }
    el.style.setProperty('--xg-veil', String(a));
    requestPaint();
    el.style.setProperty('--xg-frost', (4.65 * smooth(clamp(a / .62, 0, 1))).toFixed(3) + 'px');
  }

  function create(tag, attrs) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }

  // 모든 입력은 중심 기준 CSS px. Canvas 2D와 SVG가 같은 광선과 반사광을 쓴다.
  // 매 픽셀마다 새 객체를 만들지 않도록 결과는 호출자가 한 번만 준비한다.
  // 바탕은 화면 전체를 읽을 수 있고 조작부는 바로 아래의 합성 영역만 읽을 수 있다.
  // shape 0 = 조작부, 1 = 넓은 유리판, -1 = 바깥의 빛을 모으는 구면.
  function ray(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent, shape=0) {
    out.shadow = out.shine = out.offset = out.f = out.spec = 0;
    let sx = cap ? -.13 * u : 0, sy = cap ? -.13 * v : 0;
    if (len > r - bevel && len > 0) {
      const nx = ex / len, ny = ey / len;
      const f = Math.min(1, 1 - (r - len) / bevel);
      const s = f * f * (shape ? 2.32 - 1.32 * f : 1.50 - .50 * f), c = Math.sqrt(Math.max(0, 1 - s * s));
      const st = s / 1.48, ct = Math.sqrt(1 - st * st);
      const offset = depth * (.565 + .435 * c) * (s * ct - c * st) / (c * ct + s * st);
      const along = -ny * 2 * u / width + nx * 2 * v / height;
      out.offset = offset * (shape < 0 ? .8 : 1); out.f = f;
      const sweep = shape
        ? along * (.32 - .12 * along * along) + (.24 + .29 * f) * nx * ny
          + (ny * ny - nx * nx) * (-.015 - .34 * f * f * f)
        : along * (.82 - .28 * along * along) + (.20 + .28 * f) * nx * ny
          + (ny * ny - nx * nx) * (.22 - .40 * f);
      const ray = (shape < 0 ? -out.offset : out.offset) / Math.sqrt(1 + sweep * sweep);
      sx -= (nx - ny * sweep) * ray;
      sy -= (ny + nx * sweep) * ray;
      // Specular light is a separate transparent ring, above the user's tint.
      const d = Math.max(0, r - len), f2 = f * f;
      const line = Math.exp(-d / .52);
      const spec = Math.pow(Math.min(1, Math.abs(nx * .56 + ny * .83 + along * .28)), 5);
      const gleam = clamp(.1 + spec * .92 + (ny <= -.4 ? .26 : 0), 0, 1);
      const inner = Math.exp(-Math.abs(d - 1.04) / 2.08) * (.038 + .057 * Math.max(ny, 0));
      const shadow = line * (1 - gleam) * .37 + smooth(Math.min(1, f * 1.65)) * .045 * (1 - spec) + inner;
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
  function vectors(width, height, corner, cap, accent, flat, knob) {
    const r = Math.min(width / 2, height / 2, corner);
    // 가느다란 막대 위의 손잡이는 얕은 확대 렌즈다. 막대를 유리 끝까지 늘리지 않는다.
    const depth = (knob ? .33 : cap ? 1.82 : 1.48) * r * 100 / 76;
    const bevel = Math.max(.5, Math.min(r * .80, cap ? 16 : 28));
    const range = depth * .625 + ((cap ? .065 : knob ? .050 : 0) * Math.max(width, height));
    const density = Math.min(devicePixelRatio || 1, 3, Math.sqrt(340000 / (width * height)));
    const canvas = document.createElement('canvas');
    const w = canvas.width = Math.max(1, Math.round(width * density));
    const h = canvas.height = Math.max(1, Math.round(height * density));
    const ctx = canvas.getContext('2d');
    const map = ctx.createImageData(w, h);
    const rim = ctx.createImageData(w, h);
    const split = dispersion ? Math.min(.22, 3.2 / range) : 0;
    const out = {};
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
        if (len <= r) ray(out, u, v, ex, ey, len, width, height, r, bevel, depth, cap, accent);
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
        map.data[index + 3] = native || len <= r ? 255 : 0;
      }
    }
    let url;
    if (native) {
      ctx.putImageData(map, 0, 0);
      url = canvas.toDataURL();
    }
    ctx.putImageData(rim, 0, 0);
    return {url, map, split, rim: knob ? canvas : null, edge: canvas.toDataURL(), scale: range * 255 / 127};
  }

  function retain(key, width, height, radius, cap, accent, flat, knob) {
    if (distortions.has(key)) {
      const cached = distortions.get(key);
      cached.refs++;
      return cached;
    }
    const {url, edge, split, scale, map, rim} = vectors(width, height, radius, cap, accent, flat, knob);
    if (!native) {
      const data = {key, edge, split, scale, map, rim, refs:1};
      distortions.set(key,data);
      return data;
    }
    const id = 'xg-displacement-' + (++sequence);
    const svg = create('svg', {width: 0, height: 0, 'aria-hidden': 'true', focusable: false});
    svg.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none';
    const defs = create('defs', {});
    const filter = create('filter', {id, x: 0, y: 0, width, height,
      filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB'});
    filter.append(create('feImage', {href: url, width, height, preserveAspectRatio: 'none', result: 'map'}));
    const neutral = create('feComponentTransfer', {in: 'map', result: 'centered'});
    for (const ch of ['R', 'G']) neutral.append(create('feFunc' + ch, {type:'linear', slope:1, intercept:-.5 / 255}));
    filter.append(neutral);
    function bend(factor, result) {
      filter.append(create('feDisplacementMap', {
        in:'SourceGraphic', in2:'centered', scale:scale*factor,
        xChannelSelector:'R', yChannelSelector:'G', result
      }));
    }
    bend(1,'base');
    let mask;
    if (split) {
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
    if (width*height<50000) filter.append(create('feGaussianBlur',{stdDeviation:knob ? .33 : .40,edgeMode:'duplicate'}));
    defs.append(filter); svg.append(defs); document.body.append(svg);
    const data = {id, svg, edge, mask, key, rim, refs: 1};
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
    el.style.removeProperty('--xg-rim');
    el.removeAttribute('data-xg-optics');
  }
  function mountPane(el) {
    if (panes.has(el)) return panes.get(el);
    let ref;
    function refresh() {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h || opaque.matches) {
        clearPane(el);
        drop(ref); ref = null;
        return;
      }
      const cap = el.classList.contains('xg-lens');
      const style = getComputedStyle(el);
      const px = corner => parseFloat(corner) * (corner.endsWith('%') ? Math.min(w,h) / 100 : 1);
      const top = px(style.borderTopLeftRadius), bottom = px(style.borderBottomLeftRadius);
      const flat = !top ? 'top' : !bottom ? 'bottom' : '';
      const r = Math.min(Math.max(top,bottom,1), w / 2, h / 2);
      const knob = el.parentElement.matches('[data-xg-opacity],[data-xg-switch]');
      const accent = knob || el.classList.contains('xg-accent');
      const key = [w,h,r,cap,accent,flat,knob,devicePixelRatio].join('/');
      if (ref && ref.key === key) return;
      const prev = ref;
      ref = retain(key, w, h, r, cap, accent, flat, knob);
      if (native) el.style.setProperty('--xg-warp', 'url(#' + ref.id + ')');
      el.style.setProperty('--xg-rim', 'url("' + ref.edge + '")');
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
  const native = CSS.supports('backdrop-filter','url(#xg)') && /Chrom(e|ium)\//.test(navigator.userAgent);
  root.dataset.xg = native ? 'svg' : 'canvas';
  const watcher = new ResizeObserver(list => {
    for (const {target} of list) panes.get(target)?.refresh();
    requestPaint();
  });
  const mounted = new Set();
  const opaque = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
  let dpr = devicePixelRatio;
  function refreshAll() {
    for (const el of mounted) panes.get(el)?.refresh();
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
  function distort(out,src,field,w,h,left,top,kw,kh,width,height,frosted) {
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
        const sx=x+dx*dxScale, sy=y+dy*dyScale;
        const mix=map.data[j+2]/255*spectralPower;
        const k=(y*W+x)*4;
        for(let i=0;i<4;i++){
          let value=sample(sx,sy,i);
          if(mix && (i===0||i===2)){
            const delta=(1-i)*field.split;
            value+=mix*(sample(sx+dx*dxScale*delta,sy+dy*dyScale*delta,i)-value);
          }
          out.data[k+i]=value;
        }
      }
    }
  }

  // 모바일 메뉴와 대화상자의 가림판에는 같은 프레임의 같은 위치에 있는 배경만 그린다.
  // Chromium은 그 위의 CSS 필터가, 그 밖의 환경은 아래 캔버스가 한 번만 굴절시킨다.
  function paintBacking(layer,gen,surface,soft,w,h,x,y,width,height,veil) {
    const field=panes.get(layer.nextElementSibling)?.field;
    const key=[gen,x,y,width,height,native?'svg':veil,spectralPower,field?.key].join('/');
    if(layer.dataset.at===key)return;
    const W=layer.width=Math.ceil(width*surface.width/w);
    const H=layer.height=Math.ceil(height*surface.height/h);
    const g=layer.getContext('2d',{alpha:false,willReadFrequently:!native});
    const draw=src=>g.drawImage(src,x*src.width/w,y*src.height/h,width*src.width/w,height*src.height/h,0,0,W,H);
    draw(surface);
    if(!native&&field){
      if(veil>0){
        g.globalAlpha=smooth(Math.min(1,veil/.62));
        draw(soft);
        g.globalAlpha=1;
      }
      const out=g.getImageData(0,0,W,H);
      distort(out,out.data.slice(),field,width,height,0,0,width,height,width,height,false);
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
      const veil=source===bg?parseFloat(css.getPropertyValue('--xg-veil')):0;
      const tint=css.getPropertyValue('--xg-legibility').trim();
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
      const W = canvas.width = Math.round(w*scale), H = canvas.height = Math.round(h*scale);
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
  const passX = document.createElement('canvas'), passY = document.createElement('canvas');
  function diffuse(source, width, height, amount, precise = false) {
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
    const mask=document.createElement('canvas');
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
function draw(ctx,width,height,light,scale,captureLight) {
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
      captureLight?.(ctx.canvas);
      const shade=ctx.createLinearGradient(0,0,0,Math.min(height*.4,190));
      shade.addColorStop(.32,light?'#f2f6ff84':'#05132771');
      shade.addColorStop(1,light?'#f2f6ff52':'#0611243d');
      ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
      balancePhoto(ctx,width,height,light);
    }
  }
  return {draw,diffuse,balancePhoto,get hasImage(){return isPhoto(state.background)}};
})();

const renderer=(()=>{
const RasterLens=(()=>{
 let scene,sharp,blurred,environment,out,pix,W,H,baseKey;
 function frame(raw,soft,ctx,key,under,light){
   if(baseKey!==key||!out){
     W=raw.width; H=raw.height;
     sharp=raw.getContext('2d').getImageData(0,0,W,H).data;
     scene=under===raw?sharp:under.getContext('2d').getImageData(0,0,W,H).data;
     blurred=soft.getContext('2d').getImageData(0,0,W,H).data;
     environment=light?light.getContext('2d').getImageData(0,0,W,H).data:scene===sharp?blurred:scene;
     out=ctx.createImageData(W,H); pix=out.data; baseKey=key;
   }
   pix.set(scene);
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
 const left=[0,0,0],right=[0,0,0];
 const delta=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]),Math.abs(a[2]-b[2]));
 const luma=c=>c[0]*.23+c[1]*.64+c[2]*.13;
 function sample(src,out,x,y){
   x=Math.min(W-1,Math.max(0,x));y=Math.min(H-1,Math.max(0,y));
   const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy;
   const a=4*(iy*W+ix),b=ix===W-1?a:a+4,d=iy===H-1?a:a+4*W;
   for(let c=0;c<3;c++)out[c]=((src[a+c]*(1-fx)+src[b+c]*fx)*(1-fy)+
      (src[d+c]*(1-fx)+src[d+b-a+c]*fx)*fy)/255;
 }
 function highlight(rgb,i,power,d,normal,radius,sx,sy,ratio){
   const src=environment;
   const width=Math.max(6,Math.min(19,radius*.39))*(.37+.63*normal.f)*ratio/Math.max(.001,normal.offset);
   // ray()가 반환하는 이동량은 셰이더의 -ray다.
   const dx=normal.x*width,dy=normal.y*width;
   sample(src,mid,sx,sy);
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
   const glare=gain*peak((d-.68)/1.42)*(.14+.5*focus);
   const white=power*normal.spec*(.38+.48*luma(high))*(.71+.29*strength)
     *(.84*peak((d-.80)/1.35)+.16*peak((d-1.32)/6));
   for(let c=0;c<3;c++){
     const split=c===0?far[0]-mid[0]+.90*(lf-lm):c===2?near[2]-mid[2]+.90*(ln-lm):0;
     const light=mid[c]+.59*(mid[c]-.46*low[c])+2.20*split;
     let v=rgb[c]/255;
     v+=band*(Math.max(.74*v,Math.min(1,light))-v);
     const ridge=Math.max(0,mid[c]-.5*(near[c]+far[c]));
     const energy=pool*(gain*(.70*Math.max(0,mid[c]-front[c])+1.72*ridge)+chroma*power*focus*.42*mid[c]*transmittance);
     v+=(1-v)*energy/(.64+energy);
     rgb[c]=255*(1-(1-v)*(1-glare)*(1-white));
   }
 }
 function tile(r,radius,ratio,veil,power){
   const x0=r.left*ratio,y0=r.top*ratio,wide=r.width*ratio,tall=r.height*ratio;
   const x1=Math.max(0,Math.floor(x0)-1),x2=Math.min(W,Math.ceil(x0+wide)+1);
   const y1=Math.max(0,Math.floor(y0)-1),y2=Math.min(H,Math.ceil(y0+tall)+1);
   const cx=x0+wide/2,cy=y0+tall/2,rad=radius*ratio;
   // 곡면은 전체 반경에 걸쳐 휜다. 분산광을 더하는 좁은 경계와 분리한다.
   const bevel=Math.min(.90*rad,43*ratio),depth=1.48*rad*100/76;
   const disk=Math.max(r.width,r.height)-2*radius<1;
   const edgeX=wide*.5-rad,edgeY=tall*.5-rad,opt={};
   const mist=smooth(veil/.62),milk=[251,251,254];
   const clear=(1-mist)*(1-veil),soft=mist*(1-veil);
   const rgb=[0,0,0],haze=[0,0,0];
   const left=disk?0:Math.max(0,x0),top=disk?0:Math.max(0,y0);
   const right=disk?W-1:Math.min(W-1,x0+wide-1),bottom=disk?H-1:Math.min(H-1,y0+tall-1);
   for(let y=y1;y<y2;y++){
     const oy=y+.5-cy,dy=Math.abs(oy)-edgeY,vd=Math.max(0,dy);
     let dest=(y*W+x1)*4;
     for(let x=x1;x<x2;x++,dest+=4){
       const ox=x+.5-cx,dx=Math.abs(ox)-edgeX,hd=Math.max(0,dx);
       const n=hd&&vd?Math.sqrt(hd*hd+vd*vd):hd+vd,d=rad-n-Math.min(0,Math.max(dx,dy));
       if(d<=-.86)continue;
       if(d>=bevel){
         if(veil||sharp!==scene)for(let c=0;c<3;c++)pix[dest+c]=sharp[dest+c]*clear+blurred[dest+c]*soft+milk[c]*veil;
         continue;
       }
       ray(opt,ox/ratio,oy/ratio,Math.sign(ox)*hd/ratio,Math.sign(oy)*vd/ratio,n/ratio,
         r.width,r.height,radius,bevel/ratio,depth/ratio,false,false,disk?-1:1);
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
         haze[c]=blurred[tl+c]*a0+blurred[tr+c]*a1+blurred[bl+c]*a2+blurred[br+c]*a3;
         let light=color*clear+haze[c]*soft;
         if(transmitted){
           const original=scene[tl+c]*a0+scene[tr+c]*a1+scene[bl+c]*a2+scene[br+c]*a3;
           light+=transmitted*(original*(1-veil)-light);
         }
         rgb[c]=(light+milk[c]*veil)*gain+255*opt.shine;
       }
       if(power&&d<11.86*ratio)highlight(rgb,dest,power,Math.max(0,d)/ratio,opt,radius,sx,sy,ratio);
       for(let c=0;c<3;c++)pix[dest+c]+=coverage*(rgb[c]-pix[dest+c]);
     }
   }
 }
 return {frame,tile,paint:(ctx,x=0,width=W,height=H)=>ctx.putImageData(out,-x,0,x,0,width,height)};
})();

 const surface=document.createElement('canvas');
 let soft, backdrop, radiance;
 let w=1,h=1,res=1,gl=null,prog,loc={},gen='',ctx2;
 function wallpaper(light,limit){
   const canvas=surfaceCanvas;
   const g=surface.getContext('2d',{alpha:false});
   surface.width=canvas.width;surface.height=canvas.height;
   g.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
   radiance=null;
   Wallpaper.draw(g,w,h,light,res,dispersion?source=>{
     // 광원은 저주파만 보존해 옷감, 글자 같은 가는 무늬에 가짜 색이 생기지 않게 한다.
     const env=Wallpaper.diffuse(source,w,h,4.65,!gl);
     radiance=document.createElement('canvas');
     radiance.width=gl?env.width:canvas.width;
     radiance.height=gl?env.height:canvas.height;
     radiance.getContext('2d',{alpha:false}).drawImage(env,0,0,radiance.width,radiance.height);
   }:null);
   // 가는 물빛 띠가 숫자 뒤를 지나도 글자 대비를 유지한다. 유리 안만 노출을
   // 보정하고 바깥의 원래 색과 밝기, 가장자리에서 읽는 원본 해상도는 보존한다.
   backdrop=surface;
   if(limit){
     backdrop=document.createElement('canvas');
     backdrop.width=surface.width;backdrop.height=surface.height;
     backdrop.getContext('2d',{alpha:false}).drawImage(surface,0,0);
     Wallpaper.balancePhoto(g,w,h,false);
     g.globalAlpha=.16;g.drawImage(backdrop,0,0,w,h);g.globalAlpha=1;
   }
   const haze=Wallpaper.diffuse(surface,w,h,4.65,!!dispersion&&!gl);
   if(gl){soft=haze;return}
   soft??=document.createElement('canvas');
   soft.width=canvas.width;soft.height=canvas.height;
   soft.getContext('2d',{alpha:false}).drawImage(haze,0,0,soft.width,soft.height);
 }
 const vert=`#version 300 es
 in vec2 unit;
 out vec2 px;
 uniform vec4 rect;
 uniform vec2 size;
 uniform float radius,pixel;
 void main(){
   px=rect.xy+unit*rect.zw;
   // 반쯤 덮인 화소를 그릴 수 있도록 도형의 바깥 한 화소까지 처리한다.
   if(radius>0.)px+=(2.*unit-1.)*pixel;
   gl_Position=vec4(px/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 }`;
 const frag=`#version 300 es
 precision highp float;
 in vec2 px;
 out vec4 outCol;
 uniform vec4 rect;
 uniform vec2 size;
 uniform sampler2D photo,soft,bg,environment;
 uniform float radius,pixel,veil,power,restoreLight;
 const vec3 LUMA=vec3(.23,.64,.13);
 const float spread=${dispersion.toFixed(3)};
 float peak(float x) {
   float t=max(0.,1.-x*x);
   return t*t;
 }
 vec2 sourceAt(vec2 p){
   if(max(rect.z,rect.w)-2.*radius<1.)return (rect.xy+p)/size;
   return (rect.xy+clamp(p,vec2(.5*pixel),rect.zw-.5*pixel))/size;
 }
 void main(){
   if(radius<0.){outCol=texture(bg,px/size);return;}
   // Xieca glass.frag의 광선과 반사. 좌표는 화면의 왼쪽 위부터 CSS px다.
   vec2 halfSize=rect.zw*.5;
   vec2 a=px-rect.xy-halfSize;
   vec2 edge=a-clamp(a,-halfSize+radius,halfSize-radius);
   float len=length(edge);
   vec2 n=edge/max(.001,len);
   float sd=len+min(max(abs(a.x)-halfSize.x+radius,abs(a.y)-halfSize.y+radius),0.)-radius;
   if(sd>=.86*pixel)discard;
   float coverage=1.-smoothstep(-.86*pixel,.86*pixel,sd);
   float d=max(0.,-sd);
   float bevel=min(.90*radius,43.);
   bool disk=max(rect.z,rect.w)-2.*radius<1.;
   float f=clamp(1.-d/max(.5,bevel),0.,1.);
   float s=f*f*(2.32-1.32*f);
   float c=sqrt(max(0.,1.-s*s));
   float st=s/1.48;
   float ct=sqrt(1.-st*st);
   float depth=1.48*radius*100./76.;
   float offset=depth*(.565+.435*c)*(s*ct-c*st)/max(.001,c*ct+s*st);
   vec2 tangent=vec2(-n.y,n.x);
   float along=dot(a/halfSize,tangent);
   float sweep=along*(.32-.12*along*along)+(.24+.29*f)*n.x*n.y
              +(n.y*n.y-n.x*n.x)*(-.015-.34*f*f*f);
   if(disk)offset*=.80;
   vec2 ray=(n+tangent*sweep)*inversesqrt(1.+sweep*sweep)*(disk?-offset:offset);
   vec2 p=halfSize+a-ray, uv=sourceAt(p);
   vec3 sharp=texture(photo,uv,-.35).rgb;
   // 세 광선은 같은 밉맵을 쓴다. 이동 폭은 한쪽당 CSS 1px 이내,
   // 색 변화는 16/255 안팎으로 제한해 흑백 사진의 가는 선을 보호한다.
   vec2 dx=dFdx(uv)*exp2(-.35),dy=dFdy(uv)*exp2(-.35);
   if(spread>0. && power>0. && offset>.4 && veil<.62){
     vec2 shift=ray*min(spread,1./offset);
     vec2 sides=vec2(textureGrad(photo,sourceAt(p-shift),dx,dy).r,
                     textureGrad(photo,sourceAt(p+shift),dx,dy).b);
     sharp.rb+=clamp(sides-sharp.rb,-.064,.064);
   }
   vec3 haze=texture(soft,uv).rgb;
   vec3 scene=mix(sharp,haze,smoothstep(0.,.62,veil));
   if(restoreLight>0. && f>.16)
     scene=mix(scene,textureLod(environment,uv,0.).rgb,.65*smoothstep(.16,.88,f));
   vec3 rgb=mix(scene,vec3(251.,251.,254.)/255.,veil);
   if(f>0.){
     float line=exp(-d/.52);
     float spec=pow(min(1.,abs(dot(n,vec2(.56,.83))+along*.28)),5.);
     float gleam=clamp(.1+spec*.92+step(.4,-n.y)*.26,0.,1.);
     float inner=exp(-abs(d-1.04)/2.08)*(.038+.057*max(n.y,0.));
     rgb*=1.-line*(1.-gleam)*.37-smoothstep(0.,1.,f*1.65)*.045*(1.-spec)-inner;
     rgb=mix(rgb,vec3(1.),clamp(line*gleam+.099*spec*f*f+.036*(1.-n.y)*f,0.,1.));
     if(spread>0. && power>0. && d<11.86){
       // 실제 굴절점의 양쪽 환경광을 읽는다. 고정된 색상표나 시간 축은 없다.
       vec2 axis=ray/max(offset,.001);
       vec2 lobe=axis*clamp(radius*.39,6.,19.)*(.37+.63*f)/size;
       vec3 mid=textureLod(environment,uv,0.).rgb;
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
       rgb+=(1.-rgb)*energy/(.64+energy);
       rgb=mix(rgb,vec3(1.),gain*peak((d-.68)/1.42)*(.14+.50*focus));
       // 광원과 무관하게 남는 흰 반사도 주변 밝기를 따른다.
       float white=power*spec*(.38+.48*dot(high,LUMA))*(.71+.29*strength);
       rgb=mix(rgb,vec3(1.),white*(.84*peak((d-.80)/1.35)+.16*peak((d-1.32)/6.)));
     }
   }
   outCol=vec4(rgb,coverage);
 }`;
 function init(){
   const canvas=surfaceCanvas;
   gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'low-power'});
   if(!gl){ctx2=canvas.getContext('2d',{alpha:false});return}
   const sh=(type,src)=>{
     const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
     if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
     return s;
   };
   prog=gl.createProgram();
   gl.attachShader(prog,sh(gl.VERTEX_SHADER,vert));gl.attachShader(prog,sh(gl.FRAGMENT_SHADER,frag));
   gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
   gl.useProgram(prog);
   for(const key of ['rect','size','radius','photo','soft','bg','pixel','veil','power','environment','restoreLight'])loc[key]=gl.getUniformLocation(prog,key);
   const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
   const unit=gl.getAttribLocation(prog,'unit');gl.enableVertexAttribArray(unit);gl.vertexAttribPointer(unit,2,gl.FLOAT,false,0,0);
   for(let i=0;i<3;i++){
     gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
     for(const c of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,c,gl.CLAMP_TO_EDGE);
     for(const c of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,c,gl.LINEAR);
     gl.uniform1i([loc.photo,loc.soft,loc.bg][i],i);
   }
 }
 function rect(x,y,width,height,radius){
   gl.uniform4f(loc.rect,x,y,width,height);gl.uniform1f(loc.radius,radius);
   gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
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
   if(!enabled)return;
   // 뷰포트가 고정된 동안 스크롤 위치 때문에 재질이나 배율을 바꾸지 않는다.
   res=Math.min(devicePixelRatio||1,gl?3:2,Math.sqrt((gl?3840*2160:1920*1080)/(w*h)));
   const limit=!Wallpaper.hasImage&&!light;
   const id=[w,h,res,light,limit,revision].join('/');
   const scale=res;
   const width=Math.round(w*scale),height=Math.round(h*scale);
   if(canvas.width!==width||canvas.height!==height){
     canvas.width=width;canvas.height=height;
     if(gl)gl.viewport(0,0,width,height);
   }
   if(gen!==id){
     wallpaper(light,limit);gen=id;
     if(gl){
       gl.uniform1i(loc.bg,limit?2:0);
       gl.uniform1f(loc.restoreLight,limit?1:0);
       const env=limit?backdrop:radiance;
       gl.uniform1i(loc.environment,env?2:1);
       // 세 번째 텍스처는 보정 전의 광원이 있을 때만 유지한다.
       gl.activeTexture(gl.TEXTURE2);
       if(!env)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
       (env?[surface,soft,env]:[surface,soft]).forEach((s,i)=>{
         gl.activeTexture(gl.TEXTURE0+i);
         gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,s);
         // 큰 폭으로 압축된 유리 끝의 사진만 픽셀 면적에 맞는 해상도에서 읽는다.
         if(i===0){
           const photo=Wallpaper.hasImage||typeof state.background==='function';
           gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,photo?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
           if(photo)gl.generateMipmap(gl.TEXTURE_2D);
         }
       });
     }
   }
   if(renderCPU)RasterLens.frame(surface,soft,ctx2,id,backdrop,radiance);
   if(renderGL){
     gl.uniform2f(loc.size,w,h);
     if(dispersion)gl.uniform1f(loc.power,power);
     gl.uniform1f(loc.pixel,Math.max(w/width,h/height));
     rect(0,0,w,h,-1);
   }
const origin=canvas.getBoundingClientRect();
   const factorX=w/origin.width,factorY=h/origin.height;
   if(renderGL){
     gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
     gl.uniform1f(loc.veil,veil);
   }
   for(const [el,entry] of items){
     if(!el.matches(paneSelector) || el.parentElement?.closest(paneSelector))continue;
     const area=el.getBoundingClientRect();
     if(!area.width||!area.height || area.bottom<origin.top || area.top>origin.bottom ||
        area.left>origin.right||area.right<origin.left)continue;
     const r={left:(area.left-origin.left)*factorX, top:(area.top-origin.top)*factorY,
              width:area.width*factorX, height:area.height*factorY};
     if(entry.wash){
       paintBacking(entry.wash,gen,surface,soft,w,h,r.left+el.clientLeft,r.top+el.clientTop,
         el.clientWidth,el.clientHeight,veil);
       continue;
     }
     const style=getComputedStyle(el);
     if(style.visibility==='hidden')continue;
     const corner=style.borderTopLeftRadius;
     const radius=Math.min(parseFloat(corner)*(corner.endsWith('%')?Math.min(r.width,r.height)/100:1),r.width/2,r.height/2);
     if(!Number.isFinite(radius)||radius<.5)continue;
     if(renderCPU)RasterLens.tile(r,radius,res,veil,power);
     else rect(r.left,r.top,r.width,r.height,radius);
   }
   if(renderGL)gl.disable(gl.BLEND);
   else RasterLens.paint(ctx2);
   paintSelections(id+'/'+veil+'/'+power);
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
   listen(surfaceCanvas,'webglcontextrestored',()=>{gen='';init();request()});
 }
 return {setup,draw,dispose(){
   gl?.getExtension('WEBGL_lose_context')?.loseContext();
   gl=null;ctx2=null;soft=null;radiance=null;backdrop=null;
 }};
})();

const selected='[aria-pressed="true"],[aria-selected="true"],[aria-current]:not([aria-current="false"])';
function move(entry) {
  const {node,drop}=entry;
  const target=[...node.children].find(el=>el.matches(selected)&&el.offsetWidth);
  if (!target) {entry.slide?.cancel();drop.hidden=true;entry.last=null;return}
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
  if(list.some(m=>m.type==='attributes'||[...m.addedNodes,...m.removedNodes].some(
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
global.XiecaGlass=Object.freeze({mount,version:'2.0.0'});
})(window);

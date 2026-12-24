function snap(){
  timeLine=slotLine=sheetLine=transitionLine=null;
  t=model.dark;tab=model.tab;stretch=0;popup=+modal;padsLine=null;units=model.power.map(Number);
  if(!modal&&!overlay.hidden)endSheet();
  changed=true;revision++;
}
function accessChanged(){
  updateAccessibility();if(immediate())snap();
  revision++;runNow();
}
function eventOn(el,types,fn){for(const kind of types.split(' '))el.addEventListener(kind,fn);}
for(const m of [reduced,flat,contrast])m.addEventListener('change',accessChanged);
window.addEventListener('resize',resize);
if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(()=>{if(!g||g.w!==root.offsetWidth||g.h!==root.offsetHeight)resize()});
  observer.observe(root);
}
function scaleWatch(){
  const dpr=matchMedia('(resolution: '+(devicePixelRatio||1)+'dppx)');
  dpr.addEventListener('change',()=>{resize();scaleWatch()},{once:true});
}
scaleWatch();
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();lost=true;renderer=null;snap();runNow();
});
canvas.addEventListener('webglcontextrestored',()=>{
  lost=false;context=null;renderer=null;changed=true;runNow();queue();
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(frameId)cancelAnimationFrame(frameId);frameId=0;snap();
  }else{resize();}
});
if(document.fonts)document.fonts.ready.then(resize);
let ignored=null;
function suppress(el,e){
  const old=ignored;
  if(e.detail>0&&old&&old.el===el&&performance.now()-old.time<450){
    ignored=null;return true;
  }
  return false;
}
function down(e){
  if(!g||!ready||modal||!e.isPrimary||e.button!==0||grabbing)return;
  ignored=null;
  let kind,el;
  const b=e.target.closest('button');
  if(solar.contains(e.target)){kind='sun';el=solar;}
  else if(dock.contains(e.target)&&b){kind='tab';el=b;}
  else if(deck.contains(e.target)){
    if(e.target.closest('input,.pg-fader')||b&&b!==grip&&b!==statusButton)return;
    kind='card';el=b||deck;
  }else if(e.target===view){kind='photo';el=view;}
  else return;
  if(kind==='sun')timeLine=null;
  if(kind==='card'&&transitionLine){changed=true;transitionLine=null;paint();}
  const bounds=root.getBoundingClientRect();
  grabbing={id:e.pointerId,kind,el,x:e.clientX,y:e.clientY,start:t,box:g.box.slice(),bounds,
    offset:pan[model.wall]||[model.wall===1?.735:model.wall===2?.525:.53,.48],moved:false};
  if(kind!=='photo')el.setPointerCapture(e.pointerId);
  if(kind==='sun'||kind==='card')root.setAttribute('data-grab','');
}
function motion(e){
  const a=grabbing;if(!a||e.pointerId!==a.id)return;
  const dx=e.clientX-a.x,dy=e.clientY-a.y;
  if(!a.moved&&Math.hypot(dx,dy)<3.8)return;
  if(!a.moved&&a.kind==='photo')a.el.setPointerCapture(e.pointerId);
  a.moved=true;
  if(a.kind==='sun'){
    a.mark=clamp(a.start+dx/(g.sun[2]*148.6/154));
    if(!immediate()&&t!==a.mark){t=a.mark;queue();}
  }else if(a.kind==='card'){
    moveTo(a.box[0]+dx,a.box[1]+dy);
  }else if(a.kind==='tab'){
    const n=clamp(1.5+(e.clientX-a.bounds.left-g.dock[0])/((g.dock[2]*2-12)*.25),0,3);
    if(!immediate()){tab=n;stretch=0;slotLine=null;queue();}
    a.mark=n;
  }else{
    const extra=[1/g.uv[2]-g.w,1/g.uv[3]-g.h];
    const next=extra.map((v,i)=>v>1?clamp(a.offset[i]-(i?dy:dx)/v):a.offset[i]);
    pan[model.wall]=next;imageRect();queue();
  }
}
function up(e,cancel=false){
  if(!grabbing||grabbing.id!==e.pointerId)return;
  if(!cancel)motion(e);
  const old=grabbing;grabbing=null;
  root.removeAttribute('data-grab');
  if(old.el.hasPointerCapture(e.pointerId))old.el.releasePointerCapture(e.pointerId);
  if(cancel){
    if(old.kind==='sun')theme(model.dark);
    if(old.kind==='tab')tabTo(model.tab);
    if(old.kind==='card')moveTo(old.box[0],old.box[1]);
    return;
  }
  if(old.moved||old.kind==='sun'||old.kind==='tab')ignored={el:old.el,time:performance.now()};
  if(old.kind==='sun'){
    const target=old.moved&&Math.abs(old.mark-.5)>.002?+(old.mark>.5):1-model.dark;
    theme(target);
  }else if(old.kind==='tab')tabTo(old.moved?Math.round(old.mark):slots.indexOf(old.el));
}
view.addEventListener('pointerdown',down);
view.addEventListener('pointermove',motion);
view.addEventListener('pointerup',up);
eventOn(view,'lostpointercapture pointercancel',e=>up(e,true));
view.addEventListener('pointerleave',e=>{
  if(grabbing?.kind==='photo'&&!grabbing.el.hasPointerCapture(e.pointerId))up(e,true);
});
solar.addEventListener('click',e=>{if(!suppress(solar,e))theme(1-model.dark)});
solar.addEventListener('keydown',e=>{
  if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
    e.preventDefault();theme(+(e.key==='ArrowRight'||e.key==='End'));
  }
});
slots.forEach((button,i)=>{
  button.addEventListener('click',e=>{if(!suppress(button,e))tabTo(i)});
  button.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();
    const idx=e.key==='Home'?0:e.key==='End'?3:(i+(e.key==='ArrowRight'?1:3))%4;
    slots[idx].focus({preventScroll:true});tabTo(idx);
  });
});
grip.addEventListener('click',e=>{
  if(suppress(grip,e)||!g)return;
  const [X,Y]=g.extent;
  const upper=g.box[1]>lerp(...Y,.5);
  moveTo(lerp(...X,upper?.75:.28),lerp(...Y,upper?.16:.86));
});
grip.addEventListener('keydown',e=>{
  if(!g||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;
  e.preventDefault();const amount=e.shiftKey?32:12;
  if(e.key==='Home'){where[+studyMode]=null;resize();return;}
  moveTo(g.box[0]+amount*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),
    g.box[1]+amount*((e.key==='ArrowDown')-(e.key==='ArrowUp')));
});
devices.forEach((button,i)=>{
  button.addEventListener('click',()=>{
    model.power[i]=!model.power[i];updateControls();
    if(shadow)clearMirror();
    if(immediate())units=model.power.map(Number);
    else padsLine={at:performance.now()-8,from:units.slice()};
    runNow();
  });
});
// Chromium can drop a compatibility click immediately after a fast lens drag.
// Accept a complete touch tap on its own button and consume its duplicate click.
function lensTap(button,action){
  let tap=null;
  button.addEventListener('pointerdown',e=>{
    if(e.isPrimary&&e.pointerType==='touch'&&!button.disabled)tap={id:e.pointerId,x:e.clientX,y:e.clientY};
  });
  button.addEventListener('pointercancel',()=>{tap=null});
  button.addEventListener('pointerup',e=>{
    const start=tap;tap=null;
    if(!start||e.pointerId!==start.id||button.disabled||Math.hypot(e.clientX-start.x,e.clientY-start.y)>10)return;
    const r=button.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;
    ignored={el:button,time:performance.now()};action();
  });
  button.addEventListener('click',e=>{if(!suppress(button,e)&&!button.disabled)action()});
}
forms.forEach((b,i)=>lensTap(b,()=>formTo(i)));
lensTap(compare,()=>{
  model.separate=!model.separate;revision++;updateAccessibility();
  if(shadow)clearMirror();
  runNow();
});
range.addEventListener('input',()=>{
  if(model.opacity===range.valueAsNumber)return;
  model.opacity=range.valueAsNumber;setLabel();if(shadow)clearMirror();revision++;queue();
});
scenes.forEach((button,i)=>button.addEventListener('click',()=>{
  if(i===3){file.value='';file.click();return;}
  if(model.wall!==i)requestPhoto(i);
}));
file.addEventListener('change',async()=>{
  const f=file.files?.[0];if(!f)return;
  const old=catalogue[3];
  let source;
  try{
    const im=new Image();source=URL.createObjectURL(f);im.src=source;
    await im.decode();
    if(!im.naturalWidth||!im.naturalHeight)throw Error();
    const limitPx=context?context.getParameter(context.MAX_TEXTURE_SIZE):8192;
    if(Math.max(im.naturalWidth,im.naturalHeight)>limitPx){
      $('.pg-name').textContent='최대 '+limitPx+'px';
      URL.revokeObjectURL(source);return;
    }
    catalogue[3]=im;pan[3]=null;
    if(await requestPhoto(3)){
      if(old)URL.revokeObjectURL(old.src);
      scenes[3].style.backgroundImage='url('+source+')';
    }
  }catch{
    if(source)URL.revokeObjectURL(source);
    $('.pg-name').textContent='사진을 열 수 없어요';
  }
});
statusButton.addEventListener('click',e=>{if(!suppress(statusButton,e))showSheet(true)});
close.addEventListener('click',()=>showSheet(false));
$('.pg-dimmer').addEventListener('click',()=>showSheet(false));
root.addEventListener('keydown',e=>{
  if(!overlay.hidden&&e.key==='Escape'){e.preventDefault();showSheet(false);}
  if(!overlay.hidden&&e.key==='Tab'){e.preventDefault();close.focus({preventScroll:true});}
});

(function(){
'use strict';
const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const app=$('#app'), sheet=$('#sheet'), svgNS='http://www.w3.org/2000/svg';
const icons={
  home:'M3 10 12 2.8 21 10V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4M17 3v4M3 10h18M7 15l3 3 6-5',
  check:'m5 12 4.8 4.8L19 7.3', x:'M6 6l12 12M6 18 18 6',right:'m9 5 7 7-7 7',
  play:'M7 4.6 20 12 7 19.4Z',pause:'M8 5v14M16 5v14',plus:'M5 12h14M12 5v14',
  photo:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M3 16l5-5 4 4 3-3 6 6M15 8.6a1.2 1.2 0 1 0 2.4 0 1.2 1.2 0 0 0-2.4 0',
  drop:'M12 2.5C9 6 4.9 10.6 4.9 14.2A7.1 7.1 0 0 0 19.1 14C19.1 10.6 15.4 6.7 12 2.5ZM8.4 14a3.8 3.8 0 0 0 3 3.8',
  wind:'M3 8h11a3 3 0 1 0-3-3M1.6 12h17a2.5 2.5 0 1 0-2.3-3.6M4 16h8a3 3 0 1 1-3 3',
  settings:'M9.6 3 10 1.8h4l.8 2.6 2.4 1.4 2.8-.5 2 3.4-2 2.1v2.6l2 2.1-2 3.4-2.8-.5-2.4 1.4-.8 2.4h-4l-.8-2.4-2.4-1.4-2.8.5-2-3.4 2-2.1v-2.6L2 8.7l2-3.4 2.8.5 2.4-1.4Z M8.3 12a3.7 3.7 0 1 0 7.4 0 3.7 3.7 0 0 0-7.4 0',
  sun:'M7.6 12a4.4 4.4 0 1 0 8.8 0 4.4 4.4 0 0 0-8.8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.3 1.3M17.7 17.7 19 19M5 19l1.3-1.3M17.7 6.3 19 5',
  moon:'M20.8 14.1A9.2 9.2 0 0 1 9.9 3.2 9.2 9.2 0 1 0 20.8 14.1Z',
  bulb:'M9.1 15.8c0-2.6-3.6-4-3.6-7.5a6.5 6.5 0 1 1 13 0c0 3.5-3.6 4.9-3.6 7.5Z|M9 19h6m-4.6 2.6h3.2',
  lamp:'M8.1 4h7.8l4.1 10H4L8.1 4ZM12 14v6M7.5 20h9M17 14v3',
  pc:'M4 4.5h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2M12 17.5v3M7 20.5h10'
};
function icon(el,name){
  const svg=document.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
  for(const d of icons[name].split('|')){
    const path=document.createElementNS(svgNS,'path');path.setAttribute('d',d);svg.append(path);
  }
  el.querySelector('svg.icon')?.remove();el.prepend(svg);
}
all('[data-icon]').forEach(el=>icon(el,el.dataset.icon));

let theme='dark',scene='skyline',pattern='beam',route='house',contrast=false,motion=true;
let personal,raf=0,ticket=0;
const titles={house:'우리 집',today:'오늘',lens:'빛 실험'};
const pan=$('#pan');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const fixed=matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
function lagoon(g,w,h,light){
  const grad=g.createLinearGradient(0,h,w,0);
  const colors=light?['#e2faff','#9ce4ec','#c0fbef','#8ecef8','#e2f6fd']:['#081e47','#006277','#13a3b4','#05375d','#092a42'];
  colors.forEach((c,i)=>grad.addColorStop([0,.3,.52,.62,1][i],c));g.fillStyle=grad;g.fillRect(0,0,w,h);
}
function lab(g,w,h,light){
  const r=$('#stage').getBoundingClientRect(),x=r.left+r.width*(.04+.0092*pan.valueAsNumber),y=r.top+r.height*.42;
  const bg=light?'#cbd9e7':'#122850';
  if(pattern==='plain'){g.fillStyle=light?'#d4d7da':'#464b55';g.fillRect(0,0,w,h);return}
  if(pattern==='grid'){
    g.fillStyle=bg;g.fillRect(0,0,w,h);
    // 격자는 빈 시편에만 비춘다. 조작부와 설명 글자에는 같은 바탕의 무늬를 줄인다.
    const colors=g.createLinearGradient(0,r.top,0,r.bottom);
    const ink=light?'#6893a7':'#629dcc';
    for(const [t,s] of [[0,'00'],[.084,''],[.90,''],[1,'00']])colors.addColorStop(t,ink+s);
    g.strokeStyle=colors;g.lineWidth=3;g.beginPath();
    const step=Math.max(28,Math.min(46,r.width/11));
    g.save();g.beginPath();g.rect(0,r.top,r.width+r.left+20,r.height);g.clip();g.beginPath();
    for(let u=(x-r.left-r.width/2)%step-step;u<w;u+=step){g.moveTo(u,0);g.lineTo(u,h)}
    for(let v=y%step;v<h;v+=step){g.moveTo(0,v);g.lineTo(w,v)}
    g.stroke();g.restore();return;
  }
  const span=Math.max(186,Math.min(430,r.width*.76));
  const grad=g.createLinearGradient(x-span,y-span*.52,x+span,y+span*.52);
  const colors=light?['#d8dff6','#afcaff','#67bbff','#ecffff','#81eaef','#c298df','#ffc4db','#dddafa']:
    ['#071644','#072674','#086bb4','#47f4ff','#00a0db','#473985','#c2508e','#11205e'];
  colors.forEach((c,i)=>grad.addColorStop([0,.24,.46,.493,.516,.62,.79,1][i],c));
  g.fillStyle=grad;g.fillRect(0,0,w,h);
}
const selectedScene=()=>route==='lens'?lab:scene==='personal'?personal:scene==='lagoon'?lagoon:
  scenes.get(scene)||(scene==='azure'?'azure':'graphite');
const glass=GlassomUI.mount(app,{theme,opacity:22,background:'graphite'});
const attr=(el,k,v)=>el.setAttribute(k,String(v));
const toggle=(el,on)=>attr(el,'aria-checked',on);
let noticeTimer;
function notify(message){
  const notice=$('#notice');notice.textContent=message;notice.hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.hidden=true,3000);
}
function syncPreferences(from){
  // Dew에는 색 분산이 없다.
  const gray=route==='lens'&&glass.style==='prism'&&$('#spectrum').getAttribute('aria-checked')==='false';
  const options=posterOpen()?{theme:'dark',contrast,motion,background:picture}:
    {theme,contrast:contrast||gray,motion,background:selectedScene()};
  if(from instanceof Element)glass.transition(options,from);
  else glass.update(options);
  toggle($('#motion'),motion);toggle($('#contrast'),contrast);
  $('#spectrum').disabled=contrast||fixed.matches;
  if(contrast||fixed.matches)toggle($('#spectrum'),false);
  $('#play').disabled=!glass.motion||fixed.matches||pattern==='plain';
  $('#pan').disabled=fixed.matches||pattern==='plain';
  if($('#play').disabled)stop();
  $('#pref-info').textContent=fixed.matches?'시스템 화면 설정에 따라 유리 효과가 꺼져 있습니다.':
    reduced.matches?'기기의 동작 줄이기 설정이 우선합니다.':'설정과 예시 데이터는 창을 닫으면 초기화됩니다.';
  $('#motion').disabled=reduced.matches;
  toggle($('#motion'),glass.motion);orient();
  $('#photo').hidden=route==='lens';
  syncThemeButton();syncStyle();
}
// WebGL 2가 없는 브라우저는 Prism으로만 그린다.
function syncStyle(){
  for(const button of all('[data-style]')){
    attr(button,'aria-pressed',button.dataset.style===glass.style);
    button.disabled=button.dataset.style==='dew'&&glass.engine!=='webgl2';
  }
  $('#spectrum').closest('.row').hidden=glass.style==='dew';
}
all('[data-style]').forEach(button=>button.onclick=()=>{
  if(button.dataset.style===glass.style)return;
  glass.transition({style:button.dataset.style},button);syncPreferences();
});
function syncThemeButton(){
  icon($('#theme'),theme==='dark'?'sun':'moon');
  attr($('#theme'),'aria-label',theme==='dark'?'밝은 화면으로 전환':'어두운 화면으로 전환');
}
function stop(){
  cancelAnimationFrame(raf);raf=0;
  icon($('#play'),'play');attr($('#play'),'aria-label','배경 이동 재생');
}
$('#play').onclick=()=>{
  if(raf)return stop();
  if(!glass.motion)return;
  const phase=Math.acos(1-pan.valueAsNumber/50),start=performance.now();
  const draw=now=>{
    pan.value=String(50-50*Math.cos(phase+(now-start)*.00115));
    glass.invalidate();raf=requestAnimationFrame(draw);
  };
  icon($('#play'),'pause');attr($('#play'),'aria-label','배경 이동 일시 정지');
  raf=requestAnimationFrame(draw);
};
pan.oninput=()=>{stop();glass.invalidate()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
reduced.addEventListener('change',syncPreferences);fixed.addEventListener('change',syncPreferences);
window.addEventListener('resize',()=>{if(route==='lens')glass.invalidate()});
all('[data-pattern]').forEach(btn=>btn.onclick=()=>{
  stop();pattern=btn.dataset.pattern;
  all('[data-pattern]').forEach(b=>attr(b,'aria-pressed',b===btn));
  syncPreferences();
});
function visit(next) {
  if(next===route)return;
  stop();route=next;
  if(route!=='lens')toggle($('#spectrum'),!contrast);
  for(const key of Object.keys(titles))$('#'+key).hidden=key!==next;
  for(const button of all('[data-go]')){
    if(button.dataset.go===next)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  $('#title').textContent=titles[next];document.title='GlassomUI · '+titles[next];
  window.scrollTo(0,0);syncPreferences();glass.refresh();
  if(glass.motion)$('#'+next).animate([{opacity:.35},{opacity:1}],{duration:290,easing:'ease-out'});
  if(next==='lens'&&fixed.matches)notify('시스템 설정에 따라 투명 효과가 꺼져 있습니다.');
}
all('[data-go]').forEach(button=>button.onclick=()=>visit(button.dataset.go));
$('#theme').onclick=event=>{
  stop();
  theme=theme==='dark'?'light':'dark';
  // 이미 준비한 정적 사진을 다시 전달하면 배경 캐시까지 초기화된다.
  glass.transition({theme},event.currentTarget);
  syncThemeButton();
};
function open(name,title) {
  stop();$('#heading').textContent=title;
  for(const el of all('.sheet-body>section'))el.hidden=el.id!==name;
  // Keep the painted viewport width stable while the document is locked.
  sheet.toggleAttribute('data-scrollbar',document.documentElement.clientWidth<innerWidth);
  sheet.showModal();$('.sheet-body').scrollTop=0;
  glass.refresh();
}
$('#settings').onclick=()=>open('options','화면 설정');
$('#photo').onclick=()=>open('pictures','배경 선택');
$('#detail').onclick=()=>{
  $('#running').textContent=all('[data-device][aria-pressed=true]').length+'대';
  open('status','연결 상태');
};
$('#close').onclick=()=>sheet.close();
sheet.addEventListener('close',()=>{ticket++;glass.refresh()});
sheet.addEventListener('animationend',()=>glass.refresh());
sheet.onclick=event=>{
  if(event.target!==sheet)return;
  const r=sheet.getBoundingClientRect();
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)sheet.close();
};
function changeBackground(id){
  scene=id;all('[data-scene]').forEach(el=>attr(el,'aria-pressed',el.dataset.scene===id));
  sheet.close();syncPreferences($('#photo').hidden?$('#theme'):$('#photo'));
}
all('[data-scene]').forEach(el=>el.onclick=()=>changeBackground(el.dataset.scene));
$('#choose').onclick=()=>$('#upload').click();
$('#upload').onchange=async event=>{
  const input=event.currentTarget,file=input.files?.[0];if(!file)return;
  input.value='';
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
    $('#hint').textContent='PNG, JPEG, WebP 사진을 선택하세요.';return;
  }
  const id=++ticket,url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    if(ticket===id&&sheet.open){personal=image;changeBackground('personal')}
  }catch{if(ticket===id)$('#hint').textContent='사진을 읽지 못했습니다. 다른 파일을 선택하세요.'}
  finally{URL.revokeObjectURL(url)}
};
$('#reset').onclick=()=>{
  theme='dark';contrast=false;motion=true;personal=null;
  toggle($('#spectrum'),true);glass.update({style:'prism',opacity:50});changeBackground(scenes.has('skyline')?'skyline':'graphite');
};
const setPower=(b,on)=>{
  attr(b,'aria-pressed',on);b.querySelector('small').textContent=on?'켜짐':'꺼짐';
};
all('[data-device]').forEach(button=>button.onclick=()=>{
  const on=button.getAttribute('aria-pressed')!=='true';setPower(button,on);
  if(on)toggle($('#away'),false);
});
all('[data-xg-switch]').forEach(el=>el.onclick=()=>{
  const on=el.getAttribute('aria-checked')!=='true';toggle(el,on);
  if(el.id==='away'&&on)all('[data-device]').forEach(b=>setPower(b,false));
  if(el.id==='contrast'){contrast=on;toggle($('#spectrum'),!on)}
  if(el.id==='motion')motion=on;
  if(['contrast','motion','spectrum'].includes(el.id))syncPreferences();
});
$('#date').textContent=new Date().toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'long'});
const tasks=[{name:'화분에 물 주기',done:true},{name:'산책 다녀오기',done:false},{name:'책 한 장 읽기',done:false},{name:'내일 일정 확인하기',done:false}];
let filter='all';
function list(focus){
  const done=tasks.filter(task=>task.done).length;
  $('#agenda-title').textContent=done===tasks.length?'오늘 할 일을 마쳤어요':'남은 할 일 '+(tasks.length-done)+'개';
  $('#progress').style.width=done/tasks.length*100+'%';
  $('#summary').textContent='총 '+tasks.length+'개 중 '+done+'개 완료';
  const host=$('#tasks');host.replaceChildren();
  let next;
  tasks.forEach(task=>{
    if(filter!=='all'&&task.done!==(filter==='done'))return;
    const row=document.createElement('label'),check=document.createElement('input'),text=document.createElement('span');
    row.className='row';check.type='checkbox';check.checked=task.done;text.textContent=task.name;
    check.onchange=()=>{task.done=check.checked;list(task)};
    row.append(check,text);host.append(row);if(focus===task)next=check;
  });
  if(!host.childElementCount)host.textContent=filter==='done'?'완료한 일이 없습니다.':'남은 일이 없습니다.';
  if(focus)(next||host.querySelector('input')||$('[data-filter][aria-pressed=true]')).focus({preventScroll:true});
  glass.refresh();
}
function changeFilter(value){
  filter=value;all('[data-filter]').forEach(b=>attr(b,'aria-pressed',b.dataset.filter===filter));list();
}
all('[data-filter]').forEach(b=>b.onclick=()=>changeFilter(b.dataset.filter));
$('#add').onsubmit=e=>{
  e.preventDefault();const input=e.target.elements.entry,name=input.value.trim();
  if(!name){input.focus();return}
  tasks.push({name,done:false});input.value='';changeFilter('all');input.focus();
};
const landscape=$('#landscape'),drifter=$('#drifter');
const choices=all('[data-scene] img'),scenes=new Map();
let current=0, moving=0, drag, focusBefore, lastY=0, x=.5, y=.55;
const posterOpen=()=>!$('#poster').hidden;
const photo=()=>choices[current];
const sceneName=()=>photo().parentElement.dataset.scene;
function picture(g,w,h){
  const img=photo(),height=landscape.clientHeight||h;
  const k=Math.max(w/img.naturalWidth,height/img.naturalHeight);
  const iw=img.naturalWidth*k, ih=img.naturalHeight*k;
  g.imageSmoothingQuality='high';
  g.drawImage(img,(w-iw)*.5,(height-ih)*(sceneName()==='forest' ? .56 : .14),iw,ih);
}
function position(u=x,v=y){
  const W=landscape.clientWidth,H=landscape.clientHeight;
  if(!W||!H)return;
  const safeX=Math.min(.5,(drifter.offsetWidth/2+12)/W);
  const safeY=Math.min(.5,(drifter.offsetHeight/2+12)/H);
  x=Math.max(safeX,Math.min(1-safeX,u));
  y=Math.max(safeY,Math.min(1-safeY,v));
  drifter.style.left=x*100+'%';drifter.style.top=y*100+'%';
  glass.refresh();
}
function endMovement(){
  cancelAnimationFrame(moving);moving=0;
  icon($('#float'),'play');attr($('#float'),'aria-label','유리 이동 재생');
}
function orient(){
  $('#float').disabled=!glass.motion||fixed.matches;
  if($('#float').disabled)endMovement();
}
function glide(){
  if(moving)return endMovement();
  if(!glass.motion||fixed.matches||!posterOpen())return;
  const start=performance.now(),initialX=x,initialY=y;
  const draw=now=>{
    const t=Math.max(0,now-start),a=Math.min(1,t/660);
    const amount=a*a*(3-2*a);
    const u=t*Math.PI/4200;
    const dx=Math.max(0,(landscape.clientWidth-drifter.offsetWidth)/2-22)/landscape.clientWidth;
    position(initialX+(0.5+dx*Math.sin(u)-initialX)*amount,
             initialY+(.52+.229*Math.sin(2*u+.5)-initialY)*amount);
    glass.render(); // 위치와 배경 굴절을 같은 프레임에 채운다.
    moving=requestAnimationFrame(draw);
  };
  icon($('#float'),'pause');attr($('#float'),'aria-label','유리 이동 일시 정지');
  moving=requestAnimationFrame(draw);
}
function switchPhoto(step,from){
  current=(current+step+choices.length)%choices.length;
  $('#location').textContent=photo().parentElement.textContent;
  position();
  const options={theme:'dark',background:picture};
  if(from)glass.transition(options,from);
  else glass.update(options);
}
function showPoster(){
  if(scenes.size!==choices.length||posterOpen())return;
  stop();focusBefore=sheet.open?$('#photo'):document.activeElement;lastY=scrollY;
  if(sheet.open)sheet.close();
  current=Math.max(0,choices.findIndex(img=>img===scenes.get(scene)));
  $('#poster').hidden=false;app.classList.add('framed');
  window.scrollTo(0,0);
  x=.50;y=.55;
  switchPhoto(0);orient();
  $('#leave').focus({preventScroll:true});
  if(fixed.matches)notify('시스템 설정에 따라 투명 효과가 꺼져 있습니다.');
}
function leave(){
  endMovement();drag=null;
  $('#poster').hidden=true;app.classList.remove('framed');
  if(location.hash==='#showcase'&&/^https?:$/.test(location.protocol))history.replaceState(null,'',location.pathname+location.search);
  window.scrollTo(0,lastY);
  syncPreferences();glass.refresh();
  (focusBefore?.offsetWidth?focusBefore:$('#theme')).focus({preventScroll:true});
}
$('#float').onclick=glide;
$('#previous').onclick=e=>switchPhoto(-1,e.currentTarget);
$('#next').onclick=e=>switchPhoto(1,e.currentTarget);
$('#leave').onclick=leave;
$('#show-landscape').onclick=$('#gallery').onclick=showPoster;
landscape.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||e.target.closest('button'))return;
  endMovement();
  const r=landscape.getBoundingClientRect();
  const dx=(e.clientX-r.left)/r.width,dy=(e.clientY-r.top)/r.height;
  if(!e.target.closest('#wordmark'))position(dx,dy);
  drag={id:e.pointerId,r,u:dx-x,v:dy-y};
  landscape.setPointerCapture(e.pointerId);
};
landscape.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  position((e.clientX-drag.r.left)/drag.r.width-drag.u,(e.clientY-drag.r.top)/drag.r.height-drag.v);
};
landscape.onlostpointercapture=()=>{drag=null};
window.addEventListener('keydown',e=>{
  if(!posterOpen()||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape'){e.preventDefault();leave();return}
  if(e.target.matches('input'))return;
  const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
  if(!d)return;
  e.preventDefault();endMovement();position(x+d[0]*.035,y+d[1]*.035);
});
window.addEventListener('resize',()=>{if(posterOpen()){position();glass.invalidate()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)endMovement()});
$('#gallery').disabled=$('#show-landscape').disabled=true;
async function loadPictures(){
  try {
    await Promise.all(choices.map(img=>img.decode()));
    // Some browsers treat neighboring file: images as opaque origins.
    const probe=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    for(const img of choices){
      probe.drawImage(img,0,0,1,1);probe.getImageData(0,0,1,1);
      scenes.set(img.parentElement.dataset.scene,img);
    }
    $('#gallery').disabled=$('#show-landscape').disabled=false;
    for(const img of choices)img.parentElement.disabled=false;
    if(location.hash==='#showcase')showPoster();
    else if(scenes.has(scene)&&!posterOpen())syncPreferences();
  } catch {
    scenes.clear();
    for(const img of choices)img.parentElement.disabled=true;
    $('#hint').textContent='전체 풍경 예시는 단일 HTML 파일이나 로컬 웹 서버에서 열어 주세요.';
    if(!posterOpen()&&choices.some(img=>img.parentElement.dataset.scene===scene)){
      scene='graphite';
      for(const el of all('[data-scene]'))attr(el,'aria-pressed',el.dataset.scene===scene);
      syncPreferences();
    }
  }
}
for(const img of choices)img.parentElement.disabled=true;

list();syncPreferences();loadPictures();
})();

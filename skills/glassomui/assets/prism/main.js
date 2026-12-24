(()=>{
'use strict';
const root=document.getElementById('prism-glassom');
const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
const canvas=$('.pg-art'), view=$('.pg-view'), deck=$('.pg-deck'), dock=$('.pg-nav');
const grip=$('.pg-grip'), solar=$('.pg-sun'), slots=all('.pg-nav button'), pages=all('.pg-pane');
const scenes=all('.pg-scenes button'),devices=all('.pg-switches button'),file=$('.pg-upload');
const range=$('.pg-fader input'),fader=$('.pg-fader'), readout=$('.pg-readout output');
const pads=all('.pg-unit');
const compare=$('.pg-compare'),photos=$('.pg-photo'),kit=$('.pg-kit'),forms=all('.pg-form');
const overlay=$('.pg-overlay'),dialog=$('.pg-dialog'),close=$('.pg-close'),statusButton=$('.pg-summary');
const reduced=matchMedia('(prefers-reduced-motion:reduce)');
const flat=matchMedia('(prefers-reduced-transparency:reduce), (forced-colors:active)');
const contrast=matchMedia('(prefers-contrast:more)');
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(x,b));
const lerp=(a,b,x)=>a+(b-a)*x;
const limit=x=>clamp(x);
const smooth=x=>x*x*(3-2*x);
const curve=x=>1-(1-x)**3*(1+.59*x);
const surfaces=@@SCENES@@;
const catalogue=surfaces.map((src,i)=>{
  const im=new Image();
  im.decoding='async';im.src=src;
  scenes[i].style.backgroundImage='url('+src+')';
  return im;
});
const names=['도시','설산','숲길','내 사진'];
let model={wall:0,dark:0,opacity:50,tab:0,power:[true,false,false],separate:true,form:0};
let g=null,revision=1,changed=true,ready=false,renderer=null,lost=false,context=null;
let t=0,tab=0,stretch=0,popup=0,modal=false,frameId=0,shadow=null;
let timeLine=null,slotLine=null,sheetLine=null,transitionLine=null,grabbing=null;
let where=[null,null],pan=[null,null,null,null],opRequest=0,lastNight=false;
let studyMode=false,inspection=0;
let units=[1,0,0],padsLine=null;
const movers=()=>!!(timeLine||slotLine||sheetLine||transitionLine||padsLine);
const immediate=()=>reduced.matches||flat.matches;
const pct=n=>n+'%';
const put=(el,x,y)=>{el.style.setProperty('--card-x',x+'px');el.style.setProperty('--card-y',y+'px')};
function updateAccessibility(){
  const off=flat.matches||contrast.matches;
  compare.disabled=off;
  compare.setAttribute('aria-pressed',String(model.separate&&!off));
  compare.lastElementChild.textContent=off?'색수차 꺼짐':model.separate?'색수차 적용':'색수차 없음';
  root.toggleAttribute('data-flat',flat.matches);
}
function updateControls(){
  slots.forEach((el,i)=>{
    const on=i===model.tab;
    if(on)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');
    pages[i].hidden=!on;
  });
  deck.dataset.mode=slots[model.tab].dataset.go;
  kit.hidden=model.tab!==3;
  deck.dataset.form=model.form;
  forms.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(model.form===i)));
  solar.setAttribute('aria-checked',String(!!model.dark));
  devices.forEach((el,i)=>{
    el.setAttribute('aria-pressed',String(model.power[i]));
    el.lastElementChild.textContent=model.power[i]?'켜짐':'꺼짐';
  });
  $('.pg-count').textContent=model.power.filter(Boolean).length+'대 켜짐';
  scenes.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===model.wall)));
  $('.pg-name').textContent=names[model.wall];
  if(range.valueAsNumber!==model.opacity)range.value=String(model.opacity);
  setLabel();
  updateAccessibility();
}
function setLabel(){
  const n=pct(model.opacity);
  readout.value=n;range.setAttribute('aria-valuetext',n);
  root.style.setProperty('--p',n);
}
const chartValues=[
  [17,18,16,17,18,16,13,16,17,18,14,4,8,9,15,15,17,15,19,16,16,11,7,8,16,17,16,20,16,14,18,14,10,13,11,15],
  [18,16,14,17,16,19,15,14,12,10,8,10,9,5,6,5,7,7,4,7,11,11,12,14,13,14,16,19,18,17,18,16,12,14,11,9],
  [19,18,18,18,16,16,17,18,17,14,15,14,12,12,12,13,12,10,11,11,10,8,8,9,8,7,8,7,7,6,6,7,8,8,7,6]
];
const ns='http://www.w3.org/2000/svg';
function chart(svg,values,i){
  const node=(type,parent,atts)=>{
    const n=document.createElementNS(ns,type);parent.appendChild(n);
    for(const [k,v] of Object.entries(atts))n.setAttribute(k,v);
    return n;
  };
  const id='pg-fade-'+i;
  const grad=node('linearGradient',node('defs',svg,{}),{id,x1:0,x2:0,y1:0,y2:1});
  node('stop',grad,{offset:0,'stop-color':'currentColor','stop-opacity':'.25'});
  node('stop',grad,{offset:1,'stop-color':'currentColor','stop-opacity':'0'});
  const pts=values.map((v,j)=>[j*100/(values.length-1),v]);
  let d='M0 '+values[0];
  for(let j=1;j<pts.length;j++){
    const [x,y]=pts[j],a=pts[j-1],b=pts[Math.max(0,j-2)],n=pts[Math.min(pts.length-1,j+1)];
    d+=' C'+(a[0]+(x-b[0])*.113)+' '+(a[1]+(y-b[1])*.113)+' '+(x-(n[0]-a[0])*.113)+' '+(y-(n[1]-a[1])*.113)+' '+x+' '+y;
  }
  node('path',svg,{d:d+'V29H0Z',fill:'url(#'+id+')'});
  node('path',svg,{d,stroke:'currentColor','stroke-width':1.65,'vector-effect':'non-scaling-stroke','stroke-linecap':'round','stroke-linejoin':'round',fill:'none'});
}
all('.pg-spark').forEach((el,i)=>chart(el,chartValues[i],i));
function clearMirror(){
  shadow?.remove();shadow=null;
  view.style.removeProperty('mask-image');
}
function paintInk(arc){
  const night=t>=.46;
  if(t<=.122||night||!renderer||flat.matches||lost){
    clearMirror();
    lastNight=t>.35;root.toggleAttribute('data-night',lastNight);
    return;
  }
  if(!shadow){
    root.removeAttribute('data-night');lastNight=false;
    shadow=view.cloneNode(true);shadow.classList.add('pg-double');
    shadow.inert=true;shadow.setAttribute('aria-hidden','true');shadow.setAttribute('data-night','');
    shadow.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
    shadow.querySelectorAll('input').forEach(el=>el.disabled=true);
    view.after(shadow);
  }
  const [x,y]=g.sun;
  const rad=clamp(arc,0,2*g.maxDist);
  shadow.style.clipPath='circle('+rad+'px at '+x+'px '+y+'px)';
  // An alpha mask keeps the original controls tappable during a reversal.
  view.style.maskImage='radial-gradient(circle at '+x+'px '+y+'px,transparent '+rad+'px,#000 '+(rad+.5)+'px)';
}
function imageRect(){
  const im=model.img;
  if(!im||!im.naturalWidth||!g)return;
  const w=im.naturalWidth,h=im.naturalHeight;
  const scale=Math.max(g.w/w,g.h/h);
  const anchor=pan[model.wall]||[model.wall===1?.735:model.wall===2?.525:.53,.48];
  const x=(g.w-w*scale)*anchor[0], y=(g.h-h*scale)*anchor[1];
  g.uv=[x,y,1/(w*scale),1/(h*scale)];
  photos.style.backgroundPosition=pct(anchor[0]*100)+' '+pct(anchor[1]*100);
  revision++;
}
async function requestPhoto(index){
  const id=++opRequest,im=catalogue[index];
  if(!im)return false;
  try{
    await im.decode();
    if(id!==opRequest)return false;
    const next=!!model.img;
    model.wall=index;model.img=im;
    photos.style.backgroundImage='url('+im.src+')';
    updateControls();clearMirror();ready=true;imageRect();
    if(!next)changed=true;
    paint();
    root.setAttribute('data-ready','');
    return true;
  }catch(e){
    if(id===opRequest){
      $('.pg-name').textContent='다시 선택해 주세요';
      $('.pg-announce').textContent='사진을 열 수 없습니다.';
      if(!ready&&index!==0)return requestPhoto(0);
    }
    return false;
  }
}
function geometry(){
  const bounds=root.getBoundingClientRect(),w=bounds.width,h=bounds.height;
  if(!w||!h)return false;
  const rect=el=>{
    const r=el.getBoundingClientRect();
    return [r.left-bounds.x+r.width*.5,r.top-bounds.y+r.height*.5,r.width*.5,r.height*.5];
  };
  const sun=rect(solar),nav=rect(dock),card=rect(deck);
  const mini=model.tab===3;
  const side=Math.min(16,Math.max(8,(w-card[2]*2)*.5));
  const minY=sun[1]+sun[3]+card[3]+13;
  const maxY=nav[1]-nav[3]-card[3]-(mini?80:14);
  const W=[side+card[2],w-card[2]-side],H=[minY,Math.max(minY,maxY)];
  let pos=where[+mini];
  if(!pos){
    const left=w>=970?(w<1390?.134:.19):w>=790?.15:w>=530?.31:.5;
    pos=mini?[.53,.51]:[left,w>940?.48:.614];
  }
  const x=lerp(...W,pos[0]),y=lerp(...H,pos[1]);
  g={w,h,sun,dock:nav,extent:[W,H],dpr:window.devicePixelRatio||1,
    box:[x,y,card[2],card[3]],corner:Math.min(card[2],card[3],parseFloat(getComputedStyle(deck).borderTopLeftRadius)),
    navRound:parseFloat(getComputedStyle(dock).borderTopLeftRadius),
    maxDist:Math.hypot(sun[0],h-sun[1]),
    bar:[0,0,0,0],off:[0,0],thumb:44,modal:[0,0,0,0],modalBase:[0,0,0,0]};
  g.squares=[];g.unitOffsets=[];
  if(model.tab===1){
    g.unitOffsets=pads.map(el=>{
      const r=rect(el);return [r[0]-card[0],r[1]-card[1],r[2],r[3]];
    });
  }
  if(model.tab===2){
    const slider=rect(fader);
    g.thumb=clamp(w*.108,40,48);
    g.off=[slider[0]-card[0],slider[1]-card[1]];
    g.bar[2]=slider[2]-g.thumb*.5;
  }
  if(!overlay.hidden)g.modalBase=[w*.5,h*.5,dialog.offsetWidth*.5,dialog.offsetHeight*.5];
  transitionLine=null;
  imageRect();
  place(x,y);
  changed=false;
  return true;
}
function place(x,y){
  g.box[0]=x;g.box[1]=y;
  g.bar[0]=x+g.off[0];g.bar[1]=y+g.off[1];
  put(deck,x-g.box[2],y-g.box[3]);
  if(shadow)put(shadow.querySelector('.pg-deck'),x-g.box[2],y-g.box[3]);
  revision++;
}
function moveTo(x,y,save=true){
  const [X,Y]=g.extent;
  x=clamp(x,...X);y=clamp(y,...Y);
  if(save)where[+studyMode]=[X[0]===X[1]?.5:(x-X[0])/(X[1]-X[0]),Y[0]===Y[1]?.5:(y-Y[0])/(Y[1]-Y[0])];
  if(x!==g.box[0]||y!==g.box[1]){place(x,y);queue();}
}
function lensRect(){
  const [cx,cy,hw,hh]=g.dock,w=(hw*2-12)*.25;
  g.tab=[cx+w*(tab-1.5),cy,w*.5+stretch,hh-6];
}
function popupRect(){
  if(overlay.hidden)return;
  const a=popup,scale=.857+.143*a;
  const dx=(g.box[0]-g.w*.5)*(1-a),dy=(g.box[1]-g.h*.5)*(1-a);
  g.modal=[g.w*.5+dx,g.h*.5+dy,lerp(g.box[2],g.modalBase[2],a),lerp(g.box[3],g.modalBase[3],a)];
  dialog.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+scale+')';
  dialog.style.opacity=smooth(clamp((a-.40)/.60));
  view.style.setProperty('--status',1-smooth(clamp(a*2.65)));
  view.style.setProperty('--surround',1-.525*a);
  revision++;
}
@@GLASS_GPU@@
@@GLASS_CPU@@
function setupPainter(){
  if(renderer||flat.matches||lost)return;
  try{
    context=canvas.getContext('webgl2',{alpha:false,depth:false,stencil:false,antialias:false,desynchronized:true,powerPreference:'low-power'});
    if(context)renderer=glassGPU(canvas,context);
    else renderer=glassCPU(canvas);
  }catch(e){console.warn(e);lost=true;}
}
function paint(){
  if(!ready||!model.img)return;
  if(changed||!g){clearMirror();if(!geometry())return;}
  setupPainter();
  const arc=lerp(-31,g.maxDist+35,smooth(clamp((t-.122)/.337)));
  lensRect();popupRect();
  if(transitionLine){
    const a=transitionLine.u;
    const next=transitionLine.from.map((v,i)=>lerp(v,transitionLine.to[i],a));
    g.box=next;g.corner=lerp(transitionLine.src,transitionLine.dst,a);
    put(deck,next[0]-transitionLine.to[2],next[1]-next[3]);
    if(model.tab===2){g.bar[0]=next[0]+g.off[0];g.bar[1]=next[1]+g.off[1];}
    revision++;
  }
  if(model.tab===1){
    g.squares=g.unitOffsets.map(box=>[box[0]+g.box[0],box[1]+g.box[1],box[2],box[3]]);
  }
  inspection=transitionLine?lerp(transitionLine.study,+studyMode,transitionLine.u):+studyMode;
  if(renderer&&!lost&&!flat.matches){
    try{
      const s={img:model.img,t,arc,revision,popup,alpha:model.opacity/100,
        split:contrast.matches||studyMode&&!model.separate?0:.5,
        study:studyMode,inspection,appearance:model.tab===2,more:+contrast.matches,
        depth:1,shine:.92,units,group:model.tab===1,enter:transitionLine?smooth(clamp((transitionLine.u-.7)/.30)):1};
      renderer.draw(g,s);
    }catch(e){console.warn(e);lost=true;}
  }
  root.toggleAttribute('data-surface',!!renderer&&!lost&&!flat.matches);
  paintInk(arc);
  root.toggleAttribute('data-cpu',!!renderer?.cpu&&!lost&&!flat.matches);
  if(!renderer||lost||flat.matches||renderer.cpu){
    root.style.setProperty('--slot',tab);root.style.setProperty('--sun',t);
    photos.style.filter='brightness('+(1-.49*t)+')';
  }
}
const stops=[[0,0],[.115,.058],[.277,.252],[.373,.367],[.431,.431],[.504,.488],[.557,.515],[.62,.567],[.759,.751],[.888,.924],[1,1]];
function pace(x){
  if(x<=0||x>=1)return clamp(x);
  const i=stops.findIndex(p=>p[0]>x)-1;
  const [a,v]=stops[i],[b,u]=stops[i+1];
  const slope=k=>k===0||k===stops.length-1?0:
    (stops[k+1][1]-stops[k-1][1])/(stops[k+1][0]-stops[k-1][0]);
  const m=(x-a)/(b-a),n=1-m;
  return v+(u-v)*smooth(m)+(b-a)*m*n*(n*slope(i)-m*slope(i+1));
}
function inverse(x){
  if(x<=0||x>=1)return clamp(x);
  let lo=0,hi=1;
  for(let j=0;j<18;j++){const mid=(lo+hi)/2;if(pace(mid)<x)lo=mid;else hi=mid}
  return (lo+hi)/2;
}
function queue(){if(!frameId)frameId=requestAnimationFrame(run)}
function run(){
  frameId=0;
  const now=performance.now();
  if(timeLine){
    const u=clamp(timeLine.from+(model.dark?1:-1)*(now-timeLine.at)/780);
    t=pace(u);if(u===model.dark)timeLine=null;
  }
  if(slotLine){
    const u=clamp((now-slotLine.at)/392);
    tab=lerp(slotLine.from,model.tab,curve(u));
    stretch=Math.min(5,3.87*Math.abs(slotLine.from-model.tab))*Math.sin(Math.PI*u);
    if(u===1){slotLine=null;stretch=0;}
  }
  if(padsLine){
    const u=clamp((now-padsLine.at)/236);
    units=model.power.map((p,i)=>lerp(padsLine.from[i],+p,curve(u)));
    if(u===1)padsLine=null;
  }
  if(sheetLine){
    const u=clamp((now-sheetLine.at)/sheetLine.ms);
    popup=lerp(sheetLine.from,+modal,curve(u));
    if(u===1){sheetLine=null;if(!modal)endSheet();}
  }
  if(transitionLine){
    const u=clamp((now-transitionLine.at)/350);
    transitionLine.u=curve(u);
    if(u===1){
      g.box=transitionLine.to;g.corner=transitionLine.dst;transitionLine=null;
      place(g.box[0],g.box[1]);
    }
  }
  paint();
  if(movers())queue();
}
function runNow(){
  if(frameId){cancelAnimationFrame(frameId);frameId=0;}
  run();
}
function resize(){changed=true;queue();}
function theme(value){
  model.dark=Number(!!value);
  solar.setAttribute('aria-checked',String(!!value));
  timeLine=null;
  if(immediate()||t===model.dark)t=model.dark;
  else timeLine={at:performance.now()-1000/120,from:inverse(t)};
  runNow();
}
function tabTo(i,instant=false){
  const last=model.tab;
  if(!slots[i]||!g)return;
  const wasStudy=studyMode;
  model.tab=i;studyMode=i===3;
  const animate=!immediate()&&!instant;
  const prev=g.box.slice(),src=g.corner;
  clearMirror();updateControls();
  const oldPlace=transitionLine;
  if(last!==i)pages.forEach(p=>p.getAnimations().forEach(anim=>anim.cancel()));
  if(wasStudy!==studyMode||oldPlace||i===2||last===2||i===1){
    geometry();
    if(animate&&(wasStudy!==studyMode||oldPlace)){
      transitionLine={study:inspection,from:prev,to:g.box.slice(),src,dst:g.corner,at:performance.now()-5,u:0};
    }
  }
  const toPage=pages[i];
  if(last!==i){
    if(animate){
      const fade=wasStudy!==studyMode;
      toPage.animate([{opacity:0,transform:i===2||i===1?'none':'translateX('+(last<i?10:-10)+'px)'},{opacity:1,transform:'none'}],
        {duration:fade?202:239,delay:fade?150:0,easing:'cubic-bezier(.2,.74,.17,1)',fill:'backwards'});
    }
    $('.pg-announce').textContent=slots[i].textContent.trim();
  }
  if(animate&&Math.abs(tab-i)>.0005)slotLine={from:tab,at:performance.now()-1000/120};
  else {tab=i;slotLine=null;stretch=0;}
  runNow();
}
function formTo(i,instant=false) {
  if(!g||!studyMode||!forms[i]||i===model.form)return;
  const from=g.box.slice(),src=g.corner;
  model.form=i;clearMirror();updateControls();geometry();
  // Keep the optical centre in place whenever the new shape fits there.
  moveTo(from[0],from[1]);
  if(!immediate()&&!instant)transitionLine={study:inspection,from,to:g.box.slice(),src,dst:g.corner,at:performance.now()-7,u:0};
  runNow();
}
function endSheet(){
  overlay.hidden=true;view.inert=false;view.style.removeProperty('--status');view.style.removeProperty('--surround');revision++;
  statusButton.focus({preventScroll:true});
}
function showSheet(on,instant=false){
  if(!g)return;
  if(timeLine){timeLine=null;t=model.dark;clearMirror();}
  if(transitionLine){transitionLine=null;geometry();}
  modal=on;
  if(on){
    overlay.hidden=false;view.inert=true;
    g.modalBase=[g.w*.5,g.h*.5,dialog.offsetWidth*.5,dialog.offsetHeight*.5];
    close.focus({preventScroll:true});
  }
  if(immediate()||instant||popup===+on){
    popup=+on;sheetLine=null;if(!on)endSheet();
  }else sheetLine={from:popup,ms:on?343:239,at:performance.now()-1000/120};
  runNow();
}
@@EVENTS@@
if(location.hash!=='#home'){
  model.tab=tab=3;studyMode=true;inspection=1;
  if(location.hash==='#capsule')model.form=1;
  if(location.hash==='#circle')model.form=2;
}
updateControls();
requestPhoto(model.wall);
})();

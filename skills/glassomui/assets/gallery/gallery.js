'use strict';
// The exporter can replace these 4096px WebP photos with the original JPEG files.
const scenes = [
  {src:'../demo/wallpapers/alpine.webp',title:'Moraine Lake',place:'BANFF',by:'Farwestern',
    url:'https://commons.wikimedia.org/wiki/File%3AMoraine_Lake_Panorama.jpg'},
  {src:'../demo/wallpapers/skyline.webp',title:'Manhattan Bridge',place:'NEW YORK',by:'Luca Bravo',
    url:'https://commons.wikimedia.org/wiki/File%3AManhattan_Bridge_sunset._%28Unsplash%29.jpg'},
  {src:'../demo/wallpapers/forest.webp',title:'Redwoods',place:'CALIFORNIA',by:'Shawn Miller · Library of Congress',
    url:'https://commons.wikimedia.org/wiki/File%3AGrove_of_redwood_trees_in_Redwood_National_and_State_Parks%2C_June_24%2C_2024.jpg'}
];

const $=id=>document.getElementById(id);
const album=$('album'), stage=$('stage'), lens=$('lens'), tone=$('tone'), upload=$('upload');
const tabs=Array.from($('sets').querySelectorAll('button'));
let active=0,view=0,latest=0,light=false,ui,personal;
async function select(index,origin,chosen) {
  const token=++latest;
  const scene=chosen||scenes[index];
  if(!scene)return;
  const image=new Image();
  image.src=scene.src;
  try {
    await image.decode();
  } catch {
    if(chosen)URL.revokeObjectURL(chosen.src);
    if(token===latest)$('message').textContent='사진을 열지 못했습니다. 다른 사진을 골라 주세요.';
    return;
  }
  if(token!==latest){
    if(chosen)URL.revokeObjectURL(chosen.src);
    return;
  }
  if(chosen){
    if(personal)URL.revokeObjectURL(personal.src);
    personal=chosen;
    scenes[3]=chosen;
  }
  active=index;
  $('title').textContent=scene.title;
  $('counter').textContent='0'+(index+1)+' / 0'+scenes.length+'     ·     '+scene.place;
  const link=$('credit');
  if(scene.url)link.href=scene.url;
  else link.removeAttribute('href');
  link.querySelector('span').textContent=scene.by?'Photo by '+scene.by:
    scene===personal?'이 기기에서만 표시됩니다':'예시 사진';
  tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(i===active)));
  $('message').textContent='';
  if(!ui){
    ui=GlassomUI.mount(album,{local:true,theme:light?'light':'dark',
      opacity:Number($('opacity').value),background:image});
    ui.render();
  }else{
    ui.transition({background:image},origin);
  }
}
tabs.forEach((el,i)=>el.onclick=()=>i===3?upload.click():select(i,el));
upload.onchange=()=>{
  const file=upload.files[0];
  if(!file)return;
  upload.value='';
  select(3,tabs[3],{src:URL.createObjectURL(file),title:'My Photo',place:'LOCAL'});
};
$('next').onclick=e=>select((active+1)%scenes.length,e.currentTarget);
$('prev').onclick=e=>select((active+scenes.length-1)%scenes.length,e.currentTarget);
tone.onclick=()=>{
  light=!light;
  tone.setAttribute('aria-pressed',String(light));
  ui?.transition({theme:light?'light':'dark'},tone);
};
const clamp=x=>Math.min(Math.max(x,0),1);
let px=.62,py=.24;
function place(){
  lens.style.left=Math.round(px*(stage.clientWidth-lens.offsetWidth))+'px';
  lens.style.top=Math.round(py*(stage.clientHeight-lens.offsetHeight))+'px';
  ui?.refresh();
}
function move(dx,dy){
  px=clamp(px+dx/Math.max(1,stage.clientWidth-lens.offsetWidth));
  py=clamp(py+dy/Math.max(1,stage.clientHeight-lens.offsetHeight));
  place();
}
function shape(){
  view=(view+1)%3;
  lens.dataset.form=['pill','round','rect'][view];
  lens.setAttribute('aria-label',['캡슐','원형','사각형'][view]+' 유리판 이동, 누르면 모양 변경');
  place();
}
$('shape').onclick=shape;
$('reset').onclick=()=>{px=py=.5;place()};
let start,travel=0;
lens.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary)return;
  travel=0;
  lens.setPointerCapture(e.pointerId);
  start=[e.clientX,e.clientY,e.pointerId];
};
lens.onpointermove=e=>{
  if(start?.[2]!==e.pointerId)return;
  const dx=e.clientX-start[0], dy=e.clientY-start[1];
  travel+=Math.hypot(dx,dy);
  move(dx,dy);
  start=[e.clientX,e.clientY,e.pointerId];
};
lens.onlostpointercapture=()=>{start=null};
lens.onkeydown=e=>{
  const n=e.shiftKey?48:12;
  const d={ArrowUp:[0,-n],ArrowDown:[0,n],ArrowLeft:[-n,0],ArrowRight:[n,0]}[e.key];
  if(d){e.preventDefault();move(...d)}
};
lens.onclick=e=>{if(!e.detail||travel<4)shape()};
new ResizeObserver(place).observe(stage);
document.fonts.ready.then(place);
place();
select(0);

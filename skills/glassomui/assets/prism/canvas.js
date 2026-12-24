// Canvas fallback for embedded views where WebGL2 is unavailable. The optical
// field is evaluated in CSS pixels, then sampled at the display pixel ratio.
// The two colour states share one trace. No continuous animation while idle.
function glassCPU(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return null;
  const fade=(a,b,x)=>smooth(clamp((x-a)/(b-a)));
  const sq=x=>x*x;
  const make=(w,h)=>{
    const node=document.createElement('canvas');
    node.width=w;node.height=h;
    return node;
  };
  let source=null,full=null,soft=null,blurKey='',iw,ih,W,H,frames=0,rebuilds=0,D=1;
  const cache=[];
  function load(g,img){
    const sigma=1.75*g.uv[2]*img.naturalWidth;
    if(img===source&&blurKey===sigma)return;
    iw=img.naturalWidth;ih=img.naturalHeight;
    const c=make(iw,ih),p=c.getContext('2d',{willReadFrequently:true});
    p.drawImage(img,0,0);full=p.getImageData(0,0,iw,ih).data;
    if('filter' in p){
      p.filter='blur('+sigma+'px)';p.drawImage(img,0,0);
      soft=p.getImageData(0,0,iw,ih).data;
    }else{
      const k=make(Math.max(1,Math.round(iw/(sigma*2))),Math.max(1,Math.round(ih/(sigma*2))));
      k.getContext('2d').drawImage(img,0,0,k.width,k.height);
      p.drawImage(k,0,0,iw,ih);soft=p.getImageData(0,0,iw,ih).data;
    }
    cache.length=0;source=img;blurKey=sigma;
  }
  // Bilinear samples use a mirrored continuation at the boundary of the photo.
  function read(out,k,data,x,y){
    x=Math.min(iw-1.00001,x<0?-x:x>=iw?2*iw-1-x:x);
    y=Math.min(ih-1.00001,y<0?-y:y>=ih?2*ih-1-y:y);
    const a=x|0,b=y|0;
    const i=(b*iw+a)*4,j=i+iw*4;
    x-=a;y-=b;
    for(let c=0;c<3;c++)out[k+c]=lerp(lerp(data[i+c],data[i+4+c],x),lerp(data[j+c],data[j+4+c],x),y);
  }
  const lum=(rgb,k)=>.224*rgb[k]+.693*rgb[k+1]+.083*rgb[k+2];
  function plate(id,g,s,box,r,study){
    const [cx,cy,w,h]=box;
    const alpha=id===0&&s.popup?Math.max(s.alpha,Math.min(.625,s.alpha+.126)*s.popup):s.alpha;
    const key=[D,cx,cy,w,h,r,study,alpha,s.split,s.more,s.depth,s.shine,...g.uv].join('/');
    if(cache[id]?.key===key)return cache[id];
    const small=Math.min(w,h);
    const width=Math.ceil(2*w),height=Math.ceil(2*h);
    const nw=Math.ceil(width*D),nh=Math.ceil(height*D);
    const stride=4*(width+1);
    const map=new Float32Array(stride*(height+1));
    const lx=cx*2/g.w-1,ly=cy*2/g.h-1;
    const v=Math.sqrt(1+lx*lx+ly*ly),vx=lx/v,vy=ly/v;
    const ratio=r/Math.max(.5,small),aspect=Math.abs(w-h)/Math.max(.5,small);
    const slab=1-fade(.36,.82,ratio);
    const circle=fade(.80,.99,ratio)*(1-fade(.02,.78,aspect));
    const squircle=fade(.30,.62,ratio)*(1-fade(.78,.96,ratio))*(1-fade(.08,.65,aspect));
    const R=lerp(clamp(.62*r+22,26,48),Math.min(56,.88*r+12),squircle);
    const fullAp=ratio>.79||(ratio>.29&&ratio<.97&&aspect<.66);
    const facetLimit=fullAp?small+2:Math.max(Math.max(clamp(.96*r+26,38,56)+6,R*1.24),28);
    const fog=lerp(fade(.28,1,alpha)*.38,fade(.30,1,alpha*alpha)*.28,study);
    const openness=lerp(alpha,alpha**3,study);
    const power=1-alpha*alpha;
    const meniscus=(f,bev,lip,pExp,capRatio)=>{
      if(f<=0)return 0;
      const s=Math.pow(f,pExp)*.90,c=Math.sqrt(Math.max(0,1-s*s));
      const st=s/1.50,ct=Math.sqrt(Math.max(0,1-st*st));
      const raw=1.947368*bev*lip*(.48+.52*c)*(s*ct-c*st)/Math.max(.001,c*ct+s*st);
      const cap=Math.max(.5,capRatio*bev);
      return raw*cap/Math.sqrt(raw*raw+cap*cap);
    };
    for(let i=0;i<=height;i++){
      const a=(i/height*2-1)*h,y=a/h,ey=h-Math.abs(a);
      for(let j=0;j<=width;j++){
        const b=(j/width*2-1)*w,x=b/w,ex=w-Math.abs(b);
        let nx=Math.max(0,r-ex)*Math.sign(b),ny=Math.max(0,r-ey)*Math.sign(a);
        const n=Math.sqrt(nx*nx+ny*ny),d=Math.max(0,r-n-Math.min(0,r-Math.min(ex,ey)));
        const entry=i*stride+4*j;
        map[entry+2]=d;
        if(d>=facetLimit||n>r+2)continue;
        nx/=Math.max(.001,n);ny/=Math.max(.001,n);
        let dx=0,dy=0;
        if(slab<1){
          const horiz=w>=h;
          const endCap=Math.pow(Math.abs(horiz?nx:ny),1.5);
          const bevel=lerp(Math.max(.5,Math.min(.95*r,50)),Math.max(.5,Math.min(r,54)),endCap);
          const f=clamp(1-d/bevel),off=meniscus(f,bevel,lerp(1.38,1.28,endCap),lerp(1.38,1.34,endCap),lerp(.54,.48,endCap));
          const sCoord=horiz?a:b,sNorm=Math.abs(horiz?y:x);
          const barrel=sCoord*.115*(1-.34*sNorm)*(1-.55*endCap);
          const pull=.065*fade(.05,.95,endCap)*f*(1-.45*f);
          dx=nx*off+b*pull+(horiz?0:barrel);dy=ny*off+a*pull+(horiz?barrel:0);
          if(circle>0){
            const radNorm=Math.min(1,Math.hypot(b,a)/Math.max(1,r));
            const qb=Math.max(.5,Math.min(r,56));
            const q=clamp(1-d/qb);
            const size=-(.24*Math.min(r,72)*radNorm*(1-.28*radNorm*radNorm)+meniscus(q,qb,1.68,1.32,.72));
            const skew=nx*vy-ny*vx,sweep=.04*skew*q,factor=size/Math.sqrt(1+sq(sweep));
            dx=lerp(dx,(nx-ny*sweep)*factor,circle);dy=lerp(dy,(ny+nx*sweep)*factor,circle);
          }
        }
        if(slab>0){
          const ax=Math.max(.5,Math.min(w*.94,R)),ay=Math.max(.5,Math.min(h*.94,R));
          const u=1-ex/ax,v=1-ey/ay;
          const rx=.5*(u+Math.sqrt(u*u+.028)),ry=.5*(v+Math.sqrt(v*v+.028));
          const length=Math.max(.0001,Math.sqrt(rx*rx+ry*ry));
          const mx=Math.sign(b)*fade(0,.15,Math.abs(x))*rx/length;
          const my=Math.sign(a)*fade(0,.15,Math.abs(y))*ry/length;
          const corner=2*Math.abs(mx*my);
          const dist=lerp(lerp(Math.min(ex,ey),d,smooth(corner)),Math.max(0,(1-length)*R),.46*(1-fade(.55,1.05,length)));
          const bevel=Math.max(.5,lerp(lerp(clamp(.72*r+22,28,46),clamp(.96*r+26,38,56),fade(0,.85,corner)),Math.min(.90*r,50),squircle));
          const f=clamp(1-dist/bevel);
          const off=meniscus(f,bevel,lerp(lerp(.95,1.30,corner),1.34,squircle),lerp(lerp(1.44,1.34,corner),1.32,squircle),lerp(lerp(.38,.48,corner),.54,squircle));
          const cush=-.085*squircle*Math.max(0,1-(x*x+y*y));
          dx=lerp(dx,mx*off+b*cush,slab);dy=lerp(dy,my*off+a*cush,slab);
        }
        map[entry]=dx*s.depth;map[entry+1]=dy*s.depth;
        map[entry+3]=s.split*.92*power*(1-fade(.35,20,d));
      }
    }
    const day=make(nw,nh),night=make(nw,nh);
    const dp=day.getContext('2d'),np=night.getContext('2d');
    const dayMap=dp.createImageData(nw,nh),nightMap=np.createImageData(nw,nh);
    const A=dayMap.data,B=nightMap.data;
    const [left,top,u,vv]=g.uv,ratioX=u*iw,ratioY=vv*ih;
    const rgb=new Float32Array(12),taps=new Float32Array(4);
    const ui=1-study;
    const white0=ui*(.14*fade(0,.18,alpha)+s.more*.36),dark0=ui*(.22*fade(0,.18,alpha)+s.more*.32);
    const light=white0+(1-white0)*Math.pow(openness,2.35);
    const dark=dark0+(1-dark0)*openness*openness;
    const edgeFrostW=fade(.25,.85,alpha);
    for(let i=0;i<nh;i++){
      const yf=(i+.5)*height/nh,iy=yf|0,dy=yf-iy,py=cy-h+yf*2*h/height;
      for(let j=0;j<nw;j++){
        const xf=(j+.5)*width/nw,ix=xf|0,dx=xf-ix,px=cx-w+xf*2*w/width;
        let a=iy*stride+ix*4;
        for(let c=0;c<4;c++,a++){
          taps[c]=lerp(lerp(map[a],map[a+4],dx),lerp(map[a+stride],map[a+stride+4],dx),dy);
        }
        const d=taps[2],x=(px-left-taps[0])*ratioX-.5,y=(py-top-taps[1])*ratioY-.5;
        const b=fog*lerp(fade(.16,lerp(Math.min(34,.94*r),R*.706,slab),d),1,edgeFrostW);
        if(b<.999)read(rgb,0,full,x,y);
        if(b>.001){
          read(rgb,3,soft,x,y);
          for(let c=0;c<3;c++)rgb[c]=b>=.999?rgb[3+c]:lerp(rgb[c],rgb[3+c],b);
        }
        if(taps[3]>.001){
          const len=Math.sqrt(sq(taps[0])+sq(taps[1]));
          const span=Math.min(3.55,.111*len+.22)/Math.max(.01,len);
          const ex=span*taps[0]*ratioX,ey=span*taps[1]*ratioY;
          read(rgb,6,full,x+ex*.91,y+ey*.91);read(rgb,9,full,x-ex*1.073,y-ey*1.073);
          const ca=lum(rgb,0),dr=lum(rgb,6)-ca,db=lum(rgb,9)-ca;
          const strength=1.08*taps[3]*fade(1,22,Math.max(Math.abs(dr),Math.abs(db)));
          rgb[0]+=strength*clamp(.74*(rgb[6]-rgb[0])+.53*dr,-122,122);
          rgb[2]+=strength*clamp(.74*(rgb[11]-rgb[2])+.53*db,-122,122);
        }
        const index=(i*nw+j)*4;
        const l=lum(rgb,0)/255;
        const shade=1-.11*sq(px/g.w*2-1)-.08*sq(py/g.h*2-1);
        const gleam=fade(.41,.86,l)*fade(7,82,rgb[0]-rgb[2])*.49;
        const silver=(.393+.48*l)*shade;
        const red=rgb[0],green=rgb[1],blue=rgb[2];
        A[index]=lerp(.984*red*shade+1,243,light);
        A[index+1]=lerp(.994*green*shade+2,249,light);
        A[index+2]=lerp(blue*shade+3,255,light);
        B[index]=lerp((.535*silver+gleam)*red+.5,8,dark);
        B[index+1]=lerp((.662*silver+gleam)*green+4,20,dark);
        B[index+2]=lerp((.865*silver+gleam)*blue+15,39,dark);
        A[index+3]=B[index+3]=255;
      }
    }
    dp.putImageData(dayMap,0,0);np.putImageData(nightMap,0,0);
    const shape=new Path2D();shape.roundRect(cx-w,cy-h,w*2,h*2,r);
    rebuilds++;
    return cache[id]={day,night,key,shape,x:cx-w,y:cy-h,w:w*2,h:h*2};
  }
  function draw(g,s){
    D=g.dpr;
    if(Math.round(g.w*D)!==W||Math.round(g.h*D)!==H){
      W=canvas.width=Math.round(g.w*D);H=canvas.height=Math.round(g.h*D);
    }
    ctx.setTransform(W/g.w,0,0,H/g.h,0,0);
    load(g,s.img);
    const list=[
      plate(2,g,s,g.sun,g.sun[3],0),plate(1,g,s,g.dock,g.navRound,0),
      plate(0,g,s,s.popup?g.modal:g.box,s.popup?lerp(g.corner,28,s.popup):g.corner,s.popup?0:s.inspection)
    ];
    const layer=night=>{
      ctx.drawImage(source,g.uv[0],g.uv[1],1/g.uv[2],1/g.uv[3]);
      ctx.fillStyle=night?'#00102eb3':'#00152a17';ctx.fillRect(0,0,g.w,g.h);
      const shade=ctx.createLinearGradient(0,0,0,162);
      shade.addColorStop(0,'#00122da3');shade.addColorStop(1,'#00122d00');
      ctx.fillStyle=shade;ctx.fillRect(0,0,g.w,162);
      for(let i=0;i<list.length;i++){
        const {shape,day,night:moon,x,y,w,h}=list[i];
        if(i===2&&s.popup){ctx.fillStyle='rgba(0,10,28,'+s.popup*.36+')';ctx.fillRect(0,0,g.w,g.h);}
        ctx.save();
        ctx.shadowBlur=14*D;ctx.shadowColor='#02102348';ctx.shadowOffsetY=4*D;
        ctx.fillStyle='#142541';ctx.fill(shape);
        ctx.restore();ctx.save();ctx.clip(shape);
        ctx.drawImage(night?moon:day,x,y,w,h);
        if(s.shine){
          const line=ctx.createLinearGradient(x,y,x+w*.42,y+h);
          line.addColorStop(0,'#ffffffe3');line.addColorStop(.58,'#ffffff2b');line.addColorStop(1,'#ffffff88');
          ctx.lineWidth=1.25;ctx.strokeStyle=line;ctx.stroke(shape);
        }
        ctx.restore();
      }
    };
    if(s.t<.46)layer(false);
    if(s.arc>0){
      ctx.save();ctx.beginPath();ctx.arc(g.sun[0],g.sun[1],s.arc,0,2*Math.PI);ctx.clip();layer(true);ctx.restore();
    }
    frames++;
  }
  return {draw,cpu:true,info:()=>({kind:'Canvas2D',frames,rebuilds,width:W,height:H})};
}

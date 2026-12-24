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
    const sigma=4.6*g.uv[2]*img.naturalWidth;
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
    const slab=1-fade(.39,.84,r/small),R=Math.min(72,.67*small+.21*r);
    const circle=fade(.81,1,r/small)*(1-fade(.02,.84,Math.abs(w-h)/small));
    const fog=lerp(fade(0,.58,alpha),fade(.04,1,alpha*alpha),study);
    const openness=lerp(alpha,alpha**3,study);
    const power=1-alpha*alpha;
    for(let i=0;i<=height;i++){
      const a=(i/height*2-1)*h,y=a/h,Y=y*(1-y*y),ey=h-Math.abs(a);
      for(let j=0;j<=width;j++){
        const b=(j/width*2-1)*w,x=b/w,X=x*(1-x*x),ex=w-Math.abs(b);
        let nx=Math.max(0,r-ex)*Math.sign(b),ny=Math.max(0,r-ey)*Math.sign(a);
        const n=Math.sqrt(nx*nx+ny*ny),d=Math.max(0,r-n-Math.min(0,r-Math.min(ex,ey)));
        const entry=i*stride+4*j;
        map[entry+2]=d;
        if(d>=Math.max(R*1.38,Math.min(r,46))||n>r+2)continue;
        nx/=Math.max(.001,n);ny/=Math.max(.001,n);
        let dx=0,dy=0;
        if(slab<1){
          const f=clamp(1-d/Math.min(.86*r,35)),p=clamp(1-d/Math.min(.998*r,46));
          const roll=r*p*p*(2.33-1.33*p),end=nx*nx;
          const tilt=nx*vx+ny*vy,skew=nx*vy-ny*vx,diag=2*nx*ny;
          const lens=r*f*f*(.88+.12*f);
          dx=-nx*(1.04+.08*tilt)*lens+roll*((1-.83*end)*(.36*x+.245*y+.23*vx)+.078*x);
          dy=ny*(.685-.13*tilt)*lens+roll*((.22*nx*x+.16*vy)*(.38+.62*end)+.078*y);
          if(circle>0){
            const q=clamp(1-d/Math.min(.9*r,43)),shoulder=4*q*(1-q),t=q*q*(2.32-1.32*q);
            const c=Math.sqrt(1-t*t),st=t/1.48,ct=Math.sqrt(1-st*st);
            const z=.48*skew-.2*diag,sweep=z*(.34+.66*shoulder);
            const turn=smooth(clamp(1.38*sq(nx*y-ny*x)+diag*diag));
            const offset=1.48*r*1.315789*(.565+.435*c)*(t*ct-c*st)/Math.max(.001,c*ct+t*st)
              *(1+shoulder*turn*(.26-.21*tilt))*(-.84)*(1+(.10*diag-.29*tilt)*(.42+.58*shoulder))/Math.sqrt(1+sq(sweep));
            dx=lerp(dx,(nx-ny*sweep)*offset,circle);dy=lerp(dy,(ny+nx*sweep)*offset,circle);
          }
        }
        if(slab>0){
          const u=1-ex/Math.min(w*.945,R*(1.087+.1*y*x-.134*Y));
          const v=1-ey/Math.min(h*.945,R*(1.02+.14*x*y+.19*X-.044*y));
          const rx=.5*(u+Math.sqrt(u*u+.034)),ry=.5*(v+Math.sqrt(v*v+.034));
          const length=Math.max(.0001,Math.sqrt(rx*rx+ry*ry));
          let mx=Math.sign(b)*fade(0,.175,Math.abs(x))*rx/length,my=Math.sign(a)*fade(0,.175,Math.abs(y))*ry/length;
          const curve=2*Math.abs(mx*my);
          const dist=lerp(lerp(Math.min(ex,ey),d,smooth(curve)),Math.max(0,(1-length)*R),.48*(1-fade(.55,1.06,length)));
          const p=clamp(1-dist/Math.min(62,R*(.884+.18*x*y+.18*X)));
          const f=clamp(1-dist/Math.min(48,R*(.714+.14*x*y-.115*Y)));
          const fall=p*p*(2.33-1.33*p),lens=R*f*f*(.88+.12*f);
          mx*=1-.16*y*y;
          const end=mx*mx,tilt=mx*vx+my*vy;
          const moveX=-mx*(1.04+.08*tilt)*lens+R*fall*((1-.83*end)*(.36*x+.245*y+.23*vx+.115*X+.059*y*(1-2*x*x))+
            .078*x+.36*Y*end+.084*curve*my+(1-fall)*(.205*Y*(.5-.64*x)+.108*vx));
          const moveY=my*(.685-.13*tilt)*lens+R*fall*((.22*mx*x+.16*vy)*(.38+.62*end)+.078*y+.16*y*end-
            .07*curve*mx+(1-fall)*.158*X*(.82+.3*y));
          dx=lerp(dx,moveX,slab);dy=lerp(dy,moveY,slab);
        }
        map[entry]=dx*s.depth;map[entry+1]=dy*s.depth;
        map[entry+3]=s.split*power*(1-fade(.35,20,d));
      }
    }
    const day=make(nw,nh),night=make(nw,nh);
    const dp=day.getContext('2d'),np=night.getContext('2d');
    const dayMap=dp.createImageData(nw,nh),nightMap=np.createImageData(nw,nh);
    const A=dayMap.data,B=nightMap.data;
    const [left,top,u,vv]=g.uv,ratioX=u*iw,ratioY=vv*ih;
    const rgb=new Float32Array(12),taps=new Float32Array(4);
    const white0=.551+s.more*.189,dark0=.4+s.more*.25;
    for(let i=0;i<nh;i++){
      const yf=(i+.5)*height/nh,iy=yf|0,dy=yf-iy,py=cy-h+yf*2*h/height;
      for(let j=0;j<nw;j++){
        const xf=(j+.5)*width/nw,ix=xf|0,dx=xf-ix,px=cx-w+xf*2*w/width;
        let a=iy*stride+ix*4;
        for(let c=0;c<4;c++,a++){
          taps[c]=lerp(lerp(map[a],map[a+4],dx),lerp(map[a+stride],map[a+stride+4],dx),dy);
        }
        const d=taps[2],x=(px-left-taps[0])*ratioX-.5,y=(py-top-taps[1])*ratioY-.5;
        const b=fog*fade(.16,lerp(Math.min(34,.94*r),R*.706,slab),d);
        const center=(1-study)*fade(id===2?4:6,id===2?15:id===1?17:24,d);
        const through=1-(1-study)*fade(1,Math.min(32,.94*r),d);
        const veil=lerp(openness,openness*openness*openness,.90*through);
        const light=lerp(veil,white0+(1-white0)*veil*veil*veil,center);
        const dark=lerp(veil,dark0+(1-dark0)*veil*veil,center);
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

function glassGPU(canvas,gl){
  const vertex=`#version 300 es
  void main(){
    vec2 v=vec2((gl_VertexID << 1)&2, gl_VertexID & 2);
    gl_Position=vec4(v*2.-1.,0.,1.);
  }`;
  const make=(type,code)=>{
    const shader=gl.createShader(type);
    gl.shaderSource(shader,code.trim());
    gl.compileShader(shader);
    return shader;
  };
  const vs=make(gl.VERTEX_SHADER,vertex);
  const program=src=>{
    const fs=make(gl.FRAGMENT_SHADER,src);
    const id=gl.createProgram();
    gl.attachShader(id,vs);gl.attachShader(id,fs);gl.linkProgram(id);
    const all=new Map();
    const u=key=>{
      if(!all.has(key))all.set(key,gl.getUniformLocation(id,key));
      return all.get(key);
    };
    const init=()=>{
      if(!gl.getProgramParameter(id,gl.LINK_STATUS))throw Error(gl.getShaderInfoLog(fs)||gl.getShaderInfoLog(vs)||gl.getProgramInfoLog(id));
      gl.deleteShader(fs);
    };
    return {init,use(){gl.useProgram(id)},f:(key,n)=>gl.uniform1f(u(key),n),i:(key,n)=>gl.uniform1i(u(key),n),
      rect:(key,r)=>gl.uniform4fv(u(key),r),vec:(key,x,y)=>gl.uniform2f(u(key),x,y)};
  };
  const shared=`@@COMMON@@`;
  const first=program(shared+`
@@PLATES@@`);
  const second=program(shared+`
@@FINISH@@`);
  first.init();second.init();gl.deleteShader(vs);
  const matte=gl.createFramebuffer();
  const [wall,day,night]=[0,1,2].map((i)=>{
    const tex=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,i===0?gl.MIRRORED_REPEAT:gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,i===0?gl.MIRRORED_REPEAT:gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,i===0?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
    return tex;
  });
  first.use();first.i('photograph',0);
  second.use();second.i('sunMap',1);second.i('moonMap',2);
  gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.disable(gl.DITHER);
  gl.enable(gl.SCISSOR_TEST);
  const max=gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let W=-1,H=-1,sx=1,sy=1,photo=null,version=-1,rebuilds=0,frames=0;
  let lastUV='',lastPlates='',lastCard=null;
  function dimensions(g){
    const px=Math.min(g.dpr,max/Math.max(g.w,g.h));
    W=canvas.width=Math.round(g.w*px);H=canvas.height=Math.round(g.h*px);
    sx=W/g.w;sy=H/g.h;
    gl.viewport(0,0,W,H);
    gl.bindFramebuffer(gl.FRAMEBUFFER,matte);
    [day,night].forEach((tex,i)=>{
      gl.activeTexture(gl.TEXTURE1+i);gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,tex,0);
    });
    gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('유리 캐시를 만들 수 없습니다.');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    for(const prog of [first,second]){
      prog.use();prog.vec('pixels',W,H);prog.vec('screen',g.w,g.h);prog.f('px',px);
    }
    version=-1;
  }
  function upload(im){
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,wall);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
    gl.generateMipmap(gl.TEXTURE_2D);
    photo=im;version=-1;
  }
  function area(b,padding=0,minY=0,maxY=H){
    if(!b){gl.scissor(0,0,W,H);return;}
    const left=Math.max(0,Math.floor((b[0]-b[2]-padding)*sx));
    const top=Math.max(0,Math.floor((b[1]-b[3]-padding)*sy),Math.round(minY*sy));
    const right=Math.min(W,Math.ceil((b[0]+b[2]+padding)*sx));
    const bot=Math.min(H,Math.ceil((b[1]+b[3]+padding)*sy),Math.round(maxY*sy));
    gl.scissor(left,H-bot,Math.max(0,right-left),Math.max(0,bot-top));
  }
  function sharedUniforms(prog,s){
    prog.f('A',s.alpha);
    prog.f('split',s.split);
    prog.f('highContrast',s.more);
    prog.f('edge',s.shine);
  }
  function prepare(g,s){
    const p=first;
    gl.bindFramebuffer(gl.FRAMEBUFFER,matte);
    p.use();sharedUniforms(p,s);
    p.rect('wall',g.uv);p.f('inspection',s.inspection);
    const ratio=photo.naturalWidth*g.uv[2];
    p.f('baseLod',Math.max(0,Math.log2(ratio/sx)-.10));
    p.f('texels',ratio);p.f('depth',s.depth);
    const y1=g.sun[1]+g.sun[3]+6,y2=g.dock[1]-g.dock[3]-6;
    const paint=(id,b,r,pad,top=y1,bottom=y2)=>{
      p.i('part',id);p.vec('clipY',top,bottom);
      if(b){p.rect('box',b);p.f('radius',r);}
      area(b,pad,top,bottom);gl.drawArrays(gl.TRIANGLES,0,3);
    };
    const wallKey=g.uv.join('/')+'@'+g.w+'x'+g.h;
    const glassKey=[s.alpha,s.split,s.more,s.depth,s.shine,...g.sun,...g.dock].join('/');
    const entire=version<0||lastUV!==wallKey;
    // A moving card invalidates only the previous footprint and the new one.
    if(entire)paint(-1,null,0,0,0,g.h);
    else if(lastCard)paint(-1,lastCard,0,30);
    if(entire||glassKey!==lastPlates){
      paint(2,g.sun,g.sun[3],29,-14,y1);
      paint(1,g.dock,g.navRound,29,y2,g.h+20);
    }
    lastUV=wallKey;lastPlates=glassKey;
    lastCard=(s.popup>0?g.modal:g.box).slice();
    if(s.popup>0){
      p.f('depth',s.depth*(1.+.33*Math.sin(Math.PI*s.popup)));
      p.f('A',Math.max(s.alpha,Math.min(.625,s.alpha+.126)*s.popup));
      paint(4,g.modal,28+(g.corner-28)*(1.-s.popup),29);
    }else paint(s.study?3:0,g.box,g.corner,29);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    version=s.revision;rebuilds++;
  }
  function draw(g,s){
    const k=Math.min(g.dpr,max/Math.max(g.w,g.h));
    if(W!==Math.round(g.w*k)||H!==Math.round(g.h*k))dimensions(g);
    if(photo!==s.img)upload(s.img);
    if(version!==s.revision)prepare(g,s);
    const p=second;
    p.use();sharedUniforms(p,s);
    p.f('bendScale',s.depth);
    p.rect('solar',g.sun);p.rect('dock',g.dock);p.rect('selectedBox',g.tab);p.f('enter',s.enter);
    p.f('tabRound',g.navRound-6);p.f('t',s.t);p.f('arc',s.arc);
    p.f('openSheet',s.popup);if(s.popup>0)p.rect('sheet',g.modal);
    const drawPart=(task,rect,pad)=>{
      p.i('task',task);area(rect,pad);gl.drawArrays(gl.TRIANGLES,0,3);
    };
    if((s.t===0||s.t===1)&&s.popup===0){
      area();gl.bindFramebuffer(gl.READ_FRAMEBUFFER,matte);
      gl.readBuffer(gl.COLOR_ATTACHMENT0+s.t);
      gl.blitFramebuffer(0,0,W,H,0,0,W,H,gl.COLOR_BUFFER_BIT,gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
    }else drawPart(0);
    drawPart(1,g.sun,0);
    drawPart(2,g.dock,0);
    if(s.appearance){
      p.rect('bar',g.bar);p.f('barSize',g.thumb);p.f('opacityValue',s.alpha);
      drawPart(3,g.bar,g.thumb*.65);
    }
    if(s.group&&s.enter>.001)g.squares.forEach((b,i)=>{
      p.rect('unitBox',b);p.f('lit',s.units[i]);drawPart(4,b,8);
    });
    frames++;
  }
  return {draw,info:()=>({kind:'WebGL2',frames,rebuilds,width:W,height:H})};
}

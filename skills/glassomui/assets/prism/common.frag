#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 screen, pixels;
uniform float px, A, split, highContrast;
const vec3 L=vec3(.224,.693,.083);
const vec3 frost=vec3(.954,.977,1.);
const vec3 ink=vec3(.031,.079,.152);
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float gauss(float x){return exp(-x*x);}
float peak(float x){float v=max(0.,1.-x*x);return v*v;}
float coverage(float x){return 1.-smoothstep(-.76,.76,x*px);}
float smoothLine(float v,float w){return gauss(v/max(.62/px,w));}
float hash(vec2 p) {
  vec3 k=fract(p.xyx*vec3(.1031,.103,.0973));
  k+=dot(k,k.yzx+33.33);
  return fract((k.x+k.y)*k.z);
}
vec2 position(){return vec2(gl_FragCoord.x,pixels.y-gl_FragCoord.y)*screen/pixels;}
struct Shape {
  vec2 a;
  vec2 n;
  vec2 h;
  float r;
  float sd;
  float d;
};
float boxDist(vec2 a,vec2 h,float r){
  vec2 e=abs(a)-h+r;
  return length(max(e,0.))+min(0.,max(e.x,e.y))-r;
}
Shape shape(vec2 p,vec4 box,float r) {
  vec2 a=p-box.xy,h=box.zw;
  r=min(r,min(h.x,h.y));
  vec2 edge=a-clamp(a,-h+r,h-r);
  float len=length(edge);
  float sd=len+min(max(abs(a.x)-h.x+r,abs(a.y)-h.y+r),0.)-r;
  return Shape(a,edge/max(.001,len),h,r,sd,max(0.,-sd));
}
struct Trace {
  vec2 bend;
  vec2 unit;
  float glint;
  float curve;
  float turn;
};
// A rolled edge can collect light well inside the rim. Solve the green ray
// first. Neither anti-reflection treatment nor spectral splitting scales it.
float slabMix(Shape b){
  return 1.-smoothstep(.36,.82,b.r/max(.5,min(b.h.x,b.h.y)));
}
float squircleMix(Shape b){
  float s=max(.5,min(b.h.x,b.h.y)),ratio=b.r/s,aspect=abs(b.h.x-b.h.y)/s;
  return smoothstep(.30,.62,ratio)*(1.-smoothstep(.78,.96,ratio))*(1.-smoothstep(.08,.65,aspect));
}
float slabReach(Shape b){
  return mix(clamp(.62*b.r+22.,26.,48.),min(56.,.88*b.r+12.),squircleMix(b));
}
float meniscusOffset(float f,float bevel,float lip,float pExp,float capRatio){
  if(f<=0.)return 0.;
  float s=pow(f,pExp)*.90;
  float c=sqrt(max(0.,1.-s*s));
  float st=s/1.50,ct=sqrt(max(0.,1.-st*st));
  float bend=(s*ct-c*st)/max(.001,c*ct+s*st);
  float raw=1.947368*bevel*lip*(.48+.52*c)*bend;
  float cap=max(.5,capRatio*bevel);
  return raw*cap*inversesqrt(raw*raw+cap*cap);
}
vec2 paneAmbientDir(vec2 center,vec2 view){
  float swing=dot(view,vec2(.32,-.18));
  vec2 base=vec2(.56-.83*swing,.83+.56*swing)*inversesqrt(1.+swing*swing);
  float drift=.42*sin(center.x*.0065+center.y*.0042)+.24*cos(center.x*.0031-center.y*.0079);
  float cd=cos(drift),sd=sin(drift);
  return vec2(base.x*cd-base.y*sd,base.x*sd+base.y*cd);
}
// Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
Trace slabRay(Shape b,vec2 center,float facet){
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  vec2 v=clamp(b.a/b.h,vec2(-1.),vec2(1.));
  vec2 e=max(vec2(0.),b.h-abs(b.a));
  float squircle=squircleMix(b);
  float R=slabReach(b);
  vec2 axis=max(vec2(.5),min(b.h*.94,vec2(R)));
  vec2 c=1.-e/axis;
  vec2 rim=.5*(c+sqrt(c*c+.028));
  float len=length(rim);
  vec2 n=sign(b.a)*smoothstep(vec2(0.),vec2(.15),abs(v))*rim/max(.0001,len);
  float corner=2.*abs(n.x*n.y);
  float dist=max(0.,min(e.x,e.y));
  float shaped=mix(dist,b.d,smoothstep(0.,1.,corner));
  float d=mix(shaped,max(0.,(1.-len)*R),.46*(1.-smoothstep(.55,1.05,len)));
  float bEdge=clamp(.72*b.r+22.,28.,46.);
  float bCorner=clamp(.96*b.r+26.,38.,56.);
  float bevel=max(.5,mix(mix(bEdge,bCorner,smoothstep(0.,.85,corner)),min(.90*b.r,50.),squircle));
  float t=sat(1.-d/bevel);
  float lip=mix(mix(.95,1.30,corner),1.34,squircle);
  float pExp=mix(mix(1.44,1.34,corner),1.32,squircle);
  float capR=mix(mix(.38,.48,corner),.54,squircle);
  float cDome=max(0.,1.-dot(v,v));
  vec2 bend=n*meniscusOffset(t,bevel,lip,pExp,capR)-b.a*(.085*squircle*cDome);
  vec2 direction=bend*inversesqrt(max(.0001,dot(bend,bend)));
  vec2 light=paneAmbientDir(center,view);
  float spec=pow(sat(abs(dot(b.n,light)+.22*dot(v,vec2(-b.n.y,b.n.x)))),5.5);
  float slabTurn=sat(corner*.92+.32*squircle+.14*abs(v.x)*(1.-abs(v.y)));
  return Trace(bend*facet,direction,spec,max(t,.32*squircle*cDome),slabTurn);
}
Trace traceRay(Shape b,vec2 center,bool nested,float facet){
  float slab=nested?0.:slabMix(b);
  if(slab>=.9999)return slabRay(b,center,facet);
  vec2 n=b.n;
  float r=b.r;
  vec2 v=clamp(b.a/b.h,vec2(-1.),vec2(1.));
  float shortH=max(.5,min(b.h.x,b.h.y));
  float rimRatio=r/shortH;
  float aspect=abs(b.h.x-b.h.y)/shortH;
  float disk=smoothstep(.80,.99,rimRatio)*(1.-smoothstep(.02,.78,aspect));
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  vec2 tangent=vec2(-n.y,n.x);
  float z=dot(v,tangent);
  vec2 bend;
  float f,turn;
  if(nested){
    float bevel=min(.80*r,16.);
    f=sat(1.-b.d/bevel);
    bend=n*meniscusOffset(f,bevel,1.0,1.75,.58);
    turn=smoothstep(0.,1.,1.38*z*z+4.*n.x*n.x*n.y*n.y);
  }else{
    bool horiz=b.h.x>=b.h.y;
    vec2 longAxis=horiz?vec2(1.,0.):vec2(0.,1.);
    vec2 shortAxis=horiz?vec2(0.,1.):vec2(1.,0.);
    float endCap=pow(abs(dot(n,longAxis)),1.5);
    float bFlank=max(.5,min(.95*r,50.));
    float bEnd=max(.5,min(r,54.));
    float bevel=mix(bFlank,bEnd,endCap);
    f=sat(1.-b.d/bevel);
    float off=meniscusOffset(f,bevel,mix(1.38,1.28,endCap),mix(1.38,1.34,endCap),mix(.54,.48,endCap));
    float sCoord=dot(b.a,shortAxis),sNorm=abs(dot(v,shortAxis));
    vec2 barrel=shortAxis*(sCoord*.115*(1.-.34*sNorm)*(1.-.55*endCap));
    float endCore=smoothstep(.05,.95,endCap);
    bend=n*off+barrel+b.a*(.065*endCore*f*(1.-.45*f));
    f=max(f,.28*sNorm*(1.-endCap));
    turn=smoothstep(0.,1.,.88*endCap+.52*z*z);
    if(disk>0.){
      float radNorm=sat(length(b.a)/max(1.,r));
      float qb=max(.5,min(r,56.));
      float q=sat(1.-b.d/qb);
      float domePull=.24*min(r,72.)*radNorm*(1.-.28*radNorm*radNorm);
      float size=-(domePull+meniscusOffset(q,qb,1.68,1.32,.72));
      float sweep=.04*dot(tangent,view)*q;
      vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
      bend=mix(bend,sphere,disk);
      f=mix(f,max(q,.44*radNorm),disk);
      turn=mix(turn,1.,disk);
    }
  }
  vec2 direction=bend*inversesqrt(max(.0001,dot(bend,bend)));
  vec2 light=paneAmbientDir(center,view);
  float spec=pow(sat(abs(dot(n,light)+z*.22)),5.5);
  if(slab>.0001){
    Trace a=slabRay(b,center,facet);
    return Trace(mix(bend*facet,a.bend,slab),mix(direction,a.unit,slab),mix(spec,a.glint,slab),
      mix(f,a.curve,slab),mix(turn,a.turn,slab));
  }
  return Trace(bend*facet,direction,spec,f,turn);
}
// Unchanged uniform fields produce zero colour separation, including on corners.
vec3 dispersive(vec3 c,vec3 a,vec3 b,float power) {
  vec3 raw=vec3(a.r-c.r,0.,b.b-c.b);
  vec2 lum=vec2(dot(a-c,L),dot(b-c,L));
  vec3 deltas=raw*.74+vec3(lum.x,0.,lum.y)*.53;
  vec3 chroma=max(abs(a-c-lum.x),abs(b-c-lum.y));
  float bound=mix(.205,.96,smoothstep(.024,.069,max(chroma.x,max(chroma.y,chroma.z))));
  float span=abs(deltas.r-deltas.b);
  float contrast=max(abs(lum.x),abs(lum.y));
  return c+power*split*clamp(deltas,vec3(-.48),vec3(.48))*(bound/max(span,bound))*smoothstep(.004,.087,contrast);
}

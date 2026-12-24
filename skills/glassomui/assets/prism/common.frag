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
  return 1.-smoothstep(.39,.84,b.r/min(b.h.x,b.h.y));
}
float slabReach(Shape b){
  return min(72.,min(b.h.x,b.h.y)*.67+.21*b.r);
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
// Smooth 3-shape transition with monotonic soft-capped Snell meniscus.
Trace slabRay(Shape b,vec2 center,float facet){
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  vec2 v=clamp(b.a/b.h,vec2(-1.),vec2(1.));
  vec2 e=max(vec2(0.),b.h-abs(b.a));
  float x=v.x,y=v.y;
  float R=slabReach(b);
  vec2 axis=max(vec2(.5),min(b.h*.945,vec2(R)));
  vec2 c=1.-e/axis;
  vec2 rim=.5*(c+sqrt(c*c+.034));
  float len=length(rim);
  vec2 n=sign(b.a)*smoothstep(vec2(0.),vec2(.175),abs(v))*rim/max(.0001,len);
  float curve=2.*abs(n.x*n.y);
  float dist=max(0.,min(e.x,e.y));
  float shaped=mix(dist,b.d,smoothstep(0.,1.,curve));
  float d=mix(shaped,max(0.,(1.-len)*R),.48*(1.-smoothstep(.55,1.06,len)));
  float bevel=max(.5,min(62.,R*.884));
  float t=sat(1.-d/bevel);
  float halfShort=min(b.h.x,b.h.y);
  float dome=(1.-smoothstep(95.,125.,halfShort))*.04*max(0.,1.-dot(v,v));
  vec2 bend=n*meniscusOffset(t,bevel,1.75,1.75,.72)+b.a*dome;
  vec2 direction=bend*inversesqrt(max(.0001,dot(bend,bend)));
  float swing=dot(view,vec2(.32,-.18));
  vec2 light=vec2(.56-.83*swing,.83+.56*swing)*inversesqrt(1.+swing*swing);
  float spec=pow(sat(abs(dot(b.n,light)+.28*dot(v,vec2(-b.n.y,b.n.x)))),7.);
  return Trace(bend*facet,direction,spec,t,sat(curve+.58*n.x*n.x+.166*abs(x)));
}
Trace traceRay(Shape b,vec2 center,bool nested,float facet){
  float slab=nested?0.:slabMix(b);
  if(slab>=.9999)return slabRay(b,center,facet);
  vec2 n=b.n;
  float r=b.r;
  vec2 v=clamp(b.a/b.h,vec2(-1.),vec2(1.));
  float shortH=min(b.h.x,b.h.y);
  float rimRatio=r/shortH;
  float disk=smoothstep(.81,1.,rimRatio)*(1.-smoothstep(.02,.84,abs(b.h.x-b.h.y)/shortH));
  float bevel=nested?min(.80*r,16.):max(.5,min(.98*r,48.));
  float f=sat(1.-b.d/bevel);
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  vec2 tangent=vec2(-n.y,n.x);
  float z=dot(v,tangent);
  float diagonal=2.*n.x*n.y;
  float turn=smoothstep(0.,1.,1.38*z*z+diagonal*diagonal);
  vec2 bend;
  if(nested){
    bend=n*meniscusOffset(f,bevel,1.0,1.75,.58);
  }else{
    float dome=(1.-smoothstep(95.,125.,shortH))*.04*max(0.,1.-dot(v,v));
    bend=n*meniscusOffset(f,bevel,1.75,1.70,.72)+b.a*dome;
    if(disk>0.){
      float qb=max(.5,min(.96*r,48.));
      float q=sat(1.-b.d/qb);
      float size=-meniscusOffset(q,qb,1.65,1.45,.74);
      float sweep=.05*dot(tangent,view)*q;
      vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
      bend=mix(bend,sphere,disk);
      f=mix(f,q,disk);
    }
  }
  vec2 direction=bend*inversesqrt(max(.0001,dot(bend,bend)));
  float swing=dot(view,vec2(.32,-.18));
  vec2 light=vec2(.56-.83*swing,.83+.56*swing)*inversesqrt(1.+swing*swing);
  float spec=pow(sat(abs(dot(n,light)+z*.28)),7.);
  if(slab>.0001){
    Trace a=slabRay(b,center,facet);
    return Trace(mix(bend*facet,a.bend,slab),mix(direction,a.unit,slab),mix(spec,a.glint,slab),
      mix(f,a.curve,slab),mix(max(turn,disk),a.turn,slab));
  }
  return Trace(bend*facet,direction,spec,f,max(turn,disk));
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

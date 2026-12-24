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
// The pane keeps its measured border. Iso-curvature lines behind it round
// over early, so the long edges ease into the two cylindrical ends.
Trace slabRay(Shape b,vec2 center,float facet){
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  vec2 v=clamp(b.a/b.h,vec2(-1.),vec2(1.));
  vec2 e=max(vec2(0.),b.h-abs(b.a));
  float x=v.x,y=v.y;
  float R=slabReach(b);
  float X=x*(1.-x*x),Y=y*(1.-y*y);
  vec2 axis=R*vec2(1.087+.10*y*x-.134*Y,1.02+.14*x*y+.19*X-.044*y);
  axis=min(b.h*.945,axis);
  vec2 c=(1.-e/axis);
  vec2 rim=.5*(c+sqrt(c*c+.034));
  float len=length(rim);
  vec2 normal=sign(b.a)*smoothstep(vec2(0.),vec2(.175),abs(v))*rim/max(.0001,len);
  // The virtual axis is displaced toward the eye for off-centre panes.
  float curve=2.*abs(normal.x*normal.y);
  float dist=max(0.,min(e.x,e.y));
  float shaped=mix(dist,b.d,smoothstep(0.,1.,curve));
  float d=mix(shaped,max(0.,(1.-len)*R),.48*(1.-smoothstep(.55,1.06,len)));
  float t=sat(1.-d/min(62.,R*(.884+.18*x*y+.18*X)));
  float t2=sat(1.-d/min(48.,R*(.714+.14*x*y-.115*Y)));
  float fall=t*t*(2.33-1.33*t);
  float lens=R*t2*t2*(.88+.12*t2);
  vec2 n=normal;
  n.x*=1.-.16*y*y;
  float tilt=dot(n,view),endRoll=n.x*n.x;
  float skewed=.36*x+.245*y+.23*view.x;
  vec2 bend=vec2(-n.x*(1.04+.08*tilt),n.y*(.685-.13*tilt))*lens;
  bend.x+=R*fall*(1.-.83*endRoll)*(skewed+.115*X+.059*y*(1.-2.*x*x));
  bend.y+=R*fall*(.22*n.x*x+.16*view.y)*(.38+.62*endRoll);
  bend+=R*fall*.078*v;
  // Swept end faces draw light obliquely into the vertical shoulders.
  bend+=R*fall*vec2(.36*Y*endRoll+.084*curve*n.y,.16*y*endRoll-.07*curve*n.x);
  // Near the rear shoulder the line turns gently back toward its source.
  bend+=R*fall*(1.-fall)*vec2(.205*Y*(.5-.64*x)+.108*view.x,.158*X*(.82+.30*y));
  vec2 direction=bend*inversesqrt(max(.0001,dot(bend,bend)));
  float skew=dot(view,vec2(.32,-.18));
  vec2 light=vec2(.56-.83*skew,.83+.56*skew)*inversesqrt(1.+skew*skew);
  float spec=pow(sat(abs(dot(b.n,light)+.28*dot(v,vec2(-b.n.y,b.n.x)))),7.);
  return Trace(bend*facet,direction,spec,t,sat(curve+.58*endRoll+.166*abs(x)));
}
Trace traceRay(Shape b,vec2 center,bool nested,float facet){
  float slab=nested?0.:slabMix(b);
  if(slab>=.9999)return slabRay(b,center,facet);
  vec2 n=b.n;
  float r=b.r;
  vec2 axis=b.a/b.h;
  float shortH=min(b.h.x,b.h.y);
  float rimRatio=r/shortH;
  float round=smoothstep(.81,1.,rimRatio)*(1.-smoothstep(.02,.84,abs(b.h.x-b.h.y)/shortH));
  float roll=smoothstep(.62,.885,rimRatio)*(1.-round);
  float wide=1.-roll-round;
  float bevel=nested?min(.80*r,16.):mix(min(.90*r,43.),min(.86*r,35.),roll);
  float f=sat(1.-b.d/max(.5,bevel));
  float control=nested?1.:roll*.54;
  float s=f*f*mix(2.32-1.32*f,1.5-.5*f,control);
  float c=sqrt(max(0.,1.-s*s)),st=s/1.48,ct=sqrt(1.-st*st);
  float depth=(nested?1.82:1.48)*r*1.315789;
  float offset=depth*(.565+.435*c)*(s*ct-c*st)/max(.001,c*ct+s*st);
  vec2 view=2.*center/screen-1.;
  view*=inversesqrt(1.+dot(view,view));
  float shoulder=4.*f*(1.-f);
  // The blend normal starts turning before a mathematical quarter-circle.
  // This avoids the right-angle kink where the flat meets a rounded corner.
  vec2 edge=b.h-abs(b.a);
  float blend=.5*(1.+(edge.y-edge.x)/sqrt(sq(edge.y-edge.x)+sq(.71*r)));
  vec2 sil=normalize(vec2(blend,1.-blend)*sign(b.a)+vec2(.00001));
  vec2 N=mix(n,sil,wide*(.52+.28*shoulder)*smoothstep(.32,.87,min(abs(axis.x),abs(axis.y))));
  n=N*inversesqrt(max(.000001,dot(N,N)));
  vec2 tangent=vec2(-n.y,n.x);
  float z=dot(axis,tangent);
  float tilt=dot(n,view),skew=dot(tangent,view);
  float diagonal=2.*n.x*n.y;
  float turn=smoothstep(0.,1.,1.38*z*z+diagonal*diagonal);
  float stretch=(b.h.x-b.h.y)/(b.h.x+b.h.y);
  float plate=1.-rimRatio;
  float end=max(0.,stretch*(n.x*n.x-n.y*n.y));
  float crossSlope=n.y*n.y-n.x*n.x;
  float sweep=mix(z*(.32-.12*z*z)+(.24+.29*f)*n.x*n.y+crossSlope*(-.015-.34*f*f*f),
    z*(.82-.28*z*z)+(.20+.28*f)*n.x*n.y+crossSlope*(.22-.40*f),control);
  float fold=turn*(.45+.55*shoulder);
  offset*=1.+shoulder*(.26*turn+.14*end-.21*turn*tilt-plate*(.52-.28*tilt));
  sweep+=fold*(.54*skew-.62*z+.36*diagonal*stretch)+.21*end*shoulder+
       plate*shoulder*(.54*skew+.34*z-.46*tilt);
  if(!nested){
    float z2=z*z;
    // Thin slab: longer, oblique return through the shoulder. The sign of
    // the slope changes across the face and changes again at the corner.
    float axisShift=dot(n,vec2(.32,-.197))+.37*skew;
    float bow=z*(1.21-1.53*z2);
    float skirt=wide*(.24+.76*shoulder);
    sweep+=skirt*(.98*bow+.48*diagonal*stretch+.59*axisShift-.17*crossSlope);
    offset*=1.+wide*shoulder*(.72-.19*turn+.14*crossSlope+.125*tilt);
    // A capsule rolls lengthwise, with stronger end faces. A round optic
    // collects the outer scene along the refracted ray instead.
    sweep+=roll*(.31*skew+.44*bow-.28*tilt*diagonal+.17*crossSlope*f);
    offset*=1.+roll*shoulder*(.25+.24*end-.105*tilt);
    sweep=mix(sweep,(.48*skew-.2*diagonal)*(.34+.66*shoulder),round);
    offset*=mix(1.,-.84*(1.+(.10*diagonal-.29*tilt)*(.42+.58*shoulder)),round);
  }
  vec2 direction=(n+tangent*sweep)*inversesqrt(1.+sweep*sweep);
  vec2 bend=direction*offset;
  if(!nested){
    // The roll at the edge and the broader ground facet have a common
    // tangent. Limit the rate of change as a bright line passes the lip.
    float flank=dot(n,vec2(.59,-.81));
    float pupil=sat(1.-b.d/min(.998*r,46.));
    float rolloff=pupil*pupil*(2.33-1.33*pupil);
    float bow=z*(1.04-.87*z*z);
    float oblique=.31*flank+.25*skew+.67*bow+.138*diagonal;
    float plateSlide=r*rolloff*oblique;
    float bevelEdge=r*(.19+.24*turn)*f*f*(.46+.54*f);
    vec2 lip=n*(abs(offset)*(.89+.17*turn)+.14*r*rolloff)+
       tangent*(plateSlide+bevelEdge*(.59*flank+.34*diagonal+.16*skew));
    bend=mix(bend,lip,wide*.897);
    // The long rail is a cylinder. Collect exterior light at the ends,
    // sweep along the top and bottom, and avoid a focal cusp at both poles.
    float axial=axis.x;
    float endRoll=n.x*n.x;
    float lens=r*f*f*(.88+.12*f);
    float skewed=.36*axial+.245*axis.y+.23*view.x;
    vec2 barrel=vec2(-n.x*(1.04+.08*tilt),n.y*(.685-.13*tilt))*lens;
    barrel.x+=r*rolloff*(1.-.83*endRoll)*skewed;
    barrel.y+=r*rolloff*(.22*n.x*axial+.16*view.y)*(.38+.62*endRoll);
    barrel+=r*rolloff*.078*axis;
    bend=mix(bend,barrel,roll);
    if(dot(bend,bend)>.0001)direction=normalize(bend);
  }
  float swing=dot(view,vec2(.32,-.18));
  vec2 light=vec2(.56-.83*swing,.83+.56*swing)*inversesqrt(1.+swing*swing);
  float spec=pow(sat(abs(dot(n,light)+z*.28)),7.);
  if(slab>.0001){
    Trace a=slabRay(b,center,facet);
    return Trace(mix(bend*facet,a.bend,slab),mix(direction,a.unit,slab),mix(spec,a.glint,slab),
      mix(f,a.curve,slab),mix(max(turn,round),a.turn,slab));
  }
  return Trace(bend*facet,direction,spec,f,max(turn,round));
}
// Unchanged uniform fields produce zero colour separation, including on corners.
vec3 dispersive(vec3 c,vec3 a,vec3 b,float power) {
  vec3 raw=vec3(a.r-c.r,0.,b.b-c.b);
  vec2 lum=vec2(dot(a-c,L),dot(b-c,L));
  vec3 deltas=raw*.74+vec3(lum.x,0.,lum.y)*.53;
  float contrast=max(abs(lum.x),abs(lum.y));
  return c+power*split*clamp(deltas,vec3(-.48),vec3(.48))*smoothstep(.004,.087,contrast);
}

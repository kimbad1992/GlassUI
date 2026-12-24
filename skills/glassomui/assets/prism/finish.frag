uniform sampler2D sunMap, moonMap;
uniform float t, arc, openSheet, opacityValue, edge;
uniform vec4 solar,dock,selectedBox,bar,sheet,card,unitBox;
uniform float lit,enter;
uniform int task;
uniform float barSize,tabRound,cardRound,bendScale;
out vec4 color;
float aa;
vec2 pivot;
const vec3 gold=vec3(1.,.788,.518);
float fill(float x){return 1.-smoothstep(-aa,aa,x);}
@@GLYPH@@

vec2 uv(vec2 p){return vec2(p.x/screen.x,1.-p.y/screen.y);}
float nightAt(vec2 p) {return smoothstep(-28.,28.,arc-length(p-solar.xy));}
vec3 scene(vec2 p){
  vec2 st=uv(p);
  if(t<.122) return textureLod(sunMap,st,0.).rgb;
  if(t>.459) return textureLod(moonMap,st,0.).rgb;
  float ratio=nightAt(p);
  return mix(textureLod(sunMap,st,0.).rgb,textureLod(moonMap,st,0.).rgb,ratio);
}
vec3 exposed(vec2 p){
  vec3 c=scene(p);
  if(t>.32&&t<.99){
    float umbra=smoothstep(.32,.49,t)*(1.-smoothstep(.535,.99,t));
    float partial=sat(length((p-solar.xy)/screen));
    c*=1.-umbra*(.43-.19*partial);
  }
  return c;
}
vec3 selection(vec3 base,vec2 p,vec4 box,float r,bool theme){
  Shape b=shape(p,box,r);
  float shade=boxDist(b.a-vec2(0.,2.1),b.h,b.r);
  float shadow=.083*peak(max(0.,shade)/6.)+.045*smoothLine(b.sd-.62,1.2);
  base*=1.-shadow;
  if(b.sd*px>.76)return base;
  Trace ray=traceRay(b,box.xy,true,bendScale);
  vec2 v=ray.bend+.13*b.a;
  vec2 q=p-v;
  // The moving glass samples its actual parent. Keep the shifted point
  // inside the parent so fully opaque glass never leaks the photograph.
  Shape parent=shape(q,theme?solar:dock,theme?solar.w:tabRound+6.);
  q-=max(0.,parent.sd+3.8)*parent.n;
  float facet=peak((b.d-1.44)/5.55);
  vec3 light=exposed(q);
  float power=1.-A*A;
  if(facet>.001 && split>.001 && power>0.){
    vec2 shift=v*min(.17,2.6/max(.001,length(v)));
    light=dispersive(light,exposed(q+shift),exposed(q-shift),power*facet*.92);
  }
  float k=nightAt(box.xy);
  float center=1.-ray.curve;
  float norm=smoothstep(.2,8.,b.d);
  float glow=gauss((t-.487)/.099);
  vec3 tint=mix(vec3(.976,.99,1.),vec3(.324,.444,.61),k);
  float carry=mix(.268,.245,k);
  vec3 chip=mix(light,tint,carry*(.43+.57*norm));
  if(theme){
    float inkArea=peak(length(b.a/b.h)*1.10);
    chip=mix(chip,ink,.07*k+.22*glow*inkArea);
  }
  float line=smoothLine(b.d-.52,.46);
  float lower=smoothLine(b.d-1.34,.89);
  float glimmer=.107+.34*ray.glint+.117*max(-b.n.y,0.)+.065*dot(light,L);
  chip*=1.-lower*(.037+.074*max(0.,b.n.y));
  chip=mix(chip,vec3(1.),edge*(line*glimmer+.031*ray.glint*gauss(b.d/4.)));
  if(theme) chip+=gold*(.057*glow*facet*ray.glint);
  return mix(base,chip,coverage(b.sd));
}
vec3 unitGlass(vec3 base,vec2 p) {
  float r=unitBox.w*.58;
  Shape b=shape(p,unitBox,r);
  float d=b.d;
  float fall=boxDist(b.a-vec2(0.,1.6),b.h,r);
  vec3 shadow=base*(1.-.122*peak(max(0.,fall)/6.));
  if(b.sd*px>=.76)return mix(base,shadow,enter);
  float glow=4.*lit*(1.-lit);
  Trace ray=traceRay(b,unitBox.xy,true,bendScale);
  vec2 v=ray.bend+.13*b.a;
  vec2 q=p-v;
  vec3 c=exposed(q);
  float rim=peak(d/5.);
  if(rim>0. && split>.001){
    vec2 delta=v*min(.174,2.7/max(.001,length(v)));
    c=dispersive(c,exposed(q+delta),exposed(q-delta),rim*(1.-A*A));
  }
  float f=nightAt(p);
  vec3 resting=mix(vec3(.925,.971,1.),vec3(.28,.391,.53),f);
  vec3 on=mix(vec3(.029,.129,.25),vec3(.802,.918,1.),f);
  float cover=mix(.38,.904,lit);
  c=mix(c,mix(resting,on,lit),cover*(1.-.62*rim));
  c+=vec3(.103,.127,.153)*glow*peak(length(b.a/b.h));
  c*=1.-.074*smoothLine(d-1.21,.84);
  c=mix(c,vec3(1.),edge*(.16+.39*ray.glint)*smoothLine(d-.49,.44));
  return mix(base,mix(shadow,c,coverage(b.sd)),enter);
}
float rail(vec2 p,float start,float end){
  return coverage(length(vec2(p.x-clamp(p.x,start,end),p.y-bar.y))-3.85);
}
vec3 slider(vec3 base,vec2 p){
  float left=bar.x-bar.z,right=bar.x+bar.z,at=mix(left,right,opacityValue);
  vec2 thumb=vec2(at,bar.y);
  vec2 h=vec2(barSize*.5,barSize*.329);
  Shape b=shape(p,vec4(thumb,h),h.y);
  vec2 delta=b.a-clamp(b.a,-h+h.y,h-h.y);
  float gain=peak(length(delta)/h.y);
  vec2 q=p-b.a*vec2(.18,.32)*gain;
  vec3 plate=gain>.0?exposed(q):base;
  float k=nightAt(thumb);
  vec3 tint=mix(vec3(.026,.34,.777),vec3(.471,.804,.994),k);
  vec3 outer=plate;
  // Evaluate the whole rail at the inverse sample point, including the round cap.
  float field=rail(q,left,right),fillAt=rail(q,left,at)*smoothstep(0.,1.,at-left);
  vec3 muted=mix(vec3(.05,.17,.29),vec3(.94,.966,1.),k);
  outer=mix(outer,muted,(.20+.09*k)*field);
  outer=mix(outer,tint,fillAt);
  float castDistance=boxDist(b.a-vec2(0.,2.),b.h,b.r);
  float shadow=.197*peak(max(0.,castDistance)/6.)*(1.-.75*field);
  vec3 front=outer*(1.-shadow);
  if(b.sd*px>.76)return front;
  float ring=smoothLine(b.d-.52,.46);
  float f=peak(b.d/4.6);
  vec3 glass=mix(outer,mix(vec3(1.),vec3(.6,.73,.88),k),(.35-.078*k)*(1.-.64*field));
  float flare=pow(sat(abs(dot(b.n,vec2(.56,.83)))),4.);
  glass*=1.-.076*f;
  glass=mix(glass,vec3(1.),edge*ring*(.36+.45*flare));
  glass+=edge*f*.057*flare;
  return mix(front,glass,coverage(b.sd));
}
void main(){
  vec2 p=position();
  vec3 c=exposed(p);
  if(task==1){
    float k=solar.z/154.;
    vec2 local=(p-solar.xy)/k;
    pivot=vec2(148.6*(t-.5),0.);
    float pulse=sin(3.14159265*t);
    vec4 thumb=vec4(solar.xy+k*pivot,k*vec2(69.9+3.85*pulse,57.+.62*pulse));
    c=selection(c,p,thumb,thumb.w,true);
    aa=.74/(px*k);
    c=icons(c,local);
  }else if(task==2) {
    c=selection(c,p,selectedBox,tabRound,false);
  }else if(task==3){
    c=mix(c,slider(c,p),enter);
  }else if(task==4){
    c=unitGlass(c,p);
  }
  if(openSheet>0.){
    float gap=boxDist(p-sheet.xy,sheet.zw,28.);
    c*=1.-.36*openSheet*smoothstep(-.5,.75,gap);
  }
  color=vec4(c+(hash(gl_FragCoord.xy)-.5)*.0034,1.);
}

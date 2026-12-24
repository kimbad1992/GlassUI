uniform vec4 wall, box;
uniform float radius, baseLod, texels;
uniform vec2 clipY;
uniform sampler2D photograph;
uniform int part;
uniform float depth, edge,inspection;
layout(location=0) out vec4 day;
layout(location=1) out vec4 night;

vec3 imageAt(vec2 p,float level){
  return textureLod(photograph,(p-wall.xy)*wall.zw,max(baseLod,level)).rgb;
}
vec3 cloudy(vec2 q,float sigma){
  float level=log2(max(1.,sigma*.92*texels));
  vec2 a=vec2(.583,.248)*sigma,b=vec2(a.y,-a.x);
  return .25*imageAt(q,level)+.1875*(imageAt(q+a,level)+imageAt(q-a,level)+
    imageAt(q+b,level)+imageAt(q-b,level));
}
void lighting(vec3 c,vec2 p,out vec3 noon,out vec3 late){
  float lum=dot(c,L);
  vec2 u=p/screen;
  float sky=1.-smoothstep(0.,min(.35,150./screen.y),u.y);
  float shade=1.-.21*sky-.11*sq(u.x*2.-1.)-.08*sq(u.y*2.-1.);
  shade-=.36*(1.-smoothstep(.02,.45,u.x))*(1.-smoothstep(.01,.20,u.y));
  float warm=smoothstep(.029,.32,c.r-c.b);
  float lamp=smoothstep(.41,.86,lum)*warm;
  noon=mix(vec3(lum),c,.972)*vec3(.984,.994,1.)*shade+vec3(.005,.008,.013);
  vec3 silver=mix(vec3(lum),c,.76)*vec3(.535,.662,.865);
  late=silver*(.393+.48*lum)*shade+vec3(.002,.014,.058);
  late+=vec3(.089,.095,.142)*smoothstep(.74,1.,lum)*shade;
  late+=c*lamp*.49;
}
vec2 contourAt(vec2 a,vec2 core,float r,vec2 stepVec){
  vec2 q=a+stepVec;
  vec2 c=clamp(q,-core,core);
  vec2 v=q-c;
  float l=length(v);
  return l>.001?c+v*(r/l):q;
}
float rimEnergy(vec3 c,vec3 ref){
  float s=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  vec3 df=abs(c-ref);
  return s*.85+dot(c,L)*.72+max(df.r,max(df.g,df.b))*1.65;
}
void main(){
  vec2 p=position();
  vec3 scene=imageAt(p,baseLod),rawD,rawN;
  lighting(scene,p,rawD,rawN);
  if(part<0){day=vec4(rawD,1.);night=vec4(rawN,1.);return;}
  Shape b=shape(p,box,radius);
  float study=(part==3||part==0)?inspection:0.;
  bool nav=part==1;
  bool toggle=part==2;
  float sdShadow=boxDist(b.a-vec2(.3,6.),b.h,b.r);
  float castStrength=toggle?.077:mix(.135,.108,study);
  float shadow=castStrength*peak(max(0.,sdShadow)/23.)+.042*exp(-abs(b.sd)*.5);
  shadow*=smoothstep(0.,10.,min(p.y-clipY.x,clipY.y-p.y));
  rawD*=1.-shadow;
  rawN*=1.-shadow;
  float d=b.d;
  float power=1.-A*A;
  float rectangular=slabMix(b);
  float reach=slabReach(b);
  float shortH=max(.5,min(b.h.x,b.h.y));
  float ratio=b.r/shortH,aspect=abs(b.h.x-b.h.y)/shortH;
  bool fullAperture=ratio>.79||(ratio>.29&&ratio<.97&&aspect<.66);
  float facetBand=fullAperture?shortH:max(clamp(.96*b.r+26.,38.,56.)+6.,reach*1.24);
  bool onFacet=(d<max(facetBand,28.)) && b.sd<2.1;
  Trace ray=Trace(vec2(0.),vec2(0.),0.,0.,0.);
  if(onFacet)ray=traceRay(b,box.xy,false,depth);
  float f=ray.curve;
  vec2 q=p-ray.bend;
  // Prefer the source resolution. Supersample along the steepest axis of
  // the footprint instead of blurring the whole rim to suppress aliasing.
  vec2 qx=dFdx(q),qy=dFdy(q);
  if(b.sd*px>=.76){day=vec4(rawD,1.);night=vec4(rawN,1.);return;}
  float lx=dot(qx,qx),ly=dot(qy,qy);
  vec2 major=lx>ly?qx:qy;
  float footprint=max(lx,ly);
  float inner=mix(toggle?.82:nav?.84:.92,.95,study)*b.r;
  float centre=smoothstep(.16,mix(min(34.,inner),clamp(.65*b.r+14.,18.,36.),rectangular),d);
  // Crystal-clear Liquid Glass: fine optical softening; extends uniformly to border as opacity rises.
  float sigma=mix(toggle?1.5:nav?1.65:1.75,1.35,study)*(.35+.65*A);
  float fog=mix(smoothstep(.28,1.,A)*.38,smoothstep(.30,1.,A*A)*.28,study);
  float frostAt=fog*mix(centre,1.,smoothstep(.25,.85,A));
  float sharpLod=max(baseLod,.5*log2(max(1.,texels*texels*max(min(lx,ly)*.81,footprint*.09))));
  sharpLod=max(sharpLod,log2(max(.001,(1.-study)*texels*(.92+.18*(1.-smoothstep(.35,24.,d))))));
  vec3 focus=imageAt(q,sharpLod);
  if(footprint*texels*texels>2.65 && onFacet){
    focus=.42*focus+.29*(imageAt(q+major*.328,sharpLod)+imageAt(q-major*.328,sharpLod));
  }
  vec3 soft=focus;
  if(frostAt>.001)soft=cloudy(q,sigma);
  vec3 material=mix(focus,soft,frostAt);
  vec3 glow=vec3(0.),rimTint=vec3(1.);
  float sheen=0.,bgBright=0.,sceneHot=0.,focusLight=0.,pastelGuard=1.;
  vec2 viewV=2.*box.xy/screen-1.;
  viewV*=inversesqrt(1.+dot(viewV,viewV));
  vec2 localLightDir=paneAmbientDir(box.xy,viewV);
  if(d<24.){
    float rLen=length(ray.bend);
    vec2 rn=rLen>.001?ray.bend/rLen:b.n;
    vec2 outN=dot(rn,b.n)<0.?-rn:rn;
    vec2 tang=vec2(-outN.y,outN.x);
    float wrapCurve=smoothstep(.06,.85,ray.turn);
    // Contour-sliding 2-stage TIR rim waveguide (0 trig calls): guides bright & vivid color around the rim.
    float rC=max(18.,b.r);
    vec2 core=max(vec2(0.),b.h-b.r);
    float probeR=clamp(.42*b.r+8.,10.,34.);
    float arc1=clamp((.38+.42*wrapCurve)*rC,18.,44.);
    float arc2=clamp((.85+.85*wrapCurve)*rC,42.,158.);
    float drop1=min(rC*.30,wrapCurve*arc1*.22);
    float drop2=min(rC*.46,wrapCurve*arc2*.30);
    float envLod1=log2(max(1.,2.6*texels)),envLod2=log2(max(1.,4.0*texels));
    vec3 envOut=imageAt(p+outN*probeR,envLod1);
    vec3 envL1=imageAt(box.xy+contourAt(b.a,core,b.r,tang*arc1+outN*(3.-drop1)),envLod1);
    vec3 envR1=imageAt(box.xy+contourAt(b.a,core,b.r,-tang*arc1+outN*(3.-drop1)),envLod1);
    vec3 envL2=imageAt(box.xy+contourAt(b.a,core,b.r,tang*arc2+outN*(3.-drop2)),envLod2);
    vec3 envR2=imageAt(box.xy+contourAt(b.a,core,b.r,-tang*arc2+outN*(3.-drop2)),envLod2);
    float eL1=rimEnergy(envL1,focus),eL2=rimEnergy(envL2,focus);
    float eR1=rimEnergy(envR1,focus),eR2=rimEnergy(envR2,focus);
    float wL1=eL1*eL1*eL1,wL2=eL2*eL2*eL2,wR1=eR1*eR1*eR1,wR2=eR2*eR2*eR2;
    vec3 envL=mix(envL1,envL2,(wL2+.001)/(wL1+wL2+.002));
    vec3 envR=mix(envR1,envR2,(wR2+.001)/(wR1+wR2+.002));
    float lMid=dot(focus,L),lOut=dot(envOut,L),lL=dot(envL,L),lR=dot(envR,L);
    float peakLum=max(lOut,max(lL,lR));
    float lumRange=max(abs(lOut-lMid),abs(lL-lR)*.92);
    bgBright=smoothstep(.20,.86,peakLum);
    vec2 gradLight=outN*(lOut-lMid)*1.6+tang*(lL-lR)*1.5;
    float gradMag=length(gradLight);
    localLightDir=normalize(localLightDir*.36+gradLight*2.3);
    float lightAlign=pow(sat(abs(dot(outN,localLightDir))),2.0);
    sceneHot=sat(bgBright*(.46+.54*lightAlign)+smoothstep(.03,.30,gradMag)*.48);
    float sOut=rimEnergy(envOut,focus),sL=rimEnergy(envL,focus),sR=rimEnergy(envR,focus);
    float pL=sL*sL*sL,pR=sR*sR*sR;
    vec3 sideCol=mix(envR,envL,(pL+.001)/(pL+pR+.002));
    float waveW=clamp(.52+.40*wrapCurve+.34*(max(sL,sR)-sOut),.38,.96);
    vec3 rimCol=mix(envOut,sideCol,waveW);
    float rimLum=dot(rimCol,L);
    rimTint=clamp(mix(vec3(rimLum),rimCol,1.62),0.,1.);
    vec3 rimDelta=abs(rimTint-focus);
    float chromaContrast=max(rimDelta.r,max(rimDelta.g,rimDelta.b));
    focusLight=smoothstep(.014,.22,max(lumRange,chromaContrast*.98));
    pastelGuard=1.-smoothstep(.76,.96,lMid)*.58;
    if(power>0.){
      float shapeDisp=mix(.46+.52*ray.turn,.98,1.-rectangular);
      float dispReach=mix(11.,22.,sat(.35+.45*ray.turn+.25*sceneHot));
      if(d<dispReach && split>.001){
        float span=min(3.2,rLen*.10+.26*f)*(.78+.38*sceneHot);
        float along=dot(b.a/b.h,tang);
        vec2 spread=(rn+.28*along*tang)*span;
        float dLod=max(sharpLod,log2(max(1.,texels*(.82+.35*f))));
        vec3 red=imageAt(q+spread*.88,dLod);
        vec3 blue=imageAt(q-spread*1.08,dLod);
        float shoulder=(1.-smoothstep(.35,dispReach,d))*smoothstep(.02,.24,f);
        vec3 innerRay=dispersive(focus,red,blue,power*1.04*shoulder*shapeDisp*(.74+.50*focusLight));
        material+=(innerRay-focus);
      }
      float lipFadeW=1.-smoothstep(10.,22.,d);
      float tubeW=3.8+3.8*wrapCurve+2.0*sceneHot;
      float rimBand=exp(-d/tubeW)*lipFadeW;
      float wrapAmt=power*rimBand*focusLight*pastelGuard*(.38+.44*wrapCurve)*(.58+.42*sceneHot)*(1.-A*.45);
      material=mix(material,rimTint,wrapAmt);
      glow=power*rimTint*peak((d-1.4)/max(3.8,tubeW))*(.15+.32*sceneHot)*(.42+.58*focusLight)*(.68+.42*ray.turn)*pastelGuard;
      sheen=power*focusLight*(.20+.32*sceneHot+.20*ray.turn);
    }
  }
  vec3 baseDay,baseNight;
  lighting(clamp(material,0.,1.),p,baseDay,baseNight);
  // Apply opacity uniformly all the way to the outer border (d = 0) with no transparent rim ring.
  float ui=1.-study;
  float veil=mix(A,A*A*A,study);
  vec3 clearDay=mix(baseDay,pow(max(baseDay,vec3(0.)),vec3(.78)),.46*ui*(1.-A*.55));
  float baseLight=ui*(.14*smoothstep(0.,.18,A)+highContrast*.36);
  float baseDark=ui*(.22*smoothstep(0.,.18,A)+highContrast*.32);
  float white=baseLight+(1.-baseLight)*pow(veil,2.35);
  float blue=baseDark+(1.-baseDark)*veil*veil;
  vec3 glassDay=mix(clearDay,frost,white);
  vec3 glassNight=mix(baseNight,ink,blue);
  float skewed=b.a.y/b.h.y+.17*b.a.x/b.h.x;
  glassDay+=.013*power*ui*(-skewed)*vec3(.87,.94,1.);
  glassNight+=.02*power*ui*(1.-skewed)*vec3(.46,.68,.93);
  if(d<22.){
    float rimFade=1.-smoothstep(.72,1.,A);
    float along=dot(b.a/b.h,vec2(-b.n.y,b.n.x));
    float specBroad=pow(sat(abs(dot(b.n,localLightDir)+along*.22)),5.5);
    float specPin=pow(sat(abs(dot(b.n,localLightDir)+along*.18)),20.);
    float cushionW=mix(2.2,5.6,sat(.25+.45*ray.turn+.30*sceneHot));
    float lipFade=1.-smoothstep(7.,16.,d);
    float innerGlow=exp(-d/cushionW)*lipFade;
    float contact=smoothLine(d-1.35,.90);
    float polished=smoothLine(d-.60,.58);
    float cut=(.035+.065*max(0.,b.n.y))*(1.-.55*sceneHot)*contact*rimFade;
    float hairline=polished*sat(.10+.14*max(0.,-b.n.y)+rimFade*(.44*bgBright+.48*specBroad*(.32+.68*sceneHot)+.38*specPin*(.38+.62*bgBright)+sheen));
    float cushion=innerGlow*pastelGuard*rimFade*(.018+.13*sceneHot*(.42+.58*ray.turn)+.08*specBroad*(.28+.72*bgBright));
    vec3 tinted=clamp(rimTint*1.18+.14,0.,1.);
    vec3 specDay=mix(vec3(1.),tinted,.66*power*focusLight);
    vec3 specNight=mix(vec3(.93,.966,1.),tinted,.68*power*focusLight);
    float flare=edge*sat(hairline+cushion);
    float pin=edge*specPin*polished*rimFade*(.26+.38*sceneHot)*(1.-A*.32);
    glassDay=glassDay*(1.-cut)+glow;
    glassNight=glassNight*(1.-.78*cut)+glow*.92+power*.16*(material-soft)*peak((d-2.2)/5.5);
    glassDay=mix(glassDay,specDay,min(.94,flare))+specDay*pin;
    glassNight=mix(glassNight,specNight,min(.88,.90*flare))+specNight*(pin*.88);
  }
  float mask=coverage(b.sd);
  day=vec4(mix(rawD,glassDay,mask),1.);
  night=vec4(mix(rawN,glassNight,mask),1.);
}

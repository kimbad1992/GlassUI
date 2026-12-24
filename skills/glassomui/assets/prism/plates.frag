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
  bool onFacet=d<(rectangular>.0001?max(min(.998*b.r,46.),reach*1.38):min(.998*b.r,46.)) && b.sd<2.1;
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
  float diagLit=pow(sat(abs(dot(ray.unit,vec2(.56,.83)))),1.8);
  float rimShape=.55+.45*ray.turn;
  float rimW=mix(5.5,19.5,sat(rimShape*(.35+.65*diagLit)));
  float shoulder=1.-smoothstep(.35,rimW*1.35+6.,d);
  float inner=mix(toggle?.80:nav?.79:.94,.96,study)*b.r;
  float centre=smoothstep(.16,mix(min(34.,inner),reach*.706,rectangular),d);
  float sigma=mix(toggle?4.65:nav?5.1:5.65,4.65,study)*(.75+.46*A);
  float fog=mix(smoothstep(0.,.58,A),smoothstep(.04,1.,A*A),study);
  float frostAt=fog*centre;
  float sharpLod=max(baseLod,.5*log2(max(1.,texels*texels*max(min(lx,ly)*.81,footprint*.09))));
  sharpLod=max(sharpLod,log2(max(.001,(1.-study)*texels*(.92+.36*shoulder))));
  vec3 focus=imageAt(q,sharpLod);
  if(footprint*texels*texels>2.65 && onFacet){
    focus=.42*focus+.29*(imageAt(q+major*.328,sharpLod)+imageAt(q-major*.328,sharpLod));
  }
  vec3 soft=focus;
  if(frostAt>.001)soft=cloudy(q,sigma);
  vec3 material=mix(focus,soft,frostAt);
  vec3 glow=vec3(0.);
  float sheen=0.;
  if(shoulder>0. && power>0.){
    vec2 tangent=vec2(-ray.unit.y,ray.unit.x);
    float along=dot(b.a/b.h,tangent);
    float path=min(b.r*.92,40.)*(.30+f*f*(.52+.38*ray.turn));
    vec2 outside=p+ray.unit*path+tangent*along*path*.18;
    float blur=log2(max(1.,1.44*texels));
    float lod=max(sharpLod,log2(texels*(.79+.49*f)));
    vec3 center=imageAt(q,lod);
    vec3 env=imageAt(outside,blur);
    float delta=abs(dot(env-center,L));
    float focusLight=smoothstep(.016,.32,delta);
    float reach=rimW*1.35+6.*focusLight;
    // Angular dispersion swells organically with curvature, light incidence and backdrop contrast.
    float span=min(5.2,length(ray.bend)*(.14+.004*rimW)+.38*f);
    vec2 spread=(ray.unit+.36*along*tangent)*span;
    vec3 red=imageAt(q+spread*.91,lod);
    vec3 blue=imageAt(q-spread*1.073,lod);
    vec3 innerRay=dispersive(center,red,blue,power*(.88+.22*ray.turn)*(1.+.15*(rimW/18.)));
    vec2 spread2=spread*(.62+.72*f)+tangent*(1.85*f);
    vec3 mirror=dispersive(env,imageAt(outside-spread2,blur),imageAt(outside+spread2,blur),power*.96);
    float coat=peak((d-2.2)/max(6.,reach*.82))*(.20+.34*ray.turn)*mix(.45,1.,focusLight);
    float shoulderDyn=1.-smoothstep(.35,reach,d);
    material+=(innerRay-center)*shoulderDyn;
    material=mix(material,mirror,coat*power);
    // Polar-arc fiber-optic rim-wrap: ensure inward curve hugs circle, pill ends and rect corners.
    float wrapCurve=smoothstep(.04,.85,ray.turn);
    float lipFadeW=1.-smoothstep(14.,28.,d);
    float wrapEnv=exp(-d/max(4.6,rimW*.84))*lipFadeW;
    vec2 outN=dot(ray.unit,b.a)<0.?-ray.unit:ray.unit;
    vec2 wTang=vec2(-outN.y,outN.x);
    float rC=max(18.,b.r);
    float maxArc=min(84.,(.40+.82*wrapCurve)*rC);
    float th1=maxArc*.34/rC,th2=maxArc*.68/rC,th3=maxArc/rC;
    float wLod=log2(max(1.,3.2*texels));
    vec3 wL=.45*imageAt(p+rC*(sin(th1)*wTang-(1.-cos(th1))*wrapCurve*outN),wLod)
      +.35*imageAt(p+rC*(sin(th2)*wTang-(1.-cos(th2))*wrapCurve*outN),wLod)
      +.20*imageAt(p+rC*(sin(th3)*wTang-(1.-cos(th3))*wrapCurve*outN),wLod);
    vec3 wR=.45*imageAt(p-rC*(sin(th1)*wTang+(1.-cos(th1))*wrapCurve*outN),wLod)
      +.35*imageAt(p-rC*(sin(th2)*wTang+(1.-cos(th2))*wrapCurve*outN),wLod)
      +.20*imageAt(p-rC*(sin(th3)*wTang+(1.-cos(th3))*wrapCurve*outN),wLod);
    float cL=max(wL.r,max(wL.g,wL.b))-min(wL.r,min(wL.g,wL.b))+dot(wL,L)*.35;
    float cR=max(wR.r,max(wR.g,wR.b))-min(wR.r,min(wR.g,wR.b))+dot(wR,L)*.35;
    vec3 wrapCol=mix(wR,wL,(cL+.08)/(cL+cR+.16));
    float wLum=dot(wrapCol,L);
    vec3 wrapSat=clamp(mix(vec3(wLum),wrapCol,1.38),0.,1.);
    vec3 wrapDiff=abs(wrapSat-center);
    float wrapFocus=smoothstep(.015,.22,max(wrapDiff.r,max(wrapDiff.g,wrapDiff.b)));
    float rimLift=(1.-A*.55)*(.18+.26*diagLit)*wrapEnv*wrapFocus;
    vec3 wrapped=clamp(dispersive(wrapSat,wL,wR,power*.92*wrapFocus)+rimLift*mix(vec3(1.),wrapSat,.55),0.,1.);
    float wrapAmt=power*wrapEnv*(.46+.40*wrapCurve)*wrapFocus*(1.-A*.55);
    material=mix(material,wrapped,wrapAmt);
    float hot=dot(center,L);
    vec3 crest=max(vec3(0.),.54*mirror+.74*innerRay-.38*scene);
    glow=power*crest*peak((d-2.8)/max(5.5,reach*.72))*(.06+.32*focusLight)*(.78+.42*ray.turn);
    sheen=power*(.18+.64*ray.glint+.26*ray.turn)*(.28+.76*max(hot,dot(env,L))+.24*focusLight);
  }
  vec3 baseDay,baseNight;
  lighting(clamp(material,0.,1.),p,baseDay,baseNight);
  float openness=mix(A,A*A*A,study);
  float through=1.-(1.-study)*smoothstep(1.,min(32.,inner),d);
  float veil=mix(openness,openness*openness*openness,.90*through);
  float readability=(1.-study)*smoothstep(toggle?4.:6.,toggle?15.:nav?17.:24.,d);
  // Keep the wall's tonal steps visible even when the opacity is very low.
  // This correction is continuous in A. It never changes theme or clips luma.
  float centerLight=.551+highContrast*.189;
  float centerDark=.40+highContrast*.25;
  float white=mix(veil,centerLight+(1.-centerLight)*veil*veil*veil,readability);
  float blue=mix(veil,centerDark+(1.-centerDark)*veil*veil,readability);
  vec3 glassDay=mix(baseDay,frost,white);
  vec3 glassNight=mix(baseNight,ink,blue);
  float skewed=b.a.y/b.h.y+.17*b.a.x/b.h.x;
  glassDay+=.013*power*readability*(-skewed)*vec3(.87,.94,1.);
  glassNight+=.02*power*readability*(1.-skewed)*vec3(.46,.68,.93);
  if(onFacet){
    float contact=smoothLine(d-1.25,.92);
    float polished=smoothLine(d-.58,.68);
    float lipFade=1.-smoothstep(14.,28.,d);
    float lipBand=exp(-d/max(2.5,rimW*.48))*lipFade;
    float lipSoft=exp(-d/max(4.5,rimW))*lipFade;
    float beam=sat(.14+.22*max(0.,-b.n.y)+.56*ray.glint+sheen*.58);
    float cut=(.065+.10*max(0.,b.n.y))*contact+.075*gauss((d-2.6)/(1.6+.12*rimW));
    float flare=edge*(polished*beam+(.08+.28*diagLit)*lipBand+(.02+.08*diagLit)*lipSoft);
    glassDay=glassDay*(1.-cut)+glow;
    glassNight=glassNight*(1.-.78*cut)+glow*.946+power*.215*(material-soft)*peak((d-2.4)/6.3);
    glassDay=mix(glassDay,vec3(1.),min(.92,flare));
    glassNight=mix(glassNight,vec3(.93,.966,1.),min(.86,.90*flare));
  }
  float mask=coverage(b.sd);
  day=vec4(mix(rawD,glassDay,mask),1.);
  night=vec4(mix(rawN,glassNight,mask),1.);
}

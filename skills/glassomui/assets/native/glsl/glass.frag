#version 300 es
// GlassomUI 3.2 | use an opaque source from before drawing this pane.
// viewport: bottom-left physical x,y,w,h. uvRect: top-left and signed UV span.
// radius: physical px, 0 for a capsule. unit: framebuffer px per logical pixel.
// role: 0 pane, 1 selection, 2 knob, 3 dock. opacity and contrast: 0..1.
precision highp float;
uniform vec4 viewport,uvRect;
uniform sampler2D sharp,mist,illumination;
uniform float unit,radius,opacity,role,contrast;
out vec4 outColor;
float peak(float x){float k=max(0.,1.-x*x);return k*k;}
vec2 sourceAt(vec2 pos){return uvRect.xy+pos*unit/viewport.zw*uvRect.zw;}
vec3 readSharp(vec2 pos){return textureLod(sharp,sourceAt(pos),0.).rgb;}
vec3 readSoft(vec2 pos){return textureLod(mist,sourceAt(pos),0.).rgb;}
vec3 readLight(vec2 pos){return textureLod(illumination,sourceAt(pos),0.).rgb;}
float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
    if (f <= 0.) return 0.;
    float s = pow(f, pExp) * .90;
    float c = sqrt(max(0., 1. - s * s));
    float st = s / 1.50, ct = sqrt(max(0., 1. - st * st));
    float bend = (s * ct - c * st) / max(.001, c * ct + s * st);
    float raw = 1.947368 * bevel * lip * (.48 + .52 * c) * bend;
    float cap = max(.5, capRatio * bevel);
    return raw * cap * inversesqrt(raw * raw + cap * cap);
}
// Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
vec4 prismRay(vec2 a, vec2 h, vec2 n, float d, float r, vec2 eye) {
    float halfShort=min(h.x,h.y);
    float ratio=r/max(.5,halfShort);
    float aspect=abs(h.x-h.y)/max(.5,halfShort);
    float slab=1.-smoothstep(.36,.82,ratio);
    float disk=smoothstep(.80,.99,ratio)*(1.-smoothstep(.02,.78,aspect));
    float squircle=smoothstep(.30,.62,ratio)*(1.-smoothstep(.78,.96,ratio))*(1.-smoothstep(.08,.65,aspect));
    vec2 v=clamp(a/h,vec2(-1.),vec2(1.));
    vec4 path=vec4(0.);
    if(slab<1.){
        bool horiz=h.x>=h.y;
        vec2 longAxis=horiz?vec2(1.,0.):vec2(0.,1.);
        vec2 shortAxis=horiz?vec2(0.,1.):vec2(1.,0.);
        float endCap=pow(abs(dot(n,longAxis)),1.5);
        float bFlank=max(.5,min(.95*r,50.));
        float bEnd=max(.5,min(r,54.));
        float bevel=mix(bFlank,bEnd,endCap);
        float f=clamp(1.-d/bevel,0.,1.);
        float off=meniscusOffset(f,bevel,mix(1.38,1.28,endCap),mix(1.38,1.34,endCap),mix(.54,.48,endCap));
        float sCoord=dot(a,shortAxis),sNorm=abs(dot(v,shortAxis));
        vec2 barrel=shortAxis*(sCoord*.115*(1.-.34*sNorm)*(1.-.55*endCap));
        vec2 tangent=vec2(-n.y,n.x);
        float z=dot(v,tangent);
        float endCore=smoothstep(.05,.95,endCap);
        vec2 capPull=a*(.065*endCore*f*(1.-.45*f));
        float turn=smoothstep(0.,1.,.88*endCap+.52*z*z);
        path=vec4(n*off+barrel+capPull,max(f,.28*sNorm*(1.-endCap)),turn);
        if(disk>0.){
            float radNorm=clamp(length(a)/max(1.,r),0.,1.);
            float qb=max(.5,min(r,56.));
            float q=clamp(1.-d/qb,0.,1.);
            float domePull=.24*min(r,72.)*radNorm*(1.-.28*radNorm*radNorm);
            float size=-(domePull+meniscusOffset(q,qb,1.68,1.32,.72));
            float sweep=.04*dot(tangent,eye)*q;
            vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
            path=mix(path,vec4(sphere,max(q,.44*radNorm),1.),disk);
        }
    }
    if(slab>0.){
        vec2 e=max(vec2(0.),h-abs(a));
        float R=mix(clamp(.62*r+22.,26.,48.),min(56.,.88*r+12.),squircle);
        vec2 axis=max(vec2(.5),min(h*.94,vec2(R)));
        vec2 u=1.-e/axis;
        vec2 rim=.5*(u+sqrt(u*u+.028));
        float len=length(rim);
        vec2 m=sign(a)*smoothstep(vec2(0.),vec2(.15),abs(v))*rim/max(.0001,len);
        float corner=2.*abs(m.x*m.y);
        float face=mix(min(e.x,e.y),d,smoothstep(0.,1.,corner));
        float dist=mix(face,max(0.,(1.-len)*R),.46*(1.-smoothstep(.55,1.05,len)));
        float bEdge=clamp(.72*r+22.,28.,46.);
        float bCorner=clamp(.96*r+26.,38.,56.);
        float bevel=max(.5,mix(mix(bEdge,bCorner,smoothstep(0.,.85,corner)),min(.90*r,50.),squircle));
        float f=clamp(1.-dist/bevel,0.,1.);
        float lip=mix(mix(.95,1.30,corner),1.34,squircle);
        float pExp=mix(mix(1.44,1.34,corner),1.32,squircle);
        float capR=mix(mix(.38,.48,corner),.54,squircle);
        float off=meniscusOffset(f,bevel,lip,pExp,capR);
        float cDome=max(0.,1.-dot(v,v));
        vec2 cushion=-a*(.085*squircle*cDome);
        float slabTurn=clamp(corner*.92+.32*squircle+.14*abs(v.x)*(1.-abs(v.y)),0.,1.);
        path=mix(path,vec4(m*off+cushion,max(f,.32*squircle*cDome),slabTurn),slab);
    }
    return path;
}
vec2 contourAt(vec2 a, vec2 core, float r, vec2 stepVec) {
    vec2 q=a+stepVec;
    vec2 c=clamp(q,-core,core);
    vec2 v=q-c;
    float l=length(v);
    return l>.001?c+v*(r/l):q;
}
float rimEnergy(vec3 c, vec3 ref) {
    const vec3 LUMA=vec3(.224,.693,.083);
    float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
    vec3 df=abs(c-ref);
    return sat*.85+dot(c,LUMA)*.72+max(df.r,max(df.g,df.b))*1.65;
}

vec3 spectrum(vec3 center, vec3 red, vec3 blue) {
   vec3 LUMA=vec3(.224,.693,.083);
   vec3 dr=red-center,db=blue-center;
   vec2 d=vec2(dot(dr,LUMA),dot(db,LUMA));
   vec3 diff=clamp(vec3(dr.r,0.,db.b)*.74+vec3(d.x,0.,d.y)*.53,vec3(-.48),vec3(.48));
   vec3 chroma=max(abs(dr-d.x),abs(db-d.y));
   float bound=mix(.205,.96,smoothstep(.024,.069,max(chroma.x,max(chroma.y,chroma.z))));
   float span=abs(diff.r-diff.b);
   return diff*(bound/max(span,bound))*smoothstep(.004,.087,max(abs(d.x),abs(d.y)));
 }

void main(){
    vec2 p=(gl_FragCoord.xy-viewport.xy)/unit;
    vec2 size=viewport.zw/unit;
    p.y=size.y-p.y;
    float veil=clamp(opacity,0.,1.);
    float corner=radius<=0.?min(size.x,size.y)*.5:radius/unit;
    // p와 size는 판 안의 논리 좌표다. 유리와 색 분산의 지지 범위를 분리한다.
    vec2 halfSize=size*.5;
    float r=min(min(halfSize.x,halfSize.y),corner);
    vec2 a=p-halfSize;
    vec2 edge=a-clamp(a,-halfSize+r,halfSize-r);
    float len=length(edge);
    vec2 n=edge/max(len,.001);
    float sd=len+min(max(abs(a.x)-halfSize.x+r,abs(a.y)-halfSize.y+r),0.)-r;
    float d=max(0.,-sd);
    if(sd*unit>.86)discard;
    float coverage=1.-smoothstep(-.86,.86,sd*unit);
    bool selection=role>=.5 && role<1.5;
    bool knob=role>=1.5 && role<2.5;
    bool nested=selection||knob;
    vec2 eye=nested?vec2(0.):sign(uvRect.zw)*(2.*uvRect.xy+uvRect.zw-1.);
    eye*=inversesqrt(1.+dot(eye,eye));
    float angle=dot(eye,vec2(.32,-.18));
    vec2 baseDir=vec2(.56-.83*angle,.83+.56*angle)*inversesqrt(1.+angle*angle);
    vec2 paneCenter=(viewport.xy+viewport.zw*.5)/unit;
    float drift=.42*sin(paneCenter.x*.0065+paneCenter.y*.0042)+.24*cos(paneCenter.x*.0031-paneCenter.y*.0079);
    float cd=cos(drift),sd_=sin(drift);
    vec2 lightDir=nested?baseDir:vec2(baseDir.x*cd-baseDir.y*sd_,baseDir.x*sd_+baseDir.y*cd);
    float power=contrast>.5?0.:1.-veil*veil;
    vec2 tangent=vec2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    vec3 rgb;
    if(!nested){
        const vec3 LUMA=vec3(.224,.693,.083);
        vec4 optic=prismRay(a,halfSize,n,d,r,eye);
        vec2 ray=optic.xy;
        vec2 q=p-ray;
        float slope=optic.z,turn=optic.w;
        float halfShort=min(halfSize.x,halfSize.y);
        float slab=1.-smoothstep(.36,.82,r/max(.5,halfShort));
        float depth=mix(min(34.,.92*r),clamp(.65*r+14.,18.,36.),slab);
        float frost=smoothstep(.22,1.,veil)*.56*smoothstep(.16,max(.5,depth),d);
        vec3 mid=readSharp(q);
        vec3 scene=frost>.001?mix(mid,readSoft(q),frost):mid;
        float finish=0.,bgBright=0.,sceneHot=0.,focus=0.,pastelGuard=1.;
        vec2 localLightDir=lightDir;
        vec3 rimTint=vec3(1.),light=vec3(0.);
        if(d<24.){
            float rLen=length(ray);
            vec2 rn=rLen>.001?ray/rLen:n;
            vec2 outN=dot(rn,n)<0.?-rn:rn;
            vec2 tang=vec2(-outN.y,outN.x);
            float wrapCurve=smoothstep(.06,.85,turn);
            float rC=max(18.,r);
            vec2 core=max(vec2(0.),halfSize-r);
            float probeR=clamp(.42*r+8.,10.,34.);
            float arc1=clamp((.38+.42*wrapCurve)*rC,18.,44.);
            float arc2=clamp((.85+.85*wrapCurve)*rC,42.,158.);
            float drop1=min(rC*.30,wrapCurve*arc1*.22);
            float drop2=min(rC*.46,wrapCurve*arc2*.30);
            vec3 envOut=readLight(p+outN*probeR);
            vec3 envL1=readLight(halfSize+contourAt(a,core,r,tang*arc1+outN*(3.-drop1)));
            vec3 envR1=readLight(halfSize+contourAt(a,core,r,-tang*arc1+outN*(3.-drop1)));
            vec3 envL2=readLight(halfSize+contourAt(a,core,r,tang*arc2+outN*(3.-drop2)));
            vec3 envR2=readLight(halfSize+contourAt(a,core,r,-tang*arc2+outN*(3.-drop2)));
            float eL1=rimEnergy(envL1,mid),eL2=rimEnergy(envL2,mid);
            float eR1=rimEnergy(envR1,mid),eR2=rimEnergy(envR2,mid);
            float wL1=eL1*eL1*eL1,wL2=eL2*eL2*eL2,wR1=eR1*eR1*eR1,wR2=eR2*eR2*eR2;
            vec3 envL=mix(envL1,envL2,(wL2+.001)/(wL1+wL2+.002));
            vec3 envR=mix(envR1,envR2,(wR2+.001)/(wR1+wR2+.002));
            float lMid=dot(mid,LUMA),lOut=dot(envOut,LUMA),lL=dot(envL,LUMA),lR=dot(envR,LUMA);
            float peakLum=max(lOut,max(lL,lR));
            float lumRange=max(abs(lOut-lMid),abs(lL-lR)*.92);
            bgBright=smoothstep(.20,.86,peakLum);
            vec2 gradLight=outN*(lOut-lMid)*1.6+tang*(lL-lR)*1.5;
            float gradMag=length(gradLight);
            localLightDir=normalize(lightDir*.36+gradLight*2.3);
            float lightAlign=pow(clamp(abs(dot(outN,localLightDir)),0.,1.),2.0);
            sceneHot=clamp(bgBright*(.46+.54*lightAlign)+smoothstep(.03,.30,gradMag)*.48,0.,1.);
            float sOut=rimEnergy(envOut,mid),sL=rimEnergy(envL,mid),sR=rimEnergy(envR,mid);
            float pL=sL*sL*sL,pR=sR*sR*sR;
            vec3 sideCol=mix(envR,envL,(pL+.001)/(pL+pR+.002));
            float waveW=clamp(.52+.40*wrapCurve+.34*(max(sL,sR)-sOut),.38,.96);
            vec3 rimCol=mix(envOut,sideCol,waveW);
            float rimLum=dot(rimCol,LUMA);
            rimTint=clamp(mix(vec3(rimLum),rimCol,1.62),0.,1.);
            vec3 rimDelta=abs(rimTint-mid);
            float chromaContrast=max(rimDelta.r,max(rimDelta.g,rimDelta.b));
            focus=smoothstep(.014,.22,max(lumRange,chromaContrast*.98));
            pastelGuard=1.-smoothstep(.76,.96,lMid)*.58;
            if(power>0.){
                float shapeDisp=mix(.46+.52*turn,.98,1.-slab);
                float dispReach=mix(11.,22.,clamp(.35+.45*turn+.25*sceneHot,0.,1.));
                if(d<dispReach){
                    float span=min(3.2,rLen*.10+.26*slope)*(.78+.38*sceneHot);
                    float skew=dot(a/halfSize,tang);
                    vec2 offset=(rn+.28*skew*tang)*span;
                    vec3 disp=spectrum(mid,readSharp(q+offset*.88),readSharp(q-offset*1.08));
                    float shoulder=(1.-smoothstep(.35,dispReach,d))*smoothstep(.02,.24,slope);
                    scene+=disp*power*.52*shoulder*shapeDisp*(.74+.50*focus);
                }
                float lipFadeW=1.-smoothstep(10.,22.,d);
                float tubeW=3.8+3.8*wrapCurve+2.0*sceneHot;
                float rimBand=exp(-d/tubeW)*lipFadeW;
                float wrapAmt=power*rimBand*focus*pastelGuard*(.38+.44*wrapCurve)*(.58+.42*sceneHot)*(1.-veil*.45);
                scene=mix(scene,rimTint,wrapAmt);
                light=power*rimTint*peak((d-1.4)/max(3.8,tubeW))*(.15+.32*sceneHot)*(.42+.58*focus)*(.68+.42*turn)*pastelGuard;
                finish=power*focus*(.20+.32*sceneHot+.20*turn);
            }
        }
        rgb=mix(scene,vec3(251.,251.,254.)/255.,veil)+light;
        if(d<22.){
            float pixel=1./unit;
            float specBroad=pow(clamp(abs(dot(n,localLightDir)+along*.22),0.,1.),5.5);
            float specPin=pow(clamp(abs(dot(n,localLightDir)+along*.18),0.,1.),20.);
            float cushionW=mix(2.2,5.6,clamp(.25+.45*turn+.30*sceneHot,0.,1.));
            float lipFade=1.-smoothstep(7.,16.,d);
            float innerGlow=exp(-d/cushionW)*lipFade;
            float contact=(d-1.35)/max(.62*pixel,.90);
            float line=(d-.60)/max(.55*pixel,.58);
            float linePeak=exp(-line*line);
            float shadeCut=(.035+.065*max(0.,n.y))*(1.-.55*sceneHot)*exp(-contact*contact);
            rgb*=1.-shadeCut;
            float hairline=linePeak*clamp(.10+.14*max(0.,-n.y)+.44*bgBright+.48*specBroad*(.32+.68*sceneHot)+.38*specPin*(.38+.62*bgBright)+finish,0.,.97);
            float cushion=innerGlow*pastelGuard*(.018+.13*sceneHot*(.42+.58*turn)+.08*specBroad*(.28+.72*bgBright));
            vec3 specColor=mix(vec3(1.),clamp(rimTint*1.18+.14,0.,1.),.66*power*focus);
            rgb=mix(rgb,specColor,clamp(hairline+cushion,0.,.96));
            rgb+=specColor*(specPin*linePeak*(.26+.38*sceneHot)*(1.-veil*.32));
        }
    }else{
        float bevel=min(.80*r,selection?16.:28.);
        float f=clamp(1.-d/max(.5,bevel),0.,1.);
        float depth=(knob?.33:1.82)*r*100./76.;
        vec2 ray;
        float offset;
        if(knob){
            // Keep the centre and both rail tangents fixed.
            ray=a*vec2(.18,.32)*peak(len/max(r,.001));
            offset=length(ray);
        }else{
            offset=meniscusOffset(f,bevel,1.0,1.75,.58);
            ray=n*offset+a*.13;
        }
        vec2 q=clamp(p-ray,vec2(.5),max(vec2(.5),size-.5));
        rgb=readSharp(q);
        if(power>0.&&offset>.4){
            float rangePx=depth*.625+(selection?.065:.05)*max(size.x,size.y);
            vec2 shift=ray*min(.22,3.2/max(.01,rangePx));
            vec2 sides=vec2(readSharp(q-shift).r,readSharp(q+shift).b);
            rgb.rb=mix(rgb.rb,sides,power*.804*peak((d-1.65)/4.1));
        }
        if(f>0.){
            float line=exp(-d/.52);
            float spec=pow(min(1.,abs(dot(n,lightDir)+along*.28)),5.);
            float gleam=clamp(.1+spec*.92+smoothstep(.15,.65,-n.y)*.26,0.,1.);
            float insetShade=exp(-abs(d-1.04)/2.08)*(.038+.057*max(n.y,0.));
            float shine=line*gleam+.099*spec*f*f+.036*(1.-n.y)*f+max(n.y,0.)*pow(f,6.)*.21;
            rgb*=1.-line*(1.-gleam)*.37-smoothstep(0.,1.,f*1.65)*.045*(1.-spec)-insetShade;
            rgb=mix(rgb,vec3(1.),clamp(shine,0.,1.));
        }
    }
    outColor=vec4(rgb,coverage);
}

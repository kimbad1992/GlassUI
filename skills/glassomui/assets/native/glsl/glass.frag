#version 300 es
// GlassomUI 3.1 | use an opaque source from before drawing this pane.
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
// GlassomUI Prism hybrid. Smooth 3-shape rim/slab transition with monotonic
// soft-capped Snell meniscus (no S-twist, inverse-S or fold-over loop).
vec4 prismRay(vec2 a, vec2 h, vec2 n, float d, float r, vec2 eye) {
    float halfShort=min(h.x,h.y);
    float ratio=r/halfShort;
    float slab=1.-smoothstep(.39,.84,ratio);
    vec2 v=clamp(a/h,vec2(-1.),vec2(1.));
    float x=v.x,y=v.y;
    float dome=(1.-smoothstep(95.,125.,halfShort))*.04*max(0.,1.-dot(v,v));
    vec4 path=vec4(0.);
    if(slab<1.){
        float disk=smoothstep(.81,1.,ratio)*(1.-smoothstep(.02,.84,abs(h.x-h.y)/halfShort));
        float bevel=max(.5,min(.98*r,48.));
        float f=clamp(1.-d/bevel,0.,1.);
        float off=meniscusOffset(f,bevel,1.75,1.70,.72);
        vec2 tangent=vec2(-n.y,n.x);
        float z=dot(v,tangent),diagonal=2.*n.x*n.y;
        float turn=smoothstep(0.,1.,1.38*z*z+diagonal*diagonal);
        path=vec4(n*off+a*dome,f,turn);
        if(disk>0.){
            float qb=max(.5,min(.96*r,48.));
            float q=clamp(1.-d/qb,0.,1.);
            float size=-meniscusOffset(q,qb,1.65,1.45,.74);
            float sweep=.05*dot(tangent,eye)*q;
            vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
            path=mix(path,vec4(sphere,q,1.),disk);
        }
    }
    if(slab>0.){
        vec2 e=max(vec2(0.),h-abs(a));
        float R=min(72.,.67*halfShort+.21*r);
        vec2 axis=max(vec2(.5),min(h*.945,vec2(R)));
        vec2 u=1.-e/axis;
        vec2 rim=.5*(u+sqrt(u*u+.034));
        float len=length(rim);
        vec2 m=sign(a)*smoothstep(vec2(0.),vec2(.175),abs(v))*rim/max(.0001,len);
        float turn=2.*abs(m.x*m.y);
        float face=mix(min(e.x,e.y),d,smoothstep(0.,1.,turn));
        float dist=mix(face,max(0.,(1.-len)*R),.48*(1.-smoothstep(.55,1.06,len)));
        float bevel=max(.5,min(62.,R*.884));
        float f=clamp(1.-dist/bevel,0.,1.);
        float off=meniscusOffset(f,bevel,1.75,1.75,.72);
        path=mix(path,vec4(m*off+a*dome,f,min(1.,turn+.58*m.x*m.x+.166*abs(x))),slab);
    }
    return path;
}

vec3 spectrum(vec3 center, vec3 red, vec3 blue) {
   vec3 LUMA=vec3(.224,.693,.083);
   vec3 dr=red-center,db=blue-center;
   vec2 d=vec2(dot(dr,LUMA),dot(db,LUMA));
   vec3 diff=clamp(vec3(dr.r,0.,db.b)*.74+vec3(d.x,0.,d.y)*.53,vec3(-.48),vec3(.48));
   // A neutral line can cross a tinted sheet. Limit only the extra
   // red/blue separation where the two colour changes are nearly gray.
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
    // The nested lens samples its completed rail or menu. The three pane
    // profiles share the same base ray whether dispersion is on or off.
    bool selection=role>=.5 && role<1.5;
    bool knob=role>=1.5 && role<2.5;
    bool nested=selection||knob;
    vec2 eye=nested?vec2(0.):sign(uvRect.zw)*(2.*uvRect.xy+uvRect.zw-1.);
    eye*=inversesqrt(1.+dot(eye,eye));
    float angle=dot(eye,vec2(.32,-.18));
    vec2 lightDir=vec2(.56-.83*angle,.83+.56*angle)*inversesqrt(1.+angle*angle);
    float power=contrast>.5?0.:1.-veil*veil;
    vec2 tangent=vec2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    vec3 rgb;
    if(!nested){
        vec4 optic=prismRay(a,halfSize,n,d,r,eye);
        vec2 ray=optic.xy;
        vec2 q=p-ray;
        float slope=optic.z,turn=optic.w;
        float halfShort=min(halfSize.x,halfSize.y);
        float slab=1.-smoothstep(.39,.84,r/halfShort);
        float depth=mix(min(34.,.94*r),min(72.,.67*halfShort+.21*r)*.706,slab);
        float frost=smoothstep(0.,.62,veil)*smoothstep(.16,max(.5,depth),d);
        vec3 mid=readSharp(q);
        vec3 scene=mid;
        if(frost>0.)scene=mix(scene,readSoft(q),frost);
        float finish=0.;
        vec3 light=vec3(0.);
        float rLen=length(ray);
        vec2 rn=rLen>.001?ray/rLen:n;
        float diagLit=pow(min(1.,abs(dot(rn,lightDir))),1.8);
        float rimShape=.55+.45*turn;
        float rimW=mix(5.5,19.5,clamp(rimShape*(.35+.65*diagLit),0.,1.));
        float baseReach=rimW*1.35+6.;
        if(power>0. && d<baseReach){
            vec2 axis=rn;
            vec2 lateral=vec2(-axis.y,axis.x);
            float skew=dot(a/halfSize,lateral);
            float path=min(r*.92,40.)*(.30+slope*slope*(.52+.38*turn));
            vec2 outside=p+(axis+lateral*skew*.18)*path;
            vec3 env=readLight(outside);
            float delta=abs(dot(env-mid,vec3(.224,.693,.083)));
            float focus=smoothstep(.016,.32,delta);
            float reach=rimW*1.35+6.*focus;
            float span=min(5.2,rLen*(.14+.004*rimW)+.38*slope);
            vec2 offset=(axis+.36*skew*lateral)*span;
            vec3 disp=spectrum(mid,readSharp(q+offset*.91),readSharp(q-offset*1.073));
            float shoulder=1.-smoothstep(.35,reach,d);
            scene+=disp*power*.5*shoulder*(.88+.22*turn)*(1.+.15*(rimW/18.));
            if(d<reach){
                vec2 second=offset*(.62+.72*slope)+lateral*(1.85*slope);
                vec3 mirror=env+power*.48*spectrum(env,readLight(outside-second),readLight(outside+second));
                float coat=peak((d-2.2)/max(6.,reach*.82))*(.20+.34*turn)*focus;
                scene=mix(scene,mirror,coat*power);
                float wrapCurve=smoothstep(.04,.85,turn);
                float lipFadeW=1.-smoothstep(14.,28.,d);
                float wrapEnv=exp(-d/max(4.6,rimW*.84))*lipFadeW;
                vec2 outN=dot(axis,a)<0.?-axis:axis;
                vec2 wTang=vec2(-outN.y,outN.x);
                float rC=max(18.,r);
                float maxArc=min(84.,(.40+.82*wrapCurve)*rC);
                float th1=maxArc*.34/rC,th2=maxArc*.68/rC,th3=maxArc/rC;
                vec3 wL=.45*readLight(p+rC*(sin(th1)*wTang-(1.-cos(th1))*wrapCurve*outN))
                    +.35*readLight(p+rC*(sin(th2)*wTang-(1.-cos(th2))*wrapCurve*outN))
                    +.20*readLight(p+rC*(sin(th3)*wTang-(1.-cos(th3))*wrapCurve*outN));
                vec3 wR=.45*readLight(p-rC*(sin(th1)*wTang+(1.-cos(th1))*wrapCurve*outN))
                    +.35*readLight(p-rC*(sin(th2)*wTang+(1.-cos(th2))*wrapCurve*outN))
                    +.20*readLight(p-rC*(sin(th3)*wTang+(1.-cos(th3))*wrapCurve*outN));
                vec3 LUMAw=vec3(.224,.693,.083);
                float cL=max(wL.r,max(wL.g,wL.b))-min(wL.r,min(wL.g,wL.b))+dot(wL,LUMAw)*.35;
                float cR=max(wR.r,max(wR.g,wR.b))-min(wR.r,min(wR.g,wR.b))+dot(wR,LUMAw)*.35;
                vec3 wrapCol=mix(wR,wL,(cL+.08)/(cL+cR+.16));
                float wLum=dot(wrapCol,LUMAw);
                vec3 wrapSat=clamp(mix(vec3(wLum),wrapCol,1.38),0.,1.);
                vec3 wrapDiff=abs(wrapSat-mid);
                float wrapFocus=smoothstep(.015,.22,max(wrapDiff.r,max(wrapDiff.g,wrapDiff.b)));
                vec3 wrapPrism=spectrum(wrapSat,wL,wR)*(.46*wrapFocus);
                float rimLift=(1.-veil*.55)*(.18+.26*diagLit)*wrapEnv*wrapFocus;
                vec3 wrapped=clamp(wrapSat+power*wrapPrism+rimLift*mix(vec3(1.),wrapSat,.55),0.,1.);
                float wrapAmt=power*wrapEnv*(.46+.40*wrapCurve)*wrapFocus*(1.-veil*.55);
                scene=mix(scene,wrapped,wrapAmt);
                light=power*max(vec3(0.),.54*mirror+.74*(mid+disp)-.38*readSharp(p))
                    *peak((d-2.8)/max(5.5,reach*.72))*(.32*focus)*(.78+.42*turn);
                finish=power*focus*(.26+.30*turn);
            }
        }
        rgb=mix(scene,vec3(251.,251.,254.)/255.,veil)+light;
        if(d<28.){
            float pixel=1./unit;
            float spec=pow(min(1.,abs(dot(n,lightDir)+along*.28)),7.);
            float lipFade=1.-smoothstep(14.,28.,d);
            float lipBand=exp(-d/max(2.5,rimW*.48))*lipFade;
            float lipSoft=exp(-d/max(4.5,rimW))*lipFade;
            float contact=(d-1.25)/max(.62*pixel,.92);
            float line=(d-.58)/max(.62*pixel,.68);
            float beam=min(1.,.14+.22*max(0.,-n.y)+.56*spec+finish);
            float thick=(d-2.6)/(1.6+.12*rimW);
            rgb*=1.-(.065+.10*max(0.,n.y))*exp(-contact*contact)-.075*exp(-thick*thick);
            float shine=min(1.,.92*exp(-line*line)*beam+(.08+.28*diagLit)*lipBand+(.02+.08*diagLit)*lipSoft);
            rgb=mix(rgb,vec3(1.),shine);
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

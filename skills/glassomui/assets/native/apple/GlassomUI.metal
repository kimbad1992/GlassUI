#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// GlassomUI 4.0.0 Metal Optical Engine for SwiftUI (iOS 17+ / macOS 14+).
// Apply to the current, opaque background layer before adding foreground labels.
namespace xg {
    inline float sat(float x){return clamp(x,0.f,1.f);}
    inline float gauss(float x){return exp(-x*x);}
    inline float peak(float x){float k=max(0.f,1.f-x*x);return k*k;}
    inline float smoothLine(float v, float w, float ds){return gauss(v/max(.62f/max(1.f,ds),w));}
    inline float cov(float sd, float ds){return 1.f-smoothstep(-.76f,.76f,sd*max(1.f,ds));}
    inline float boxDist(float2 a, float2 h, float r){
        float2 e=abs(a)-h+r;
        return length(max(e,0.f))+min(0.f,max(e.x,e.y))-r;
    }
    inline float railAt(float2 p, float startX, float endX, float cy, float rad, float ds){
        return cov(length(float2(p.x-clamp(p.x,startX,endX),p.y-cy))-rad,ds);
    }
    inline float4 sampleAt(SwiftUI::Layer layer, float4 bounds, float2 p){
        return float4(layer.sample(clamp(p,bounds.xy+.5f,bounds.xy+bounds.zw-.5f)));
    }
    inline float3 diffuse(SwiftUI::Layer layer, float4 bounds, float2 q, float sigma){
        float2 x=float2(sigma*1.414214f,0.f),y=x.yx;
        float3 rgb=4.f*sampleAt(layer,bounds,q).rgb;
        rgb+=2.f*(sampleAt(layer,bounds,q+x).rgb+sampleAt(layer,bounds,q-x).rgb+
                  sampleAt(layer,bounds,q+y).rgb+sampleAt(layer,bounds,q-y).rgb);
        rgb+=sampleAt(layer,bounds,q+x+y).rgb+sampleAt(layer,bounds,q+x-y).rgb+
             sampleAt(layer,bounds,q-x+y).rgb+sampleAt(layer,bounds,q-x-y).rgb;
        return rgb/16.f;
    }
    // 2-ring silky 9.5pt frosted pass for Layer 2 overlapping sheets & nested glass controls.
    inline float3 frostedBlur(SwiftUI::Layer layer, float4 bounds, float2 q){
        float3 inner=diffuse(layer,bounds,q,3.2f);
        float3 outer=diffuse(layer,bounds,q,7.4f);
        return mix(inner,outer,0.58f);
    }
    inline float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
        if (f <= 0.0f) return 0.0f;
        float s = pow(f, pExp) * 0.90f;
        float c = sqrt(max(0.0f, 1.0f - s * s));
        float st = s / 1.50f, ct = sqrt(max(0.0f, 1.0f - st * st));
        float bend = (s * ct - c * st) / max(0.001f, c * ct + s * st);
        float raw = 1.947368f * bevel * lip * (0.48f + 0.52f * c) * bend;
        float cap = max(0.5f, capRatio * bevel);
        return raw * cap * rsqrt(raw * raw + cap * cap);
    }
    // Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
    inline float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
        float halfShort=min(h.x,h.y);
        float ratio=r/max(0.5f,halfShort);
        float aspect=abs(h.x-h.y)/max(0.5f,halfShort);
        float slab=1.0f-smoothstep(0.36f,0.82f,ratio);
        float disk=smoothstep(0.80f,0.99f,ratio)*(1.0f-smoothstep(0.02f,0.78f,aspect));
        float squircle=smoothstep(0.30f,0.62f,ratio)*(1.0f-smoothstep(0.78f,0.96f,ratio))*(1.0f-smoothstep(0.08f,0.65f,aspect));
        float2 v=clamp(a/h,float2(-1.0f),float2(1.0f));
        float4 path=float4(0.0f);
        if(slab<1.0f){
            bool horiz=h.x>=h.y;
            float2 longAxis=horiz?float2(1.0f,0.0f):float2(0.0f,1.0f);
            float2 shortAxis=horiz?float2(0.0f,1.0f):float2(1.0f,0.0f);
            float endCap=pow(abs(dot(n,longAxis)),1.5f);
            float bFlank=max(0.5f,min(0.95f*r,50.0f));
            float bEnd=max(0.5f,min(r,54.0f));
            float bevel=mix(bFlank,bEnd,endCap);
            float f=clamp(1.0f-d/bevel,0.0f,1.0f);
            float off=meniscusOffset(f,bevel,mix(1.38f,1.28f,endCap),mix(1.38f,1.34f,endCap),mix(0.54f,0.48f,endCap));
            float sCoord=dot(a,shortAxis),sNorm=abs(dot(v,shortAxis));
            float2 barrel=shortAxis*(sCoord*0.115f*(1.0f-0.34f*sNorm)*(1.0f-0.55f*endCap));
            float2 tangent=float2(-n.y,n.x);
            float z=dot(v,tangent);
            float endCore=smoothstep(0.05f,0.95f,endCap);
            float2 capPull=a*(0.065f*endCore*f*(1.0f-0.45f*f));
            float turn=smoothstep(0.0f,1.0f,0.88f*endCap+0.52f*z*z);
            path=float4(n*off+barrel+capPull,max(f,0.28f*sNorm*(1.0f-endCap)),turn);
            if(disk>0.0f){
                float radNorm=clamp(length(a)/max(1.0f,r),0.0f,1.0f);
                float qb=max(0.5f,min(r,56.0f));
                float q=clamp(1.0f-d/qb,0.0f,1.0f);
                float domePull=0.24f*min(r,72.0f)*radNorm*(1.0f-0.28f*radNorm*radNorm);
                float size=-(domePull+meniscusOffset(q,qb,1.68f,1.32f,0.72f));
                float sweep=0.04f*dot(tangent,eye)*q;
                float2 sphere=(n+tangent*sweep)*(size*rsqrt(1.0f+sweep*sweep));
                path=mix(path,float4(sphere,max(q,0.44f*radNorm),1.0f),disk);
            }
        }
        if(slab>0.0f){
            float2 e=max(float2(0.0f),h-abs(a));
            float R=mix(clamp(0.62f*r+22.0f,26.0f,48.0f),min(56.0f,0.88f*r+12.0f),squircle);
            float2 axis=max(float2(0.5f),min(h*0.94f,float2(R)));
            float2 u=1.0f-e/axis;
            float2 rim=0.5f*(u+sqrt(u*u+0.028f));
            float len=length(rim);
            float2 m=sign(a)*smoothstep(float2(0.0f),float2(0.15f),abs(v))*rim/max(0.0001f,len);
            float corner=2.0f*abs(m.x*m.y);
            float face=mix(min(e.x,e.y),d,smoothstep(0.0f,1.0f,corner));
            float dist=mix(face,max(0.0f,(1.0f-len)*R),0.46f*(1.0f-smoothstep(0.55f,1.05f,len)));
            float bEdge=clamp(0.72f*r+22.0f,28.0f,46.0f);
            float bCorner=clamp(0.96f*r+26.0f,38.0f,56.0f);
            float bevel=max(0.5f,mix(mix(bEdge,bCorner,smoothstep(0.0f,0.85f,corner)),min(0.90f*r,50.0f),squircle));
            float f=clamp(1.0f-dist/bevel,0.0f,1.0f);
            float lip=mix(mix(0.95f,1.30f,corner),1.34f,squircle);
            float pExp=mix(mix(1.44f,1.34f,corner),1.32f,squircle);
            float capR=mix(mix(0.38f,0.48f,corner),0.54f,squircle);
            float off=meniscusOffset(f,bevel,lip,pExp,capR);
            float cDome=max(0.0f,1.0f-dot(v,v));
            float2 cushion=-a*(0.085f*squircle*cDome);
            float slabTurn=clamp(corner*0.92f+0.32f*squircle+0.14f*abs(v.x)*(1.0f-abs(v.y)),0.0f,1.0f);
            path=mix(path,float4(m*off+cushion,max(f,0.32f*squircle*cDome),slabTurn),slab);
        }
        return path;
    }
    inline float2 contourAt(float2 a, float2 core, float r, float2 stepVec) {
        float2 q=a+stepVec;
        float2 c=clamp(q,-core,core);
        float2 v=q-c;
        float l=length(v);
        return l>0.001f?c+v*(r/l):q;
    }
    inline float rimEnergy(float3 c, float3 ref) {
        const float3 LUMA=float3(0.224f,0.693f,0.083f);
        float satv=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
        float3 df=abs(c-ref);
        return satv*0.85f+dot(c,LUMA)*0.72f+max(df.r,max(df.g,df.b))*1.65f;
    }
    inline float3 spectrum(float3 center, float3 red, float3 blue) {
        const float3 LUMA=float3(0.224f,0.693f,0.083f);
        float3 dr=red-center,db=blue-center;
        float2 d=float2(dot(dr,LUMA),dot(db,LUMA));
        float3 diff=clamp(float3(dr.r,0.0f,db.b)*0.74f+float3(d.x,0.0f,d.y)*0.53f,float3(-0.48f),float3(0.48f));
        float3 chroma=max(abs(dr-d.x),abs(db-d.y));
        float bound=mix(0.205f,0.96f,smoothstep(0.024f,0.069f,max(chroma.x,max(chroma.y,chroma.z))));
        float span=abs(diff.r-diff.b);
        return diff*(bound/max(span,bound))*smoothstep(0.004f,0.087f,max(abs(d.x),abs(d.y)));
    }
}

[[ stitchable ]] half4 glassomUI(float2 position, SwiftUI::Layer layer, float4 bounds,
                                  float4 paneRect, float corner, float veil, float role, float contrast,
                                  float displayScale, float frostLevel, float4 tintRgba, float darkMode){
    using namespace xg;
    const float2 p=position-paneRect.xy;
    const float2 size=paneRect.zw;
    const half4 original=layer.sample(position);
    const float aa=max(.15f,.86f/max(1.f,displayScale));
    float2 halfSize=size*0.5f;
    float r=min(min(halfSize.x,halfSize.y),corner);
    float2 a=p-halfSize;
    float2 edge=a-clamp(a,-halfSize+r,halfSize-r);
    float len=length(edge);
    float2 n=edge/max(len,0.001f);
    float sd=len+min(max(abs(a.x)-halfSize.x+r,abs(a.y)-halfSize.y+r),0.0f)-r;
    float d=max(0.0f,-sd);
    if(sd>=aa)return original;
    float coverage=1.0f-smoothstep(-aa,aa,sd);
    bool selection=role>=0.5f && role<1.5f;
    bool knob=role>=1.5f && role<2.5f;
    bool nested=selection||knob;
    float2 eye=nested?float2(0.0f):(2.0f*(paneRect.xy-bounds.xy)+paneRect.zw)/max(bounds.zw,float2(1.0f))-1.0f;
    eye*=rsqrt(1.0f+dot(eye,eye));
    float angle=dot(eye,float2(0.32f,-0.18f));
    float2 baseDir=float2(0.56f-0.83f*angle,0.83f+0.56f*angle)*rsqrt(1.0f+angle*angle);
    float2 paneCenter=(paneRect.xy-bounds.xy)+paneRect.zw*0.5f;
    float drift=0.42f*sin(paneCenter.x*0.0065f+paneCenter.y*0.0042f)+0.24f*cos(paneCenter.x*0.0031f-paneCenter.y*0.0079f);
    float cd=cos(drift),sd_=sin(drift);
    float2 lightDir=nested?baseDir:float2(baseDir.x*cd-baseDir.y*sd_,baseDir.x*sd_+baseDir.y*cd);
    float power=contrast>0.5f?0.0f:1.0f-veil*veil;
    float2 tangent=float2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    const float3 LUMA=float3(0.224f,0.693f,0.083f);
    float3 rgb;
    if(!nested){
        float4 optic=prismRay(a,halfSize,n,d,r,eye);
        float2 ray=optic.xy;
        float2 q=p-ray;
        float slope=optic.z,turn=optic.w;
        float halfShort=min(halfSize.x,halfSize.y);
        float compactScale=smoothstep(16.0f,56.0f,halfShort);
        float rimScale=mix(0.30f,1.0f,compactScale);
        float smallGlow=mix(0.24f,1.0f,compactScale);
        float slab=1.0f-smoothstep(0.36f,0.82f,r/max(0.5f,halfShort));
        float depth=mix(min(34.0f,0.92f*r),clamp(0.65f*r+14.0f,18.0f,36.0f),slab);
        float frost=smoothstep(0.22f,1.0f,veil)*0.56f*smoothstep(0.16f,max(0.5f,depth),d);
        float3 mid=sampleAt(layer,bounds,paneRect.xy+q).rgb;
        float3 scene=frost>0.001f?mix(mid,diffuse(layer,bounds,paneRect.xy+q,2.35f),frost):mid;
        float fLvl=sat(frostLevel);
        if(fLvl>0.001f){
            float innerMask=mix(0.32f,0.94f,smoothstep(1.2f,11.0f,d));
            scene=mix(scene,frostedBlur(layer,bounds,paneRect.xy+q),clamp(fLvl*innerMask,0.0f,0.94f));
        }
        float finish=0.0f,bgBright=0.0f,sceneHot=0.0f,focus=0.0f,pastelGuard=1.0f;
        float2 localLightDir=lightDir;
        float3 rimTint=float3(1.0f),light=float3(0.0f);
        if(d<24.0f){
            float rLen=length(ray);
            float2 rn=rLen>0.001f?ray/rLen:n;
            float2 outN=dot(rn,n)<0.0f?-rn:rn;
            float2 tang=float2(-outN.y,outN.x);
            float wrapCurve=smoothstep(0.06f,0.85f,turn);
            float rC=max(18.0f,r);
            float2 core=max(float2(0.0f),halfSize-r);
            float probeR=clamp(0.42f*r+8.0f,10.0f,34.0f);
            float arc1=clamp((0.38f+0.42f*wrapCurve)*rC,18.0f,44.0f);
            float arc2=clamp((0.85f+0.85f*wrapCurve)*rC,42.0f,158.0f);
            float drop1=min(rC*0.30f,wrapCurve*arc1*0.22f);
            float drop2=min(rC*0.46f,wrapCurve*arc2*0.30f);
            float2 ctr=paneRect.xy+halfSize;
            float3 envOut=sampleAt(layer,bounds,paneRect.xy+p+outN*probeR).rgb;
            float3 envL1=sampleAt(layer,bounds,ctr+contourAt(a,core,r,tang*arc1+outN*(3.0f-drop1))).rgb;
            float3 envR1=sampleAt(layer,bounds,ctr+contourAt(a,core,r,-tang*arc1+outN*(3.0f-drop1))).rgb;
            float3 envL2=sampleAt(layer,bounds,ctr+contourAt(a,core,r,tang*arc2+outN*(3.0f-drop2))).rgb;
            float3 envR2=sampleAt(layer,bounds,ctr+contourAt(a,core,r,-tang*arc2+outN*(3.0f-drop2))).rgb;
            float eL1=rimEnergy(envL1,mid),eL2=rimEnergy(envL2,mid);
            float eR1=rimEnergy(envR1,mid),eR2=rimEnergy(envR2,mid);
            float wL1=eL1*eL1*eL1,wL2=eL2*eL2*eL2,wR1=eR1*eR1*eR1,wR2=eR2*eR2*eR2;
            float3 envL=mix(envL1,envL2,(wL2+0.001f)/(wL1+wL2+0.002f));
            float3 envR=mix(envR1,envR2,(wR2+0.001f)/(wR1+wR2+0.002f));
            float lMid=dot(mid,LUMA),lOut=dot(envOut,LUMA),lL=dot(envL,LUMA),lR=dot(envR,LUMA);
            float peakLum=max(lOut,max(lL,lR));
            float lumRange=max(abs(lOut-lMid),abs(lL-lR)*0.92f);
            bgBright=smoothstep(0.20f,0.86f,peakLum);
            float2 gradLight=outN*(lOut-lMid)*1.6f+tang*(lL-lR)*1.5f;
            float gradMag=length(gradLight);
            localLightDir=normalize(lightDir*0.36f+gradLight*2.3f);
            float lightAlign=pow(clamp(abs(dot(outN,localLightDir)),0.0f,1.0f),2.0f);
            sceneHot=clamp(bgBright*(0.46f+0.54f*lightAlign)+smoothstep(0.03f,0.30f,gradMag)*0.48f,0.0f,1.0f);
            float sOut=rimEnergy(envOut,mid),sL=rimEnergy(envL,mid),sR=rimEnergy(envR,mid);
            float pL=sL*sL*sL,pR=sR*sR*sR;
            float3 sideCol=mix(envR,envL,(pL+0.001f)/(pL+pR+0.002f));
            float waveW=clamp(0.52f+0.40f*wrapCurve+0.34f*(max(sL,sR)-sOut),0.38f,0.96f);
            float3 rimCol=mix(envOut,sideCol,waveW);
            float rimLum=dot(rimCol,LUMA);
            rimTint=clamp(mix(float3(rimLum),rimCol,1.62f),0.0f,1.0f);
            float3 rimDelta=abs(rimTint-mid);
            float chromaContrast=max(rimDelta.r,max(rimDelta.g,rimDelta.b));
            focus=smoothstep(0.014f,0.22f,max(lumRange,chromaContrast*0.98f));
            pastelGuard=1.0f-smoothstep(0.64f,0.94f,lMid)*0.72f;
            if(power>0.0f){
                float shapeDisp=mix(0.46f+0.52f*turn,0.98f,1.0f-slab);
                float dispReach=mix(11.0f,22.0f,clamp(0.35f+0.45f*turn+0.25f*sceneHot,0.0f,1.0f))*mix(0.48f,1.0f,compactScale);
                if(d<dispReach){
                    float span=min(3.2f,rLen*0.10f+0.26f*slope)*(0.78f+0.38f*sceneHot);
                    float skew=dot(a/halfSize,tang);
                    float2 offset=(rn+0.28f*skew*tang)*span;
                    float3 disp=spectrum(mid,sampleAt(layer,bounds,paneRect.xy+q+offset*0.88f).rgb,sampleAt(layer,bounds,paneRect.xy+q-offset*1.08f).rgb);
                    float shoulder=(1.0f-smoothstep(0.35f,dispReach,d))*smoothstep(0.02f,0.24f,slope);
                    scene+=disp*power*0.52f*shoulder*shapeDisp*(0.74f+0.50f*focus)*(1.0f-0.35f*fLvl);
                }
                float maxLipW=mix(6.0f,22.0f,compactScale);
                float lipFadeW=1.0f-smoothstep(maxLipW*0.45f,maxLipW,d);
                float tubeW=(3.8f+3.8f*wrapCurve+2.0f*sceneHot)*rimScale;
                float rimBand=exp(-d/max(1.2f,tubeW))*lipFadeW;
                float wrapAmt=power*rimBand*focus*pastelGuard*smallGlow*(0.38f+0.44f*wrapCurve)*(0.58f+0.42f*sceneHot)*(1.0f-veil*0.45f);
                scene=mix(scene,rimTint,wrapAmt);
                light=power*rimTint*peak((d-1.4f*rimScale)/max(1.8f,tubeW))*smallGlow*(0.15f+0.32f*sceneHot)*(0.42f+0.58f*focus)*(0.68f+0.42f*turn)*pastelGuard;
                finish=power*focus*smallGlow*(0.20f+0.32f*sceneHot+0.20f*turn);
            }
        }
        float3 veilCol=darkMode>0.5f?mix(float3(0.984f,0.984f,0.996f),float3(0.11f,0.17f,0.29f),fLvl*0.72f):float3(0.980f,0.988f,1.0f);
        rgb=mix(scene,veilCol,veil)+light;
        if(tintRgba.a>0.001f){
            float bgLuma=dot(scene,LUMA);
            float3 optTint=tintRgba.rgb*(0.82f+0.42f*bgLuma)+scene*0.20f;
            rgb=mix(rgb,clamp(optTint,0.0f,1.0f),tintRgba.a);
            rgb=mix(rgb,clamp(tintRgba.rgb*1.45f+float3(0.24f),0.0f,1.0f),exp(-d/5.5f)*0.24f);
        }
        if(d<22.0f){
            float pixel=1.0f/max(1.0f,displayScale);
            float specBroad=pow(clamp(abs(dot(n,localLightDir)+along*0.22f),0.0f,1.0f),5.5f);
            float specPin=pow(clamp(abs(dot(n,localLightDir)+along*0.18f),0.0f,1.0f),20.0f);
            float cushionW=mix(2.2f,5.6f,clamp(0.25f+0.45f*turn+0.30f*sceneHot,0.0f,1.0f))*mix(0.30f,1.0f,compactScale);
            float lipFade=1.0f-smoothstep(mix(2.2f,7.0f,compactScale),mix(5.5f,16.0f,compactScale),d);
            float innerGlow=exp(-d/max(1.0f,cushionW))*lipFade;
            float contact=(d-1.35f)/max(0.62f*pixel,0.88f);
            float line=(d-0.56f)/max(0.50f*pixel,0.52f);
            float linePeak=exp(-line*line);
            float shadeCut=(0.035f+0.065f*max(0.0f,n.y))*mix(1.42f,1.0f,compactScale)*(1.0f-0.55f*sceneHot*compactScale)*exp(-contact*contact);
            rgb*=1.0f-shadeCut;
            float tintRimBoost=tintRgba.a>0.001f?0.30f:0.0f;
            float brightLine=bgBright*mix(0.45f+0.55f*pastelGuard,1.0f,compactScale);
            float hairline=linePeak*clamp(0.14f+tintRimBoost+0.14f*max(0.0f,-n.y)+0.42f*brightLine+0.50f*specBroad*(0.32f+0.68f*sceneHot)+0.38f*specPin*(0.38f+0.62f*bgBright)+finish,0.0f,0.98f);
            float cushion=innerGlow*pastelGuard*mix(0.28f,1.0f,compactScale)*(0.022f+0.13f*sceneHot*(0.42f+0.58f*turn)+0.08f*specBroad*(0.28f+0.72f*bgBright));
            float3 specColor=tintRgba.a>0.001f
                ? mix(float3(1.0f),clamp(tintRgba.rgb*1.45f+0.35f,0.0f,1.0f),0.35f)
                : mix(float3(1.0f),clamp(rimTint*1.18f+0.14f,0.0f,1.0f),0.66f*power*focus);
            rgb=mix(rgb,specColor,clamp(hairline+cushion,0.0f,0.96f));
            rgb+=specColor*(specPin*linePeak*(0.24f+0.36f*sceneHot)*mix(0.65f,1.0f,compactScale)*(1.0f-veil*0.32f));
        }
    }else{
        // Exact Prism selection() / knob() crystal lens (clear bevel rim + luminous center, ZERO shell!)
        float bevel=min(0.80f*r,selection?16.0f:24.0f);
        float f=sat(1.0f-d/max(0.5f,bevel));
        float2 v=knob ? a*float2(0.24f,0.44f)*peak(len/max(r,0.001f)) : (n*meniscusOffset(f,bevel,1.0f,1.75f,0.58f)+a*0.13f);
        float2 q=clamp(p-v,float2(0.5f),max(float2(0.5f),size-0.5f));
        float3 light=sampleAt(layer,bounds,paneRect.xy+q).rgb;
        float facet=peak((d-1.44f)/5.55f);
        if(facet>0.001f&&power>0.0f){
            float2 shift=v*min(0.17f,2.6f/max(0.001f,length(v)));
            light+=spectrum(light,sampleAt(layer,bounds,paneRect.xy+q+shift).rgb,sampleAt(layer,bounds,paneRect.xy+q-shift).rgb)*power*facet*0.92f;
        }
        float norm=smoothstep(0.2f,8.0f,d);
        float3 tint=mix(float3(0.976f,0.990f,1.0f),float3(0.324f,0.444f,0.610f),darkMode);
        float carry=mix(0.268f,0.245f,darkMode);
        rgb=mix(light,tint,carry*(0.43f+0.57f*norm));
        float glint=pow(sat(abs(dot(n,baseDir)+0.22f*along)),5.5f);
        float line=smoothLine(d-0.52f,0.46f,displayScale);
        float lower=smoothLine(d-1.34f,0.89f,displayScale);
        float glimmer=0.107f+0.34f*glint+0.117f*max(-n.y,0.0f)+0.065f*dot(light,LUMA);
        rgb*=1.0f-lower*(0.037f+0.074f*max(0.0f,n.y));
        rgb=mix(rgb,float3(1.0f),clamp(line*glimmer+0.031f*glint*gauss(d/4.0f),0.0f,1.0f));
    }
    return mix(original,half4(half3(rgb),1.0h),half(coverage));
}

// Exact Prism analytical vector-sharp crystal slider for SwiftUI (6.2pt rail + 48x31.6pt crystal lens)
[[ stitchable ]] half4 glassomSlider(float2 position, SwiftUI::Layer layer, float4 bounds,
                                      float4 sliderRect, float value, float4 accentCol,
                                      float darkMode, float contrast, float displayScale){
    using namespace xg;
    const half4 orig=layer.sample(position);
    float2 p=position-sliderRect.xy;
    float2 sz=sliderRect.zw;
    if(p.x<-8.f||p.y<-8.f||p.x>sz.x+8.f||p.y>sz.y+8.f) return orig;
    float cy=sz.y*0.5f;
    float2 h=float2(24.0f,15.8f);
    float left=h.x;
    float right=max(left+1.0f,sz.x-h.x);
    float at=mix(left,right,sat(value));
    float2 a=p-float2(at,cy);
    float r=h.y;
    float2 edge=a-clamp(a,-h+r,h-r);
    float len=length(edge);
    float2 n=edge/max(0.001f,len);
    float sd=len+min(max(abs(a.x)-h.x+r,abs(a.y)-h.y+r),0.0f)-r;
    float d=max(0.0f,-sd);

    float fieldOut=railAt(p,left,right,cy,3.1f,displayScale);
    float fillOut=railAt(p,left,at,cy,3.1f,displayScale)*smoothstep(0.0f,1.0f,at-left);
    float3 muted=mix(float3(0.05f,0.17f,0.29f),float3(0.94f,0.966f,1.0f),darkMode);
    float castDist=boxDist(a-float2(0.0f,2.0f),h,r);
    float shadow=0.22f*peak(max(0.0f,castDist)/6.5f)*(1.0f-0.72f*fieldOut);

    float3 outRgb=float3(orig.rgb);
    outRgb=mix(outRgb,muted,(0.20f+0.09f*darkMode)*fieldOut);
    outRgb=mix(outRgb,accentCol.rgb,fillOut);
    outRgb*=1.0f-shadow;

    float tCov=cov(sd,displayScale);
    if(tCov<=0.001f) return half4(half3(outRgb),orig.a);

    float gain=peak(len/r);
    float2 q=p-a*float2(0.24f,0.44f)*gain;
    float3 plate=sampleAt(layer,bounds,sliderRect.xy+q).rgb;
    float field=railAt(q,left,right,cy,3.1f,displayScale);
    float fillAt=railAt(q,left,at,cy,3.1f,displayScale)*smoothstep(0.0f,1.0f,at-left);
    float3 outer=mix(plate,muted,(0.20f+0.09f*darkMode)*field);
    outer=mix(outer,accentCol.rgb,fillAt);

    float3 glass=mix(outer,mix(float3(1.0f),float3(0.60f,0.73f,0.88f),darkMode),(0.34f-0.075f*darkMode)*(1.0f-0.64f*field));
    float f=peak(d/4.6f);
    float ring=smoothLine(d-0.52f,0.46f,displayScale);
    float flare=pow(sat(abs(dot(n,float2(0.56f,0.83f)))),4.0f);
    if(contrast<0.5f){
        float fR=railAt(q+a*0.045f,left,at,cy,3.1f,displayScale);
        float fB=railAt(q-a*0.045f,left,at,cy,3.1f,displayScale);
        glass.rb=mix(glass.rb,mix(plate.rb,accentCol.rb,float2(fR,fB)),0.42f*f);
    }
    glass*=1.0f-0.076f*f;
    glass=mix(glass,float3(1.0f),clamp(ring*(0.40f+0.52f*flare),0.0f,1.0f));
    glass+=f*0.08f*flare;
    return half4(half3(mix(outRgb,glass,tCov)),orig.a);
}

// Exact Prism Day/Night Eclipse crystal toggle switch for SwiftUI (sin(pi*t) liquid spring stretch)
[[ stitchable ]] half4 glassomSwitch(float2 position, SwiftUI::Layer layer, float4 bounds,
                                      float4 switchRect, float t, float4 accentCol,
                                      float darkMode, float contrast, float displayScale){
    using namespace xg;
    const half4 orig=layer.sample(position);
    float2 p=position-switchRect.xy;
    float2 sz=switchRect.zw;
    if(p.x<-4.f||p.y<-4.f||p.x>sz.x+4.f||p.y>sz.y+4.f) return orig;
    float2 center=sz*0.5f;
    float2 trH=float2(30.0f,15.5f);
    float trSd=boxDist(p-center,trH,trH.y);
    float trCov=cov(trSd,displayScale);
    float outDist=boxDist(p-center-float2(0.0f,1.4f),trH,trH.y);
    float outShadow=0.11f*peak(max(0.0f,outDist)/4.2f);
    float3 bgOut=float3(orig.rgb)*(1.0f-outShadow);
    if(trCov<=0.001f) return half4(half3(bgOut),orig.a);

    auto evalTrack = [&](float2 pt) -> float3 {
        float2 a=pt-center;
        float r=trH.y;
        float2 e=a-clamp(a,-trH+r,trH-r);
        float len=length(e);
        float2 n=e/max(0.001f,len);
        float sd=len+min(max(abs(a.x)-trH.x+r,abs(a.y)-trH.y+r),0.0f)-r;
        float d=max(0.0f,-sd);
        float f=sat(1.0f-d/r);
        float2 q=pt-n*meniscusOffset(f,r,1.25f,1.38f,0.52f);
        float3 bg=sampleAt(layer,bounds,switchRect.xy+q).rgb;
        float3 offTint=mix(float3(0.56f,0.64f,0.75f),float3(0.26f,0.35f,0.49f),darkMode);
        float3 trackCol=mix(offTint,accentCol.rgb,sat(t));
        float3 c=mix(bg,trackCol,mix(0.28f,0.62f,sat(t)));
        c+=mix(0.04f,0.02f,darkMode)*max(0.0f,-a.y/r);
        float line=smoothLine(d-0.50f,0.46f,displayScale);
        float flare=pow(sat(abs(dot(n,float2(0.56f,0.83f)))),4.5f);
        return mix(c,float3(1.0f),clamp(line*(0.24f+0.52f*flare),0.0f,0.90f));
    };

    float3 base=evalTrack(p);
    float pulse=sin(3.14159265f*sat(t));
    float2 thH=float2(14.5f+1.8f*pulse,12.6f+0.35f*pulse);
    float travel=trH.x-thH.x-2.6f;
    float2 thCenter=center+float2(mix(-travel,travel,sat(t)),0.0f);
    float2 a=p-thCenter;
    float r=thH.y;
    float2 e=a-clamp(a,-thH+r,thH-r);
    float len=length(e);
    float2 n=e/max(0.001f,len);
    float sd=len+min(max(abs(a.x)-thH.x+r,abs(a.y)-thH.y+r),0.0f)-r;
    float d=max(0.0f,-sd);

    float shade=boxDist(a-float2(0.0f,1.6f),thH,r);
    float shadow=0.15f*peak(max(0.0f,shade)/5.2f)+0.055f*smoothLine(sd-0.55f,1.1f,displayScale);
    base*=1.0f-shadow;

    float thCov=cov(sd,displayScale);
    if(thCov>0.001f){
        float bevel=min(0.88f*r,12.0f);
        float f=sat(1.0f-d/bevel);
        float2 v=n*meniscusOffset(f,bevel,1.22f,1.58f,0.62f)+0.16f*a;
        float2 q=p-v;
        float3 light=evalTrack(q);
        float facet=peak((d-1.3f)/4.8f);
        if(facet>0.001f&&contrast<0.5f){
            float2 shift=v*min(0.20f,2.4f/max(0.001f,length(v)));
            light.r=mix(light.r,evalTrack(q+shift).r,facet*0.58f);
            light.b=mix(light.b,evalTrack(q-shift).b,facet*0.58f);
        }
        float norm=smoothstep(0.2f,6.8f,d);
        float3 crystalTint=mix(float3(0.985f,0.994f,1.0f),float3(0.86f,0.94f,1.0f),darkMode);
        float3 chip=mix(light,crystalTint,mix(0.46f,0.36f,darkMode)*(0.28f+0.72f*norm));
        float2 lDir=normalize(float2(0.56f,0.83f));
        float glint=pow(sat(abs(dot(n,lDir)+0.22f*dot(a/thH,float2(-n.y,n.x)))),5.0f);
        float line=smoothLine(d-0.50f,0.46f,displayScale);
        float lower=smoothLine(d-1.25f,0.85f,displayScale);
        float glimmer=0.24f+0.58f*glint+0.16f*max(-n.y,0.0f);
        chip*=1.0f-lower*(0.042f+0.078f*max(0.0f,n.y));
        chip=mix(chip,float3(1.0f),clamp(line*glimmer+0.055f*glint*gauss(d/3.8f),0.0f,1.0f));
        base=mix(base,chip,thCov);
    }
    return half4(half3(mix(bgOut,base,trCov)),orig.a);
}

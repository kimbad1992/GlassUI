#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// Apply to the current, opaque background layer, before adding labels.
namespace xg {
    inline float peak(float x){float k=max(0.f,1.f-x*x);return k*k;}
    inline float4 sampleAt(SwiftUI::Layer layer, float4 bounds, float2 p){
        return float4(layer.sample(clamp(p,bounds.xy+.5f,bounds.xy+bounds.zw-.5f)));
    }
    // One lightweight approximation of the secondary soft texture for SwiftUI.
    inline float3 diffuse(SwiftUI::Layer layer, float4 bounds, float2 q, float sigma){
        float2 x=float2(sigma*1.414214f,0.f),y=x.yx;
        float3 rgb=4.f*sampleAt(layer,bounds,q).rgb;
        rgb+=2.f*(sampleAt(layer,bounds,q+x).rgb+sampleAt(layer,bounds,q-x).rgb+
                  sampleAt(layer,bounds,q+y).rgb+sampleAt(layer,bounds,q-y).rgb);
        rgb+=sampleAt(layer,bounds,q+x+y).rgb+sampleAt(layer,bounds,q+x-y).rgb+
             sampleAt(layer,bounds,q-x+y).rgb+sampleAt(layer,bounds,q-x-y).rgb;
        return rgb/16.f;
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
    // GlassomUI Prism hybrid. Smooth 3-shape rim/slab transition with monotonic
    // soft-capped Snell meniscus (no S-twist, inverse-S or fold-over loop).
    inline float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
        float halfShort=min(h.x,h.y);
        float ratio=r/halfShort;
        float slab=1.0f-smoothstep(0.39f,0.84f,ratio);
        float2 v=clamp(a/h,float2(-1.0f),float2(1.0f));
        float x=v.x,y=v.y;
        float dome=(1.0f-smoothstep(95.0f,125.0f,halfShort))*0.04f*max(0.0f,1.0f-dot(v,v));
        float4 path=float4(0.0f);
        if(slab<1.0f){
            float disk=smoothstep(0.81f,1.0f,ratio)*(1.0f-smoothstep(0.02f,0.84f,abs(h.x-h.y)/halfShort));
            float bevel=max(0.5f,min(0.98f*r,48.0f));
            float f=clamp(1.0f-d/bevel,0.0f,1.0f);
            float off=meniscusOffset(f,bevel,1.75f,1.70f,0.72f);
            float2 tangent=float2(-n.y,n.x);
            float z=dot(v,tangent),diagonal=2.0f*n.x*n.y;
            float turn=smoothstep(0.0f,1.0f,1.38f*z*z+diagonal*diagonal);
            path=float4(n*off+a*dome,f,turn);
            if(disk>0.0f){
                float qb=max(0.5f,min(0.96f*r,48.0f));
                float q=clamp(1.0f-d/qb,0.0f,1.0f);
                float size=-meniscusOffset(q,qb,1.65f,1.45f,0.74f);
                float sweep=0.05f*dot(tangent,eye)*q;
                float2 sphere=(n+tangent*sweep)*(size*rsqrt(1.0f+sweep*sweep));
                path=mix(path,float4(sphere,q,1.0f),disk);
            }
        }
        if(slab>0.0f){
            float2 e=max(float2(0.0f),h-abs(a));
            float R=min(72.0f,0.67f*halfShort+0.21f*r);
            float2 axis=max(float2(0.5f),min(h*0.945f,float2(R)));
            float2 u=1.0f-e/axis;
            float2 rim=0.5f*(u+sqrt(u*u+0.034f));
            float len=length(rim);
            float2 m=sign(a)*smoothstep(float2(0.0f),float2(0.175f),abs(v))*rim/max(0.0001f,len);
            float turn=2.0f*abs(m.x*m.y);
            float face=mix(min(e.x,e.y),d,smoothstep(0.0f,1.0f,turn));
            float dist=mix(face,max(0.0f,(1.0f-len)*R),0.48f*(1.0f-smoothstep(0.55f,1.06f,len)));
            float bevel=max(0.5f,min(62.0f,R*0.884f));
            float f=clamp(1.0f-dist/bevel,0.0f,1.0f);
            float off=meniscusOffset(f,bevel,1.75f,1.75f,0.72f);
            path=mix(path,float4(m*off+a*dome,f,min(1.0f,turn+0.58f*m.x*m.x+0.166f*abs(x))),slab);
        }
        return path;
    }

    inline float3 spectrum(float3 center, float3 red, float3 blue) {
       float3 LUMA=float3(0.224f,0.693f,0.083f);
       float3 dr=red-center,db=blue-center;
       float2 d=float2(dot(dr,LUMA),dot(db,LUMA));
       float3 diff=clamp(float3(dr.r,0.0f,db.b)*0.74f+float3(d.x,0.0f,d.y)*0.53f,float3(-0.48f),float3(0.48f));
       // A neutral line can cross a tinted sheet. Limit only the extra
       // red/blue separation where the two colour changes are nearly gray.
       float3 chroma=max(abs(dr-d.x),abs(db-d.y));
       float bound=mix(0.205f,0.96f,smoothstep(0.024f,0.069f,max(chroma.x,max(chroma.y,chroma.z))));
       float span=abs(diff.r-diff.b);
       return diff*(bound/max(span,bound))*smoothstep(0.004f,0.087f,max(abs(d.x),abs(d.y)));
     }
}

[[ stitchable ]] half4 glassomUI(float2 position, SwiftUI::Layer layer, float4 bounds,
                                  float4 paneRect, float corner, float veil, float role, float contrast,
                                  float displayScale){
    using namespace xg;
    const float2 p=position-paneRect.xy;
    const float2 size=paneRect.zw;
    const half4 original=layer.sample(position);
    const float aa=max(.15f,.86f/max(1.f,displayScale));
    // p와 size는 판 안의 논리 좌표다. 유리와 색 분산의 지지 범위를 분리한다.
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
    // The nested lens samples its completed rail or menu. The three pane
    // profiles share the same base ray whether dispersion is on or off.
    bool selection=role>=0.5f && role<1.5f;
    bool knob=role>=1.5f && role<2.5f;
    bool nested=selection||knob;
    float2 eye=nested?float2(0.0f):(2.0f*(paneRect.xy-bounds.xy)+paneRect.zw)/bounds.zw-1.0f;
    eye*=rsqrt(1.0f+dot(eye,eye));
    float angle=dot(eye,float2(0.32f,-0.18f));
    float2 lightDir=float2(0.56f-0.83f*angle,0.83f+0.56f*angle)*rsqrt(1.0f+angle*angle);
    float power=contrast>0.5f?0.0f:1.0f-veil*veil;
    float2 tangent=float2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    float3 rgb;
    if(!nested){
        float4 optic=prismRay(a,halfSize,n,d,r,eye);
        float2 ray=optic.xy;
        float2 q=p-ray;
        float slope=optic.z,turn=optic.w;
        float halfShort=min(halfSize.x,halfSize.y);
        float slab=1.0f-smoothstep(0.39f,0.84f,r/halfShort);
        float depth=mix(min(34.0f,0.94f*r),min(72.0f,0.67f*halfShort+0.21f*r)*0.706f,slab);
        float frost=smoothstep(0.0f,0.62f,veil)*smoothstep(0.16f,max(0.5f,depth),d);
        float3 mid=sampleAt(layer,bounds,paneRect.xy+q).rgb;
        float3 scene=mid;
        if(frost>0.0f)scene=mix(scene,diffuse(layer,bounds,paneRect.xy+q,4.65f),frost);
        float finish=0.0f;
        float3 light=float3(0.0f);
        float rLen=length(ray);
        float2 rn=rLen>0.001f?ray/rLen:n;
        float diagLit=pow(min(1.0f,abs(dot(rn,lightDir))),1.8f);
        float rimShape=0.55f+0.45f*turn;
        float rimW=mix(5.5f,19.5f,clamp(rimShape*(0.35f+0.65f*diagLit),0.0f,1.0f));
        float baseReach=rimW*1.35f+6.0f;
        if(power>0.0f && d<baseReach){
            float2 axis=rn;
            float2 lateral=float2(-axis.y,axis.x);
            float skew=dot(a/halfSize,lateral);
            float path=min(r*0.92f,40.0f)*(0.30f+slope*slope*(0.52f+0.38f*turn));
            float2 outside=p+(axis+lateral*skew*0.18f)*path;
            float3 env=sampleAt(layer,bounds,paneRect.xy+outside).rgb;
            float delta=abs(dot(env-mid,float3(0.224f,0.693f,0.083f)));
            float focus=smoothstep(0.016f,0.32f,delta);
            float reach=rimW*1.35f+6.0f*focus;
            float span=min(5.2f,rLen*(0.14f+0.004f*rimW)+0.38f*slope);
            float2 offset=(axis+0.36f*skew*lateral)*span;
            float3 disp=spectrum(mid,sampleAt(layer,bounds,paneRect.xy+q+offset*0.91f).rgb,sampleAt(layer,bounds,paneRect.xy+q-offset*1.073f).rgb);
            float shoulder=1.0f-smoothstep(0.35f,reach,d);
            scene+=disp*power*0.5f*shoulder*(0.88f+0.22f*turn)*(1.0f+0.15f*(rimW/18.0f));
            if(d<reach){
                float2 second=offset*(0.62f+0.72f*slope)+lateral*(1.85f*slope);
                float3 mirror=env+power*0.48f*spectrum(env,sampleAt(layer,bounds,paneRect.xy+outside-second).rgb,sampleAt(layer,bounds,paneRect.xy+outside+second).rgb);
                float coat=peak((d-2.2f)/max(6.0f,reach*0.82f))*(0.20f+0.34f*turn)*focus;
                scene=mix(scene,mirror,coat*power);
                float wrapCurve=smoothstep(0.04f,0.85f,turn);
                float lipFadeW=1.0f-smoothstep(14.0f,28.0f,d);
                float wrapEnv=exp(-d/max(4.6f,rimW*0.84f))*lipFadeW;
                float2 outN=dot(axis,a)<0.0f?-axis:axis;
                float2 wTang=float2(-outN.y,outN.x);
                float rC=max(18.0f,r);
                float maxArc=min(84.0f,(0.40f+0.82f*wrapCurve)*rC);
                float th1=maxArc*0.34f/rC,th2=maxArc*0.68f/rC,th3=maxArc/rC;
                float3 wL=0.45f*sampleAt(layer,bounds,paneRect.xy+p+rC*(sin(th1)*wTang-(1.0f-cos(th1))*wrapCurve*outN)).rgb
                    +0.35f*sampleAt(layer,bounds,paneRect.xy+p+rC*(sin(th2)*wTang-(1.0f-cos(th2))*wrapCurve*outN)).rgb
                    +0.20f*sampleAt(layer,bounds,paneRect.xy+p+rC*(sin(th3)*wTang-(1.0f-cos(th3))*wrapCurve*outN)).rgb;
                float3 wR=0.45f*sampleAt(layer,bounds,paneRect.xy+p-rC*(sin(th1)*wTang+(1.0f-cos(th1))*wrapCurve*outN)).rgb
                    +0.35f*sampleAt(layer,bounds,paneRect.xy+p-rC*(sin(th2)*wTang+(1.0f-cos(th2))*wrapCurve*outN)).rgb
                    +0.20f*sampleAt(layer,bounds,paneRect.xy+p-rC*(sin(th3)*wTang+(1.0f-cos(th3))*wrapCurve*outN)).rgb;
                float3 LUMAw=float3(0.224f,0.693f,0.083f);
                float cL=max(wL.r,max(wL.g,wL.b))-min(wL.r,min(wL.g,wL.b))+dot(wL,LUMAw)*0.35f;
                float cR=max(wR.r,max(wR.g,wR.b))-min(wR.r,min(wR.g,wR.b))+dot(wR,LUMAw)*0.35f;
                float3 wrapCol=mix(wR,wL,(cL+0.08f)/(cL+cR+0.16f));
                float wLum=dot(wrapCol,LUMAw);
                float3 wrapSat=clamp(mix(float3(wLum),wrapCol,1.38f),0.0f,1.0f);
                float3 wrapDiff=abs(wrapSat-mid);
                float wrapFocus=smoothstep(0.015f,0.22f,max(wrapDiff.r,max(wrapDiff.g,wrapDiff.b)));
                float3 wrapPrism=spectrum(wrapSat,wL,wR)*(0.46f*wrapFocus);
                float rimLift=(1.0f-veil*0.55f)*(0.18f+0.26f*diagLit)*wrapEnv*wrapFocus;
                float3 wrapped=clamp(wrapSat+power*wrapPrism+rimLift*mix(float3(1.0f),wrapSat,0.55f),0.0f,1.0f);
                float wrapAmt=power*wrapEnv*(0.46f+0.40f*wrapCurve)*wrapFocus*(1.0f-veil*0.55f);
                scene=mix(scene,wrapped,wrapAmt);
                light=power*max(float3(0.0f),0.54f*mirror+0.74f*(mid+disp)-0.38f*sampleAt(layer,bounds,paneRect.xy+p).rgb)
                    *peak((d-2.8f)/max(5.5f,reach*0.72f))*(0.32f*focus)*(0.78f+0.42f*turn);
                finish=power*focus*(0.26f+0.30f*turn);
            }
        }
        rgb=mix(scene,float3(251.0f,251.0f,254.0f)/255.0f,veil)+light;
        if(d<28.0f){
            float pixel=1.0f/max(1.0f,displayScale);
            float spec=pow(min(1.0f,abs(dot(n,lightDir)+along*0.28f)),7.0f);
            float lipFade=1.0f-smoothstep(14.0f,28.0f,d);
            float lipBand=exp(-d/max(2.5f,rimW*0.48f))*lipFade;
            float lipSoft=exp(-d/max(4.5f,rimW))*lipFade;
            float contact=(d-1.25f)/max(0.62f*pixel,0.92f);
            float line=(d-0.58f)/max(0.62f*pixel,0.68f);
            float beam=min(1.0f,0.14f+0.22f*max(0.0f,-n.y)+0.56f*spec+finish);
            float thick=(d-2.6f)/(1.6f+0.12f*rimW);
            rgb*=1.0f-(0.065f+0.10f*max(0.0f,n.y))*exp(-contact*contact)-0.075f*exp(-thick*thick);
            float shine=min(1.0f,0.92f*exp(-line*line)*beam+(0.08f+0.28f*diagLit)*lipBand+(0.02f+0.08f*diagLit)*lipSoft);
            rgb=mix(rgb,float3(1.0f),shine);
        }
    }else{
        float bevel=min(0.80f*r,selection?16.0f:28.0f);
        float f=clamp(1.0f-d/max(0.5f,bevel),0.0f,1.0f);
        float depth=(knob?0.33f:1.82f)*r*100.0f/76.0f;
        float2 ray;
        float offset;
        if(knob){
            // Keep the centre and both rail tangents fixed.
            ray=a*float2(0.18f,0.32f)*peak(len/max(r,0.001f));
            offset=length(ray);
        }else{
            offset=meniscusOffset(f,bevel,1.0f,1.75f,0.58f);
            ray=n*offset+a*0.13f;
        }
        float2 q=clamp(p-ray,float2(0.5f),max(float2(0.5f),size-0.5f));
        rgb=sampleAt(layer,bounds,paneRect.xy+q).rgb;
        if(power>0.0f&&offset>0.4f){
            float rangePx=depth*0.625f+(selection?0.065f:0.05f)*max(size.x,size.y);
            float2 shift=ray*min(0.22f,3.2f/max(0.01f,rangePx));
            float2 sides=float2(sampleAt(layer,bounds,paneRect.xy+q-shift).rgb.r,sampleAt(layer,bounds,paneRect.xy+q+shift).rgb.b);
            rgb.rb=mix(rgb.rb,sides,power*0.804f*peak((d-1.65f)/4.1f));
        }
        if(f>0.0f){
            float line=exp(-d/0.52f);
            float spec=pow(min(1.0f,abs(dot(n,lightDir)+along*0.28f)),5.0f);
            float gleam=clamp(0.1f+spec*0.92f+smoothstep(0.15f,0.65f,-n.y)*0.26f,0.0f,1.0f);
            float insetShade=exp(-abs(d-1.04f)/2.08f)*(0.038f+0.057f*max(n.y,0.0f));
            float shine=line*gleam+0.099f*spec*f*f+0.036f*(1.0f-n.y)*f+max(n.y,0.0f)*pow(f,6.0f)*0.21f;
            rgb*=1.0f-line*(1.0f-gleam)*0.37f-smoothstep(0.0f,1.0f,f*1.65f)*0.045f*(1.0f-spec)-insetShade;
            rgb=mix(rgb,float3(1.0f),clamp(shine,0.0f,1.0f));
        }
    }
    return mix(original,half4(half3(rgb),1.0h),half(coverage));
}

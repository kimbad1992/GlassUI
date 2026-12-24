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
    // GlassomUI Prism. The silhouette clips the glass, not the optical field.
    // xy = displacement in logical pixels, z = slope, w = shoulder curvature.
    inline float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
        float halfShort=min(h.x,h.y);
        float ratio=r/halfShort;
        float slab=1.0f-smoothstep(0.39f,0.84f,ratio);
        float2 v=clamp(a/h,float2(-1.0f),float2(1.0f));
        float x=v.x,y=v.y;
        float4 path=float4(0.0f);
        if(slab<1.0f){
            float disk=smoothstep(0.81f,1.0f,ratio)*(1.0f-smoothstep(0.02f,0.84f,abs(h.x-h.y)/halfShort));
            float f=max(0.0f,1.0f-d/max(0.5f,min(0.86f*r,35.0f)));
            float p=max(0.0f,1.0f-d/max(0.5f,min(0.998f*r,46.0f)));
            float fall=r*p*p*(2.33f-1.33f*p);
            float lens=r*f*f*(0.88f+0.12f*f);
            float tilt=dot(n,eye),endRoll=n.x*n.x;
            float skew=0.36f*x+0.245f*y+0.23f*eye.x;
            float2 barrel=float2(-n.x*(1.04f+0.08f*tilt),n.y*(0.685f-0.13f*tilt))*lens;
            barrel.x+=fall*(1.0f-0.83f*endRoll)*skew;
            barrel.y+=fall*(0.22f*n.x*x+0.16f*eye.y)*(0.38f+0.62f*endRoll);
            barrel+=fall*0.078f*v;
            float2 tangent=float2(-n.y,n.x);
            float z=dot(v,tangent),diagonal=2.0f*n.x*n.y;
            float turn=smoothstep(0.0f,1.0f,1.38f*z*z+diagonal*diagonal);
            path=float4(barrel,f,turn);
            if(disk>0.0f){
                float q=max(0.0f,1.0f-d/max(0.5f,min(0.90f*r,43.0f)));
                float t=q*q*(2.32f-1.32f*q),shoulder=4.0f*q*(1.0f-q);
                float c=sqrt(max(0.0f,1.0f-t*t)),st=t/1.48f,ct=sqrt(1.0f-st*st);
                float size=1.48f*r*1.315789f*(0.565f+0.435f*c)*(t*ct-c*st)/max(0.001f,c*ct+t*st);
                size*=1.0f+shoulder*turn*(0.26f-0.21f*tilt);
                size*=-0.84f*(1.0f+(0.10f*diagonal-0.29f*tilt)*(0.42f+0.58f*shoulder));
                float sweep=(0.48f*dot(tangent,eye)-0.20f*diagonal)*(0.34f+0.66f*shoulder);
                float2 sphere=(n+tangent*sweep)*(size*rsqrt(1.0f+sweep*sweep));
                path=mix(path,float4(sphere,q,1.0f),disk);
            }
        }
        if(slab>0.0f){
            float2 e=max(float2(0.0f),h-abs(a));
            float R=min(72.0f,0.67f*halfShort+0.21f*r);
            float X=x*(1.0f-x*x),Y=y*(1.0f-y*y);
            float2 axis=R*float2(1.087f+0.10f*x*y-0.134f*Y,1.02f+0.14f*x*y+0.19f*X-0.044f*y);
            float2 u=1.0f-e/min(h*0.945f,axis);
            float2 rim=0.5f*(u+sqrt(u*u+0.034f));
            float len=length(rim);
            float2 m=sign(a)*smoothstep(float2(0.0f),float2(0.175f),abs(v))*rim/max(0.0001f,len);
            float turn=2.0f*abs(m.x*m.y);
            float face=mix(min(e.x,e.y),d,smoothstep(0.0f,1.0f,turn));
            float dist=mix(face,max(0.0f,(1.0f-len)*R),0.48f*(1.0f-smoothstep(0.55f,1.06f,len)));
            float p=max(0.0f,1.0f-dist/min(62.0f,R*(0.884f+0.18f*x*y+0.18f*X)));
            float f=max(0.0f,1.0f-dist/min(48.0f,R*(0.714f+0.14f*x*y-0.115f*Y)));
            float fall=p*p*(2.33f-1.33f*p);
            float lens=R*f*f*(0.88f+0.12f*f);
            m.x*=1.0f-0.16f*y*y;
            float tilt=dot(m,eye),endRoll=m.x*m.x;
            float skew=0.36f*x+0.245f*y+0.23f*eye.x;
            float2 bend=float2(-m.x*(1.04f+0.08f*tilt),m.y*(0.685f-0.13f*tilt))*lens;
            bend.x+=R*fall*(1.0f-0.83f*endRoll)*(skew+0.115f*X+0.059f*y*(1.0f-2.0f*x*x));
            bend.y+=R*fall*(0.22f*m.x*x+0.16f*eye.y)*(0.38f+0.62f*endRoll);
            bend+=R*fall*0.078f*v;
            bend+=R*fall*float2(0.36f*Y*endRoll+0.084f*turn*m.y,0.16f*y*endRoll-0.07f*turn*m.x);
            bend+=R*fall*(1.0f-fall)*float2(0.205f*Y*(0.5f-0.64f*x)+0.108f*eye.x,0.158f*X*(0.82f+0.30f*y));
            path=mix(path,float4(bend,p,min(1.0f,turn+0.58f*endRoll+0.166f*abs(x))),slab);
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
        if(power>0.0f && d<18.6f){
            float distancePx=length(ray);
            float2 axis=ray/max(0.0001f,distancePx);
            float2 lateral=float2(-axis.y,axis.x);
            float skew=dot(a/halfSize,lateral);
            float span=min(3.55f,distancePx*0.111f+0.28f*slope);
            float2 offset=(axis+0.36f*skew*lateral)*span;
            float3 disp=spectrum(mid,sampleAt(layer,bounds,paneRect.xy+q+offset*0.91f).rgb,sampleAt(layer,bounds,paneRect.xy+q-offset*1.073f).rgb);
            float shoulder=1.0f-smoothstep(0.35f,18.6f,d);
            scene+=disp*power*shoulder*(1.03f+0.14f*turn);
            if(d<9.65f){
                float path=min(r*0.91f,36.0f)*(0.26f+slope*slope*(0.49f+0.37f*turn));
                float2 outside=p+(axis+lateral*skew*0.18f)*path;
                float2 second=offset*(0.56f+0.69f*slope)+lateral*(1.63f*slope);
                float3 env=sampleAt(layer,bounds,paneRect.xy+outside).rgb;
                float3 mirror=env+power*0.81f*spectrum(env,sampleAt(layer,bounds,paneRect.xy+outside-second).rgb,sampleAt(layer,bounds,paneRect.xy+outside+second).rgb);
                float delta=abs(dot(env-mid,float3(0.224f,0.693f,0.083f)));
                float focus=smoothstep(0.024f,0.38f,delta);
                float coat=peak((d-1.39f)/8.25f)*(0.146f+0.32f*turn)*focus;
                scene=mix(scene,mirror,coat*power);
                light=power*max(float3(0.0f),0.48f*mirror+0.71f*(mid+disp)-0.41f*sampleAt(layer,bounds,paneRect.xy+p).rgb)
                    *peak((d-2.05f)/7.4f)*(0.25f*focus)*(0.74f+0.38f*turn);
                finish=power*focus*(0.18f+0.22f*turn);
            }
        }
        rgb=mix(scene,float3(251.0f,251.0f,254.0f)/255.0f,veil)+light;
        if(d<4.0f){
            float pixel=1.0f/max(1.0f,displayScale);
            float spec=pow(min(1.0f,abs(dot(n,lightDir)+along*0.28f)),7.0f);
            float contact=(d-1.14f)/max(0.62f*pixel,0.76f);
            float line=(d-0.46f)/max(0.62f*pixel,0.46f);
            float beam=min(1.0f,0.095f+0.154f*max(0.0f,-n.y)+0.45f*spec+finish);
            rgb*=1.0f-(0.05f+0.087f*max(0.0f,n.y))*exp(-contact*contact);
            rgb=mix(rgb,float3(1.0f),0.92f*exp(-line*line)*beam);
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
            float s=f*f*(1.50f-0.50f*f);
            float c=sqrt(max(0.0f,1.0f-s*s));
            float st=s/1.48f,ct=sqrt(1.0f-st*st);
            offset=depth*(0.565f+0.435f*c)*(s*ct-c*st)/max(0.001f,c*ct+s*st);
            float sweep=along*(0.82f-0.28f*along*along)+(0.20f+0.28f*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(0.22f-0.40f*f);
            float stretch=(size.x-size.y)/(size.x+size.y);
            float plate=1.0f-2.0f*r/min(size.x,size.y);
            float shoulder=4.0f*f*(1.0f-f),diagonal=2.0f*n.x*n.y;
            float turn=smoothstep(0.0f,1.0f,1.38f*along*along+diagonal*diagonal);
            float tip=max(0.0f,stretch*(n.x*n.x-n.y*n.y));
            float fold=turn*(0.45f+0.55f*shoulder);
            offset*=1.0f+shoulder*(0.26f*turn+0.14f*tip-0.52f*plate);
            sweep+=fold*(-0.62f*along+0.36f*diagonal*stretch)+0.21f*tip*shoulder+0.34f*plate*shoulder*along;
            ray=(n+tangent*sweep)*rsqrt(1.0f+sweep*sweep)*offset+a*0.13f;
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

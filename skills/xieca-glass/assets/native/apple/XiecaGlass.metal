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
}

[[ stitchable ]] half4 xiecaGlass(float2 position, SwiftUI::Layer layer, float4 bounds,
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
    bool pane=role<0.5f;
    bool selection=role>=0.5f && role<1.5f;
    bool knob=role>=1.5f && role<2.5f;
    bool bubble=pane && max(size.x,size.y)-2.0f*r<1.0f;
    float bevel=pane?min(0.90f*r,43.0f):min(0.80f*r,selection?16.0f:28.0f);
    float f=clamp(1.0f-d/max(0.5f,bevel),0.0f,1.0f);
    float s=f*f*(pane?2.32f-1.32f*f:1.50f-0.50f*f);
    float c=sqrt(max(0.0f,1.0f-s*s));
    float st=s/1.48f,ct=sqrt(1.0f-st*st);
    float depth=(knob ? 0.33f:selection?1.82f:1.48f)*r*100.0f/76.0f;
    float offset=depth*(0.565f+0.435f*c)*(s*ct-c*st)/max(0.001f,c*ct+s*st);
    float2 tangent=float2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    float sweep=pane?
      along*(0.32f-0.12f*along*along)+(0.24f+0.29f*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(-0.015f-0.34f*f*f*f)
      :along*(0.82f-0.28f*along*along)+(0.20f+0.28f*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(0.22f-0.40f*f);
    // Locate the optical axis in the entire scene. Child controls use local coordinates.
    float2 view=(2.0f*(paneRect.xy-bounds.xy)+paneRect.zw)/bounds.zw-1.0f;
    if(!pane)view=float2(0.0f);
    view*=rsqrt(1.0f+dot(view,view));
    float angle=dot(view,float2(0.32f,-0.18f));
    float2 lightDir=float2(0.56f-0.83f*angle,0.83f+0.56f*angle)*rsqrt(1.0f+angle*angle);
    float stretch=(size.x-size.y)/(size.x+size.y);
    float plate=1.0f-2.0f*r/min(size.x,size.y);
    float tilt=dot(n,view), skew=dot(tangent,view);
    float shoulder=4.0f*f*(1.0f-f), diagonal=2.0f*n.x*n.y;
    float turn=bubble?1.0f:smoothstep(0.0f,1.0f,1.38f*along*along+diagonal*diagonal);
    if(bubble){
      offset*=0.80f*(1.0f+(0.10f*diagonal-0.29f*tilt)*(0.42f+0.58f*shoulder));
      sweep+=(0.48f*skew-0.20f*diagonal)*(0.34f+0.66f*shoulder);
    }else{
      float end=max(0.0f,stretch*(n.x*n.x-n.y*n.y));
      float fold=turn*(0.45f+0.55f*shoulder);
      offset*=1.0f+shoulder*(0.26f*turn+0.14f*end-0.21f*turn*tilt-plate*(0.52f-0.28f*tilt));
      sweep+=fold*(0.54f*skew-0.62f*along+0.36f*diagonal*stretch)+0.21f*end*shoulder
        +plate*shoulder*(0.54f*skew+0.34f*along-0.46f*tilt);
    }
    float2 ray=(n+tangent*sweep)*rsqrt(1.0f+sweep*sweep)*(bubble?-offset:offset);
    if(selection)ray+=a*0.13f;
    // A shallow aspheric knob holds the axes still and meets the rail tangentially.
    if(knob){
      ray=a*float2(0.18f,0.32f)*peak(len/max(r,0.001f));
      offset=length(ray);
    }
    float2 q=p-ray;
    if(!bubble)q=clamp(q,float2(0.5f),size-0.5f);
    float power=contrast>0.5f?0.0f:1.0f-veil*veil;
    float coat=selection||knob?0.0f:veil;
    float mistAmount=smoothstep(0.0f,0.62f,coat);
    float3 rgb=sampleAt(layer,bounds,paneRect.xy+q).rgb;
    if(power>0.0f&&offset>0.4f&&mistAmount<1.0f){
      float rangePx=depth*0.625f+(selection ? 0.065f:knob ? 0.05f:0.0f)*max(size.x,size.y);
      float spread=pane?min(0.021f,1.0f/offset):min(0.22f,3.2f/max(0.01f,rangePx));
      float2 shift=ray*spread;
      float2 sides=float2(sampleAt(layer,bounds,paneRect.xy+q-shift).r,sampleAt(layer,bounds,paneRect.xy+q+shift).b);
      if(pane)rgb.rb+=clamp(sides-rgb.rb,float2(-0.064f),float2(0.064f));
      else rgb.rb=mix(rgb.rb,sides,power*0.804f*peak((d-1.65f)/4.1f));
    }
    if(mistAmount>0.0f)rgb=mix(rgb,diffuse(layer,bounds,paneRect.xy+q,4.65f),mistAmount);
    rgb=mix(rgb,float3(251.0f,251.0f,254.0f)/255.0f,coat);
    if(f>0.0f){
      float line=exp(-d/0.52f);
      float spec=pow(min(1.0f,abs(dot(n,lightDir)+along*0.28f)),5.0f);
      float gleam=clamp(0.1f+spec*0.92f+smoothstep(0.15f,0.65f,-n.y)*0.26f,0.0f,1.0f);
      float insetShade=exp(-abs(d-1.04f)/2.08f)*(0.038f+0.057f*max(n.y,0.0f));
      float shine=line*gleam+0.099f*spec*f*f+0.036f*(1.0f-n.y)*f;
      if(selection||knob)shine+=max(n.y,0.0f)*pow(f,6.0f)*0.21f;
      rgb*=1.0f-line*(1.0f-gleam)*0.37f-smoothstep(0.0f,1.0f,f*1.65f)*0.045f*(1.0f-spec)-insetShade;
      rgb=mix(rgb,float3(1.0f),clamp(shine,0.0f,1.0f));
      if(pane&&power>0.0f&&d<19.0f){
        float3 LUMA=float3(0.23f,0.64f,0.13f);
        float path=min(r*0.90f,36.0f)*(0.26f+f*f*(0.52f+0.42f*turn));
        float2 outerAt=p+(n+tangent*sweep)*path;
        float3 outer=sampleAt(layer,bounds,paneRect.xy+outerAt).rgb;
        float3 mid=sampleAt(layer,bounds,paneRect.xy+q).rgb;
        float3 difference=abs(outer-mid);
        float edgeSpan=max(difference.r,max(difference.g,difference.b));
        float slope=abs(dot(outer-mid,LUMA));
        float reflection=power*peak(d/max(0.001f,min(19.0f,r*0.72f)))*(0.28f+0.56f*turn)
          *smoothstep(0.025f,0.245f,edgeSpan)*smoothstep(0.18f,0.50f,slope/max(0.003f,edgeSpan));
        rgb=mix(rgb,outer,reflection);
        float crest=4.0f*veil*(1.0f-veil)*power*peak((d-3.0f)/16.0f)*smoothstep(0.025f,0.305f,edgeSpan);
        rgb=mix(rgb,min(float3(1.0f),mid*1.15f+outer*0.19f),(0.34f+0.25f*turn)*crest*smoothstep(0.0f,0.35f,f));
        if(d<11.86f){
          float2 lobe=ray/max(offset,0.001f)*clamp(r*0.39f,6.0f,19.0f)*(0.37f+0.63f*f)*(1.0f+0.55f*turn);
          float3 nearRay=sampleAt(layer,bounds,paneRect.xy+q+lobe).rgb;
          float3 farRay=sampleAt(layer,bounds,paneRect.xy+q-lobe).rgb;
          float2 tangentLobe=float2(-lobe.y,lobe.x)*0.73f;
          float3 leftRay=sampleAt(layer,bounds,paneRect.xy+q+tangentLobe).rgb;
          float3 rightRay=sampleAt(layer,bounds,paneRect.xy+q-tangentLobe).rgb;
          float3 front=sampleAt(layer,bounds,paneRect.xy+p).rgb;
          float3 across=max(abs(leftRay-mid),abs(rightRay-mid));
          float3 axial=max(abs(nearRay-mid),abs(farRay-mid));
          float side=0.68f*smoothstep(0.0f,0.20f,max(across.r,max(across.g,across.b))-max(axial.r,max(axial.g,axial.b)));
          nearRay=mix(nearRay,leftRay,side);
          farRay=mix(farRay,rightRay,side);
          float3 low=min(min(front,mid),min(farRay,nearRay));
          float3 high=max(max(front,mid),max(farRay,nearRay));
          float3 span=high-low;
          float strength=smoothstep(0.006f,0.138f,max(span.r,max(span.g,span.b)));
          float chroma=smoothstep(0.04f,0.26f,max(mid.r,max(mid.g,mid.b))-min(mid.r,min(mid.g,mid.b)));
          float3 split=float3(farRay.r-mid.r,0.0f,nearRay.b-mid.b);
          split+=float3(dot(farRay-mid,LUMA),0.0f,dot(nearRay-mid,LUMA))*0.90f;
          float4 light=float4(dot(nearRay,LUMA),dot(farRay,LUMA),dot(mid,LUMA),dot(front,LUMA));
          float flux=max(max(light.x,light.y),max(light.z,light.w))-min(min(light.x,light.y),min(light.z,light.w));
          float transmittance=0.12f+0.88f*smoothstep(0.10f,0.50f,flux/max(0.003f,max(span.r,max(span.g,span.b))));
          float gain=power*strength*(0.16f+0.84f*chroma)*transmittance;
          float band=peak((d-1.97f)/3.93f);
          float3 radiance=max(float3(0.0f),mid-0.46f*low);
          float3 dispersed=clamp(mid+0.59f*radiance+2.20f*split,0.0f,1.0f);
          rgb=mix(rgb,max(rgb*0.74f,dispersed),gain*band*0.92f);
          float focus=clamp(dot(mid-0.5f*(nearRay+farRay),LUMA)*4.0f,0.0f,1.0f);
          float3 ridge=max(mid-0.5f*(nearRay+farRay),float3(0.0f));
          float pool=peak((d-2.12f)/9.7f);
          float3 energy=pool*(gain*(0.70f*max(float3(0.0f),mid-front)+1.72f*ridge)+chroma*power*focus*0.42f*mid*transmittance);
          // 같은 광원 표본으로 명암 경계의 집광을 계산한다. 단색에서는 0이다.
          float caustic=power*pool*(0.26f+0.39f*turn)*smoothstep(0.035f,0.355f,abs(light.x-light.y));
          energy+=caustic*max(float3(0.0f),(light.x>light.y?nearRay:farRay)-mid);
          rgb+=(1.0f-rgb)*energy/(0.64f+energy);
          rgb=mix(rgb,float3(1.0f),gain*peak((d-0.68f)/1.42f)*(0.14f+0.50f*focus));
          // 광원과 무관하게 남는 흰 반사도 주변 밝기를 따른다.
          float white=power*spec*(0.38f+0.48f*dot(high,LUMA))*(0.71f+0.29f*strength);
          float glint=crest*spec*(0.55f*peak((d-0.82f)/1.39f)+0.20f*peak((d-2.2f)/7.8f));
          rgb=mix(rgb,float3(1.0f),min(1.0f,white*(0.84f*peak((d-0.80f)/1.35f)+0.16f*peak((d-1.32f)/6.0f))+glint));
        }
      }
    }
    return mix(original,half4(half3(rgb),1.0h),half(coverage));
}

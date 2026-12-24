package dev.xieca.glass;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;

/**
 * Draw between an opaque background and the untouched foreground.
 * All three source shaders use the canvas coordinate system (pixels).
 * Call setScene when the source changes, including a moving lens' parent.
 */
public final class GlassOptics {
    public enum Role { PANE, SELECTION, KNOB, DOCK }
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float density;
    private Engine engine;
    private Shader sharp;
    private Shader mist;
    private boolean ready;

    public GlassOptics(float density) {
        if (!(density > 0)) throw new IllegalArgumentException("density must be positive");
        this.density = density;
        if (Build.VERSION.SDK_INT >= 33) {
            try { engine = new Engine(); }
            catch (IllegalArgumentException unsupported) { engine = null; }
        }
    }

    /** Use the same frame in all slots. illumination may be null to reuse mist. */
    public void setScene(Shader sharp, Shader mist, Shader illumination) {
        if (sharp == null || mist == null) throw new IllegalArgumentException("Both scene shaders are required");
        this.sharp = sharp;
        this.mist = mist;
        if (engine != null) engine.sources(sharp, mist, illumination == null ? mist : illumination);
        ready = true;
    }

    /** Radius in canvas pixels. Use zero for a capsule. Foreground labels come after draw(). */
    public void draw(Canvas canvas, RectF bounds, float radiusPx, int opacity, Role role,
                     boolean highContrast, boolean reduceTransparency, boolean darkInk) {
        if (bounds.isEmpty()) return;
        final float half = .5f * Math.min(bounds.width(), bounds.height());
        final float r = radiusPx > 0 ? Math.min(radiusPx, half) : half;
        final float amount = Math.max(0, Math.min(100, opacity)) / 100f;
        paint.setAlpha(255);
        paint.setShader(null);
        if (reduceTransparency || !ready) {
            paint.setColor(darkInk ? Color.rgb(237,244,253) : Color.rgb(20,38,63));
        } else if (engine != null && canvas.isHardwareAccelerated()) {
            paint.setShader(engine.bind(canvas, bounds, density, r, amount, role, highContrast));
        } else {
            final boolean nested = role == Role.SELECTION || role == Role.KNOB;
            paint.setShader(nested || amount == 0 ? sharp : mist);
            canvas.drawRoundRect(bounds, r, r, paint);
            paint.setShader(null);
            if (nested) return;
            paint.setColor(Color.argb(Math.round(255f*amount),251,251,254));
        }
        canvas.drawRoundRect(bounds, r, r, paint);
        paint.setShader(null);
    }

    public boolean supportsRefraction() { return engine != null; }

    @android.annotation.TargetApi(33)
    private static final class Engine {
        private final RuntimeShader shader = new RuntimeShader("""
            uniform shader sharp;
            uniform shader mist;
            uniform shader illumination;
            uniform float4 paneRect;
            uniform float2 sceneSize;
            uniform float density;
            uniform float corner;
            uniform float veil;
            uniform float role;
            uniform float contrast;
            float peak(float x) {float k=max(0.0,1.0-x*x);return k*k;}
            float2 sourceAt(float2 pos) {return paneRect.xy+pos*density;}
            float3 readSharp(float2 pos) {return sharp.eval(sourceAt(pos)).rgb;}
            float3 readSoft(float2 pos) {return mist.eval(sourceAt(pos)).rgb;}
            float3 readLight(float2 pos) {return illumination.eval(sourceAt(pos)).rgb;}
            half4 main(float2 position) {
                float2 p=(position-paneRect.xy)/density;
                float2 size=paneRect.zw/density;
                // p와 size는 판 안의 논리 좌표다. 유리와 색 분산의 지지 범위를 분리한다.
                float2 halfSize=size*0.5;
                float r=min(min(halfSize.x,halfSize.y),corner);
                float2 a=p-halfSize;
                float2 edge=a-clamp(a,-halfSize+r,halfSize-r);
                float len=length(edge);
                float2 n=edge/max(len,0.001);
                float sd=len+min(max(abs(a.x)-halfSize.x+r,abs(a.y)-halfSize.y+r),0.0)-r;
                float d=max(0.0,-sd);
                // Canvas.drawRoundRect clips the contour.
                bool pane=role<0.5;
                bool selection=role>=0.5 && role<1.5;
                bool knob=role>=1.5 && role<2.5;
                bool bubble=pane && max(size.x,size.y)-2.0*r<1.0;
                float bevel=pane?min(0.90*r,43.0):min(0.80*r,selection?16.0:28.0);
                float f=clamp(1.0-d/max(0.5,bevel),0.0,1.0);
                float s=f*f*(pane?2.32-1.32*f:1.50-0.50*f);
                float c=sqrt(max(0.0,1.0-s*s));
                float st=s/1.48,ct=sqrt(1.0-st*st);
                float depth=(knob ? 0.33:selection?1.82:1.48)*r*100.0/76.0;
                float offset=depth*(0.565+0.435*c)*(s*ct-c*st)/max(0.001,c*ct+s*st);
                float2 tangent=float2(-n.y,n.x);
                float along=dot(a/halfSize,tangent);
                float sweep=pane?
                  along*(0.32-0.12*along*along)+(0.24+0.29*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(-0.015-0.34*f*f*f)
                  :along*(0.82-0.28*along*along)+(0.20+0.28*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(0.22-0.40*f);
                // Locate the optical axis in the entire scene. Child controls use local coordinates.
                float2 view=(2.0*paneRect.xy+paneRect.zw)/max(sceneSize,float2(1.0))-1.0;
                if(!pane)view=float2(0.0);
                view*=inversesqrt(1.0+dot(view,view));
                float angle=dot(view,float2(0.32,-0.18));
                float2 lightDir=float2(0.56-0.83*angle,0.83+0.56*angle)*inversesqrt(1.0+angle*angle);
                float stretch=(size.x-size.y)/(size.x+size.y);
                float plate=1.0-2.0*r/min(size.x,size.y);
                float tilt=dot(n,view), skew=dot(tangent,view);
                float shoulder=4.0*f*(1.0-f), diagonal=2.0*n.x*n.y;
                float turn=bubble?1.0:smoothstep(0.0,1.0,1.38*along*along+diagonal*diagonal);
                if(bubble){
                  offset*=0.80*(1.0+(0.10*diagonal-0.29*tilt)*(0.42+0.58*shoulder));
                  sweep+=(0.48*skew-0.20*diagonal)*(0.34+0.66*shoulder);
                }else{
                  float end=max(0.0,stretch*(n.x*n.x-n.y*n.y));
                  float fold=turn*(0.45+0.55*shoulder);
                  offset*=1.0+shoulder*(0.26*turn+0.14*end-0.21*turn*tilt-plate*(0.52-0.28*tilt));
                  sweep+=fold*(0.54*skew-0.62*along+0.36*diagonal*stretch)+0.21*end*shoulder
                    +plate*shoulder*(0.54*skew+0.34*along-0.46*tilt);
                }
                float2 ray=(n+tangent*sweep)*inversesqrt(1.0+sweep*sweep)*(bubble?-offset:offset);
                if(selection)ray+=a*0.13;
                // A shallow aspheric knob holds the axes still and meets the rail tangentially.
                if(knob){
                  ray=a*float2(0.18,0.32)*peak(len/max(r,0.001));
                  offset=length(ray);
                }
                float2 q=p-ray;
                if(!bubble)q=clamp(q,float2(0.5),size-0.5);
                float power=contrast>0.5?0.0:1.0-veil*veil;
                float coat=selection||knob?0.0:veil;
                float mistAmount=smoothstep(0.0,0.62,coat);
                float3 rgb=readSharp(q);
                if(power>0.0&&offset>0.4&&mistAmount<1.0){
                  float rangePx=depth*0.625+(selection ? 0.065:knob ? 0.05:0.0)*max(size.x,size.y);
                  float spread=pane?min(0.021,1.0/offset):min(0.22,3.2/max(0.01,rangePx));
                  float2 shift=ray*spread;
                  float2 sides=float2(readSharp(q-shift).r,readSharp(q+shift).b);
                  if(pane)rgb.rb+=clamp(sides-rgb.rb,float2(-0.064),float2(0.064));
                  else rgb.rb=mix(rgb.rb,sides,power*0.804*peak((d-1.65)/4.1));
                }
                if(mistAmount>0.0)rgb=mix(rgb,readSoft(q),mistAmount);
                rgb=mix(rgb,float3(251.0,251.0,254.0)/255.0,coat);
                if(f>0.0){
                  float line=exp(-d/0.52);
                  float spec=pow(min(1.0,abs(dot(n,lightDir)+along*0.28)),5.0);
                  float gleam=clamp(0.1+spec*0.92+smoothstep(0.15,0.65,-n.y)*0.26,0.0,1.0);
                  float insetShade=exp(-abs(d-1.04)/2.08)*(0.038+0.057*max(n.y,0.0));
                  float shine=line*gleam+0.099*spec*f*f+0.036*(1.0-n.y)*f;
                  if(selection||knob)shine+=max(n.y,0.0)*pow(f,6.0)*0.21;
                  rgb*=1.0-line*(1.0-gleam)*0.37-smoothstep(0.0,1.0,f*1.65)*0.045*(1.0-spec)-insetShade;
                  rgb=mix(rgb,float3(1.0),clamp(shine,0.0,1.0));
                  if(pane&&power>0.0&&d<19.0){
                    float3 LUMA=float3(0.23,0.64,0.13);
                    float path=min(r*0.90,36.0)*(0.26+f*f*(0.52+0.42*turn));
                    float2 outerAt=p+(n+tangent*sweep)*path;
                    float3 outer=readLight(outerAt);
                    float3 mid=readLight(q);
                    float3 difference=abs(outer-mid);
                    float edgeSpan=max(difference.r,max(difference.g,difference.b));
                    float slope=abs(dot(outer-mid,LUMA));
                    float reflection=power*peak(d/max(0.001,min(19.0,r*0.72)))*(0.28+0.56*turn)
                      *smoothstep(0.025,0.245,edgeSpan)*smoothstep(0.18,0.50,slope/max(0.003,edgeSpan));
                    rgb=mix(rgb,outer,reflection);
                    float crest=4.0*veil*(1.0-veil)*power*peak((d-3.0)/16.0)*smoothstep(0.025,0.305,edgeSpan);
                    rgb=mix(rgb,min(float3(1.0),mid*1.15+outer*0.19),(0.34+0.25*turn)*crest*smoothstep(0.0,0.35,f));
                    if(d<11.86){
                      float2 lobe=ray/max(offset,0.001)*clamp(r*0.39,6.0,19.0)*(0.37+0.63*f)*(1.0+0.55*turn);
                      float3 nearRay=readLight(q+lobe);
                      float3 farRay=readLight(q-lobe);
                      float2 tangentLobe=float2(-lobe.y,lobe.x)*0.73;
                      float3 leftRay=readLight(q+tangentLobe);
                      float3 rightRay=readLight(q-tangentLobe);
                      float3 front=readLight(p);
                      float3 across=max(abs(leftRay-mid),abs(rightRay-mid));
                      float3 axial=max(abs(nearRay-mid),abs(farRay-mid));
                      float side=0.68*smoothstep(0.0,0.20,max(across.r,max(across.g,across.b))-max(axial.r,max(axial.g,axial.b)));
                      nearRay=mix(nearRay,leftRay,side);
                      farRay=mix(farRay,rightRay,side);
                      float3 low=min(min(front,mid),min(farRay,nearRay));
                      float3 high=max(max(front,mid),max(farRay,nearRay));
                      float3 span=high-low;
                      float strength=smoothstep(0.006,0.138,max(span.r,max(span.g,span.b)));
                      float chroma=smoothstep(0.04,0.26,max(mid.r,max(mid.g,mid.b))-min(mid.r,min(mid.g,mid.b)));
                      float3 split=float3(farRay.r-mid.r,0.0,nearRay.b-mid.b);
                      split+=float3(dot(farRay-mid,LUMA),0.0,dot(nearRay-mid,LUMA))*0.90;
                      float4 light=float4(dot(nearRay,LUMA),dot(farRay,LUMA),dot(mid,LUMA),dot(front,LUMA));
                      float flux=max(max(light.x,light.y),max(light.z,light.w))-min(min(light.x,light.y),min(light.z,light.w));
                      float transmittance=0.12+0.88*smoothstep(0.10,0.50,flux/max(0.003,max(span.r,max(span.g,span.b))));
                      float gain=power*strength*(0.16+0.84*chroma)*transmittance;
                      float band=peak((d-1.97)/3.93);
                      float3 radiance=max(float3(0.0),mid-0.46*low);
                      float3 dispersed=clamp(mid+0.59*radiance+2.20*split,0.0,1.0);
                      rgb=mix(rgb,max(rgb*0.74,dispersed),gain*band*0.92);
                      float focus=clamp(dot(mid-0.5*(nearRay+farRay),LUMA)*4.0,0.0,1.0);
                      float3 ridge=max(mid-0.5*(nearRay+farRay),float3(0.0));
                      float pool=peak((d-2.12)/9.7);
                      float3 energy=pool*(gain*(0.70*max(float3(0.0),mid-front)+1.72*ridge)+chroma*power*focus*0.42*mid*transmittance);
                      // 같은 광원 표본으로 명암 경계의 집광을 계산한다. 단색에서는 0이다.
                      float caustic=power*pool*(0.26+0.39*turn)*smoothstep(0.035,0.355,abs(light.x-light.y));
                      energy+=caustic*max(float3(0.0),(light.x>light.y?nearRay:farRay)-mid);
                      rgb+=(1.0-rgb)*energy/(0.64+energy);
                      rgb=mix(rgb,float3(1.0),gain*peak((d-0.68)/1.42)*(0.14+0.50*focus));
                      // 광원과 무관하게 남는 흰 반사도 주변 밝기를 따른다.
                      float white=power*spec*(0.38+0.48*dot(high,LUMA))*(0.71+0.29*strength);
                      float glint=crest*spec*(0.55*peak((d-0.82)/1.39)+0.20*peak((d-2.2)/7.8));
                      rgb=mix(rgb,float3(1.0),min(1.0,white*(0.84*peak((d-0.80)/1.35)+0.16*peak((d-1.32)/6.0))+glint));
                    }
                  }
                }
                return half4(rgb,1.0);
            }
            """);
        void sources(Shader sharp, Shader mist, Shader light) {
            shader.setInputShader("sharp", sharp);
            shader.setInputShader("mist", mist);
            shader.setInputShader("illumination", light);
        }
        Shader bind(Canvas canvas, RectF b, float density, float r, float amount, Role role, boolean contrast) {
            shader.setFloatUniform("paneRect",b.left,b.top,b.width(),b.height());
            shader.setFloatUniform("sceneSize",canvas.getWidth(),canvas.getHeight());
            shader.setFloatUniform("density",density);
            shader.setFloatUniform("corner",r/density);
            shader.setFloatUniform("veil",amount);
            shader.setFloatUniform("role",(float)role.ordinal());
            shader.setFloatUniform("contrast",contrast ? 1f : 0f);
            return shader;
        }
    }
}

package dev.glassomui;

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
            // GlassomUI Prism. The silhouette clips the glass, not the optical field.
            // xy = displacement in logical pixels, z = slope, w = shoulder curvature.
            float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
                float halfShort=min(h.x,h.y);
                float ratio=r/halfShort;
                float slab=1.0-smoothstep(0.39,0.84,ratio);
                float2 v=clamp(a/h,float2(-1.0),float2(1.0));
                float x=v.x,y=v.y;
                float4 path=float4(0.0);
                if(slab<1.0){
                    float disk=smoothstep(0.81,1.0,ratio)*(1.0-smoothstep(0.02,0.84,abs(h.x-h.y)/halfShort));
                    float f=max(0.0,1.0-d/max(0.5,min(0.86*r,35.0)));
                    float p=max(0.0,1.0-d/max(0.5,min(0.998*r,46.0)));
                    float fall=r*p*p*(2.33-1.33*p);
                    float lens=r*f*f*(0.88+0.12*f);
                    float tilt=dot(n,eye),endRoll=n.x*n.x;
                    float skew=0.36*x+0.245*y+0.23*eye.x;
                    float2 barrel=float2(-n.x*(1.04+0.08*tilt),n.y*(0.685-0.13*tilt))*lens;
                    barrel.x+=fall*(1.0-0.83*endRoll)*skew;
                    barrel.y+=fall*(0.22*n.x*x+0.16*eye.y)*(0.38+0.62*endRoll);
                    barrel+=fall*0.078*v;
                    float2 tangent=float2(-n.y,n.x);
                    float z=dot(v,tangent),diagonal=2.0*n.x*n.y;
                    float turn=smoothstep(0.0,1.0,1.38*z*z+diagonal*diagonal);
                    path=float4(barrel,f,turn);
                    if(disk>0.0){
                        float q=max(0.0,1.0-d/max(0.5,min(0.90*r,43.0)));
                        float t=q*q*(2.32-1.32*q),shoulder=4.0*q*(1.0-q);
                        float c=sqrt(max(0.0,1.0-t*t)),st=t/1.48,ct=sqrt(1.0-st*st);
                        float size=1.48*r*1.315789*(0.565+0.435*c)*(t*ct-c*st)/max(0.001,c*ct+t*st);
                        size*=1.0+shoulder*turn*(0.26-0.21*tilt);
                        size*=-0.84*(1.0+(0.10*diagonal-0.29*tilt)*(0.42+0.58*shoulder));
                        float sweep=(0.48*dot(tangent,eye)-0.20*diagonal)*(0.34+0.66*shoulder);
                        float2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.0+sweep*sweep));
                        path=mix(path,float4(sphere,q,1.0),disk);
                    }
                }
                if(slab>0.0){
                    float2 e=max(float2(0.0),h-abs(a));
                    float R=min(72.0,0.67*halfShort+0.21*r);
                    float X=x*(1.0-x*x),Y=y*(1.0-y*y);
                    float2 axis=R*float2(1.087+0.10*x*y-0.134*Y,1.02+0.14*x*y+0.19*X-0.044*y);
                    float2 u=1.0-e/min(h*0.945,axis);
                    float2 rim=0.5*(u+sqrt(u*u+0.034));
                    float len=length(rim);
                    float2 m=sign(a)*smoothstep(float2(0.0),float2(0.175),abs(v))*rim/max(0.0001,len);
                    float turn=2.0*abs(m.x*m.y);
                    float face=mix(min(e.x,e.y),d,smoothstep(0.0,1.0,turn));
                    float dist=mix(face,max(0.0,(1.0-len)*R),0.48*(1.0-smoothstep(0.55,1.06,len)));
                    float p=max(0.0,1.0-dist/min(62.0,R*(0.884+0.18*x*y+0.18*X)));
                    float f=max(0.0,1.0-dist/min(48.0,R*(0.714+0.14*x*y-0.115*Y)));
                    float fall=p*p*(2.33-1.33*p);
                    float lens=R*f*f*(0.88+0.12*f);
                    m.x*=1.0-0.16*y*y;
                    float tilt=dot(m,eye),endRoll=m.x*m.x;
                    float skew=0.36*x+0.245*y+0.23*eye.x;
                    float2 bend=float2(-m.x*(1.04+0.08*tilt),m.y*(0.685-0.13*tilt))*lens;
                    bend.x+=R*fall*(1.0-0.83*endRoll)*(skew+0.115*X+0.059*y*(1.0-2.0*x*x));
                    bend.y+=R*fall*(0.22*m.x*x+0.16*eye.y)*(0.38+0.62*endRoll);
                    bend+=R*fall*0.078*v;
                    bend+=R*fall*float2(0.36*Y*endRoll+0.084*turn*m.y,0.16*y*endRoll-0.07*turn*m.x);
                    bend+=R*fall*(1.0-fall)*float2(0.205*Y*(0.5-0.64*x)+0.108*eye.x,0.158*X*(0.82+0.30*y));
                    path=mix(path,float4(bend,p,min(1.0,turn+0.58*endRoll+0.166*abs(x))),slab);
                }
                return path;
            }

            float3 spectrum(float3 center, float3 red, float3 blue) {
               float3 LUMA=float3(0.224,0.693,0.083);
               float3 dr=red-center,db=blue-center;
               float2 d=float2(dot(dr,LUMA),dot(db,LUMA));
               float3 diff=clamp(float3(dr.r,0.0,db.b)*0.74+float3(d.x,0.0,d.y)*0.53,float3(-0.48),float3(0.48));
               // A neutral line can cross a tinted sheet. Limit only the extra
               // red/blue separation where the two colour changes are nearly gray.
               float3 chroma=max(abs(dr-d.x),abs(db-d.y));
               float bound=mix(0.205,0.96,smoothstep(0.024,0.069,max(chroma.x,max(chroma.y,chroma.z))));
               float span=abs(diff.r-diff.b);
               return diff*(bound/max(span,bound))*smoothstep(0.004,0.087,max(abs(d.x),abs(d.y)));
             }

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
                // The nested lens samples its completed rail or menu. The three pane
                // profiles share the same base ray whether dispersion is on or off.
                bool selection=role>=0.5 && role<1.5;
                bool knob=role>=1.5 && role<2.5;
                bool nested=selection||knob;
                float2 eye=nested?float2(0.0):(2.0*paneRect.xy+paneRect.zw)/max(sceneSize,float2(1.0))-1.0;
                eye*=inversesqrt(1.0+dot(eye,eye));
                float angle=dot(eye,float2(0.32,-0.18));
                float2 lightDir=float2(0.56-0.83*angle,0.83+0.56*angle)*inversesqrt(1.0+angle*angle);
                float power=contrast>0.5?0.0:1.0-veil*veil;
                float2 tangent=float2(-n.y,n.x);
                float along=dot(a/halfSize,tangent);
                float3 rgb;
                if(!nested){
                    float4 optic=prismRay(a,halfSize,n,d,r,eye);
                    float2 ray=optic.xy;
                    float2 q=p-ray;
                    float slope=optic.z,turn=optic.w;
                    float halfShort=min(halfSize.x,halfSize.y);
                    float slab=1.0-smoothstep(0.39,0.84,r/halfShort);
                    float depth=mix(min(34.0,0.94*r),min(72.0,0.67*halfShort+0.21*r)*0.706,slab);
                    float frost=smoothstep(0.0,0.62,veil)*smoothstep(0.16,max(0.5,depth),d);
                    float3 mid=readSharp(q);
                    float3 scene=mid;
                    if(frost>0.0)scene=mix(scene,readSoft(q),frost);
                    float finish=0.0;
                    float3 light=float3(0.0);
                    if(power>0.0 && d<18.6){
                        float distancePx=length(ray);
                        float2 axis=ray/max(0.0001,distancePx);
                        float2 lateral=float2(-axis.y,axis.x);
                        float skew=dot(a/halfSize,lateral);
                        float span=min(3.55,distancePx*0.111+0.28*slope);
                        float2 offset=(axis+0.36*skew*lateral)*span;
                        float3 disp=spectrum(mid,readSharp(q+offset*0.91),readSharp(q-offset*1.073));
                        float shoulder=1.0-smoothstep(0.35,18.6,d);
                        scene+=disp*power*shoulder*(1.03+0.14*turn);
                        if(d<9.65){
                            float path=min(r*0.91,36.0)*(0.26+slope*slope*(0.49+0.37*turn));
                            float2 outside=p+(axis+lateral*skew*0.18)*path;
                            float2 second=offset*(0.56+0.69*slope)+lateral*(1.63*slope);
                            float3 env=readLight(outside);
                            float3 mirror=env+power*0.81*spectrum(env,readLight(outside-second),readLight(outside+second));
                            float delta=abs(dot(env-mid,float3(0.224,0.693,0.083)));
                            float focus=smoothstep(0.024,0.38,delta);
                            float coat=peak((d-1.39)/8.25)*(0.146+0.32*turn)*focus;
                            scene=mix(scene,mirror,coat*power);
                            light=power*max(float3(0.0),0.48*mirror+0.71*(mid+disp)-0.41*readSharp(p))
                                *peak((d-2.05)/7.4)*(0.25*focus)*(0.74+0.38*turn);
                            finish=power*focus*(0.18+0.22*turn);
                        }
                    }
                    rgb=mix(scene,float3(251.0,251.0,254.0)/255.0,veil)+light;
                    if(d<4.0){
                        float pixel=1.0/density;
                        float spec=pow(min(1.0,abs(dot(n,lightDir)+along*0.28)),7.0);
                        float contact=(d-1.14)/max(0.62*pixel,0.76);
                        float line=(d-0.46)/max(0.62*pixel,0.46);
                        float beam=min(1.0,0.095+0.154*max(0.0,-n.y)+0.45*spec+finish);
                        rgb*=1.0-(0.05+0.087*max(0.0,n.y))*exp(-contact*contact);
                        rgb=mix(rgb,float3(1.0),0.92*exp(-line*line)*beam);
                    }
                }else{
                    float bevel=min(0.80*r,selection?16.0:28.0);
                    float f=clamp(1.0-d/max(0.5,bevel),0.0,1.0);
                    float depth=(knob?0.33:1.82)*r*100.0/76.0;
                    float2 ray;
                    float offset;
                    if(knob){
                        // Keep the centre and both rail tangents fixed.
                        ray=a*float2(0.18,0.32)*peak(len/max(r,0.001));
                        offset=length(ray);
                    }else{
                        float s=f*f*(1.50-0.50*f);
                        float c=sqrt(max(0.0,1.0-s*s));
                        float st=s/1.48,ct=sqrt(1.0-st*st);
                        offset=depth*(0.565+0.435*c)*(s*ct-c*st)/max(0.001,c*ct+s*st);
                        float sweep=along*(0.82-0.28*along*along)+(0.20+0.28*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(0.22-0.40*f);
                        float stretch=(size.x-size.y)/(size.x+size.y);
                        float plate=1.0-2.0*r/min(size.x,size.y);
                        float shoulder=4.0*f*(1.0-f),diagonal=2.0*n.x*n.y;
                        float turn=smoothstep(0.0,1.0,1.38*along*along+diagonal*diagonal);
                        float tip=max(0.0,stretch*(n.x*n.x-n.y*n.y));
                        float fold=turn*(0.45+0.55*shoulder);
                        offset*=1.0+shoulder*(0.26*turn+0.14*tip-0.52*plate);
                        sweep+=fold*(-0.62*along+0.36*diagonal*stretch)+0.21*tip*shoulder+0.34*plate*shoulder*along;
                        ray=(n+tangent*sweep)*inversesqrt(1.0+sweep*sweep)*offset+a*0.13;
                    }
                    float2 q=clamp(p-ray,float2(0.5),max(float2(0.5),size-0.5));
                    rgb=readSharp(q);
                    if(power>0.0&&offset>0.4){
                        float rangePx=depth*0.625+(selection?0.065:0.05)*max(size.x,size.y);
                        float2 shift=ray*min(0.22,3.2/max(0.01,rangePx));
                        float2 sides=float2(readSharp(q-shift).r,readSharp(q+shift).b);
                        rgb.rb=mix(rgb.rb,sides,power*0.804*peak((d-1.65)/4.1));
                    }
                    if(f>0.0){
                        float line=exp(-d/0.52);
                        float spec=pow(min(1.0,abs(dot(n,lightDir)+along*0.28)),5.0);
                        float gleam=clamp(0.1+spec*0.92+smoothstep(0.15,0.65,-n.y)*0.26,0.0,1.0);
                        float insetShade=exp(-abs(d-1.04)/2.08)*(0.038+0.057*max(n.y,0.0));
                        float shine=line*gleam+0.099*spec*f*f+0.036*(1.0-n.y)*f+max(n.y,0.0)*pow(f,6.0)*0.21;
                        rgb*=1.0-line*(1.0-gleam)*0.37-smoothstep(0.0,1.0,f*1.65)*0.045*(1.0-spec)-insetShade;
                        rgb=mix(rgb,float3(1.0),clamp(shine,0.0,1.0));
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

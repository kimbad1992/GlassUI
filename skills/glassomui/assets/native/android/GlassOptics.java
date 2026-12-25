package dev.glassomui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;
import android.util.Log;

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
    private String lastError;
    private Shader sharp;
    private Shader mist;
    private boolean ready;

    public GlassOptics(float density) {
        if (!(density > 0)) throw new IllegalArgumentException("density must be positive");
        this.density = density;
        if (Build.VERSION.SDK_INT >= 33) {
            try { engine = new Engine(); }
            catch (IllegalArgumentException unsupported) {
                engine = null;
                lastError = unsupported.getMessage();
                Log.w("GlassomUI", "AGSL RuntimeShader unavailable: " + lastError);
            }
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

    /** Returns the AGSL compilation error if supportsRefraction() is false on API 33+, else null. */
    public String getLastError() { return lastError; }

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
            float meniscusOffset(float f, float bevel, float lip, float pExp, float capRatio) {
                if (f <= 0.0) return 0.0;
                float s = pow(f, pExp) * 0.90;
                float c = sqrt(max(0.0, 1.0 - s * s));
                float st = s / 1.50, ct = sqrt(max(0.0, 1.0 - st * st));
                float bend = (s * ct - c * st) / max(0.001, c * ct + s * st);
                float raw = 1.947368 * bevel * lip * (0.48 + 0.52 * c) * bend;
                float cap = max(0.5, capRatio * bevel);
                return raw * cap * inversesqrt(raw * raw + cap * cap);
            }
            // Full-body 4-shape differentiated liquid-glass surfaces: Card, Squircle, Capsule, Circle.
            float4 prismRay(float2 a, float2 h, float2 n, float d, float r, float2 eye) {
                float halfShort=min(h.x,h.y);
                float ratio=r/max(0.5,halfShort);
                float aspect=abs(h.x-h.y)/max(0.5,halfShort);
                float slab=1.0-smoothstep(0.36,0.82,ratio);
                float disk=smoothstep(0.80,0.99,ratio)*(1.0-smoothstep(0.02,0.78,aspect));
                float squircle=smoothstep(0.30,0.62,ratio)*(1.0-smoothstep(0.78,0.96,ratio))*(1.0-smoothstep(0.08,0.65,aspect));
                float2 v=clamp(a/h,float2(-1.0),float2(1.0));
                float4 path=float4(0.0);
                if(slab<1.0){
                    bool horiz=h.x>=h.y;
                    float2 longAxis=horiz?float2(1.0,0.0):float2(0.0,1.0);
                    float2 shortAxis=horiz?float2(0.0,1.0):float2(1.0,0.0);
                    float endCap=pow(abs(dot(n,longAxis)),1.5);
                    float bFlank=max(0.5,min(0.95*r,50.0));
                    float bEnd=max(0.5,min(r,54.0));
                    float bevel=mix(bFlank,bEnd,endCap);
                    float f=clamp(1.0-d/bevel,0.0,1.0);
                    float off=meniscusOffset(f,bevel,mix(1.38,1.28,endCap),mix(1.38,1.34,endCap),mix(0.54,0.48,endCap));
                    float sCoord=dot(a,shortAxis),sNorm=abs(dot(v,shortAxis));
                    float2 barrel=shortAxis*(sCoord*0.115*(1.0-0.34*sNorm)*(1.0-0.55*endCap));
                    float2 tangent=float2(-n.y,n.x);
                    float z=dot(v,tangent);
                    float endCore=smoothstep(0.05,0.95,endCap);
                    float2 capPull=a*(0.065*endCore*f*(1.0-0.45*f));
                    float turn=smoothstep(0.0,1.0,0.88*endCap+0.52*z*z);
                    path=float4(n*off+barrel+capPull,max(f,0.28*sNorm*(1.0-endCap)),turn);
                    if(disk>0.0){
                        float radNorm=clamp(length(a)/max(1.0,r),0.0,1.0);
                        float qb=max(0.5,min(r,56.0));
                        float q=clamp(1.0-d/qb,0.0,1.0);
                        float domePull=0.24*min(r,72.0)*radNorm*(1.0-0.28*radNorm*radNorm);
                        float size=-(domePull+meniscusOffset(q,qb,1.68,1.32,0.72));
                        float sweep=0.04*dot(tangent,eye)*q;
                        float2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.0+sweep*sweep));
                        path=mix(path,float4(sphere,max(q,0.44*radNorm),1.0),disk);
                    }
                }
                if(slab>0.0){
                    float2 e=max(float2(0.0),h-abs(a));
                    float R=mix(clamp(0.62*r+22.0,26.0,48.0),min(56.0,0.88*r+12.0),squircle);
                    float2 axis=max(float2(0.5),min(h*0.94,float2(R)));
                    float2 u=1.0-e/axis;
                    float2 rim=0.5*(u+sqrt(u*u+0.028));
                    float len=length(rim);
                    float2 m=sign(a)*smoothstep(float2(0.0),float2(0.15),abs(v))*rim/max(0.0001,len);
                    float corner=2.0*abs(m.x*m.y);
                    float face=mix(min(e.x,e.y),d,smoothstep(0.0,1.0,corner));
                    float dist=mix(face,max(0.0,(1.0-len)*R),0.46*(1.0-smoothstep(0.55,1.05,len)));
                    float bEdge=clamp(0.72*r+22.0,28.0,46.0);
                    float bCorner=clamp(0.96*r+26.0,38.0,56.0);
                    float bevel=max(0.5,mix(mix(bEdge,bCorner,smoothstep(0.0,0.85,corner)),min(0.90*r,50.0),squircle));
                    float f=clamp(1.0-dist/bevel,0.0,1.0);
                    float lip=mix(mix(0.95,1.30,corner),1.34,squircle);
                    float pExp=mix(mix(1.44,1.34,corner),1.32,squircle);
                    float capR=mix(mix(0.38,0.48,corner),0.54,squircle);
                    float off=meniscusOffset(f,bevel,lip,pExp,capR);
                    float cDome=max(0.0,1.0-dot(v,v));
                    float2 cushion=-a*(0.085*squircle*cDome);
                    float slabTurn=clamp(corner*0.92+0.32*squircle+0.14*abs(v.x)*(1.0-abs(v.y)),0.0,1.0);
                    path=mix(path,float4(m*off+cushion,max(f,0.32*squircle*cDome),slabTurn),slab);
                }
                return path;
            }
            float2 contourAt(float2 a, float2 core, float r, float2 stepVec) {
                float2 q=a+stepVec;
                float2 c=clamp(q,-core,core);
                float2 v=q-c;
                float l=length(v);
                return l>0.001?c+v*(r/l):q;
            }
            float rimEnergy(float3 c, float3 ref) {
                float3 LUMA=float3(0.224,0.693,0.083);
                float sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
                float3 df=abs(c-ref);
                return sat*0.85+dot(c,LUMA)*0.72+max(df.r,max(df.g,df.b))*1.65;
            }

            float3 spectrum(float3 center, float3 red, float3 blue) {
               float3 LUMA=float3(0.224,0.693,0.083);
               float3 dr=red-center,db=blue-center;
               float2 d=float2(dot(dr,LUMA),dot(db,LUMA));
               float3 diff=clamp(float3(dr.r,0.0,db.b)*0.74+float3(d.x,0.0,d.y)*0.53,float3(-0.48),float3(0.48));
               float3 chroma=max(abs(dr-d.x),abs(db-d.y));
               float bound=mix(0.205,0.96,smoothstep(0.024,0.069,max(chroma.x,max(chroma.y,chroma.z))));
               float span=abs(diff.r-diff.b);
               return diff*(bound/max(span,bound))*smoothstep(0.004,0.087,max(abs(d.x),abs(d.y)));
             }

            half4 main(float2 position) {
                float2 p=(position-paneRect.xy)/density;
                float2 size=paneRect.zw/density;
                // Logical pane coordinates; separate glass body and dispersion support.
                float2 halfSize=size*0.5;
                float r=min(min(halfSize.x,halfSize.y),corner);
                float2 a=p-halfSize;
                float2 edge=a-clamp(a,-halfSize+r,halfSize-r);
                float len=length(edge);
                float2 n=edge/max(len,0.001);
                float sd=len+min(max(abs(a.x)-halfSize.x+r,abs(a.y)-halfSize.y+r),0.0)-r;
                float d=max(0.0,-sd);
                // Canvas.drawRoundRect clips the contour.
                bool selection=role>=0.5 && role<1.5;
                bool knob=role>=1.5 && role<2.5;
                bool nested=selection||knob;
                float2 eye=nested?float2(0.0):(2.0*paneRect.xy+paneRect.zw)/max(sceneSize,float2(1.0))-1.0;
                eye*=inversesqrt(1.0+dot(eye,eye));
                float angle=dot(eye,float2(0.32,-0.18));
                float2 baseDir=float2(0.56-0.83*angle,0.83+0.56*angle)*inversesqrt(1.0+angle*angle);
                float2 paneCenter=(paneRect.xy+paneRect.zw*0.5)/density;
                float drift=0.42*sin(paneCenter.x*0.0065+paneCenter.y*0.0042)+0.24*cos(paneCenter.x*0.0031-paneCenter.y*0.0079);
                float cd=cos(drift),sd_=sin(drift);
                float2 lightDir=nested?baseDir:float2(baseDir.x*cd-baseDir.y*sd_,baseDir.x*sd_+baseDir.y*cd);
                float power=contrast>0.5?0.0:1.0-veil*veil;
                float2 tangent=float2(-n.y,n.x);
                float along=dot(a/halfSize,tangent);
                float3 rgb;
                if(!nested){
                    float3 LUMA=float3(0.224,0.693,0.083);
                    float4 optic=prismRay(a,halfSize,n,d,r,eye);
                    float2 ray=optic.xy;
                    float2 q=p-ray;
                    float slope=optic.z,turn=optic.w;
                    float halfShort=min(halfSize.x,halfSize.y);
                    float slab=1.0-smoothstep(0.36,0.82,r/max(0.5,halfShort));
                    float depth=mix(min(34.0,0.92*r),clamp(0.65*r+14.0,18.0,36.0),slab);
                    float frost=smoothstep(0.22,1.0,veil)*0.56*smoothstep(0.16,max(0.5,depth),d);
                    float3 mid=readSharp(q);
                    float3 scene=frost>0.001?mix(mid,readSoft(q),frost):mid;
                    float finish=0.0,bgBright=0.0,sceneHot=0.0,focus=0.0,pastelGuard=1.0;
                    float2 localLightDir=lightDir;
                    float3 rimTint=float3(1.0),light=float3(0.0);
                    if(d<24.0){
                        float rLen=length(ray);
                        float2 rn=rLen>0.001?ray/rLen:n;
                        float2 outN=dot(rn,n)<0.0?-rn:rn;
                        float2 tang=float2(-outN.y,outN.x);
                        float wrapCurve=smoothstep(0.06,0.85,turn);
                        float rC=max(18.0,r);
                        float2 core=max(float2(0.0),halfSize-r);
                        float probeR=clamp(0.42*r+8.0,10.0,34.0);
                        float arc1=clamp((0.38+0.42*wrapCurve)*rC,18.0,44.0);
                        float arc2=clamp((0.85+0.85*wrapCurve)*rC,42.0,158.0);
                        float drop1=min(rC*0.30,wrapCurve*arc1*0.22);
                        float drop2=min(rC*0.46,wrapCurve*arc2*0.30);
                        float3 envOut=readLight(p+outN*probeR);
                        float3 envL1=readLight(halfSize+contourAt(a,core,r,tang*arc1+outN*(3.0-drop1)));
                        float3 envR1=readLight(halfSize+contourAt(a,core,r,-tang*arc1+outN*(3.0-drop1)));
                        float3 envL2=readLight(halfSize+contourAt(a,core,r,tang*arc2+outN*(3.0-drop2)));
                        float3 envR2=readLight(halfSize+contourAt(a,core,r,-tang*arc2+outN*(3.0-drop2)));
                        float eL1=rimEnergy(envL1,mid),eL2=rimEnergy(envL2,mid);
                        float eR1=rimEnergy(envR1,mid),eR2=rimEnergy(envR2,mid);
                        float wL1=eL1*eL1*eL1,wL2=eL2*eL2*eL2,wR1=eR1*eR1*eR1,wR2=eR2*eR2*eR2;
                        float3 envL=mix(envL1,envL2,(wL2+0.001)/(wL1+wL2+0.002));
                        float3 envR=mix(envR1,envR2,(wR2+0.001)/(wR1+wR2+0.002));
                        float lMid=dot(mid,LUMA),lOut=dot(envOut,LUMA),lL=dot(envL,LUMA),lR=dot(envR,LUMA);
                        float peakLum=max(lOut,max(lL,lR));
                        float lumRange=max(abs(lOut-lMid),abs(lL-lR)*0.92);
                        bgBright=smoothstep(0.20,0.86,peakLum);
                        float2 gradLight=outN*(lOut-lMid)*1.6+tang*(lL-lR)*1.5;
                        float gradMag=length(gradLight);
                        localLightDir=normalize(lightDir*0.36+gradLight*2.3);
                        float lightAlign=pow(clamp(abs(dot(outN,localLightDir)),0.0,1.0),2.0);
                        sceneHot=clamp(bgBright*(0.46+0.54*lightAlign)+smoothstep(0.03,0.30,gradMag)*0.48,0.0,1.0);
                        float sOut=rimEnergy(envOut,mid),sL=rimEnergy(envL,mid),sR=rimEnergy(envR,mid);
                        float pL=sL*sL*sL,pR=sR*sR*sR;
                        float3 sideCol=mix(envR,envL,(pL+0.001)/(pL+pR+0.002));
                        float waveW=clamp(0.52+0.40*wrapCurve+0.34*(max(sL,sR)-sOut),0.38,0.96);
                        float3 rimCol=mix(envOut,sideCol,waveW);
                        float rimLum=dot(rimCol,LUMA);
                        rimTint=clamp(mix(float3(rimLum),rimCol,1.62),0.0,1.0);
                        float3 rimDelta=abs(rimTint-mid);
                        float chromaContrast=max(rimDelta.r,max(rimDelta.g,rimDelta.b));
                        focus=smoothstep(0.014,0.22,max(lumRange,chromaContrast*0.98));
                        pastelGuard=1.0-smoothstep(0.76,0.96,lMid)*0.58;
                        if(power>0.0){
                            float shapeDisp=mix(0.46+0.52*turn,0.98,1.0-slab);
                            float dispReach=mix(11.0,22.0,clamp(0.35+0.45*turn+0.25*sceneHot,0.0,1.0));
                            if(d<dispReach){
                                float span=min(3.2,rLen*0.10+0.26*slope)*(0.78+0.38*sceneHot);
                                float skew=dot(a/halfSize,tang);
                                float2 offset=(rn+0.28*skew*tang)*span;
                                float3 disp=spectrum(mid,readSharp(q+offset*0.88),readSharp(q-offset*1.08));
                                float shoulder=(1.0-smoothstep(0.35,dispReach,d))*smoothstep(0.02,0.24,slope);
                                scene+=disp*power*0.52*shoulder*shapeDisp*(0.74+0.50*focus);
                            }
                            float lipFadeW=1.0-smoothstep(10.0,22.0,d);
                            float tubeW=3.8+3.8*wrapCurve+2.0*sceneHot;
                            float rimBand=exp(-d/tubeW)*lipFadeW;
                            float wrapAmt=power*rimBand*focus*pastelGuard*(0.38+0.44*wrapCurve)*(0.58+0.42*sceneHot)*(1.0-veil*0.45);
                            scene=mix(scene,rimTint,wrapAmt);
                            light=power*rimTint*peak((d-1.4)/max(3.8,tubeW))*(0.15+0.32*sceneHot)*(0.42+0.58*focus)*(0.68+0.42*turn)*pastelGuard;
                            finish=power*focus*(0.20+0.32*sceneHot+0.20*turn);
                        }
                    }
                    rgb=mix(scene,float3(251.0,251.0,254.0)/255.0,veil)+light;
                    if(d<22.0){
                        float pixel=1.0/density;
                        float specBroad=pow(clamp(abs(dot(n,localLightDir)+along*0.22),0.0,1.0),5.5);
                        float specPin=pow(clamp(abs(dot(n,localLightDir)+along*0.18),0.0,1.0),20.0);
                        float cushionW=mix(2.2,5.6,clamp(0.25+0.45*turn+0.30*sceneHot,0.0,1.0));
                        float lipFade=1.0-smoothstep(7.0,16.0,d);
                        float innerGlow=exp(-d/cushionW)*lipFade;
                        float contact=(d-1.35)/max(0.62*pixel,0.90);
                        float line=(d-0.60)/max(0.55*pixel,0.58);
                        float linePeak=exp(-line*line);
                        float shadeCut=(0.035+0.065*max(0.0,n.y))*(1.0-0.55*sceneHot)*exp(-contact*contact);
                        rgb*=1.0-shadeCut;
                        float hairline=linePeak*clamp(0.10+0.14*max(0.0,-n.y)+0.44*bgBright+0.48*specBroad*(0.32+0.68*sceneHot)+0.38*specPin*(0.38+0.62*bgBright)+finish,0.0,0.97);
                        float cushion=innerGlow*pastelGuard*(0.018+0.13*sceneHot*(0.42+0.58*turn)+0.08*specBroad*(0.28+0.72*bgBright));
                        float3 specColor=mix(float3(1.0),clamp(rimTint*1.18+0.14,0.0,1.0),0.66*power*focus);
                        rgb=mix(rgb,specColor,clamp(hairline+cushion,0.0,0.96));
                        rgb+=specColor*(specPin*linePeak*(0.26+0.38*sceneHot)*(1.0-veil*0.32));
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
                        offset=meniscusOffset(f,bevel,1.0,1.75,0.58);
                        ray=n*offset+a*0.13;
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

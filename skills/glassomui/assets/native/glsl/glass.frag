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
// GlassomUI Prism. The silhouette clips the glass, not the optical field.
// xy = displacement in logical pixels, z = slope, w = shoulder curvature.
vec4 prismRay(vec2 a, vec2 h, vec2 n, float d, float r, vec2 eye) {
    float halfShort=min(h.x,h.y);
    float ratio=r/halfShort;
    float slab=1.-smoothstep(.39,.84,ratio);
    vec2 v=clamp(a/h,vec2(-1.),vec2(1.));
    float x=v.x,y=v.y;
    vec4 path=vec4(0.);
    if(slab<1.){
        float disk=smoothstep(.81,1.,ratio)*(1.-smoothstep(.02,.84,abs(h.x-h.y)/halfShort));
        float f=max(0.,1.-d/max(.5,min(.86*r,35.)));
        float p=max(0.,1.-d/max(.5,min(.998*r,46.)));
        float fall=r*p*p*(2.33-1.33*p);
        float lens=r*f*f*(.88+.12*f);
        float tilt=dot(n,eye),endRoll=n.x*n.x;
        float skew=.36*x+.245*y+.23*eye.x;
        vec2 barrel=vec2(-n.x*(1.04+.08*tilt),n.y*(.685-.13*tilt))*lens;
        barrel.x+=fall*(1.-.83*endRoll)*skew;
        barrel.y+=fall*(.22*n.x*x+.16*eye.y)*(.38+.62*endRoll);
        barrel+=fall*.078*v;
        vec2 tangent=vec2(-n.y,n.x);
        float z=dot(v,tangent),diagonal=2.*n.x*n.y;
        float turn=smoothstep(0.,1.,1.38*z*z+diagonal*diagonal);
        path=vec4(barrel,f,turn);
        if(disk>0.){
            float q=max(0.,1.-d/max(.5,min(.90*r,43.)));
            float t=q*q*(2.32-1.32*q),shoulder=4.*q*(1.-q);
            float c=sqrt(max(0.,1.-t*t)),st=t/1.48,ct=sqrt(1.-st*st);
            float size=1.48*r*1.315789*(.565+.435*c)*(t*ct-c*st)/max(.001,c*ct+t*st);
            size*=1.+shoulder*turn*(.26-.21*tilt);
            size*=-.84*(1.+(.10*diagonal-.29*tilt)*(.42+.58*shoulder));
            float sweep=(.48*dot(tangent,eye)-.20*diagonal)*(.34+.66*shoulder);
            vec2 sphere=(n+tangent*sweep)*(size*inversesqrt(1.+sweep*sweep));
            path=mix(path,vec4(sphere,q,1.),disk);
        }
    }
    if(slab>0.){
        vec2 e=max(vec2(0.),h-abs(a));
        float R=min(72.,.67*halfShort+.21*r);
        float X=x*(1.-x*x),Y=y*(1.-y*y);
        vec2 axis=R*vec2(1.087+.10*x*y-.134*Y,1.02+.14*x*y+.19*X-.044*y);
        vec2 u=1.-e/min(h*.945,axis);
        vec2 rim=.5*(u+sqrt(u*u+.034));
        float len=length(rim);
        vec2 m=sign(a)*smoothstep(vec2(0.),vec2(.175),abs(v))*rim/max(.0001,len);
        float turn=2.*abs(m.x*m.y);
        float face=mix(min(e.x,e.y),d,smoothstep(0.,1.,turn));
        float dist=mix(face,max(0.,(1.-len)*R),.48*(1.-smoothstep(.55,1.06,len)));
        float p=max(0.,1.-dist/min(62.,R*(.884+.18*x*y+.18*X)));
        float f=max(0.,1.-dist/min(48.,R*(.714+.14*x*y-.115*Y)));
        float fall=p*p*(2.33-1.33*p);
        float lens=R*f*f*(.88+.12*f);
        m.x*=1.-.16*y*y;
        float tilt=dot(m,eye),endRoll=m.x*m.x;
        float skew=.36*x+.245*y+.23*eye.x;
        vec2 bend=vec2(-m.x*(1.04+.08*tilt),m.y*(.685-.13*tilt))*lens;
        bend.x+=R*fall*(1.-.83*endRoll)*(skew+.115*X+.059*y*(1.-2.*x*x));
        bend.y+=R*fall*(.22*m.x*x+.16*eye.y)*(.38+.62*endRoll);
        bend+=R*fall*.078*v;
        bend+=R*fall*vec2(.36*Y*endRoll+.084*turn*m.y,.16*y*endRoll-.07*turn*m.x);
        bend+=R*fall*(1.-fall)*vec2(.205*Y*(.5-.64*x)+.108*eye.x,.158*X*(.82+.30*y));
        path=mix(path,vec4(bend,p,min(1.,turn+.58*endRoll+.166*abs(x))),slab);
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
        if(power>0. && d<18.6){
            float distancePx=length(ray);
            vec2 axis=ray/max(.0001,distancePx);
            vec2 lateral=vec2(-axis.y,axis.x);
            float skew=dot(a/halfSize,lateral);
            float span=min(3.55,distancePx*.111+.28*slope);
            vec2 offset=(axis+.36*skew*lateral)*span;
            vec3 disp=spectrum(mid,readSharp(q+offset*.91),readSharp(q-offset*1.073));
            float shoulder=1.-smoothstep(.35,18.6,d);
            scene+=disp*power*shoulder*(1.03+.14*turn);
            if(d<9.65){
                float path=min(r*.91,36.)*(.26+slope*slope*(.49+.37*turn));
                vec2 outside=p+(axis+lateral*skew*.18)*path;
                vec2 second=offset*(.56+.69*slope)+lateral*(1.63*slope);
                vec3 env=readLight(outside);
                vec3 mirror=env+power*.81*spectrum(env,readLight(outside-second),readLight(outside+second));
                float delta=abs(dot(env-mid,vec3(.224,.693,.083)));
                float focus=smoothstep(.024,.38,delta);
                float coat=peak((d-1.39)/8.25)*(.146+.32*turn)*focus;
                scene=mix(scene,mirror,coat*power);
                light=power*max(vec3(0.),.48*mirror+.71*(mid+disp)-.41*readSharp(p))
                    *peak((d-2.05)/7.4)*(.25*focus)*(.74+.38*turn);
                finish=power*focus*(.18+.22*turn);
            }
        }
        rgb=mix(scene,vec3(251.,251.,254.)/255.,veil)+light;
        if(d<4.){
            float pixel=1./unit;
            float spec=pow(min(1.,abs(dot(n,lightDir)+along*.28)),7.);
            float contact=(d-1.14)/max(.62*pixel,.76);
            float line=(d-.46)/max(.62*pixel,.46);
            float beam=min(1.,.095+.154*max(0.,-n.y)+.45*spec+finish);
            rgb*=1.-(.05+.087*max(0.,n.y))*exp(-contact*contact);
            rgb=mix(rgb,vec3(1.),.92*exp(-line*line)*beam);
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
            float s=f*f*(1.50-.50*f);
            float c=sqrt(max(0.,1.-s*s));
            float st=s/1.48,ct=sqrt(1.-st*st);
            offset=depth*(.565+.435*c)*(s*ct-c*st)/max(.001,c*ct+s*st);
            float sweep=along*(.82-.28*along*along)+(.20+.28*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(.22-.40*f);
            float stretch=(size.x-size.y)/(size.x+size.y);
            float plate=1.-2.*r/min(size.x,size.y);
            float shoulder=4.*f*(1.-f),diagonal=2.*n.x*n.y;
            float turn=smoothstep(0.,1.,1.38*along*along+diagonal*diagonal);
            float tip=max(0.,stretch*(n.x*n.x-n.y*n.y));
            float fold=turn*(.45+.55*shoulder);
            offset*=1.+shoulder*(.26*turn+.14*tip-.52*plate);
            sweep+=fold*(-.62*along+.36*diagonal*stretch)+.21*tip*shoulder+.34*plate*shoulder*along;
            ray=(n+tangent*sweep)*inversesqrt(1.+sweep*sweep)*offset+a*.13;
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

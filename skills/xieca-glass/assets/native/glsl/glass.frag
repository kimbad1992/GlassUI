#version 300 es
// Xieca Glass 2.0 | use an opaque source from before drawing this pane.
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
    bool pane=role<.5;
    bool selection=role>=.5 && role<1.5;
    bool knob=role>=1.5 && role<2.5;
    bool bubble=pane && max(size.x,size.y)-2.*r<1.;
    float bevel=pane?min(.90*r,43.):min(.80*r,selection?16.:28.);
    float f=clamp(1.-d/max(.5,bevel),0.,1.);
    float s=f*f*(pane?2.32-1.32*f:1.50-.50*f);
    float c=sqrt(max(0.,1.-s*s));
    float st=s/1.48,ct=sqrt(1.-st*st);
    float depth=(knob ? .33:selection?1.82:1.48)*r*100./76.;
    float offset=depth*(.565+.435*c)*(s*ct-c*st)/max(.001,c*ct+s*st);
    vec2 tangent=vec2(-n.y,n.x);
    float along=dot(a/halfSize,tangent);
    float sweep=pane?
      along*(.32-.12*along*along)+(.24+.29*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(-.015-.34*f*f*f)
      :along*(.82-.28*along*along)+(.20+.28*f)*n.x*n.y+(n.y*n.y-n.x*n.x)*(.22-.40*f);
    if(bubble)offset*=.80;
    vec2 ray=(n+tangent*sweep)*inversesqrt(1.+sweep*sweep)*(bubble?-offset:offset);
    if(selection)ray+=a*.13;
    // A shallow aspheric knob holds the axes still and meets the rail tangentially.
    if(knob){
      ray=a*vec2(.18,.32)*peak(len/max(r,.001));
      offset=length(ray);
    }
    vec2 q=p-ray;
    if(!bubble)q=clamp(q,vec2(.5),size-.5);
    float power=contrast>.5?0.:1.-veil*veil;
    float coat=selection||knob?0.:veil;
    float mistAmount=smoothstep(0.,.62,coat);
    vec3 rgb=readSharp(q);
    if(power>0.&&offset>.4&&mistAmount<1.){
      float rangePx=depth*.625+(selection ? .065:knob ? .05:0.)*max(size.x,size.y);
      float spread=pane?min(.021,1./offset):min(.22,3.2/max(.01,rangePx));
      vec2 shift=ray*spread;
      vec2 sides=vec2(readSharp(q-shift).r,readSharp(q+shift).b);
      if(pane)rgb.rb+=clamp(sides-rgb.rb,vec2(-.064),vec2(.064));
      else rgb.rb=mix(rgb.rb,sides,power*.804*peak((d-1.65)/4.1));
    }
    if(mistAmount>0.)rgb=mix(rgb,readSoft(q),mistAmount);
    rgb=mix(rgb,vec3(251.,251.,254.)/255.,coat);
    if(f>0.){
      float line=exp(-d/.52);
      float spec=pow(min(1.,abs(dot(n,vec2(.56,.83))+along*.28)),5.);
      float gleam=clamp(.1+spec*.92+step(.4,-n.y)*.26,0.,1.);
      float inner=exp(-abs(d-1.04)/2.08)*(.038+.057*max(n.y,0.));
      float shine=line*gleam+.099*spec*f*f+.036*(1.-n.y)*f;
      if(selection||knob)shine+=max(n.y,0.)*pow(f,6.)*.21;
      rgb*=1.-line*(1.-gleam)*.37-smoothstep(0.,1.,f*1.65)*.045*(1.-spec)-inner;
      rgb=mix(rgb,vec3(1.),clamp(shine,0.,1.));
      if(pane&&power>0.&&d<11.86){
        vec3 LUMA=vec3(.23,.64,.13);
        vec2 lobe=ray/max(offset,.001)*clamp(r*.39,6.,19.)*(.37+.63*f);
        vec3 mid=readLight(q);
        vec3 nearRay=readLight(q+lobe);
        vec3 farRay=readLight(q-lobe);
        vec2 tangentLobe=vec2(-lobe.y,lobe.x)*.73;
        vec3 leftRay=readLight(q+tangentLobe);
        vec3 rightRay=readLight(q-tangentLobe);
        vec3 front=readLight(p);
        vec3 across=max(abs(leftRay-mid),abs(rightRay-mid));
        vec3 axial=max(abs(nearRay-mid),abs(farRay-mid));
        float side=.68*smoothstep(0.,.20,max(across.r,max(across.g,across.b))-max(axial.r,max(axial.g,axial.b)));
        nearRay=mix(nearRay,leftRay,side);
        farRay=mix(farRay,rightRay,side);
        vec3 low=min(min(front,mid),min(farRay,nearRay));
        vec3 high=max(max(front,mid),max(farRay,nearRay));
        vec3 span=high-low;
        float strength=smoothstep(.006,.138,max(span.r,max(span.g,span.b)));
        float chroma=smoothstep(.04,.26,max(mid.r,max(mid.g,mid.b))-min(mid.r,min(mid.g,mid.b)));
        vec3 split=vec3(farRay.r-mid.r,0.,nearRay.b-mid.b);
        split+=vec3(dot(farRay-mid,LUMA),0.,dot(nearRay-mid,LUMA))*.90;
        vec4 light=vec4(dot(nearRay,LUMA),dot(farRay,LUMA),dot(mid,LUMA),dot(front,LUMA));
        float flux=max(max(light.x,light.y),max(light.z,light.w))-min(min(light.x,light.y),min(light.z,light.w));
        float transmittance=.12+.88*smoothstep(.10,.50,flux/max(.003,max(span.r,max(span.g,span.b))));
        float gain=power*strength*(.16+.84*chroma)*transmittance;
        float band=peak((d-1.97)/3.93);
        vec3 radiance=max(vec3(0.),mid-.46*low);
        vec3 dispersed=clamp(mid+.59*radiance+2.20*split,0.,1.);
        rgb=mix(rgb,max(rgb*.74,dispersed),gain*band*.92);
        float focus=clamp(dot(mid-.5*(nearRay+farRay),LUMA)*4.,0.,1.);
        vec3 ridge=max(mid-.5*(nearRay+farRay),vec3(0.));
        float pool=peak((d-2.12)/9.7);
        vec3 energy=pool*(gain*(.70*max(vec3(0.),mid-front)+1.72*ridge)+chroma*power*focus*.42*mid*transmittance);
        rgb+=(1.-rgb)*energy/(.64+energy);
        rgb=mix(rgb,vec3(1.),gain*peak((d-.68)/1.42)*(.14+.50*focus));
        // 광원과 무관하게 남는 흰 반사도 주변 밝기를 따른다.
        float white=power*spec*(.38+.48*dot(high,LUMA))*(.71+.29*strength);
        rgb=mix(rgb,vec3(1.),white*(.84*peak((d-.80)/1.35)+.16*peak((d-1.32)/6.)));
      }
    }
    outColor=vec4(rgb,coverage);
}

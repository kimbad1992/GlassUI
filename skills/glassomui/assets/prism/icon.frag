float rays(vec2 p,float innerR,float outerR) {
  // Reduce a full rotation to one of eight radial strokes.
  p=abs(p);
  float x=max(p.x,p.y),y=min(p.x,p.y);
  vec2 r=y>.41421356*x?vec2(x+y,x-y)*.70710678:vec2(x,y);
  r.x-=clamp(r.x,innerR,outerR);
  return length(r);
}
float crescent(vec2 p,float r) {
  return max(length(p)-r, r*.861-length(p-vec2(.564,-.577)*r));
}
vec3 icons(vec3 col,vec2 p) {
  vec2 m=(p-vec2(74.3,-.88))*.858;
  vec2 s=(p+vec2(74.3,0.))*.862;
  if(t<.294 && max(abs(m.x),abs(m.y))<18.5){
    float moon=fill(abs(crescent(m,13.9))-1.62);
    col=mix(col,mix(vec3(.075,.12,.20),vec3(.876,.932,1.),smoothstep(.16,.224,t)),.973*moon*(1.-smoothstep(.055,.294,t)));
  }
  if(t>.646 && max(abs(s.x),abs(s.y))<18.5){
    float sun=max(fill(abs(length(s)-6.63)-1.47),fill(rays(s,11.62,14.45)-1.5));
    col=mix(col,vec3(.881,.931,.985),.936*sun*smoothstep(.646,.94,t));
  }

  vec2 q=p-pivot;
  q/=1.16;
  float r=length(q);
  if(r>64.) return col;
  float gather=smoothstep(.176,.412,t);
  float emergence=smoothstep(.566,.729,t);
  float solar=1.-smoothstep(.361,.422,t);
  float ignite=smoothstep(.312,.353,t);
  float total=smoothstep(.377,.439,t)*(1.-smoothstep(.529,.648,t));
  float bulb=10.24+8.60*gather;
  float rad=mix(2.05,1.12,gather);
  float shaft=fill(rays(q,mix(15.42,19.40,gather),mix(19.74,22.42,gather))-rad);
  vec3 hot=vec3(1.,.916,.748);
  vec3 rayColor=mix(vec3(.023,.069,.143),hot,smoothstep(.185,.257,t));
  col=mix(col,rayColor,shaft*solar);
  vec3 disk=mix(vec3(.071,.128,.217),vec3(.01,.048,.102),smoothstep(-11.,12.,q.y+.51*q.x));
  disk+=vec3(.057,.053,.048)*(1.-smoothstep(-2.,-.9,q.y+.5*q.x));
  disk=mix(disk,vec3(.95,.963,.998),smoothstep(.2,.267,t));
  float eclipse=smoothstep(.275,.383,t);
  disk=mix(disk,vec3(.029,.035,.055)+vec3(.034,.029,.025)*
        gauss(length(q-vec2(9.,-5.))/9.),eclipse);
  float rim=r-bulb;
  float flare=gauss((t-.487)/.041);
  float angle=-.51-7.68*(t-.487);
  vec2 d=vec2(cos(angle),sin(angle));
  vec2 z=q-bulb*d;
  float thin=smoothstep(.375,.428,t)*(1.-smoothstep(.545,.634,t));
  float amp=.69+.31*dot(q/max(1.,r),d);
  col+=gold*(.16*total*gauss(rim/9.)+.097*total*gauss(rim/18.)+
    .092*thin*gauss(rim/2.));
  col=mix(col,disk,fill(rim)*(1.-smoothstep(.562,.666,t)));
  float gap=length(q-vec2(10.60,-10.87)*emergence);
  float cut=mix(bulb,16.27,emergence);
  float bright=fill(max(rim,cut-gap))*smoothstep(.552,.604,t);
  float corona=fill(abs(rim+.10)-1.17)*thin;
  vec3 ring=mix(vec3(.92,.645,.359),vec3(1.,.991,.914),amp);
  col+=gold*gauss(rim/2.14)*(.071+.21*amp)*total;
  col=mix(col,ring,corona);
  col+=gold*.065*gauss(rim/5.)*smoothstep(.566,.605,t)*(1.-smoothstep(.605,.722,t));
  col=mix(col,mix(hot,vec3(1.,.991,.976),smoothstep(.566,.683,t)),bright);
  float point=length(z);
  float ax=dot(z,d),ay=dot(z,vec2(-d.y,d.x));
  float flicker=gauss(ax/6.2)*gauss(ay/.52)+gauss(ay/5.7)*gauss(ax/.44);
  float glow=1.1*gauss(point/1.81)+.51*gauss(point/3.78)+.23*gauss(point/8.2)+.113*gauss(point/15.);
  col+=vec3(1.,.837,.559)*(.65*flicker+glow*1.25)*flare;
  return col;
}

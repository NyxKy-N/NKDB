// Premultiplied display-space colour, like the source Canvas gradients.
uniform sampler2D profile, wash;
uniform vec2 size, start, point;
uniform vec3 palette[8];
uniform float t, center, pointer, down, dark, radius, count, halfArc, aa;
varying vec2 coord;
float bell(float x){return exp(-x*x);}
vec4 over(vec4 dst,vec4 src){return src+dst*(1.-src.a);}
vec4 burst(vec4 prev,vec2 p,vec2 pos,float power,float width,float height){
  if(power<.005)return prev;
  float d=length((p-pos)/vec2(width*size.x,height));
  if(d>=1.)return prev;
  vec4 a=vec4(1.,1.-dark*5./255.,1.,1.),b=vec4(palette[0],220./255.);
  vec4 c=vec4(palette[2],170./255.),e=vec4(palette[3],79./255.);
  vec4 color=d<.12?mix(a,b,d/.12):d<.32?mix(b,c,(d-.12)/.2):
    d<.64?mix(c,e,(d-.32)/.32):mix(e,vec4(e.rgb,0.),(d-.64)/.36);
  return vec4(color.rgb*color.a,color.a)*power+prev*(1.-color.a*power);
}
float heightAt(float power){return min(190.,size.y*.23)*(.4+.6*power);}
// Refract the chromatic current only. The browser independently applies
// the matching displacement to live text, controls and editor pixels.
vec4 current(float u,float v){
  if(v<0.||v>1.)return vec4(0.);
  float x=u*2.-1.;
  float ridge=.128*x*x+.031*sin(7.*u+.55)+.014*sin(14.*u-.65)+.042+.36;
  float slope=.512*x+.217*cos(7.*u+.55)+.196*cos(14.*u-.65);
  float h=(v-ridge)/(.085+.045*t);
  vec2 normal=vec2(-slope,1.)*h*bell(h)*.024*smoothstep(.04,.105,t)*(1.-smoothstep(.345,.485,t));
  return texture2D(wash,vec2(u,v)+normal);
}
void main(){
  vec2 uv=vec2(coord.x,1.-coord.y),p=uv*size;
  float rise=1.-pow(1.-t,3.06)-.065*bell((t-.095)/.09)+.031*bell((t-.315)/.11);
  float span=(.42+.20*bell((t-.245)/.145))*(.2+.8*mix(1.,smoothstep(0.,.22,t),center));
  float y=center>.5?.5-.43*smoothstep(0.,.65,t)-.43*span:1.09-1.01*rise-.5*span;
  float alpha=(.92+.04*dark)*smoothstep(0.,.115,t)*(1.-smoothstep(.42,.93,t))*mix(1.,smoothstep(.10,.18,t),center);
  vec4 outColor=current(uv.x,(mix(uv.y,1.-uv.y,down)-y)/span)*alpha;
  if(center>.5)outColor=over(outColor,current(uv.x,(1.-uv.y-y)/span)*alpha*(1.-smoothstep(.32,.57,t)));
  if(pointer>.5&&t<.18){
    float w=.04+(.58+.02*center)*smoothstep(0.,.15+.015*center,t);
    outColor=burst(outColor,p,point,1.-smoothstep(.026,.18,t),w,size.y*w);
  }
  float contact=center>.5?smoothstep(.105,.175,t)*bell((t-.175)/.068):bell((t-.088)/.064);
  float extent=.17+.47*smoothstep(.09*center,.21+.09*center,t);
  outColor=burst(outColor,p,start,contact,extent,heightAt(contact));
  if(center>.5)outColor=burst(outColor,p,size-start,contact,extent,heightAt(contact));
  float impact=.94*bell((t-.77)/.075);
  outColor=burst(outColor,p,size-start,impact,.55-.31*smoothstep(.66,.82,t),heightAt(impact));
  vec2 edge=min(p,size-p);
  if(min(edge.x,edge.y)<145.){
    vec2 k=max(vec2(0.),radius-edge);
    float d=min(edge.x,edge.y);
    float arc=abs(p.x-size.x*.5);
    float straight=size.x*.5-radius;
    float quarter=(halfArc-2.*straight-size.y+2.*radius)*.5;
    // Continue the angular parameter into the halo instead of a hard
    // horizontal / vertical join along the diagonal inside each corner.
    float inside=clamp(d-radius*.78,0.,144.);
    vec2 inset=max(vec2(0.),radius+inside-edge);
    if(min(inset.x,inset.y)>0.){
      arc=straight+quarter*atan(inset.x,inset.y)*.636619772;
    }else if(edge.x<edge.y)arc=straight+quarter+edge.y-radius;
    if(min(k.x,k.y)>0.){
      // x=cos(a)^.72, y=sin(a)^.72
      d=radius-pow(dot(pow(k,vec2(2./.72)),vec2(1.)),.36);
    }
    if(p.y<size.y*.5)arc=halfArc-arc;
    vec4 pair=texture2D(profile,vec2(arc/halfArc,p.x<size.x*.5?.75:.25));
    vec2 unpacker=vec2(256.,1.)/257.;
    float width=dot(pair.rg,unpacker)*144.,core=dot(pair.ba,unpacker)*8.4;
    vec2 grad=size*vec2(1.36,-1.28);
    float s=clamp(dot(p-size*vec2(.16-.68*smoothstep(0.,1.,t),1.14),grad)/dot(grad,grad),0.,1.)*12.;
    vec3 hue=mix(palette[int(mod(floor(s),count))],palette[int(mod(floor(s)+1.,count))],fract(s));
    float haze=0.;
    for(int i=8;i>=1;i--){
      float f=float(i*i)/64.;
      float weight=(3.1+.3*dark)*exp(-3.55*f)*float(2*i-1)/64.;
      float softness=2.+f*width*.16;
      float mask=smoothstep(-softness,softness,width*f-d)*min(width*f,1.);
      haze+=weight*mask*(1.-haze);
    }
    haze+=(1.-haze)*.52*smoothstep(-aa,aa,width*.092-d);
    vec4 rim=vec4(hue,1.)*haze;
    float light=(.54+.27*dark)*smoothstep(-aa,aa,core-d);
    rim=over(rim,vec4(mix(vec3(255.,248.,255.),vec3(242.,237.,255.),dark)/255.,1.)*light);
    outColor=over(outColor,rim*smoothstep(-aa,aa,d)*min(1.,width+core));
  }
  gl_FragColor=outColor;
}

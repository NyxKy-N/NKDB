// Parameterise each half by arc length. Two rows carry opposite phases.
// Pack both 16-bit values explicitly so EXT_color_buffer_float is optional.
uniform float t, origin, center, depth;
uniform vec2 size;
varying vec2 coord;
float bell(float x){return exp(-x*x);}
float body(float x){return smoothstep(-.125,.020,x)*exp(-max(x,0.)*2.5);}
vec2 pack16(float x){
  float v=floor(clamp(x,0.,1.)*65535.+.5);
  return vec2(floor(v/256.),mod(v,256.))/255.;
}
void main(){
  float arc=coord.x;
  float side=coord.y<.5?1.:-1.;
  float delta=abs((side>0.?arc:2.-arc)-origin);
  float s=min(delta,2.-delta);
  float front=(t-.012)/.766+.026*sin(t*8.)-center*.19*(1.-smoothstep(.14,.46,t));
  float a=front-s,b=front+s-1.;
  float mirror=s>.5?center*(1.-smoothstep(.37,.51,t)):0.;
  float launch=mix(1.,smoothstep(.105,.175,t),center);
  float pulse=bell((t-.77)/.075)*bell((1.-s)/.18);
  float crest=max(bell(a/.091),mirror*bell(b/.091));
  float wake=max(bell((a-.18)/.19),mirror*bell((b-.18)/.19));
  // Two secondary ridges spread apart behind the wave and taper at the
  // opposite edge. Keep their support inside the existing wake.
  float drift=.12+.055*smoothstep(.15,.83,t);
  float echo=max(bell((a-drift)/.038),mirror*bell((b-drift)/.038));
  float current=wake*(.075*echo+.035*bell((a-drift-.062)/.055))*sin(3.14159265*s);
  float light=launch*(.72*max(body(a),mirror*body(b))+.76*crest+.32*wake+.44*pulse+current);
  float core=light<.008?0.:min(1.,light*1.55)+launch*(1.15*max(bell(a/.044),mirror*bell(b/.044))+.8*pulse);
  float phase=side*min(.5,min(arc,1.-arc)*(size.x+size.y)/size.x)*sin(3.14159265*s);
  float width=depth*light*(77.+24.*sin(17.*s-13.*t+1.35*sin(10.*s+4.*t)+phase)
    +14.*sin(33.*s-19.*t+sin(8.*s-5.*t)-2.*phase)+12.*wake*sin(44.*s-23.*t));
  gl_FragColor=vec4(pack16(width/144.),pack16(core/3.));
}

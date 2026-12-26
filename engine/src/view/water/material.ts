// SPDX-License-Identifier: MIT
import {reflectionGuard} from '../lighting/receiver'
import {rangeFog} from '../lighting/rangeFog'
import {rainUniforms} from '../precipitation'

export const waterVertex=/* glsl */`
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 surface;
uniform vec3 sunDir;
void main(){
  surface=(modelMatrix*vec4(position,1.)).xyz;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    // Bias along the receiving plane's normal, covering the PCF footprint
    // at grazing sun angles. A light-axis bias leaves parallel shadow bands.
    float radius=directionalLightShadows[0].shadowRadius;
    float stepY=52./directionalLightShadows[0].shadowMapSize.y;
    float lift=max(.016,(radius+1.25)*stepY*sqrt(max(0.,1.-sunDir.y*sunDir.y)));
    vDirectionalShadowCoord[0]=directionalShadowMatrix[0]*vec4(surface+vec3(0.,lift,0.),1.);
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(surface,1.);
}`

// Positions and propagation lengths are all in metres. A reflection
// remains coupled to the reflecting plane even when the viewer looks down.
export const waterFragment=rainUniforms+rangeFog+/* glsl */`
#include <common>
#include <shadowmap_pars_fragment>
varying vec3 surface;
uniform sampler2D waveMap,bedMap,reflectionMap;
uniform vec3 sunDir,lightColor,zenith;
uniform float lightPower,day,cloud,depth,carved;
uniform vec4 bedUV;
uniform vec2 flow;
uniform mat4 reflectionProjection;
uniform float reflectionEnabled;
uniform vec2 reflectionTexel;
uniform vec4 splashes[MAX_WAKES];
uniform int wakeCount;

float shadow(float d){
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if(d<25.){
      DirectionalLightShadow s=directionalLightShadows[0];
      return mix(getShadow(directionalShadowMap[0],s.shadowMapSize,s.shadowIntensity,
        s.shadowBias,s.shadowRadius,vDirectionalShadowCoord[0]),1.,smoothstep(15.,25.,d));
    }
  #endif
  return 1.;
}
vec3 mirrored(vec3 ray,float distanceToEye,float roughness){
  vec3 reflected=mix(skyTint,zenith,sqrt(clamp(ray.y,0.,1.)));
  if(reflectionEnabled<.5)return reflected;
  vec4 project=reflectionProjection*vec4(surface,1.);
  if(project.w<.001)return reflected;
  vec2 uv=project.xy/project.w;
  vec2 edge=min(uv,1.-uv);
  float margin=min(edge.x,edge.y);
  if(margin<=${reflectionGuard})return reflected;
  float coverage=smoothstep(.0,.084,margin)*smoothstep(${reflectionGuard},.028,margin);
  // Project the perturbed ray into the actual mirror camera. The offset
  // must rotate with the viewer, especially when treading water at eye level.
  vec4 tip=reflectionProjection*vec4(surface+ray*max(1.,distanceToEye*1.25),1.);
  vec2 bend=tip.xy/max(.001,tip.w)-uv;
  float closeUp=1.-smoothstep(.45,3.,distanceToEye);
  vec2 offset=clamp(bend,vec2(-.12),vec2(.12))*(.26+.48*closeUp);
  float mip=clamp(.31+roughness*1.85+distanceToEye*.006+1.08*closeUp,.28,3.25);
  vec2 border=reflectionTexel*4.;
  vec3 hit=textureLod(reflectionMap,clamp(uv+offset,border,1.-border),mip).rgb;
  return mix(reflected,hit,coverage);
}
void writeWater(vec3 water,float transmission,float fog){
  gl_FragColor=vec4(mix(water,skyTint,clamp(fog,.0,1.)),1.-transmission*(1.-fog));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
void main(){
  vec3 delta=cameraPosition-surface;
  float d=max(.002,length(delta));
  vec3 eye=delta/d;
  vec2 p=surface.xz;
  float t=weatherTime;
  float weather=.72+.33*cloud+rainfall*.4;
  vec2 wind=vec2(.81,-.31);
  vec2 coord=p-flow*t;
  vec3 longWave=texture2D(waveMap,(coord-wind*t*.61)*.069).rgb-.5;
  vec3 midWave=texture2D(waveMap,(coord-wind*t*.374+longWave.yz*.058)*.234).rgb-.5;
  vec2 waves=longWave.xy*.168+midWave.xy*.131;
  float fine=1.-smoothstep(16.,86.,d);
  vec3 small=texture2D(waveMap,mat2(.65,-.76,.76,.65)*(coord-wind*t*.195)*.718).rgb-.5;
  waves+=small.xy*(.064*fine);
  if(d<4.){
    vec2 uv=(coord-wind*t*.106)*3.63;
    vec3 capillary=texture2D(waveMap,uv+small.rg*.061).rgb-.5;
    vec2 chatter=texture2D(waveMap,mat2(.52,-.85,.85,.52)*uv*2.27+wind*t*.11).xy-.5;
    waves+=(capillary.xy*.087+chatter*.037)*(1.-smoothstep(.24,4.,d));
    small.z+=capillary.z*.33;
  }
  float ripples=0.;
  if(rainfall>0.&&d<20.)ripples=dropsOnWater(p)*(1.-smoothstep(4.,20.,d));
  waves=waves*weather+small.yx*ripples*.38;
  float spray=0.;
  if(wakeCount>0&&d<42.){
    for(int i=0;i<MAX_WAKES;i++){
      if(i>=wakeCount)break;
      vec4 front=splashes[i];
      vec2 offset=p-front.xy;
      float r=length(offset);
      float width=.049+.042*front.z;
      float x=(r-front.z+longWave.z*.059)/width;
      float envelope=max(0.,1.-x*x*.13);
      float height=envelope*envelope*front.w;
      waves+=offset/max(.04,r)*height*.235*x;
      spray+=height*(.21+.77*max(.0,-x))+.32*height*small.z;
    }
  }
  vec3 n=normalize(vec3(waves.x,1.,waves.y));
  vec3 deep=vec3(.013,.083,.091);
  // From below, the moving normal shapes the window into the sky. No
  // reflection, sun glint, shore foam or bottom sample reaches this side.
  if(eye.y<.0){
    float windowLight=smoothstep(.62,.76,-dot(eye,n));
    // The underwater medium handles its own path through the lake.
    float fog=1.-exp(-d*d*veil.x*veil.x);
    writeWater(mix(deep*.9,skyTint*.66,windowLight)*(.19+day*.81),.046+windowLight*.54,fog);
    return;
  }
  float mu=clamp(dot(eye,n),0.,1.);
  float shadowing=shadow(d);
  vec3 ray=reflect(-eye,n);
  float shallow=carved>.5?textureLod(bedMap,(p-bedUV.xy)*bedUV.zw,0.).r*6.375:depth;
  float shelf=exp(-max(.0,shallow+longWave.z*.062)*1.4);
  float edge=1.-smoothstep(.04,.25,shallow+midWave.z*.25);
  vec3 mud=vec3(.135,.206,.161);
  vec3 diffuse=mix(deep,mud,shelf);
  float light=.13+day*(.42+.68*shadowing*(1.-cloud*.54));
  diffuse*=mix(vec3(.53,.75,1.35),lightColor,.64+.36*day)*light;
  float roughness=.09+.16*cloud+.16*rainfall+min(.29,spray);
  vec3 sky=mirrored(ray,d,roughness);
  float fresnel=mix(.059,.155,smoothstep(.0,3.7,d))+.811*pow(1.-mu,4.);
  vec3 water=mix(diffuse,sky*vec3(.83,.938,.919),fresnel);
  float alignment=max(0.,dot(sunDir,ray));
  float glint=pow(alignment,680.)*.27+2.1*pow(alignment,2440.);
  water+=lightColor*glint*lightPower*shadowing*(1.-cloud*.96);
  float streak=smoothstep(.015,.46,small.z+midWave.z+.28);
  float foam=clamp(spray*(.086+.41*streak)+ripples*.35+edge*.12*streak,.0,.54);
  water=mix(water,mix(vec3(.016,.039,.053),vec3(.78,.873,.847),day)*(.58+.42*shadowing),foam);
  // Transmission fades with the optical path. The actor and real objects
  // below the surface remain visible through shallow water.
  float transmission=(.10+.446*shelf)*smoothstep(.01,.46,mu)*(1.-fresnel)*(1.-foam);
  writeWater(water,transmission,rangeFog(d));
}`

export const dropsVertex=/* glsl */`
attribute vec2 droplet;
varying float opacity;
uniform float heightPx;
void main(){
  vec4 view=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*view;
  float radius=droplet.x*projectionMatrix[1][1]*heightPx/max(.005,-view.z);
  gl_PointSize=clamp(radius,1.2,20.);
  opacity=droplet.y*min(1.,radius);
}`
export const dropsFragment=/* glsl */`
varying float opacity;
uniform vec3 skyTint;
void main(){
  vec2 uv=gl_PointCoord-.5;
  float t=length(uv);
  float a=1.-smoothstep(.24,.5,t);
  gl_FragColor=vec4(skyTint*(1.16+smoothstep(.12,.28,t)*.7),a*opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export const bedFragment=/* glsl */`
varying vec3 surface;
uniform float day,weatherTime;
uniform sampler2D waveMap;
void main(){
  vec2 p=surface.xz;
  vec4 wave=texture2D(waveMap,p*.147+vec2(.025,-.013)*weatherTime);
  float grains=texture2D(waveMap,p*.61).a;
  vec3 silt=mix(vec3(.047,.081,.063),vec3(.13,.154,.101),wave.b);
  silt+=.032*grains;
  float sparkle=pow(1.-abs(2.*wave.b-1.),18.);
  gl_FragColor=vec4((silt+sparkle*.04)*(.14+day*.86),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

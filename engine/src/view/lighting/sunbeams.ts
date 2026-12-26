// SPDX-License-Identifier: MIT
// Single scattering inside the directional light's real shadow volume.
// Integrate in metres along the view ray. No light sprites, history or
// screen-space sun position are required when the sun is out of frame.
import * as T from 'three'
import type {Sky} from '../sky'

export function beamStrength(elevation:number,cloud:number,shelter:number,haze:number){
  const step=T.MathUtils.smoothstep
  const morning=1-step(elevation,.25,.82)
  const moisture=step(haze,.0044,.026)
  const visibility=step(elevation,.036,.19)*(1-step(cloud,.16,.92))
  // In clean air the sun still catches a low canopy, but should not
  // put a milky veil back over noon shadows. Preserve dense mist.
  const scattering=T.MathUtils.lerp(.38+.22*morning,1,step(haze,.0016,.00424))
  const gain=visibility*(1-step(shelter,.16,.97))*(.36+.64*morning)*(1+.68*moisture)*scattering
  // Ease out the entire volume when it contributes less than a faint
  // glint. A zero gain skips the shadow march and the four composite taps.
  return gain*step(gain,.012,.034)
}

export class Air{
  readonly uniforms={
    rayVolume:{value:new T.Matrix4()},raySun:{value:new T.Vector3()},
    rayShadow:{value:null as T.DepthTexture|null},rayTint:{value:new T.Color()},rayGain:{value:0}
  }
  bind(camera:T.PerspectiveCamera,sky?:Sky){
    const u=this.uniforms
    const depth=sky?.sun.shadow.map?.depthTexture
    u.rayGain.value=0
    u.rayShadow.value=null
    if(!sky||!depth||depth.compareFunction!==T.LessEqualCompare||!sky.sun.castShadow)return
    const q=sky.solarDirection
    const gain=beamStrength(q.y,sky.overcast,sky.shelter,sky.outdoorFog)
    if(gain<.0001)return
    u.rayShadow.value=depth
    u.rayVolume.value.multiplyMatrices(sky.sun.shadow.matrix,camera.matrixWorld)
    u.raySun.value.copy(q).transformDirection(camera.matrixWorldInverse)
    u.rayTint.value.copy(sky.sun.color)
    u.rayGain.value=gain
  }
}
export const scatter=/*glsl*/`
layout(location=1) out highp vec2 sunPool;
uniform highp sampler2DShadow rayShadow;
uniform mat4 rayVolume;
uniform vec3 raySun;
uniform float rayGain;

vec2 integrateAir(vec2 uv){
  if(rayGain<.0001)return vec2(0.);
  vec3 path=screenRay(uv);
  float scale=length(path);
  vec3 direction=path/scale;
  float distanceToEnd=min(26.,linearZ(uv)*scale);
  if(distanceToEnd<.25)return vec2(0.,distanceToEnd);
  float f=max(dot(direction,raySun),0.);
  float phase=.088+.29*f*f+.52*pow(f,8.)+.62*pow(f,42.);
  // Spend the long march only on rays that see significant forward
  // scattering. Hold a stable tap count across depth discontinuities.
  float count=phase*rayGain>.13?24.:12.;
  float dt=distanceToEnd/count;
  vec3 stepVector=mat3(rayVolume)*direction*dt;
  float jitter=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583718))));
  vec3 probe=rayVolume[3].xyz+stepVector*jitter;
  float integral=0.;
  for(int i=0;i<24;i++){
    if(float(i)>=count)break;
    float t=(float(i)+jitter)*dt;
    float taper=1.-smoothstep(18.,25.3,t);
    float lit=texture(rayShadow,vec3(probe.xy,probe.z-.000065));
    integral+=lit*taper*(1.-.013*t);
    probe+=stepVector;
  }
  return vec2(phase*dt*integral*.0102,distanceToEnd);
}`

export const airFinish=/*glsl*/`
uniform sampler2D rayLight;
uniform vec3 rayTint;
uniform float rayGain;
uniform vec2 rayStep;
vec3 lightAir(vec3 scene,float depth,vec2 uv){
  if(rayGain<.0001||depth<.19)return scene;
  float distanceToEnd=min(26.,depth*length(screenRay(uv)));
  vec2 base=(floor(uv/rayStep-.5)+.5)*rayStep;
  vec2 f=(uv-base)/rayStep;
  float light=0.,total=.001;
  // Keep foreground silhouettes in front of the lit air, even when one
  // tap lands on the sky. Do not wash out short, bright metallic edges.
  for(int i=0;i<2;i++)for(int j=0;j<2;j++){
    vec2 pos=vec2(float(i),float(j));
    vec2 tile=texture2D(rayLight,base+pos*rayStep).rg;
    float delta=abs(distanceToEnd-tile.g)/(.22+distanceToEnd*.105);
    vec2 w=1.-abs(f-pos);
    float weight=w.x*w.y/(1.+delta*delta);
    light+=tile.r*min(1.,distanceToEnd/max(.01,tile.g))*weight;
    total+=weight;
  }
  float glow=rayGain*light/total;
  return scene+glow*rayTint/(1.+.64*scene);
}`

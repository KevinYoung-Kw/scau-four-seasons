// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {FieldArt} from './air'
import {bayVertex} from '../../src/view/skylineBays'
import {expandAsset} from './compressed'

declare const __OUTING_SKYLINE__:string
type Graphics=ExtraHost['gfx']
let cached:Promise<Uint8Array>|undefined
export function loadSkyline(){
  cached??=expandAsset(__OUTING_SKYLINE__).then(b=>new Uint8Array(b),()=>new Uint8Array())
  return cached
}

// World-space coordinates and source colours from spatial pages. All facets
// share one draw call. Only signed window bays receive a window pattern.
export function shell(T:Graphics,art:FieldArt,raw:Uint8Array){
  const count=raw.length/28
  const coords=new Float32Array(9*count),inks=new Float32Array(12*count),bays=new Float32Array(3*count)
  const word=(i:number,j:number)=>raw[j*count+i]|raw[(j+1)*count+i]<<8
  const origin=new Int16Array(3)
  for(let i=0;i<count;i++){
    for(let j=0;j<9;j++){
      const n=(word(i,2*j)+origin[j%3])<<16>>16
      if(j<3)origin[j]=n
      coords[i*9+j]=n/(j%3===1?100:20)
    }
    for(let j=0;j<3;j++){
      bays[i*3+j]=word(i,22+j*2)
      const k=i*12+j*4
      for(let c=0;c<3;c++)inks[k+c]=raw[(18+c)*count+i]/255
      inks[k+3]=raw[21*count+i]
    }
  }
  const geometry=art.keep(new T.BufferGeometry())
  geometry.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  geometry.setAttribute('paint',new T.Float32BufferAttribute(inks,4))
  geometry.setAttribute('paneCorner',new T.Float32BufferAttribute(bays,1))
  return geometry
}

export const shellVertex=/* glsl */`
  attribute vec4 paint;
  attribute float paneCorner;
  varying vec4 ink;
  varying vec3 panel,point;
  void main(){
    point=position;ink=paint;panel=vec3(0.);
    if(paneCorner>0.){
      ${bayVertex}
    }
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`
export const shellFragment=/* glsl */`
  varying vec4 ink;
  varying vec3 panel,point;
  uniform sampler2D base,tile;
  uniform float detail;
  uniform vec4 bounds,localBounds;
  uniform vec3 sun,haze;
  uniform float day,blend;
  void main(){
    vec3 ray=point-cameraPosition;
    float d=length(ray);
    vec2 at=(point.xz-bounds.xy)*bounds.zw;
    float edge=min(min(at.x,at.y),min(1.-at.x,1.-at.y));
    float fade=blend*smoothstep(0.,.034,edge)*(1.-smoothstep(750.,1200.,d));
    fade*=smoothstep(48.,160.,d+blend*blend*120.);
    if(fade<.012)discard;
    vec3 n=normalize(cross(dFdx(point),dFdy(point)));
    vec3 c=ink.rgb;
    if(n.y>.58){
      // Keep authored roof ridges and air conditioning silhouettes in the
      // shared relief plate instead of painting large uniform roof slabs.
      vec3 roof=texture2D(base,at).rgb;
      vec2 st=(point.xz-localBounds.xy)*localBounds.zw;
      vec2 margin=min(st,1.-st)/localBounds.zw;
      float local=detail*smoothstep(8.,31.,min(margin.x,margin.y));
      if(local>0.)roof=mix(roof,texture2D(tile,st).rgb,local);
      c=mix(c,roof,.78);
    }
    if(ink.w==6.)c=mix(c,vec3(.26,.43,.51),.47);
    if(panel.z<0.){
      vec2 q=abs(fract(panel.xy)-vec2(.5,.53));
      vec2 soften=clamp(fwidth(panel.xy)*.46,vec2(.01),vec2(.35));
      vec2 glass=1.-smoothstep(vec2(.285,.28)-soften,vec2(.285,.28)+soften,q);
      float height=mod(-panel.z,8.);
      float cover=step(.0,panel.y)*step(panel.y,height)*glass.x*glass.y;
      c=mix(c,vec3(.29,.37,.4),cover*.83);
    }
    vec3 light=mix(vec3(.51,.57,.65),vec3(.86,.9,.93),max(0.,n.y));
    light+=max(0.,dot(n,sun))*vec3(.33,.29,.25);
    c=pow(c,vec3(2.03))*mix(vec3(.13,.18,.24),light,day);
    c=mix(c,haze*vec3(.82,.93,1.),.058+.88*smoothstep(210.,1240.,d));
    gl_FragColor=vec4(c,fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

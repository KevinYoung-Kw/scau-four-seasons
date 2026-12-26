// SPDX-License-Identifier: MIT
// A moving field of sky exposure and one draw call. A query is
// read-only. Rain never streams a collision tile or wakes a physics body.
import * as T from 'three'
import {inBox} from '../kernel/math'
import {HZ} from '../kernel/protocol'
import type {World} from '../kernel/world'
import type {Vec} from '../content/schema'

const N=32,half=N/2
const key=(x:number,z:number)=>(z&(N-1))*N+(x&(N-1))
const column=(i:number)=>i%N-half,row=(i:number)=>Math.floor(i/N)-half
const radiusSquared=(i:number)=>column(i)**2+row(i)**2
// Squared distances are small integers. A stable counting sort retains
// row-major ties while building the centre-first sequence just once.
function centreFirst(){
  const cells=new Uint16Array(N*N),ends=new Uint16Array(2*half*half+1)
  for(let i=0;i<cells.length;i++)ends[radiusSquared(i)]++
  for(let i=1;i<ends.length;i++)ends[i]+=ends[i-1]
  for(let i=cells.length-1;i>=0;i--)cells[--ends[radiusSquared(i)]]=i
  return cells
}
const order=centreFirst()
// A one-cell move introduces one strip, or two sharing a corner.
const edge=(n:number)=>n===-half||n===half-1
const border=order.filter(i=>edge(column(i))||edge(row(i)))
const strips=Array.from({length:9},(_,j)=>{
  const dx=j%3-1,dz=Math.floor(j/3)-1
  return border.filter(i=>{
    const x=column(i)+dx,z=row(i)+dz
    return x< -half||x>=half||z< -half||z>=half
  })
})

// Terrain shaders sample the same field as the drops. Outside the small
// moving tile, only exposed surface materials are eligible for wetness.
export const rainUniforms=/*glsl*/`
uniform sampler2D exposureMap;
uniform vec2 rainOrigin;
uniform vec3 skyTint;
uniform float rainfall,wetness,weatherTime;
vec2 openSky(vec2 p){
  vec2 uv=(floor(p)+.5)/32.;
  return texture2D(exposureMap,fract(uv)).rg;
}
float wetGround(vec2 p){
  if(wetness<.001)return 0.;
  float edge=max(abs(p.x-rainOrigin.x),abs(p.y-rainOrigin.y));
  float mask=mix(max(0.,openSky(p).x),1.,smoothstep(12.,16.,edge));
  return mask*wetness;
}
float dropsOnWater(vec2 p){
  vec2 cell=floor(p*2.);
  float seed=fract(52.982*fract(dot(cell,vec2(.06711056,.00583718))));
  vec2 delta=fract(2.*p)-.28-.44*fract(vec2(seed,seed*13.61));
  float age=fract(weatherTime*1.34+seed*4.);
  float rim=1.-smoothstep(.009,.032,abs(length(delta)-age*.25));
  return rim*(1.-age)*step(seed,.61)*rainfall;
}
`

const streaks=rainUniforms+/*glsl*/`
attribute vec2 tip;
varying float fade;
void main(){
  float t=mod(weatherTime,512.);
  // Wrap a moving 32 m lattice, not camera-relative screen streaks.
  float mass=tip.y;
  vec2 drift=vec2(.81,-.31)*t+vec2(.23,.08)*sin(t*.72+position.x*.35);
  vec2 xz=rainOrigin+mod(position.xz+drift-rainOrigin+16.,32.)-16.;
  vec2 cell=openSky(xz);
  float height=mod(position.y-t*(9.7+2.8*mass),13.);
  float len=tip.x*(.13+.17*mass);
  vec3 wp=vec3(xz.x-.071*len,cell.y+height+len,xz.y+.027*len);
  float radius=length(wp.xz-cameraPosition.xz);
  fade=rainfall*max(0.,cell.x)*(.3+.7*mass)*(.84-.55*tip.x);
  fade*=smoothstep(.4,2.,radius)*(1.-smoothstep(9.,15.,radius));
  fade*=smoothstep(.0,.18,height)*(1.-smoothstep(10.,13.,height));
  gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}`
const rainFragment=/*glsl*/`
uniform vec3 skyTint;
varying float fade;
void main(){
  gl_FragColor=vec4(mix(skyTint,vec3(.75,.87,1.),.45),fade*.50);
  #include <colorspace_fragment>
}`

export class Precipitation{
  // Each cell stores direct exposure and the nearest supporting floor.
  // Negative exposure is a cold slot, intentionally dry until inspected.
  private readonly cells=new Float32Array(N*N*2).fill(-1)
  private readonly texture=new T.DataTexture(this.cells,N,N,T.RGFormat,T.FloatType)
  readonly uniforms={
    exposureMap:{value:this.texture},rainOrigin:{value:new T.Vector2()},skyTint:{value:new T.Color()},
    rainfall:{value:0},wetness:{value:0},weatherTime:{value:0}
  }
  private readonly rain:T.LineSegments<T.BufferGeometry,T.ShaderMaterial>
  private readonly indoors:World['zones']
  private readonly sight=new T.Vector3()
  private readonly foot:Vec=[0,0,0]
  private readonly queue=new Uint16Array(N*N)
  private cursor=0
  private count=0
  private x=Infinity
  private z=Infinity
  private y=Infinity
  private queries=0
  constructor(scene:T.Scene,private readonly w:World,private readonly compact:boolean){
    this.indoors=w.zones.filter(z=>z.tags?.includes('interior'))
    this.texture.needsUpdate=true
    const n=compact?2304:5376,position=new Float32Array(n*6),tip=new Float32Array(n*4)
    let state=8477
    const random=()=>((state=Math.imul(state,1664525)+1013904223)>>>0)/4294967296
    for(let i=0;i<n;i++){
      const x=random()*N,z=random()*N,y=random()*13,m=random(),a=6*i,b=4*i
      position[a]=position[a+3]=x
      position[a+1]=position[a+4]=y
      position[a+2]=position[a+5]=z
      tip[b+1]=tip[b+3]=m
      tip[b+2]=1
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(position,3))
    g.setAttribute('tip',new T.BufferAttribute(tip,2))
    const mat=new T.ShaderMaterial({uniforms:this.uniforms,transparent:true,depthWrite:false,
      vertexShader:streaks,fragmentShader:rainFragment})
    this.rain=new T.LineSegments(g,mat)
    this.rain.userData.reflect=false
    this.rain.frustumCulled=false;this.rain.visible=false
    this.rain.name='雨 · 近场';this.rain.renderOrder=16
    scene.add(this.rain)
  }
  // Shelter stops rain even on an open porch. Only an enclosed room
  // shortens the fog path for ordinary Three materials. Sample a short
  // distance into the view: a chase camera can lag outside the doorway
  // while looking into a hall, or face the street from just inside it.
  enclosure(eye:T.Vector3,view?:T.Quaternion){
    if(!this.indoors.length)return 0
    const {x,y,z}=view?this.sight.set(0,0,-3.3).applyQuaternion(view).add(eye):eye
    let weight=0
    for(const zone of this.indoors){
      const [cx,cy,cz]=zone.p,[w,h,d]=zone.zone!.size
      const depth=Math.min(w*.5-Math.abs(x-cx),d*.5-Math.abs(z-cz),2*(h*.5-Math.abs(y-cy)))
      weight=Math.max(weight,T.MathUtils.smoothstep(depth,0,Math.min(4,w*.35,d*.35,h*.55)))
    }
    return weight
  }
  private interior(foot:Vec){
    for(const zone of this.indoors)if(inBox(foot,zone.p,zone.zone!.size))return true
    return false
  }
  private schedule(ax:number,az:number,reset:boolean,limit:number){
    const dx=ax-this.x,dz=az-this.z
    if(reset||Math.abs(dx)>=N||Math.abs(dz)>=N){
      // A new floor or a non-overlapping tile has no reusable samples.
      this.queue.set(order)
      this.count=order.length
      for(let i=0;i<this.cells.length;i+=2)this.cells[i]=-1
    }else if(this.cursor===this.count&&Math.abs(dx)<=1&&Math.abs(dz)<=1){
      // At most 63 cells, so even the compact budget finishes this frame.
      const strip=strips[(dz+1)*3+dx+1]
      this.queue.set(strip)
      this.count=strip.length
    }else{
      // Retain overlapping cells, including a fill interrupted by a move.
      this.count=0
      for(let j=0;j<order.length;j++){
        const cell=order[j],u=ax+column(cell),v=az+row(cell),i=key(u,v)*2
        if(u>=this.x-half&&u<this.x+half&&v>=this.z-half&&v<this.z+half&&this.cells[i]>=0)continue
        if(this.count>=limit)this.cells[i]=-1
        this.queue[this.count++]=cell
      }
    }
    this.cursor=0
    this.x=ax;this.z=az
    this.uniforms.rainOrigin.value.set(ax,az)
  }
  private updateGrid([x,y,z]:Vec){
    const ax=Math.floor(x),az=Math.floor(z),reset=Math.abs(y-this.y)>=1.5,limit=this.compact?88:150
    if(reset||ax!==this.x||az!==this.z){
      if(reset)this.y=y
      this.schedule(ax,az,reset,limit)
    }else if(this.cursor===this.count)return
    // Stationary frames consume queued offsets, sampling at the current
    // height. Never cache support or roof results beyond the moving tile.
    const c=this.cells,p=this.w.physics,foot=this.foot,end=Math.min(this.count,this.cursor+limit)
    this.queries=end-this.cursor
    for(;this.cursor<end;this.cursor++){
      const cell=this.queue[this.cursor],u=ax+column(cell),v=az+row(cell),i=key(u,v)*2
      foot[0]=u+.5;foot[1]=y;foot[2]=v+.5
      const floor=p.support(foot,1.36,6)
      foot[1]=floor?.y??(p.stream?.data.height(foot[0],foot[2])??y)
      c[i]=this.interior(foot)||p.roof(foot)?0:1
      c[i+1]=foot[1]
    }
    this.texture.needsUpdate=true
  }
  update(color:T.Color){
    const {weather,tick,actor}=this.w.state,u=this.uniforms
    this.queries=0
    u.skyTint.value.copy(color)
    u.weatherTime.value=tick/HZ;u.wetness.value=weather.wet;u.rainfall.value=weather.rain
    this.rain.visible=weather.rain>.001
    if(this.rain.visible||weather.wet>.001)this.updateGrid(actor.p)
  }
  // Dry frames suspend a partial fill. A later shower may begin in place.
  get pending(){return this.rain.visible||this.uniforms.wetness.value>.001?this.count-this.cursor:0}
  get metrics(){
    const p=this.w.actor.p,i=key(Math.floor(p[0]),Math.floor(p[2]))
    return {rain:this.rain.visible,coverageQueries:this.queries,pending:this.pending,
      sky:this.cells[i*2],level:this.cells[i*2+1],wet:this.uniforms.wetness.value}
  }
}

// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Sky} from './sky'
import {visibleSpan,type FlightPath} from './flightPath'

export function plateHeader(raw:ArrayBuffer){
  const n=new DataView(raw).getUint32(0,true)
  if(!n||n>4096||n+4>=raw.byteLength)throw Error('Aerial header')
  const b=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,n)))
  const size=(x:number,max:number)=>Number.isSafeInteger(x)&&x>0&&x<=max
  if(b?.schema!==1||!['image/webp','image/png'].includes(b.mime)||
    !Array.isArray(b.box)||b.box.length!==4||!b.box.every(Number.isFinite)||b.box[2]<=b.box[0]||b.box[3]<=b.box[1]||
    !size(b.width,8192)||!size(b.height,8192)||b.width*b.height>2**24||
    !size(b.albedo,2**24)||!size(b.heightBytes,2**24)||4+n+b.albedo+b.heightBytes!==raw.byteLength)
    throw Error('Aerial payload')
  if(b.step!==undefined&&b.step!==2&&b.step!==4)throw Error('Aerial depth step')
  return {step:Number(b.step??2),box:b.box as number[],mime:b.mime as string,width:Number(b.width),height:Number(b.height),start:4+n,split:4+n+b.albedo}
}

// Render a ground-space grid in metres. UV 0,0 is the NW corner.
// Perspective relief is bounded at low altitude so a tall roof next to
// a low camera cannot expose the reverse side of the grid.
const common=`
uniform vec4 bounds;
uniform vec2 heading;
uniform vec3 eye;
uniform float span,aspect;
uniform sampler2D relief,localHeight;
uniform vec4 localBounds;
uniform float detailMix;
vec2 localAt(vec2 p){return (p-localBounds.xy)*localBounds.zw;}
float coverage(vec2 st){
  vec2 edge=min(st,1.-st)/localBounds.zw;
  return detailMix*smoothstep(1.,25.,min(edge.x,edge.y));
}
varying vec2 at,world,screen;
float altitude(vec2 st){
  float h=texture2D(relief,st).r;
  if(detailMix>.001){
    vec2 hi=localAt(bounds.xy+st/bounds.zw);
    h=mix(h,texture2D(localHeight,hi).r,coverage(hi));
  }
  return h*(255./1.62)-40.;
}
`
const vertexShader=common+`
void main(){
  vec2 offset=position.xy*vec2(aspect,1.)*.76*span;
  world=eye.xz+mat2(heading,heading.y,-heading.x)*offset;
  at=(world-bounds.xy)*bounds.zw;
  float h=altitude(at);
  float divisor=clamp(1.-(h-eye.y)*.42/span,.74,1.29);
  screen=position.xy*1.52/divisor;
  gl_Position=vec4(position.xy*1.52,clamp((eye.y-h)*.005,-.55,.55)*divisor,divisor);
}`

const fragmentShader=common+`
uniform sampler2D colour,localColour;
uniform vec3 sun,haze;
uniform float amount,day,storm,clock,resolve,curtain;
float hash21(vec2 p){
  vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yzx+19.19);
  return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),
             mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.)),f.x),f.y);
}
float cloud(vec2 p){
  mat2 m=mat2(1.62,1.18,-1.18,1.62);
  return noise(p)*.56+noise(m*p)*.28+noise(m*m*p)*.16;
}
void main(){
  vec2 b=min(at,1.-at)/bounds.zw;
  float inside=smoothstep(8.,170.,min(b.x,b.y)+102.*(noise(world/98.)-.5));
  float distant=smoothstep(40.,880.,span);
  vec2 air=(world+vec2(clock*9.,clock*3.)+screen*span*.08)/260.;
  float vapour=cloud(air);
  vec3 sky=mix(haze*(.78+.14*screen.y),vec3(1.,.985,.95)*(.22+.78*day),.12+.64*vapour);
  vec3 base=texture2D(colour,at).rgb;
  if(detailMix>.001){
    vec2 hi=localAt(world);
    base=mix(base,texture2D(localColour,hi).rgb,coverage(hi));
  }
  float surface=altitude(at);
  float shadow=0.;
  for(int i=1;i<=7;i++){
    float d=float(i*i)*.76;
    float h=altitude(at+sun.xz*d*bounds.zw);
    shadow=max(shadow,smoothstep(.25,1.25+d*.12,h-surface-max(.16,sun.y)*d));
  }
  float noon=smoothstep(.02,.55,sun.y);
  vec3 light=mix(vec3(1.09,.84,.66),vec3(1.045,1.018,.98),max(noon,storm));
  base*=mix(vec3(.155,.207,.31),light*(1.-storm*.21),day);
  base*=1.-shadow*(.36-.235*storm)*day;
  // Small warm highlights along pale roof edges become visible at dusk.
  float line=smoothstep(1.,4.,surface-altitude(at+vec2(0.,2.6)*bounds.zw));
  base+=vec3(1.,.69,.33)*line*(1.-day)*(.07+.46*smoothstep(.38,.89,noise(world*.23)));
  float mist=.014+distant*(.14+.16*storm)+(.34+.34*storm)*smoothstep(.51,.82,vapour)*distant;
  float clear=inside*resolve*(1.-mist)*(1.-curtain);
  vec3 result=mix(sky,base,clear);
  result*=1.-.085*smoothstep(.38,1.62,length(screen));
  gl_FragColor=vec4(result,amount);
}`

export type Sector={box:number[];path:string}
export type TileRead=(key:string,signal?:AbortSignal)=>Promise<ArrayBuffer>
type Loading={controller:AbortController;fade:number;image?:{
  colour:T.Texture;relief:T.Texture;bounds:T.Vector4;pixels:number;dispose:()=>void
}}
export function nearestSector(rows:Iterable<Sector>,p:number[]){
  let best:Sector|undefined,max=3
  for(const tile of rows){
    const [x,z,X,Z]=tile.box,gap=Math.min(p[0]-x,p[2]-z,X-p[0],Z-p[2])
    if(gap>max){max=gap;best=tile}
  }
  return best
}
export class FlightPlate{
  private scene=new T.Scene()
  private camera=new T.Camera()
  private uniforms={
    eye:{value:new T.Vector3()},heading:{value:new T.Vector2(1,0)},bounds:{value:new T.Vector4(-1,-1,.5,.5)},
    sun:{value:new T.Vector3()},haze:{value:new T.Color()},span:{value:60},aspect:{value:1},
    day:{value:1},storm:{value:0},amount:{value:0},clock:{value:0},resolve:{value:0},curtain:{value:0},
    detailMix:{value:0},localBounds:{value:new T.Vector4(0,0,1,1)},
    localColour:{value:null as T.Texture|null},localHeight:{value:null as T.Texture|null},
    colour:{value:null as T.Texture|null},relief:{value:null as T.Texture|null}
  }
  private box?:number[]
  private status:'cold'|'loading'|'ready'|'failed'='cold'
  private task?:Promise<void>
  private decoded=0
  private entries=new Map<Sector,Loading>()
  private requested=0
  private unavailable=0
  constructor(private atlas:string,private sectors:Sector[],private read:TileRead,private compact:boolean,private renderer:T.WebGLRenderer){
    const material=new T.ShaderMaterial({uniforms:this.uniforms,vertexShader,fragmentShader,transparent:true,
      side:T.DoubleSide,forceSinglePass:true,toneMapped:false})
    const mesh=new T.Mesh(new T.PlaneGeometry(2,2,compact?192:328,compact?116:202),material)
    mesh.frustumCulled=false
    this.scene.add(mesh)
  }
  /** Borrow the resident campus atlas without changing its sampler or
   * taking ownership of the decoded bitmaps. */
  get overview(){
    const {colour,relief}=this.uniforms
    if(this.box&&colour.value&&relief.value)
      return {bounds:this.box,colour:colour.value,relief:relief.value}
  }
  /** A borrowed local pair is valid for the current selection only. */
  detailAt(p:number[]){
    const tile=nearestSector(this.entries.keys(),p)
    const image=tile&&this.entries.get(tile)?.image
    if(image)return {bounds:image.bounds,colour:image.colour,relief:image.relief}
  }
  get metrics(){
    const live=[...this.entries.values()].flatMap(e=>e.image?[e.image.pixels]:[])
    return {plate:this.status,decoded:live.reduce((a,b)=>a+b,this.decoded),tiles:live.length,
      sectorRequests:this.requested,failedTiles:this.unavailable,detail:this.uniforms.detailMix.value,span:this.uniforms.span.value}
  }
  warm(){
    if(!this.task){
      this.status='loading'
      // Prepare the GPU while the map or the regular sky is still visible.
      // Decoding alone leaves two image uploads and a shader link for
      // the first blended frame. Both are visible stutters on mobile.
      const program=this.renderer.compileAsync(this.scene,this.camera).catch(()=>undefined)
      this.task=Promise.all([this.decode(this.atlas),program]).then(([image])=>{
        this.uniforms.colour.value=image.colour;this.uniforms.relief.value=image.relief
        this.decoded=image.pixels;this.box=image.box;this.uniforms.bounds.value.copy(image.bounds)
        this.uniforms.resolve.value=1
        this.status='ready'
      },()=>{this.status='failed'})
    }
    return this.task
  }
  // Hold at most the two endpoints, even after a long tour. Source and
  // destination may share one physical tile. Cancel abandoned web reads.
  select(from:number[],to?:number[]){
    const first=nearestSector(this.sectors,from),last=to?nearestSector(this.sectors,to):undefined
    const use=new Set([first,last])
    for(const [tile,entry] of this.entries)if(!use.has(tile)){
      if(!to&&this.entries.size<2)continue
      entry.controller.abort()
      entry.image?.dispose()
      this.entries.delete(tile)
    }
    for(const tile of use)if(tile&&!this.entries.has(tile)){
      const entry:Loading={controller:new AbortController(),fade:0}
      this.entries.set(tile,entry)
      this.requested++
      this.decode(tile.path,entry.controller.signal,tile.box).then(image=>{
        if(entry.controller.signal.aborted){image.dispose();return}
        entry.image=image
      },()=>{
        if(!entry.controller.signal.aborted){this.unavailable++;this.entries.delete(tile)}
      })
    }
  }
  private async decode(key:string,signal?:AbortSignal,expected?:number[]){
    const data=await this.read(key,signal),m=plateHeader(data)
    if(expected&&!expected.every((x,i)=>x===m.box[i]))throw Error('Aerial coordinates')
    const limit=Math.min(this.renderer.capabilities.maxTextureSize,this.compact?2048:4096)
    const factor=Math.max(1,Math.max(m.width,m.height)/limit)
    const images=await Promise.allSettled([m.start,m.split].map(async (start,i)=>{
      const blob=new Blob([data.slice(start,i?undefined:m.split)],{type:i?'image/png':m.mime})
      const scale=factor*(i?m.step:1),width=Math.floor(m.width/scale),height=Math.floor(m.height/scale)
      const image=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none',
        ...(factor>1?{resizeWidth:width,resizeHeight:height,resizeQuality:'high'}:{})})
      if(image.width!==width||image.height!==height){image.close();throw Error('Aerial size')}
      return image
    }))
    const [a,b]=images
    if(a.status!=='fulfilled'||b.status!=='fulfilled'||signal?.aborted){
      for(const r of images)if(r.status==='fulfilled')r.value.close()
      throw Error('Aerial decode')
    }
    const [x,z,X,Z]=m.box
    const colour=new T.Texture(a.value),relief=new T.Texture(b.value)
    const dispose=()=>{colour.dispose();relief.dispose();a.value.close();b.value.close()}
    try{
      for(const t of [colour,relief]){
        t.flipY=false;t.needsUpdate=true
        if(t===relief){t.generateMipmaps=false;t.minFilter=T.LinearFilter}
        this.renderer.initTexture(t)
      }
    }catch(e){dispose();throw e}
    const pixels=a.value.height*a.value.width+b.value.height*b.value.width
    return {colour,relief,box:m.box,bounds:new T.Vector4(x,z,1/(X-x),1/(Z-z)),pixels,dispose}
  }
  draw(renderer:T.WebGLRenderer,sky:Sky,path:ReturnType<FlightPath['sample']>,alpha:number,aspect:number,dt:number,curtain:number){
    if(alpha<=0)return
    const u=this.uniforms
    u.eye.value.fromArray(path.p);u.heading.value.set(Math.cos(path.yaw),-Math.sin(path.yaw))
    u.span.value=this.box?visibleSpan(path.span,path.p,path.yaw,aspect,this.box):path.span;u.aspect.value=aspect
    u.day.value=sky.day;u.storm.value=sky.overcast
    u.sun.value.copy(sky.sun.position).sub(sky.sun.target.position).normalize()
    u.haze.value.copy(sky.fog.color).convertLinearToSRGB()
    u.amount.value=alpha;u.clock.value+=dt;u.curtain.value=curtain
    if(this.status==='ready')u.resolve.value=Math.min(1,u.resolve.value+dt*7.5)
    const chosen=nearestSector(this.entries.keys(),path.p)
    const entry=chosen&&this.entries.get(chosen)
    const image=entry?.image
    if(entry&&image){
      entry.fade=Math.min(1,entry.fade+(alpha<.6?1:dt*6.5))
      u.localBounds.value.copy(image.bounds)
      u.detailMix.value=entry.fade*(1-T.MathUtils.smoothstep(u.span.value,161,368))
    }else u.detailMix.value=0
    u.localColour.value=image?.colour??null;u.localHeight.value=image?.relief??null
    const clear=renderer.autoClear
    try{
      renderer.autoClear=false
      renderer.clearDepth()
      renderer.render(this.scene,this.camera)
    }finally{renderer.autoClear=clear}
  }
}

// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Vec} from '../../content/schema'
import {unpackPractical,type PracticalData} from './practicalField'

const pending=new WeakMap<T.Object3D,PracticalData>()
export function registerPractical(root:T.Object3D,sha256:string,buffer:ArrayBuffer){
  const v=unpackPractical(new Uint8Array(buffer))
  if(v.header.sha256!==sha256)throw Error('Stale lighting field')
  pending.set(root,v)
}

const glsl=/*glsl*/`
uniform highp sampler3D practicalMap;
uniform mat4 practicalFrame;
uniform vec3 practicalOrigin,practicalStep,practicalExtent,practicalTint;
uniform float practicalDay,practicalMinimum;
#ifdef LENS_ADDRESS
  varying float lensTag;
#endif
// Reconstruct origin in the building's own frame, including the transform
// of a repeated luminaire. Take the sample on the *air* side of the wall.
void practicalLight(inout vec3 light,vec3 albedo,vec3 viewN,vec3 viewP){
  float gain=mix(1.,practicalMinimum,smoothstep(.08,.86,practicalDay));
  #ifndef LENS_ADDRESS
    if(gain<.001)return;
  #endif
  vec3 ray=viewP*mat3(viewMatrix);
  vec3 p=(practicalFrame*vec4(cameraPosition-ray,1.)).xyz;
  vec3 n=normalize(mat3(practicalFrame)*(viewN*mat3(viewMatrix)));
  float tile=0.;
  #ifdef LENS_ADDRESS
    if(abs(lensTag-1.)<.15){
      vec3 eye=normalize(mat3(practicalFrame)*ray);
      light+=practicalTint*gain*(2.6+.67*abs(dot(n,eye)));
      return;
    }
    // Only marked stone, not every level floor. Filter grout lines by
    // their pixel footprint so the grid disappears into the distance.
    if(lensTag>1.85&&n.y>.86){
      vec2 uv=p.xz/vec2(.80,.80);
      vec2 d=abs(fract(uv+.5)-.5);
      vec2 px=max(fwidth(uv),vec2(.0002));
      vec2 seam=(1.-smoothstep(vec2(0.),px+.002,d))*(.005/(.005+px));
      vec2 id=floor(uv);
      float seed=fract(52.982*fract(dot(id,vec2(.0671,.00584))));
      float variation=(.974+.043*seed)*(1.-.35*max(seam.x,seam.y));
      light*=variation;
      albedo*=variation;
      tile=.8;
    }
    // The tile finish remains visible even when this circuit is off.
    if(gain<.001)return;
  #endif
  vec3 st=(p+practicalStep*n*.91-practicalOrigin)*practicalExtent;
  if(any(lessThanEqual(st,vec3(0.)))||any(greaterThanEqual(st,vec3(1.))))return;
  vec4 field=textureLod(practicalMap,st.xzy,0.);
  if(field.b+field.a<.003)return;
  vec3 eye=normalize(mat3(practicalFrame)*ray);
  vec2 dir=(field.rg-128./255.)*2.04/max(.006,field.a);
  vec3 l=normalize(vec3(dir.x,sqrt(max(.07,1.-dot(dir,dir))),dir.y));
  float incident=max(dot(l,n),0.);
  float direct=field.a*field.a;
  float bounce=field.b*field.b;
  float at=direct*(.45+1.82*incident)+.52*bounce;
  float glint=pow(max(0.,dot(n,normalize(eye+l+vec3(.0,.001,.0)))),mix(18.,52.,tile));
  float silk=mix(.03,.42,tile)*direct*glint;
  light+=gain*practicalTint*(at*albedo+vec3(silk));
}
`
type Pool={root:T.Object3D;data:PracticalData;frame:T.Matrix4;asset:string}
const local=new T.Vector3()
export function exposure(pool:Pool,p:Vec,day:number){
  const {data:{header:{size:[w,h,d],min,pitch,day:minimum},data}}=pool
  const {x,y,z}=local.set(p[0],p[1]+1.23,p[2]).applyMatrix4(pool.frame)
  const u=(x-min[0])/pitch[0]-.5,v=(y-min[1])/pitch[1]-.5,q=(z-min[2])/pitch[2]-.5
  if(u<0||u>=w-1||v<0||v>=h-1||q<0||q>=d-1)return 0
  const i=Math.floor(u),j=Math.floor(v),k=Math.floor(q)
  const x0=1-(u-i),y0=1-(v-j),z0=1-(q-k),base=i+w*(k+d*j)
  let amount=0
  // A slice is XZ. Each pair of successive rows shares its XY weight.
  for(let a=0;a<=1;a++)for(let b=0;b<=1;b++){
    const near=4*(base+a+w*d*b),far=near+4*w
    const weight=(a?1-x0:x0)*(b?1-y0:y0)
    amount+=weight*z0*(data[near+3]+.26*data[near+2])/255
    amount+=weight*(1-z0)*(data[far+3]+.26*data[far+2])/255
  }
  return amount*amount*(1-(1-minimum)*T.MathUtils.smoothstep(day,.08,.86))
}

export class Practicals{
  private day={value:1}
  private live=new Set<Pool&{point:T.Vector3;day:number;level:number}>()
  update(day:number){this.day.value=day}
  at(p:Vec){
    let level=0
    for(const pool of this.live){
      if(!pool.root.parent||!pool.root.visible)continue
      // Static fields can reuse the eight-corner sample while looking
      // around. Copy coordinates because the actor moves in place.
      const q=pool.point
      if(pool.day!==this.day.value||q.x!==p[0]||q.y!==p[1]||q.z!==p[2]){
        q.fromArray(p)
        pool.day=this.day.value
        pool.level=exposure(pool,p,pool.day)
      }
      level=Math.max(level,pool.level)
    }
    return level
  }
  get metrics(){
    return Array.from(this.live,p=>({asset:p.asset,lamps:p.data.header.lamps,bytes:p.data.data.byteLength,visible:!!p.root.parent&&p.root.visible}))
  }
  install(root:T.Object3D,asset:string){
    const field=pending.get(root)
    if(!field)return
    pending.delete(root)
    const {header:{tags,size:[w,h,d],min,pitch,tint,day},data}=field
    root.updateWorldMatrix(true,false)
    const frame=root.matrixWorld.clone().invert()
    const volume=new T.Data3DTexture(data,w,d,h)
    volume.minFilter=volume.magFilter=T.LinearFilter
    volume.generateMipmaps=false;volume.unpackAlignment=1;volume.needsUpdate=true
    const uniforms={
      practicalMap:{value:volume},practicalFrame:{value:frame},practicalOrigin:{value:new T.Vector3(...min)},
      practicalMinimum:{value:day},practicalStep:{value:new T.Vector3(...pitch)},practicalDay:this.day,
      practicalExtent:{value:new T.Vector3(1/(pitch[0]*w),1/(pitch[1]*h),1/(pitch[2]*d))},
      practicalTint:{value:new T.Color(tint)}
    }
    const pool={root,data:field,asset,frame,point:new T.Vector3(),day:NaN,level:0}
    const tagged=new Map(tags.map(t=>[t.node,t]))
    const release=()=>{if(this.live.delete(pool))volume.dispose()}
    const seen=new Set<T.Material>()
    const bindings=new Map<T.Material,{compile:T.Material['onBeforeCompile'];key:string}>()
    root.traverse(o=>{
      if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial)||o.material.transparent)return
      const g=o.geometry as T.BufferGeometry
      const entry=tagged.get(o.userData.name)??tagged.get(o.parent?.userData.name)??tagged.get(o.name)
      const lens=!!entry&&entry.vertices===g.attributes.position.count&&entry.faces*3===(g.index?.count??entry.vertices)
      if(lens&&!g.hasAttribute('feedTag')){
        const attr=new Uint8Array(entry.vertices)
        for(const [first,count,value] of entry.runs)attr.fill(value,first,first+count)
        g.setAttribute('feedTag',new T.BufferAttribute(attr,1))
      }
      const base=o.material
      if(seen.has(base)&&!lens)return
      // A batched circuit can share a material with a different node but
      // never its vertex addresses. Keep the pre-existing shader chain.
      if(!bindings.has(base))bindings.set(base,{compile:base.onBeforeCompile,key:base.customProgramCacheKey()})
      const m=lens?base.clone():base
      const binding=bindings.get(base)!
      const original=binding.compile,key=binding.key+'-practicals-'+Number(lens)
      m.customProgramCacheKey=()=>key
      m.onBeforeCompile=(s,r)=>{
        original.call(m,s,r)
        Object.assign(s.uniforms,uniforms)
        if(lens)s.vertexShader='attribute float feedTag; varying float lensTag;\n'+s.vertexShader.replace(
          '#include <begin_vertex>','#include <begin_vertex>\nlensTag=feedTag;')
        s.fragmentShader=(lens?'#define LENS_ADDRESS\n':'')+glsl+s.fragmentShader.replace('#include <opaque_fragment>',
          'practicalLight(outgoingLight,diffuseColor.rgb,normal,vViewPosition);\n#include <opaque_fragment>')
      }
      seen.add(m);o.material=m
      m.addEventListener('dispose',release)
    })
    if(seen.size)this.live.add(pool)
    else volume.dispose()
  }
}

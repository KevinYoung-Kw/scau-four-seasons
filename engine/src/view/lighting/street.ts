// SPDX-License-Identifier: MIT
import * as T from 'three'
import {upload} from '../attributeUpload'
import {modelLamps,type StreetLamp} from './streetSources'
import {street,slots,pitch,glareVertex,glareFragment} from './streetShader'
import {StreetCasters} from './streetCasters'
import type {Skyline} from './skyline'

const maxFlares=192
const color=new T.Color(0xf7efd6).multiplyScalar(.81).toArray().join(',')
export const streetGain=(day:number)=>1-T.MathUtils.smoothstep(day,.08,.68)

// The grid holds positions, not an irradiance bake. Both sides of a road,
// the rider and the road surface see the same sources at their actual
// heights. Move only in whole tiles to keep assignments camera independent.
export class StreetLights{
  private readonly sources:StreetLamp[]=[]
  private readonly refs=new Set<string>()
  private readonly materials=new WeakSet<T.Material>()
  private readonly table:T.DataTexture
  private readonly values:Float32Array
  private readonly scores:Float32Array
  private readonly n:number
  private readonly flare:T.Points
  private readonly points=new T.BufferAttribute(new Float32Array(maxFlares*3),3)
  private readonly types=new T.BufferAttribute(new Float32Array(maxFlares),1)
  private readonly cell=new T.Vector3()
  readonly casters=new StreetCasters()
  readonly uniforms={streetCell:{value:this.cell},streetGrid:{value:null as T.DataTexture|null},streetGain:{value:0},
    streetPart:{value:new Float32Array(this.casters.points.length*3),needsUpdate:false}}
  private active=0
  private indexed=0
  private flares=0
  private draws=0
  private avatar=false
  constructor(private scene:T.Scene,compact:boolean,software:boolean,readonly skyline?:Skyline){
    const n=this.n=software?18:compact?26:36
    this.values=new Float32Array(n*n*slots*4)
    this.scores=new Float32Array(n*n*slots)
    this.table=new T.DataTexture(this.values,n*slots,n,T.RGBAFormat,T.FloatType)
    const g=new T.BufferGeometry(),height={value:0}
    g.setAttribute('position',this.points)
    g.setAttribute('fixture',this.types)
    const m=new T.ShaderMaterial({uniforms:{streetGain:this.uniforms.streetGain,targetHeight:height,
      limit:{value:n*pitch*.40}},vertexShader:glareVertex,fragmentShader:glareFragment,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending})
    const cloud=this.flare=new T.Points(g,m),size=new T.Vector2()
    cloud.name='Outdoor lamp glare'
    cloud.visible=false;cloud.frustumCulled=false
    cloud.onBeforeRender=r=>{height.value=r.getRenderTarget()?.height??r.getDrawingBufferSize(size).y}
    this.scene.add(cloud)
  }
  add=(light:StreetLamp)=>{
    if(this.refs.has(light.ref))return
    this.refs.add(light.ref)
    this.sources.push(light)
  }
  model(root:T.Object3D){
    modelLamps(root,this.add)
  }
  bind(root:T.Object3D,arena=false){
    root.traverse(o=>{
      if(!(o instanceof T.Mesh)||!(o.material instanceof T.MeshStandardMaterial))return
      const m=o.material
      if(this.materials.has(m)||m.transparent&&m.opacity<.54)return
      if(arena&&(!['plaza','foyer','facade'].includes(o.parent?.name??'')||
        !['gym-metal','gym-wall','gym-terrazzo'].includes(m.name)))return
      this.materials.add(m)
      const base=m.onBeforeCompile,cache=m.customProgramCacheKey()
      const ground=o.name==='NQ · landscape',lamp=o.name==='NQ · promenade'||m.name==='eastapproach_diffuser'
      const motion=!arena&&!o.name.startsWith('NQ · ')
      const pane=arena&&cache==='hall-front'&&o.geometry.hasAttribute('facadeFinish')
      m.customProgramCacheKey=()=>cache+'-street-'+Number(ground)+Number(lamp)+Number(motion)
      m.onBeforeCompile=(s,r)=>{
        base.call(m,s,r)
        Object.assign(s.uniforms,this.uniforms)
        s.fragmentShader=(motion?'#define STREET_MOVING\n':'')+street+s.fragmentShader.replace('#include <opaque_fragment>',`
          if(streetGain>.001){
            vec3 streetRay=vViewPosition*mat3(viewMatrix);
            outgoingLight+=streetLight(cameraPosition-streetRay,normal*mat3(viewMatrix),
              normalize(streetRay),diffuseColor.rgb,${ground?'film':'0.'});
            ${pane?`
            // Light on the room side of tinted glazing is transmitted
            // diffusely. Keep the rest of the facade reflection intact.
            if(panelKind>.5&&panelKind<1.5){
              vec3 back=-normal*mat3(viewMatrix);
              float transmit=(.23+.48*smoothstep(.36,2.97,facadePoint.y))*abs(dot(back,normalize(streetRay)));
              outgoingLight+=transmit*streetLight(facadePoint,back,normalize(streetRay),vec3(.101,.101,.091),0.);
            }`:''}
            ${lamp?'if(distance(diffuseColor.rgb,vec3('+color+'))<.004)outgoingLight+=vec3(2.8,2.29,1.61)*streetGain;':''}
          }
          #include <opaque_fragment>`)
      }
      this.skyline?.receiver(m)
    })
  }
  update(eye:T.Vector3,day:number){
    if(!this.avatar){
      const avatar=this.scene.getObjectByName('wushan-player')
      if(avatar){this.bind(avatar);this.casters.setAvatar(avatar);this.avatar=true}
    }
    const gain=this.uniforms.streetGain.value=streetGain(day)
    const parts=this.uniforms.streetPart
    if(gain<=.001){this.flare.visible=parts.needsUpdate=false;return}
    const n=this.n,border=n*pitch*.5
    const x=Math.round(eye.x/(pitch*2))*pitch*2-border,z=Math.round(eye.z/(pitch*2))*pitch*2-border
    const moved=!this.draws||this.cell.x!==x||this.cell.y!==z
    if(moved||this.indexed!==this.sources.length)this.populate(x,z,moved)
    this.flare.visible=this.flares>0
    // Three otherwise flattens every joint array again for each material.
    // Empty grids and daylight return before consulting these uniforms.
    parts.needsUpdate=this.active>0
    if(!parts.needsUpdate)return
    this.casters.update(eye)
    const points=this.casters.points
    for(let i=0;i<points.length;i++)points[i].toArray(parts.value,3*i)
  }
  private populate(x:number,z:number,moved:boolean){
    // The source list only grows. For the same camera tile, inserting the
    // new suffix preserves score ties and flare order exactly. Distant
    // streamed pages need no texture or attribute upload.
    const n=this.n,previous=this.active
    if(moved){
      this.scores.fill(Infinity)
      this.values.fill(0)
      this.active=this.indexed=0
    }
    let count=moved?0:this.flares
    for(;this.indexed<this.sources.length;this.indexed++){
      const lamp=this.sources[this.indexed]
      const u=lamp.x-x,v=lamp.z-z,kind=Math.abs(lamp.role)
      const range=kind<3.5?26:kind===4?11:kind===5?18:7
      if(Math.min(u,v,n*pitch-u,n*pitch-v)<-range)continue
      this.active++
      if(kind<=5&&count<maxFlares){
        this.points.setXYZ(count,lamp.x,lamp.y,lamp.z)
        this.types.setX(count++,kind)
      }
      const left=Math.max(0,Math.floor((u-range)/pitch)),right=Math.min(n-1,Math.floor((u+range)/pitch))
      const top=Math.max(0,Math.floor((v-range)/pitch)),bottom=Math.min(n-1,Math.floor((v+range)/pitch))
      for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
        const du=(i+.5)*pitch-u,dv=(j+.5)*pitch-v
        if(du*du+dv*dv>(range+pitch*.71)**2)continue
        this.insert((j*n+i)*slots,(du*du+dv*dv+2)/(range*range),lamp)
      }
    }
    if(!moved&&this.active===previous)return
    // A zero-width grid rejects every receiver before the first fetch.
    this.cell.set(x,z,this.active?n:0)
    const first=moved?0:this.flares
    if(count>first){
      upload(this.points,first,count)
      upload(this.types,first,count)
    }
    this.flares=count
    this.flare.geometry.setDrawRange(0,count)
    if(this.draws&&!this.active&&!previous)return
    this.table.needsUpdate=true;this.uniforms.streetGrid.value=this.table
    this.draws++
  }
  private insert(k:number,score:number,lamp:StreetLamp){
    const a=this.scores,v=this.values,last=k+slots-1
    if(score>=a[last])return
    let at=last
    while(at>k&&score<a[at-1]){
      a[at]=a[at-1]
      for(let i=4*at;i<4*at+4;i++)v[i]=v[i-4]
      at--
    }
    a[at]=score
    v[at*4]=lamp.x;v[at*4+1]=lamp.y;v[at*4+2]=lamp.z;v[at*4+3]=lamp.role
  }
  get metrics(){
    const gain=this.uniforms.streetGain.value
    return {known:this.sources.length,gain,active:gain>.001?this.active:0,updates:this.draws,
      bytes:this.draws?this.values.byteLength:0}
  }
}

// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {World} from '../kernel/world'
import type {Cmd} from '../kernel/protocol'
import type {Sky} from './sky'
import type {Vec} from '../content/schema'
import type {LandingPages} from './landingPages'
import {plane} from '../kernel/math'
import {blend,FlightClock,FlightPath,range} from './flightPath'
import {overfly} from './flightCamera'
import {FlightPlate,type Sector,type TileRead} from './flightPlate'

type Trip={
  clock:FlightClock;command:Cmd;tick?:number;lift:T.PerspectiveCamera;roof:number
  rejected:boolean;frames:number;path:FlightPath;settle?:number;prepared?:boolean;programs?:'queued'|'pending'|'ready'
  crew?:Map<number,Generator<void,void>>;crewTail:number
  linked?:NonNullable<T.WebGLRenderer['info']['programs']>
  textures?:T.Texture[];landing?:LandingPages;quiet:boolean
}

/** Local player presentation. Commands, events, replays and validation
 * belong to World. The only physics step we need is the ordinary travel
 * step. Stream the destination during the long, fully occluded middle. */
export class Transit{
  private trip?:Trip
  private plate:FlightPlate
  private over?:ReturnType<FlightPath['sample']>
  private alpha=0
  private high=0
  private dt=0
  private stats={completed:0,skipped:0,refused:0}
  constructor(private w:World,atlas:string,sectors:Sector[],read:TileRead,compact:boolean,renderer:T.WebGLRenderer,private capture:(busy:boolean,failed?:boolean)=>void,
    private preload?:(at:Vec)=>LandingPages|undefined){
    this.plate=new FlightPlate(atlas,sectors,read,compact,renderer)
  }
  warm(destination?:string){
    const place=destination&&this.w.defs.get(destination)
    this.plate.select(this.w.actor.p,place&&place.anchor?.travel?place.p:undefined)
    return this.plate.warm()
  }
  get active(){return !!this.trip}
  get hold(){
    const t=this.trip
    return !!t&&(t.tick===undefined||t.tick!==this.w.state.tick)
  }
  get metrics(){
    const t=this.trip
    return {...this.stats,...this.plate.metrics,active:!!t,phase:t?.clock.phase,frames:t?.frames,landing:t?.landing?.state,
      time:t?.clock.time,programs:t?.programs,prepared:t?.prepared,range:t?.path.length,pathSpan:this.over?.span,point:this.over?.p,alpha:this.alpha}
  }
  begin(cmd:Cmd,camera:T.PerspectiveCamera,quiet=false){
    if(this.trip)return true
    const w=this.w,a=w.actor
    if(a.riding||a.transition)return false
    const e=cmd.type==='travel'&&w.defs.get(cmd.id)
    const dest=e&&e.anchor?.travel?w.landing(e):cmd.type==='recover'?w.state.lastSafe:cmd.type==='back'?a.returnPoint:undefined
    if(!dest||plane(dest.p,a.p)<8)return false
    const landing=this.preload?.(dest.p)
    if(quiet&&!landing)return false
    const start=w.view,right=new T.Vector3(1,0,0).applyQuaternion(camera.quaternion)
    start.yaw=Math.atan2(-right.z,right.x)
    const path=new FlightPath(start,structuredClone(dest),camera.aspect)
    this.trip={clock:new FlightClock(path),command:cmd,path,landing,quiet,lift:new T.PerspectiveCamera().copy(camera,false),
      roof:w.physics.roof(start.p)?.height??Infinity,rejected:false,frames:0,crewTail:0}
    this.capture(true)
    if(quiet)return true
    this.plate.select(start.p,dest.p)
    void this.plate.warm()
    return true
  }
  skip(){if(this.trip)this.trip.clock.skip=true}
  // Only the first covered destination update can enqueue a missing
  // identity. A skip resumes the same fitting through the live pose path.
  get stagingCrew(){return !!this.trip?.crew&&!this.trip.clock.skip}
  stageCrew(index:number,build:Generator<void,void>){
    const t=this.trip
    if(!t?.crew||t.clock.skip||t.programs!=='queued')return false
    t.crew.set(index,build)
    return true
  }
  private finish(t:Trip,failed=false){
    t.landing?.release()
    this.trip=undefined;this.alpha=0;this.over=undefined
    if(t.rejected||failed)this.stats.refused++
    else if(!t.quiet)this.stats.completed++
    if(t.clock.skip&&!t.quiet&&!failed)this.stats.skipped++
    this.capture(false,failed)
  }
  /** Return true when the inexpensive relief pass replaces the entire
   * scene. Do not plan a mesh page at any intermediate camera position. */
  advance(dt:number,staging:boolean){
    const t=this.trip
    if(!t)return false
    const w=this.w
    this.dt=dt;t.frames++
    const stepped=t.tick!==undefined&&w.state.tick!==t.tick
    if(stepped&&t.settle===undefined){
      const current=w.view
      t.rejected=plane(current.p,t.path.to.p)>2
      if(t.rejected)t.path=new FlightPath(t.path.from,current,t.lift.aspect)
      t.settle=w.physics.roof(current.p)?.height??Infinity
    }
    // The camera may cross the campus while pages are in flight. Even a
    // skipped flight must not commit a player to an unloaded destination.
    const state=t.landing?.state
    if(state==='failed'&&t.tick===undefined){this.finish(t,true);return false}
    if(t.quiet){
      // Reduced motion retains the last frame, without warming the atlas.
      if(state==='ready'&&t.tick===undefined){t.tick=w.state.tick;w.request(t.command)}
      if(stepped&&!staging){this.finish(t);return false}
      return true
    }
    // A slow landing read can commit the move at the very end of the
    // crossing. Keep the existing plate up during a bounded fitting tail.
    // Skipping always bypasses the tail, never the actual world move.
    const fitting=!t.clock.skip&&(!t.programs||!!t.crew?.size)
    const {submit,high,cross,end}=t.clock.advance(dt,stepped&&!staging&&!fitting,state!=='loading')
    if(submit){
      t.tick=w.state.tick
      w.request(t.command)
    }
    if(end){this.finish(t);return false}
    this.high=high;this.over=t.path.sample(cross)
    const roof=t.clock.phase==='lift'?t.roof:t.settle??Infinity
    const indoors=roof<t.path.span*.68
    // Cross the opaque part of the roof behind the relief. Never open
    // a room, disable a wall or move the collision capsule to do this.
    this.alpha=indoors?range(high,.105,.57):range(high,.756,.995)
    if(this.alpha>=1&&!t.prepared&&stepped&&!t.clock.skip){
      // The accepted destination already fixes service visibility. Start
      // fitting now, even while Journey is still assembling nearby sites.
      const left=(1-cross)*t.clock.path.duration,frame=Math.min(.1,Math.max(0,dt))
      if(!t.programs){
        t.programs='queued'
        t.crew=new Map()
        // A driver and a waiting passenger take three steps apiece. Only
        // a command accepted too late to fit both may borrow extra frames.
        if(left<6*frame||t.clock.phase==='wait')t.crewTail=6
        return false
      }
      if(t.programs==='queued'){
        // Reserve time for compilation and a covered draw on short trips.
        // Never wait on a timer, a texture, or a shader for crew staging.
        if(t.crew?.size&&(staging||left>2*frame||t.crewTail>0)){
          if(t.crewTail>0)t.crewTail--
          const [index,build]=t.crew.entries().next().value!
          if(build.next().done)t.crew.delete(index)
          return true
        }
        if(staging||cross<=.12)return true
        t.crew=undefined
        return false
      }
      if(!staging&&t.programs==='ready'&&(!t.textures?.length||cross>.68)&&cross>.33){t.prepared=true;return false}
    }
    return this.alpha>=1
  }
  /** Compile only visible destination materials with the same render
   * target colour space as the next real pass. Three checks completion
   * asynchronously if supported. A skip never waits on this optimisation. */
  prime(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,linear:boolean){
    const t=this.trip
    if(t?.programs!=='queued')return false
    if(t.crew?.size)return true
    t.crew=undefined
    t.programs='pending'
    const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),level=renderer.getActiveMipmapLevel()
    const target=linear?new T.WebGLRenderTarget(1,1,{depthBuffer:false}):undefined
    const subset=new T.Group()
    // compile() otherwise traverses children of each borrowed draw a
    // second time, including hidden props under the skeleton.
    subset.traverse=subset.traverseVisible=visit=>{for(const node of subset.children)visit(node)}
    // Borrow mesh references for compilation only. The scene graph and
    // material assignments stay untouched, including instanced trees.
    const maps=new Set<T.Texture>()
    const lights:T.Light[]=[]
    let caster:T.SkinnedMesh|undefined
    scene.traverseVisible(o=>{
      if(o instanceof T.Light)lights.push(o)
      if(!(o instanceof T.Mesh||o instanceof T.Points||o instanceof T.Line||o instanceof T.Sprite))return
      if(!o.layers.test(camera.layers)||o.geometry.drawRange.count===0||o instanceof T.InstancedMesh&&!o.count)return
      subset.children.push(o)
      if(!caster&&renderer.shadowMap.enabled&&o instanceof T.SkinnedMesh&&o.castShadow&&o.name==='player-skin'&&
        o.customDepthMaterial&&!renderer.properties.has(o.customDepthMaterial))caster=o
      const materials=Array.isArray(o.material)?o.material:[o.material]
      for(const m of materials){
        const texture='map' in m?m.map:undefined
        if(!(texture instanceof T.Texture)||texture.isRenderTargetTexture)continue
        const image=texture.image as {width:number;height:number}|undefined
        if(image&&image.width*image.height>512*512&&!renderer.properties.has(texture))maps.add(texture)
      }
    })
    t.textures=[...maps]
    const done=()=>{t.programs='ready'}
    try{
      if(target)renderer.setRenderTarget(target)
      const programs=renderer.info.programs,first=programs?.length??0
      // The first fitted shuttle rider can introduce a new morph-enabled
      // clothing shadow. WebGLShadowMap renders this pass without fog.
      if(caster&&caster.customDepthMaterial instanceof T.MeshDepthMaterial&&caster.material instanceof T.MeshStandardMaterial&&
        lights.some(l=>l.castShadow)){
        const pass=new T.Scene(),cloth=caster.customDepthMaterial,{side,map}=cloth
        pass.children.push(...lights,new T.SkinnedMesh(caster.geometry,cloth))
        try{
          cloth.side=T.BackSide;cloth.map=caster.material.map
          renderer.compile(pass,camera)
        }finally{cloth.side=side;cloth.map=map;pass.children.length=0}
      }
      void renderer.compileAsync(subset,camera,scene).then(done,done)
      if(programs&&renderer.extensions.has('KHR_parallel_shader_compile'))t.linked=programs.slice(first)
    }finally{
      subset.children.length=0
      renderer.setRenderTarget(previous,face,level)
      target?.dispose()
    }
    return true
  }
  steer(c:T.PerspectiveCamera){
    const t=this.trip,s=this.over
    if(!t||!s||this.alpha===1)return
    if(t.clock.phase==='lift'){
      c.position.copy(t.lift.position);c.quaternion.copy(t.lift.quaternion);c.fov=t.lift.fov
    }
    const [x,y,z]=s.p
    const roof=t.clock.phase==='lift'?t.roof:t.settle??Infinity
    const h=this.high
    if(roof<t.path.span*.68){
      // Inside a room the hero's camera is already collision solved. Move
      // toward the eyes a little and let the high-altitude haze take over.
      const pivot=new T.Vector3(x,y+Math.min(1.73,roof-.31),z)
      c.position.lerp(pivot,.47*h)
      c.position.y+=Math.min(.27,Math.max(0,y+roof-.39-c.position.y))*h
      c.fov=blend(c.fov,76,h)
      c.updateProjectionMatrix();c.updateMatrixWorld()
      return
    }
    overfly(c,s,h)
  }
  draw(renderer:T.WebGLRenderer,sky:Sky,camera:T.PerspectiveCamera){
    const t=this.trip
    if(!t||!this.over)return
    const roof=t.clock.phase==='lift'?t.roof:t.settle??Infinity
    const indoor=roof<t.path.span*.68
    const curtain=indoor?.88*(1-range(this.high,.37,.85)):0
    if(this.alpha>0&&this.alpha<1&&!indoor){
      // Use the vertical span of the live lens during the hand-off, so a
      // road stays at its world coordinate as the distant layer takes over.
      this.over.span=Math.max(3,2*(camera.position.y-this.over.p[1])*Math.tan(camera.fov*Math.PI/360))
    }
    this.plate.draw(renderer,sky,this.over,this.alpha,camera.aspect,this.dt,curtain)
    // Upload one full-size facade per covered frame. This is the same map
    // Three would synchronously upload on the first destination draw. Drop
    // the queue on a slow device or skip, never extend a trip for it.
    if(t.programs==='ready'&&!t.prepared&&this.alpha===1&&!t.clock.skip&&t.clock.phase==='cross'){
      const texture=t.textures?.pop()
      if(texture){renderer.initTexture(texture);return}
      // Three defers uniform and attribute discovery to first use. Only
      // visit new programs after parallel linking has actually completed.
      // Never force completion on drivers without the readiness extension.
      for(let i=0;i<2&&t.linked?.length;i++){
        const program=t.linked?.pop()
        if(program?.program&&'isReady' in program&&typeof program.isReady==='function'&&program.isReady())program.getUniforms()
      }
    }
  }
}

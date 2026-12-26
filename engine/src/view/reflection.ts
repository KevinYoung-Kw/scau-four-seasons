// SPDX-License-Identifier: MIT
import * as T from 'three'

export type ReflectionOptions={
  /** Signed plane offset in metres, dot(worldPoint,normal). Defaults to world Y. */
  height:number
  /** Unit normal facing the observer. Defaults to [0,1,0]. */
  normal?:T.Vector3
  compact?:boolean
  software?:boolean
  /** Long edge of the offscreen buffer. */
  maxSize?:number
  /** A fixed target aspect for a local optical aperture, independent of
   * the player's viewport. Omit for mirrors projected in screen space. */
  aspect?:number
  /** Optional off-axis projection for an aperture which moves with its
   * mount. The caller supplies both the view and the clipping plane. */
  project?:(eye:T.PerspectiveCamera,mirror:T.PerspectiveCamera)=>boolean
  /** Local-UV mirrors may hold a valid image without reserving this
   * frame's pass. Screen-space receivers must reproject each frame. */
  reuse?:(eye:T.PerspectiveCamera)=>boolean
  /** Optional region/distance test before reserving this frame's pass. */
  active?:(camera:T.PerspectiveCamera)=>boolean
  /** Prepare view-dependent detail only after this plane wins the pass.
   * The returned callback must restore the primary view. */
  prepare?:(mirror:T.PerspectiveCamera)=>()=>void
  /** False excludes this entire branch of the scene from reflections. */
  include?:(object:T.Object3D)=>boolean
}

const receivers=new WeakSet<T.Object3D>()
export const isReflectionReceiver=(node:T.Object3D)=>receivers.has(node)
const passes=new WeakMap<T.WebGLRenderer,{busy:boolean;frame:number}>()

const up=new T.Vector3(0,1,0)
const silhouettes=new WeakMap<T.Object3D,()=>()=>void>()

/** Temporarily expose the full silhouette of a first-person mesh. The
 * callback returns a restorer; no actor or camera input is replayed. */
export function reflectionPose(node:T.Object3D,apply:()=>()=>void){
  silhouettes.set(node,apply)
}

/** A camera reflected across the plane. Return world -> projected UV (xy/w).
 * The mirror sees only points above the surface. Replacing the near plane
 * preserves the other rows, so it doesn't change the projected UVs. */
export function mirrorView(source:T.PerspectiveCamera,mirror:T.PerspectiveCamera,height:number,uv:T.Matrix4,normal=up){
  const e=source.matrixWorld.elements
  const dot=(m:number[],i:number)=>normal.x*m[i]+normal.y*m[i+1]+normal.z*m[i+2]
  const distance=dot(e,12)-height
  if(distance<=.001)return false
  const p=mirror.position.set(e[12],e[13],e[14]).addScaledVector(normal,-2*distance)
  mirror.up.set(e[4],e[5],e[6]).reflect(normal)
  const tilt=2*dot(e,8)
  mirror.lookAt(p.x-e[8]+normal.x*tilt,p.y-e[9]+normal.y*tilt,p.z-e[10]+normal.z*tilt)
  mirror.near=source.near;mirror.far=source.far
  mirror.layers.mask=source.layers.mask
  mirror.updateMatrixWorld()
  mirror.projectionMatrix.copy(source.projectionMatrix)
  const m=mirror.projectionMatrix.elements
  m[8]*=-1;m[12]*=-1
  uv.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1)
    .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse)
  // Plane coefficients in reflected camera coordinates. The farthest
  // visible clip-space corner must stay on the positive side of the plane.
  const b=mirror.matrixWorld.elements
  const x=dot(b,0),y=dot(b,4),z=dot(b,8),w=dot(b,12)-height-.001
  const extent=x*(Math.sign(x)+m[8])/m[0]+y*(Math.sign(y)+m[9])/m[5]-z+w*(1+m[10])/m[14]
  if(extent<=.0001)return false
  const k=2/extent
  m[2]=x*k;m[6]=y*k;m[10]=z*k+1;m[14]=w*k
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert()
  return true
}

/** One linear, mipmapped target shared by coplanar surfaces. No new scene,
 * world step or extra shadow pass. Competing planes fall back to local shading
 * instead of reusing a stale reflection. Allocate only when first visible. */
export function planarReflection(options:ReflectionOptions){
  const {compact,software,height,active,include}=options
  const normal=options.normal?.clone()??up
  if(!Number.isFinite(height)||!(Math.abs(normal.lengthSq()-1)<1e-5))throw Error('Invalid reflection plane')
  const {aspect,project,reuse}=options
  if(aspect!==undefined&&(!Number.isFinite(aspect)||aspect<=0))throw Error('Invalid reflection aspect')
  const limit=Math.max(32,Math.min(2048,Math.round(options.maxSize??(compact?270:560))))
  const camera=new T.PerspectiveCamera(),size=new T.Vector2()
  const uniforms={
    reflectionMap:{value:null as T.Texture|null},
    reflectionProjection:{value:new T.Matrix4()},
    reflectionEnabled:{value:0},
    reflectionTexel:{value:new T.Vector2(1,1)}
  }
  let target:T.WebGLRenderTarget|undefined
  const hidden:T.Object3D[]=[],bindings=new Map<T.Mesh,T.Mesh['onBeforeRender']>()
  const restore:(()=>void)[]=[]
  let frame=-1,complete=false
  function prune(parent:T.Object3D){
    for(const o of parent.children){
      if(!o.visible)continue
      if(receivers.has(o)||include&&!include(o)){o.visible=false;hidden.push(o)}
      else{
        const pose=silhouettes.get(o)
        if(pose)restore.push(pose())
        if(o.children.length)prune(o)
      }
    }
  }
  function reflect(renderer:T.WebGLRenderer,scene:T.Scene,eye:T.Camera){
    if(software||!(eye instanceof T.PerspectiveCamera))return
    let pass=passes.get(renderer)
    if(!pass){pass={busy:false,frame:-1};passes.set(renderer,pass)}
    if(pass.busy||frame===renderer.info.render.frame)return
    uniforms.reflectionEnabled.value=0
    if(active&&!active(eye))return
    if(complete&&reuse?.(eye)){uniforms.reflectionEnabled.value=1;return}
    if(pass.frame===renderer.info.render.frame)return
    if(project?!project(eye,camera):!mirrorView(eye,camera,height,uniforms.reflectionProjection.value,normal))return
    if(!target){
      target=new T.WebGLRenderTarget(1,1,{
        type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType,
        generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,magFilter:T.LinearFilter})
      target.texture.name='Planar reflection'
    }
    renderer.getDrawingBufferSize(size)
    if(aspect)size.set(Math.min(size.x,size.y*aspect),Math.min(size.y,size.x/aspect))
    const scale=Math.min(.5,limit/Math.max(1,size.x,size.y))
    const width=Math.max(1,Math.round(size.x*scale)),h=Math.max(1,Math.round(size.y*scale))
    target.setSize(width,h)
    uniforms.reflectionTexel.value.set(1/width,1/h)
    const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
    const xr=renderer.xr.enabled,shadow=renderer.shadowMap,update=shadow.autoUpdate,needs=shadow.needsUpdate
    const reset=renderer.info.autoReset,clear=renderer.autoClear
    pass.busy=true
    complete=false
    try{
      if(options.prepare)restore.push(options.prepare(camera))
      prune(scene)
      renderer.xr.enabled=false
      shadow.autoUpdate=false;shadow.needsUpdate=false
      renderer.info.autoReset=false
      renderer.autoClear=false
      // Another mesh may share the receiver's shader even when that branch
      // cannot sample a reflection. WebGL rejects a target bound as *any*
      // active sampler during its own draw. Bind the fallback until done.
      uniforms.reflectionMap.value=null
      renderer.setRenderTarget(target)
      renderer.state.buffers.depth.setMask(true)
      renderer.clear()
      renderer.render(scene,camera)
      complete=true
      uniforms.reflectionEnabled.value=1
    }finally{
      for(const obj of hidden)obj.visible=true
      hidden.length=0
      while(restore.length)restore.pop()!()
      renderer.xr.enabled=xr
      shadow.autoUpdate=update;shadow.needsUpdate=needs
      renderer.info.autoReset=reset;renderer.autoClear=clear
      // WebGLRenderer increments its frame counter on nested renders too.
      pass.frame=frame=renderer.info.render.frame
      pass.busy=false
      renderer.setRenderTarget(previous,face,mip)
      uniforms.reflectionMap.value=target.texture
    }
  }
  return {
    uniforms,
    bind(mesh:T.Mesh){
      if(software||bindings.has(mesh))return
      if(receivers.has(mesh))throw Error('Surface already has a planar reflection')
      const previous=mesh.onBeforeRender
      bindings.set(mesh,previous);receivers.add(mesh)
      mesh.onBeforeRender=function(...args){
        previous.apply(this,args)
        reflect(args[0],args[1],args[2])
      }
    },
    dispose(){
      for(const [mesh,previous] of bindings){
        mesh.onBeforeRender=previous;receivers.delete(mesh)
      }
      bindings.clear();target?.dispose();target=undefined
      uniforms.reflectionMap.value=null;uniforms.reflectionEnabled.value=0
      frame=-1;complete=false
    }
  }
}

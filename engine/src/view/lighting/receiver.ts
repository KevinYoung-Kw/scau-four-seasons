// SPDX-License-Identifier: MIT
// Read visibility from the actual receiver geometry, including the depth of
// all opaque buildings, props and terrain. Never wait for the GPU or hide
// the surface itself. A missing answer only costs another reflection pass.
import * as T from 'three'

// The receiver shader fades to the analytic sky at screen edges. Test
// only the inner rectangle where the planar image can contribute.
export const reflectionGuard=.018
const side=1-2*reflectionGuard

export class ReceiverVisibility{
  private query?:WebGLQuery
  private context?:WebGL2RenderingContext
  private open=false
  private pending=false
  private last?:{eye:T.Vector3;rotation:T.Quaternion;projection:T.Matrix4;at:number}
  private sampled={eye:new T.Vector3(),rotation:new T.Quaternion(),projection:new T.Matrix4(),at:0}
  private due=0
  private frame=0
  hidden=false
  samples=0
  skipped=0
  private lost=()=>{
    this.query=undefined
    this.pending=this.open=this.hidden=false
    this.last=undefined
    this.due=0
  }
  private dispose=()=>{
    const gl=this.context
    if(!gl)return
    gl.canvas.removeEventListener('webglcontextlost',this.lost)
    if(this.query&&!gl.isContextLost())gl.deleteQuery(this.query)
    this.lost()
    this.context=undefined
  }
  /** Called before the reflection is selected. Use the last completed
   * result only within a small continuous movement of that same camera. */
  check(gl:WebGL2RenderingContext,eye:T.PerspectiveCamera,now:number){
    this.frame++
    this.hidden=false
    if(this.context!==gl){
      this.dispose()
      this.context=gl
      gl.canvas.addEventListener('webglcontextlost',this.lost)
    }
    if(gl.isContextLost()){this.lost();return}
    if(this.pending&&this.query&&gl.getQueryParameter(this.query,gl.QUERY_RESULT_AVAILABLE)){
      const visible=gl.getQueryParameter(this.query,gl.QUERY_RESULT)
      this.pending=false
      // Noisy terrain edges should cost extra work, never flicker off.
      if(visible===false||visible===0){
        const a=this.sampled
        if(!this.last)this.last={eye:a.eye.clone(),rotation:a.rotation.clone(),projection:a.projection.clone(),at:a.at}
        else{
          this.last.eye.copy(a.eye)
          this.last.rotation.copy(a.rotation)
          this.last.projection.copy(a.projection)
          this.last.at=a.at
        }
      }else{
        this.last=undefined
        this.due=this.frame+7
      }
    }
    const q=this.last
    if(!q)return
    if(now-q.at>160||now<q.at||eye.position.distanceToSquared(q.eye)>.36||
      eye.quaternion.angleTo(q.rotation)>.046||!eye.projectionMatrix.equals(q.projection)){
      this.last=undefined
      return
    }
    this.hidden=true
    this.skipped++
  }
  begin(eye:T.PerspectiveCamera,now:number){
    const gl=this.context
    if(!gl||this.frame<this.due||this.pending||this.open||gl.isContextLost())return
    if(!this.query)this.query=gl.createQuery()??undefined
    if(!this.query)return
    this.sampled.eye.copy(eye.position)
    this.sampled.rotation.copy(eye.quaternion)
    this.sampled.projection.copy(eye.projectionMatrix)
    this.sampled.at=now
    gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE,this.query)
    this.open=true
    return true
  }
  end(){
    if(!this.context||!this.open)return
    this.context.endQuery(this.context.ANY_SAMPLES_PASSED_CONSERVATIVE)
    this.pending=true
    this.open=false
    this.samples++
  }
  bind(mesh:T.Mesh<T.BufferGeometry,T.Material>,active:()=>boolean){
    const guard=this,before=mesh.onBeforeRender
    const depth=new T.ShaderMaterial({
      name:'Water depth probe',side:T.DoubleSide,colorWrite:false,depthWrite:false,
      vertexShader:`varying vec4 clip;
        void main(){clip=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);gl_Position=clip;}`,
      fragmentShader:`varying vec4 clip;
        void main(){
          if(max(abs(clip.x),abs(clip.y))>${side}*clip.w)discard;
          gl_FragColor=vec4(0.);
        }`
    })
    mesh.onBeforeRender=function(...args){
      const [renderer,scene,eye,geometry]=args
      const measure=eye instanceof T.PerspectiveCamera&&active()
      const now=performance.now()
      if(measure)guard.check(renderer.getContext() as WebGL2RenderingContext,eye,now)
      else guard.hidden=false
      // Run any nested reflection first, with unmodified clear masks.
      before.apply(this,args)
      if(measure&&guard.begin(eye,now)){
        try{renderer.renderBufferDirect(eye,scene,geometry,depth,this,geometry.drawRange)}
        finally{guard.end()}
      }
    }
    mesh.material.addEventListener('dispose',()=>{guard.dispose();depth.dispose()})
    return depth
  }
}

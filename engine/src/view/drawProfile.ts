// SPDX-License-Identifier: MIT
import * as T from 'three'

type Pass='main'|'shadow'|'reflection'|'composite'|'probe'
type Submission={node:string;material:string;triangles:number;draws:number;instances:number;pass:Pass}
type Bucket={pass:Pass;draws:number;triangles:number;largest:Submission[]}
const descending=(a:Submission,b:Submission)=>b.triangles-a.triangles

/** Capture only. Count each submission where Three actually draws it.
 * A mesh's onAfterRender also sees other objects' shadow-map draws and
 * any mirror nested in its onBeforeRender. Never charge those to it. */
export function profileDraws(renderer:T.WebGLRenderer,scene:T.Scene,eye:T.Camera,render:()=>void){
  const rows:Submission[]=[],passes:Bucket[]=[]
  const shadows=new Set<T.Camera>()
  scene.traverseVisible(node=>{
    if(node instanceof T.DirectionalLight||node instanceof T.PointLight||node instanceof T.SpotLight)
      shadows.add(node.shadow.camera)
  })
  const buckets=new Map<Pass,Bucket>()
  const original=renderer.renderBufferDirect
  renderer.renderBufferDirect=function(camera,scene,g,mat,object,group){
    const info=this.info.render
    const before=info.triangles,start=info.calls
    original.call(this,camera,scene,g,mat,object,group)
    if(start===info.calls)return
    const pass:Pass=shadows.has(camera)?'shadow':
      !mat.colorWrite&&!mat.depthWrite?'probe':
      camera===eye?'main':camera instanceof T.PerspectiveCamera?'reflection':'composite'
    const row:Submission={pass,node:(object.name||object.parent?.name||'unnamed').slice(0,60),
      material:mat.name||mat.type,instances:object instanceof T.InstancedMesh?object.count:1,
      triangles:info.triangles-before,draws:info.calls-start}
    let bucket=buckets.get(pass)
    if(!bucket){
      bucket={pass,draws:0,triangles:0,largest:[]}
      buckets.set(pass,bucket)
      passes.push(bucket)
    }
    bucket.triangles+=row.triangles
    bucket.draws+=row.draws
    bucket.largest.push(row)
    // Existing asset probes inspect meshes in the camera and its mirrors.
    if((pass==='main'||pass==='reflection')&&object instanceof T.Mesh)rows.push(row)
  }
  const gl=renderer.getContext(),pixel=new Uint8Array(4)
  try{
    const start=performance.now()
    render()
    const submitted=performance.now()
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    const total=performance.now()-start
    for(const bucket of passes)bucket.largest=bucket.largest.sort(descending).slice(0,8)
    return {cpu:submitted-start,total,rows:rows.sort(descending),passes}
  }finally{renderer.renderBufferDirect=original}
}

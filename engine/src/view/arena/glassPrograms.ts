// SPDX-License-Identifier: MIT
import * as T from 'three'
import {isReflectionReceiver,mirrorView} from '../reflection'

/** Submit cold links together, before the first reflected draw can ask for
 * uniforms one program at a time. The scene hook runs after world matrices
 * and the linear colour target are current, before Three opens its render
 * state. Compiling from a mesh's onBeforeRender would reset that state. */
export function glassPrograms(scene:T.Scene,receiver:T.Mesh,normal:T.Vector3,height:number,include:(node:T.Object3D)=>boolean){
  let approached=false,done=false
  let cancel:(()=>void)|undefined
  function submit(renderer:T.WebGLRenderer,eye:T.PerspectiveCamera){
    // A direct-to-canvas renderer would prepare the wrong tone mapping.
    if(!renderer.getRenderTarget())return true
    if(!receiver.layers.test(eye.layers))return
    for(let o:T.Object3D|null=receiver;o!==scene;o=o.parent)if(!o?.visible)return
    const clip=new T.Matrix4(),frustum=new T.Frustum()
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse))
    if(receiver.frustumCulled&&!frustum.intersectsObject(receiver))return
    const mirror=new T.PerspectiveCamera()
    if(!mirrorView(eye,mirror,height,clip,normal))return
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse))
    // Borrow just the draws. A selected vehicle part can itself have many
    // children outside the mirror. Do not reparent or recurse a second time.
    const batch=new T.Group()
    batch.traverse=batch.traverseVisible=visit=>{for(const mesh of batch.children)visit(mesh)}
    function collect(parent:T.Object3D){
      for(const o of parent.children){
        if(!o.visible||isReflectionReceiver(o)||!include(o))continue
        if(o instanceof T.Mesh&&o.layers.test(mirror.layers)&&!Array.isArray(o.material)&&o.material.visible&&
          o.geometry.drawRange.count>0&&(!(o instanceof T.InstancedMesh)||o.count>0)&&
          !renderer.properties.has(o.material)&&(!o.frustumCulled||frustum.intersectsObject(o)))
          batch.children.push(o)
        if(o.children.length)collect(o)
      }
    }
    collect(scene)
    // r187 compile() submits links without querying their status. There
    // is no completion work here, so no timers, readback or GPU wait.
    if(batch.children.length)renderer.compile(batch,mirror,scene)
    return true
  }
  return {
    schedule(eye:T.PerspectiveCamera,phase:'away'|'approach'|'visible'){
      cancel?.()
      if(done||phase==='away'||approached&&phase==='approach')return
      const before=scene.onBeforeRender
      const once:T.Scene['onBeforeRender']=function(...args){
        const current=cancel===restore
        if(current)restore()
        before.apply(scene,args)
        if(!current||args[2]!==eye||!submit(args[0],eye))return
        approached=true;done=phase==='visible'
      }
      function restore(){
        if(scene.onBeforeRender===once)scene.onBeforeRender=before
        cancel=undefined
      }
      cancel=restore
      scene.onBeforeRender=once
    },
    dispose(){cancel?.();done=true}
  }
}

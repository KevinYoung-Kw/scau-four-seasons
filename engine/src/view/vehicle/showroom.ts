// SPDX-License-Identifier: MIT
import {screenPoint} from '../../app/display'
import * as T from 'three'
import type {View} from '../scene'
import {contact} from '../props'
import {Turntable} from '../turntable'

/** The garage reuses the actual vehicle meshes and materials. Only transform
 * nodes are copied: preview steering, posing and framing cannot reposition the
 * live chassis, operate a light or advance the physics wheel counters. */
export class Showroom{
  private shadows:ReturnType<typeof contact>[]=[]
  private target:Turntable
  private scene=new T.Scene()
  private cam=new T.PerspectiveCamera(27,1,.04,12)
  private pivot=new T.Group()
  private observer?:ResizeObserver
  private yaw=-Math.PI*.63
  private pending=0
  private preparing?:Promise<unknown>
  private drawnWidth=0
  private drawnHeight=0
  private size=new T.Vector3()
  private radius=1
  private height=.5
  constructor(readonly view:View,readonly canvas:HTMLCanvasElement,id:string,still=false){
    this.target=new Turntable(view.renderer,canvas)
    const light=(c:number,k:number,x:number,y:number,z:number)=>{
      const a=new T.DirectionalLight(c,k)
      a.position.set(x,y,z);this.scene.add(a)
    }
    light(0xfff4e5,1.84,-3,3.4,2.5)
    light(0xd9eeff,1,2.5,2.4,2.3)
    light(0xe0faff,3.2,.94,2.75,-3.12)
    this.scene.add(this.pivot,new T.HemisphereLight(0xfff9f4,0xb3cbd4,1.69))
    this.choose(id,still)
    if(still){this.paint();return}
    this.observer=new ResizeObserver(()=>{
      if(canvas.clientWidth!==this.drawnWidth||canvas.clientHeight!==this.drawnHeight)this.queue()
    })
    this.observer.observe(canvas)
    let pointer:number|undefined,x=0,start=0
    canvas.onpointerdown=e=>{
      if(pointer!==undefined||e.button!==0)return
      pointer=e.pointerId;x=screenPoint(e).x;start=this.yaw;canvas.setPointerCapture(pointer)
    }
    canvas.onpointermove=e=>{
      if(pointer!==e.pointerId)return
      this.yaw=start+(screenPoint(e).x-x)*Math.PI*1.82/Math.max(1,canvas.clientWidth)
      this.queue()
    }
    canvas.onlostpointercapture=e=>{if(pointer===e.pointerId)pointer=undefined}
    canvas.onkeydown=e=>{
      if(e.code!=='ArrowLeft'&&e.code!=='ArrowRight')return
      e.preventDefault();this.yaw+=(e.code==='ArrowLeft'?-1:1)*Math.PI/8;this.queue()
    }
  }
  private key=''
  private empty(){
    this.pivot.clear()
    for(const s of this.shadows){s.geometry.dispose();s.material.dispose()}
    this.shadows.length=0
  }
  /** Keep one camera, target and turn angle throughout a browsing session. */
  choose(id:string,still=false){
    if(id===this.key)return
    this.key=id
    this.empty()
    const view=this.view
    const e=view.w.defs.get(id)
    const mesh=view.previewVehicle(id,still?undefined:()=>{if(this.observer&&id===this.key)this.queue()})
    if(mesh){
      mesh.visible=true;mesh.rotation.set(0,0,0);mesh.position.set(0,0,0)
      const box=new T.Box3()
      mesh.updateMatrixWorld(true)
      mesh.traverseVisible(node=>{
        if(!(node instanceof T.Mesh)||node instanceof T.InstancedMesh)return
        const g=node.geometry
        if(!g.boundingBox)g.computeBoundingBox()
        if(g.boundingBox)box.union(g.boundingBox.clone().applyMatrix4(node.matrixWorld))
      })
      box.getSize(this.size)
      this.height=Math.max(.42,this.size.y*.5)
      this.radius=Math.max(.67,Math.hypot(this.size.x,this.size.z)*.5)
      if(!box.isEmpty())mesh.position.sub(box.getCenter(new T.Vector3()))
      this.pivot.add(mesh)
      const track=e?.ride?.cabin?.track??0
      // A broad underbody shadow and individual contact patches
      // share real hub positions. They stay on the tyre plane even when
      // the aspect ratio, wheelbase or turntable angle changes.
      if(e?.ride&&e.body?.shape==='box'){
        const shade=contact()
        shade.position.y=-.006
        const [w,,l]=e.body.size
        shade.scale.set(track?w*1.73:w*1.42,track?l*1.39:l*1.12,1)
        shade.material.opacity=track?.48:.23
        mesh.add(shade);this.shadows.push(shade)
      }
      if(e?.ride)for(const hub of [e.ride.frontHub,e.ride.rearHub])for(const x of track&&!(e.ride.cabin?.trike&&hub===e.ride.frontHub)?[-track/2,track/2]:[0]){
        if(!hub)continue
        const shadow=contact()
        const r=hub===e.ride.frontHub?e.ride.frontRadius??e.ride.wheelRadius:e.ride.wheelRadius
        shadow.scale.set(track?r*2.32:.34,track?r*3.05:.61,1)
        shadow.position.set(hub[0]+x,hub[1]-r,hub[2])
        shadow.material.opacity=.81
        mesh.add(shadow);this.shadows.push(shadow)
      }
    }

    // Only warm the chosen model. List thumbnails are consumed synchronously.
    if(still)return
    cancelAnimationFrame(this.pending);this.pending=0
    const job=this.preparing=this.target.prepare(this.scene,this.cam)
    const ready=()=>{
      if(!this.observer||this.preparing!==job)return
      this.preparing=undefined
      this.paint()
    }
    void job.then(ready,ready)
  }
  private queue(){
    if(this.pending||this.preparing)return
    this.pending=requestAnimationFrame(()=>{this.pending=0;this.paint()})
  }
  private paint(){
    const {canvas:c,cam}=this
    this.drawnWidth=c.clientWidth;this.drawnHeight=c.clientHeight
    if(!this.drawnWidth||!this.drawnHeight||!c.isConnected)return
    this.pivot.rotation.y=this.yaw
    cam.aspect=this.drawnWidth/this.drawnHeight
    // Fit all corners after rotation, including the near bumper in the short
    // landscape viewport. Looking down on a long car needs more headroom.
    const tan=Math.tan(cam.fov*Math.PI/360)
    const ax=Math.abs(Math.sin(this.yaw)),az=Math.abs(Math.cos(this.yaw))
    const depth=(this.size.z*az+this.size.x*ax)*.5
    const distance=Math.max(this.radius/(.90*cam.aspect*tan)+depth*.38,
      (this.height*1.045+depth*.17)/(.91*tan)+depth)
    cam.far=distance+this.radius*2+2
    cam.position.set(0,.171*distance,distance);cam.lookAt(0,-this.height*.035,0);cam.updateProjectionMatrix()
    this.target.paint(this.scene,cam)
    c.dataset.spin=this.yaw.toFixed(3)
  }
  dispose(){
    cancelAnimationFrame(this.pending);this.observer?.disconnect();this.observer=undefined;this.target.dispose()
    this.empty()
  }
}

// SPDX-License-Identifier: MIT
// One immutable model binding per active slot. A painting job owns a
// pose, not a clock. It can run on any available core in any order.
import {Object3D} from 'three/src/core/Object3D.js'
import {Vector3} from 'three/src/math/Vector3.js'
import {Matrix4} from 'three/src/math/Matrix4.js'
import {Quaternion} from 'three/src/math/Quaternion.js'
import {Euler} from 'three/src/math/Euler.js'
import {cars,walls} from './vehicle.mjs'
import {bodyPlanes,Clearance} from './contact.mjs'
import {useTruss} from './truss.mjs'
import {Run} from './run.mjs'
import {present} from './pose.mjs'
import {prepareSkin,placeDuct} from './project.mjs'

let run,bindings={},spare
const {cos,sin}=Math
// The front suspension end points follow the non-spinning hubs, with
// the same matrix order as in view.mjs. Apply before skin projection.
function arms(links){
  const frame=new Object3D(),hubs=links.origins.map(()=>new Object3D())
  const target=new Vector3(),inv=new Matrix4(),joint={}
  const freeRotation=new Matrix4(),yaw=new Quaternion(),angles=new Euler()
  return (car,current)=>{
    frame.position.y=car.y-car.cg*car.pitch
    frame.rotation.set(car.pitch,0,car.roll,'ZXY')
    frame.updateMatrix()
    inv.copy(frame.matrix).invert()
    const fit=new Clearance(bodyPlanes(car,car.walls??walls,car.nearby),[])
    for(let i=0;i<hubs.length;i++){
      const w=car.wheels[i],hub=hubs[i]
      if(w.free){
        const [x,s]=car.point(0,0),b=w.free,r=b.r,c=cos(car.yaw),d=sin(car.yaw)
        const u=b.x-x,v=b.z+s
        hub.position.set(c*u+d*v,b.y,c*v-d*u)
        hub.quaternion.setFromRotationMatrix(freeRotation.set(
          ...r.slice(0,3),0,...r.slice(3,6),0,...r.slice(6),0,0,0,0,1))
        hub.quaternion.premultiply(yaw.setFromEuler(angles.set(0,-car.yaw,0)).invert())
      }else{
        hub.position.set(w.x,w.radius+w.y,-w.f-car.cg+w.setback)
        hub.rotation.set(0,-w.steer,-w.camber,'YXZ')
      }
      hub.updateMatrix()
      const d=links.ducts[i]
      d.active=!!w.duct||!!fit.plane.faces.length
      if(d.active)placeDuct(d.rest,d.pos,w,inv,hub,target,fit)
    }
    for(const {id,index,p,t} of links.spans){
      if(id<0)continue
      target.copy(p).sub(links.origins[index]).applyMatrix4(hubs[index].matrix).applyMatrix4(inv)
      car.structure.frame.sample(p.x,p.y,-p.z,joint)
      fit.fit((p.x+joint.dx)*(1-t)+t*target.x,(p.y+joint.dy)*(1-t)+t*target.y,
        (p.z-joint.ds)*(1-t)+t*target.z,-1)
      current.setXYZ(id,fit.x,fit.y,fit.z)
    }
  }
}

function draw(c,buffer,warm=false){
  const {render,place}=bindings[c.model]
  return render(c,buffer,place?attr=>place(c,attr):null,warm)
}
self.onmessage=({data:m})=>{
  try{
    if(m.config){
      if(m.module)useTruss(m.module)
      if(m.skins){
        bindings={}
        Object.assign(cars,m.profiles)
        for(const [id,info] of Object.entries(m.skins)){
          bindings[id]={render:prepareSkin(info),place:info.links&&arms(info.links)}
        }
      }
      run=new Run(m.config)
      // Prepare full-resolution workspaces before the first collision,
      // in parallel with WebGL compilation. Reuse that first buffer.
      if(m.skins){
        // Material projection on an unloaded shell normally skips the
        // strain and normal kernels. Prime their real tables with the
        // resting pose. They have no effect on the integration state.
        spare=draw(bindings[run.car.model]?run.car:run.other,null,!!m.module).result
        if(run.other&&bindings[run.car.model]&&bindings[run.other.model]&&run.car.model!==run.other.model)
          draw(run.other,null,!!m.module)
      }
      postMessage({epoch:m.epoch,ready:true})
      return
    }
    const {car,other}=run
    present(car,m.a,other)
    if(other)present(other,m.b,car)
    // Both poses above are needed for contact with the other vehicle's
    // fittings. A mixed-model worker projects only its own material.
    const a=bindings[car.model]&&draw(car,m.left??spare)
    const b=other&&bindings[other.model]&&draw(other,m.right??(a?null:spare))
    spare=null
    const send=[]
    if(a)send.push(a.result.buffer)
    if(b)send.push(b.result.buffer)
    postMessage({epoch:m.epoch,a,b},send)
  }catch(e){
    postMessage({epoch:m.epoch,error:e.stack||String(e)})
  }
}

// SPDX-License-Identifier: MIT
// Reopen each new GLB and exercise the actual exported nodes.
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
const v=(...a)=>new T.Vector3(...a),mm=n=>+(1000*n).toFixed(2)
export async function validate(binary,mount){
  const {scene}=await new GLTFLoader().parseAsync(binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength),'')
  const nodes=scene.children
  const named=id=>scene.getObjectByName(id)
  const owned=[...mount.wheels.map(w=>w.mesh),...mount.doors.flatMap(d=>d.meshes),...mount.steering.meshes]
  assert.equal(new Set(owned).size,owned.length)
  for(const key of owned)assert(named(key)?.isMesh,key)
  for(const mesh of nodes){
    assert(mesh.isMesh&&mesh.matrix.equals(new T.Matrix4())&&!mesh.children.length)
    mesh.material.side=T.DoubleSide
  }
  const ray=new T.Raycaster()
  function hits(from,dir,length){
    ray.set(from,dir);ray.far=length
    return ray.intersectObjects(nodes,false)
  }
  const seatGaps=[],footGaps=[],doors=[]
  let tyreIntrusions=0
  for(const [i,d] of mount.doors.entries()){
    const side=Math.sign(d.hinge[0]),seat=mount.seats[i]
    const [x,y,z]=seat.hip
    const cushion=hits(v(x,y,z),v(0,-1,0),.3)[0]
    assert.equal(cushion?.object.name,'Cabin')
    assert(Math.abs(cushion.distance-.088)<.001)
    seatGaps.push(mm(cushion.distance))
    for(const foot of seat.feet){
      const hit=hits(v(...foot).add(v(0,.06,0)),v(0,-1,0),.25)[0]
      assert(hit&&Math.abs(hit.distance-.061)<.001)
      footGaps.push(mm(hit.distance-.06))
    }
    const rays=[]
    for(const offset of i<2?[.36,.48,.60,.72,.84,.96]:[.16,.215,.27,.325,.38,.435]){
      for(const lift of [-.046,.035,.122,.21,.30,.395,.48,.55])
        rays.push(v(side*.636,y+lift,d.hinge[2]-offset))
    }
    const through=()=>rays.map(q=>hits(q,v(side,0,0),.495))
    const closed=through().map(list=>list.some(h=>d.meshes.includes(h.object.name)))
    const axis=v(...d.axis),hinge=v(...d.hinge),grip=v(...d.handle)
    // Check panel sweep against the tyre's measured enclosing cylinder,
    // including the fully latched position.
    const wheel=mount.wheels[i],wheelCentre=v(...wheel.hub),tmp=v()
    for(let k=0;k<=20;k++){
      const rot=new T.Quaternion().setFromAxisAngle(axis,d.angle*k/20)
      for(const key of d.meshes){
        const m=named(key)
        m.quaternion.copy(rot)
        m.position.copy(hinge).sub(hinge.clone().applyQuaternion(rot))
        m.updateMatrixWorld(true)
        assert(hinge.clone().applyMatrix4(m.matrixWorld).distanceTo(hinge)<1e-6)
        const q=grip.clone().applyMatrix4(m.matrixWorld)
        if(k)assert(side*(q.x-grip.x)>0,'handle must move out')
        const a=m.geometry.attributes.position
        for(let j=0;j<a.count;j++){
          tmp.fromBufferAttribute(a,j).applyMatrix4(m.matrixWorld).sub(wheelCentre)
          if(Math.abs(tmp.x)<wheel.width/2&&Math.hypot(tmp.y,tmp.z)<wheel.radius-.001)tyreIntrusions++
        }
      }
    }
    const open=through().map(list=>list.map(h=>h.object.name))
    for(const key of d.meshes){
      const m=named(key)
      m.position.set(0,0,0);m.quaternion.identity();m.updateMatrixWorld(true)
    }
    const reset=through().map(list=>list.some(h=>d.meshes.includes(h.object.name)))
    assert.deepEqual(reset,closed)
    doors.push(rays.filter((_,j)=>!open[j].length&&closed[j]).length)
    assert(closed.every(Boolean),'closed door has a hole')
    // Some rays beside a hinge can still hit the opened panel. Report
    // those as occupied. The entire central passage must actually clear.
    for(const [j,hits] of open.entries()){
      assert(hits.every(key=>d.meshes.includes(key)),'static body blocks passage')
      if(i<2||j>=16)assert.equal(hits.length,0,'door blocks central passage')
    }
  }
  let maxGap=0
  for(const w of mount.wheels){
    const pos=named(w.mesh).geometry.attributes.position,hub=v(...w.hub)
    for(let k=0;k<=180;k++){
      const t=k*Math.PI/90,s=Math.sin(t),c=Math.cos(t)
      let low=Infinity
      for(let i=0;i<pos.count;i++)low=Math.min(low,hub.y+(pos.getY(i)-hub.y)*c-(pos.getZ(i)-hub.z)*s)
      maxGap=Math.max(maxGap,Math.abs(low))
    }
  }
  assert(maxGap<.001)
  assert.equal(tyreIntrusions,0,'door panel intersects wheel')
  const rim=named(mount.steering.meshes[0])
  const origin=v(...mount.steering.pivot),axis=v(...mount.steering.axis)
  const points=rim.geometry.attributes.position
  let gripGap=0
  for(const p of mount.steering.grips){
    const grip=v(...p)
    let nearest=Infinity
    for(let i=0;i<points.count;i++)nearest=Math.min(nearest,grip.distanceTo(v().fromBufferAttribute(points,i)))
    gripGap=Math.max(gripGap,nearest)
    assert(Math.abs(grip.sub(origin).dot(axis))<.00001)
  }
  assert(gripGap<.025,'steering grip misses rim')
  return {doors,seatGaps,footGaps,wheelGapMM:mm(maxGap),tyreIntrusions,gripSurfaceMM:mm(gripGap)}
}

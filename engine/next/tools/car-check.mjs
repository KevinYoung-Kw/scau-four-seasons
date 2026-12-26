// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {tsImport} from 'tsx/esm/api'
const vec = a=>new T.Vector3(...a)
const near=(a,b,t=1e-5)=>assert(Math.abs(a-b)<t,a+' differs from '+b)
const gap=(a,b,c,min=0,max=0)=>Math.max(0,Math.min(a,b,c)-max,min-Math.max(a,b,c))

// Bound the rotating tyre by a cylinder. Sweep its centre continuously
// through suspension travel. Between steering samples the whole cylinder
// moves by at most R*dtheta, included in the clearance envelope below.
// If a triangle's interval bounds are inconclusive, bisect its longest edge.
function validateArches(parts,data) {
  const {bump,droop,lock}=data.limits, clearance=.002
  let tests=0, samples=0
  for(const wheel of data.wheels){
    const hub=vec(wheel.hub), sectors=wheel.steerable?100:0
    const envelope=Math.hypot(wheel.width/2,wheel.radius)
    const padding=clearance+.00003+(sectors?envelope*lock/sectors:0)
    const radius2=(wheel.radius+padding)**2, half=wheel.width/2+padding
    function clear(a,b,c,level=0){
      tests++
      if(gap(a.x,b.x,c.x)>half)return true
      const z=gap(a.z,b.z,c.z),y=gap(a.y,b.y,c.y,-droop,bump)
      if(z*z+y*y>radius2)return true
      if(level>=22)return false
      const ab=a.distanceToSquared(b),bc=b.distanceToSquared(c),ac=a.distanceToSquared(c)
      if(bc>ab&&bc>=ac)[a,b,c]=[b,c,a]
      else if(ac>ab)[a,b,c]=[a,c,b]
      const mid=a.clone().lerp(b,.5)
      return clear(a,mid,c,level+1)&&clear(mid,b,c,level+1)
    }
    const extent=vec([envelope+.012,wheel.radius+droop+.012,envelope+.012])
    const box=new T.Box3(hub.clone().sub(extent),hub.clone().add(extent))
    const candidates=[]
    for(const [id,g] of Object.entries(parts)){
      if(id.startsWith('Tyre')||id.startsWith('Pad')||!box.intersectsBox(g.boundingBox))continue
      const p=g.attributes.position,tri=new T.Triangle()
      for(let i=0;i<g.index.count;i+=3){
        tri.setFromAttributeAndIndices(p,g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2))
        if(box.intersectsTriangle(tri))candidates.push([id,tri.a.clone().sub(hub),tri.b.clone().sub(hub),tri.c.clone().sub(hub)])
      }
    }
    assert(candidates.length>0)
    const a=new T.Vector3(),b=a.clone(),c=a.clone(),matrix=new T.Matrix4()
    for(let j=0;j<=sectors;j++){
      const angle=sectors?lock*(2*j/sectors-1):0
      matrix.makeRotationY(-angle)
      samples++
      for(const [id,p,q,r] of candidates){
        if(!clear(a.copy(p).applyMatrix4(matrix),b.copy(q).applyMatrix4(matrix),c.copy(r).applyMatrix4(matrix)))
          throw Error('Unconfirmed arch clearance '+wheel.id+' '+id+' at '+angle+' rad')
      }
    }
  }
  return {samples,tests,clearance}
}

export async function validate(binary,data,parts) {
  const header=JSON.parse(binary.toString('utf8',20,20+binary.readUInt32LE(12)))
  for(const n of header.nodes)assert.deepEqual(Object.keys(n),['name','mesh'])
  const {bindCar,spec}=await tsImport('../src/carview.ts',import.meta.url)
  const {scene}=await new GLTFLoader().parseAsync(binary.buffer.slice(binary.byteOffset,binary.byteOffset+binary.byteLength),'')
  const {root,update}=bindCar(scene)
  const get=id=>root.getObjectByName(id)
  const point=id=>get(id).getWorldPosition(new T.Vector3())
  const rest={wheels:[0,0,0,0],steer:0,spin:0,door:0,lights:false,first:false,brake:false}
  const pose=f=>{update({...rest,...f});root.updateMatrixWorld(true)}
  pose({})
  let bindError=0,triangles=0,vertices=0
  const a=new T.Vector3(),b=a.clone()
  for(const [id,g] of Object.entries(parts)) {
    const mesh=get(id),p=mesh.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      a.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(g.attributes.position,i)
      bindError=Math.max(bindError,a.distanceTo(b))
    }
    triangles+=g.index.count/3
    vertices+=p.count
  }
  assert(bindError<1e-6)
  const hingeSteps=64
  let hingeDrift=0,openWidth=0,gripError=0
  for(let j=0;j<=hingeSteps;j++){
    const u=j/hingeSteps
    pose({door:u,passengerDoor:u,rearLeft:u,rearRight:u,steer:(2*u-1)*.7})
    for(const [i,d] of data.doors.entries()) {
      const id=d.glassSide, side=id.endsWith('L')?1:-1
      const hinge=get('Hinge'+id)
      hingeDrift=Math.max(hingeDrift,point('Hinge'+id).distanceTo(vec(d.hinge)))
      near(hinge.rotation.y,-side*u*spec.doorAngle)
      const h=point('Handle'+id), grip=vec(d.handle).sub(vec(d.hinge)).applyQuaternion(hinge.quaternion).add(vec(d.hinge))
      const offset=h.distanceTo(grip)
      assert(offset<=.014001)
      assert(get('Panel'+id).parent===hinge && get('Pane'+id).parent===hinge)
      openWidth=Math.max(openWidth,Math.abs(h.x))
      near(point('Hip'+id).distanceTo(vec(data.seats[i].hip)),0)
    }
    for(let k=0;k<2;k++) {
      const d=point('Grip'+k).distanceTo(vec(spec.wheel))
      gripError=Math.max(gripError,Math.abs(d-(data.controls.inner+data.controls.outer)/2))
    }
  }
  assert(hingeDrift<.000001 && openWidth>1.80 && gripError<.00005)
  // Measure through the actual exported mesh. A rotating second copy over
  // an uncut static body would still obstruct every open-door ray here.
  const rear=[],ray=new T.Raycaster()
  for(const [id,side,channel] of [['RL',1,'rearLeft'],['RR',-1,'rearRight']]){
    const index=side===1?2:3
    const seat=data.seats[index]
    const distances=[]
    for(const [x,y,z] of [seat.hip,...seat.feet]){
      ray.set(vec([x,y+.024,z]),vec([0,-1,0]))
      ray.far=.15
      const hit=ray.intersectObject(get('Cabin'))[0]
      assert(hit,'Missing seat or foot support for '+id)
      distances.push(y-hit.point.y)
    }
    near(distances[0],.088,.001)
    near(distances[1],.001,.001)
    near(distances[2],.001,.001)
    let rays=0
    for(const u of [0,1,0]){
      pose({[channel]:u})
      near(get('Hinge'+id).rotation.y,-side*u*spec.doorAngle)
      for(const other of ['L','R','RL','RR'])if(other!==id)near(get('Hinge'+other).rotation.y,0)
      assert(get('Pane'+id).material.transparent)
      for(const y of [.27,.44,.56,.68,.84,.91,1.04,1.18])for(const z of [-.74,-.78,-.82,-.86,-.88]){
        ray.set(vec([.68*side,y,z]),vec([side,0,0]))
        ray.far=.388
        const hits=ray.intersectObject(root,true)
        if(u===1)assert(!hits.length,'Static obstruction behind open '+id+' at '+y+','+z)
        else assert(hits.some(hit=>hit.object.name===(y>1?'Pane':'Panel')+id),
          'Closed '+id+' misses panel at '+y+','+z)
        rays++
      }
    }
    rear.push({id,rays,hipClearance:distances[0],soleClearance:distances.slice(1)})
  }
  let maxTyreError=0,padError=0
  for(let j=0;j<=180;j++){
    const u=j/180,travel=[-spec.droop,spec.bump,0,(spec.droop+spec.bump)*u-spec.droop]
    const patches=data.wheels.map(({steerable},i)=>({contact:true,angle:steerable?(2*u-1)*spec.lock:0,rotation:(i+1)*u*Math.PI*2}))
    pose({wheels:travel,axles:{patches}})
    for(const [i,w] of data.wheels.entries()) {
      const id=w.id, tyre=get('Tyre'+id), p=tyre.geometry.attributes.position
      let y=Infinity
      for(let k=0;k<p.count;k++)y=Math.min(y,a.fromBufferAttribute(p,k).applyMatrix4(tyre.matrixWorld).y)
      maxTyreError=Math.max(maxTyreError,Math.abs(y-travel[i]))
      const fixed=vec(w.caliper).sub(vec(w.hub)).applyAxisAngle(vec([0,1,0]),patches[i].angle).add(vec(w.hub))
      fixed.y+=travel[i]
      padError=Math.max(padError,point('Caliper'+id).distanceTo(fixed))
    }
  }
  assert(maxTyreError<.0008 && padError<1e-6)
  pose({door:2,passengerDoor:-.4,wheels:[1,-1,0,0],steer:1.25})
  near(get('HingeL').rotation.y,-spec.doorAngle)
  near(get('HingeR').rotation.y,0)
  near(get('SpringFL').position.y,data.wheels[0].hub[1]+spec.bump)
  near(get('SpringFR').position.y,data.wheels[1].hub[1]-spec.droop)
  near(get('KnuckleFL').rotation.y,spec.lock)
  const arch=validateArches(parts,data)
  return {units:'m',rear,surfaces:header.nodes.length,vertices,triangles,bindError,hingeSteps,hingeDrift,openWidth,
    gripError,tyreSamples:181*4,maxTyreError,padError,arch,
    coverage:'Static rebind, four independent door channels, rear aperture and seat supports, steering grips, tyre geometry, fixed arch clearance and brake pads. No road or avatar simulation.'}
}

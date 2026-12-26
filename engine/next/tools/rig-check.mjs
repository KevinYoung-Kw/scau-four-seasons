// SPDX-License-Identifier: MIT
// node --import tsx next/tools/rig-check.mjs
// No visual fallback. The exact exported vertex streams and current boarding
// path drive every measurement. No browser, graphics contexts or shader stubs.
import fs from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {Vector3,Quaternion,Matrix4,Box3,Triangle} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {makePose,seatHipY,ankleY,kickToe} from '../src/pose.ts'
import {bindCar} from '../src/carview.ts'
import {rig as carRig} from '../src/hardpoints.ts'
import {board,supports,aperture} from '../src/boarding.ts'
import {Motor,spec} from '../src/drive.ts'
const dir=resolve(process.env.NING_OUT||'local/v15/rebind')
const read=k=>JSON.parse(fs.readFileSync(resolve(dir,k)))
const save=(k,v)=>fs.writeFileSync(resolve(dir,k),JSON.stringify(v,null,2))
const rig=read('bind/rig.json')
const records=read('ning-source.json').records
const tidy=(v,n=3)=>+v.toFixed(n)
const mm=v=>tidy(v*1000,3)
const vec=new Vector3()
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
// Independent geometric probes of the animated door pulls and the roof
// rails. The wrist IK target alone cannot certify a hand/surface contact.
const carBytes=fs.readFileSync(resolve(dir,'car.glb'))
const vehicle=bindCar((await new GLTFLoader().parseAsync(
  carBytes.buffer.slice(carBytes.byteOffset,carBytes.byteOffset+carBytes.byteLength),'')).scene)
const Y=new Vector3(0,1,0),probe=new Vector3()
function faces(mesh,box){
 const triangles=[],p=mesh.geometry.attributes.position,idx=mesh.geometry.index
 for(let i=0;i<idx.count;i+=3){
   const tri=new Triangle().setFromAttributeAndIndices(p,idx.getX(i),idx.getX(i+1),idx.getX(i+2))
   if(!box||box.intersectsTriangle(tri))triangles.push(tri)
 }
 assert(triangles.length)
 return triangles
}
const rails=carRig.doors.map((door,i)=>{
 const side=i%2===0?1:-1,rear=i>1
 const center=new Vector3(.679*side,1.323,rear?-.88:0)
 const frame=faces(vehicle.root.getObjectByName('Shell'),new Box3().setFromCenterAndSize(center,new Vector3(.28,.24,.39)))
 const pull=vehicle.root.getObjectByName('Pull'+door.glassSide)
 const panel=vehicle.root.getObjectByName('Panel'+door.glassSide)
 const release=new Vector3().fromArray(door.innerHandle)
 const patch=faces(panel,new Box3().setFromCenterAndSize(release,new Vector3(.15,.165,.195)))
 return {side,rear,door,frame,pull,pullFaces:faces(pull),panel,patch,release}
})
function probeHand(body,vertices,actor,rail,t,palm,closing=false){
 const u=aperture(t)
 vehicle.update({wheels:[0,0,0,0],steer:0,spin:0,door:u,passengerDoor:u,rearLeft:u,rearRight:u,brake:false,first:false,side:rail.side,lights:false,speed:0})
 vehicle.root.updateMatrixWorld(true)
 const moving=closing?rail.panel:rail.pull
 const inverse=moving.matrixWorld.clone().invert()
 const tris=palm?rail.frame:closing?rail.patch:rail.pullFaces
 let best=Infinity,hit,toRelease=Infinity
 for(const i of vertices){
   body.getVertexPosition(i,vec).applyAxisAngle(Y,actor.yaw).add(actor)
   if(!palm)vec.applyMatrix4(inverse)
   if(closing)toRelease=Math.min(toRelease,vec.distanceTo(rail.release))
   for(const face of tris){
     const d=face.closestPointToPoint(vec,probe).distanceToSquared(vec)
     if(d<best){best=d;hit=probe.clone()}
   }
 }
 if(!palm)hit.applyMatrix4(moving.matrixWorld)
 return {mm:mm(Math.sqrt(best)),aperture:tidy(u,4),...(closing?{switchMm:mm(toRelease)}:{}),xyz:hit.toArray().map(x=>tidy(x,5)),progress:tidy(t,5)}
}
const base={dt:1/60,time:0,speed:0,travel:0,turn:0,crouch:0,air:0,vy:0,vault:0,
 sit:0,driving:false,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]}
const samples=[]
for(const entry of records){
 const b=fs.readFileSync(resolve(dir,entry.file)),ranges=read('bind/'+entry.file.replace('.glb','.parts.json'))
 const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
 const key=entry.file.replace('-low','').replace('.glb','')
 const info=rig.skins[key],readout={file:entry.file,panels:info.parts?Object.keys(info.parts).length:0}
 const get=name=>scene.getObjectByName(name)
 const frame=makePose(scene)
 const meshes=[],bones=[]
 scene.updateMatrixWorld(true)
 scene.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);if(o.isBone)bones.push(o)})
 assert.equal(bones.length,rig.joints.length)
 assert.equal(rig.joints.find(j=>j.name==='hips').position[1],seatHipY)
 assert(Math.abs(rig.joints.find(j=>j.name==='leftFoot').position[1]-ankleY)<1e-5)
 const xyz=o=>o.getWorldPosition(new Vector3())
 const skeleton=get('Body').skeleton
 let restError=0
 for(let i=0;i<skeleton.bones.length;i++){
  const m=new Matrix4().multiplyMatrices(skeleton.bones[i].matrixWorld,skeleton.boneInverses[i])
  const identity=new Matrix4().elements
  restError=Math.max(restError,...m.elements.map((x,k)=>Math.abs(x-identity[k])))
 }
 assert(restError<1e-5)
 readout.restError=restError
 for(const [name,d] of Object.entries(info.parts)){
   if(name==='Sweatshirt_Pocket')assert(!d.joints.some(n=>/Arm|Hand|Fold/.test(n)))
   if(/^Trainer/.test(name))assert(d.joints.every(n=>n.endsWith('Foot')))
   if(name==='Hand.L')assert(d.joints.some(n=>n.includes('Thumb'))&&d.joints.some(n=>n.includes('Little')))
   if(name==='Sweatshirt_Raglan')assert(d.joints.some(n=>n.includes('Arm')))
   assert(d.maxError<1e-6)
 }
 readout.pocketJoints=info.parts.Sweatshirt_Pocket.joints
 const pose=options=>{
   frame({...base,...options})
   scene.updateMatrixWorld(true)
   for(const m of meshes)m.skeleton.update()
 }
 const face=get('Face')
 readout.morphs={}
 for(const [name,i] of Object.entries(face.morphTargetDictionary)){
  const a=face.geometry.morphAttributes.position[i];let peak=0
  for(let j=0;j<a.count;j++)peak=Math.max(peak,vec.fromBufferAttribute(a,j).length())
  assert(peak>1e-5,name)
  readout.morphs[name]=mm(peak)
 }
 assert.equal(Object.keys(readout.morphs).length,11)
 pose({time:3.31})
 for(const k of ['blink.L','blink.R'])assert(face.morphTargetInfluences[face.morphTargetDictionary[k]]>.99)
 const spans=[]
 for(const length of [.45,1,1.38]){
  pose({tail:length})
  const tail=get('Ponytail')
  let min=Infinity,max=-Infinity
  for(let i=0;i<tail.geometry.attributes.position.count;i++){
   const {y}=tail.getVertexPosition(i,vec)
   min=Math.min(min,y);max=Math.max(max,y)
  }
  spans.push(mm(max-min))
 }
 assert(spans[2]-spans[0]>180)
 readout.tailSpanMm=spans
 const body=get('Body'),a=body.geometry.attributes.position
 const soles=[],boot=[]
 for(let i=0;i<a.count;i++){
   vec.fromBufferAttribute(a,i)
   if(vec.y<.012)soles.push(i)
   if(vec.y<.13&&vec.x<0)boot.push(i)
 }
 let floorError=0
 for(const passenger of [false,true]){
   pose({sit:1,driving:true,passenger})
   const y=Math.min(...soles.map(i=>body.getVertexPosition(i,vec).y))
   floorError=Math.max(floorError,Math.abs(y+.4935-seatHipY-.2345))
   const left=xyz(get('leftHand')),right=xyz(get('rightHand'))
   if(passenger)assert(Math.max(left.z,right.z)<.27)
   else assert(Math.min(left.z,right.z)>.34)
 }
 readout.cabinFloorMm=mm(floorError)
 const trace=[]
 for(let i=0;i<=40;i++){
   pose({kick:i/40})
   let z=-Infinity,p
   for(const j of boot){
     body.getVertexPosition(j,vec)
     if(vec.z>z){z=vec.z;p=vec.toArray()}
   }
   trace.push(p.map(n=>tidy(n,5)))
 }
 samples.push(trace)
 readout.kickZMm=mm(Math.max(...trace.slice(13,24).map((p,i)=>Math.abs(p[2]-kickToe((i+13)/40)[2]))))
 // For each retained, non-degenerate garment edge compare posed length to
 // source length. Report extremes with model-space source point and face ID.
 // A large compression is not equivalent to self-intersection.
 const packs=[],seams=[],same=new Map(),categories=[]
 function zone(name,x,y){
   if(name.includes('Pocket'))return name
   if(name.startsWith('Denim'))return 'trousers'
   if(name.startsWith('Sweatshirt')){
     if(Math.abs(x)>.095&&y>1.07)return 'shoulder'
     if(Math.abs(x)>.145)return 'sleeve'
     return 'torso'
   }
 }
 for(const mesh of meshes){
   if(!['Body','Jacket','Pants','Hair'].includes(mesh.name))continue
   const g=mesh.geometry,coords=g.attributes.position,idx=g.index
   const rangesForMesh=ranges[mesh.name]
   const subset=[],groups=[],edges=[]
   const posed=new Float32Array(coords.count*3)
   let part=0
   for(let i=0;i<coords.count;i++){
    if(rangesForMesh[part+1]?.start===i)part++
    const name=rangesForMesh[part].name
    if(!/^(Sweatshirt|Denim)/.test(name))continue
    const p=vec.fromBufferAttribute(coords,i)
    groups[i]=[name,zone(name,p.x,p.y)]
    subset.push(i)
    const id=name.split('_')[0].slice(0,5)+p.toArray().map(x=>Math.round(x*1e6)).join('/')
    if(same.has(id))seams.push([same.get(id),[posed,i]])
    else same.set(id,[posed,i])
   }
   const seen=new Set()
   for(let i=0;i<idx.count;i++){
     const u=idx.getX(i),v=idx.getX(i%3===2?i-2:i+1)
     if(!groups[u])continue
     const edge=Math.min(u,v)*coords.count+Math.max(u,v)
     if(seen.has(edge))continue
     seen.add(edge)
     const L=Math.hypot(coords.getX(u)-coords.getX(v),coords.getY(u)-coords.getY(v),coords.getZ(u)-coords.getZ(v))
     if(L<.0025)continue
     const [panel,category]=groups[u]
     if(!categories.includes(category))categories.push(category)
     edges.push({u,v,L,category,panel,face:Math.floor(i/3)})
   }
   packs.push({mesh,coords,subset,edges,posed})
 }
 let worstSeam=0,evaluated=0
 const zones=Object.fromEntries(categories.map(k=>[k,{min:Infinity,max:0,maxAddedMm:0,count:0,outlier:0,bins:new Uint32Array(501)}]))
 function measure(label){
   evaluated++
   for(const {mesh,coords,subset,edges,posed} of packs){
    for(const i of subset)mesh.getVertexPosition(i,vec).toArray(posed,3*i)
    for(const e of edges){
      const u=3*e.u,v=3*e.v
      const dx=posed[u]-posed[v],dy=posed[u+1]-posed[v+1],dz=posed[u+2]-posed[v+2]
      const L=Math.sqrt(dx*dx+dy*dy+dz*dz),ratio=L/e.L,q=zones[e.category]
      const log=()=>({pose:label,mesh:mesh.name,panel:e.panel,face:e.face,vertices:[e.u,e.v],
       xyz:vec.fromBufferAttribute(coords,e.u).toArray().map(x=>tidy(x,5)),beforeMm:mm(e.L),afterMm:mm(L)})
      q.count++;if(ratio>1.5||ratio<.5)q.outlier++
      q.bins[Math.min(500,Math.round(ratio*100))]++
      if(ratio<q.min){q.min=ratio;q.shortest=log()}
      if(ratio>q.max){q.max=ratio;q.longest=log()}
      if((L-e.L)*1000>q.maxAddedMm){q.maxAddedMm=(L-e.L)*1000;q.mostAdded=log()}
    }
   }
   for(const [[a,i],[b,j]] of seams)
     worstSeam=Math.max(worstSeam,Math.hypot(a[3*i]-b[3*j],a[3*i+1]-b[3*j+1],a[3*i+2]-b[3*j+2]))
 }
 for(const [label,parameters] of Object.entries({idle:{},wave:{wave:.41},carry:{carry:1},
   crouch:{crouch:1},kick:{kick:.52},jump:{air:1},vault:{vault:.45},seat:{sit:1},
   left:{sit:1,driving:true,steer:.68},right:{sit:1,driving:true,steer:-.68},
   passenger:{sit:1,driving:true,passenger:true}})){
   for(let i=0;i<18;i++)pose(parameters)
   measure(label)
 }
 for(let i=0;i<28;i++){
   pose({speed:5.82,time:i/60,travel:i*5.82/60})
   if(i>8&&i%4===0)measure('run:'+i)
 }
 // Include all the auxiliary crease joints in continuity checks. A palm
 // can be still while a shortest-path midpoint flips the sleeve inside out.
 const series={}
 for(const action of ['wave','kick','vault','jump','wheel','crouch','seat','run']){
   let peak=0,bone,at
   const last=bones.map(()=>new Quaternion())
   for(let i=0;i<=120;i++){
     const t=i/120
     const f=action==='jump'?{air:Math.min(1,8*t,8*(1-t)),vy:5.48-10.96*t}:
       action==='wheel'?{sit:1,driving:true,steer:.68*Math.cos(Math.PI*t)}:
       action==='run'?{speed:5.85,travel:11.7*t}:action==='seat'?{sit:t}:{[action]:t}
     if(!i)for(let j=0;j<70;j++)pose(f)
     pose(f)
     for(const [j,b] of bones.entries()){
       const d=b.quaternion.angleTo(last[j])*180/Math.PI
       if(i&&d>peak){peak=d;bone=b.name;at=i}
       last[j].copy(b.quaternion)
     }
   }
   series[action]={samples:121,maxStepDeg:tidy(peak),bone,at}
   assert(peak<90,JSON.stringify(series[action]))
 }
 readout.continuity=series
 const pants=get('Pants'),pA=pants.geometry.attributes.position
 const kneeIds=[],shoeIds=[]
 for(let j=0;j<pA.count;j++)if(pA.getY(j)>.4&&pA.getY(j)<.56)kneeIds.push(j)
 for(let j=0;j<a.count;j++)if(a.getY(j)<.131)shoeIds.push(j)
 const steps=[]
 for(const rail of rails)for(const reverse of [false,true]){
   const {side,rear,door}=rail
   const passenger=side<0||rear,tag=door.glassSide+(reverse?'-exit':'-enter')
   const car=new Motor(0,0,0,0)
   const landing=new Vector3().fromArray(door.exit)
   const start=passenger||reverse?landing:{x:1.6*side,y:0,z:-.5}
   const actor={x:start.x,y:start.y,z:start.z,speed:0,travel:0,place(p){this.x=p.x;this.y=p.y;this.z=p.z}}
   let angle=0,armAngle=0,footError=0,handError=0,footFrames=0,handFrames=0,legPeak,armPeak
   const names=bones.map(b=>b.name)
   let sill=Infinity,sillStep,knee=-Infinity,kneeStep,soleY=Infinity
   const last=names.map(()=>new Quaternion())
   const handIndex=ranges.Body.findIndex(k=>k.name==='Hand.'+(side===1?'R':'L'))
   assert(handIndex>=0)
   const handVertices=[],palmVertices=[]
   const wristY=rig.joints.find(j=>j.name===(side===1?'right':'left')+'Hand').position[1]
   for(let i=ranges.Body[handIndex].start;i<(ranges.Body[handIndex+1]?.start??a.count);i++){
     handVertices.push(i)
     const y=wristY-a.getY(i)
     if(y>.028&&y<.074)palmVertices.push(i)
   }
   const outside=ranges.Body.findIndex(k=>k.name==='Hand.'+(side===1?'L':'R'))
   const closeIds=[]
   for(let i=ranges.Body[outside].start;i<(ranges.Body[outside+1]?.start??a.count);i++)closeIds.push(i)
   const surface={handle:[],roofRail:[],innerPanel:[]}
   for(let i=0;i<=60;i++){
     const t=(reverse?60-i:i)/60
     board(car,actor,t,side,start,landing,0,reverse,rear)
     const hold=supports(actor,car,side,t,landing,rear)
     pose({...hold,sit:actor.sit,driving:true,passenger,rear,side,travel:actor.travel,
       speed:passenger||t>.31?0:actor.speed,time:i/60})
     names.forEach((name,j)=>{
        const q=get(name).quaternion
        if(i&&t>.32){
          const d=q.angleTo(last[j])*180/Math.PI
          if(/Leg|Foot|HipFold|KneeFold/.test(name)){if(d>angle){angle=d;legPeak={name,t:tidy(t,4)}}}
          else if(d>armAngle){armAngle=d;armPeak={name,t:tidy(t,4)}}
        }
        last[j].copy(q)
     })
     if(t>=.48){
       // Signed vertical clearance in the sill strip, with shoes measured
       // on the rendered vertex stream after the two-bone solve.
       for(const id of shoeIds){
         const p=body.getVertexPosition(id,vec).applyAxisAngle(Y,actor.yaw).add(actor)
         if(Math.abs(p.x)>.851&&Math.abs(p.x)<.955){
           const clearance=p.y-door.sill[1]
           if(clearance<sill){sill=clearance;sillStep=tidy(t,4)}
         }
         if(t===1)soleY=Math.min(soleY,p.y)
       }
       if(rear&&t>=.58){
         for(const id of kneeIds){
           const p=pants.getVertexPosition(id,vec).applyAxisAngle(Y,actor.yaw).add(actor)
           if(Math.abs(p.x)>.61||Math.abs(p.x)<.17)continue
           if(p.z>knee){knee=p.z;kneeStep=tidy(t,4)}
         }
       }
     }
     if(hold.plantWeight>.9999){
       const foot=xyz(get((side===1?'left':'right')+'Foot'))
       footError=Math.max(footError,foot.distanceTo(vec.fromArray(hold.plant)))
       footFrames++
     }
     if(hold.reachWeight>.9999){
       const hand=xyz(get((side===1?'right':'left')+'Hand'))
       handError=Math.max(handError,hand.distanceTo(vec.fromArray(hold.reach)))
       handFrames++
       const palm=t>.5
       surface[palm?'roofRail':'handle'].push(probeHand(body,palm?palmVertices:handVertices,actor,rail,t,palm))
     }
     if(hold.closeWeight>.9999)surface.innerPanel.push(probeHand(body,closeIds,actor,rail,t,false,true))
     if(!reverse&&i>12&&(i%4===0||i===42||i===46))measure(tag+':'+i+'/60')
   }
   assert(surface.handle.length&&surface.roofRail.length&&surface.innerPanel.length)
   assert(Number.isFinite(sill)&&Number.isFinite(soleY))
   assert(Math.max(armAngle,angle)<90,tag+' rotational discontinuity')
   steps.push({tag,side,sillMm:mm(sill),sillStep,soleFloorMm:mm(soleY-carRig.floor),
     ...(rear?{kneeFrontZMm:mm(knee),kneeStep}:{}),maxLegStepDeg:tidy(angle),maxArmStepDeg:tidy(armAngle),legPeak,armPeak,
     footFrames,handFrames,maxPlantMm:mm(footError),maxReachMm:mm(handError),surface})
 }
 readout.boarding=steps
 readout.garment={testedPoses:evaluated,retainedSeamPairs:seams.length,maxSeamErrorMm:mm(worstSeam),zones}
 for(const data of Object.values(zones)){
   let n=0
   for(let i=0;i<data.bins.length;i++){
     n+=data.bins[i]
     if(n>=data.count*.99){data.p99=i/100;break}
   }
   delete data.bins
   data.min=tidy(data.min);data.max=tidy(data.max);data.maxAddedMm=tidy(data.maxAddedMm)
   data.outlierPercent=tidy(data.outlier/data.count*100)
 }
 save('check-'+entry.file.replace('.glb','.json'),readout)
 console.log(entry.file,readout.cabinFloorMm,readout.kickZMm,readout.garment.maxSeamErrorMm,
   Object.fromEntries(Object.entries(zones).map(([name,q])=>[name,[q.p99,q.max,q.outlierPercent]])))
 if(entry.file==='ning.glb')console.log(zones.shoulder.longest)
}
const trace=samples[0].map((p,i)=>p.map((_,j)=>tidy(samples.reduce((sum,list)=>sum+list[i][j],0)/samples.length,4)))
save('toe-samples.json',{cadence:.025,samples,meanXYZ:trace})

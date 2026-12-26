// SPDX-License-Identifier: MIT
// Offline retargeting. Input origin, anatomical axes, segment lengths and
// parent frames are resolved before clips are bound to Three.AnimationMixer.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}})
const dir='local/v15/rebind/',lib='local/v15/library/'
const json=f=>JSON.parse(readFileSync(dir+f,'utf8'))
const joints=json('bind/rig.json').joints
const vec=(...a)=>new T.Vector3(...a),Q=()=>new T.Quaternion()
const bind=Object.fromEntries(joints.map(j=>[j.name,vec(...j.position)]))
const sides=['left','right']
const map={hips:'pelvis',spine:'spine_01',chest:'spine_02',upperChest:'spine_03',neck:'neck_01',head:'Head'}
for(const s of sides)for(const [k,n] of Object.entries({Shoulder:'clavicle',UpperArm:'upperarm',LowerArm:'lowerarm',Hand:'hand',UpperLeg:'thigh',LowerLeg:'calf',Foot:'foot',Toes:'ball'}))map[s+k]=n+'_'+s[0]
const names=Object.keys(map)
const clips={}
const between=(a,b)=>b.clone().sub(a).normalize()
const align=(a,b)=>Q().setFromUnitVectors(a.clone().normalize(),b.clone().normalize())
const follow=(q,a,b)=>align(a.clone().applyQuaternion(q),b).multiply(q)
const axis=(x,y,z)=>Q().setFromEuler(new T.Euler(x,y,z,'YXZ'))
const norm=(x,a,b)=>Math.max(0,Math.min(1,(x-a)/(b-a)))
function torso(left,right,from,to){
 const x=between(right,left),z=x.clone().cross(between(from,to)).normalize(),y=z.clone().cross(x)
 return Q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
}
// A transition is a single take. Align its stationary end with C02's
// supported resting pelvis, not the origin of the donor's capture volume.
const transitions=['lower','launch','halt','pivotL','pivotR']
function cmu(v,i,name){
 const f=v.frames[i],p=Object.fromEntries(v.keys.map((key,n)=>[key,vec(...f.slice(3*n,3*n+3))]))
 const centre=p.leftHip.clone().lerp(p.rightHip,.5)
 const waist=torso(p.leftHip,p.rightHip,centre,p.chest)
 const rib=torso(p.leftShoulder,p.rightShoulder,p.spine,p.neck)
 const q={hips:waist,spine:waist.clone().slerp(rib,.32),chest:waist.clone().slerp(rib,.77),upperChest:rib}
 q.head=follow(Q().slerp(rib,.35),vec(0,1,.17),between(p.head,p.crown))
 q.neck=rib.clone().slerp(q.head,.6)
 for(const s of sides){
   const side=s==='left'?1:-1
   const line=(a,b)=>between(p[s+a],p[s+b]),rest=(a,b)=>between(bind[s+a],bind[s+b])
   // Preserve the actor's elbow plane. Deriving each arm segment from a
   // separate shortest arc would flip the wrist at the top of a wave.
   const upper=line('Shoulder','Elbow'),lower=line('Elbow','Wrist')
   upper.x+=side*.048;upper.normalize()
   q[s+'Shoulder']=rib.clone()
   q[s+'UpperArm']=follow(rib,rest('UpperArm','LowerArm'),upper)
   q[s+'LowerArm']=follow(q[s+'UpperArm'],rest('LowerArm','Hand'),lower)
   const hand=q[s+'LowerArm'].clone()
   if(name==='wave'&&s==='right'){
     const weight=norm(p.rightWrist.y-p.rightShoulder.y,-.22,.09)
     const up=lower.clone().lerp(vec(0,1,.04),.16).normalize()
     // Fingers up, palm facing out from the body.
     const face=vec(0,0,1)
     const palm=face.addScaledVector(up,-up.dot(face)).normalize()
     const x=palm.clone().cross(up).normalize()
     const ready=Q().setFromRotationMatrix(new T.Matrix4().makeBasis(palm,up.negate(),x.negate()))
     hand.slerp(ready,weight)
   }
   q[s+'Hand']=hand
   q[s+'UpperLeg']=follow(waist,rest('UpperLeg','LowerLeg'),line('Hip','Knee'))
   q[s+'LowerLeg']=follow(q[s+'UpperLeg'],rest('LowerLeg','Foot'),line('Knee','Ankle'))
   const shoe=line('Heel','Toe')
   // The toe is below the heel on recovery. Near a vertical foot the
   // projection can point behind the runner. Derive pitch in the sagittal
   // plane and blend the heading toward the pelvis as the lever shortens.
   const pitch=Math.atan2(-shoe.y,shoe.z)+.14
   const heading=Math.atan2(shoe.x,Math.max(.5,shoe.z))*.7*norm(shoe.z,.05,.72)
   const turning=name==='pivotL'||name==='pivotR'
   // A planted boot can face 60 degrees away from a turning pelvis.
   const turnPitch=Math.atan2(-shoe.y,Math.hypot(shoe.x,shoe.z))+.062
   q[s+'Foot']=turning?axis(turnPitch,Math.atan2(shoe.x,shoe.z),0):axis(Math.min(1.57,Math.max(-.32,pitch)),Math.max(-.22,Math.min(.22,heading)),0)
   q[s+'Toes']=q[s+'Foot'].clone().slerp(axis(0,0,0),norm(pitch,.18,.66)*.81)
 }
 const root=vec(centre.x*.88,centre.y*.93,-.086+(centre.z-.034)*.88)
 const forward=name==='run'?.245:name==='jog'?.135:name==='walk'?.067:name==='rest'?.06:0
 if(forward){
   for(const part of ['spine','chest','upperChest','neck','head'])q[part].premultiply(axis(forward*(part==='head'?.67:1),0,0))
   for(const side of sides){
     for(const part of ['UpperArm','LowerArm','Hand'])q[side+part].premultiply(axis(forward*.42,0,0))
   }
 }
 if(name==='leap'){
   const t=norm(i,21,50)
   root.y=(centre.y-.246*4*t*(1-t))*.89
   root.z=bind.hips.z+(centre.z-.04)*.51
 }
 if(name==='jump'){
   const t=norm(i,80,111),dy=Math.max(0,.381*4*t*(1-t))
   root.y=(centre.y-dy)*.855
   root.z=bind.hips.z+(centre.z-.073)*.74
 }
 if(transitions.includes(name)){
   const home=v.frames[name==='halt'?v.frames.length-1:0]
   const at=(row,key)=>vec(...row.slice(v.keys.indexOf(key)*3,v.keys.indexOf(key)*3+3))
   const ref=at(home,'leftHip').lerp(at(home,'rightHip'),.5)
   const leg=bind.leftUpperLeg.distanceTo(bind.leftLowerLeg)+bind.leftLowerLeg.distanceTo(bind.leftFoot)
   const donor=at(home,'leftHip').distanceTo(at(home,'leftKnee'))+at(home,'leftKnee').distanceTo(at(home,'leftAnkle'))
   root.copy(centre).sub(ref).multiplyScalar(leg/donor)
   // The capture's heels stay planted in lower. Keep the actual backwards
   // hip shift, and let the game's sole constraints resolve the shoe height.
   root.add(vec(0,.812,bind.hips.z))
 }
 if(name==='wave'){
   root.x=(centre.x-.06)*.25
 }
 return {root,q}
}
const hash=b=>createHash('sha256').update(b).digest('hex')
async function asset(f){
 const b=readFileSync(lib+f)
 const a=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
 return {...a,sha:hash(b)}
}
const base=await asset('UAL1_Standard.glb'),climb=await asset('KinemIQ/GLB/Move_climb_up_1_m.glb')
assert.equal(base.sha,'69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997')
function source(scene){
 const rot={},pos={}
 for(const [key,b] of Object.entries(map)){
   const j=scene.getObjectByName(b)
   rot[key]=j.getWorldQuaternion(Q())
   pos[key]=j.getWorldPosition(vec())
 }
 return {rot,pos}
}
const rest=source(base.scene)
function sample(asset,name,t){
 const a=asset.animations.find(x=>x.name===name)??asset.animations[0]
 const m=asset.mixer??=new T.AnimationMixer(asset.scene)
 const track=m.clipAction(a)
 if(!track.isRunning()){m.stopAllAction();track.play()}
 m.setTime(Math.min(a.duration-.00001,t))
 asset.scene.updateMatrixWorld(true)
 return source(asset.scene)
}
const relaxed=sample(base,'Idle_Loop',0)
function artist(asset,name,t){
 const {rot,pos}=sample(asset,name,t),q={}
 for(const n of names){
   const arm=/Arm|Hand/.test(n)
   const ref=arm?relaxed:rest
   const delta=rot[n].clone().multiply(ref.rot[n].clone().invert())
   if(n.endsWith('Shoulder'))q[n]=q.upperChest.clone().slerp(delta,.57)
   else if(arm){
     // Source's static T pose and target's relaxed pose have different
     // radial axes. Use a shared relaxed sample to resolve the forearm twist.
     const upper=n.endsWith('UpperArm')
     const side=n.startsWith('left')?'left':'right'
     const a=side+(upper?'UpperArm':'LowerArm'),b=side+(upper?'LowerArm':'Hand')
     const u=between(ref.pos[a],ref.pos[b])
     u.x*=.68;u.normalize()
     q[n]=delta.multiply(align(between(bind[a],bind[b]),u))
   }else q[n]=delta
 }
 const root=bind.hips.clone().add(pos.hips.clone().sub(rest.pos.hips).multiplyScalar(.887))
 if(asset===climb){
   // The character motor owns the traversed ledge displacement.
   const u=t/asset.animations[0].duration
   const smooth=x=>x*x*(3-2*x)
   root.z=bind.hips.z+(pos.hips.z-.7*smooth(norm(u,.2,1)))*.65
   root.y=bind.hips.y+(pos.hips.y-.917-1.04*smooth(norm(u,0,.72)))*.81
 }
 return {root,q}
}
const round=x=>Math.round(x*1e5)/1e5
function bake(key,records,duration,meta){
 const tracks=[]
 const last=records.length-1
 const times=records.map((_,i)=>round(duration*i/last))
 for(const prop of ['root',...names]){
   const values=[]
   for(const f of records){
     const data=prop==='root'?f.root:f.q[prop].normalize()
     assert.ok(data.toArray().every(Number.isFinite))
     values.push(...data.toArray().map(round))
   }
   const typ=prop==='root'?T.VectorKeyframeTrack:T.QuaternionKeyframeTrack
   tracks.push(new typ(prop==='root'?'hips.position':prop+'.quaternion',times,values))
 }
 const clip=new T.AnimationClip(key,round(duration),tracks)
 assert.ok(clip.validate())
 clips[key]={meta,duration:clip.duration,tracks:clip.tracks.map(t=>({name:t.name,values:Array.from(t.values,round)}))}
}
const cmus=json('performances.json')
for(const key of ['walk','jog','run','low','rest','wave','jump','crouch','sit','kick','leap',...transitions]){
 const v=cmus[key],records=v.frames.map((_,i)=>cmu(v,i,key))
 if(key==='rest'){
   records.push(...records.slice(1,-1).reverse())
   v.duration=records.length/60
 }
 if(v.loop)records.push(records[0])
 const timing=transitions.includes(key)?{
    rate:v.rate,events:v.events,sourceRange:v.sourceRange,sourceRate:v.sourceRate,
    travelM:v.travelM,yawRad:v.yawRad
 }:null
 bake(key==="jump"||key==="sit"?"capture-"+key:key,records,v.duration,{source:v.source,sha:v.sha256,stride:v.stride,loop:v.loop,...timing})
}
for(const [key,name] of Object.entries({idle:'Idle_Loop',stroll:'Walk_Loop',formal:'Walk_Formal_Loop',sprint:'Sprint_Loop',sneak:'Crouch_Fwd_Loop',squat:'Crouch_Idle_Loop',jump:'Jump_Start',air:'Jump_Loop',land:'Jump_Land',sit:'Sitting_Idle_Loop',vault:'Move_climb_up_1_m'})){
 const asset=key==='vault'?climb:base
 const clip=asset.animations.find(a=>a.name===name)??(key==='vault'?asset.animations[0]:null)
 assert.ok(clip)
 const n=Math.round(clip.duration*60)
 bake(key,Array.from({length:n+1},(_,i)=>artist(asset,name,i*clip.duration/n)),clip.duration,{source:name,sha:asset.sha,loop:name.endsWith('Loop')})
}
const bytes=gzipSync(JSON.stringify(clips),{level:9})
writeFileSync(dir+'motions.bin',bytes)
writeFileSync(dir+'motions.json',JSON.stringify(Object.fromEntries(Object.entries(clips).map(([k,c])=>[k,{...c.meta,duration:c.duration,frames:c.tracks[0].values.length/3}])),null,2))
console.log(hash(bytes),bytes.length,Object.keys(clips).join(' '))

// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Box3,DoubleSide,Euler,Line3,Mesh,PerspectiveCamera,Quaternion,Ray,Raycaster,Scene,SkinnedMesh,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {loadSources} from '../src/content/load'
import {basePortrait} from '../src/content/portrait'
import type {Pack,Vec} from '../src/content/schema'
import {PeerView} from '../src/online/peers'
import type {RoomActor,RoomVehicle} from '../src/online/types'
import {seatPose} from '../src/online/vehiclePose'
import {seatsFor} from '../src/online/vehicleSeats'
import {rimHandoff} from '../src/systems/cabin'
import {handwheel} from '../src/systems/steering'
import {createAvatar,type AvatarFrame} from '../src/view/avatar'
import {readCage} from '../src/view/atelier/cage'

const fleet=loadSources('campus').flatMap(({data})=>(data as Pack).entities).filter(e=>e.ride)
const model=(file:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+file+'.gz'))).buffer
const body=model('player.bin')
const vehicle=(id:string,patch:Partial<RoomVehicle>={}):RoomVehicle=>({id,driver:'one',passengers:['two'],
  p:[15.4,3.92,-19.7],yaw:-2.76,pitch:.17,roll:-.12,steer:.35,speed:3.8,travel:21.7,...patch})
const frame=():AvatarFrame=>({action:'free',dt:1/60,time:0,contact:0,grounded:false,
  speed:0,strafe:0,vertical:0,charge:0,release:0,steer:0,pitch:0,held:null,carry:null,ride:null})
type Pose=Pick<RoomVehicle,'p'|'pitch'|'yaw'|'roll'>
const rotation=(v:Pose)=>new Euler(v.pitch,v.yaw,v.roll,'YXZ')
const world=(v:Pose,p:Vec)=>new Vector3(...p).applyEuler(rotation(v)).add(new Vector3(...v.p))
const near=(a:Vector3,b:Vector3,tol=1e-6)=>assert(a.distanceTo(b)<tol,JSON.stringify([a,b]))
function occupant(id:string,index:number,patch?:Partial<RoomVehicle>,f=frame(),driverLook?:string){
  const v=vehicle(id,patch),e=fleet.find(e=>e.id===id)!
  const root=seatPose(e,v,index,f,driverLook)
  assert(root,id+' seat '+index)
  return {root,f,v,e,s:e.ride!}
}

test('room / every supported seat follows the actual chassis on a banked incline',()=>{
  let count=0
  for(const e of fleet){
    const layout=seatsFor(e.id)
    if(!layout)continue
    const v=vehicle(e.id),f=frame()
    for(const [i,p] of [layout.driver,...layout.passengers].entries()){
      const root=seatPose(e,v,i-1,f)
      assert(root,e.id+' '+i)
      assert.equal(f.contact,1);assert.equal(f.grounded,true)
      if(f.cart)continue
      assert.deepEqual(rotation(root),rotation(v))
      const local:Vec=f.ride?.seat??[0,f.sitting!.height,0]
      near(world(root,local),world(v,p))
      assert.equal(!!f.sitting,!f.ride)
      count++
    }
  }
  assert(count>300)
})

test('room / steering forks, yoke, low saloons, trikes and coach handwheels use authored pivots',()=>{
  for(const id of ['fleet.blue','fleet.yellow','fleet.gale','fleet.orchard','fleet.arrow','fleet.so7','fleet.coach.yuehan','fleet.zijing']){
    for(const steer of [-.48,0,.48]){
      const {s,v,f,root}=occupant(id,-1,{steer})
      const ride=f.ride!,rim=ride.cabin?.rim,pivot=new Vector3(...s.steeringPivot!)
      assert.equal(!!rim,!!s.cabin&&!s.cabin.trike,id)
      assert.equal(!!ride.cabin?.lowSeat,!!s.cabin?.door&&s.cabin.steps.length<2)
      assert.equal(!!rim?.yoke,!!s.cabin?.yoke)
      for(const side of [-1,1]){
        const grip=new Vector3(...s.grip)
        if(side<0)grip.x=2*s.seat[0]-grip.x
        const angle=rim?rimHandoff(handwheel(s,steer),side,rim.yoke).turn:steer
        grip.sub(pivot).applyAxisAngle(new Vector3(...s.steeringAxis).normalize(),angle).add(pivot)
        near(world(root,side<0?ride.leftGrip:ride.rightGrip),world(v,grip.toArray()))
      }
      near(world(root,ride.rightRest),world(v,s.deck?.rear??s.foot))
    }
  }
})

test('room / pedal position respects coasting, reverse travel and a zero crank angle',()=>{
  const cycle=(patch:Partial<RoomVehicle>)=>occupant('fleet.cycle',-1,patch).f.ride!
  const rest=cycle({crank:0}),rotated=cycle({crank:Math.PI/2})
  assert.deepEqual(rest,cycle({crank:0,travel:103}))
  assert.deepEqual(rest,cycle({travel:0}))
  assert.notDeepEqual(rest.leftRest,rotated.leftRest)
  assert.notDeepEqual(rest.rightRest,rotated.rightRest)
  const {s}=occupant('fleet.cycle',-1)
  assert.deepEqual(cycle({travel:-s.wheelRadius*s.pedals!.ratio*Math.PI/2}),rotated)
  assert.equal(occupant('fleet.blue',-1,{speed:0}).f.still,1)
})

test('room / passenger feet and hands follow the pillion through a turn',()=>{
  const avatar=createAvatar(body)
  try{
    let tick=0
    for(const id of ['fleet.blue','fleet.yellow','fleet.moped']){
      for(const i of [-1,0]){
        for(const steer of [-.4,0,.4]){
          const {f,root,v}=occupant(id,i,{steer})
          const ride=f.ride!
          avatar.root.position.fromArray(root.p);avatar.root.rotation.copy(rotation(root))
          for(let t=0;t<16;t++){f.time=tick++*f.dt;avatar.update(f)}
          if(i===0){
            assert.equal(f.steer,0)
            assert.equal(f.passengerHands,'waist')
            assert.deepEqual(ride.seat,[0,seatsFor(id)!.passengers[0][1],0])
            const opposite=occupant(id,i,{steer:-steer}).f.ride!
            assert.deepEqual(ride.leftRest,opposite.leftRest)
            assert.deepEqual(ride.rightRest,opposite.rightRest)
            assert(Math.abs(ride.leftGrip[0]+opposite.rightGrip[0])<1e-6)
            if(id!=='fleet.moped')near(world(root,ride.rightRest),world(v,[.168,.211,.39]),.002)
          }
          for(const k of ['L','R'] as const){
            const hand=avatar.rig[`hand${k}`]
            const palm=new Vector3(0,-.071,0).applyQuaternion(hand.quaternion).add(hand.position)
            if(i===0)palm.x+=k==='L'?.053:-.053
            else palm.y-=.039
            near(palm,new Vector3(...(k==='L'?ride.leftGrip:ride.rightGrip)),.009)
            const ankle=new Vector3(...(k==='L'?ride.leftRest:ride.rightRest)).add(new Vector3(0,.108,.076))
            near(avatar.rig[`foot${k}`].position,ankle,.003)
          }
        }
      }
    }
  }finally{avatar.dispose()}
})

type Person=ReturnType<typeof createAvatar>
function posePerson(person:Person,id:string,index:number,v:Partial<RoomVehicle>,looking=0,driverLook?:string){
  const {f,root}=occupant(id,index,v,frame(),driverLook)
  person.root.position.fromArray(root.p);person.root.rotation.copy(rotation(root))
  f.looking=looking
  for(let i=0;i<15;i++){f.time=i*f.dt;person.update(f)}
  person.root.updateMatrixWorld(true)
}

// Signed clearance from the actual skinned fingers to the driver's shirt
// or the passenger's own trousers. Work in the receiving mesh's axes so
// the same projection works on a banked road or a rotated seat.
function handGaps(rider:Person,driver?:Person){
  const hand=rider.root.getObjectByName('player-skin') as SkinnedMesh
  const body=driver?driver.root.getObjectByName('player-skin') as SkinnedMesh:hand
  const {position:p,sleeve}=body.geometry.attributes,index=body.geometry.index!
  const surface:(Vector3|undefined)[]=[],hands:Vector3[][]=[[],[]]
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)
    if(sleeve.getX(i)<.1&&(driver?y>.85&&y<1.29:y>.35&&y<.91))
      surface[i]=body.getVertexPosition(i,new Vector3())
    if(y<.91&&sleeve.getX(i)>.95){
      const point=hand.getVertexPosition(i,new Vector3())
      if(driver)body.worldToLocal(hand.localToWorld(point))
      hands[p.getX(i)<0?0:1].push(point)
    }
  }
  const ray=new Ray(),hit=new Vector3(),gaps=[Infinity,Infinity]
  const boxes=hands.map(points=>new Box3().setFromPoints(points))
  const lateral=driver?'y':'x'
  for(let i=0;i<index.count;i+=3){
    const a=surface[index.getX(i)],b=surface[index.getX(i+1)],c=surface[index.getX(i+2)]
    if(!a||!b||!c)continue
    const lo=Math.min(a[lateral],b[lateral],c[lateral]),hi=Math.max(a[lateral],b[lateral],c[lateral])
    const front=Math.min(a.z,b.z,c.z),back=Math.max(a.z,b.z,c.z)
    for(let j=0;j<2;j++){
      const {min,max}=boxes[j]
      if(hi<min[lateral]||lo>max[lateral]||back<min.z||front>max.z)continue
      ray.direction.set(driver?(j?-1:1):0,driver?0:-1,0)
      for(const point of hands[j]){
        if(point[lateral]<lo||point[lateral]>hi||point.z<front||point.z>back)continue
        ray.origin.copy(point).addScaledVector(ray.direction,-.4)
        if(ray.intersectTriangle(a,b,c,false,hit))
          gaps[j]=Math.min(gaps[j],hit.sub(point).dot(ray.direction))
      }
    }
  }
  return gaps
}

function wristAngle(person:Person,k:'L'|'R'){
  const h=person.rig[`hand${k}`]
  const forearm=h.position.clone().sub(person.rig[`elbow${k}`].position)
  return new Vector3(0,-1,0).applyQuaternion(h.quaternion).angleTo(forearm)
}

test('room / open palms follow the driver’s shirt, including the weight shift at a stop',()=>{
  const driver=createAvatar(body),rider=createAvatar(body)
  try{
    for(const id of ['fleet.blue','fleet.yellow','fleet.moped','clean.mint','fleet.pearl','fleet.ruby','fleet.cloud','fleet.plum']){
      for(const [speed,steer,pitch] of [[0,0,0],[.4,-.45,0],[4,.48,.17],[5,-.48,-.17]]){
        const v={speed,steer,pitch}
        posePerson(driver,id,-1,v);posePerson(rider,id,0,v)
        const gaps=handGaps(rider,driver),where=JSON.stringify({id,...v,gaps})
        assert(gaps.every(d=>d>-.012&&d<.016),where)
        for(const k of ['L','R'] as const)assert(wristAngle(rider,k)<.51,where)
      }
    }
  }finally{driver.dispose();rider.dispose()}
})

test('room / the passenger’s open hands sit on both trouser legs in high and low cabins',()=>{
  const rider=createAvatar(body)
  try{
    for(const id of ['fleet.street.teaching-sedan','fleet.street.teaching-fastback','fleet.street.teaching-wagon',
      'fleet.street.teaching-hatch','fleet.so7','fleet.cove','fleet.parcel42','fleet.zijing','fleet.coach.yuehan']){
      const seats=seatsFor(id)!.passengers
      for(const i of new Set([0,seats.length-1])){
        posePerson(rider,id,i,{},i===0?0:.6)
        const gaps=handGaps(rider),where=JSON.stringify({id,i,gaps})
        assert(gaps.every(d=>d>-.003&&d<.01),where)
        for(const k of ['L','R'] as const)assert(wristAngle(rider,k)<.56,where)
      }
    }
  }finally{rider.dispose()}
})

test('room / mixed portraits brace against the driver’s build and rest on the passenger’s own lap',()=>{
  const cage=readCage(model('atelier.bin')),driver=createAvatar(body),rider=createAvatar(body)
  const parked={speed:0,steer:0,pitch:0,roll:0}
  try{
    for(const [front,back] of [['qiao','jun'],['jun','ning'],['lin','qiao'],['ning','lin']] as const){
      driver.setPortrait(cage,{...basePortrait(front),height:176},false)
      rider.setPortrait(cage,{...basePortrait(back),height:176},false)
      for(const v of [parked,{speed:4,steer:.39,pitch:.13}]){
        posePerson(driver,'fleet.blue',-1,v)
        posePerson(rider,'fleet.blue',0,v,0,front)
        const shirt=handGaps(rider,driver)
        assert(shirt.every(d=>d>-.012&&d<.016),JSON.stringify({front,back,v,shirt}))
      }
      for(const id of ['fleet.street.teaching-sedan','fleet.zijing']){
        posePerson(rider,id,1,parked,0,front)
        const lap=handGaps(rider)
        assert(lap.every(d=>d>-.003&&d<.01),JSON.stringify({front,back,id,lap}))
      }
    }
    rider.setPortrait(undefined)
    posePerson(rider,'fleet.so7',0,parked)
    assert(handGaps(rider).every(d=>d>-.003&&d<.01))
    const standard=occupant('fleet.blue',0,parked).f.ride
    assert.deepEqual(occupant('fleet.blue',0,parked,frame(),'__proto__').f.ride,standard)
  }finally{driver.dispose();rider.dispose()}
})

test('room / the rear knee clears the supporting thigh as the front rider stops',()=>{
  const driver=createAvatar(body),passenger=createAvatar(body)
  try{
    for(const id of ['fleet.yellow','fleet.blue','fleet.moped','clean.mint']){
      for(let t=0;t<=20;t++){
        const speed=.65-.033*t
        for(const [j,a] of [driver,passenger].entries()){
          const {f,root}=occupant(id,j-1,{speed})
          a.root.position.fromArray(root.p);a.root.rotation.copy(rotation(root))
          f.time=t*f.dt;a.update(f)
        }
        const hip=driver.rig.hip.localToWorld(new Vector3(.089,0,0))
        const thigh=new Line3(hip,driver.rig.kneeR.getWorldPosition(new Vector3()))
        const knee=passenger.rig.kneeR.getWorldPosition(new Vector3())
        const clear=thigh.closestPointToPoint(knee,true,new Vector3()).distanceTo(knee)
        assert(clear>.13,id+' '+speed+' '+clear)
      }
    }
  }finally{driver.dispose();passenger.dispose()}
})

test('room / front and rear passengers clear the six actual car roofs',async()=>{
  const avatar=createAvatar(body),ray=new Raycaster(),up=new Vector3(0,1,0)
  try{
    for(const name of ['wagon','sedan','fastback','hatch','so7','cove']){
      const {scene}=await new GLTFLoader().parseAsync(model(name+'.glb'),'')
      scene.updateMatrixWorld(true)
      const roof=scene.children.filter(m=>['body','glassRoof','glassFront','glassBack','glassRear'].includes(m.name))
      for(const m of roof)if(m instanceof Mesh)m.material.side=DoubleSide
      const e=fleet.find(e=>e.view?.asset===name)!
      for(const i of [0,1,2]){
        const {f,root}=occupant(e.id,i,{p:[0,0,0],yaw:0,pitch:0,roll:0})
        avatar.root.position.fromArray(root.p);avatar.root.rotation.copy(rotation(root))
        avatar.update(f)
        const crown=avatar.rig.head.localToWorld(new Vector3(0,.21,-.044))
        ray.set(crown.clone().addScaledVector(up,-.4),up)
        const hit=ray.intersectObjects(roof).find(h=>Math.abs(h.face!.normal.y)>.22)
        assert(hit&&hit.point.y-crown.y>.005,name+' seat '+i)
      }
    }
  }finally{avatar.dispose()}
})

test('room / shuttle cushion height follows the reserved-seat mapping and passengers never drive',()=>{
  const f=occupant('fleet.so7',-1).f
  const {s,e,v,root}=occupant('fleet.zijing',0,{},f)
  const cushion=seatsFor(e.id)!.passengers[0]
  const slot=e.seat!.slots.find(t=>new Vector3(...t.at).add(new Vector3(...s.offset)).distanceTo(new Vector3(...cushion))<.001)!
  assert(slot&&slot.id!=='s01')
  assert.equal(f.action,'sit');assert.equal(f.ride,null);assert.equal(f.speed,0)
  assert.equal(f.sitting?.height,slot.height);assert.equal(f.sitting?.depth,slot.depth)
  near(world(root,[0,slot.height,0]),world(v,cushion))
})

test('room / trolley operator stays upright with hands on the rail, then sits inside the basket',()=>{
  const {f,v,s,root}=occupant('fleet.cart',-1)
  assert(f.cart);assert.equal(f.action,'free')
  assert.equal(root.pitch,0);assert.equal(root.roll,0)
  near(world(root,f.cart.centre),world(v,[0,s.grip[1],s.grip[2]]))
  const bar=new Quaternion().setFromEuler(rotation(root)).multiply(new Quaternion(...f.cart.orientation))
  assert(bar.angleTo(new Quaternion().setFromEuler(rotation(v)))<1e-6)
  const seated=occupant(v.id,-1,{cart:true,speed:-1},f)
  assert(!f.cart&&f.basketSeat?.stroke.reverse);assert.equal(f.action,'sit')
  near(world(seated.root,f.basketSeat.origin),new Vector3(...v.p))
  occupant('fleet.so7',0,{},f)
  assert.equal(f.passengerHands,'lap')
  occupant('fleet.yellow',-1,{},f)
  assert.equal(f.passengerHands,undefined)
  assert(!f.cart&&!f.basketSeat&&!f.sitting&&f.ride)
})

test('room / a stale vehicle or out-of-range seat leaves the caller’s fallback intact',()=>{
  const v=vehicle('fleet.blue'),e=fleet.find(e=>e.id===v.id)!,f=frame()
  for(const index of [-2,-.5,NaN,seatsFor(v.id)!.passengers.length])assert.equal(seatPose(e,v,index,f),undefined)
  assert.equal(seatPose(e,vehicle('fleet.yellow'),-1,f),undefined)
  assert.equal(seatPose({...e,ride:undefined},v,-1,f),undefined)
  assert.deepEqual(f,frame())
})

test('room / two peer rigs share one displayed bike and recover their stature on alighting',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),peers=new PeerView(scene,{body},true)
  const v=vehicle('fleet.blue',{p:[0,0,-6]}),e=fleet.find(e=>e.id===v.id)!
  const people:RoomActor[]=[v.driver,...v.passengers].map((id,i)=>({
    id,name:id,height:i?155:193,p:[0,0,-6],speed:v.speed,yaw:0,mode:'ride'
  }))
  const draw=(time:number)=>peers.update(time,camera,undefined,undefined,undefined,
    (id,f)=>seatPose(e,v,v.passengers.indexOf(id),f))
  try{
    peers.push(people,0)
    draw(0);draw(16)
    const a=scene.getObjectByName('room:one')!,b=scene.getObjectByName('room:two')!
    assert(a&&b)
    for(let k=2;k<16;k++){
      v.p[0]+=.03;v.yaw+=.028
      draw(k*16)
      assert.equal(a.scale.y,1);assert.equal(b.scale.y,1)
      near(a.position,new Vector3(...v.p))
      near(b.position,world(v,[0,0,seatsFor(v.id)!.passengers[0][2]]))
      assert(b.quaternion.angleTo(a.quaternion)<1e-6)
    }
    peers.push(people.map(p=>({...p,mode:'foot',speed:0})),260)
    draw(410)
    assert.equal(scene.getObjectByName('room:two'),b)
    assert.equal(a.scale.y,193/176);assert.equal(b.scale.y,155/176)
    assert.equal(b.rotation.x,0);assert.equal(b.rotation.z,0)
  }finally{peers.dispose()}
})

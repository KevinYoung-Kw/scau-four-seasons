// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import {Raycaster,Vector3,type BufferGeometry,type Mesh,type MeshStandardMaterial,type Object3D} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import type {Actor} from '../src/kernel/protocol'
import {seatsFor} from '../src/online/vehicleSeats'
import {VehicleTrim} from '../src/online/vehicleTrim'
import {guestTicks} from '../src/systems/shuttleFoot'
import {chassis} from '../src/view/vehicle/models'
import {passengerKit} from '../src/view/vehicle/passengerKit'
import {assignVehicle} from '../src/view/vehicleLighting'

async function model(asset:string){
  const bytes=gunzipSync(readFileSync('public/models/'+asset+'.glb.gz'))
  return (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'')).scene
}
const pad=(root:Object3D)=>root.getObjectByName('Room.Pillion')
const parts=(kit:Object3D)=>kit.children as Mesh<BufferGeometry,MeshStandardMaterial>[]

test('room / the removable saddle and ribbed pegs stay on the chassis under pitch, lean and wheel spin',async()=>{
  const trim=new VehicleTrim()
  for(const [asset,id] of [['blue','fleet.blue'],['yellow','fleet.yellow'],['f76Pearl','fleet.pearl'],['f76PearlNear','fleet.pearl']]){
    const mesh=chassis(await model(asset)),children=[...mesh.children]
    trim.update(id,mesh,[''])
    assert(!pad(mesh))
    trim.update(id,mesh,['rider'])
    const kit=pad(mesh)
    assert(kit&&kit.parent===mesh,asset)
    trim.update(id,mesh,['rider'])
    assert.equal(pad(mesh),kit)
    assert.equal(kit.children.length,3)
    assert(parts(kit).reduce((n,p)=>n+p.geometry.index!.count/3,0)<5000)

    // At each measured rail centre, the collar has to surround the tube
    // on both sides of the GLB, including its lower-resolution variant.
    mesh.updateMatrixWorld(true)
    const rail=asset==='blue'?[.075,.702,.5223]:asset==='yellow'?[.0528,.6515,.4466]:[.083,.637,.693]
    const normal=asset==='yellow'?new Vector3(0,0,-1):new Vector3(0,1,0)
    for(const side of [-1,1]){
      const origin=new Vector3(side*rail[0],rail[1],rail[2]).addScaledVector(normal,.021)
      const ray=new Raycaster(origin,normal.clone().negate(),0,.021)
      const tube=ray.intersectObject(mesh.getObjectByName('Frame')!,false)[0]
      const clasp=ray.intersectObject(kit,true)[0]
      assert(tube&&clasp&&tube.distance>clasp.distance&&tube.distance-clasp.distance<.008,asset)
    }

    mesh.position.set(32.7,6.4,-73)
    mesh.rotation.set(.13,1.87,-.23,'YXZ')
    mesh.getObjectByName('RearWheel')!.rotation.x=2.85
    mesh.updateMatrixWorld(true)
    const up=new Vector3(0,1,0).applyQuaternion(mesh.quaternion)
    for(const p of [seatsFor(id)!.passengers[0],[.168,.211,.390],[-.168,.211,.390]]){
      const surface=mesh.localToWorld(new Vector3().fromArray(p))
      const ray=new Raycaster(surface.clone().addScaledVector(up,.08),up.clone().negate(),0,.1)
      const hit=ray.intersectObject(kit,true)[0]
      assert(hit&&hit.point.distanceTo(surface)<.001,asset+' '+p)
    }
    trim.update(id,mesh,[])
    assert.equal(kit.parent,null)
    for(const other of ['fleet.arrow','fleet.ruby','fleet.stock.003'])trim.update(other,mesh,['rider'])
    assert.deepEqual(mesh.children,children)
  }
  trim.dispose()
})

test('room / pooled parking copies share only the accessory resources and release each once',async()=>{
  const source=await model('blue'),a=chassis(source),b=chassis(source),trim=new VehicleTrim()
  const first='fleet.stock.001',second='fleet.stock.009'
  assignVehicle(a,first)
  trim.update(first,a,['p'])
  const old=pad(a)!
  assignVehicle(a,second)
  trim.update(second,a,['q'])
  trim.reset(first)
  assert.equal(old.parent,null)
  assert(pad(a))
  assignVehicle(b,first)
  trim.update(first,b,['p'])
  trim.update(first,a,['stale'])
  const left=pad(a)!,right=pad(b)!
  assert(left&&right&&left!==right&&!pad(source))
  let disposed=0
  for(const [i,{geometry,material}] of parts(left).entries()){
    assert.equal(geometry,parts(right)[i].geometry)
    assert.equal(material,parts(right)[i].material)
    geometry.addEventListener('dispose',()=>disposed++)
    material.addEventListener('dispose',()=>disposed++)
    material.map?.addEventListener('dispose',()=>disposed++)
  }
  const replacement=chassis(source)
  trim.update(first,replacement,['p'])
  assert(!pad(b)&&pad(a)&&pad(replacement))
  assert.equal(disposed,0)
  trim.dispose()
  trim.dispose()
  assert.equal(disposed,7) // three buffers, three finishes, one shared leather map
  assert(!pad(a)&&!pad(b)&&!pad(replacement))
})

const bus='fleet.zijing'
function belts(mesh:Object3D,slot:string){
  const open=mesh.getObjectByName('Belt'+slot+'Open')!,closed=mesh.getObjectByName('Belt'+slot+'Closed')!
  return [open.visible,closed.visible,closed.scale.toArray()]
}
const latched=[false,true,[1,1,1]],released=[true,false,[1,1,1]]

test('room / raw minibus belts follow sparse room slots and recover their authored scales',async()=>{
  const trim=new VehicleTrim(),mesh=chassis(await model('s76zijing'))
  const slots=['04','02','07','10','13','03','06','09','12']
  const before=slots.map(slot=>belts(mesh,slot)),driver=belts(mesh,'00')
  trim.update(bus,mesh,[])
  assert.deepEqual(belts(mesh,'00'),latched)
  assert.deepEqual(slots.map(slot=>belts(mesh,slot)),before)
  trim.update(bus,mesh,slots)
  for(const slot of slots)assert.deepEqual(belts(mesh,slot),latched,slot)
  trim.update(bus,mesh,['p','','q'])
  for(const [i,slot] of slots.entries())assert.deepEqual(belts(mesh,slot),i===0||i===2?latched:before[i],slot)
  trim.reset(bus)
  assert.deepEqual(belts(mesh,'00'),driver)
  assert.deepEqual(slots.map(slot=>belts(mesh,slot)),before)
  trim.dispose()
})

test('room / the mounted minibus keeps its driver, relief crew and moving NPC independent of shared seats',async()=>{
  const trim=new VehicleTrim(),mesh=chassis(await model('s76zijing-near'))
  const nodes=new Map<string,Object3D>()
  mesh.traverse(n=>{if(n.userData.ws_part)nodes.set(n.userData.ws_part,n)})
  const rig=passengerKit(nodes)!
  const guest={rider:0,since:0,leaving:false}
  for(const seat of ['s05','s08','s11']){
    rig.update({riding:bus} as Actor,bus,undefined,guestTicks+1,{stop:0,seat,guest})
    trim.update(bus,mesh,['p','','q'],false)
    for(const slot of ['00','01','04','07',seat.slice(1)])assert.deepEqual(belts(mesh,slot),latched,slot)
    for(const slot of ['02','05','08','11','14'])if('s'+slot!==seat)assert.deepEqual(belts(mesh,slot),released,slot)
  }
  trim.dispose()
  for(const slot of ['00','01','11'])assert.deepEqual(belts(mesh,slot),latched,slot)
  for(const slot of ['04','07'])assert.deepEqual(belts(mesh,slot),released,slot)
})

test('room / the remote driver hands the harness back to the local mount and dismount rig',async()=>{
  const trim=new VehicleTrim(),mesh=chassis(await model('s76zijing'))
  const nodes=new Map<string,Object3D>()
  mesh.traverse(n=>{if(n.userData.ws_part)nodes.set(n.userData.ws_part,n)})
  const rig=passengerKit(nodes)!
  rig.update({} as Actor,bus)
  trim.update(bus,mesh,[],true)
  assert.deepEqual(belts(mesh,'00'),latched)
  rig.update({riding:bus} as Actor,bus)
  trim.update(bus,mesh,['q'],false)
  trim.reset(bus)
  assert.deepEqual(belts(mesh,'00'),latched)
  rig.update({} as Actor,bus)
  trim.update(bus,mesh,['q'],false)
  assert.deepEqual(belts(mesh,'00'),released)
  assert.deepEqual(belts(mesh,'04'),latched)
  trim.dispose()
  assert.deepEqual(belts(mesh,'00'),released)
})

const shelf=(mesh:Object3D)=>mesh.getObjectByName('Room.Shelf')
const streetCars=['sedan','fastback','hatch','wagon']
test('room / each street interior hides its lamp backs without covering the rear glazing or exterior lenses',async()=>{
  const trim=new VehicleTrim()
  for(const asset of streetCars){
    const id='fleet.street.teaching-'+asset,mesh=chassis(await model(asset))
    trim.update(id,mesh,['p'])
    mesh.updateMatrixWorld(true)
    const tray=shelf(mesh)!
    assert.equal(tray.children.length,1)
    const [insert]=parts(tray)
    assert(!insert.castShadow&&insert.geometry.index!.count/3<=200)
    const body=mesh.getObjectByName('body') as Mesh
    const colors=body.geometry.getAttribute('color')
    const lens=(i:number)=>colors.getX(i)>.08&&colors.getX(i)>3*colors.getY(i)
    const ray=new Raycaster(),delta=new Vector3(),target=new Vector3(),v=new Vector3()
    const covered=(from:Vector3)=>{
      delta.subVectors(target,from)
      ray.far=delta.length()-.00001
      ray.set(from,delta.normalize())
      return ray.intersectObject(insert,false).length>0
    }
    const eyes=seatsFor(id)!.passengers.map(([x,y,z])=>new Vector3(x,y+.75,z-.13))
    // Include the front passenger leaning across the quarter panel and
    // the higher view that can expose a hairline gap at the C-pillar.
    const shifted=[...eyes,eyes[0].clone().add(new Vector3(.15,0,-.065)),
      eyes[0].clone().add(new Vector3(.13,.095,.10))]
    for(const key of ['body','brake','glassSide']){
      // glassSide includes the back window. Test each triangle centre
      // from all three passenger eyes, omitting the high exterior stop.
      const g=(mesh.getObjectByName(key) as Mesh).geometry
      const index=g.index!,position=g.getAttribute('position')
      let samples=0
      for(let i=0;i<index.count;i+=3){
        if(key==='body'&&!lens(index.getX(i)))continue
        target.set(0,0,0)
        for(let k=0;k<3;k++)target.add(v.fromBufferAttribute(position,index.getX(i+k)))
        target.multiplyScalar(1/3)
        if(target.z<1.18||key!=='glassSide'&&target.y>1.2)continue
        samples++
        for(const eye of key==='brake'?eyes:shifted){
          if(key==='glassSide')assert(!covered(eye),asset+' window')
          else if(!covered(eye)){
            // The original trunk lid already hides the far lenses on
            // some shallow lines of sight above the window seam.
            const hit=ray.intersectObject(body,false)[0]
            assert(hit?.face&&!lens(hit.face.a),asset+' exposed '+key)
          }
        }
        if(key!=='glassSide'){
          v.set(Math.abs(target.x)>.8?Math.sign(target.x)*.5:0,0,.5).add(target)
          assert(!covered(v),asset+' exterior '+key)
        }
      }
      assert(samples>100,asset+' '+key)
    }
  }
  trim.dispose()
})

test('room / the matched parcel shelf follows sparse occupancy and leaves the original body intact',async()=>{
  const trim=new VehicleTrim()
  for(const [i,asset] of streetCars.entries()){
    const mesh=chassis(await model(asset)),children=[...mesh.children]
    const id='fleet.garage.'+['b22','c53','a19','b47'][i]
    trim.update(id,mesh,[])
    assert(!shelf(mesh))
    trim.update(id,mesh,['','','q'])
    const insert=shelf(mesh)
    assert(insert,asset)
    trim.update(id,mesh,['p'])
    assert.equal(shelf(mesh),insert)
    trim.update(id,mesh,['',''])
    assert.deepEqual(mesh.children,children)
    trim.update('fleet.street.teaching-'+streetCars[(i+1)%4],mesh,['p'])
    assert(!shelf(mesh))
  }
  for(const asset of ['so7','cove']){
    const mesh=chassis(await model(asset))
    trim.update('fleet.'+asset,mesh,['p'])
    assert(!shelf(mesh))
  }
  trim.dispose()
})

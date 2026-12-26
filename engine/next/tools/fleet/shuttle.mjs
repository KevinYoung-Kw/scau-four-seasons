// SPDX-License-Identifier: MIT
// Run at engine root. Inputs are static art. Gameplay, suspension, seat
// assignment and original control metadata do not enter these measurements.
import {BufferGeometry,BufferAttribute,DoubleSide,Mesh,MeshBasicMaterial,Raycaster} from 'three'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {flatten,points,bounds,islands,V,a} from './shuttle-geometry.mjs'
import {archive} from './shuttle-sources.mjs'
import {pack,verify} from './shuttle-pack.mjs'

const out='local/v15/rebind/fleet/'
const checkAgainst=process.argv[2]==='--verify'?process.argv[3]:undefined
assert(process.argv[2]!=='--verify'||checkAgainst,'--verify requires an exported fleet directory')
const license='GPL-3.0-only'
const models={
  coach:{name:'五山号',credit:'SCAU Wushan contributors · source meshes GPL-3.0-only',capacity:33},
  s76zijing:{name:'紫荆 04',credit:'FeiYi-od · GPL-3.0-only',capacity:17},
  cart:{name:'校园购物车',credit:'FeiYi-od · GPL-3.0-only',capacity:2}
}
function unique(items,predicate,name){
  const list=items.filter(predicate)
  assert.equal(list.length,1,'Expected one '+name+', found '+list.length)
  return list[0]
}
const pair=[1,-1]
const corners=['FL','FR','RL','RR']
function refresh(part){
  part.points=points(part.geometry)
  Object.assign(part,bounds(part.points))
}
// Original cart is parked with all four casters at different angles.
// Recover the axle from the two bearing disks and undo parking yaw around
// the top mounting plate. This preserves the fork-to-axle trail.
function neutral(parts,key){
  const wheel=parts['Hub'+key],fork=parts['Swivel'+key]
  const discs=islands(wheel).filter(i=>i.size.y>wheel.size.y*.78&&i.size.y<wheel.size.y*.93)
    .sort((l,r)=>r.mid.x-l.mid.x)
  assert.equal(discs.length,2)
  const axis=discs[0].mid.clone().sub(discs[1].mid)
  const yaw=Math.atan2(axis.z,axis.x)
  const plate=islands(fork).sort((u,v)=>v.max.y-u.max.y)[0].mid
  for(const part of [fork,wheel]){
    part.geometry.translate(-plate.x,0,-plate.z).rotateY(yaw).translate(plate.x,0,plate.z)
    refresh(part)
  }
  assert(Math.abs(wheel.mid.x-plate.x)<.001)
}
function align(parts){
  const box=bounds(Object.values(parts).flatMap(p=>[p.min,p.max]))
  for(const p of Object.values(parts)){
    p.geometry.translate(-box.mid.x,-box.min.y,-box.mid.z)
    refresh(p)
  }
  return box.size
}
function wheel(parts,key,cart){
  const mesh=(cart?'Hub':'wheel')+key
  const part=parts[mesh]
  const tyre=islands(part).sort((l,r)=>r.size.y-l.size.y)[0]
  const hub=tyre.mid.clone()
  const radius=tyre.points.reduce((r,p)=>Math.max(r,Math.hypot(p.y-hub.y,p.z-hub.z)),0)
  assert(Math.abs(tyre.size.z-tyre.size.y)<.003)
  assert(Math.abs(hub.y-radius)<.002,'Wheel support error '+key)
  // Remove sub-mm asynchronous contact from quantized glTF positions.
  part.geometry.translate(0,radius-hub.y,0);refresh(part)
  hub.y=radius
  const w={mesh,hub:a(hub),radius,width:tyre.size.x,steer:key.startsWith('F')}
  if(cart)w.casterPivot=a(islands(parts['Swivel'+key]).sort((u,v)=>v.max.y-u.max.y)[0].mid)
  return w
}
// The circular rim is segmented on one coach, connected on the other.
// Fit the major direction of the outer ring in the YZ projection.
function steering(part){
  const c=part.mid,r=part.size.x/2
  const rim=part.points.filter(p=>p.distanceTo(c)>.77*r)
  let yy=0,zz=0,yz=0
  for(const p of rim){
    const y=p.y-c.y,z=p.z-c.z
    yy+=y*y;zz+=z*z;yz+=y*z
  }
  const t=.5*Math.atan2(2*yz,zz-yy)
  const axis=V(0,Math.cos(t),-Math.sin(t))
  const radii=rim.map(p=>p.clone().sub(c).projectOnPlane(axis).length()).sort((x,y)=>x-y)
  const mean=(radii[Math.floor(radii.length*.05)]+radii[Math.floor(radii.length*.95)])*.5
  assert(mean>.14&&mean<.23)
  return {meshes:['steering'],pivot:a(c),axis:a(axis),grips:pair.map(s=>[c.x+s*mean,c.y,c.z])}
}
function coachDoors(parts){
  return ['L','R'].map((key,index)=>{
    const p=parts['door'+key],pieces=islands(p),s=pair[index]
    // Left exterior handle. Right is a powered panel with a vertical centre
    // bar. Use that bar at the same standing reach, never the window pane.
    const latch=key==='L'?unique(pieces,b=>b.size.z>.14&&b.size.z<.18,'driver pull'):
      unique(pieces,b=>b.size.y>2&&b.size.z<.04,'passenger mullion')
    const handle=V(s>0?latch.max.x:latch.min.x,index?parts.doorL.mid.y-.285:latch.mid.y,latch.mid.z)
    const stair=parts['step'+key]
    const tread=unique(islands(stair),b=>b.size.x>.30&&b.size.z>.85,'retractable tread')
    const offset=p.mid.x+s*.156-tread.mid.x
    const post=unique(pieces,b=>b.size.y>2&&b.size.z>.04&&b.mid.z>p.mid.z,'front jamb')
    return {step:{mesh:'step'+key,slide:[offset,0,0]},
      rail:[post.mid.x,post.mid.y,post.mid.z+.04],sill:[tread.mid.x+offset,tread.max.y+.004,tread.mid.z],
      meshes:['door'+key,'glassDoor'+key],hinge:[p.mid.x,p.mid.y,p.min.z],
      handle:a(handle),axis:[0,1,0],angle:0,slide:[s*(p.size.x+.115),0,-p.size.z-.04]}
  })
}
function surface(parts){
  const mat=new MeshBasicMaterial({side:DoubleSide})
  const shells=parts.map(p=>new Mesh(p.geometry,mat))
  const ray=new Raycaster(V(),V(0,-1,0))
  return (x,y,z)=>{
    ray.ray.origin.set(x,y,z)
    const hit=ray.intersectObjects(shells,false)[0]
    assert(hit,'Missing support surface '+[x,y,z])
    return hit.point.y
  }
}
function seated(x,y,z,feet,exit,facing=1,door){
  const hip=[x,y+.088,z-.035*facing]
  return {hip,eye:[x,hip[1]+.646,hip[2]+.142*facing],feet,exit,
    ...(door===undefined?{}:{door}),...(facing<0?{yaw:Math.PI}:{})}
}
function coachSeats(parts,steer,doors){
  const sections=islands(parts.cockpit)
  const driver=unique(sections,b=>b.size.x>.5&&b.size.x<.52&&b.size.z>.45&&b.size.y<.105,'driver cushion')
  const pads=sections.filter(b=>b.size.x>.38&&b.size.x<.39&&b.size.z>.39&&b.size.z<.40&&b.size.y<.13)
    .sort((l,r)=>Math.round((r.mid.z-l.mid.z)*100)||r.mid.x-l.mid.x)
  assert.equal(pads.length,32)
  const deck=surface([parts.cockpit,parts.body])
  return [driver,...pads].map((pad,i)=>{
    const {x,z}=pad.mid
    assert(i||Math.abs(x-steer.pivot[0])<.002)
    const y=deck(x,pad.max.y+.005,z)
    assert(Math.abs(y-pad.max.y)<.005)
    const feet=pair.map(s=>{
      const fx=x+s*.092
      let fz=z+.316,fy=deck(fx,y-.02,fz)
      // Raised wheel arches demand a more extended lower leg.
      if(fy>y-.21){fz=z+.410;fy=deck(fx,y-.02,fz)}
      assert(fy>0&&fy<y-.09)
      return [fx,fy+.002,fz]
    })
    const door=i===0?0:1,h=doors[door].hinge
    const d=doors[door],side=pair[door],entry=d.sill[2]
    const at=(u,v)=>[u,deck(u,y-.015,v),v]
    const route=[d.sill,at(side*.938,entry)]
    if(i){
      const row=feet[0][2]
      const aisle=(pads[1].max.x+pads[2].min.x)*.5
      route.push(at(aisle,entry),at(aisle,row))
      if(Math.abs(x)>.72)route.push(at(Math.sign(x)*.546,row))
      route.push(at(x,row))
    }
    return {...seated(x,y,z,feet,[h[0]+side*.429,0,entry],1,door),approach:route}
  })
}
function shuttleSeats(parts,steer){
  const benches=islands(parts.body).filter(b=>b.size.x>1.30&&b.size.z>.44&&b.size.z<.46&&b.size.y>.05&&b.mid.y>.74&&b.mid.y<.81)
    .sort((l,r)=>r.mid.z-l.mid.z)
  assert.equal(benches.length,6)
  const belts=Object.entries(parts).filter(([n])=>/^Belt\d+Open$/.test(n)).map(([n,p])=>p)
  assert.equal(belts.length,17)
  const support=surface([parts.body])
  return benches.flatMap((bench,row)=>{
    const z=bench.mid.z
    const facing=row===benches.length-1?-1:1
    const rowBelts=belts.filter(b=>Math.abs(b.mid.z-z)<.09).sort((l,r)=>r.mid.x-l.mid.x)
    assert.equal(rowBelts.length,row===0?2:3)
    // Open straps are stowed off centre. Use them to count places. Index
    // laterally against the actual steering axis and bench centre instead.
    return rowBelts.map((_,n)=>{
      const side=n===0?1:-1
      const x=(row===0?side:1-n)*steer.pivot[0]
      const y=support(x,bench.max.y+.006,z)
      assert(Math.abs(bench.max.y-y)<.009)
      const feet=pair.map(s=>{
        // Driver and companion share the narrow footwell between the
        // front wheel boxes. Leave room between the shoes and arches.
        const fx=(row===0?x*.70:x)+s*.088*facing
        const fz=z+.329*facing
        const fy=support(fx,y-.02,fz)
        assert(fy>.26&&fy<.46,'Shuttle footwell '+[row,n,fx,fy,fz])
        return [fx,fy+.002,fz]
      })
      const outer=bench.size.x*.5
      const at=(u,v)=>[u,support(u,y-.018,v),v]
      let exit,route
      if(row===0){
        // The front wing occupies the entire first-row side opening.
        // Perch sideways before lifting the legs over the wheel box.
        exit=[side*(outer+.55),0,z+.236]
        route=[[side*(outer+.245),0,z+.182]]
      }else if(facing<0){
        const footZ=feet[0][2]
        exit=[x,0,footZ-.502]
        route=[at(x,footZ)]
      }else{
        // Left side curtains are closed. The opposite running board is
        // open between the wheel arches and the soft safety loops.
        const opening=z+(row===4?.455:.285)
        exit=[-outer-.54,0,opening]
        route=[at(-outer+.048,opening),at(x,z+(row===4?.412:.335))]
      }
      return {...seated(x,y,z,feet,exit,facing),approach:route}
    })
  })
}
// Separate the authored moving wire strips from the static frame. Compact
// vertices independently to keep the hull and hinge extents local.
function wire(part,group){
  const raw=part.geometry,g=new BufferGeometry()
  const table=new Map(),index=[]
  for(const s of raw.groups.filter(s=>s.materialIndex===group)){
    for(const n of raw.index.array.subarray(s.start,s.start+s.count)){
      if(!table.has(n))table.set(n,table.size)
      index.push(table.get(n))
    }
  }
  assert(index.length)
  g.setIndex(index)
  for(const [name,att] of Object.entries(raw.attributes)){
    const size=att.itemSize,values=new att.array.constructor(table.size*size)
    for(const [src,dst] of table)values.set(att.array.subarray(size*src,size*(src+1)),dst*size)
    g.setAttribute(name,new BufferAttribute(values,size,att.normalized))
  }
  const out={geometry:g,material:part.material}
  refresh(out)
  return out
}
function trolley(parts){
  const chassis=parts.Chassis
  const names=['Chassis','BasketFront','BasketLeft','BasketRight']
  for(const [index,name] of names.entries())parts[name]=wire(chassis,index)
  const frame=islands(parts.Chassis)
  const grip=unique(frame,b=>b.min.y>.87&&b.size.x>.25,'push tube')
  const lateral=grip.size.x*.397
  const steering={meshes:[],pivot:a(grip.mid),axis:[0,1,0],
    grips:pair.map(s=>[grip.mid.x+lateral*s,grip.mid.y,grip.mid.z])}
  assert(steering.grips.every(p=>grip.box.containsPoint(V(...p))))
  const front=parts.BasketFront
  const foot=bounds(front.points.filter(p=>p.y<front.min.y+.007))
  const tip=bounds(front.points.filter(p=>p.y>front.max.y-.01))
  const doors=[{meshes:['BasketFront'],hinge:a(foot.mid),handle:a(tip.mid),axis:[1,0,0],angle:2.82}]
  for(const [name,s] of [['BasketLeft',1],['BasketRight',-1]]){
    const p=parts[name],root=bounds(p.points.filter(v=>v.z<p.min.z+.015))
    const rim=bounds(p.points.filter(v=>v.y>p.max.y-.015&&v.z>p.max.z-.03))
    doors.push({meshes:[name],hinge:a(root.mid),handle:a(rim.mid),axis:[0,1,0],angle:s*.204})
  }
  const basket=unique(frame,b=>b.size.z>.47&&b.size.x>.32&&b.mid.y>.54&&b.mid.y<.56,'basket floor')
  const hx=grip.mid.x,hz=grip.mid.z-.365
  const pusher={hip:[hx,.852,hz],eye:[hx,1.516,hz+.06],feet:pair.map(s=>[hx+s*.09,0,hz]),exit:[hx,0,hz-.2]}
  const deck=surface([parts.Chassis])
  const seatHeight=deck(basket.mid.x,basket.max.y+.01,basket.mid.z-.035)
  const rider=seated(basket.mid.x,seatHeight,basket.mid.z,
    pair.map(s=>[basket.mid.x+s*.082,.16,front.max.z+.117]),[basket.mid.x,0,front.max.z+.68],1,0)
  return {steering,doors,seats:[pusher,rider]}
}
async function build(id){
  const model=await flatten(id)
  const {source,sourceSHA256,parts}=model
  const cart=id==='cart'
  if(cart)for(const key of corners)neutral(parts,key)
  const dimension=align(parts)
  const wheels=corners.map(key=>wheel(parts,key,cart))
  let rig
  if(cart)rig=trolley(parts)
  else{
    const controls=steering(parts.steering)
    const doors=id==='coach'?coachDoors(parts):[]
    const seats=id==='coach'?coachSeats(parts,controls,doors):shuttleSeats(parts,controls)
    rig={steering:controls,doors,seats}
  }
  assert.equal(rig.seats.length,models[id].capacity)
  const base={id,name:models[id].name,kind:cart?'cart':'bus',source,sourceSHA256,license,
    width:dimension.x,length:dimension.z,height:dimension.y,wheels,...rig,
    details:[models[id].credit,'Source and edits: licenses/shuttle/README.md']}
  const json=JSON.stringify(base,(k,v)=>{
    if(typeof v!=='number')return v
    assert(Number.isFinite(v));return +v.toFixed(6)
  },2)+'\n'
  const glb=pack(model,license,models[id].credit)
  const check=await verify(glb,JSON.parse(json))
  if(checkAgainst){
    assert(readFileSync(checkAgainst+'/'+id+'.glb').equals(glb),'GLB mismatch '+id)
    assert.equal(readFileSync(checkAgainst+'/'+id+'.json','utf8'),json,'Manifest mismatch '+id)
  }else{
    writeFileSync(out+id+'.glb',glb)
    writeFileSync(out+id+'.json',json)
  }
  console.log(check)
}
if(!checkAgainst)mkdirSync(out,{recursive:true})
for(const id of Object.keys(models))await build(id)
if(!checkAgainst)archive(out)

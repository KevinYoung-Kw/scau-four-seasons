// SPDX-License-Identifier: MIT
// Input is rest-pose triangle soup in metres (+Z forward, +X rider left).
// All landmarks are remeasured. Region classifiers describe physical parts
// by their shape in mm, never node transforms or the previous riding rig.
import assert from 'node:assert/strict'
import * as T from 'three'

const v=(...a)=>new T.Vector3(...a)
const size=b=>b.getSize(v()), mid=b=>b.getCenter(v())
const round=x=>Number(x.toFixed(6))
const xyz=p=>p.toArray().map(round)
const arr=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const bounds=g=>{g.computeBoundingBox();return g.boundingBox.clone()}
const sides=[1,-1]
const X=v(1,0,0), Y=v(0,1,0), Z=v(0,0,1)
const get=(a,i)=>v().fromBufferAttribute(a,i)
const hull=parts=>Object.values(parts).reduce((b,g)=>b.union(bounds(g)),new T.Box3())
const midpoint=(p,q)=>p.clone().lerp(q,.5)

// Split only for measurement. Weld duplicates across seams and flat normals,
// preserving original indices, materials, vertex colours and normal splits.
function islands(g){
 const p=g.attributes.position,root=arr(p.count,i=>i),seen=new Map()
 const indices=g.index?.array??root.slice()
 const find=i=>{while(root[i]!==i){root[i]=root[root[i]];i=root[i]}return i}
 for(let i=0;i<p.count;i++){
  const k=get(p,i).toArray().map(t=>Math.round(t*1e5)).join()
  if(seen.has(k))root[i]=seen.get(k)
  else seen.set(k,i)
 }
 for(let j=0;j<indices.length;j+=3){
  const k=find(indices[j])
  root[find(indices[j+1])]=k
  root[find(indices[j+2])]=k
 }
 const groups=new Map()
 for(let i=0;i<p.count;i++){
  const k=find(i)
  if(!groups.has(k))groups.set(k,{b:new T.Box3(),vertices:[]})
  const row=groups.get(k)
  row.vertices.push(i)
  row.b.expandByPoint(get(p,i))
 }
 return [...groups.values()].map(m=>({...m,c:mid(m.b),s:size(m.b)}))
}
function pick(list,dims,predicate=()=>true,tol=4){
 const d=v(...dims)
 const ranked=list.filter(predicate).map(m=>({m,error:m.s.clone().multiplyScalar(1000).distanceTo(d)}))
 ranked.sort((a,b)=>a.error-b.error)
 assert(ranked[0]?.error<=tol,'No match for '+dims+' mm. Nearest: '+ranked[0]?.m.s.toArray())
 assert(ranked.length===1||ranked[1].error>ranked[0].error+.3,'Ambiguous part '+dims+' mm')
 return ranked[0].m
}
function rotate(g,groups,anchor,q){
 for(const island of groups)for(const i of island.vertices){
  for(const key of ['position','normal']){
   const attr=g.attributes[key]
   if(!attr)continue
   const d=get(attr,i)
   if(key==='position')d.sub(anchor)
   d.applyQuaternion(q)
   if(key==='position')d.add(anchor)
   attr.setXYZ(i,d.x,d.y,d.z)
  }
 }
 g.boundingBox=null
 g.boundingSphere=null
}

// Deployable hardware is baked in the ride pose. No authoring pivots are
// retained. A centre stand welded into the Yellow frame has a transverse pin.
function stow(parts,id){
 if(id==='yellow'){
  const rows=islands(parts.Frame)
  const pin=pick(rows,[202,20,21],m=>m.c.y<.22)
  const legs=rows.filter(m=>m!==pin&&m.b.max.y<=pin.b.max.y+.001&&
   Math.abs(m.c.z-pin.c.z)<.055&&m.b.min.y<pin.c.y-.024)
  assert.equal(legs.length,10)
  rotate(parts.Frame,legs,pin.c,new T.Quaternion().setFromAxisAngle(X,1.33))
 }
 if(!parts.SideStand)return
 const rod=islands(parts.SideStand).sort((a,b)=>b.s.y-a.s.y)[0]
 const p=parts.SideStand.attributes.position
 const upper=rod.vertices.map(i=>get(p,i)).filter(t=>t.y>rod.b.max.y-.011)
 const pin=upper.reduce((a,b)=>a.add(b),v()).divideScalar(upper.length)
 const leg=rod.c.clone().sub(pin).normalize()
 const target=v(Math.sign(pin.x)*.24,-.16,-1).normalize()
 // Keep the folded bar beside the battery, clear of the tyre and crank.
 if(id==='cycle'||id==='moped')target.set(-.49,-.09,-1).normalize()
 rotate(parts.SideStand,islands(parts.SideStand),pin,new T.Quaternion().setFromUnitVectors(leg,target))
 assert(bounds(parts.SideStand).min.y>.04,'Stand below ride clearance')
}

// Circumcentre from the radial support function. Hub ends, discs and brake
// calipers have asymmetric x extents. Fit only the outermost tyre island.
function wheel(g,mesh){
 const tyre=islands(g).filter(o=>o.s.y>.17&&Math.abs(o.s.y-o.s.z)<.007)
  .sort((a,b)=>b.s.y-a.s.y)[0]
 assert(tyre,mesh+' no tyre')
 const p=g.attributes.position,ring=arr(p.count,i=>get(p,i)),hub=tyre.c.clone()
 hub.y=hub.z=0
 const directions=arr(128,i=>v(0,Math.cos(Math.PI*i/128),Math.sin(Math.PI*i/128)))
 let spread=0
 for(const d of directions){
  let lo=Infinity,hi=-Infinity
  for(const t of ring){const dot=t.dot(d);lo=Math.min(lo,dot);hi=Math.max(hi,dot)}
  const center=(lo+hi)/2
  hub.addScaledVector(d,center*2/directions.length)
 }
 // Equalise nominal ground contact for tyres decimated at different phases.
 const radial=ring.map(t=>Math.hypot(t.z-hub.z,t.y-hub.y))
 const radius=(size(bounds(g)).y+size(bounds(g)).z)*.25
 for(const d of directions){
  let minimum=Infinity,maximum=-Infinity
  for(const t of ring){const r=t.dot(d)-hub.dot(d);minimum=Math.min(minimum,r);maximum=Math.max(maximum,r)}
  spread=Math.max(spread,radius-maximum,radius+minimum,maximum-radius,-minimum-radius)
 }
 assert(Math.abs(Math.max(...radial)-radius)<.0025)
 assert(spread<.003,'Tyre runout over 3 mm: '+spread)
 assert(Math.abs(radius-hub.y)<.002,'Wheel misses ground')
 return {mesh,hub:xyz(hub),radius:round(radius),width:round(tyre.s.x),steer:mesh==='FrontWheel'}
}

// Topmost material under a point, restricted to an expected physical layer.
// Returns the actual triangle hit, excluding bodywork higher up the same ray.
function support(g,x,z,maxY,reach=.10){
 const mesh=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}))
 const h=new T.Raycaster(v(x,maxY,z),v(0,-1,0),0,reach).intersectObject(mesh,false)[0]
 mesh.material.dispose()
 assert(h,'No supporting triangle at '+[x,maxY,z])
 return h.point
}
function axle(parts){
 const names=['Crank','PedalLeft','PedalRight']
 const pair=names.slice(1).map(n=>bounds(parts[n]))
 const [a,b]=pair.map(mid),pivot=midpoint(a,b)
 assert(a.x>0&&b.x<0&&Math.abs(pivot.x)<.002)
 const radius=Math.hypot(a.y-pivot.y,a.z-pivot.z)
 assert(radius>.12&&radius<.20)
 const feet=pair.map((box,i)=>support(parts[names[i+1]],mid(box).x,mid(box).z,box.max.y+.005))
 return {feet,pedals:{meshes:names,pivot:xyz(pivot),axis:xyz(X),radius:round(radius)}}
}

// Two independent folding mechanisms. Ruby has a plated cylindrical peg in
// a stationary channel. Cloud/Plum have ribbed blocks and exposed hinge pins.
function passengerPegs(g,id){
 const list=islands(g)
 return sides.map(s=>{
  const side=m=>s*m.c.x>.15&&m.c.z<-.12&&m.c.y<.52
  let anchor,rest,groups,direction
  if(id==='f76Ruby'){
   rest=pick(list,[34,101,128],side)
   const trim=pick(list,[9,84,118],side)
   // The bright inlay follows the barrel. Its long centreline in yz gives
   // the direction of the recessed peg, independent of the plate's taper.
   direction=v(0,-trim.s.y,trim.s.z).normalize()
   anchor=rest.c.clone().addScaledVector(direction,-.5*Math.hypot(trim.s.z,trim.s.y))
   groups=[rest,trim]
  }else{
   rest=pick(list,[42,54,142],side)
   const pin=pick(list,[12,17,17],side)
   const ribs=list.filter(m=>side(m)&&m.s.x<.008&&m.s.y>.015&&m.s.y<.025&&m.s.z<.012&&m.c.distanceTo(rest.c)<.075)
   assert.equal(ribs.length,8)
   anchor=pin.c.clone()
   direction=v(0,rest.c.y-pin.c.y,rest.c.z-pin.c.z).normalize()
   groups=[rest,...ribs]
  }
  // Swing the foot support outward, then roll its tread toward the sole.
  const swing=new T.Quaternion().setFromUnitVectors(direction,v(s,0,0))
  const normal=v(s,0,0).applyQuaternion(swing).normalize()
  const roll=new T.Quaternion().setFromUnitVectors(normal,Y)
  const q=roll.multiply(swing)
  rotate(g,groups,anchor,q)
  const center=rest.c.clone().sub(anchor).applyQuaternion(q).add(anchor)
  const x=anchor.x+s*(id==='f76Ruby'?.066:.062)
  return support(g,x,center.z,center.y+.046)
 })
}

// Shapes are identifiers of connected components in the supplied artwork.
//                        saddle / deck / two rubber sleeves / steering column
const shapes={
 blue:[[303,132,371],[215,16,333],[117,55,63],[74,295,96]],
 yellow:[[270,163,330],[163,171,463],[89,40,62],[44,335,166]],
 moped:[[264,126,348],[279,25,474],[124,43,105],[55,217,101]],
 cycle:[[198,84,234],null,[124,43,105],[55,217,101]],
 'clean.mint':[[300,96,317],[310,23,396],[147,41,70],[105,260,136]],
 f76Gale:[null,[169,9,511],[141,42,42],[58,756,239]],
 f76Breeze:[null,[138,9,493],[152,42,42],[50,740,241]],
 f76Pearl:[[320,104,441],[286,15,491],[117,36,36],[36,304,79]],
 f76Ruby:[[372,148,796],[358,15,558],[117,35,36],[36,292,106]],
 f76Cloud:[[313,159,620],[326,17,432],[134,55,77],[64,414,64]],
 f76Plum:[[313,120,380],[326,17,432],[134,55,77],[64,414,64]],
 f76Maple:[[302,102,403],[294,26,472],[145,40,70],[52,173,82]]
}
export function measure(parts,id){
 stow(parts,id)
 const tandem=['f76Ruby','f76Cloud','f76Plum'].includes(id)
 const backFeet=tandem?passengerPegs(parts.Frame,id):null
 const raw=hull(parts)
 const offset=mid(raw).multiplyScalar(-1)
 offset.y=-raw.min.y
 for(const g of Object.values(parts))g.translate(offset.x,offset.y,offset.z)
 if(backFeet)for(const p of backFeet)p.add(offset)
 const box=hull(parts),extent=size(box)
 const wheels=['FrontWheel','RearWheel'].map(n=>wheel(parts[n],n))
 const frame=islands(parts.Frame),fork=islands(parts.Steering)
 const [saddleSize,deckSize,gripSize,tubeSize]=shapes[id],standing=!saddleSize
 const grips=sides.map(s=>pick(fork,gripSize,m=>m.c.x*s>.11&&m.c.y>.82).c)
 const collar=pick(fork,tubeSize,m=>Math.abs(m.c.x)<.08&&m.c.y>.32)
 const pivot=v(...wheels[0].hub)
 const axis=collar.c.clone().sub(pivot).normalize()
 assert(axis.y>.85&&axis.z<0,'Implausible fork axis '+axis.toArray())
 const steering={meshes:['Steering'],pivot:xyz(pivot),axis:xyz(axis),grips:grips.map(xyz)}
 if(parts.glassSteering)steering.meshes.push('glassSteering')
 if(['moped','f76Gale','f76Breeze','f76Plum'].includes(id))steering.meshes.push('VehicleHeadlamp')

 const saddle=saddleSize&&pick(frame,saddleSize,m=>m.c.z<0)
 const deck=deckSize&&pick(frame,deckSize,m=>m.c.y<.41)
 const drivetrain=parts.Crank?axle(parts):null
 const feet=drivetrain?.feet??sides.map(s=>{
  // The scooters require staggered feet, while seated bikes permit a pair
  // side by side. Do not use battery/belly-pan bounds as a riding surface.
  const x=deck.c.x+s*deck.s.x*(standing?.115:.26)
  const z=deck.c.z+(standing?s*deck.s.z*.24:0)
  return support(parts.Frame,x,z,id==='yellow'?deck.c.y:deck.b.max.y+.035)
 })
 const seat=(surface,points,back=false)=>{
  const hip=surface.clone()
  hip.y+=standing?.795:.084
  const eye=hip.clone().add(v(0,standing?.685:.68,back?.03:standing?.056:.111))
  const exit=v(Math.max(.56,box.max.x+.26)*(back?-1:1),0,hip.z)
  return {hip:xyz(hip),eye:xyz(eye),feet:points.map(xyz),exit:xyz(exit)}
 }
 const cushion=(shape,fraction)=>{
  // A central ray can pass through the pole seam of an ellipsoid. Sample
  // both sides of the ischial contact patch and use its crown.
  const z=shape.b.min.z+shape.s.z*fraction
  const crown=[-.022,-.007,.007,.022].map(dx=>support(parts.Frame,shape.c.x+dx,z,shape.b.max.y+.016,.175))
  return v(shape.c.x,Math.max(...crown.map(p=>p.y)),z)
 }
 const divided=id==='f76Plum'
 const driver=standing?midpoint(...feet):cushion(saddle,id==='f76Cloud'?.873:id==='f76Ruby'?.83:divided?.645:.50)
 const seats=[seat(driver,feet)]
 if(tandem){
  const pad=divided?pick(frame,[313,120,323],m=>m.c.z<-.28):saddle
  const rear=cushion(pad,divided?.47:.18)
  assert(driver.z-rear.z>.34)
  seats.push(seat(rear,backFeet,true))
 }
 return {kind:standing?'board':'bike',width:round(extent.x),length:round(extent.z),height:round(extent.y),
  wheels,doors:[],seats,steering,...(drivetrain?{pedals:drivetrain.pedals}:{})}
}

// SPDX-License-Identifier: MIT
// Run from engine/ with node next/tools/fleet/work.mjs
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {Ray} from 'three'
import {V,xyz,round,hash,mid,span,bounds,islands,load,recoverDrone,readShell,writeShell} from './work-geometry.mjs'

const catalog=[
  ['f76Arrow','五山方程式 · 初代','race'],
  ['f76Arrow26','五山 26 方程式','race'],
  ['f76Furrow','青禾拖拉机','tractor'],
  ['f76Orchard','青穗货运三轮','trike'],
  ['f76Post','木棉驿快递三轮','trike'],
  ['hsCanopyTrike','蓝篷货斗三轮','trike'],
  ['hsparcel42','蓝色厢式轻卡','car'],
  ['hn001','HN-001 农业无人车','tractor']
]
const names={
  Frame:'Chassis',body:'Chassis',caliperFR:'BrakeFR',caliperFL:'BrakeFL',
  wheelFL:'TyreFL',wheelFR:'TyreFR',wheelRL:'TyreRL',wheelRR:'TyreRR',
  FrontWheel:'TyreF',Steering:'Fork',steering:'Helm',glassSteering:'ForkGlass',
  VehicleHeadlamp:'Lamp',glassFront:'Shield',glassFrame:'Lens',brake:'BrakeLight',
  VehicleStop:'StopLamp',doorL:'PanelL',doorR:'PanelR',glassDoorL:'PaneL',glassDoorR:'PaneR',
  Belt00Open:'Belt',cockpit:'Cabin',CargoTailgate:'Tailgate'
}
const root='local/v15/rebind/fleet/'
const sides=[1,-1]
function one(pieces,pick,label){
  const choices=pieces.filter(pick)
  assert.equal(choices.length,1,label+' expected one component')
  return choices[0]
}
function average(vertices){
  return vertices.reduce((v,p)=>v.add(p),V()).multiplyScalar(1/vertices.length)
}
const point=(...p)=>p.map(round)
const triangles=parts=>parts.reduce((n,m)=>n+m.g.index.count/3,0)

// Exclude outboard lettering, caliper bolts and protruding dust covers.
// On the tractor the intersecting lugs determine contact, but only the
// continuous casing gives a reliable transverse centre. The truck's dual
// tyres form one rotating assembly on each side of the rear axle.
function wheel(item){
  const b=item.g.boundingBox,size=span(b)
  const cases=islands(item).filter(k=>k.s.y>.84*size.y&&k.s.z>.84*size.z&&k.s.x>.04)
  assert(cases.length===1||cases.length===2,item.name+' casing count '+cases.length)
  const h=mid(b)
  h.x=average(cases.map(k=>k.p)).x
  const width=Math.max(...cases.map(k=>k.b.max.x))-Math.min(...cases.map(k=>k.b.min.x))
  const radius=size.y/2
  assert(Math.abs(h.y-radius)<.0003&&Math.abs(size.z/2-radius)<.0005)
  return {mesh:item.name,hub:xyz(h),radius:round(radius),width:round(width),
    steer:item.name.startsWith('TyreF'),...cases.length===2?{paired:true}:{}}
}

// Independent top-down probes. Starting below overlying panels, the highest
// intersection identifies the actual seat or shoe support in the mesh.
function support({g},x,z,top){
  const ray=new Ray(V(x,top,z),V(0,-1,0))
  const p=g.attributes.position,ix=g.index.array
  const a=V(),b=V(),c=V(),hit=V()
  let y=-Infinity
  for(let i=0;i<ix.length;i+=3){
    if(ray.intersectTriangle(a.fromBufferAttribute(p,ix[i]),b.fromBufferAttribute(p,ix[i+1]),
      c.fromBufferAttribute(p,ix[i+2]),false,hit))y=Math.max(y,hit.y)
  }
  assert(Number.isFinite(y),'missing support at '+[x,z])
  return point(x,y,z)
}

function rim(item){
  const ring=islands(item)[0]
  assert(ring.s.x>.4&&ring.s.x<.43)
  let yy=0,yz=0,zz=0
  for(const v of ring.v){
    const {y,z}=v.clone().sub(ring.p)
    yy+=y*y;yz+=y*z;zz+=z*z
  }
  const angle=.5*Math.atan2(2*yz,yy-zz)
  const axis=V(0,Math.sin(angle),-Math.cos(angle))
  const radii=ring.v.map(v=>v.clone().sub(ring.p).projectOnPlane(axis).length())
  const r=(Math.min(...radii)+Math.max(...radii))/2
  assert(r>.17&&r<.22&&axis.y>.45)
  return {meshes:[item.name],pivot:xyz(ring.p),axis:xyz(axis),
    grips:sides.map(sign=>xyz(ring.p.clone().add(V(sign*r,0,0))))}
}
function raceWheel(item){
  const pieces=islands(item)
  const grips=sides.map(sign=>one(pieces,({s,p})=>p.x*sign>.11&&s.x>.06&&s.y>.12,'formula grip').p)
  const collar=one(pieces,({s,p})=>Math.abs(p.x)<.01&&s.x>.064&&s.x<.08&&s.y>.065&&s.z>.04,'collar')
  const shaft=one(pieces,({s})=>s.x<.04&&s.z>.15,'shaft')
  const pivot=average(grips)
  return {meshes:[item.name],pivot:xyz(pivot),axis:xyz(collar.p.clone().sub(shaft.p).normalize()),grips:grips.map(xyz)}
}
function trikeSteering(id,parts,front){
  const fork=islands(parts.Fork)
  const grips=sides.map(sign=>{
    const rubber=one(fork,({p,s})=>p.x*sign>.25&&p.y>1&&s.x>.11&&s.x<.16&&
      s.y>.037&&s.y<.08&&s.z>.05,'handlebar grip')
    if(id!=='f76Orchard')return rubber.p
    // Use the inner quarter of the long orchard grips. Estimate the bar
    // centreline from its two ends rather than placing a palm off the tube.
    const end=(dir)=>average(rubber.v.filter(p=>(p.x-rubber.p.x)*dir>rubber.s.x*.34))
    return end(-sign).lerp(end(sign),.235)
  })
  const crown=one(fork,({p,s})=>Math.abs(p.x)<.002&&p.y>.98&&s.x>.17&&s.x<.28&&s.y>.11&&s.y<.15&&s.z>.11,'upper crown')
  const axis=crown.p.clone().sub(V(...front.hub)).normalize()
  // On the delivery cab the lamp is mounted to the body. Both other
  // trikes carry the lens on the moving fork.
  const meshes=['Fork']
  if(id!=='f76Post')meshes.push('Lamp')
  if(parts.ForkGlass)meshes.push('ForkGlass')
  return {meshes,pivot:xyz(crown.p),axis:xyz(axis),grips:grips.map(xyz)}
}
function doors(id,parts){
  if(id==='hsCanopyTrike'){
    const leaves=islands(parts.Tailgate)
    const panel=one(leaves,({s})=>s.x>1&&s.y>.2,'cargo panel')
    const clasp=one(leaves,({s,p})=>p.x>0&&s.x>.05&&s.x<.06&&s.y>.07,'tailgate clasp')
    return [{meshes:['Tailgate'],hinge:point(0,panel.b.min.y,panel.p.z),handle:xyz(clasp.p),axis:[1,0,0],angle:-1.52}]
  }
  if(id!=='hsparcel42')return []
  return ['L','R'].map((side,i)=>{
    const panel=parts['Panel'+side],bits=islands(panel)
    const skin=one(bits,({s})=>s.z>1.1&&s.y>.45&&s.x>.09,'door skin')
    const grip=one(bits,({s,p})=>s.x>.02&&s.x<.03&&s.y<.026&&s.z>.14&&s.z<.17&&p.z<skin.p.z,'door handle')
    return {meshes:[panel.name,'Pane'+side],hinge:point(sides[i]*Math.max(Math.abs(skin.b.min.x),Math.abs(skin.b.max.x)),
      grip.p.y,skin.b.max.z),handle:xyz(grip.p),axis:[0,1,0],angle:-sides[i]*1.07}
  })
}
// Distances measured between C02's posed pelvis and the underside of
// the skinned jeans. Keep a few millimetres of seat compression.
// See the separate GLB probes in work-grip.mjs.
function pelvis(id,kind){
  if(kind==='race')return .082
  if(id==='f76Orchard')return .133
  if(id==='f76Post')return .124
  if(id==='hsCanopyTrike')return .155
  return .089
}
function seats(id,kind,parts,width){
  if(id==='hn001')return []
  const shell=parts.Cabin??parts.Chassis
  const bits=islands(shell)
  function seat(x,z,top,feet,side=1,door){
    const [,supportY]=support(shell,x,z,top)
    // These are human pose offsets relative to a measured seat surface,
    // not an old cabin's animation targets. Formula drivers recline.
    const hipY=supportY+pelvis(id,kind)
    const eyes=kind==='race'?[.583,-.119]:kind==='trike'?[.673,.073]:[.698,.041]
    return {hip:point(x,hipY,z),eye:point(x,hipY+eyes[0],z+eyes[1]),feet,
      exit:point((width/2+.47)*side,0,id==='hsparcel42'?1.745:z),...door===undefined?{}:{door}}
  }
  if(kind==='race'){
    const bucket=one(bits,({p,s})=>Math.abs(p.x)<.01&&p.z<0&&p.z>-.22&&s.z>.38&&s.z<.51&&
      s.x>.27&&s.x<.29&&s.y>.34,'bucket seat')
    const z=bucket.p.z+bucket.s.z*.21
    // No separate pedals in these meshes. Probe below the nose shell.
    const feet=sides.map(sign=>support(shell,sign*bucket.s.x*.27,z+.685,.22))
    return [seat(bucket.p.x,z,bucket.p.y,feet)]
  }
  if(kind==='tractor'){
    const pad=one(bits,({s})=>s.x>.455&&s.x<.49&&s.y>.1&&s.y<.14&&s.z>.46&&s.z<.5,'tractor cushion')
    const feet=sides.map(sign=>{
      const platform=one(bits,({p,s})=>p.x*sign>.26&&s.y<.025&&s.x>.185&&s.z>.36&&s.z<.4,'running board')
      return support(shell,platform.p.x,platform.p.z,platform.b.max.y+.015)
    })
    return [seat(pad.p.x,pad.p.z,pad.b.max.y+.015,feet)]
  }
  if(kind==='trike'){
    const pad=one(bits,({p,s})=>p.y>.695&&p.y<.8&&p.z>0&&s.x>.7&&s.y>.08&&s.y<.12&&s.z>.38,'trike pad')
    const floor=one(bits,({s,p})=>p.z>.3&&p.z<.7&&p.y<.35&&s.x>.6&&s.y<(id==='hsCanopyTrike'?.07:.021)&&s.z>.36,'foot mat')
    const ankle=floor.p.z+(pad.p.z+.33-floor.p.z)*.7+(id==='hsCanopyTrike'?.047:0)
    assert(ankle>floor.b.min.z&&ankle<floor.b.max.z)
    const feet=sides.map(sign=>support(shell,floor.p.x+sign*floor.s.x*.215,ankle,floor.b.max.y+.015))
    // Leave enough cushion beyond the pelvis for support while keeping
    // the rider's head clear of the inside mirror at full steering lock.
    const z=pad.p.z+(id==='f76Orchard'?.382:id==='f76Post'?.171:.344)*pad.s.z
    assert(pad.b.max.z-z>.045)
    return [seat(pad.p.x,z,pad.b.max.y+.015,feet)]
  }
  const pads=bits.filter(({s,p})=>p.y>1.14&&p.y<1.17&&s.z>.35&&s.z<.39&&s.x>.27&&s.y<.02)
    .sort((a,b)=>b.p.x-a.p.x)
  const pedals=bits.filter(({s,p})=>s.y>.08&&s.y<.14&&s.z<.11&&p.z>2.4&&p.y<1)
    .sort((a,b)=>b.p.x-a.p.x)
  assert.equal(pads.length,3)
  assert.equal(pedals.length,3)
  return pads.map((pad,i)=>{
    const feet=sides.map((sign,j)=>support(shell,i?pad.p.x+sign*.093:pedals[j*2].p.x,
      i?pad.p.z+.426:pedals[j*2].b.min.z-.12,.87))
    return seat(pad.p.x,pad.p.z,pad.b.max.y+.007,feet,i?-1:1,i?1:0)
  })
}

const notes={
  f76Arrow:'初代座桶、两侧制动卡钳、窄幅操纵盘。无独立踏板，鞋底取前舱壳内面。',
  f76Arrow26:'独立测量低位座桶、操纵盘与头部保护环。无独立踏板，鞋底取前舱壳内面。',
  f76Furrow:'前后轮直径不同，轮轴取胎体，接地取胎块，脚踩左右独立承重板。',
  f76Orchard:'单前轮与前叉共轴，灯与把手联动。开放式货斗不设乘客位。',
  f76Post:'驾驶区雨棚、头灯与风挡固定在车身，车把及前叉转向。后方封闭货箱无座位。',
  hsCanopyTrike:'带篷单前轮三轮，前灯随叉旋转。尾板作为独立货门，驾驶座无车门。',
  hsparcel42:'每侧双后胎按同轴轮组处理。驾驶位和右侧两个坐垫共三席，后两席共用右门。静态保留收起的安全带。',
  hn001:'无人农业试验车展品。无驾驶座和手动操控件。按四处转向支柱分离轮组，前轮标记为转向轮。校徽与实验室标识仅随原模型保留。'
}
const origin=id=>id.startsWith('f76')?'Qiongkura #31':id==='hn001'?'Qiongkura #49 / Wushan contributors':'Qiongkura #48'
async function survey([id,name,kind]){
  const near=id.startsWith('f76')||id==='hsCanopyTrike'
  const data=await load(id+(near?'Near':''))
  const all=id==='hn001'?recoverDrone(data.parts):data.parts
  assert.equal(triangles(all),triangles(data.parts))
  const parts=all.filter(item=>item.name!=='Belt00Closed')
  for(const part of parts)part.name=names[part.name]??part.name.replace(/[^a-zA-Z0-9]/g,'')
  const map=Object.fromEntries(parts.map(p=>[p.name,p]))
  assert.equal(parts.length,Object.keys(map).length)
  const b=bounds(parts),size=span(b)
  const wheels=['TyreF','TyreFL','TyreFR','TyreRL','TyreRR'].filter(k=>map[k]).map(k=>wheel(map[k]))
  const steering=id==='hn001'?{
    meshes:[],pivot:xyz(average(wheels.filter(k=>k.steer).map(k=>V(...k.hub)))),axis:[0,1,0],
    grips:wheels.filter(k=>k.steer).map(k=>k.hub)
  }:kind==='trike'?trikeSteering(id,map,wheels[0]):kind==='race'?raceWheel(map.Helm):rim(map.Helm)
  const {source,sourceSHA256}=data
  const license=id==='hn001'?'MIT (model script), SCAU emblems and marks reserved':'MIT'
  const mount={id,name,kind,source,sourceSHA256,license,
    width:round(size.x),length:round(size.z),height:round(size.y),
    wheels,doors:doors(id,map),seats:seats(id,kind,map,size.x),steering,
    details:[notes[id],origin(id)+' · KevinYoung-Kw/scau-four-seasons']}
  const bytes=writeShell(parts,data,origin(id)+' / Copyright (c) 2026 KevinYoung-Kw · '+license)
  let lowDelta=0
  if(near){
    const low=await load(id)
    for(const w of wheels){
      const m=low.parts.find(m=>names[m.name]===w.mesh)
      const b=m.g.boundingBox
      lowDelta=Math.max(lowDelta,Math.abs(span(b).y/2-w.radius),Math.abs(mid(b).z-w.hub[2]))
    }
    assert(lowDelta<.006,id+' base LOD mismatch')
  }
  return {mount,bytes,parts,lowDelta}
}

async function verify({parts,lowDelta},payload,m){
  const {doc,parts:out}=await readShell(payload)
  const byName=Object.fromEntries(out.map(p=>[p.name,p]))
  assert.equal(out.length,parts.length)
  assert.equal(doc.nodes.length,out.length)
  assert(!doc.animations&&!doc.skins&&!doc.asset.extras)
  assert(doc.nodes.every(n=>Object.keys(n).sort().join(',')==='mesh,name'))
  assert.equal(hash(readFileSync(m.source)),m.sourceSHA256)
  assert.equal(triangles(out),triangles(parts))
  for(const item of parts){
    const raw=byName[item.name].g
    assert.equal(raw.index.count,item.g.index.count)
    assert(raw.index.array.every((n,i)=>n===item.g.index.array[i]&&n<raw.attributes.position.count))
    for(const k of ['position','normal','color','uv','_coat']){
      const a=raw.attributes[k],b=item.g.attributes[k]
      if(!b){assert(!a);continue}
      assert.equal(a.count,b.count)
      for(let i=0;i<a.count;i++)for(let j=0;j<b.itemSize;j++)
        assert(Math.abs(a.getComponent(i,j)-b.getComponent(i,j))<.000016,item.name+' '+k)
    }
  }
  const b=bounds(out),centre=mid(b)
  assert(Math.abs(b.min.y)<.00002&&Math.hypot(centre.x,centre.z)<.00002)
  assert.deepEqual(xyz(span(b)),[m.width,m.height,m.length])
  const groups=[...m.wheels.map(w=>w.mesh),...m.steering.meshes,...m.doors.flatMap(d=>d.meshes)]
  assert.equal(new Set(groups).size,groups.length)
  assert(groups.every(n=>byName[n]))
  assert.equal(m.wheels.length,m.kind==='trike'?3:4)
  let runout=0,rest=0
  for(const w of m.wheels){
    const item=byName[w.mesh]
    const p=item.g.attributes.position
    assert.deepEqual(wheel(item),w)
    let radius=0
    for(let i=0;i<p.count;i++)radius=Math.max(radius,Math.hypot(p.getY(i)-w.hub[1],p.getZ(i)-w.hub[2]))
    rest=Math.max(rest,Math.abs(item.g.boundingBox.min.y),Math.abs(w.hub[1]-w.radius))
    runout=Math.max(runout,Math.abs(radius-w.radius))
    assert.equal(w.steer,w.hub[2]>0)
    assert(w.width>0&&w.radius>0)
  }
  assert(rest<.00021)
  assert(runout<(m.id==='hn001'?.005:.00022))
  const s=m.steering
  assert(Math.abs(V(...s.axis).length()-1)<.00003)
  assert(s.grips[0][0]>s.grips[1][0])
  if(m.kind==='trike')
    assert(V(...s.pivot).sub(V(...m.wheels[0].hub)).cross(V(...s.axis)).length()<.00005)
  for(const seat of m.seats){
    const [x,y,z]=seat.hip
    assert(seat.eye[1]>y+.48&&seat.eye[1]<y+.73)
    if(m.id!=='f76Orchard')assert(seat.eye[1]<m.height) // the open cargo trike has no roof
    assert(seat.feet[0][0]>seat.feet[1][0])
    assert(Math.abs(seat.exit[0])>m.width/2+.3)
    if(seat.door!==undefined)assert(m.doors[seat.door])
    for(const [x,y,z] of seat.feet){
      const ys=support(byName.Cabin??byName.Chassis,x,z,y+.0015)[1]
      assert(Math.abs(ys-y)<.00025&&y<seat.hip[1])
    }
    const pad=support(byName.Cabin??byName.Chassis,x,z,y-.05)[1]
    assert(Math.abs(y-pad-pelvis(m.id,m.kind))<.00025)
  }
  for(const d of m.doors){
    const hinge=V(...d.hinge),axis=V(...d.axis)
    const swung=V(...d.handle).sub(hinge).applyAxisAngle(axis,d.angle).add(hinge)
    if(d.meshes[0]==='Tailgate')assert(swung.z<d.handle[2]-.07)
    else assert(Math.abs(swung.x)>Math.abs(d.handle[0])+.55)
  }
  console.log(m.id,JSON.stringify({nodes:out.length,triangles:triangles(out),dimensions:xyz(span(b)),
    wheels:m.wheels.map(w=>w.radius),hipY:m.seats.map(s=>s.hip[1]),doors:m.doors.length,
    restMM:round(rest*1000),maxTreadMM:round(runout*1000),lowDeltaMM:round(lowDelta*1000),bytes:payload.length}))
}

const args=process.argv.slice(2)
const wanted=args.filter(a=>!a.startsWith('--'))
assert(wanted.every(id=>catalog.some(row=>row[0]===id)))
mkdirSync(root,{recursive:true})
for(const row of catalog){
  if(wanted.length&&!wanted.includes(row[0]))continue
  try{
    const data=await survey(row),path=root+row[0],json=JSON.stringify(data.mount,null,2)+'\n'
    if(!args.includes('--check')){
      await verify(data,data.bytes,data.mount)
      writeFileSync(path+'.glb',data.bytes)
      writeFileSync(path+'.json',json)
    }
    const file=readFileSync(path+'.glb'),record=readFileSync(path+'.json','utf8')
    assert.equal(hash(file),hash(data.bytes))
    assert.equal(record,json)
    if(args.includes('--check'))await verify(data,file,JSON.parse(record))
  }catch(error){console.error(row[0],error);process.exitCode=1}
}

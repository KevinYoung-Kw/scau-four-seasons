// SPDX-License-Identifier: MIT
// The only input to this stage is an unordered list of indexed triangle meshes.
import * as T from 'three'
import assert from 'node:assert/strict'
import {pack} from '../rebind.mjs'
const vec=(...v)=>new T.Vector3(...v)
const size=b=>b.getSize(vec()),center=b=>b.getCenter(vec())
const round=x=>+x.toFixed(6)
const point=v=>v.toArray().map(round)
const one=(list,label)=>{
  assert.equal(list.length,1,label+': found '+list.length)
  return list[0]
}
const suffix=p=>(p.z>0?'F':'R')+(p.x>0?'L':'R')
const slots=['FL','FR','RL','RR']
function islands(g) {
  const {position:p,color}=g.attributes, n=p.count
  const parent=Int32Array.from({length:n},(_,i)=>i)
  function root(i) {
    while (parent[i]!==i) {parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  const f=g.index.array
  for(let i=0;i<f.length;i+=3){
    const a=root(f[i])
    parent[root(f[i+1])]=a
    parent[root(f[i+2])]=a
  }
  const sets=new Map()
  for(let i=0;i<n;i++){
    const key=root(i)
    if(!sets.has(key))sets.set(key,[])
    const v=vec().fromBufferAttribute(p,i); v.index=i; sets.get(key).push(v)
  }
  return Array.from(sets,([k,v])=>{
    const b=new T.Box3().setFromPoints(v)
    return {b,p:center(b),s:size(b),v,colour:new T.Color().fromBufferAttribute(color,k).getHexString()}
  }).sort((a,b)=>b.v.length-a.v.length)
}

// No source node or material names. Side orientation is recovered after flatten().
function group(flat,cove){
  const parts={}
  const match=(key,test)=>{
    const obj=one(flat.filter(g=>test(size(g.boundingBox),center(g.boundingBox),g.attributes.position.count)),key)
    assert(!Object.values(parts).includes(obj),key+' duplicates another role')
    parts[key]=obj
  }
  match('Shell',s=>s.z>4.5&&s.y>1.2)
  match('Cabin',(s,p,n)=>s.z>2&&s.z<3.2&&s.y>1&&n>5000)
  match('Steering',(s,p,n)=>s.x>.35&&s.x<.4&&s.y>.33&&n>1000)
  match('RearGlass',(s,p)=>s.x>1.55&&s.z>1&&s.z<3.8&&s.y<.75&&p.y>1)
  match('ShieldGlass',(s,p)=>s.x>1.4&&p.z>.58&&p.z<.99&&p.y>1&&s.y>.4)
  match('FrontLamps',(s,p,n)=>p.z>2&&n>400)
  match('Indicators',(s,p)=>s.z>4&&s.y<.35)
  match('TailLamps',(s,p)=>p.z< -1.94&&s.x>1.6)
  match('Dashboard',(s,p)=>s.z<.16&&s.x>.5&&p.z>.48&&p.y>.69)
  if(cove){
    match('HatchGlass',(s,p)=>p.z< -1.45&&s.x>1.2&&s.x<1.5&&s.y>.4)
    match('RoofGlass',(s,p)=>p.y>1.5&&s.x>1)
    match('LensesGlass',(s,p,n)=>p.z>2&&n<400)
  }
  for(const id of slots){
    match('Tyre'+id,(s,p)=>suffix(p)===id&&Math.abs(s.y-s.z)<.01&&s.y>.6&&s.x<.29)
    if(cove)match('Pad'+id,(s,p)=>suffix(p)===id&&s.x<.04&&p.y<.42)
    if(id[0]==='F'){
      match('Panel'+id,(s,p)=>suffix(p)===id&&s.x<.55&&s.y>1&&s.z>1)
      match('Glass'+id,(s,p)=>suffix(p)===id&&s.x<.19&&s.y>.43&&s.z>1)
    }
  }
  assert.equal(flat.length,Object.keys(parts).length)
  return parts
}

// Least-squares plane of the torus, constrained to an X axis through the
// grip points. Project the inner and outer rim before measuring grip radius.
function steering(g){
  const ring=islands(g)[0],q=ring.v.map(v=>v.clone().sub(ring.p))
  const sum=fn=>q.reduce((s,v)=>s+fn(v),0)
  const tilt=.5*Math.atan2(2*sum(v=>v.y*v.z),sum(v=>v.y*v.y-v.z*v.z))
  const normal=vec(0,-Math.sin(tilt),Math.cos(tilt))
  const radial=q.map(v=>v.projectOnPlane(normal).length())
  const r=.5*(Math.min(...radial)+Math.max(...radial))
  assert(r>.15&&r<.2)
  return {meshes:['Steering'],pivot:point(ring.p),axis:point(normal),
    grips:[1,-1].map(side=>point(ring.p.clone().add(vec(side*r,0,0))))}
}
function tyre(g){
  const rubber=islands(g).find(k=>k.s.y>.6&&k.s.z>.6&&k.s.x>.15)
  assert(rubber)
  const radius=Math.max(...rubber.v.map(v=>Math.hypot(v.z-rubber.p.z,v.y-rubber.p.y)))
  assert(Math.abs(radius-rubber.s.y/2)<.001)
  return {hub:rubber.p.clone(),radius,width:rubber.s.x}
}
function pull(pieces,side){
  const body=one(pieces.filter(k=>k.p.x*side>.81&&k.p.z<.15&&k.p.z> -1.24&&
    k.s.z>.157&&k.s.z<.167&&k.s.y>.017&&k.s.y<.04),'handle')
  const grip=body.p.clone()
  grip.x+=side*body.s.x/2
  return grip
}
function door(id,hinge,grip){
  const side=Math.sign(grip.x)
  return {meshes:['Panel'+id,'Glass'+id],hinge:point(hinge),handle:point(grip),
    axis:[0,1,0],angle:-side*(id[0]==='F'?1.13:1.29)}
}
function front(g,id){
  const side=id==='FL'?1:-1,pieces=islands(g)
  const skin=one(pieces.filter(k=>k.s.y>.4&&k.s.z>1&&k.p.x*side>.81&&k.v.length>230),'front panel')
  const front=new T.Box3().setFromPoints(skin.v.filter(v=>v.z>skin.b.max.z-.001))
  return door(id,center(front),pull(pieces,side))
}

function seats(inside,doors,cove,parts){
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide})
  const obstacles=['Shell','Cabin'].map(name=>new T.Mesh(parts[name],mat))
  const floor=Math.max(...inside.filter(k=>k.s.z>1.9&&k.s.y<.06).map(k=>k.b.max.y))
  const pedals=inside.filter(k=>k.p.z>.56&&k.p.x>.19&&k.p.y<.48&&k.s.y>.11&&k.s.y<.14&&k.s.x>.067&&k.s.x<.1)
    .sort((a,b)=>b.p.x-a.p.x)
  assert(Number.isFinite(floor)&&pedals.length===2,'floor or pedals')
  return slots.map((id,i)=>{
    const rear=i>1,side=i%2?-1:1
    const pad=one(inside.filter(k=>{
      if(cove&&rear)return k.s.x>1.25&&k.s.y<.001&&k.s.z>.39&&k.p.z<-.6
      if(k.p.x*side<.26)return false
      if(cove)return k.s.x>.29&&k.s.x<.3&&k.s.y<.001&&k.s.z>.3&&Math.abs(k.p.z)<.1
      return k.s.x>.48&&k.s.x<.54&&Math.abs(k.s.y-.106)<.001&&k.s.z>.45&&(rear?k.p.z<-.6:Math.abs(k.p.z)<.12)
    }),'seat cushion '+id)
    const head=one(inside.filter(k=>k.p.x*side>.22&&k.s.x>.28&&k.s.x<.32&&k.s.y>.19&&k.s.y<.21&&
      k.p.y>.78&&(rear?k.p.z<-.8:k.p.z<-.15&&k.p.z>-.49)),'headrest '+id)
    const hip=vec(head.p.x,pad.b.max.y+.088,pad.p.z-(rear?0:.035))
    const eye=vec(hip.x,hip.y+.632,hip.z+(rear?.142:.164))
    const feet=[1,-1].map((q,j)=>point(vec(i===0?pedals[j].p.x:hip.x+q*.098,floor+.001,
      rear?hip.z+.379:pedals[j].b.min.z-.155)))
    // Some trims have a second sheet above the carpet. Use the exposed
    // floor directly below each shoe rather than the nominal mat thickness.
    for(const foot of feet){
      const ray=new T.Raycaster(vec(...foot).add(vec(0,.05,0)),vec(0,-1,0),0,.1)
      const exposed=ray.intersectObjects(obstacles,false)[0]
      assert(exposed,'missing heel support')
      foot[1]=round(exposed.point.y+.001)
    }
    const handle=doors[i].handle
    return {door:i,hip:point(hip),eye:point(eye),feet,exit:point(vec(handle[0]+side*.61,0,handle[2]-.18))}
  })
}

// Measure the centre of the modelled gasket running round the rear wheel.
// The SUV uses a swept tube, the other four have individual gasket strips.
function arch(pieces,cove,sill){
  if(cove){
    const seam=one(pieces.filter(k=>k.colour==='181d22'&&k.p.z<-.8&&k.s.y>.69&&k.s.z>.38),'rear piping')
    const v=seam.v.slice().sort((a,b)=>a.y-b.y)
    const out=[]
    for(let i=0;i<v.length;i+=5){
      const q=v.slice(i,i+5).reduce((s,p)=>s.add(p),vec()).divideScalar(5)
      out.push([q.y,q.z])
    }
    // Retain the painted edge to 0.7 mm without creating a horizontal
    // clipping plane for every five-vertex ring of the gasket.
    function simplify(points){
      const [a,b]=points[0],[c,d]=points.at(-1)
      let peak=.0007,index=0
      for(let j=1;j<points.length-1;j++){
        const [y,z]=points[j]
        const error=Math.abs(z-b-(d-b)*(y-a)/(c-a))
        if(error>peak){index=j;peak=error}
      }
      return index?simplify(points.slice(0,index+1)).slice(0,-1).concat(simplify(points.slice(index))):
        [points[0],points.at(-1)]
    }
    return simplify(out)
  }
  const out=pieces.filter(k=>k.v.length===10&&k.p.x*k.p.x>.55&&k.p.z<-.45&&k.p.z> -1.3&&k.s.y>.05)
    .map(k=>[k.p.y,k.p.z]).sort((a,b)=>a[0]-b[0])
  assert.equal(out.length,7,'rear wheel arch trim')
  const [[ya,za],[yb,zb]]=out
  out.unshift([sill,za+(sill-ya)*(zb-za)/(yb-ya)])
  return out
}

// Clip only triangles which span a seam. New vertices are barycentric samples
// of the source triangle. A new inner return connects the skin to the door card.
function cut(g,plan){
  const out=new Map(),cache=[],p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color
  const get=i=>cache[i]??={p:vec().fromBufferAttribute(p,i),n:vec().fromBufferAttribute(n,i),c:new T.Color().fromBufferAttribute(c,i)}
  const xyz=q=>q.toArray().map(x=>Math.round(1e6*x)).join(',')
  function emit(name,poly){
    if(poly.length<3)return
    if(!out.has(name))out.set(name,{p:[],n:[],c:[],index:[],keys:new Map()})
    const a=out.get(name)
    const idx=poly.map(q=>{
      const key=[xyz(q.p),xyz(q.n),xyz(q.c)].join('/')
      if(!a.keys.has(key)){
        a.keys.set(key,a.p.length/3)
        for(const k of ['p','n','c'])a[k].push(...q[k].toArray())
      }
      return a.keys.get(key)
    })
    for(let i=2;i<idx.length;i++){
      const tri=[idx[0],idx[i-1],idx[i]]
      if(new Set(tri).size===3)a.index.push(...tri)
    }
  }
  function split(poly,fn){
    const yes=[],no=[]
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],d=fn(a.p),e=fn(b.p)
      if((d<0)!==(e<0)){
        const t=d/(d-e)
        const q={p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize(),c:a.c.clone().lerp(b.c,t)}
        yes.push(q);no.push(q)
      }
      const dst=e<0?no:yes
      dst.push(b)
    }
    return [yes,no]
  }
  const f=g.index.array
  for(let j=0;j<f.length;j+=3){
    const tri=[get(f[j]),get(f[j+1]),get(f[j+2])]
    const q=plan[f[j]]
    if(typeof q==='string'){emit(q,tri);continue}
    const {panel,lead,tail,outline,liner}=q
    const keep=poly=>{if(!q.crop)emit('Shell',poly)}
    if(tri.every(v=>v.p.z<tail-.02)){
      keep(tri);continue
    }
    const [back,front]=split(tri,v=>lead-v.z)
    keep(front)
    if(!back.length)continue
    if(q.rail){
      const [rail,fixed]=split(back,v=>v.z-tail)
      emit(panel,rail);emit('Shell',fixed);continue
    }
    let [rest,bottom]=split(back,v=>v.y-outline[0][0])
    keep(bottom)
    for(let i=1;i<outline.length&&rest.length;i++){
      const [y,z]=outline[i-1],[y1,z1]=outline[i]
      const [strip,top]=split(rest,v=>y1-v.y)
      rest=top
      if(!strip.length)continue
      const [inside,rear]=split(strip,v=>v.z-z-(v.y-y)*(z1-z)/(y1-y))
      keep(rear)
      if(inside.length<3)continue
      emit(panel,inside)
      if(!liner)continue
      const lining=inside.map(v=>({p:vec(liner,v.p.y,v.p.z),n:vec(-Math.sign(liner),0,0),c:new T.Color(0x2c3033)}))
      emit(panel,lining.slice().reverse())
      for(let k=0;k<inside.length;k++){
        const next=(k+1)%inside.length,a=inside[k].p,b=inside[next].p
        if(a.distanceTo(b)<.000001)continue
        const edge=[xyz(a),xyz(b)].sort().join(';')
        if(q.edges.has(edge))q.edges.delete(edge)
        else q.edges.set(edge,[a,b,lining[next].p,lining[k].p])
      }
    }
    keep(rest)
  }
  for(const q of new Set(plan)){
    if(!q.liner)continue
    for(const quad of q.edges.values()){
      const n=new T.Triangle(...quad.slice(0,3)).getNormal(vec())
      if(n.lengthSq()>.5)emit(q.panel,quad.map(p=>({p,n,c:new T.Color(0x19222c)})))
    }
  }
  return Array.from(out,([name,s])=>{
    const g=new T.BufferGeometry()
    for(const [key,a] of [['position',s.p],['normal',s.n],['color',s.c]])g.setAttribute(key,new T.Float32BufferAttribute(a,3))
    g.setIndex(s.index);g.computeBoundingBox()
    return [name,g]
  })
}
function rear(parts,cove,inside,doors){
  const shell=islands(parts.Shell),glass=islands(parts.RearGlass)
  const change=new Map()
  for(const [row,side] of [1,-1].entries()){
    const id=slots[row+2],panel='Panel'+id
    const same=k=>k.p.x*side>.6
    const body=shell.filter(same),grip=pull(body,side)
    const pane=one(glass.filter(k=>same(k)&&k.p.z<0&&k.p.z> -1&&k.s.z>.55),'rear pane')
    const front=parts['Panel'+slots[row]].boundingBox
    const lead=cove?one(body.filter(k=>k.p.z>-.36&&k.p.z<-.33&&k.s.y>.45&&k.s.z>.02&&k.s.z<.04),'B post').b.max.z:
      Math.min(...body.filter(k=>k.p.z>-.43&&k.p.z<-.19&&k.s.y>1&&k.s.z<.001).map(k=>k.p.z))-.002
    const outline=arch(body,cove,front.min.y)
    const tail=pane.b.min.z
    const sill=outline[0][0],belt=pane.b.min.y
    const railTop=Math.max(outline.at(-1)[0]+.04,belt+.035)
    outline.push([railTop,outline.at(-1)[1]],[railTop+.024,tail],[pane.b.max.y+.1,tail])
    const main=one(body.filter(k=>k.s.z>1.9&&k.s.y>.56&&k.p.y<.75&&k.p.y>.48&&k.colour!=='141b24'&&k.colour!=='323437'),'sidewall')
    const edge=main.v.filter(p=>Math.abs(p.z-lead)<.07&&p.y>sill&&p.y<belt)
    assert(edge.length>=2,'rear door leading edge')
    const hinge=vec(center(new T.Box3().setFromPoints(edge)).x,(sill+belt)*.5,lead)
    const card=one((cove?inside:body).filter(k=>same(k)&&k.s.z>.6&&k.s.z<1.1&&
      k.p.z<-.45&&k.p.z> -1&&k.s.y>.4&&k.s.y<.66&&k.s.x<.12),'interior trim')
    const liner=card.p.x+side*.028
    hinge.x=.45*hinge.x+.55*liner
    doors.push(door(id,hinge,grip))
    const profile={panel,outline,lead,tail:Math.min(tail,...outline.map(q=>q[1])),liner,edges:new Map()}
    change.set(main,profile)
    change.set(pane,'Glass'+id)
    // The rectangular rear door cards of the street cars extend into
    // the wheel well. Trim these hidden ends at the same seam as the skin.
    change.set(card,cove?panel:{...profile,liner:0,crop:true})
    if(cove){
      const pad=one(inside.filter(k=>same(k)&&k.p.z<-.45&&k.p.z> -1&&k.s.z>.55&&k.s.z<.61&&k.s.y>.18&&k.s.y<.26),'trim pad')
      change.set(pad,panel)
    }
    for(const k of body){
      if(change.has(k))continue
      const {s,p,colour}=k
      if(p.distanceTo(grip)<.115&&s.z<.21){change.set(k,panel);continue}
      if(cove){
        if(colour==='181d22'&&p.z<-.8&&p.z> -1.35&&s.y>.69&&s.z>.38||
          Math.abs(p.z-pane.p.z)<.01&&s.z>.7&&s.z<.8||
          Math.abs(p.z-tail)<.018&&p.y>.93&&s.z<.04)change.set(k,panel)
        else if(s.z>1.5&&s.z<1.75&&p.x*side>.75&&p.y>.8)
          change.set(k,{...profile,rail:true,liner:0,tail})
      }else{
        if(colour==='414442'&&p.z<-.45&&p.z> -1.3&&s.z<.16||
           colour==='2c3033'&&p.z<-.5&&s.z>.9&&s.z<1||
           colour==='848b91'&&p.y>belt-.18&&p.z<lead&&p.z> -1.15&&s.y<.07)
          change.set(k,panel)
        else if(s.z>.95&&k.b.max.z>=lead-.08&&k.b.min.z<lead-.55&&p.y>belt-.13&&p.y<1.4)
          change.set(k,{...profile,rail:true,liner:0,tail})
        else if(s.z>3&&p.y<.62&&s.y>.46)
          change.set(k,{...profile,liner:0})
      }
    }
  }
  const merged=new Map()
  for(const [name,pieces] of [['Shell',shell],['RearGlass',glass],['Cabin',inside]]){
    const plan=[]
    for(const k of pieces)for(const p of k.v)plan[p.index]=change.get(k)??name
    for(const [key,g] of cut(parts[name],plan)){
      if(!merged.has(key))merged.set(key,[])
      merged.get(key).push(g)
    }
  }
  for(const [key,list] of merged) {
    const g=list.length===1?list[0]:mergeGeometries(list)
    g.computeBoundingBox()
    parts[key]=g
  }
}
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Measure the inner pull surface, roof lip and sill of each newly opened
// door. The ray to the lip starts near the hip and moves inboard from the
// hinge. Rear seats need extra forward clearance over the wheel housing.
function openings(parts,doors,seats){
  const material=new T.MeshBasicMaterial({side:T.DoubleSide})
  const body=['Shell','Cabin'].map(name=>new T.Mesh(parts[name],material))
  for(const [i,door] of doors.entries()){
    const side=i%2?-1:1,[hx,,hz]=door.hinge,[,hy,gz]=door.handle
    const [,height,seatZ]=seats[i].hip,z=seatZ+(i>1?.184:.125)
    const panel=new T.Mesh(parts[door.meshes[0]],material)
    const up=vec(0,1,0)
    for(let r=.02;r<.34;r+=.005){
      const origin=vec(hx-side*r,height+.09,z)
      const hits=new T.Raycaster(origin,up,0,1.2).intersectObjects(body,false)
      const lip=hits.find(q=>q.point.y>height+.75)
      if(lip){door.rail=point(lip.point);break}
    }
    assert(door.rail,'no fixed upper rail')
    const ray=new T.Raycaster(vec(side*.42,hy-(i>1?.09:.022),hz-(hz-gz)*(i>1?.326:.47)),vec(side,0,0),0,.8)
    const pull=ray.intersectObject(panel,false)[0]
    assert(pull,'no interior surface')
    door.inner=point(pull.point)
    const bottom=panel.geometry.boundingBox.min.y
    const target=vec(hx,height+.1,z)
    const threshold=new T.Raycaster(target,vec(0,-1,0),0,.85).intersectObjects(body,false)[0]
    door.sill=point(vec(hx,Math.max(bottom,threshold?.point.y??0),z))
  }
  material.dispose()
}

export function survey(flat,cove){
  const parts=group(flat,cove)
  const hull=parts.Shell.boundingBox,origin=center(hull)
  const tyres=slots.map(id=>tyre(parts['Tyre'+id]))
  origin.y=Math.min(...tyres.map(w=>w.hub.y-w.radius))
  const height=Math.max(...flat.map(g=>g.boundingBox.max.y))-origin.y
  for(const g of flat)g.translate(-origin.x,-origin.y,-origin.z)
  const wheels=tyres.map((w,i)=>({mesh:'Tyre'+slots[i],hub:point(w.hub.sub(origin)),radius:round(w.radius),width:round(w.width),steer:i<2}))
  const {x:width,z:length}=size(hull)
  const doors=slots.slice(0,2).map(id=>front(parts['Panel'+id],id))
  const inside=islands(parts.Cabin)
  rear(parts,cove,inside,doors)
  const data={width:round(width),length:round(length),height:round(height),
    wheels,doors,seats:seats(inside,doors,cove,parts),steering:steering(parts.Steering)}
  openings(parts,doors,data.seats)
  return {data,parts}
}

// Reuse the deterministic vertex-colour encoder. Install the source licence
// and glass appearances before the GLB is written or handed to the loader.
export function encode(parts,copyright){
  const glb=pack(parts)
  const length=glb.readUInt32LE(12),doc=JSON.parse(glb.toString('utf8',20,20+length))
  doc.asset.copyright=copyright
  for(const mat of doc.materials){
    const glass=mat.name.endsWith('Glass')||mat.name.startsWith('FinishGlass')
    mat.alphaMode=glass?'BLEND':'OPAQUE'
    mat.pbrMetallicRoughness.baseColorFactor[3]=glass?.27:1
  }
  const raw=Buffer.from(JSON.stringify(doc))
  const json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)])
  const header=Buffer.from(glb.subarray(0,20))
  header.writeUInt32LE(glb.length+json.length-length,8)
  header.writeUInt32LE(json.length,12)
  return Buffer.concat([header,json,glb.subarray(20+length)])
}

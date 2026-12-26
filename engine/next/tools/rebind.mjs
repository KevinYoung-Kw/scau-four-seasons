// SPDX-License-Identifier: MIT
// Geometry-only pipeline: the importer is the only code which sees source
// transforms. The remainder accepts anonymous triangle soups in metres.
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import assert from 'node:assert/strict'
const vec = (x,y,z) => new T.Vector3(x,y,z)
const xyz = v => [v.x,v.y,v.z]
const round = n => Math.round(n*1e5)/1e5
const measure = v => xyz(v).map(round)
const center = b => b.getCenter(vec())
const size = b => b.getSize(vec())
const avg = ns => ns.reduce((a,b)=>a+b,0)/ns.length

export async function flatten(bytes) {
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
  const flat=[]
  scene.updateMatrixWorld()
  scene.traverse(m=>{
    if (!m.isMesh) return
    // Bake into +X left, +Z forward. Do not propagate node names, hierarchy,
    // rotations, extras, materials, authoring pivots or other attributes.
    const raw=m.geometry, g=new T.BufferGeometry()
    for(const key of ['position','normal','color'])g.setAttribute(key,raw.attributes[key].clone())
    g.setIndex(raw.index.clone())
    g.applyMatrix4(m.matrixWorld).rotateY(Math.PI)
    g.computeBoundingBox()
    flat.push(g)
  })
  return flat
}

// Recover independent pads, rims, tyre casings, handles and screen inserts
// by triangle connectivity. This is deliberately insensitive to part order.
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
const one=(arr,pred,name)=>{
  const hits=arr.filter(pred)
  assert.equal(hits.length,1,'Need one '+name)
  return hits[0]
}
const posSide=x=>x>0?'L':'R'
function classify(g) {
  const p=center(g.boundingBox), s=size(g.boundingBox), side=posSide(p.x)
  if (s.z>4.8) return 'Shell'
  if (s.z>4) return 'Indicators'
  if (s.z>2.8) return 'Cabin'
  if (s.y<.02 && s.x>1) return 'Trim'
  if (s.x<.32 && s.z>.6 && Math.abs(s.y-s.z)<.01)
    return 'Tyre'+(p.z>0?'F':'R')+side
  if (s.x<.05 && s.z<.1 && p.y<.5) return 'Pad'+(p.z>0?'F':'R')+side
  if (s.x<.6 && s.y>1) return 'Panel'+side
  if (s.x<.25 && s.y>.4) return 'Pane'+side
  if (s.x<.5 && s.y<.5) return 'Rim'
  if (p.z>2) return s.x>1.76?'Lens':'LowBeam'
  if (p.z< -2) return 'Stop'
  if (p.y>1.3) return 'Sunroof'
  if (p.z>0) return 'Shield'
  return s.z>1?'Quarter':'RearGlass'
}

function wheel(parts,id) {
  const tyre=parts['Tyre'+id]
  const rubber=islands(tyre)[0]
  const hub=rubber.p, r=avg([rubber.s.y,rubber.s.z])/2
  const radius=Math.max(...rubber.v.map(p=>Math.hypot(p.y-hub.y,p.z-hub.z)))
  assert(Math.abs(radius-r)<.0001 && Math.abs(hub.y-radius)<.0001)
  const fixed=center(parts['Pad'+id].boundingBox)
  assert(Math.abs(fixed.x-hub.x)<rubber.s.x/2 && fixed.distanceTo(hub)<r)
  return {id, hub:measure(hub), radius:round(radius), width:round(rubber.s.x),
    contact:measure(vec(hub.x,0,hub.z)), steeringAxis:[0,1,0], axle:[1,0,0],
    caliper:measure(fixed), steerable:id[0]==='F'}
}

// A least-squares fit to the transverse circular hub faces gives a stable
// shaft axis, unlike a bounding box of a rim with asymmetric thumb rests.
function steering(g) {
  const pieces=islands(g), ring=pieces[0]
  const circles=pieces.filter(k=>k.s.x>.14 && k.s.x<.17 && k.v.length>=24
    && k.v.every(v=>Math.abs(v.distanceTo(k.p)-k.s.x*.5)<.0002))
  assert(circles.length>=2)
  let yz=0, yy=0
  for(const {v,p} of circles)for(const q of v){yz+=(q.y-p.y)*(q.z-p.z);yy+=(q.y-p.y)**2}
  const axis=vec(0,yz/yy,-1).normalize()
  const radial=ring.v.map(v=>v.clone().sub(ring.p).projectOnPlane(axis).length())
  const inner=Math.min(...radial), outer=Math.max(...radial), r=(inner+outer)/2
  const grips=[1,-1].map(side=>measure(ring.p.clone().add(vec(side*r,0,0))))
  return {center:measure(ring.p), axis:measure(axis), inner:round(inner), outer:round(outer), grips}
}

function door(g, side) {
  const c=islands(g)
  const skin=one(c,k=>k.s.z>1 && k.s.y>.5 && k.v.length>250,'outer door skin')
  const leading=skin.v.filter(v=>v.z>skin.b.max.z-.001)
  const front=new T.Box3().setFromPoints(leading)
  const handle=one(c,k=>k.s.z>.14 && k.s.z<.18 && k.s.y>.018 && k.s.y<.028 && side*k.p.x>.85,'recessed handle')
  const inside=one(c,k=>k.s.z>.15 && k.s.z<.2 && k.s.y>.018 && k.s.y<.028 && side*k.p.x<.78,'interior release')
  const grab=handle.p.clone()
  grab.x+=side*handle.s.x/2
  const seam=center(front)
  // Locate the barrel on the metal edge. Its axis spans the middle 60%
  // of the front seam. Handle normal and thumb pad sit on the outer skin.
  const span=size(front).y*.30
  const pin=seam.clone()
  return {hinge:measure(pin),axis:[0,1,0],pins:[-1,1].map(i=>measure(pin.clone().add(vec(0,i*span,0)))),
    handle:measure(grab), innerHandle:measure(inside.p), latch:measure(vec(side*Math.abs(skin.p.x),grab.y,skin.b.min.z)),
    sill:measure(vec(side*Math.abs(skin.p.x),skin.b.min.y,skin.p.z)),glassSide:posSide(grab.x),
    exit:measure(vec(side*(Math.abs(grab.x)+.60),0,skin.b.min.z-.145))}
}
function interior(g, doors) {
  const c=islands(g)
  const mat=one(c,k=>k.s.z>1.9 && k.s.x>1.5 && k.s.y<.05,'cabin carpet')
  const floor=mat.b.max.y
  const pedals=c.filter(k=>k.p.x>0 && k.p.y<.37 && k.p.z>.5 && k.s.x>.08 && k.s.x<.10 && k.s.y>.1)
    .sort((a,b)=>b.p.x-a.p.x)
  assert.equal(pedals.length,2)
  const seats=[1,-1].map((side,i)=>{
    const cushion=one(c,k=>side*k.p.x>.22 && k.s.x>.28 && k.s.x<.31 && k.s.z>.3 &&
      k.s.y<.002 && k.p.y>.39 && k.p.y<.43 && Math.abs(k.p.z)<.1,'cushion crest')
    const pad=cushion.p, hip=pad.clone().add(vec(0,.088,-.035))
    const plane=one(c,k=>side*k.p.x>.22 && k.p.y>.95 && k.s.x>.30 && k.s.y>.18 && k.s.y<.21 && k.p.z>-.5,'headrest')
    // Offsets are fitting allowances for this game avatar and viewpoint.
    // Heel-to-toe reach is measured back from the nearest pedal face.
    const eye=vec(hip.x,plane.b.max.y+.028,hip.z+.171)
    const feet=pedals.map(({p,b})=>measure(vec((p.x-pad.x*side)+pad.x,floor+(i?.001:.003),b.min.z-.153)))
    const hands=feet.map(([x])=>measure(vec(x,hip.y+.064,hip.z+.215)))
    return {hip:measure(hip),eye:measure(eye),cushion:measure(pad),headrest:measure(plane.p),
      feet,hands,exit:doors[i].exit,threshold:doors[i].sill}
  })
  const screens=c.filter(k=>k.colour==='0d242c' && k.p.z>0).sort((a,b)=>a.s.x-b.s.x)
  assert.equal(screens.length,2)
  const panels=screens.map(({p,v,s})=>{
    const dy=v.reduce((sum,q)=>sum+(q.y-p.y)**2,0)
    const yz=v.reduce((sum,q)=>sum+(q.y-p.y)*(q.z-p.z),0)
    const normal=vec(0,yz/dy,-1).normalize()
    const h=vec(0,-normal.z,normal.y)
    const offset=Math.max(...v.map(q=>q.clone().sub(p).dot(normal)))
    const halfHeight=Math.max(...v.map(q=>q.clone().sub(p).dot(h)))
    return {center:measure(p.clone().addScaledVector(normal,offset+.0015)),normal:measure(normal),
      size:[round(s.x*.90),round(2*halfHeight*.84)]}
  })
  return {seats,panels,floor:round(floor),pedals:pedals.map(p=>measure(p.p))}
}

export function survey(flat) {
  const parts=Object.fromEntries(flat.map(g=>[classify(g),g]).sort(([a],[b])=>a<b?-1:a>b?1:0))
  assert.equal(Object.keys(parts).length,flat.length,'Ambiguous geometry classification')
  const wheels=['FL','FR','RL','RR'].map(id=>wheel(parts,id))
  const hull=size(parts.Shell.boundingBox)
  const doors=[door(parts.PanelL,1),door(parts.PanelR,-1)]
  const controls=steering(parts.Rim)
  const cabin=interior(parts.Cabin,doors)
  const track=avg(wheels.map(v=>2*Math.abs(v.hub[0])))
  const base=avg(wheels.map(v=>2*Math.abs(v.hub[2])))
  for (const w of wheels) {
    assert(Math.abs(Math.abs(w.hub[0])*2-track)<.0001 && Math.abs(Math.abs(w.hub[2])*2-base)<.0001)
  }
  // Separate the flush pull and its metal thumb mark from the door panel.
  // Keep the dark backing in the door recess.
  for(const d of doors) {
    const name='Panel'+d.glassSide, g=parts[name]
    const pulls=islands(g).filter(k=> (k.colour==='12a6ba'||k.colour==='bdc5cd') &&
      Math.abs(k.p.z-d.handle[2])<.09 && Math.abs(k.p.y-d.handle[1])<.013 &&
      Math.abs(k.p.x-d.handle[0])<.012 && k.s.z<.18)
    const pullIds=new Set(pulls.flatMap(k=>k.v.map(v=>v.index)))
    const groups=[[],[]], index=g.index.array
    for(let j=0;j<index.length;j+=3)
      groups[pullIds.has(index[j])?1:0].push(index[j],index[j+1],index[j+2])
    for(const [i,list] of groups.entries()){
      const piece=new T.BufferGeometry(), ids=Array.from(new Set(list))
      assert(i===0 || ids.length===80,'Unexpected handle topology '+ids.length+' '+d.glassSide)
      const remap=new Map(ids.map((k,j)=>[k,j]))
      piece.setIndex(list.map(k=>remap.get(k)))
      for(const [key,a] of Object.entries(g.attributes)){
        const array=new a.array.constructor(ids.length*a.itemSize)
        ids.forEach((old,j)=>array.set(a.array.subarray(old*a.itemSize,(old+1)*a.itemSize),j*a.itemSize))
        piece.setAttribute(key,new T.BufferAttribute(array,a.itemSize,a.normalized))
      }
      piece.computeBoundingBox()
      parts[i?'Pull'+d.glassSide:name]=piece
    }
  }
  cutRear(parts,doors,cabin)
  const data={schema:3,axes:'+X left, +Y up, +Z forward',units:'m',track:round(track),base:round(base),
    width:round(hull.x),length:round(hull.z),height:round(Math.max(...flat.map(g=>g.boundingBox.max.y))),
    radius:round(avg(wheels.map(w=>w.radius))), wheels,doors,controls,...cabin,
    // Design limits for the fresh rig, validated by the geometric sweeps.
    limits:{bump:.068,droop:.118,lock:.81,doorAngle:1.13,handwheelRatio:1.15}}
  return {data,parts}
}

// Deterministic static GLB. All nodes are sibling meshes with identity frames.
// Normals and original linear colours survive; the finish is fitted afresh.
export function pack(parts) {
  const doc={asset:{version:'2.0',generator:'Wushan world-space shell',copyright:'KevinYoung-Kw, MIT'},
    scenes:[{nodes:[]}],scene:0,nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[]}
  const chunks=[]
  let length=0
  function collect(bytes) {
    chunks.push(bytes)
    length+=bytes.length
    const gap=(4-length%4)%4
    if(gap) { chunks.push(Buffer.alloc(gap));length+=gap }
  }
  function attribute(array,componentType,type,count,props={}) {
    const offset=length
    collect(Buffer.from(array.buffer,array.byteOffset,array.byteLength))
    const view=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:array.byteLength,
      target:type==='SCALAR'?34963:34962})-1
    return doc.accessors.push({bufferView:view,componentType,type,count,...props})-1
  }
  for(const [name,g] of Object.entries(parts)) {
    const {position:p,normal:n,color:c}=g.attributes
    const colour=new Uint16Array(c.count*4), surface=new Uint16Array(c.count*2)
    const glass=/^(Shield|PaneR?[LR]$|RearGlass|Sunroof|Quarter|Lens)/.test(name)
    const sample=new T.Color()
    for(let i=0;i<c.count;i++){
      colour.set([c.getX(i),c.getY(i),c.getZ(i),1].map(x=>Math.round(x*65535)),4*i)
      const id=sample.fromBufferAttribute(c,i).getHexString()
      const rm=glass?[.12,.1]:id==='12a6ba'?[.23,.34]:
        ['576066','bdc5cd','939aa2','bdcad1','848b91'].includes(id)?[.27,.62]:
        name.startsWith('Tyre')?[.73,.04]:name==='Cabin'?[.68,.02]:[.42,.11]
      surface.set(rm.map(x=>Math.round(x*65535)),i*2)
    }
    const attributes={
      POSITION:attribute(p.array,5126,'VEC3',p.count,{min:xyz(g.boundingBox.min),max:xyz(g.boundingBox.max)}),
      NORMAL:attribute(n.array,5126,'VEC3',n.count),
      COLOR_0:attribute(colour,5123,'VEC4',c.count,{normalized:true}),
      _COAT:attribute(surface,5123,'VEC2',c.count,{normalized:true})}
    assert(p.count<65536)
    const indices=attribute(new Uint16Array(g.index.array),5123,'SCALAR',g.index.count)
    const material=doc.materials.push({name:'Finish'+name,doubleSided:true,alphaMode:glass?'BLEND':'OPAQUE',
      pbrMetallicRoughness:{roughnessFactor:.42,metallicFactor:.14,baseColorFactor:[1,1,1,glass?.3:1]}})-1
    const mesh=doc.meshes.push({primitives:[{attributes,indices,material}]})-1
    doc.scenes[0].nodes.push(doc.nodes.push({name,mesh})-1)
  }
  doc.buffers.push({byteLength:length})
  const text=Buffer.from(JSON.stringify(doc)), padding=(4-text.length%4)%4
  const json=Buffer.concat([text,Buffer.alloc(padding,32)])
  const words=(...args)=>Buffer.from(new Uint32Array(args).buffer)
  return Buffer.concat([words(0x46546c67,2,28+json.length+length,json.length,0x4e4f534a),json,
    words(length,0x004e4942),...chunks])
}

// The rear openings are painted on the original continuous quarter panels.
// Follow the mesh seam around the wheel arch and divide crossed triangles
// exactly, keeping interpolated normals. No surface is switched off at runtime.
function cutRear(parts,doors,cabin) {
  const shell=islands(parts.Shell), glass=islands(parts.Quarter), inside=islands(parts.Cabin)
  const output=new Map()
  function stream(id) {
    if(!output.has(id))output.set(id,{pos:[],rgb:[],norm:[],index:[],keys:new Map()})
    return output.get(id)
  }
  const key=p=>[p.x,p.y,p.z].map(v=>Math.round(v*1e6)).join('/')
  const solid=(p,n,colour)=>({p,n,c:new T.Color(colour)})
  function emit(id,poly) {
    if(poly.length<3)return
    const m=stream(id)
    const ids=poly.map(({p,n,c})=>{
      const k=key(p)+'/'+key(n)+'/'+c.getHexString()
      if(m.keys.has(k))return m.keys.get(k)
      const idx=m.pos.length/3
      m.keys.set(k,idx)
      m.pos.push(...xyz(p));m.rgb.push(c.r,c.g,c.b);m.norm.push(...xyz(n))
      return idx
    })
    for(let i=2;i<ids.length;i++)if(new Set([ids[0],ids[i-1],ids[i]]).size===3)
      m.index.push(ids[0],ids[i-1],ids[i])
  }
  function split(poly,distance) {
    const yes=[],no=[]
    for(let i=0;i<poly.length;i++) {
      const a=poly[i],b=poly[(i+1)%poly.length]
      const x=distance(a.p),y=distance(b.p)
      if((x<0)!==(y<0)) {
        const t=x/(x-y)
        const cut={p:a.p.clone().lerp(b.p,t), n:a.n.clone().lerp(b.n,t).normalize(), c:a.c.clone().lerp(b.c,t)}
        yes.push(cut); no.push(cut)
      }
      ;(y<0?no:yes).push(b)
    }
    return [yes,no]
  }
  const base=one(inside,k=>k.s.x>1.25&&k.p.z<-.5&&k.s.z>.39&&k.s.y<.001&&k.p.y>.35,'rear cushion')
  const rules=new Map(),boundaries=[new Map(),new Map()]
  function assign(k,kind,id,side,extra={}) {
    for(const p of k.v)rules.set(p,{kind,id,side,...extra})
  }
  for(const [row,side] of [1,-1].entries()) {
    const id=side>0?'RL':'RR'
    const same=k=>k.p.x*side>0
    const pane=one(glass,k=>same(k)&&k.s.z>.6,'rear door window')
    const pillar=one(shell,k=>same(k)&&k.s.z<.045&&k.s.z>.02&&k.s.y>.45&&k.p.z<-.33&&k.p.z>-.36,'B pillar')
    const handle=one(shell,k=>same(k)&&k.colour==='12a6ba'&&k.s.z>.155&&k.s.z<.17&&k.p.z<-.8&&k.p.z> -1.3,'rear pull')
    const seam=one(shell,k=>same(k)&&k.colour==='181d22'&&k.s.y>.69&&k.s.z>.39&&k.p.z<-.85,'rear door seam')
    const skin=one(shell,k=>same(k)&&k.s.z>4&&k.p.x*side>.84&&k.s.y>.7,'side skin')
    const liner=one(inside,k=>same(k)&&k.s.z>.6&&k.s.z<.7&&k.p.z<-.45&&k.s.y>.4,'rear card')
    const pad=one(inside,k=>same(k)&&k.s.z>.55&&k.s.z<.61&&k.p.z<-.45&&k.s.y>.18&&k.s.y<.26,'rear trim')
    const rest=one(inside,k=>same(k)&&k.s.x>.27&&k.s.x<.31&&k.p.z<-.8&&k.s.y>.18&&k.p.y>.82,'rear headrest')
    const lead=round(pillar.b.max.z)
    // Sample the dark surround's centre line as a piecewise linear cut.
    const ordered=seam.v.slice().sort((a,b)=>a.y-b.y)
    const outline=[]
    for(let i=0;i<ordered.length;i+=5){
      const stripe=ordered.slice(i,i+5)
      outline.push([avg(stripe.map(v=>v.y)),avg(stripe.map(v=>v.z))])
    }
    // Keep the seam to sub-millimetre precision without cutting one full
    // horizontal band for every vertex ring of the decorative piping.
    function simplify(points) {
      const [ya,za]=points[0],[yb,zb]=points.at(-1)
      let worst=.00072, split=0
      for(let i=1;i<points.length-1;i++){
        const [y,z]=points[i], error=Math.abs(z-(za+(zb-za)*(y-ya)/(yb-ya)))
        if(error>worst){worst=error;split=i}
      }
      return split?[...simplify(points.slice(0,split+1)).slice(0,-1),...simplify(points.slice(split))]:
        [points[0],points.at(-1)]
    }
    outline.splice(0,outline.length,...simplify(outline))
    outline.push([1.1,outline.at(-1)[1]])
    const heel=outline[0], lower=heel[0]
    const nose=skin.v.filter(v=>Math.abs(v.z-lead)<.003&&v.y>lower&&v.y<.86)
    assert(nose.length>4)
    const box=new T.Box3().setFromPoints(nose)
    const hinge=vec(center(box).x,(lower+pane.b.min.y)*.5,lead)
    const grip=handle.p.clone();grip.x+=side*handle.s.x*.5
    const hip=vec(rest.p.x,base.p.y+.088,base.p.z)
    const feet=[1,-1].map(s=>measure(vec(hip.x+s*.098,cabin.floor+.001,hip.z+.355)))
    const hands=[1,-1].map(s=>measure(vec(hip.x+s*.108,hip.y+.072,hip.z+.205)))
    const exit=measure(vec(side*1.53,0,handle.p.z-.15))
    const sill=measure(vec(hinge.x,lower,(lead+heel[1])*.5))
    doors.push({hinge:measure(hinge),axis:[0,1,0],pins:[-.18,.18].map(d=>measure(hinge.clone().add(vec(0,d,0)))),
      handle:measure(grip),innerHandle:measure(vec(side*.716,pad.b.max.y,pad.p.z+.13)),
      latch:measure(vec(grip.x,grip.y,outline.find(a=>a[0]>=grip.y)[1])),sill,glassSide:id,exit})
    cabin.seats.push({hip:measure(hip),eye:measure(vec(hip.x,hip.y+.646,hip.z+.142)),cushion:measure(vec(hip.x,base.p.y,base.p.z)),
      headrest:measure(rest.p),feet,hands,exit,threshold:sill})
    assign(pane,'Pane',id,side)
    assign(skin,'skin',id,side,{outline,lead,row})
    assign(liner,'Panel',id,side);assign(pad,'Panel',id,side)
    for(const k of shell.filter(same)) {
      if(k===handle||(k.colour==='bdc5cd'&&k.p.distanceTo(handle.p)<.08&&k.s.length()<.024))assign(k,'Pull',id,side)
      else if(k===seam||k.p.distanceTo(handle.p)<.02&&k.s.z<.19)assign(k,'Panel',id,side)
      else if(k.s.z>1.48&&k.s.z<1.61&&k.p.x*side>.75&&k.p.y>.8)
        assign(k,'rail',id,side,{lead,tail:pane.b.min.z})
      else if((Math.abs(k.p.z-pane.p.z)<.015&&k.s.z>.7&&k.s.z<.8)||
              (Math.abs(k.p.z-pane.b.min.z)<.019&&k.p.y>.93&&k.s.z<.04))
        assign(k,'Panel',id,side)
    }
  }
  for(const [name,pieces] of [['Shell',shell],['Cabin',inside],['Quarter',glass]]) {
    const g=parts[name], {position,normal,color}=g.attributes
    const marked=[], fixed=[]
    for(const k of pieces)for(const p of k.v)marked[p.index]=rules.get(p)
    const read=i=>({p:vec().fromBufferAttribute(position,i),n:vec().fromBufferAttribute(normal,i),c:new T.Color().fromBufferAttribute(color,i)})
    const f=g.index.array
    for(let j=0;j<f.length;j+=3) {
      const q=marked[f[j]]
      if(!q) {fixed.push(f[j],f[j+1],f[j+2]);continue}
      const tri=[read(f[j]),read(f[j+1]),read(f[j+2])]
      if(q.kind!=='skin' && q.kind!=='rail') {emit(q.kind+q.id,tri);continue}
      const [back,front]=split(tri,p=>q.lead-p.z)
      emit(name,front)
      if(q.kind==='rail'){
        const [moving,tail]=split(back,p=>p.z-q.tail)
        emit(name,tail);emit('Panel'+q.id,moving)
        continue
      }
      if(!back.length)continue
      if(back.every(v=>v.p.z<q.outline.at(-1)[1]-.004)){emit(name,back);continue}
      let [unused,bottom]=split(back,p=>p.y-q.outline[0][0])
      emit(name,bottom)
      for(let i=1;i<q.outline.length && unused.length;i++){
        const [y,z]=q.outline[i-1],[y1,z1]=q.outline[i]
        const [strip,rest]=split(unused,p=>y1-p.y)
        unused=rest
        if(!strip.length)continue
        const [moving,rear]=split(strip,p=>p.z-z-(p.y-y)*(z1-z)/(y1-y))
        emit(name,rear)
        if(moving.length<3)continue
        const panel='Panel'+q.id
        emit(panel,moving)
        const n=vec(-q.side,0,0)
        const lining=moving.map(({p})=>solid(vec(q.side*.778,p.y,p.z),n,0x2c3033))
        emit(panel,lining.slice().reverse())
        const contour=boundaries[q.row]
        for(let k=0;k<moving.length;k++){
          const next=(k+1)%moving.length, a=moving[k].p, b=moving[next].p
          if(a.distanceTo(b)<.000001)continue
          const edge=[key(a),key(b)].sort().join(';')
          if(contour.has(edge))contour.delete(edge)
          else contour.set(edge,[a,b,lining[next].p,lining[k].p])
        }
      }
      emit(name,unused)
    }
    // Keep untouched geometry indexed. Repack only changed triangles so the
    // car fits a 16-bit index buffer without increasing the draw count.
    const retained=new Set(fixed), dst=stream(name), ids=new Map()
    for(const i of retained){
      ids.set(i,dst.pos.length/3)
      const {p,n,c}=read(i)
      dst.pos.push(...xyz(p));dst.norm.push(...xyz(n));dst.rgb.push(c.r,c.g,c.b)
    }
    for(const i of fixed)dst.index.push(ids.get(i))
  }
  for(const [row,edges] of boundaries.entries()){
    const id=row?'RR':'RL'
    for(const quad of edges.values()){
      const n=new T.Triangle(...quad.slice(0,3)).getNormal(vec())
      if(n.lengthSq()<.5) continue
      emit('Panel'+id,quad.map(p=>solid(p,n,0x19222c)))
    }
  }
  for(const [name,s] of output) {
    const g=new T.BufferGeometry()
    for(const [key,a] of [['position',s.pos],['normal',s.norm],['color',s.rgb]])
      g.setAttribute(key,new T.Float32BufferAttribute(a,3))
    g.setIndex(s.index)
    g.computeBoundingBox()
    parts[name]=g
  }
}

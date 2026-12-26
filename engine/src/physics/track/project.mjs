// SPDX-License-Identifier: MIT
// The foreground and the worker use the exact same full-resolution
// membrane solver. No decimation or render-to-solver feedback.
import {SkinField} from './skin.mjs'
import {Creases} from './crease.mjs'
import {foilPoint} from './foil.mjs'
import {Nose} from './nose.mjs'
import {bodyPlanes,wheelShapes,Clearance,worldPlanes} from './contact.mjs'
import {fittingContacts,patchBand,press} from './interlock.mjs'
import {membrane,hasPanelNormals,contactWords} from './truss.mjs'
import {walls} from './vehicle.mjs'
const {min,max,abs,cos,sin}=Math

// Area-weighted normals on indexed dynamic meshes. Work directly in the
// three contiguous float arrays. No Vector3 allocation per triangle.
export function rebuildNormals(g){
  const p=g.attributes.position.array,n=g.attributes.normal.array,a=g.index.array
  n.fill(0)
  for(let i=0;i<a.length;i+=3){
    const j=a[i]*3,k=a[i+1]*3,l=a[i+2]*3
    const x=p[k]-p[j],y=p[k+1]-p[j+1],z=p[k+2]-p[j+2]
    const u=p[l]-p[j],v=p[l+1]-p[j+1],w=p[l+2]-p[j+2]
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u
    n[j]+=nx;n[j+1]+=ny;n[j+2]+=nz
    n[k]+=nx;n[k+1]+=ny;n[k+2]+=nz
    n[l]+=nx;n[l+1]+=ny;n[l+2]+=nz
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2]
    const k=1/Math.sqrt(max(1e-30,x*x+y*y+z*z))
    n[i]=x*k;n[i+1]=y*k;n[i+2]=z*k
  }
  g.attributes.normal.needsUpdate=true
}

// Uprights and brake ducts use the non-spinning hub basis. Resolve their
// vertices on the same side of the wall as the rest of the suspension.
export function placeDuct(rest,pos,w,inv,hub,target,fit){
  const transform=inv.clone().multiply(hub.matrix)
  const back=transform.clone().invert()
  for(let j=0;j<rest.length;j+=3){
    const x=rest[j]
    const lower=w.front?.145:.195
    const crush=w.duct*max(0,min(1,(abs(x)-lower)/.071))
    target.set(x-Math.sign(x)*crush,rest[j+1],rest[j+2])
    if(fit.plane.faces.length){
      target.applyMatrix4(transform)
      fit.fit(target.x,target.y,target.z,-1)
      target.set(fit.x,fit.y,fit.z).applyMatrix4(back)
    }
    pos.setXYZ(j/3,target.x,target.y,target.z)
  }
}

function restoreLiner({ids,drop,inner},p){
  for(let k=0;k<ids.length;k++){
    const t=3*ids[k]
    inner.setXYZ(k,p[t],p[t+1],p[t+2])
    p[t+1]+=drop[k]
  }
  inner.needsUpdate=true
}

export function solveSkin(parts,field,race,car,plane,arms,warm=false){
  const {zones,frame}=car.structure
  const flex=warm||frame.flex>.0001||frame.shell.motion>.005
  const fit=new Clearance(plane,wheelShapes(car))
  const active=zones.map(z=>warm||z.nodes.some(n=>abs(n.q)>.00002||
    z.spatial&&(abs(n.lift)>.00002||abs(n.cross)>.00002)))
  const fittings=fittingContacts(car,null,fit.tyres)
  const words=contactWords(fittings)
  field.sheet??=parts.some(p=>p.lid||p.m.userData.backing==='bonnet')
  field.update(car,fit,flex,active,fittings)
  const shade=active.some(Boolean)||frame.peak>.005
  for(const part of parts){
    const {m,normals}=part
    if(!m.visible)continue
    if(part.steering){
      part.steering.c=cos(car.wheels[0].steer)
      part.steering.t=sin(car.wheels[0].steer)
    }
    part.crease.contacts.fill(0)
    field.apply(part,fit,zones[0],active[0])
    if(part.suspension)arms(part.pos)
    // A single membrane carries both faces of the hem. Use its
    // underside for the clearance solve against broken lamp modules,
    // then recover the upper sheet at the local rib depth.
    const bond=part.bond
    const p=part.pos.array
    if(bond){
      const {ids,drop}=bond
      for(let k=0;k<ids.length;k++)p[3*ids[k]+1]-=drop[k]
    }
    const normal=m.geometry.attributes.normal
    let shaded=false,restored=false
    const lower=field.guide&&m.userData.backing==='bonnet'
    if(!lower&&(warm||car.damage||plane.faces.length||plane.solids)){
      const c=field.guide&&part.lid?part.crease.shell(part.lid):part.crease
      if(m.userData.tabs)c.backing=-Math.sign(m.userData.tabs.spec.center[2])
      const attr=shade?normal:null
      const restore=bond?points=>{restoreLiner(bond,points);restored=true}:null
      if(membrane(p,c,plane,race?null:fit.tyres,warm||car.damage,null,fittings,attr,restore,words,car.realtime)){
        shaded=!!attr&&hasPanelNormals()
      }else{
        const band=patchBand(c,p,fittings)
        for(let pass=0;pass<(band?.length?9:4);pass++){
          let residual=0
          if((warm||car.damage)&&pass<5)for(let k=0;k<4;k++){
            residual=c.laminate(p,k&1)
            if(residual<1e-7)break
          }
          // Reserve the last two sweeps for tyres, ground and barriers.
          const loose=band?.length&&pass<7&&press(c,p,band,pass>=5)
          c.collect=true
          const contact=!race&&c.tyres(p,fit.tyres,null,true,plane)
          for(let i=0;i<p.length;i+=3){
            const gap=.002-plane.y-p[i]*plane.i-p[i+1]*plane.j-p[i+2]*plane.k
            if(gap>1e-6)c.move(p,i/3,plane.i*gap,plane.j*gap,plane.k*gap)
          }
          c.wall(p,plane)
          c.collect=false
          if(!contact&&!loose&&residual<1e-7)break
        }
      }
    }
    if(bond){
      if(!restored)restoreLiner(bond,p)
      rebuildNormals(bond.liner.geometry)
    }
    if(shade){
      if(!shaded)rebuildNormals(m.geometry)
    }else{
      normal.array.set(normals.array)
      normal.needsUpdate=true
    }
  }
}


// The nose and the released flaps use the same instantaneous skin as
// the shell. Produce their positions and normals in the same frame job.
export function solveWing(car,chunks,cowl,sections){
  const {foil}=car,nose=new Nose(),v={},offsets=new Float64Array(9)
  for(let i=0;i<sections.length;i++){
    const {m,pos}=sections[i]
    if(m.visible)nose.triangles(car,pos.array,i?m.geometry.index.array:cowl,!!i)
  }
  const wall=worldPlanes(car.walls??walls,car.nearby)
  const fit=new Clearance(wall,wheelShapes(car,true))
  for(const {side,attr,binding} of chunks){
    const group=foil.groups[side],{nodes}=group
    const center=nodes[nodes.length>>1]
    let low=Infinity
    for(let j=0;j<attr.count;j++){
      const k=j*4
      foilPoint(nodes,binding[k],binding[k+1],binding[k+2],binding[k+3],v)
      low=min(low,v.y)
      attr.setXYZ(j,v.x-center.x,v.y-center.y,v.z-center.z)
    }
    // A load cell surrounds several flaps. When it comes to rest,
    // use the lowest actual skin point of the entire connected part
    // as the support rather than the empty corner of a bounding cell.
    offsets[side+4]=0
    if(group.hit?.grounded){
      let floor=Infinity
      for(const n of nodes)floor=min(floor,n.y)
      offsets[side+4]=max(0,low-max(.002,floor))
    }
  }
  for(const g of foil.spans){
    if(!g.hit?.grounded)continue
    for(const h of foil.spans)if(g.hit===h.hit)offsets[g.side+4]=min(offsets[g.side+4],offsets[h.side+4])
  }
  for(const {geometry,side,attr,p,crease} of chunks){
    const {nodes}=foil.groups[side],center=nodes[nodes.length>>1]
    const offset=offsets[side+4]
    for(let j=0;j<attr.count;j++){
      v.x=attr.array[3*j]+center.x
      v.y=attr.array[3*j+1]+center.y-offset
      v.z=attr.array[3*j+2]+center.z
      let hub=-1
      for(let i=0;i<4;i++){
        const w=fit.tyres[i]
        if(abs(v.x-w.x)<.48&&abs(v.z-w.z)<.48){hub=i;break}
      }
      const pad=!side&&!car.wing.drop&&abs(p[j*3])<.112&&p[j*3+2]<.05
      nose.resolve(v,pad,.002)
      fit.fit(v.x,v.y,v.z,hub,.006,true)
      attr.setXYZ(j,fit.x-center.x,fit.y-center.y,fit.z-center.z)
    }
    const a=attr.array
    crease.contacts.fill(0)
    // The spar nodes carry the reaction. Clear the actual flap skin in
    // its own frame too, including the edge between two stations.
    const loose=fittingContacts(car,center)
    const solved=membrane(a,crease,wall,fit.tyres,true,center,loose,geometry.attributes.normal)
    const band=!solved&&patchBand(crease,a,loose)
    if(!solved)for(let pass=0;pass<(band?.length?9:6);pass++){
      let residual=pass<6?crease.laminate(a,false):0
      if(residual>1e-7)residual=crease.laminate(a,true)
      if(residual>1e-6)for(let k=0;k<7;k++)residual=crease.laminate(a,k&1)
      const displaced=band?.length&&press(crease,a,band,pass>=6)
      crease.collect=true
      crease.wall(a,wall,center.x,center.y,center.z)
      const changed=crease.tyres(a,fit.tyres,center)
      crease.collect=false
      for(let j=1;j<a.length;j+=3)a[j]=max(.002-center.y,a[j])
      if(!displaced&&!changed&&residual<1e-7)break
    }
    if(!solved)crease.wall(attr.array,wall,center.x,center.y,center.z)
    if(!solved||!hasPanelNormals())rebuildNormals(geometry)
  }
}

function channels(part,add){
  add(part.pos)
  add(part.m.geometry.attributes.normal)
  if(part.marks)add(part.marks)
  if(part.tint)add(part.tint)
  if(part.bond){
    add(part.bond.inner)
    add(part.bond.liner.geometry.attributes.normal)
  }
}

// Send immutable material coordinates, weld rings and topology once
// per model. The workers never need to decode GLBs or create WebGL objects.
export function describeSkin(parts,field,race,links){
  return {race,nodes:field.nodes,links,parts:parts.map(part=>{
    const {rest,bind,lid,deck,crease,m,mount,follow,steering,suspension,bond}=part
    const {fitting,sectionEnd,backing,liner,core,cooling}=m.userData
    return {rest,bind,lid,deck,crease,mount,follow,steering,suspension,
      userData:{fitting,sectionEnd,backing,liner,core,cooling},
      normals:{array:part.normals.array},marks:!!part.marks,tint:!!part.tint,
      bond:bond&&{ids:bond.ids,drop:bond.drop,index:bond.liner.geometry.index.array}}
  })}
}

// Partition independent exterior panels without cutting a weld, crease
// or other constraint. The racing nose, suspension and foil share nodes
// and must be projected together. Each worker needs only its local field.
export function partitionSkin(info,limit=2){
  const {parts,nodes}=info
  if(info.wing||info.links||parts.length<2)return null
  // A large continuous skin costs more per vertex than small, often
  // hidden fittings. Give its material constraints a lane to themselves
  // where possible. A light or unbalanced model can use fewer workers.
  const wide=limit>=3&&parts.some(p=>p.rest.length>3*65536)
  const costs=parts.map(({rest,bond,userData},i)=>({
    i,cost:rest.length*(wide&&rest.length>3*65536?1.38:bond?1.36:userData.fitting ? .55 : 1)
  })).sort((a,b)=>b.cost-a.cost)
  const order=new Uint8Array(parts.length)
  let load
  for(let count=wide?3:2;count>=2;count--){
    load=new Array(count).fill(0)
    for(const {i,cost} of costs){
      const lane=load.indexOf(Math.min(...load))
      order[i]=lane
      load[lane]+=cost
    }
    if(Math.min(...load)>=Math.max(60000,.36*Math.max(...load)))break
    if(count===2)return null
  }
  const lanes=load.map((_,lane)=>{
    const local=[],lut=new Int32Array(nodes.length).fill(-1)
    const subset=[]
    for(let i=0;i<parts.length;i++){
      if(order[i]!==lane)continue
      const p=parts[i],ids=p.bind.ids.slice()
      for(let k=0;k<ids.length;k++){
        const slot=ids[k]>>>2
        if(lut[slot]<0){
          lut[slot]=local.length*4
          local.push(nodes[slot])
        }
        ids[k]=lut[slot]
      }
      subset.push({...p,bind:{...p.bind,ids}})
    }
    return {race:false,parts:subset,nodes:local}
  })
  return {lanes,order}
}

function setXYZ(i,x,y,z){
  const a=this.array
  a[i*3]=x;a[i*3+1]=y;a[i*3+2]=z
}
// Position and normal storage is supplied by the outgoing packet. The
// attribute length remains valid even after the worker transfers it.
const attr=n=>({array:null,length:n,count:n/3,setXYZ})

export function prepareSkin(info){
  const {race,parts}=info
  const field=new SkinField()
  field.nodes=info.nodes
  field.seal()
  let size=0
  for(const part of parts){
    const {rest,crease,userData,bond}=part
    Object.setPrototypeOf(crease,Creases.prototype)
    const n=rest.length
    part.pos=attr(n)
    part.marks=part.marks?attr(n/3):null
    part.tint=part.tint?attr(n):null
    const attributes={position:part.pos,normal:attr(n)}
    part.m={visible:true,userData,geometry:{attributes,index:{array:crease.index}}}
    if(bond){
      const position=bond.inner=attr(3*bond.ids.length)
      const normal=attr(position.length)
      bond.liner={geometry:{attributes:{position,normal},index:{array:bond.index}}}
    }
    channels(part,a=>size+=a.length)
  }
  const ducts=info.links?.ducts
  if(ducts)for(const d of ducts){
    d.pos=attr(d.rest.length)
    d.pos.array=new Float32Array(d.pos.length)
    size+=d.rest.length
  }
  const wing=info.wing
  if(wing)for(const chunk of wing.chunks){
    const {p,crease}=chunk
    Object.setPrototypeOf(crease,Creases.prototype)
    const position=chunk.attr=attr(p.length),normal=attr(p.length)
    chunk.geometry={attributes:{position,normal},index:{array:crease.index}}
    size+=2*p.length
  }
  return (car,buffer,arms,warm=false)=>{
    const plane=bodyPlanes(car,car.walls??walls,car.nearby)
    for(const part of parts){
      const {m}=part,data=m.userData
      if(data.fitting){
        const tab=car.joints.find(j=>j.spec.key===data.fitting)
        m.visible=!tab?.failed&&!tab?.load
        data.tabs=tab
      }else if(data.sectionEnd){
        const joint=car.joints.find(j=>j.spec.key===data.sectionEnd)
        m.visible=!!joint?.failed&&(data.sectionEnd==='cone'||car.wing.nose.cone<0)
      }
    }
    const result=buffer?.length===size?buffer:new Float32Array(size)
    let start=0
    function bind(a){
      a.array=result.subarray(start,start+a.length)
      start+=a.length
    }
    const starts=new Int32Array(parts.length).fill(-1)
    for(let i=0;i<parts.length;i++)if(parts[i].m.visible){
      const part=parts[i]
      starts[i]=start
      channels(part,bind)
      // Trim hidden by a cover can omit its cosmetic channel. A reused
      // buffer may previously have held a different set of visible parts.
      part.marks?.array.fill(0)
      part.tint?.array.fill(0)
    }
    const used=start
    solveSkin(parts,field,race,car,plane,arms,warm)
    if(wing&&car.foil){
      for(const chunk of wing.chunks){
        bind(chunk.attr)
        bind(chunk.geometry.attributes.normal)
      }
      solveWing(car,wing.chunks,wing.cowl,parts)
    }
    const flaps=start-used
    let mask=0
    if(ducts)for(let j=0;j<ducts.length;j++){
      if(!ducts[j].active)continue
      mask|=1<<j
      const pos=ducts[j].pos
      result.set(pos.array,start)
      start+=pos.length
    }
    return {result,used,flaps,mask,starts}
  }
}

// A fracture can remove channels from the middle of a packet. Match
// immutable part IDs instead of assuming equal sizes mean equal topology.
export function writeChannel(a,x,offset,y,at,t){
  const p=a.array
  if(!y||at<0||!t)p.set(x.subarray(offset,offset+p.length))
  else for(let i=0;i<p.length;i++){
    const v=x[offset+i]
    p[i]=v+(y[at+i]-v)*t
  }
  a.needsUpdate=true
}
export function uploadSkin(parts,frame){
  const {order,next,t}=frame
  const buffers=order?frame.result:[frame.result]
  const ends=order?frame.used:[frame.used]
  const start=new Array(ends.length).fill(0)
  let lane=0,y,at
  function copy(a){
    writeChannel(a,buffers[lane],start[lane],y,at,t)
    start[lane]+=a.array.length
    if(y)at+=a.array.length
  }
  // A loose fitting may have broken off since this panel was sampled.
  // Walk the packet's packed channels, including newly hidden parts.
  // Visibility itself belongs to the newer physics pose.
  for(let i=0;i<parts.length;i++)if(frame.sampled?frame.starts[i]>=0:parts[i].m.visible){
    if(order)lane=order[i]
    if(next){
      at=next.starts[i]
      y=at>=0?(order?next.result[lane]:next.result):null
    }
    const motion=parts[i].motion
    if(motion&&frame.id){
      motion.upload(frame,buffers[lane],start[lane],y,at)
      start[lane]+=motion.size
    }else channels(parts[i],copy)
  }
  for(let i=0;i<ends.length;i++)if(start[i]!==ends[i])throw Error('车身外壳的活动分区不匹配')
}

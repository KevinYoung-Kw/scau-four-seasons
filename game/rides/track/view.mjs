// SPDX-License-Identifier: MIT
import {createResources} from '../../../engine/src/app/resources.ts'
import {sledMesh} from './sled-view.mjs'
import {mannequin} from './mannequin.mjs'
import {sectors} from './belt.mjs'
import {particleView} from './shards.mjs'
import {carrier} from './carrier.mjs'
import {solveSkin,solveWing,placeDuct,describeSkin,uploadSkin,writeChannel} from './project.mjs'
import {prepareKit} from './kit.mjs'
import {cars} from './vehicle.mjs'
import {hubIndex} from './fleet.mjs'
import {wireCart} from './cart.mjs'
import {bonnet,abrasion,underBonnet} from './metal.mjs'
import {Creases} from './crease.mjs'
import {SkinField,deckMask} from './skin.mjs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {frontWing,supportSkin} from './surface.mjs'
import {clamp,dt,height,walls} from './vehicle.mjs'
import {missingWing} from './wing.mjs'
import {foilBinding,sparStation} from './foil.mjs'
import {bodyPlanes,Clearance} from './contact.mjs'
import {canvasMap,course} from './course.mjs'

const {min,max,abs,sin,cos}=Math
const sat=x=>clamp(x,0,1)
const color=(base,metalness=.13,roughness=.4)=>new T.MeshStandardMaterial({color:base,roughness,metalness})

function addDriver(frame) {
  const helmet=new T.Group()
  frame.add(helmet)
  helmet.position.set(0,.823,.015)
  function shell(parent,m,x,y,z,rx,ry,rz) {
    const o=new T.Mesh(new T.SphereGeometry(1,48,30),m)
    o.position.set(x,y,z)
    o.scale.set(rx,ry,rz)
    o.castShadow=true
    parent.add(o)
    return o
  }
  const pearl=color(0xf6f2de,.36,.217), green=color(0x006044,.33,.2), carbon=color(0x11181a)
  const gold=color(0xe6b14f,.65,.17)
  shell(helmet,pearl,0,0,0,.127,.14,.151)
  shell(helmet,green,0,.022,-.002,.128,.098,.154)
  shell(helmet,pearl,0,-.049,-.029,.123,.078,.147)
  shell(helmet,carbon,0,0,-.042,.133,.061,.146)
  shell(helmet,color(0x264a5b,.83,.08),0,0,-.049,.134,.051,.144)
  shell(helmet,gold,0,.05,-.035,.127,.008,.14)
  shell(helmet,green,0,.001,.002,.056,.141,.151)
  shell(helmet,carbon,0,-.075,-.162,.068,.018,.012)
  for(const side of [-1,1]){
    shell(helmet,gold,.132*side,.006,-.026,.005,.012,.012)
    shell(frame,carbon,side*.174,.576,-.063,.078,.074,.155)
    shell(frame,carbon,side*.142,.598,-.47,.042,.064,.054)
  }
  return helmet
}

// Marks, material-space coordinates and the spinning tread remain separate
// from the body upload. Keep camera-only frames and settled cars cheap.
function poseChanged(){
  let last,tick,version,surface
  const prev=[]
  return (car,contact=false)=>{
    const sample=car.poseTime??car.steps
    if(last===car&&tick===sample)return false
    tick=sample
    let dirty=last!==car||version!==car.version||surface!==car.projected
    surface=car.projected
    last=car;version=car.version
    // The chassis may have stopped while a loose fitting is still
    // sliding across it. Refresh the contact band until the parts settle.
    if(car.partsMoving)dirty=true
    if(!contact&&!car.damage&&!car.p.generic&&!car.nearby?.length)return dirty
    const fields=[car.x,car.y,car.s,2.9*car.yaw,2.9*car.pitch,car.roll]
    for(const w of car.wheels)fields.push(w.x,w.y,w.setback,w.steer*.4,w.camber*.4)
    for(let j=0;j<fields.length;j++)if(abs(fields[j]-prev[j])>.00045)dirty=true
    if(dirty)for(let j=0;j<fields.length;j++)prev[j]=fields[j]
    return dirty
  }
}

// Interpolate the eight surrounding node offsets from the undamaged mesh.
// Normalise the rig once. Body vertices live in model space, spinning
// parts in wheel space. Nested forks and steering stacks keep their pivot.
// Original campus meshes remain unchanged.
function prepareFleet(root,p){
  root.updateMatrixWorld(true)
  const body=new T.Group()
  body.name='body'
  const wheelGroups=p.wheels.map(([name])=>root.getObjectByName(name))
  if(!wheelGroups.every(Boolean))throw Error(p.name+' 缺失轮组')
  const steering=root.getObjectByName('Steering')||root.getObjectByName('steering')
  const pivot=steering?.getWorldPosition(new T.Vector3())
  const rendered=new T.Group()
  rendered.add(body)
  const hubs=wheelGroups.map((m,i)=>{
    const pivot=m.getWorldPosition(new T.Vector3())
    const wheel=new T.Group()
    wheel.name=m.name
    wheel.position.copy(pivot)
    rendered.add(wheel)
    return wheel
  })
  root.traverse(m=>{
    if(!m.isMesh)return
    let wheel=-1,steers=false
    for(let n=m;n;n=n.parent){
      if(n.name==='SideStand'||n.name.endsWith('Open')||!n.visible)return
      if(n===steering)steers=true
      if(wheelGroups.includes(n))wheel=wheelGroups.indexOf(n)
    }
    const g=m.geometry.clone()
    g.applyMatrix4(m.matrixWorld)
    if(p.stand&&wheel<0){
      const pos=g.attributes.position
      for(let i=0;i<pos.count;i++){
        const y=pos.getY(i),z=pos.getZ(i)
        if(y<.118&&z>.04&&z<.25)pos.setXYZ(i,pos.getX(i),.118-.15*(z-.14),.14+(.118-y))
      }
    }
    if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
    if(!g.attributes.normal)g.computeVertexNormals()
    const part=new T.Mesh(g,m.material)
    part.name=m.name
    part.castShadow=part.receiveShadow=!part.material.transparent
    if(wheel!==-1){
      const here=hubs[wheel].position
      g.translate(-here.x,-here.y,-here.z)
      hubs[wheel].add(part)
    }else if(/^caliper(F|R)(L|R)$/.test(m.name)){
      const i=p.wheels.findIndex(([key])=>key.endsWith(m.name.slice(-2)))
      if(i>=0){
        const here=hubs[i].position
        g.translate(-here.x,-here.y,-here.z)
        rendered.add(part)
      }else body.add(part)
    }else{
      if(steers&&p.frontCount===1)part.userData.pivot={x:pivot.x,z:pivot.z,c:1,t:0}
      if(steers&&p.frontCount===2)part.userData.rim=pivot
      part.frustumCulled=false
      body.add(part)
    }
  })
  return rendered
}

function bindRig(p,part){
  const {m,rest}=part
  const mount=part.mount=new Uint8Array(rest.length/3)
  const follow=part.follow=new Float32Array(mount.length)
  part.steering=m.userData.pivot
  part.rim=m.userData.rim
  for(let i=0;i<mount.length;i++){
    const x=rest[3*i],y=rest[3*i+1],z=rest[3*i+2]
    const k=hubIndex(p,x,z)
    const [,cx,r,cz,h]=p.wheels[k]
    const radial=Math.hypot(y-r,z-cz)
    if(radial>=r*.98||abs(x-cx)>h+min(r*.57,.136))continue
    mount[i]=k+1
    follow[i]=sat((r*.98-radial)/(.67*r))
  }
}

// Removed panels now have their own mesh. Drop their unused vertices
// from the body solve, retaining the original triangle order, hard normals,
// UV seams and all attributes needed by the render materials.
function compact(g){
  const index=g.index.array,count=g.attributes.position.count
  if(count<256||Object.keys(g.morphAttributes).length)return
  const remap=new Int32Array(count).fill(-1)
  let size=0
  for(const i of index)if(remap[i]<0)remap[i]=size++
  if(size===count)return
  for(const [key,a] of Object.entries(g.attributes)){
    const n=a.itemSize,stride=a.data?.stride??n,offset=a.offset??0
    const src=a.array,dst=new src.constructor(size*n)
    for(let i=0;i<count;i++)if(remap[i]>=0){
      const j=i*stride+offset,k=remap[i]*n
      for(let u=0;u<n;u++)dst[k+u]=src[j+u]
    }
    g.setAttribute(key,new T.BufferAttribute(dst,n,a.normalized))
  }
  const ids=size<65535?new Uint16Array(index.length):new Uint32Array(index.length)
  for(let i=0;i<index.length;i++)ids[i]=remap[index[i]]
  g.setIndex(new T.BufferAttribute(ids,1))
  return remap
}

// Keep two complete material poses resident. Between adjacent solves
// upload only the NEW end once and animate with one uniform. Use the
// same positions for colour and shadow depth. Each panel has its own
// two slots since a release can change visibility in either pose.
function panelMotion(part){
  const slots=[[],[]],ids=[null,null],blend={value:0}
  let size=0
  function install(mesh,marks,tint){
    const g=mesh.geometry
    let declarations='uniform float progress;\n'
    function pair(name,next){
      const a=g.attributes[name],b=a.clone()
      b.setUsage(T.DynamicDrawUsage)
      g.setAttribute(next,b)
      slots[0].push(a);slots[1].push(b)
      size+=a.array.length
      declarations+='attribute '+(a.itemSize===1?'float':'vec3')+' '+next+';\n'
    }
    pair('position','toPosition')
    pair('normal','toNormal')
    if(marks)pair('loadMark','toMark')
    if(tint)pair('color','toColor')
    function bind(mat,source,depth){
      const key=source.customProgramCacheKey()+'-panel-'+Number(!!marks)+Number(!!tint)
      const compile=source.onBeforeCompile
      mat.customProgramCacheKey=()=>key
      mat.onBeforeCompile=(shader,renderer)=>{
        compile.call(mat,shader,renderer)
        shader.uniforms.progress=blend
        shader.vertexShader=declarations+shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n transformed=mix(position,toPosition,progress);')
        if(depth)return
        shader.vertexShader=shader.vertexShader.replace('#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\n objectNormal=mix(normal,toNormal,progress);')
        if(marks)shader.vertexShader=shader.vertexShader.replace('vMark=loadMark;',
          'vMark=mix(loadMark,toMark,progress);')
        if(tint)shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',
          '#include <color_vertex>\n vColor.rgb=mix(color.rgb,toColor,progress);')
      }
    }
    const original=mesh.material
    mesh.material=original.clone()
    bind(mesh.material,original,false)
    if(mesh.castShadow){
      const depth=mesh.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
      bind(depth,depth,true)
    }
  }
  install(part.m,part.marks,part.tint)
  if(part.bond)install(part.bond.liner)
  function send(index,id,values,at){
    if(ids[index]===id)return
    for(const a of slots[index]){
      const end=at+a.array.length
      a.array.set(values.subarray(at,end))
      a.needsUpdate=true
      at=end
    }
    ids[index]=id
  }
  return {
    size,
    reset(){ids[0]=ids[1]=null;blend.value=0},
    // Populate only the unused GPU buffer on approach. Never touch
    // either endpoint while the shader is blending two solved poses.
    prepare(frame,lane,offset){
      if(ids.includes(frame.id)||blend.value!==0&&blend.value!==1)return 0
      send(1-blend.value,frame.id,lane,offset)
      return size
    },
    upload(frame,x,offset,y,at){
      const a=frame.id,b=y&&frame.next.id
      const k=ids[1]===a||ids[0]!==a&&y&&ids[0]===b?1:0
      send(k,a,x,offset)
      if(y)send(1-k,b,y,at)
      const t=y?frame.t:0
      blend.value=k?1-t:t
    }
  }
}

function skin(body,race,p={},arms=null,shared,animate=false) {
  let mountIds
  const parts=[],field=new SkinField()
  body.traverse(m=>{
    if(!m.isMesh||m.userData.bond||m.userData.flap||m.userData.empty||m.userData.fitting&&!m.userData.cover)return
    const remap=compact(m.geometry)
    if(arms&&m===body)mountIds=remap
    const arch=!m.userData.cover&&m.material.name==='su7-plasticblack'
    if(p.kind==='car'&&m.name==='body'){
      const front=p.nose-1.23,rear=p.tail-.82
      supportSkin(m.geometry,(a,i,j)=>min(a[i+2],a[j+2])< -front||max(a[i+2],a[j+2])>rear?.052:.195)
    }else if(arch){
      // A long arch liner facet can span both a shoulder and an opening
      // in the torn cover. Provide intermediate points only in the wells.
      supportSkin(m.geometry,(a,i,j)=>
        min(a[i+1],a[j+1])<.91&&max(abs(a[i]),abs(a[j]))>.48&&
        max(abs(a[i+2]),abs(a[j+2]))>1.18?.039:1.5)
    }else if(p.generic&&p.kind!=='car'&&!m.userData.cover){
      supportSkin(m.geometry,.137)
    }
    const lid=!race&&!m.userData.cover&&bonnet(m,components)
    const pos=m.geometry.attributes.position
    const base=shared?.skin?.parts[parts.length]
    const rest=base?.rest??new Float32Array(pos.count*3)
    if(!base)for(let i=0;i<pos.count;i++) {
      rest[i*3]=pos.getX(i)
      rest[i*3+1]=pos.getY(i)
      rest[i*3+2]=pos.getZ(i)
    }
    const lamp=/^su7-(led|red_illum|glass_clear|glass_red|reflect)$/.test(m.material.name)
    const paint=m.material.name==='su7-carpaint'
    const marks=paint||race||p.generic&&!m.material.transparent&&!m.userData.core?abrasion(m,rest,race):null
    const tint=lamp?new T.BufferAttribute(new Float32Array(pos.count*3).fill(1),3):null
    if(tint){
      m.material=m.material.clone()
      m.material.vertexColors=true
      m.geometry.setAttribute('color',tint)
      m.material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance*=vColor.rgb;')
      }
    }
    const crease=new Creases(pos,m.geometry.index.array,base)
    const deck=base?base.deck:p.deck&&m.name==='body'&&!m.userData.cover?deckMask(p.deck,rest):null
    const part={m,pos,rest,lid,deck,marks,tint,crease,
      bind:base?.bind??field.bind(rest),normals:base?.normals??m.geometry.attributes.normal.clone()}
    part.suspension=!!arms&&m===body
    const liner=lid&&m.children.find(child=>child.userData.bond)
    if(liner){
      const ids=liner.userData.bond
      const inner=liner.geometry.attributes.position
      const drop=Float32Array.from(ids,(id,k)=>rest[3*id+1]-inner.getY(k))
      part.bond={liner,ids,inner,drop}
    }
    // Keep the low grille behind its cover and the bonnet above the
    // lamp brackets. Other faces use the nearest separating direction.
    const grille=/plastic|grille/i.test(m.material.name)
    crease.backing=m.userData.sectionEnd?1:m.userData.liner?2:m.userData.backing?1:m.userData.core?-m.userData.core:
      lid&&paint?3:arch||p.kind==='car'&&m.name==='body'?5:grille?4:0
    // These attributes are rewritten in place throughout crush and
    // replay. Indicate dynamic uploads before the first GL allocation.
    for(const a of [pos,m.geometry.attributes.normal,marks,tint,part.bond?.inner,
      part.bond?.liner.geometry.attributes.normal])a?.setUsage?.(T.DynamicDrawUsage)
    if(!base)crease.bindPly(rest,1.047,.00042)
    if(p.generic)bindRig(p,part)
    if(!base&&!race)crease.bindArches(rest,p,part.mount)
    if(animate)part.motion=panelMotion(part)
    parts.push(part)
  })
  // Instancing is scoped to one model id and its identical assembly
  // order. Never retain the other rig, its materials or its moving pose.
  if(shared?.skin)field.nodes=shared.skin.nodes
  else if(shared)shared.skin={nodes:field.nodes,parts:parts.map(({rest,bind,deck,normals,crease})=>({
    rest,bind,deck,normals,next:crease.next,ply:crease.ply,arch:crease.arch
  }))}
  const changed=poseChanged()
  let version=0,nearWall=false,prepared=0,nextPart=0,lastSample
  function prepare(frame){
    if(!frame?.id||!frame.starts)return
    if(prepared!==frame.id){prepared=frame.id;nextPart=0}
    // Spread the first large upload across the available approach
    // draws. uploadSkin still fills any missing lanes on the deadline.
    let sent=0
    while(nextPart<parts.length&&sent<640*1024){
      const i=nextPart++,p=parts[i],offset=frame.starts[i]
      if(!p.motion||offset<0||!p.m.visible)continue
      const values=frame.order?frame.result[frame.order[i]]:frame.result
      sent+=p.motion.prepare(frame,values,offset)
    }
  }
  field.seal()
  function deform(car,projected){
    // A curved bumper lip can reach a corner one subframe before
    // the nearest rail. Keep the surface constraint active on approach
    // and restore the clean pose when the car backs away without damage.
    const plane=bodyPlanes(car,car.walls??walls,car.nearby)
    const close=!!(plane.faces.length||plane.solids?.length)
    const transition=nearWall!==close
    nearWall=close
    if(!projected&&car.upcomingSkin)prepare(car.upcomingSkin)
    if(car.approachSkin){
      if(arms&&!car.damage)arms(car,mountIds)
      return
    }
    const dirty=changed(car,close)
    if(!transition&&(!dirty||!version&&!car.version&&!p.generic&&!close)){
      if(arms&&!car.damage)arms(car,mountIds)
      return
    }
    version=car.version
    for(const {rim,m} of parts)if(rim&&m.visible){
      m.rotation.z=-2.5*car.steer
      m.position.copy(rim).applyQuaternion(m.quaternion).sub(rim).negate()
    }
    if(projected){
      if(projected.sampled&&projected===lastSample)return
      lastSample=projected.sampled?projected:null
      uploadSkin(parts,projected)
      arms?.upload(projected)
    }else{
      lastSample=null
      for(const p of parts)p.motion?.reset()
      solveSkin(parts,field,race,car,plane,()=>arms(car,mountIds))
    }
  }
  deform.describe=()=>describeSkin(parts,field,race,arms?.describe(mountIds))
  return deform
}

// Inspection view reads the same degrees of freedom and failed links as the
// solver. Broken shear links become two stubs with a visible gap.
function inspection(frame,wheels){
  const group=new T.Group()
  frame.add(group)
  function geometry(count){
    const g=new T.BufferGeometry()
    for(const name of ['position','color'])
      g.setAttribute(name,new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage))
    return g
  }
  const style={vertexColors:true,depthTest:false,depthWrite:false,transparent:true,toneMapped:false}
  const lines=new T.LineSegments(geometry(14200),new T.LineBasicMaterial({...style,opacity:.68}))
  const dots=new T.Points(geometry(1400),new T.PointsMaterial({...style,size:4,sizeAttenuation:false}))
  for(const o of [lines,dots]){
    group.add(o)
    o.frustumCulled=false
    o.renderOrder=o===lines?20:21
  }
  const inner=new T.Color(0x83bfff),ok=new T.Color(0x67f6df), bent=new T.Color(0xffb343), failed=new T.Color(0xff3535)
  function put(o,i,z,n,color){
    const attr=o.geometry.attributes
    attr.position.setXYZ(i,n.x+(n.dx||0)-(z?.side?z.dir*n.q:0),n.y+(n.dy||0),
      -n.s-(n.ds||0)+(z&&!z.side?z.dir*n.q:0))
    attr.color.setXYZ(i,color.r,color.g,color.b)
  }
  const tmp={},tint=new T.Color()
  function stub(o,i,z,a,b){
    for(const k of ['x','s','y','q','dx','dy','ds'])tmp[k]=(a[k]||0)*.72+(b[k]||0)*.28
    put(o,i,z,tmp,failed)
  }
  // Transform the two tread shoulders from the non-spinning hub basis
  // into the frame mesh just as in the contact solver. A rim dent travels
  // with the material, a contact patch stays in the world.
  const local=new T.Matrix4(),toFrame=new T.Matrix4(),vertex=new T.Vector3()
  const tread=Array.from({length:sectors*2},()=>({}))
  const beltColor=new T.Color(0x85b9ff),loaded=new T.Color(0xfeeb82)
  const span=new Map()
  return (car,enabled)=>{
    group.visible=enabled
    if(!enabled)return
    let i=0,j=0
    const skeleton=car.structure.frame
    const lid=car.structure.lid
    const list=[...car.structure.zones,skeleton,skeleton.shell]
    const pack=car.structure.cooler
    if(pack)list.push(pack)
    if(lid)list.push(lid)
    for(const item of list){
      const z=item===skeleton||item===skeleton.shell||item===lid||item===pack?null:item
      const gone=n=>car.wing&&z===car.structure.zones[0]&&missingWing(car,n.x)
      for(const n of item.nodes){
        if(gone(n))continue
        if(z){
          skeleton.sample(n.x,n.y,n.s,n)
          if(z.spatial){
            n.dy+=n.lift
            if(z.side)n.ds+=n.cross
            else n.dx+=n.cross
          }
        }
        put(dots,j++,z,n,z?(n.q>.02?bent:ok):inner)
      }
      for(const b of item.beams){
        if(gone(b.a)||gone(b.b))continue
        const heat=sat(abs(b.strain)*(item===skeleton.shell?25:1.22))
        const color=b.broken?failed:b.peak?bent:tint.copy(z?ok:inner).lerp(bent,heat)
        put(lines,i++,z,b.a,color)
        if(b.broken) {
          stub(lines,i++,z,b.a,b.b)
          stub(lines,i++,z,b.b,b.a)
        }
        put(lines,i++,z,b.b,color)
      }
    }
    if(car.structure.member){
      let prev
      const cross=car.structure.member
      for(const n of cross.nodes){
        const a={x:n.x,y:n.a.y*.59+n.b.y*.41,s:n.s,q:n.q}
        skeleton.sample(a.x,a.y,a.s,a)
        a.dx+=n.dx
        const color=n.chord.peak||n.bend.peak||n.mount.peak?bent:ok
        put(dots,j++,car.structure.zones[0],a,color)
        if(prev){
          put(lines,i++,car.structure.zones[0],prev,color)
          put(lines,i++,car.structure.zones[0],a,color)
        }
        prev=a
      }
    }
    frame.updateWorldMatrix(true,false)
    local.copy(frame.matrixWorld).invert()
    for(const [wheelIndex,w] of car.wheels.entries()){
      if(w.free)continue
      const side=Math.sign(w.restX),s=w.f+car.cg
      const hub={x:w.x,s:s-w.setback,y:w.radius+w.travel+w.anchor.dy}
      for(const height of [-.11,0,.11]){
        const a={x:side*(car.model==='formula'?.21:.48),s:s+(height?height*1.4:-.13),y:w.radius+height}
        skeleton.sample(a.x,a.y,a.s,a)
        const b={x:hub.x+.09*sin(w.steer),s:hub.s-.09*cos(w.steer),y:hub.y+height}
        const broken=w.broken&&!height
        const tint=broken?failed:w.upright>.08?bent:inner
        put(lines,i++,null,a,tint)
        if(broken){stub(lines,i++,null,a,b);stub(lines,i++,null,b,a)}
        put(lines,i++,null,b,tint)
      }
      const b=w.belt
      if(!b)continue
      const mount=wheels[wheelIndex].hub
      mount.updateWorldMatrix(true,false)
      toFrame.multiplyMatrices(local,mount.matrixWorld)
      for(let k=0;k<tread.length;k++){
        const r=b.radius-b.inward[k]
        const a=2*Math.PI*(k%sectors)/sectors
        const t=sat((cos(a)-.75)*4)
        const lane=(k<sectors?-b.shoulder:b.shoulder)+b.side*t*t*(3-2*t)
        vertex.set(lane,-cos(a)*r,-sin(a)*r).applyMatrix4(toFrame)
        const pos=tread[k]
        pos.x=vertex.x;pos.y=vertex.y;pos.s=-vertex.z
        pos.color=b.dent[k]>.002?failed:b.patch[k]>0?loaded:beltColor
        put(dots,j++,null,pos,pos.color)
      }
      for(let k=0;k<tread.length;k++){
        const pos=tread[k],next=tread[k%sectors===sectors-1?k+1-sectors:k+1]
        put(lines,i++,null,pos,pos.color)
        put(lines,i++,null,next,next.color)
        if(k<sectors&&k%3===0){
          put(lines,i++,null,pos,pos.color)
          put(lines,i++,null,tread[k+sectors],tread[k+sectors].color)
        }
      }
    }
    // A released component stays in the world, so convert it back only
    // for drawing in this frame's overlay. Never show a beam over a cut.
    if(car.foil){
      span.clear()
      for(const g of car.foil.spans){
        for(const n of g.nodes){
          vertex.set(n.x,n.y,n.z).applyMatrix4(local)
          const pos={x:vertex.x,y:vertex.y,s:-vertex.z}
          span.set(n,pos)
          put(dots,j++,null,pos,n.contact>.0001?bent:ok)
        }
        for(const b of g.beams){
          if(b.a.ry!==b.b.ry&&b.a.rx!==b.b.rx&&b.a.rz!==b.b.rz)continue
          if(b.k<.64)continue
          const color=b.peak>.002?bent:ok
          put(lines,i++,null,span.get(b.a),color)
          put(lines,i++,null,span.get(b.b),color)
        }
      }
    }
    for(const o of [dots,lines]){
      o.geometry.setDrawRange(0,o===dots?j:i)
      for(const attr of Object.values(o.geometry.attributes))attr.needsUpdate=true
    }
  }
}

// The tyre contact solver runs in the non-spinning hub frame. Evaluate
// the same shoulder indentation and rim set on each rotating material
// vertex, in both the shadow and colour passes.
function tread(wheel) {
  const uniforms={
    revolution:{value:0},contactY:{value:0},beltCentre:{value:new T.Vector3()},
    beltBasis:{value:new T.Matrix3()},beltSize:{value:new T.Vector3()},
    beltNodes:{value:new Float32Array(4*sectors)}
  }
  const patch=shader=>{
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader=`
      attribute vec3 beltSite;
      uniform float revolution;
      uniform float contactY;
      uniform vec3 beltCentre;
      uniform vec3 beltSize;
      uniform mat3 beltBasis;
      uniform vec4 beltNodes[${sectors}];
    `+shader.vertexShader.replace('#include <project_vertex>',`
      vec3 wp=(modelMatrix*vec4(transformed,1.)).xyz;
      vec3 delta=vec3(0.);
      if(beltSize.x>.0001){
        vec3 rel=wp-beltCentre;
        float lane=beltSite.z;
        vec3 dir=rel-beltBasis[0]*lane;
        float rad=beltSite.y;
        float ratio=rad/beltSize.x;
        if(ratio>.41){
          float t=fract(beltSite.x+revolution+1.)*float(${sectors});
          int i=min(int(t),${sectors-1});
          vec4 q=mix(beltNodes[i],beltNodes[(i+1)%${sectors}],fract(t));
          float w=smoothstep(-.64,.64,lane/beltSize.y);
          float tread=smoothstep(.66,.96,ratio);
          float base=mix(q.z,q.w,w);
          float set=mix(base,mix(q.x,q.y,w),tread);
          delta-=dir*(set*smoothstep(.41,.63,ratio)/rad);
          float shoulder=smoothstep(.61,.82,ratio)*(1.-smoothstep(.89,1.,ratio));
          float side=clamp(lane/beltSize.y,-1.,1.);
          float bulge=side*min(.011,.23*max(0.,set-base))*shoulder;
          float stretch=beltSize.z*tread*smoothstep(.75,1.,-dot(dir,beltBasis[1])/rad);
          delta+=beltBasis[0]*(bulge+stretch);
        }
      }
      delta.y+=max(0.,contactY-wp.y-delta.y);
      transformed+=delta*mat3(modelMatrix);
      #include <project_vertex>`)
  }
  // A wheel turns around its local X axis. Cache the material angle
  // and distance to the axle before it spins. One rotation uniform then
  // addresses the 36 live belt sectors for both colour and shadow.
  const basis=new T.Matrix4(),v=new T.Vector3(),q=new T.Quaternion()
  const tilt=wheel.rotation.clone()
  tilt.x=0
  const zero=new T.Matrix4().compose(wheel.position,q.setFromEuler(tilt),wheel.scale)
  function bindWheel(m){
    basis.identity()
    for(let node=m;node!==wheel;node=node.parent){
      if(node.matrixAutoUpdate)node.updateMatrix()
      basis.premultiply(node.matrix)
    }
    basis.premultiply(zero)
    const g=m.geometry
    const pos=g.attributes.position,polar=new Float32Array(3*pos.count)
    for(let i=0,j=0;i<pos.count;i++){
      v.fromBufferAttribute(pos,i).applyMatrix4(basis)
      polar[j++]=Math.atan2(-v.z,-v.y)/(2*Math.PI)
      polar[j++]=Math.sqrt(v.y*v.y+v.z*v.z)
      polar[j++]=v.x
    }
    g.setAttribute('beltSite',new T.BufferAttribute(polar,3))
  }
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  depth.onBeforeCompile=patch
  wheel.traverse(m=>{
    if(!m.isMesh)return
    // A GLB can reuse the same geometry below two different pivots.
    if(m.geometry.hasAttribute('beltSite'))m.geometry=m.geometry.clone()
    bindWheel(m)
    m.material=m.material.clone()
    m.material.onBeforeCompile=patch
    m.customDepthMaterial=depth
  })
  return (v,belt,hub,spin)=>{
    uniforms.contactY.value=v
    if(!belt){uniforms.beltSize.value.set(0,0,0);return}
    uniforms.revolution.value=-(spin/(2*Math.PI)%1)
    hub.updateWorldMatrix(true,false)
    uniforms.beltCentre.value.setFromMatrixPosition(hub.matrixWorld)
    uniforms.beltBasis.value.setFromMatrix4(hub.matrixWorld)
    uniforms.beltSize.value.set(belt.radius,belt.half,belt.side)
    uniforms.beltNodes.value=belt.draw
  }
}
// A plane through the nose would cut livery and suspension as well. Find
// connected shells in the undeformed mesh, welding only for this lookup
// so that hard normals, colours and panel seams survive in the renderer.
function components(geometry) {
  const pos=geometry.attributes.position, ids=geometry.index.array
  const parent=new Int32Array(pos.count), corners=new Map(), boxes=new Map()
  function root(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<pos.count;i++){
    const key=(Math.round(pos.getX(i)*1e4)*60000+Math.round(pos.getY(i)*1e4))*70000+Math.round(pos.getZ(i)*1e4)
    parent[i]=corners.get(key)??i
    corners.set(key,parent[i])
  }
  for(let i=0;i<ids.length;i+=3){
    const a=root(ids[i])
    parent[root(ids[i+1])]=a
    parent[root(ids[i+2])]=a
  }
  for(let i=0;i<pos.count;i++){
    const id=root(i)
    if(!boxes.has(id))boxes.set(id,new T.Box3())
    boxes.get(id).expandByPoint(point.fromBufferAttribute(pos,i))
  }
  return i=>boxes.get(root(i))
}
const point=new T.Vector3()

function wings(scene,body,box) {
  const geometry=body.geometry
  const index=geometry.index.array, kept=[], wingIndices=[]
  for(let i=0;i<index.length;i+=3) {
    const a=index[i], b=index[i+1], c=index[i+2], bounds=box(a)
    const noseTrim=bounds.min.y>.265&&max(abs(bounds.max.x),abs(bounds.min.x))<.048
    if(bounds.max.z>=-2.07||bounds.max.y>=.322||noseTrim){
      kept.push(a,b,c)
      continue
    }
    wingIndices.push(a,b,c)
  }
  geometry.setIndex(kept)
  const assembly=new T.Group()
  const chunks=frontWing(geometry,wingIndices,.435,box,sparStation).map((geo,i)=>{
    const side=[0,-1,1,-2,2,-3,3,-4,4][i]
    geo.translate(-.688*Math.sign(side),-.157,2.47)
    const attr=geo.attributes.position.setUsage(T.DynamicDrawUsage)
    geo.attributes.normal.setUsage(T.DynamicDrawUsage)
    const p=attr.array.slice(),n=geo.attributes.normal.array.slice()
    const part=new T.Mesh(geo,body.material)
    part.userData.flap=true
    part.userData.section=side
    part.castShadow=part.receiveShadow=true
    part.position.x=.688*Math.sign(side)
    assembly.add(part)
    const binding=new Float32Array(attr.count*4),b={}
    for(let j=0;j<attr.count;j++){
      foilBinding(side,attr.getX(j)+.688*Math.sign(side),attr.getY(j),attr.getZ(j),b)
      binding[4*j]=b.base;binding[4*j+1]=b.u;binding[4*j+2]=b.t;binding[4*j+3]=b.r
    }
    const crease=new Creases(attr,geo.index.array)
    crease.bindPly(p,1.026,.00027)
    return {part,geometry:geo,side,attr,binding,p,n,crease}
  })
  // Once the detachable kit has cut the seams, keep only the surviving
  // nose triangles for wing clearance. Do not include the empty gap.
  let layout,last
  function binding(){
    if(layout)return layout
    const p=geometry.attributes.pristine.array,ids=geometry.index.array
    const cowl=[]
    for(let j=0;j<ids.length;j+=3){
      const i=3*ids[j]
      if(p[i+2]<-1.1&&abs(p[i])<.25)cowl.push(ids[j],ids[j+1],ids[j+2])
    }
    return layout={cowl,chunks:chunks.map(({side,binding,p,crease})=>({side,binding,p,crease}))}
  }
  function flap(car){
    const w=car?.wing,frame=car?.projected
    if(frame&&frame===last)return
    last=frame
    if(assembly.parent!==body)body.add(assembly)
    assembly.position.set(w?.x??0,w?.y??.157,-(w?.s??2.47))
    assembly.rotation.z=w?.roll??0
    const foil=car?.foil
    if(!foil&&chunks.every(c=>c.part.parent===assembly))return
    if(foil&&!frame?.flaps){
      const sections=[body,...body.children.filter(m=>m.userData.sectionEnd||['tip','cone'].includes(m.userData.fitting))]
      solveWing(car,chunks,binding().cowl,sections.map(m=>({m,pos:m.geometry.attributes.position})))
    }
    let start=frame?.used,at=frame?.next?.used
    for(const {part,side,attr,p,n,geometry} of chunks){
      const normal=geometry.attributes.normal
      if(!foil){
        assembly.add(part)
        part.position.set(.688*Math.sign(side),0,0)
        attr.array.set(p)
        normal.array.set(n)
      }else{
        if(part.parent!==scene)scene.add(part)
        const {nodes}=foil.groups[side],center=nodes[nodes.length>>1]
        part.position.set(center.x,center.y,center.z)
        if(frame?.flaps)for(const a of [attr,normal]){
          const end=start+a.array.length
          writeChannel(a,frame.result,start,frame.next?.flaps?frame.next.result:null,at,frame.t)
          at+=a.array.length
          start=end
        }
      }
      attr.needsUpdate=normal.needsUpdate=true
      geometry.computeBoundingSphere()
    }
  }
  flap.describe=binding
  return flap
}
// The F1 brake ducts, callipers and uprights are baked into the body
// primitive. Split by connected shell, not by individual coordinates.
// Uprights follow hub steer/camber while the tyre alone spins.
function links(body,wheels,frame,box) {
  const g=body.geometry,{position:pos,normal,color}=g.attributes
  const ids=g.index.array,kept=[],hubs=[[],[],[],[]],spans=[],seen=new Set()
  for(let i=0;i<ids.length;i+=3){
    const {min:a,max:b}=box(ids[i])
    const rear=a.z>0,sign=a.x>0?1:-1
    const z=rear?1.7:-1.7,index=2*(+rear)+ +(sign>0)
    const strip=a.z>=z-.315&&b.z<=z+.315&&a.y>.058&&b.y<.62&&a.x*b.x>0
    const upright=strip&&min(abs(a.x),abs(b.x))>.345
    const arm=strip&&!upright&&max(abs(a.x),abs(b.x))>.395
    for(let k=0;k<3;k++){
      const id=ids[i+k]
      if(upright){hubs[index].push(id);continue}
      kept.push(id)
      if(!arm||seen.has(id))continue
      seen.add(id)
      const p=new T.Vector3().fromBufferAttribute(pos,id)
      const t=sat((abs(p.x)-.108)/(rear?.43:.536))
      spans.push({id,index,p,t})
    }
  }
  g.setIndex(kept)
  hubs.forEach((indices,i)=>{
    const part=new T.BufferGeometry()
    const p=[],n=[],col=[],o=wheels[i].origin
    for(const j of indices){
      p.push(pos.getX(j)-o.x,pos.getY(j)-o.y,pos.getZ(j)-o.z)
      n.push(normal.getX(j),normal.getY(j),normal.getZ(j))
      col.push(color.getX(j),color.getY(j),color.getZ(j))
    }
    part.setAttribute('position',new T.Float32BufferAttribute(p,3))
    part.setAttribute('normal',new T.Float32BufferAttribute(n,3))
    part.setAttribute('color',new T.Float32BufferAttribute(col,3))
    const m=new T.Mesh(part,body.material)
    m.name='upright'
    m.castShadow=m.receiveShadow=true
    wheels[i].hub.add(m)
    wheels[i].scoop={pos:part.attributes.position.setUsage(T.DynamicDrawUsage),rest:Float32Array.from(p),dirty:false}
  })
  const joint={},target=new T.Vector3(),inv=new T.Matrix4()
  function place(car,remap){
    // Cutting the nose rebuilds attributes and compacts the surviving
    // indices. Write the visible arm endpoints before the contact pass.
    const current=g.attributes.position
    inv.copy(frame.matrix).invert()
    const fit=new Clearance(bodyPlanes(car,car.walls??walls,car.nearby),[])
    for(const [i,{hub,scoop}] of wheels.entries()){
      const {rest,pos}=scoop,w=car.wheels[i]
      if(!w.duct&&!scoop.dirty&&!fit.plane.faces.length)continue
      placeDuct(rest,pos,w,inv,hub,target,fit)
      scoop.dirty=!!w.duct||!!fit.plane.faces.length
      pos.needsUpdate=true
    }
    for(const {id,index,p,t} of spans){
      const vertex=remap?remap[id]:id
      if(vertex<0)continue
      const {origin,hub}=wheels[index]
      target.copy(p).sub(origin).applyMatrix4(hub.matrix).applyMatrix4(inv)
      car.structure.frame.sample(p.x,p.y,-p.z,joint)
      fit.fit((p.x+joint.dx)*(1-t)+t*target.x,(p.y+joint.dy)*(1-t)+t*target.y,
        (p.z-joint.ds)*(1-t)+t*target.z,-1)
      current.setXYZ(vertex,fit.x,fit.y,fit.z)
    }
    current.needsUpdate=true
  }
  place.describe=remap=>({spans:spans.map(({id,index,p,t})=>({id:remap?remap[id]:id,index,p,t})),
    origins:wheels.map(w=>w.origin),ducts:wheels.map(w=>({rest:w.scoop.rest}))})
  place.upload=frame=>{
    const b=frame.next
    let start=frame.used+frame.flaps,at=b&&b.used+b.flaps
    for(let i=0;i<wheels.length;i++){
      const scoop=wheels[i].scoop,{pos,rest}=scoop
      const moving=b?.mask&(1<<i)
      if(frame.mask&(1<<i)){
        const end=start+rest.length
        writeChannel(pos,frame.result,start,moving?b.result:b?rest:null,moving?at:0,frame.t)
        start=end
        scoop.dirty=true
      }else if(moving){
        writeChannel(pos,rest,0,b.result,at,frame.t)
        scoop.dirty=true
      }else{
        if(!scoop.dirty)continue
        pos.array.set(rest)
        scoop.dirty=false
      }
      if(moving)at+=rest.length
      pos.needsUpdate=true
    }
  }
  return place
}
// The campus LODs pack normals into normalized integers, often interleaved.
// Deformation writes xyz directly to a contiguous floating point array.
function prepareAttributes(root){
  root.traverse(m=>{
    if(!m.isMesh)return
    for(const [name,a] of Object.entries(m.geometry.attributes)){
      if(name==='normal'&&(a.isInterleavedBufferAttribute||!(a.array instanceof Float32Array))){
        const out=new T.BufferAttribute(new Float32Array(a.count*3),3)
        for(let i=0;i<a.count;i++)out.setXYZ(i,a.getX(i),a.getY(i),a.getZ(i))
        m.geometry.setAttribute(name,out)
      }else if(a.isInterleavedBufferAttribute){
        // Splitting a panel indexes the packed colours by vertex, not stride.
        const n=a.itemSize,arr=new a.array.constructor(a.count*n)
        for(let i=0;i<a.count;i++)for(let j=0;j<n;j++)
          arr[i*n+j]=a.array[i*a.data.stride+a.offset+j]
        m.geometry.setAttribute(name,new T.BufferAttribute(arr,n,a.normalized))
      }
    }
  })
}

// Reuse the campus fastback artwork as a separate test rig. Keep the
// original vehicle and its steering, mass and contact profile untouched.
function testFastback(root,p,base){
  root.traverse(m=>{
    if(!m.isMesh)return
    const {position,color}=m.geometry.attributes
    if(/^wheel(F|R)(L|R)$/.test(m.name)){
      const i=+(m.name[5]==='R'),scale=p.tyre[i]/base.tyre[i]
      m.geometry.scale(1,scale,scale)
      if(color)for(let j=0;j<color.count;j++){
        if(color.getX(j)>.4)color.setXYZ(j,.105,.132,.159)
      }
    }else if(m.name==='body'||m.name.startsWith('door')){
      m.material.roughness=.235
      m.material.envMapIntensity=1.24
      if(color)for(let j=0;j<color.count;j++){
        if(color.getX(j)<.02&&color.getY(j)>.3&&color.getZ(j)>.4)
          color.setXYZ(j,.002,.235,.318)
      }
      // Match the overhangs of the test profile without moving either axle.
      for(let j=0;j<position.count;j++){
        const z=position.getZ(j),end=z<0?base.nose:base.tail
        const t=sat((abs(z)-1.96)/(end-1.96))
        position.setZ(j,z+t*t*(3-2*t)*(z<0?end-p.nose:p.tail-end))
      }
      m.geometry.computeBoundingBox()
      m.geometry.computeBoundingSphere()
    }
  })
}

function assemble(scene,root,race,p={},gpu=false,shared,animate=false,base=null) {
  prepareAttributes(root)
  const rig=base||p
  if(base)testFastback(root,p,base)
  if(rig.generic)root=prepareFleet(root,rig)
  const chassis=new T.Group(), frame=new T.Group()
  chassis.add(frame)
  scene.add(chassis)
  frame.add(root)
  root.traverse(o=>{
    if(!o.isMesh)return
    o.castShadow=true
    o.receiveShadow=true
    const m=o.material
    if(m.name==='su7-carpaint'){
      m.roughness=.205
      m.envMapIntensity=1.32
    }
    if (m.name==='su7-led')m.emissive.set(0xe9f6ff)
    if (m.name==='su7-red_illum')m.emissive.set(0xee0610)
    if (m.name==='formula-body')m.roughness=.30
    if (m.transparent)o.castShadow=false
  })
  const keys=p.generic?p.wheels.map(w=>w[0]):['wheelFL','wheelFR','wheelRL','wheelRR']
  // Native fleet.arrow has separate brake meshes and pivots at the uprights.
  // Move these pivots to tyre centres without shifting the parked geometry.
  const nativeFrame=race&&root.getObjectByName('Frame')
  if(nativeFrame)nativeFrame.name='body'
  const wheels=keys.map((name,i)=>{
    const wheel=root.getObjectByName(name)
    const key=name.slice(-2)
    const hub=new T.Group()
    chassis.add(hub)
    const brake=root.getObjectByName('caliper'+key)
    const origin=wheel.position.clone()
    if(nativeFrame){
      origin.x=(i%2?1:-1)*cars.formula.track[i>>1]/2
      wheel.geometry.translate(wheel.position.x-origin.x,0,0)
    }
    if(brake){
      hub.add(brake)
      if(nativeFrame)brake.position.sub(origin)
      else brake.position.set(0,0,0)
    }
    hub.add(wheel)
    wheel.position.set(0,0,0)
    return {wheel,hub,origin,patch:tread(wheel)}
  })
  const steering=root.getObjectByName('steering')
  const helmet=race?addDriver(frame):null
  const body=root.getObjectByName('body')
  const box=race?components(body.geometry):null
  const flap=race?wings(scene,body,box):null
  const arms=race?links(body,wheels,frame,box):null
  const id=p.generic?p.id:race?'formula':'su7'
  const kit=prepareKit(scene,body,rig,base?.id??id,components,gpu,shared?.fragments)
  cars[id].fittings=kit.specs
  if(!race&&!p.generic)underBonnet(body)
  if(!race)for(const end of [0,1])carrier(body,cars[id],id,end)
  const deform=skin(body,race,rig,arms,shared,animate)
  const inspect=inspection(frame,wheels)
  const patches=new T.Group()
  const shade=canvasMap(128,128,ctx=>{
    const g=ctx.createRadialGradient(64,64,0,64,64,64)
    g.addColorStop(0,'rgba(5,6,10,.96)')
    g.addColorStop(.55,'rgba(6,7,9,.5)')
    g.addColorStop(1,'rgba(5,6,8,0)')
    ctx.fillStyle=g
    ctx.fillRect(0,0,128,128)
  })
  function patch(w,l,x,z) {
    const plane=new T.Mesh(new T.PlaneGeometry(w,l),
      new T.MeshBasicMaterial({map:shade,transparent:true,depthWrite:false}))
    plane.rotation.x=-Math.PI/2
    plane.position.set(x,.014,z)
    patches.add(plane)
  }
  if(p.generic)patch(p.width*(p.single?2.5:3.38),(p.nose+p.tail)*1.38,0,(p.tail-p.nose)/2)
  else patch(3.6,6.65,0,.06)
  if(race)patch(2.6,1,0,-2.42)
  if(p.generic){
    for(const [,x,r,z,width] of p.wheels)patch(width*4.9,r*2.28,x,z)
  }else for (const i of [1,-1]) for(const j of [1,-1])patch(.79,1.15,i*.8,j*(race?1.7:1.5))
  chassis.add(patches)
  const needPose=poseChanged()
  function display(car,beams) {
    kit.display(car)
    if(race)patches.children[1].visible=!car.wing.drop
    const [x,s]=car.point(0,0)
    chassis.position.set(x,0,-s)
    chassis.rotation.y=-car.yaw
    frame.position.y=car.y-car.cg*car.pitch
    frame.rotation.set(car.pitch,0,car.roll,'ZXY')
    if(car.fall){
      const r=car.fall.r
      frame.quaternion.setFromRotationMatrix(new T.Matrix4().set(
        ...r.slice(0,3),0,...r.slice(3,6),0,...r.slice(6),0,0,0,0,1))
      frame.quaternion.premultiply(chassis.quaternion.clone().invert())
    }
    if(helmet){
      steering.quaternion.setFromAxisAngle(new T.Vector3(0,.3145666,.9492354),-2.2*car.steer)
      helmet.rotation.y=-car.steer*.68
      helmet.rotation.z=clamp(car.ax*.006,-.1,.1)
      helmet.rotation.x=clamp(-car.as*.006,-.08,.12)
    }
    for (let i=0;i<wheels.length;i++){
      const {hub,wheel,patch}=wheels[i],w=car.wheels[i]
      if(car.fall){
        if(hub.parent!==frame)frame.add(hub)
        const o=car.fall.hubs[i]
        patch(.003)
        hub.position.set(o.x,o.y,o.z)
        hub.rotation.set(0,-Math.atan2(o.c,o.a),Math.asin(clamp(o.b,-1,1)),'YXZ')
        wheel.rotation.x=-w.spin
        continue
      }
      if(hub.parent!==chassis)chassis.add(hub)
      if(w.free){
        const b=w.free,r=b.r,c=cos(car.yaw),d=sin(car.yaw)
        const u=b.x-x,v=b.z+s
        hub.position.set(c*u+d*v,b.y,c*v-d*u)
        hub.quaternion.setFromRotationMatrix(new T.Matrix4().set(
          ...r.slice(0,3),0,...r.slice(3,6),0,...r.slice(6),0,0,0,0,1))
        hub.quaternion.premultiply(chassis.quaternion.clone().invert())
        hub.updateMatrix()
        patch(.003)
        wheel.rotation.x=-w.spin
        continue
      }
      const xy=car.point(w.x,w.f+car.cg-w.setback)
      hub.position.set(w.x,w.radius+w.y,-w.f-car.cg+w.setback)
      hub.rotation.set(0,-w.steer,-w.camber,'YXZ')
      hub.updateMatrix()
      patch(height(...xy)+w.debris+.003,w.belt,hub,w.spin)
      wheel.rotation.x=-w.spin
    }
    frame.updateMatrix()
    inspect(car,beams)
    deform(car,car.projected)
    if(needPose(car)||!car.damage){
      flap?.(car)
    }else if(car.foil&&car.foil.spans.some(g=>!g.hit?.rest))flap(car)
  }
  return {chassis,display,describe:()=>({...deform.describe(),wing:flap?.describe()}),park:()=>{flap?.(null);kit.display(null)}}
}

// Short linked strips are recorded at the contact patch on simulation ticks,
// so slow playback and rewind leave the same marks as normal-speed driving.
function skidMarks(scene){
  const geo=new T.BufferGeometry()
  const pos=new T.BufferAttribute(new Float32Array(1200*18),3).setUsage(T.DynamicDrawUsage)
  const color=new T.BufferAttribute(new Float32Array(1200*24),4).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position',pos)
  geo.setAttribute('color',color)
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,transparent:true,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true}))
  mesh.frustumCulled=false
  scene.add(mesh)
  let tail=null,wet,count=0,used=0
  return car=>{
    const last=car.marks.at(-1)
    if(tail===last&&wet===car.wet)return
    // A trail can span many skipped presentation frames. Append only
    // when the complete previous prefix survives and colour is unchanged.
    const append=tail&&wet===car.wet&&car.marks[count-1]===tail
    const start=append?used:0
    let i=start
    for(let j=append?count:0;j<car.marks.length;j++){
      const {a,b,heat,width}=car.marks[j]
      const x=b.x-a.x,s=b.s-a.s,length=Math.hypot(x,s)
      if(length<.005||length>1.15)continue
      const dx=s*width*.5/length,ds=-x*width*.5/length
      for(const k of [-1,1,2,-1,2,-2]){
        const p=abs(k)===1?a:b,side=Math.sign(k)
        pos.setXYZ(i,p.x+side*dx,.0105,-p.s-side*ds)
        color.setXYZW(i++,.019,.021,.021,.42*heat*(car.wet?.26:1))
      }
    }
    tail=last;wet=car.wet;count=car.marks.length;used=i
    geo.setDrawRange(0,i)
    if(i>start){
      pos.addUpdateRange(start*3,(i-start)*3)
      color.addUpdateRange(start*4,(i-start)*4)
      pos.needsUpdate=color.needsUpdate=true
    }
  }
}
// Keep the two passes of a transparent pane consecutive in the normal
// depth-sorted render list. Switching one material's side twice per draw
// invalidates its program key every frame. A stable back material uses
// the same pose uniforms, lighting and skin palette as the front.
function prepareGlass(rig){
  rig.traverse(mesh=>{
    const front=mesh.material
    if(!mesh.isMesh||!front?.isMeshStandardMaterial||front.isMeshPhysicalMaterial||
       !front.transparent||front.side!==T.DoubleSide||front.forceSinglePass||
       front.onBeforeRender!==T.Material.prototype.onBeforeRender)return
    const back=front.clone()
    back.side=T.BackSide
    back.onBeforeCompile=front.onBeforeCompile
    back.customProgramCacheKey=front.customProgramCacheKey
    back.color=front.color
    back.emissive=front.emissive
    front.side=T.FrontSide
    front.shadowSide??=T.DoubleSide
    front.onBeforeRender=(renderer,scene,camera,geometry,object,group)=>{
      back.opacity=front.opacity
      back.emissiveIntensity=front.emissiveIntensity
      renderer.renderBufferDirect(camera,scene,geometry,back,object,group)
    }
    front.addEventListener('dispose',()=>back.dispose())
  })
}

// Each GLB load has its own materials and textures. World-space fragments
// and the mounted meshes share a single identity parent for disposal.
function disposeRig(rig,keep){
  rig.removeFromParent()
  const resources=new Set()
  function material(m){
    if(!m||resources.has(m))return
    resources.add(m)
    for(const value of Object.values(m))if(value?.isTexture)resources.add(value)
  }
  rig.traverse(o=>{
    if(o.geometry)resources.add(o.geometry)
    if(o.skeleton)resources.add(o.skeleton)
    if(Array.isArray(o.material))o.material.forEach(material)
    else material(o.material)
    material(o.customDepthMaterial)
    material(o.customDistanceMaterial)
  })
  // The other car may still be drawing the same immutable fragments.
  keep?.traverse(o=>resources.delete(o.geometry))
  for(const item of resources)item.dispose()
}

export async function createView(canvas,animate,catalog) {
  const {su7Base,models:paths,files}=catalog
  if(catalog.schema!==3||!paths||!files)throw Error('试车场资源清单需要重新构建')
  const loader=new GLTFLoader()
  // Stay inside this preview, including /repo/track/ on a fork. The engine
  // validates relative file names, coalesces simultaneous reads, checks
  // sizes and digests, retries once and inflates after verification.
  const root=new URL('../',import.meta.url)
  const resources=createResources(files,{request:(path,options)=>fetch(new URL(path,root),options)})
  const asset=async key=>{
    if(!Object.hasOwn(paths,key))throw Error('未登记试车场模型 '+key)
    const raw=await resources.read(paths[key])
    return (await loader.parseAsync(raw,'')).scene
  }
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFSoftShadowMap
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.03
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,1,.06,570)
  const [arena,hall]=await Promise.all([asset('arena'),asset('dingying')])
  const surface=course(scene,arena,hall)
  const dummy=mannequin(scene)
  const models=Object.create(null),loading=new Map()
  const compact=!!navigator.userAgentData?.mobile||matchMedia('(pointer: coarse)').matches||navigator.deviceMemory<=4
  const idle=compact?0:2
  let requested=new Set(),age=0
  function keys(id,peer){
    return new Set(peer?[id,id===peer?id+'@':peer]:[id])
  }
  function retain(id,peer){
    const active=keys(id,peer),inactive=[]
    for(const [key,m] of Object.entries(models)){
      if(active.has(key))m.used=++age
      else if(!requested.has(key))inactive.push(m)
    }
    inactive.sort((a,b)=>b.used-a.used)
    for(const m of inactive.slice(idle)){
      delete models[m.key]
      // A two-car test may have loaded a second copy of the same car.
      // Keep hardpoints only as long as one of the copies still exists.
      const keep=models[m.id]??models[m.id+'@']
      disposeRig(m.rig,keep?.rig)
      if(keep)cars[m.id].fittings=keep.specs
      else delete cars[m.id].fittings
    }
  }
  // The inactive fleet can be larger than the whole test environment.
  // Only materialise a car when it is selected as a driver or target.
  async function prepare(id,twin=false) {
    const key=twin?id+'@':id
    if(models[key])return
    if(!loading.has(key)){
      const p=cars[id]
      const base=id==='su7'&&su7Base?cars[su7Base]:null
      const mesh=p.trolley?Promise.resolve(sledMesh(p)):p.kind==='cart'?Promise.resolve(wireCart(p)):
        asset(id==='formula'?'wsformula':id==='su7'?(base?.asset??'su7'):p.asset)
      loading.set(key,mesh.then(root=>{
        if(!requested.has(key))return
        const rig=new T.Object3D()
        const other=models[twin?id:id+'@']
        const shared=other?.shared??{fragments:new Map()}
        const model=assemble(rig,root,id==='formula',p,true,shared,animate,base)
        prepareGlass(rig)
        scene.add(rig)
        models[key]={...model,rig,id,key,shared,used:++age,specs:p.fittings}
        model.chassis.visible=false
        model.chassis.userData.prime=true
      }).finally(()=>loading.delete(key)))
    }
    await loading.get(key)
  }
  const debris=particleView(scene), rubber=skidMarks(scene),trail=skidMarks(scene)
  // Mobile browsers can send many size changes during a single turn.
  // Resize the drawing buffer once at the next paint, with both the new
  // dimensions and pixel ratio, without allocating an intermediate size.
  let width,height,ratio,pending=false
  function resize(){
    pending=false
    const w=max(1,innerWidth),h=max(1,innerHeight),r=min(window.devicePixelRatio||1,1.55)
    if(w===width&&h===height&&r===ratio)return
    width=w;height=h;ratio=r
    renderer.setDrawingBufferSize(w,h,r)
    camera.aspect=w/h
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener('resize',()=>{pending=true})
  const eye=new T.Vector3(), aim=new T.Vector3()
  function pose(car,shot,other){
    const peer=other?(other.model===car.model?other.model+'@':other.model):null
    for(const [key,model] of Object.entries(models)){
      const visible=key===car.model||key===peer
      if(model.chassis.visible&&!visible)model.park()
      model.chassis.visible=visible
    }
    models[car.model].display(car,shot.beams)
    if(other)models[peer].display(other,shot.beams)
    dummy(car.rider)
    rubber(car)
    trail(other??{marks:[]})
    debris(car,other)
  }
  function draw(car,shot,other=null,cameraOnly=false){
    if(pending)resize()
    // Orbiting between two completed snapshots moves only the eye. The
    // world-space sun and casters have not moved. Do not rebuild skid
    // strips, instance buffers or the 2048² shadow map for that gesture.
    renderer.shadowMap.autoUpdate=!cameraOnly
    if(!cameraOnly)pose(car,shot,other)
    const {offset=[3,1.3,-6],target=[0,.51,0],fov=36,fixed=false}=shot
    function vector(v,a) {
      if(fixed)return v.set(a[0],a[1],-a[2])
      const [x,s]=car.point(a[0],a[2])
      return v.set(x,a[1],-s)
    }
    vector(eye,offset)
    vector(aim,target)
    if(!fixed && shot.followYaw!=null){
      const [x,s]=car.point(0,0), a=shot.followYaw
      eye.set(x+offset[0]*cos(a)+offset[2]*sin(a),offset[1],
        -s-offset[2]*cos(a)+offset[0]*sin(a))
    }
    // Keep the whole car in the frame when a phone is held upright.
    if(camera.aspect<.92)eye.sub(aim).multiplyScalar(.92/camera.aspect).add(aim)
    surface(car,eye)
    camera.position.copy(eye)
    camera.lookAt(aim)
    camera.fov=fov*max(1,min(1.86,1.55/camera.aspect))
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  // Upload fracture geometry and prime both shadow and colour variants
  // while the loading screen is up. Hidden parts otherwise stall the
  // first impact even with parallel shader compilation.
  function exposeParts(action){
    const hidden=[]
    scene.traverse(o=>{
      if(!o.visible&&(o.userData.prime||o.name.startsWith('released-')||o.isMesh)){
        hidden.push(o)
        o.visible=true
      }
    })
    try{return action()}
    finally{for(const o of hidden)o.visible=false}
  }
  draw.prime=async(current=()=>true)=>{
    // Compilation starts synchronously. Restore visibility before
    // awaiting the GPU, since the previous car can still be moving.
    if(renderer.compileAsync)await exposeParts(()=>renderer.compileAsync(scene,camera))
    if(!current())return
    exposeParts(()=>{
      renderer.shadowMap.autoUpdate=true
      renderer.setScissor(0,0,1,1)
      renderer.setScissorTest(true)
      try{renderer.render(scene,camera)}
      finally{
        renderer.setScissorTest(false)
        renderer.shadowMap.needsUpdate=true
      }
      for(const m of Object.values(models))m.chassis.userData.prime=false
    })
  }
  draw.describe=id=>models[id].describe()
  draw.retain=retain
  draw.prepare=(id,peer)=>{
    requested=keys(id,peer)
    return Promise.all([prepare(id),peer&&prepare(peer,id===peer)])
  }
  draw.ready=(id,twin=false)=>models[twin?id+'@':id]?.chassis.userData.prime===false
  return draw
}

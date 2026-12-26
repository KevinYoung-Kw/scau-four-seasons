// SPDX-License-Identifier: MIT
// Offline adapter for Qiongkura's metric campus fleet, PR 31. Supply the
// separate neutral GLBs. No Blender code, driver or URL is run by this tool.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Matrix3,Matrix4,Quaternion,Vector3} from 'three'
import {MeshoptSimplifier as opt} from 'meshoptimizer/simplifier'

const revision='3a70d7d46b01bb1e0be152913b00b12a4523b9a6'
// This URL is part of the pinned GLB provenance. Keep it byte-for-byte across repository renames.
const source='https://github.com/KevinYoung-Kw/scau-four-seasons/pull/31'
const sha=b=>createHash('sha256').update(b).digest('hex')
const round=(x,k=1e5)=>Math.round(x*k)/k
const point=v=>v.toArray().map(x=>round(x))
const strip=s=>s.replace(/\.\d{3,}$/,'')
const zero=[0,0,0]
const uid={delivery:'Maple',b110s:'Pearl',e125s:'Ruby',nqi:'Cloud',uqi:'Plum',scooter:'Gale','e2-plus':'Breeze',
  formula:'Arrow',tractor:'Furrow',tricycle:'Orchard',courier:'Post'}
const stands={
  b110s:[-.126,.208,.168],e125s:[-.126,.208,.168],delivery:[-.148,.211,.145],
  nqi:[-.143,.205,.224],uqi:[-.143,.205,.224],scooter:[-.098,.138,-.087],'e2-plus':[-.082,.089,-.087]
}
const stand=/^(驻车脚架|驻车回位弹簧|脚撑板|侧撑|侧撑拉簧|撑脚|侧撑底脚|侧脚撑|脚撑底脚)$/
const led=/^(同心光圈|水平光带|投射光源|前照灯|环形导光带|大灯灯芯|投射灯芯)$/
const tail=/^(制动灯|尾灯|尾灯光带|贯穿式尾灯|组合尾灯)$/
const bucket=/^(碳纤座椅壳|侧翼泡棉|侧翼滚边|六点式肩带织带|金色织边|肩带调节扣|回折织带|肩扣止滑横杆|织带拉片|缝线|腰带|腰带插销|防潜带|快拆锁扣|解锁拨片)$/
// Top centres of the supplied speed windows, inclinations above the
// platform and unobstructed active areas. Keep battery bars and bezels.
const instruments={
  b110s:[[0,1.061,-.351],0,.079,.068],e125s:[[0,1.078,-.429],0,.079,.068],
  delivery:[[0,1.066,-.369],0,.067,.047],
  nqi:[[-.027,1.113,-.494],.36,.075,.069],uqi:[[-.027,1.049,-.494],.36,.075,.069],
  scooter:[[0,1.255,-.265],16*Math.PI/180,.046,.043],
  'e2-plus':[[-.021,1.131,-.215],25*Math.PI/180,.044,.041]
}
const dynamic=/^(数字仪表|数字|数字车速|车速数字|数码管|转印 · (B110S|E125S)|中间挡位框|空挡指示[竖斜]段|点阵 · (GEAR|LAP|01|KPH|000|PIT|ERS 95))$/

// Each entry is an immutable rigid group. Convert Blender's GLB (+X forward,
// +Y up) once to the engine's -Z forward. Bake children relative to their
// own joint, including a wheel offset inside a steering knuckle.
export function decompose(stem,raw){
  if(!Object.hasOwn(uid,stem))throw Error('Unknown vehicle')
  if(raw.readUInt32LE()!==0x46546c67||raw.readUInt32LE(4)!==2||raw.readUInt32LE(8)!==raw.length)throw Error('Invalid GLB')
  const len=raw.readUInt32LE(12),doc=JSON.parse(raw.toString('utf8',20,20+len))
  if(doc.buffers.length!==1||doc.buffers[0].uri||doc.animations||doc.skins||doc.images?.some(x=>x.uri))throw Error('Expected a standalone static model')
  const cabin=stem==='formula'||stem==='tractor',trike=['tricycle','courier'].includes(stem)
  const components=new Map(),origin=new Vector3(),axis=new Matrix4().makeRotationY(Math.PI/2)
  const loose=new Set(),seen=new Set()
  const measured={}
  const named={frame:'Frame',steering:cabin?'steering':'Steering',front:'FrontWheel',rear:'RearWheel',
    headlamp:'VehicleHeadlamp',stop:'VehicleStop',stand:'SideStand'}
  const group=(role,pivot=zero,parent)=>{
    if(!components.has(role))components.set(role,{role,pivot,parent,name:named[role]??role,rows:[],p:[],attr:[],indices:[]})
    return components.get(role)
  }
  function array(index,kind){
    const a=doc.accessors[index],v=doc.bufferViews[a.bufferView],C={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    if(!C||a.type!==kind||a.sparse||v.byteStride||v.buffer!==0)throw Error('Unsupported source accessor')
    const n=a.count*({VEC4:4,VEC3:3,VEC2:2,SCALAR:1}[kind])
    if(n*C.BYTES_PER_ELEMENT+(a.byteOffset||0)>v.byteLength)throw Error('Truncated source')
    return new C(raw.buffer,raw.byteOffset+28+len+(v.byteOffset||0)+(a.byteOffset||0),n)
  }
  // The updated WS-26 is already in game coordinates and has its own
  // fitted cockpit. Applying the older Blender transform would move the
  // wheel and seat twice. Preserve the separate halo and four hub pivots.
  if(stem==='formula'&&doc.asset.generator==='SCAU fleet / gamekit'){
    const expected=new Set(['body','steering','halo','wheelFR','wheelFL','wheelRR','wheelRL'])
    for(const node of doc.nodes){
      if(!expected.delete(node.name)||node.rotation||node.scale||node.matrix||node.children?.length)
        throw Error('Unexpected WS-26 rigid assembly')
      const role=node.name==='body'?'frame':node.name
      const part=group(role,node.translation)
      const mesh=doc.meshes[node.mesh]
      if(mesh.primitives.length!==1)throw Error('Expected a single rigid primitive')
      const {indices,attributes:a}=mesh.primitives[0]
      part.p=Float32Array.from(array(a.POSITION,'VEC3'))
      part.indices=Uint32Array.from(array(indices,'SCALAR'))
      const normals=array(a.NORMAL,'VEC3'),colors=array(a.COLOR_0,'VEC4'),finish=array(a._WS_PBR,'VEC2')
      part.attr=new Float32Array(part.p.length/3*8)
      for(let i=0;i<part.p.length/3;i++){
        const base=i*8
        for(let j=0;j<3;j++){
          part.attr[base+j]=normals[3*i+j]
          part.attr[base+3+j]=colors[4*i+j]/65535
        }
        part.attr[base+6]=finish[2*i]/65535
        part.attr[base+7]=finish[2*i+1]/65535
      }
      part.rows.push(node.name)
      part.lodFraction=.032
      if(role.startsWith('wheel'))measured[role]=node.translation
    }
    if(expected.size)throw Error('Incomplete WS-26')
    return {components,measured,hash:sha(raw),adaptation:'scau-rides / WS-26 / gamekit'}
  }
  function visit(i,world,joint){
    const n=doc.nodes[i],name=strip(n.name),kind=n.extras?.kind
    if(seen.has(i)||n.matrix)throw Error('Invalid hierarchy')
    seen.add(i)
    const m=new Matrix4().compose(new Vector3(...(n.translation||zero)),new Quaternion(...(n.rotation||[0,0,0,1])),
      new Vector3(...(n.scale||[1,1,1]))).premultiply(world)
    // Fit the full-size player between the source bucket and compact
    // handwheel. Translate complete assemblies; leave the chassis, halo,
    // axle coordinates, grip sections and wheel geometry untouched.
    if(stem==='formula'){
      if(kind==='steering_wheel')m.elements[13]+=.132
      else if(bucket.test(name)){m.elements[13]-=.07;m.elements[14]+=.048}
    }
    const here=point(origin.setFromMatrixPosition(m)),side=here[0]<0?'L':'R'
    if(kind==='vehicle')joint=group('frame')
    if(kind==='steer'){
      if(cabin)joint=group('caliperF'+side,here)
      else joint=group('steering',here)
    }
    if(kind==='steering_wheel')joint=group('steering',here)
    if(kind==='wheel'){
      const front=joint.role==='steering'||joint.role.startsWith('caliper')
      const role=cabin||trike&&!front?'wheel'+(front?'F':'R')+side:front?'front':'rear'
      if(measured[role])throw Error('Duplicate '+role)
      measured[role]=here
      // Rear rims spin around the same axle line. Register their origins
      // in line with the front knuckles; keep the authored track in
      // each tyre section's signed outset instead of narrowing the car.
      const rearX=stem==='formula'?.662:.526
      const pivot=!cabin?here:front?joint.pivot:[Math.sign(here[0])*rearX,here[1],here[2]]
      joint=group(role,pivot,front&&!cabin?'steering':undefined)
    }
    if(!joint)throw Error('Missing vehicle root')
    if(n.mesh!==undefined&&!dynamic.test(name)&&!(stem==='courier'&&name==='液晶分段')){
      for(const primitive of doc.meshes[n.mesh].primitives){
        const mat=doc.materials[primitive.material],surface=mat.pbrMetallicRoughness
        const lcd=stem==='courier'&&name==='仪表屏'
        const color=lcd?[.008,.021,.024,1]:surface.baseColorFactor??[1,1,1,1]
        const finish=[surface.roughnessFactor??1,surface.metallicFactor??1]
        let into=joint
        if(stem==='tractor'&&/^(方向盘芯|方向盘|盘辐)$/.test(name))into=group('steering',[0,1.278,.245])
        else if(stands[stem]&&stand.test(name))into=group('stand',stands[stem])
        else if(led.test(name)||tail.test(name)||trike&&name==='发光单元'){
          const tag=tail.test(name)?(cabin||trike?'brake':'stop'):'headlamp'
          into=group(tag,[0,here[1],here[2]],joint.role)
        }else if(mat.alphaMode==='BLEND'||mat.extensions?.KHR_materials_transmission){
          const tag=mat.name.includes('风挡')?'glassFront':'glass'+joint.name
          into=group(tag,joint.pivot,joint.role)
          into.alpha=color[3]<.99?color[3]:.24
        }
        const pos=array(primitive.attributes.POSITION,'VEC3'),normal=array(primitive.attributes.NORMAL,'VEC3')
        const indices=array(primitive.indices,'SCALAR'),offset=into.p.length/3
        const norm=new Matrix3().getNormalMatrix(m),v=new Vector3()
        if(pos.length!==normal.length||indices.length%3||primitive.mode&&primitive.mode!==4)throw Error('Not a triangle mesh')
        for(let k=0;k<pos.length;k+=3){
          v.fromArray(pos,k).applyMatrix4(m)
          into.p.push(v.x-into.pivot[0],v.y-into.pivot[1],v.z-into.pivot[2])
          v.fromArray(normal,k).applyMatrix3(norm).normalize()
          into.attr.push(v.x,v.y,v.z,color[0],color[1],color[2],finish[0],finish[1])
        }
        for(const id of indices){
          if(id>=pos.length/3)throw Error('Bad index')
          into.indices.push(id+offset)
        }
        into.rows.push(n.name)
      }
    }
    for(const child of n.children??[])visit(child,m,joint)
  }
  for(const root of doc.scenes[doc.scene].nodes)visit(root,axis)
  if(Object.keys(measured).length!==(cabin?4:trike?3:2))throw Error('Wheel count mismatch')
  for(const [name,row] of components){
    if(!row.indices.length){loose.add(name);continue}
    row.p=Float32Array.from(row.p);row.attr=Float32Array.from(row.attr);row.indices=Uint32Array.from(row.indices)
  }
  for(const name of loose)components.delete(name)
  return {components,measured,hash:sha(raw)}
}

// Keep normal seams and material boundaries. Do not drop construction
// details such as moulded tread or thin decals at close range. The small
// file is used in the distance and as an immediately rideable fallback.
function compact(part,near){
  const {p,attr,indices}=part,main=['frame','steering','front','rear'].includes(part.role)||part.role.startsWith('wheel')
  let out=indices.slice(),locked=null
  // Physics reads tread dimensions from the exported wheel itself. Keep
  // both ends of each axis, even for the distant mesh.
  if(['front','rear'].includes(part.role)||part.role.startsWith('wheel')){
    locked=new Uint8Array(p.length/3)
    for(let axis=0;axis<3;axis++){
      let lo=axis,hi=axis
      for(let j=axis;j<p.length;j+=3){
        if(p[j]<p[lo])lo=j
        if(p[j]>p[hi])hi=j
      }
      locked[Math.floor(lo/3)]=locked[Math.floor(hi/3)]=1
    }
  }
  if(indices.length>(near?12000:900)){
    const fraction=near?(main?.54:.84):(part.lodFraction??(main?.047:.24))
    const limit=near?.0013:.009
    const [result]=opt.simplifyWithAttributes(indices,p,3,attr,8,[.003,.003,.003,.04,.04,.04,.005,.005],locked,
      Math.floor(indices.length*fraction/3)*3,limit,['Permissive','Prune','ErrorAbsolute'])
    if(result.length)out=result
  }
  const [map,count]=opt.compactMesh(out),xyz=new Float32Array(3*count),normal=new Int16Array(4*count)
  const rgb=new Uint16Array(4*count),pbr=new Uint8Array(4*count)
  const min=[Infinity,Infinity,Infinity],max=min.map(n=>-n)
  for(let i=0;i<map.length;i++){
    const id=map[i]
    if(id===0xffffffff)continue
    for(let j=0;j<3;j++){
      const x=xyz[id*3+j]=Math.fround(round(p[i*3+j],near?8192:2048))
      if(!Number.isFinite(x))throw Error('Invalid geometry')
      min[j]=Math.min(min[j],x);max[j]=Math.max(max[j],x)
      normal[id*4+j]=Math.round(32767*attr[i*8+j])
      rgb[id*4+j]=Math.round(65535*Math.min(1,attr[i*8+j+3]))
    }
    pbr[id*4]=Math.round(255*attr[i*8+6]);pbr[id*4+1]=Math.round(255*attr[i*8+7])
  }
  return {xyz,normal,rgb,pbr,index:count<=65535?Uint16Array.from(out):out,min,max,count}
}

export function exportFleet(input,stem,near){
  const {components,measured,hash}=input
  const meta={author:'Qiongkura',source,revision,input:hash,license:'MIT',unit:'m',hubs:measured,adaptation:input.adaptation}
  const doc={asset:{version:'2.0',generator:'Wushan campus vehicles',extras:meta},extensionsUsed:['KHR_mesh_quantization'],
    extensionsRequired:['KHR_mesh_quantization'],scenes:[{nodes:[]}],scene:0,nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[]}
  const chunks=[]
  let bytes=0,triangles=0
  function accessor(a,count,type,componentType,stride,lo,hi){
    const vertex=type!=='SCALAR',b=Buffer.from(a.buffer,a.byteOffset,a.byteLength)
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:b.length,target:vertex?34962:34963,...stride&&{byteStride:stride}})-1
    const end=Buffer.alloc((-b.length)&3)
    chunks.push(b,end);bytes+=b.length+end.length
    return doc.accessors.push({bufferView,count,type,componentType,...stride&&{normalized:true},min:lo,max:hi})-1
  }
  const ids=new Map()
  for(const part of components.values()){
    const {xyz,normal,rgb,pbr,index,min,max,count}=compact(part,near),tag=part.role
    const attributes={POSITION:accessor(xyz,count,'VEC3',5126,0,min,max),NORMAL:accessor(normal,count,'VEC3',5122,8),
      COLOR_0:accessor(rgb,count,'VEC3',5123,8),_WS_PBR:accessor(pbr,count,'VEC2',5121,4)}
    const indices=accessor(index,index.length,'SCALAR',index.BYTES_PER_ELEMENT===2?5123:5125)
    const material=doc.materials.push({name:part.name,doubleSided:true,
      pbrMetallicRoughness:{baseColorFactor:[1,1,1,part.alpha??1],metallicFactor:.06,roughnessFactor:.57},
      ...part.alpha&&{alphaMode:'BLEND'},...tag==='headlamp'&&{emissiveFactor:[.82,.87,.95]},
      ...['stop','brake'].includes(tag)&&{emissiveFactor:[.84,.018,.004]}})-1
    const mesh=doc.meshes.push({name:part.name,primitives:[{indices,attributes,material}]})-1
    const parent=part.parent&&components.get(part.parent)
    const translation=part.pivot.map((n,i)=>round(n-(parent?.pivot[i]??0)))
    const node={mesh,name:part.name,translation,extras:{ws_part:tag,ws_finish:'enamel-1',
      ...stem==='delivery'&&tag==='stand'&&{ws_hinge:[1,0,-.48]}}}
    ids.set(tag,doc.nodes.push(node)-1)
    triangles+=index.length/3
  }
  for(const [tag,part] of components){
    if(part.parent&&ids.has(part.parent))(doc.nodes[ids.get(part.parent)].children??=[]).push(ids.get(tag))
    else doc.scenes[0].nodes.push(ids.get(tag))
  }
  const window=instruments[stem]
  if(window){
    const [centre,angle,width,height]=window,pitch=(angle-Math.PI/2)/2
    const translation=centre.map((n,i)=>round(n-components.get('steering').pivot[i]))
    const anchor={name:'SpeedWindow',translation,rotation:[Math.sin(pitch),0,0,Math.cos(pitch)],
      extras:{ws_part:'speed',ws_width:width,ws_height:height,ws_accent:'#80E5ED'}}
    ;(doc.nodes[ids.get('steering')].children??=[]).push(doc.nodes.push(anchor)-1)
  }
  doc.buffers.push({byteLength:bytes})
  const json=Buffer.from(JSON.stringify(doc)),padded=Buffer.alloc((json.length+3)&~3,32)
  json.copy(padded)
  const header=Buffer.from(new Uint32Array([0x46546c67,2,28+padded.length+bytes,padded.length,0x4e4f534a]).buffer)
  const bin=Buffer.from(new Uint32Array([bytes,0x004e4942]).buffer)
  const data=gzipSync(Buffer.concat([header,padded,bin,...chunks]),{level:9})
  return {data,triangles,draws:doc.meshes.length,sha256:sha(data)}
}

async function main(){
  const [directory,out,...names]=process.argv.slice(2)
  if(!directory||!out)throw Error('Supply a reviewed GLB directory and a new output directory')
  mkdirSync(out,{recursive:true})
  await opt.ready
  for(const stem of names.length?names:Object.keys(uid)){
    const input=decompose(stem,readFileSync(join(directory,stem+'.glb')))
    const key='f76'+uid[stem]
    const report={stem,key,source,revision,author:'Qiongkura',sha256:input.hash,hubs:input.measured,adaptation:input.adaptation,
      groups:[...input.components.values()].map(({role,pivot,indices,rows})=>({role,pivot,sourceTriangles:indices.length/3,parts:rows.length}))}
    for(const near of [false,true]){
      const file=key+(input.adaptation?'26':'')+(near?'Near':'')+'.glb.gz'
      const {data,...computed}=exportFleet(input,stem,near)
      writeFileSync(join(out,file),data,{flag:'wx'})
      report[near?'near':'base']={file,...computed,bytes:data.length}
      console.log(stem,file,computed.triangles,computed.draws,data.length)
    }
    writeFileSync(join(out,key+'.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main()

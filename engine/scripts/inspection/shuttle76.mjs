// SPDX-License-Identifier: MIT
// Pack the two separate Blender exports by FeiYi-od (PRs 29, 35). Do not ingest
// the illustrative street. All positions, shading and anchors come from GLB.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {Matrix4,Quaternion,Vector3} from 'three'
import {MeshoptSimplifier} from 'meshoptimizer'

const [input,output,report,stationDir=input]=process.argv.slice(2)
if(!report)throw Error('shuttle76.mjs <source-directory> <fresh-output-directory> <report.json> [r1-station-directory]')
const source='7a6eef0487b4e8c5c3d593c0b7c738619017511a'
// The historical upstream URL is embedded in the hashes of the exported GLBs.
const author='FeiYi-od',upstream='https://github.com/KevinYoung-Kw/scau-four-seasons/pull/35'
const info={author,upstream,source,parts:{},anchors:{}}
await MeshoptSimplifier.ready
const hash=b=>createHash('sha256').update(b).digest('hex')
const types={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
const round=n=>Math.round(n*1e5)/1e5
const unit=n=>Math.round(Math.max(0,Math.min(1,n))*255)
function load(name){
  const b=readFileSync(join(name==='Taishan-9'?stationDir:input,name+'.glb'))
  const j=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString())
  if(b.toString('ascii',0,4)!=='glTF'||j.images||j.buffers.length!==1||j.buffers[0].uri)throw Error('Expected single plain GLB')
  const data=28+b.readUInt32LE(12)
  function array(id){
    const a=j.accessors[id],buffer=j.bufferViews[a.bufferView],size={SCALAR:1,VEC3:3}[a.type]
    if(!size||buffer.byteStride||a.sparse||a.normalized)throw Error('Unexpected attribute '+id)
    return new types[a.componentType](b.buffer,b.byteOffset+data+(a.byteOffset??0)+(buffer.byteOffset??0),size*a.count)
  }
  const groups=new Map(),anchors={},attachments={}
  function walk(i,parent,group){
    const n=j.nodes[i],key=n.name
    const attachment=/^Belt\.\d{2}\.(Open|Closed)$|^Radio\.(Cable|Handset|PTT|TX|RX)$/.test(key)
    // The export uses 1/16384 scale for mutually exclusive pieces.
    // Recover their authored scale before baking child transforms.
    const scale=attachment?[1,1,1]:n.scale??[1,1,1]
    const mat=parent.clone().multiply(n.matrix?new Matrix4().fromArray(n.matrix):new Matrix4().compose(
      new Vector3(...n.translation??[0,0,0]),new Quaternion(...n.rotation??[0,0,0,1]),new Vector3(...scale)))
    const origin=new Vector3().setFromMatrixPosition(mat).toArray().map(round)
    if(attachment){
      group=key.replaceAll('.','')
      anchors[group]=origin
      attachments[group]={source:key,...n.extras}
    }
    if(key==='Radio.Plug'||key==='Radio.Reel'||key.startsWith('Grip.')||key.startsWith('Step.'))anchors[key]={at:origin}
    if(key.startsWith('Hub.')){group='wheel'+key.slice(-2);anchors[group]=origin}
    if(key==='SteeringWheel'){group='steering';anchors[group]=origin}
    if(/^(Seat\.|Entry\.|Driver$|Camera\.)/.test(key))anchors[key]={at:origin,...n.extras}
    if(n.mesh!==undefined)for(const p of j.meshes[n.mesh].primitives){
      const m=j.materials[p.material],paint=m.pbrMetallicRoughness??{}
      const part=group??(m.alphaMode==='BLEND'?key.startsWith('Windscreen')?'glassFront':key.startsWith('Quarterlight')?'glassSide':'glassLamp':
        key==='Rear.Lamp.minibus_red'?'brake':key==='Headlight.minibus_bulb'?'headlamp':
        key.includes('minibus_amber')?'signal':key.startsWith('Line4.')?'route':key==='Cab.Screen.seat_LCD'?'instruments':'body')
      const mesh={key,mat,rgba:paint.baseColorFactor??[1,1,1,1],roughness:paint.roughnessFactor??1,metal:paint.metallicFactor??1,
        pos:array(p.attributes.POSITION),norm:array(p.attributes.NORMAL),indices:new Uint32Array(array(p.indices))}
      if(!groups.has(part))groups.set(part,[])
      groups.get(part).push(mesh)
    }
    for(const child of n.children??[])walk(child,mat,group)
  }
  for(const i of j.scenes[j.scene??0].nodes)walk(i,new Matrix4().makeRotationY(Math.PI))
  info.parts[name]={input:hash(b),nodes:j.nodes.length}
  return {groups,anchors,attachments}
}
function pack({groups,anchors,attachments},asset,far=false){
  const j={asset:{version:'2.0',generator:'Wushan shuttle packer',copyright:author,extras:{upstream,source,license:'GPL-3.0-only'}},
    scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],buffers:[{byteLength:0}],bufferViews:[],accessors:[]}
  const chunks=[]
  const append=arr=>{const buf=Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength),padding=(4-buf.byteLength%4)%4
    chunks.push(buf,Buffer.alloc(padding));j.buffers[0].byteLength+=buf.byteLength+padding}
  function accessor(arr,type,componentType,normalized=false,bounds){
    const count=arr.length/({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[type])
    const target=type==='SCALAR'?34963:34962
    const bufferView=j.bufferViews.push({buffer:0,byteOffset:j.buffers[0].byteLength,byteLength:arr.byteLength,target})-1
    append(arr)
    return j.accessors.push({bufferView,componentType,type,count,...normalized&&{normalized},...bounds})-1
  }
  const stats={}
  for(const [part,list] of groups){
    const pos=[],norm=[],color=[],pbr=[],index=[]
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
    const origin=anchors[part]??[0,0,0]
    const a=new Vector3()
    for(const g of list){
      if(far&&!attachments[part]&&/^(Fare\.(Caption|QR|Screw)|Benches\.(ShoulderWelt|HatchScrews)|[FR][LR]\.(Moulding|Tread|Valve)|Cab\.(Wrap|Tick)|Belts\.(Bolt|Button|Tongue))/.test(g.key))continue
      let ids=g.indices
      if(far&&ids.length>240){
        const text=g.key.startsWith('Line4.')
        const [reduced]=MeshoptSimplifier.simplify(ids,g.pos,3,Math.max(36,Math.floor(ids.length*(text?.2:.11)/3)*3),
          text?.002:.005,['ErrorAbsolute','Permissive'])
        if(reduced.length)ids=reduced
      }
      const remap=new Map()
      for(const id of ids){
        let to=remap.get(id)
        if(to===undefined){
          to=pos.length/3;remap.set(id,to)
          a.fromArray(g.pos,id*3).applyMatrix4(g.mat)
          for(let d=0;d<3;d++){
            const n=Math.fround(round(a.getComponent(d)-origin[d]))
            pos.push(n);min[d]=Math.min(min[d],n);max[d]=Math.max(max[d],n)
          }
          a.fromArray(g.norm,id*3).transformDirection(g.mat)
          norm.push(a.x,a.y,a.z)
          for(let d=0;d<3;d++)color.push(Math.round(65535*g.rgba[d]))
          color.push(65535)
          pbr.push(unit(g.roughness),unit(g.metal))
        }
        index.push(to)
      }
    }
    if(!index.length)throw Error('No geometry for '+part)
    const attributes={POSITION:accessor(new Float32Array(pos),'VEC3',5126,false,{min,max}),
      NORMAL:accessor(new Float32Array(norm),'VEC3',5126),COLOR_0:accessor(new Uint16Array(color),'VEC4',5123,true),
      _WS_PBR:accessor(new Uint8Array(pbr),'VEC2',5121,true)}
    const indices=index.length&&pos.length/3<65535?accessor(new Uint16Array(index),'SCALAR',5123):accessor(new Uint32Array(index),'SCALAR',5125)
    const glass=part.startsWith('glass'),opacity=glass?list[0].rgba[3]:1
    const emissiveFactor={headlamp:[.98,.86,.64],brake:[1,.017,.006],signal:[.88,.26,.01],instruments:[.05,.2,.11]}[part]
    const material=j.materials.push({name:'Zijing-'+part,pbrMetallicRoughness:{baseColorFactor:[1,1,1,opacity],metallicFactor:.03,roughnessFactor:.59},
      doubleSided:true,...glass&&{alphaMode:'BLEND'},...emissiveFactor&&{emissiveFactor}})-1
    const mesh=j.meshes.push({name:part,primitives:[{attributes,indices,material}]})-1
    if(part==='RadioHandset')attachments[part].plug=anchors['Radio.Plug'].at
    const mount=attachments[part],hidden=mount&&(/Closed$/.test(part)||/^Radio(TX|RX)$/.test(part))
    const node=j.nodes.push({name:part,translation:origin,mesh,extras:{ws_part:part,...mount&&{ws_mount:mount}},
      ...hidden&&{scale:[1/16384,1/16384,1/16384]}})-1
    j.scenes[0].nodes.push(node)
    stats[part]={min,max,vertices:pos.length/3,triangles:index.length/3}
  }
  const json=Buffer.from(JSON.stringify(j))
  const head=Buffer.alloc(20),end=Buffer.alloc(8),size=(json.length+3)&~3
  const bytes=j.buffers[0].byteLength
  head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+size+bytes,8);head.writeUInt32LE(size,12);head.write('JSON',16)
  end.writeUInt32LE(bytes);end.write('BIN',4)
  const packed=gzipSync(Buffer.concat([head,json,Buffer.alloc(size-json.length,32),end,...chunks]),{level:9})
  writeFileSync(join(output,asset+'.glb.gz'),packed,{flag:'wx'})
  const triangles=Object.values(stats).reduce((s,p)=>s+p.triangles,0)
  info.parts[asset]={sha256:hash(packed),bytes:packed.length,triangles,stats}
  console.log(asset,triangles,packed.length,Object.keys(stats))
}
const bus=load('Zijing-04')
info.anchors=bus.anchors
info.mounts=bus.attachments
if(Object.keys(bus.anchors).filter(key=>key.startsWith('Seat.')).length!==16||Object.keys(info.mounts).length!==39)throw Error('Incomplete anchors')
pack(bus,'s76zijing',true)
pack(bus,'s76zijing-near')
if(stationDir!=='--bus-only')pack(load('Taishan-9'),'s76taishan')
writeFileSync(report,JSON.stringify(info,null,2)+'\n',{flag:'wx'})

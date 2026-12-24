// SPDX-License-Identifier: MIT
// Static, embedded GLBs only. Keep the original accessor precision and the
// node pivot. Never recenter a model on its world bounds.
import {Matrix4,Quaternion,Vector3} from 'three'
import {ensure} from '../../../src/authoring/contract'
import {digest} from '../../../src/authoring/storage'
import {hash} from '../../../src/content/compiler'

type Dict=Record<string,unknown>
type Accessor={bufferView:number;byteOffset?:number;componentType:number;count:number;type:string;normalized?:boolean;min?:number[];max?:number[];sparse?:unknown}
type View={buffer:number;byteLength:number;byteOffset?:number;byteStride?:number;extensions?:unknown}
type Primitive={attributes:Record<string,number>;indices?:number;mode?:number;material?:number;targets?:unknown;extensions?:unknown}
type Node={name?:string;mesh?:number;children?:number[];matrix?:number[];translation?:number[];rotation?:number[];scale?:number[];
  skin?:number;extensions?:{EXT_mesh_gpu_instancing?:{attributes:Record<string,number>}};extras?:{sourceIds?:string[];wsId?:string;siteZone?:string}}
type GLTF={extras?:{wushan?:Dict};asset:{version:string;generator?:string;copyright?:string};scene?:number;scenes:{nodes:number[]}[];
  buffers:{uri?:string;byteLength:number}[];bufferViews:View[];accessors:Accessor[];nodes:Node[];meshes:{name?:string;primitives:Primitive[]}[];
  materials?:Dict[];textures?:{source:number;sampler?:number;extensions?:unknown}[];samplers?:Dict[];
  images?:{name?:string;bufferView:number;mimeType:string;uri?:string}[];extensionsUsed?:string[];extensionsRequired?:string[];
  skins?:unknown[];animations?:unknown[]}
export type Occurrence={node:string;nodeIndex:number;mesh:number;ordinal?:number;matrix:number[];extras?:Node['extras']}
export type Signature={geometry:string;material:string;uv:string|null;triangles:number;primitives:number;accessorBytes:number;imageBytes:number}
// Only named fields below are copied. The cloth clearcoat normal has its
// own texture slot even when it samples the same image as the base normal.
const factors=new Map([
  ['KHR_materials_emissive_strength',['emissiveStrength']],
  ['KHR_materials_clearcoat',['clearcoatFactor','clearcoatRoughnessFactor','clearcoatNormalTexture']],
  ['KHR_materials_sheen',['sheenColorFactor','sheenRoughnessFactor']]
])
const bytes:Record<number,number>={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}
const dimension:Record<string,number>={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}
const align=(n:number)=>Math.ceil(n/4)*4
function at<T>(a:T[]|undefined,k:number){
  ensure(Number.isSafeInteger(k)&&k>=0&&!!a&&k<a.length,'library-index',{k})
  return a[k]
}
function frame(n:Node){
  const m=new Matrix4()
  if(n.matrix){
    ensure(n.matrix.length===16&&!n.rotation&&!n.translation&&!n.scale,'library-matrix')
    m.fromArray(n.matrix)
  }else{
    const t=n.translation??[0,0,0],r=n.rotation??[0,0,0,1],s=n.scale??[1,1,1]
    ensure(t.length===3&&r.length===4&&s.length===3&&Math.abs(Math.hypot(...r)-1)<.001,'library-transform')
    m.compose(new Vector3().fromArray(t),new Quaternion().fromArray(r),new Vector3().fromArray(s))
  }
  ensure(m.elements.every(Number.isFinite)&&m.determinant()!==0,'library-matrix')
  return m
}

export class Model {
  readonly g:GLTF
  private bin:Buffer
  constructor(raw:Buffer){
    ensure(raw.length>=28&&raw.readUInt32LE(0)===0x46546c67&&raw.readUInt32LE(4)===2&&
      raw.readUInt32LE(8)===raw.length&&raw.readUInt32LE(16)===0x4e4f534a,'library-glb')
    const end=20+raw.readUInt32LE(12)
    ensure(end+8<=raw.length&&end%4===0&&raw.readUInt32LE(end+4)===0x004e4942&&
      end+8+raw.readUInt32LE(end)===raw.length,'library-bin')
    const g:GLTF=this.g=JSON.parse(raw.toString('utf8',20,end))
    ensure(g.asset.version==='2.0'&&g.buffers.length===1&&!g.buffers[0].uri&&
      !g.images?.some(i=>i.uri)&&!g.animations?.length&&!g.skins?.length,'library-static-embedded-only')
    for(const ext of [...g.extensionsUsed??[],...g.extensionsRequired??[]]){
      ensure(['KHR_mesh_quantization','EXT_mesh_gpu_instancing'].includes(ext)||factors.has(ext),'library-extension',{ext})
    }
    const size=g.buffers[0].byteLength
    ensure(Number.isSafeInteger(size)&&size>0&&align(size)===raw.length-end-8,'library-buffer')
    this.bin=raw.subarray(end+8,end+8+size)
  }
  private view(k:number){
    const v=at(this.g.bufferViews,k),start=v.byteOffset??0
    ensure(!v.extensions&&v.buffer===0&&Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(v.byteLength)&&
      v.byteLength>0&&start+v.byteLength<=this.bin.length,'library-view')
    return this.bin.subarray(start,start+v.byteLength)
  }
  // Read-only packed accessor, retaining the validation used by isolation.
  payload(k:number){
    const a=at(this.g.accessors,k),v=at(this.g.bufferViews,a.bufferView),raw=this.view(a.bufferView)
    const size=bytes[a.componentType]*dimension[a.type],stride=v.byteStride??size,start=a.byteOffset??0
    ensure(!a.sparse&&size>0&&Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(stride)&&
      stride>=size&&stride<=252&&Number.isSafeInteger(a.count)&&a.count>0&&
      start+stride*(a.count-1)+size<=raw.length,'library-accessor',{k})
    if(stride===size)return raw.subarray(start,start+size*a.count)
    const packed=Buffer.allocUnsafe(a.count*size)
    for(let i=0;i<a.count;i++)raw.copy(packed,i*size,start+i*stride,start+i*stride+size)
    return packed
  }
  occurrences():Occurrence[]{
    const g=this.g,seen=new Set<number>(),entries:Occurrence[]=[]
    const visit=(index:number,parent:Matrix4,depth:number)=>{
      ensure(depth<128&&!seen.has(index),'library-node-tree')
      seen.add(index)
      const n=at(g.nodes,index),global=parent.clone().multiply(frame(n))
      if(n.mesh!==undefined){
        const mesh=n.mesh,extras=n.extras
        at(g.meshes,mesh)
        const name=n.name??'node-'+index
        const ext=n.extensions?.EXT_mesh_gpu_instancing?.attributes
        if(ext){
          const keys=Object.keys(ext)
          ensure(keys.length>0&&keys.every(k=>['TRANSLATION','ROTATION','SCALE'].includes(k)),'library-instance-keys')
          const count=at(g.accessors,ext[keys[0]]).count
          const values=new Map<string,Buffer>()
          for(const k of keys){
            const a=at(g.accessors,ext[k])
            ensure(a.count===count&&a.type===(k==='ROTATION'?'VEC4':'VEC3')&&a.componentType===5126,'library-instance-format')
            values.set(k,this.payload(ext[k]))
          }
          ensure(count<=200000&&(!extras?.sourceIds||extras.sourceIds.length===count),'library-instance-count')
          function vector(k:string,i:number,size=3){
            const v=values.get(k)
            return v&&Array.from({length:size},(_,j)=>v.readFloatLE((i*size+j)*4))
          }
          for(let i=0;i<count;i++){
            const transform=frame({translation:vector('TRANSLATION',i),rotation:vector('ROTATION',i,4),scale:vector('SCALE',i)})
            entries.push({node:name,nodeIndex:index,mesh,ordinal:i,matrix:global.clone().multiply(transform).toArray(),extras})
          }
        }else entries.push({node:name,nodeIndex:index,mesh,matrix:global.toArray(),extras})
      }
      for(const child of n.children??[])visit(child,global,depth+1)
    }
    for(const root of at(g.scenes,g.scene??0).nodes)visit(root,new Matrix4(),0)
    return entries
  }
  // Extract only the resources used by one mesh. Offsets, object names,
  // interleaving and unused bytes do not participate in content identity.
  isolate(index:number,write=false){
    const g=this.g,m=at(g.meshes,index)
    const chunks:Buffer[]=[],bufferViews:View[]=[],accessors:Accessor[]=[],images:Dict[]=[],materials:Dict[]=[],textures:Dict[]=[],samplers:Dict[]=[]
    const extensions=new Set<string>()
    if(g.extensionsUsed?.includes('KHR_mesh_quantization'))extensions.add('KHR_mesh_quantization')
    const used=new Map<number,number>(),slots=new Map<number,number>(),pictures=new Map<number,number>()
    let length=0,accessorBytes=0,imageBytes=0,triangles=0
    function append(data:Buffer,stride?:number){
      const id=bufferViews.length
      bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length,...stride?{byteStride:stride}:{}})
      chunks.push(data,Buffer.alloc(align(data.length)-data.length))
      length+=align(data.length)
      return id
    }
    const take=(k:number,vertex:boolean)=>{
      const a=at(g.accessors,k),data=this.payload(k)
      const {type,normalized=false,componentType,count,min,max}=a
      const signature={type,normalized,componentType,count,sha256:hash(data)}
      if(!used.has(k)){
        used.set(k,used.size)
        accessorBytes+=data.length
        if(write){
          const size=data.length/count,stride=vertex?align(size):size
          let bytes=data
          if(stride!==size){
            bytes=Buffer.alloc(stride*count)
            for(let i=0;i<count;i++)data.copy(bytes,i*stride,i*size,(i+1)*size)
          }
          const bufferView=append(bytes,stride!==size?stride:undefined)
          accessors.push({bufferView,type,normalized,componentType,count,min,max})
        }
      }
      return {index:used.get(k)!,signature}
    }
    const texture=(k:number)=>{
      const tex=at(g.textures,k),image=at(g.images,tex.source)
      ensure(!tex.extensions&&['image/jpeg','image/png'].includes(image.mimeType),'library-texture')
      const data=this.view(image.bufferView)
      const sampler=tex.sampler===undefined?undefined:at(g.samplers,tex.sampler)
      if(!pictures.has(tex.source)){
        pictures.set(tex.source,pictures.size)
        imageBytes+=data.length
        if(write)images.push({name:image.name,mimeType:image.mimeType,bufferView:append(data)})
      }
      const index=textures.length
      textures.push({source:pictures.get(tex.source),sampler:sampler?samplers.push(sampler)-1:undefined})
      return {index,signature:{mimeType:image.mimeType,sha256:hash(data),sampler}}
    }
    const material=(k?:number)=>{
      if(k===undefined)return {index:undefined,signature:null}
      const source=at(g.materials,k)
      if(source.extensions!==undefined){
        const ext=source.extensions
        ensure(ext&&typeof ext==='object'&&!Array.isArray(ext),'library-material-extension')
        for(const [name,params] of Object.entries(ext)){
          const keys=factors.get(name)
          ensure(keys&&g.extensionsUsed?.includes(name)&&params&&typeof params==='object'&&!Array.isArray(params),
            'library-material-extension',{name})
          for(const [key,value] of Object.entries(params)){
            ensure(keys.includes(key),'library-material-factor',{name,key})
            if(key==='clearcoatNormalTexture'){
              const info=value as Dict
              ensure(info&&typeof info==='object'&&Number.isSafeInteger(info.index)&&
                Object.keys(info).every(k=>k==='index'||k==='scale'||k==='texCoord')&&
                (info.texCoord===undefined||info.texCoord===0)&&
                (info.scale===undefined||Number.isFinite(info.scale)),'library-material-texture',{name,key})
            }else if(key==='sheenColorFactor'){
              ensure(Array.isArray(value)&&value.length===3&&value.every(v=>Number.isFinite(v)&&v>=0&&v<=1),
                'library-material-factor',{name,key})
            }else ensure(typeof value==='number'&&Number.isFinite(value)&&value>=0&&
              (key==='emissiveStrength'||value<=1),'library-material-factor',{name,key})
          }
          extensions.add(name)
        }
      }
      const copy=structuredClone(source),signature=structuredClone(source)
      delete signature.name
      for(const key of ['baseColorTexture','metallicRoughnessTexture','normalTexture','occlusionTexture','emissiveTexture','clearcoatNormalTexture']){
        const pbr=key==='baseColorTexture'||key==='metallicRoughnessTexture'
        const slot=(v:Dict)=>{
          const owner=key==='clearcoatNormalTexture'?(v.extensions as Dict)?.KHR_materials_clearcoat:
            pbr?v.pbrMetallicRoughness:v
          return (owner as Dict)?.[key] as Dict|undefined
        }
        const field=slot(copy)
        if(!field)continue
        const entry=texture(field.index as number)
        field.index=entry.index
        slot(signature)!.index=entry.signature
      }
      if(!slots.has(k))slots.set(k,materials.push(copy)-1)
      return {index:slots.get(k),signature}
    }
    const geo:Dict[]=[],paint:(Dict|null)[]=[],uv:Dict[]=[]
    const primitives=m.primitives.map(p=>{
      ensure((p.mode??4)===4&&!p.targets&&!p.extensions,'library-triangles-only')
      const position=at(g.accessors,p.attributes.POSITION)
      ensure(position.type==='VEC3','library-position')
      const attributes:Record<string,number>=Object.create(null),streams:Dict={},uvs:Dict={}
      for(const [key,i]of Object.entries(p.attributes)){
        const a=take(i,true)
        ensure(a.signature.count===position.count,'library-attribute-count')
        attributes[key]=a.index
        if(key.startsWith('TEXCOORD_'))uvs[key]=a.signature
        streams[key]=a.signature
      }
      const ix=p.indices===undefined?undefined:take(p.indices,false),count=ix?.signature.count??position.count
      ensure(count%3===0&&(!ix||ix.signature.type==='SCALAR'&&[5121,5123,5125].includes(ix.signature.componentType)),'library-triangle-indices')
      triangles+=count/3
      const surface=material(p.material)
      geo.push({attributes:streams,indices:ix?.signature})
      uv.push(uvs)
      paint.push(surface.signature)
      return {attributes,indices:ix?.index,material:surface.index}
    })
    const signature:Signature={geometry:digest(geo),material:digest(paint),uv:uv.some(x=>Object.keys(x).length)?digest(uv):null,
      triangles,primitives:primitives.length,accessorBytes,imageBytes}
    function exportGLB(nodes:{name:string;matrix?:number[];extras?:Dict}[],source:Dict){
      ensure(write&&nodes.length>0,'library-emit')
      const required=[...extensions].filter(v=>v==='KHR_mesh_quantization'||g.extensionsRequired?.includes(v))
      const doc={asset:{version:'2.0',generator:'Wushan static model library',copyright:g.asset.copyright},
        scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes:nodes.map(n=>({...n,mesh:0})),
        meshes:[{name:m.name,primitives}],accessors,bufferViews,buffers:[{byteLength:length}],
        ...materials.length?{materials}:{},...textures.length?{textures,images}:{},...samplers.length?{samplers}:{},
        ...extensions.size?{extensionsUsed:[...extensions]}:{},...required.length?{extensionsRequired:required}:{},
        extras:{wushan:source}}
      const json=Buffer.from(JSON.stringify(doc)),n=align(json.length),header=Buffer.alloc(20),bin=Buffer.alloc(8)
      ;[0x46546c67,2,28+n+length,n,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,4*i))
      bin.writeUInt32LE(length)
      bin.writeUInt32LE(0x004e4942,4)
      return Buffer.concat([header,json,Buffer.alloc(n-json.length,32),bin,...chunks])
    }
    return {signature,exportGLB}
  }
}

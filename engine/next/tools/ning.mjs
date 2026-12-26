// SPDX-License-Identifier: MIT
// Run in engine/. Only the Capture12 game meshes and their original embedded
// maps are used here. This is a runtime LOD bake, not a source reconstruction.
// Inputs stay private. Use NING_CAPTURE=/path/to/local/capture12 to relocate.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {MeshoptSimplifier as simplify} from 'meshoptimizer'

const source=resolve(process.env.NING_CAPTURE||'../../campus/engine/local/capture12')
const out=resolve(process.env.NING_OUT||'local/v15/rebind')
const digest=b=>createHash('sha256').update(b).digest('hex')
const film='3a8b057006b4cb20da7663b93bb8dbe2d950021e151790f601f62cd7408e8354'
const shots=[0,29,44,58,78,101,112,124,138]
if(process.argv.includes('--check')){await checkRuntime();process.exit(0)}
const handoff=resolve(out,'bind')
execFileSync('python3',['-B','next/tools/rig.py',source,handoff],{stdio:'inherit',
  env:{...process.env,OPENBLAS_NUM_THREADS:'1',VECLIB_MAXIMUM_THREADS:'1'}})
const rig=JSON.parse(readFileSync(resolve(handoff,'rig.json')))
const sets=Object.entries(rig.inputs).map(([id,[name,hash]])=>[id,name.slice(0,-4),hash])
const ref=resolve(source,'../recast11/reference12/01 逐人原片/C02 小宁')
const record=JSON.parse(readFileSync(resolve(ref,'记录.json')))
assert.equal(record.code,'C02')
assert.equal(record.take,'A')
assert.equal(digest(readFileSync(resolve(ref,record.file))),film)
assert.deepEqual(record.views.map(v=>v.frame),shots)
for(const image of [...record.views,...Object.values(record.refs)])
  assert.equal(digest(readFileSync(resolve(ref,image.file))),image.sha256)
mkdirSync(out,{recursive:true})
await simplify.ready
function align(buf,pad=0){return Buffer.concat([buf,Buffer.alloc((4-buf.length%4)%4,pad)])}
function u32(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
const sizes={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}
const classes={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
const shapes=['eyeSpan','eyeScale','eyeAngle','browArch','cheekFullness','jawWidth','smile','blink.L','blink.R','lookLeft','lookRight']
const records=[]
function bake([file,path,sha],low){
  const bytes=readFileSync(resolve(source,path+'.glb'))
  const meta=JSON.parse(readFileSync(resolve(source,path+'.capture.json')))
  assert.equal(meta.glbSha256,sha);assert.equal(digest(bytes),sha)
  assert.equal(meta.video,film);assert.deepEqual(meta.frames,shots)
  const start=20+bytes.readUInt32LE(12)
  const gltf=JSON.parse(bytes.subarray(20,start)),bin=bytes.subarray(start+8)
  assert.ok(!gltf.skins?.length&&!gltf.animations?.length)
  const fields=readFileSync(resolve(handoff,file+'.weights'))
  const newSkin=rig.skins[file]
  const key=file+(low?'-low':'')
  function view(id){
    const b=gltf.bufferViews[id]
    return bin.subarray(b.byteOffset,b.byteOffset+b.byteLength)
  }
  function take(id){
    const a=gltf.accessors[id],b=view(a.bufferView)
    return new classes[a.componentType](b.buffer,b.byteOffset+(a.byteOffset||0),a.count*sizes[a.type])
  }
  const g={asset:{version:'2.0',generator:'Wushan Capture12 runtime bake',extras:{source:sha,take:film,frames:shots}},
    scene:0,scenes:[{nodes:[0]}],nodes:[structuredClone(gltf.nodes[0])],skins:[],meshes:[],materials:[],images:[],textures:[],
    samplers:gltf.samplers,accessors:[],bufferViews:[],buffers:[{byteLength:0}]}
  const parts=[]
  function append(raw){
    const padded=align(raw),byteOffset=g.buffers[0].byteLength
    parts.push(padded);g.buffers[0].byteLength+=padded.length
    return g.bufferViews.push({buffer:0,byteOffset,byteLength:raw.length})-1
  }
  function put(values,type,componentType=5126,bounds=false){
    const data=new classes[componentType](values),n=sizes[type],count=data.length/n
    assert(Number.isInteger(count))
    const a={componentType,type,count,bufferView:append(Buffer.from(data.buffer))}
    if(bounds){
      a.min=Array(n).fill(Infinity);a.max=Array(n).fill(-Infinity)
      for(let i=0;i<data.length;i++){
        const k=i%n;a.min[k]=Math.min(a.min[k],data[i]);a.max[k]=Math.max(a.max[k],data[i])
      }
    }
    return g.accessors.push(a)-1
  }
  // Keep the source UV charts together. A white guard band on each sampler
  // allows untextured trims and the textured surface to share a draw call.
  const maps={}
  for(const img of gltf.images){
    const locks=img.name==='locks'
    if(low&&locks)continue
    const input=view(img.bufferView),w=input.readUInt32BE(16),h=input.readUInt32BE(20)
    const width=locks?768:low?768:w,height=Math.round(h*width/w/2)*2
    const filter='scale='+width+':'+height+':flags=lanczos'+(locks?',format=rgba':',pad=iw:ih+64:0:0:white,format=yuvj444p')
    const data=execFileSync('ffmpeg',['-v','error','-threads','1','-i','pipe:0','-vf',filter,
      '-frames:v','1','-f','image2pipe','-threads','1','-c:v',locks?'png':'mjpeg','-q:v','2','pipe:1'],
      {input,maxBuffer:8*1024*1024})
    const idx=g.images.push({name:img.name,bufferView:append(data),mimeType:locks?'image/png':'image/jpeg'})-1
    maps[img.name]={index:g.textures.push({source:idx,sampler:0})-1,ratio:locks?1:height/(height+64)}
  }
  const groups=new Map()
  for(const m of gltf.meshes){
    const p=m.primitives[0],att=p.attributes,name=m.name
    const mat=gltf.materials[p.material].pbrMetallicRoughness
    const tex=mat.baseColorTexture?gltf.images[gltf.textures[mat.baseColorTexture.index].source].name:null
    if(low&&/^(Cards|Loose|Nails|Trainer(Bow|Lacing|Eyelets|Tie)|Sweatshirt_(WhiteThread|Teeth|Cord|Thread)|Denim(Stitch|Loops))/.test(name))continue
    const label=/^Cards/.test(name)?'Flyaways':/^Fall/.test(name)?'Ponytail':/^Scrunchie/.test(name)?'Scrunchie':
      /^(Swept|Crown|Fringe|Loose)/.test(name)?'Hair':
      /^Sweatshirt_(Fleece|Pocket|Binding|Hood$|Waist|Cuffs|Raglan|Placket|Collar)/.test(name)?'Jacket':
      /^Denim/.test(name)?'Pants':/^(Hand|Nails|Ankle|Trainer|Sweatshirt)/.test(name)?(tex==='ref'?'Hair':'Body'):'Face'
    const map=maps[label==='Flyaways'?'locks':['Hair','Face','Ponytail','Scrunchie'].includes(label)?'ref':'full']
    if(tex)assert.equal(map.index,maps[tex].index)
    const morph=label==='Face'?shapes:[]
    if(!groups.has(label))groups.set(label,{label,map,positions:[],normals:[],colors:[],joints:[],weights:[],uv:[],indices:[],
      ranges:[],morph,targets:morph.map(()=>[])})
    const dst=groups.get(label)
    const pos=take(att.POSITION),norm=take(att.NORMAL),uv=tex?take(att.TEXCOORD_0):null
    const col=att.COLOR_0===undefined?null:take(att.COLOR_0)
    assert.ok(!('JOINTS_0' in att)&&!('WEIGHTS_0' in att))
    const {offset,count}=newSkin.parts[name]
    assert.equal(count*3,pos.length)
    const ji=new Uint8Array(fields.buffer,fields.byteOffset+offset,4*count)
    const wt=new Float32Array(fields.buffer,fields.byteOffset+offset+4*count,4*count)
    const idx=take(p.indices)
    const deltas=morph.map(t=>{
      const i=m.extras?.targetNames?.indexOf(t)??-1
      return i<0?null:take(p.targets[i].POSITION)
    })
    const factor=mat.baseColorFactor||[1,1,1,1]
    const face=label==='Face',focal=/^Iris/.test(name)
    const ratio=low?(focal?.34:/^(Lid|Rim|Lash)/.test(name)?.14:face?.065:.048):(focal?.88:face?.31:label==='Flyaways'?.25:.19)
    const target=3*Math.min(idx.length/3,Math.max(low?16:48,Math.round(idx.length/3*ratio)))
    const [reduced]=simplify.simplify(idx,pos,3,target,low?.15:.026,['Regularize'])
    dst.ranges.push({start:dst.positions.length/3,name})
    const ids=new Map()
    for(const i of reduced){
      if(!ids.has(i)){
        ids.set(i,dst.positions.length/3)
        for(let k=0;k<3;k++){
          dst.positions.push(pos[3*i+k]);dst.normals.push(norm[3*i+k])
          dst.colors.push((col?col[3*i+k]:1)*factor[k])
          for(let c=0;c<deltas.length;c++)dst.targets[c].push(deltas[c]?.[3*i+k]||0)
        }
        for(let k=0;k<4;k++){dst.joints.push(ji[4*i+k]);dst.weights.push(wt[4*i+k])}
        if(uv)dst.uv.push(uv[2*i],Math.min(1,uv[2*i+1])*map.ratio)
        else dst.uv.push(.5,(1+map.ratio)*.5)
      }
      dst.indices.push(ids.get(i))
    }
  }
  g.nodes[0].children=[]
  for(const j of rig.joints){
    const parent=j.parent===null?0:j.parent+1
    const i=g.nodes.push({name:j.name,translation:j.translation})-1
    ;(g.nodes[parent].children??=[]).push(i)
  }
  g.skins.push({name:'Wushan.V15.Surface',skeleton:1,joints:rig.joints.map((_,i)=>i+1),
    inverseBindMatrices:put(rig.joints.flatMap(j=>j.inverse),'MAT4')})
  let triangles=0
  for(const d of groups.values()){
    const {label:name,map,morph}=d
    const mat={name,pbrMetallicRoughness:{baseColorTexture:{index:map.index},metallicFactor:0,roughnessFactor:['Hair','Ponytail'].includes(name)?.64:.86},doubleSided:true}
    if(name==='Flyaways'){mat.alphaMode='MASK';mat.alphaCutoff=.41}
    const p={attributes:{POSITION:put(d.positions,'VEC3',5126,true),NORMAL:put(d.normals,'VEC3'),COLOR_0:put(d.colors,'VEC3'),
      TEXCOORD_0:put(d.uv,'VEC2'),JOINTS_0:put(d.joints,'VEC4',5121),WEIGHTS_0:put(d.weights,'VEC4')},
      indices:put(d.indices,'SCALAR',d.positions.length/3<65536?5123:5125),material:g.materials.push(mat)-1}
    const mesh={name,primitives:[p]}
    if(morph.length){
      mesh.extras={targetNames:morph};mesh.weights=morph.map(()=>0)
      p.targets=d.targets.map(t=>({POSITION:put(t,'VEC3',5126,true)}))
    }
    g.nodes[0].children.push(g.nodes.push({name,mesh:g.meshes.push(mesh)-1,skin:0})-1)
    triangles+=d.indices.length/3
  }
  writeFileSync(resolve(handoff,key+'.parts.json'),JSON.stringify(Object.fromEntries([...groups].map(([k,d])=>[k,d.ranges])),null,2))
  const body=Buffer.concat(parts),json=align(Buffer.from(JSON.stringify(g)),32)
  const glb=Buffer.concat([Buffer.from('glTF'),u32(2),u32(28+body.length+json.length),
    u32(json.length),Buffer.from('JSON'),json,u32(body.length),u32(0x004e4942),body])
  const report={file:key+'.glb',source:path+'.glb',sourceSha256:sha,triangles,meshes:g.meshes.length,bytes:glb.length,sha256:digest(glb)}
  records.push(report);console.log(report)
  writeFileSync(resolve(out,report.file),glb)
}
for(const set of sets)for(const low of [true,false])bake(set,low)
writeFileSync(resolve(out,'ning-source.json'),JSON.stringify({actor:'C02 小宁',capture:'A',binding:'V15 static geometry measurements / rig.py',joints:rig.joints.length,videoSha256:film,frames:shots,
  scope:'游历五山项目内部试玩。原件保留在 capture12，网格由 meshoptimizer 减面，合并材质并转码内嵌纹理。此处各版是同一角色的衣装和细节等级。',records},null,2))

// node --import tsx next/tools/ning.mjs --check
// CPU-only regression pass over the actual skinned LOD vertices. Maps are not
// sampled here. The browser pass is responsible for texture and shading QA.
async function checkRuntime(){
  const {Vector3,Quaternion}=await import('three')
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
  const {makePose,kickToe,seatHipY}=await import('../src/pose.ts')
  globalThis.self=globalThis
  globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
  const report=[]
  const files=JSON.parse(readFileSync(resolve(out,'ning-source.json'))).records
  assert.equal(files.length,4)
  for(const entry of files){
    const bytes=readFileSync(resolve(out,entry.file))
    assert.equal(digest(bytes),entry.sha256)
    const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'')
    const meshes=[],bones=[]
    scene.traverse(o=>{
      if(o.isSkinnedMesh)meshes.push(o)
      if(o.isBone)bones.push(o)
    })
    assert.equal(bones.length,69);assert.equal(meshes.length,entry.meshes)
    const body=scene.getObjectByName('Body'),v=new Vector3()
    const coords=body.geometry.attributes.position,sole=[],boot=[],hands=[[],[]]
    for(let i=0;i<coords.count;i++){
      v.fromBufferAttribute(coords,i)
      if(v.y<.01)sole.push(i)
      if(v.y<.13&&v.x<0)boot.push(i)
      if(v.y>.63&&v.y<.83&&Math.abs(v.x)>.114)hands[v.x>0?0:1].push(i)
    }
    const pose=makePose(scene)
    const base={dt:1/60,speed:0,travel:0,turn:0,crouch:0,air:0,vy:0,vault:0,
      sit:0,driving:false,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]}
    let n=0,distance=0
    function frame(f){
      distance+=(f.speed||0)/60
      pose({...base,time:n++/60,travel:distance,...f})
      scene.updateMatrixWorld(true)
      body.skeleton.update()
      for(const joint of bones)assert(Math.abs(joint.quaternion.length()-1)<.00002,joint.name)
    }
    function nearest(ids,metric){
      let min=Infinity
      for(const i of ids)min=Math.min(min,metric(body.getVertexPosition(i,v)))
      return min
    }
    const low=()=>nearest(sole,p=>p.y)
    let ground=0,ball=0,rim=0,toe=0,seatAngle=0
    const wheel=new Vector3(0,seatHipY+.794-.4935,.49),axis=new Vector3(0,.351,-.936).normalize(),center=new Vector3()
    for(const [speed,crouch] of [[0,0],[1.3,0],[2.24,0],[1.41,1],[5.82,0]]){
      for(let i=0;i<160;i++){
        frame({speed,crouch})
        if(i>48&&speed<2.3)ground=Math.max(ground,Math.abs(low()))
      }
      for(let i=0;i<45;i++)frame({carry:1,speed,crouch})
      center.set(0,1.045-crouch*.22,.34)
      for(const hand of hands)ball=Math.max(ball,Math.abs(nearest(hand,p=>p.distanceTo(center))-.12))
    }
    for(let i=0;i<65;i++)frame({})
    for(const action of ['wave','kick','vault','sit']){
      for(let i=0;i<=60;i++){
        const t=i/60
        frame({[action]:t})
        if(action==='kick'&&t>.33&&t<.57)
          toe=Math.max(toe,Math.abs(kickToe(t)[2]+nearest(boot,p=>-p.z)))
      }
    }
    const seat=Math.abs(low()-(seatHipY-.524))
    // Simulated free flight at the game's tick rate. The measured root height
    // is intentionally excluded; this test examines leg and arm motion only.
    for(let i=0;i<56;i++){
      const landed=i>=42
      const vy=landed?0:5.48-(i+1)*15.3/60
      const air=landed?Math.max(0,1-(i-41)/6):Math.min(1,(i+1)/6)
      const landing=landed?Math.max(0,.17-(i-41)/60):0
      frame({air,vy,landing})
      if(i===20)assert(low()>.18)
      if(i>=43)assert(Math.abs(low())<.003)
    }
    const previous=bones.map(()=>new Quaternion())
    for(let i=0;i<=55;i++){
      const p=Math.min(1,Math.max(0,(i/55-.32)/.5))
      frame({sit:p*p*(3-2*p),driving:true})
      bones.forEach((b,j)=>{
        if(i>0&&/Leg|Foot/.test(b.name))seatAngle=Math.max(seatAngle,b.quaternion.angleTo(previous[j])*180/Math.PI)
        previous[j].copy(b.quaternion)
      })
    }
    for(const steer of [-.68,-.34,0,.34,.68]){
      for(let i=0;i<18;i++)frame({driving:true,sit:1,steer})
      for(const hand of hands){
        const clearance=nearest(hand,p=>{
          p.sub(wheel)
          const z=p.dot(axis),r=p.addScaledVector(axis,-z).length()
          return Math.hypot(z,r-.169)
        })
        rim=Math.max(rim,Math.abs(clearance-.01851))
      }
    }
    const mm=x=>Math.round(10000*x)/10
    const row={file:entry.file,frames:n,maxWalkGroundMm:mm(ground),chairMm:mm(seat),
      gripMm:mm(ball),steeringMm:mm(rim),kickTraceZMm:mm(toe),maxEntryJointDeg:+seatAngle.toFixed(1)}
    assert(ground<.004&&seat<.004&&ball<.004&&rim<.005&&toe<.012&&seatAngle<29,JSON.stringify(row))
    report.push(row)
  }
  console.log(JSON.stringify(report,null,2))
}

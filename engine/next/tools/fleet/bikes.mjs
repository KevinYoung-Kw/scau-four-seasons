// SPDX-License-Identifier: MIT
// Run from engine/ with node next/tools/fleet/bikes.mjs
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import * as T from 'three'
import {measure} from './bikes-geometry.mjs'
import {hash,readShell,writeShell,parse} from './work-geometry.mjs'

const engine=fileURLToPath(new URL('../../../',import.meta.url))
const out=resolve(engine,'local/v15/rebind/fleet')
const dir='licenses/bikes/'
function save(file,bytes){
 const path=resolve(out,file)
 mkdirSync(dirname(path),{recursive:true})
 writeFileSync(path,bytes)
}
const read=file=>readFileSync(resolve(engine,file))
const catalog={
 blue:'小蓝',yellow:'小黄',cycle:'追风通勤单车',moped:'青禾电动自行车','clean.mint':'青柠清运车',
 f76Gale:'南风',f76Breeze:'微澜',f76Pearl:'白瓷',f76Ruby:'木棉红',f76Cloud:'云钛',f76Plum:'绛梅',f76Maple:'枫叶快送'
}
const fmt=data=>JSON.stringify(data,null,2).replace(/\[\s*[-.\d]+(?:,\s*[-.\d]+)*\s*\]/g,s=>s.replace(/\s+/g,''))+'\n'

async function mint(){
 const {tsImport}=await import('tsx/esm/api')
 const {collectionBike}=await tsImport('../../../src/view/vehicle/collection.ts',import.meta.url)
 const group=collectionBike(),parts=[]
 group.updateMatrixWorld(true)
 // Only permanent visible metalwork. The optional rail and wheelie bins
 // are attachments, not chassis or wheel geometry.
 group.traverseVisible(node=>{
  if(!node.isMesh)return
  const g=node.geometry.clone().applyMatrix4(node.matrixWorld).rotateY(Math.PI)
  if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
  const m=node.material
  const material={pbrMetallicRoughness:{roughnessFactor:m.roughness,metallicFactor:m.metalness}}
  parts.push({name:node.name==='Bars'?'Steering':node.name,g,material})
 })
 assert.equal(parts.length,4)
 return {parts,doc:{}}
}

async function build(id){
 const manual=id==='clean.mint',fleet=id.startsWith('f76')
 const source=manual?'src/view/vehicle/collection.ts':'public/models/'+id+(fleet?'Near':'')+'.glb.gz'
 const bytes=read(source)
 const root=manual?await mint():await readShell(gunzipSync(bytes),Math.PI)
 const gpl=['cycle','moped'].includes(id)
 if(gpl)assert.equal(root.doc.asset.copyright,'Source meshes GPL-3.0-only')
 const license=gpl?'GPL-3.0-only':manual||fleet?'MIT':'Wushan project artwork; marks reserved'
 const author=fleet?'Qiongkura / KevinYoung-Kw, campus fleet #31':'KevinYoung-Kw/scau-four-seasons'
 const parts=Object.fromEntries(root.parts.map(({name,g})=>{
  g.deleteAttribute('_ws_cable')
  return [name,g]
 }))
 assert.equal(Object.keys(parts).length,root.parts.length)
 const rig=measure(parts,id)
 for(const {g} of root.parts){
  if(!g.attributes.normal)g.computeVertexNormals()
  g.computeBoundingBox()
 }
 const mount={id,name:catalog[id],source,sourceSHA256:hash(bytes),license,...rig,
  details:[author,'Measured rest pose. Anatomical left first. Feet are sole contacts. See licenses/bikes/README.md.']}
 const binary=writeShell(root.parts,root,author+' / '+license+' / modified 2026-12-26')
 await verify(binary,mount,parts)
 save(id+'.glb',binary)
 save(id+'.json',fmt(mount))
 save(dir+'engine/'+source,bytes)
 console.log(id,rig.kind,rig.seats.length,'seats',binary.length,'bytes',hash(binary).slice(0,18))
}

async function verify(binary,mount,parts){
 const {doc}=parse(binary)
 for(const n of doc.nodes)assert.deepEqual(Object.keys(n).sort(),['mesh','name'])
 const again=await readShell(binary),names=again.parts.map(p=>p.name)
 assert.equal(new Set(names).size,names.length)
 assert.equal(names.length,Object.keys(parts).length)
 const moving=[...mount.wheels.map(p=>p.mesh),...mount.steering.meshes,...(mount.pedals?.meshes??[])]
 assert.equal(new Set(moving).size,moving.length)
 for(const n of moving)assert(names.includes(n),n)
 for(const {g,name} of again.parts){
  const original=parts[name]
  assert.deepEqual(g.attributes.position.array,original.attributes.position.array)
  assert.deepEqual(g.index.array,original.index.array)
  assert(g.attributes.normal&&g.attributes.color)
  assert.equal(g.attributes.normal.count,g.attributes.position.count)
 }
 const [front,rear]=mount.wheels
 assert(front.steer&&!rear.steer&&front.hub[2]>rear.hub[2])
 assert(mount.steering.grips[0][0]>0&&mount.steering.grips[1][0]<0)
 const axis=new T.Vector3(...mount.steering.axis),origin=new T.Vector3(...mount.steering.pivot)
 assert(Math.abs(axis.length()-1)<1e-5)
 for(const theta of [-.68,0,.68]){
  const pivot=new T.Vector3(...front.hub)
  const pos=pivot.clone().sub(origin).applyAxisAngle(axis,theta).add(origin)
  assert(pos.distanceTo(pivot)<.000005)
 }
 for(const seat of mount.seats){
  assert(seat.feet[0][0]>seat.feet[1][0])
  for(const p of seat.feet){
   assert(p[1]>0&&p[1]<seat.hip[1])
   const ray=new T.Raycaster(new T.Vector3(...p).add(new T.Vector3(0,.003,0)),new T.Vector3(0,-1,0),0,.006)
   const mat=new T.MeshBasicMaterial({side:T.DoubleSide})
   const hits=ray.intersectObjects(again.parts.map(({g})=>new T.Mesh(g,mat)),false)
   assert(hits.some(h=>Math.abs(h.point.y-p[1])<.0001),'Foot misses contact: '+p)
   mat.dispose()
  }
 }
}

const args=process.argv.slice(2).filter(x=>x!=='--test')
for(const id of args)assert(Object.hasOwn(catalog,id),'unknown bike '+id)
for(const id of args.length?args:Object.keys(catalog))await build(id)

// Keep the original editable mesh recipes with the assets. This stage does
// not feed measurements into the rig solver, even on incremental rebuilds.
const base='85d014351d53dea1a240a956aa665e10528a3f5e'
const legacy='d6991615be2ba2b407329827e34f15ae2f6de513'
for(const file of ['LICENSE-MIT','art/vehicles/GPL-3.0-only.txt','art/NOTICE.md','LICENSING.md','content/campus/LICENSE-MIT',
 'docs/campus-fleet76.md','scripts/inspection/fleet_templates.py','scripts/inspection/fleet_rig.py',
 'next/tools/fleet/work-geometry.mjs','next/tools/fleet/bikes.mjs','next/tools/fleet/bikes-geometry.mjs',
 'next/src/fleet/schema.ts','package.json','package-lock.json'])save(dir+'engine/'+file,read(file))
for(const path of ['src/seasons/street.py','src/seasons/studio.py']){
 const recipe=resolve(engine,'..',path)
 if(existsSync(recipe))save(dir+'upstream/'+path,readFileSync(recipe))
}
const repository='https://github.com/KevinYoung-Kw/scau-four-seasons/tree/'
save(dir+'README.md',[
 '# 五山两轮载具的来源及改编记录','',
 '来源为 KevinYoung-Kw/scau-four-seasons，项目基线 '+base+'，旧版网格来源 '+legacy+'。','',
 '2026-12-26 改编。把中性几何展平，重测轮胎、头管、握点、脚点、坐垫和曲柄。收起脚架，展开三款后座脚蹬。移除旧动作、控制点和拉线控制通道。','',
 '通勤单车 cycle 和电动自行车 moped 的原网格及改编网格沿用 GPL-3.0-only。许可全文见 engine/art/vehicles/GPL-3.0-only.txt。',
 '附带实际输入 engine/public/models/cycle.glb.gz 和 moped.glb.gz、导出工具 engine/scripts/inspection/fleet_templates.py 与 fleet_rig.py。',
 '原始 Blender 构造函数见 street.py 的 _bike 和 studio.py。完整仓库构建也附在 upstream/src/seasons/。',
 repository+legacy+'/src/seasons','',
 '小蓝与小黄的实际输入是 engine/public/models/blue.glb.gz 和 yellow.glb.gz。小蓝源自网页 R69，小黄源自 R57。',
 '历史网页几何与导出记录见 '+repository+legacy+'/web/source/web。',
 'R57 独立 Blender 工程仅供编辑参考。小蓝 R57 与 R69 网格不同。见 '+repository+base+'/models。',
 '小蓝、小黄的原件未单列网格许可。品牌、校名与标识归原权利人，勿把程序许可当作标识授权。','',
 'f76 系列由 Qiongkura 投稿，按 MIT 提供，原件版本 3a70d7d46b01bb1e0be152913b00b12a4523b9a6。见 engine/art/NOTICE.md、engine/content/campus/LICENSE-MIT 及 engine/docs/campus-fleet76.md。',
 '青柠清运车和本次重新绑定的程序按 MIT 提供，见 engine/LICENSE-MIT。各车原始输入的 SHA-256 单列在同名清单。','',
 '在本项目的 engine 目录执行 npm ci 后运行 node next/tools/fleet/bikes.mjs。若只重建两款 GPL 车，使用 node next/tools/fleet/bikes.mjs cycle moped。可直接编辑附带的 engine/public/models/*.glb.gz 内网格，重导时保留零件名和尺寸分类。',
 '重建青柠清运车需在原项目中加载 engine/src/view/vehicle/collection.ts。轮桶与伸缩挂架是可选道具，未导入车架。',''
].join('\n'))

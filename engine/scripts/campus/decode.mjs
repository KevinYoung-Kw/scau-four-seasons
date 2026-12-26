// SPDX-License-Identifier: MIT
// Campus mesh stack adapted from web/source/web/{build_online.py,tools/check_contacts.cjs}.
// Copyright (c) 2026 KevinYoung-Kw. See content/campus/LICENSE-MIT and CREDITS.md.
// Build-time only. Never run JavaScript supplied by a map pack.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import {ShapeUtils,Vector2} from 'three'
import {removedTreads,retiredSupport} from './retired_steps.mjs'

// Optional independent snapshot. Neither phase writes to the source checkout
// or to the map build cache when capturing a pair for model review.
const audit=process.argv[3]==='--audit-pair'
if(process.argv[3]&&(!audit||!process.argv[4]||process.argv.length>5))throw Error('Usage: node scripts/campus/decode.mjs path/to/source [--audit-pair NEW_FOLDER]')
const root=resolve(process.argv[2]||'../scau-wushan'),out=resolve(audit?process.argv[4]:'local/survey')
const before=join(out,'unassembled'),rawGroups={}
mkdirSync(out,{recursive:!audit})
if(audit)mkdirSync(before)
const rev='d6991615be2ba2b407329827e34f15ae2f6de513'
const git=(...args)=>execFileSync('git',['-C',root,...args],{maxBuffer:32*1024*1024})
if(git('rev-parse','HEAD').toString().trim()!==rev)throw Error('Need the pinned upstream revision '+rev)
const web='web/source/web/',sources={}
function read(file){
  const b=git('show',rev+':'+file)
  sources[file]=createHash('sha256').update(b).digest('hex')
  return b
}
const save=(key,value)=>writeFileSync(join(out,key),ArrayBuffer.isView(value)?value:JSON.stringify(value))
const unpack=f=>Uint8Array.from(gunzipSync(read(web+f))).buffer
const src=id=>read(web+'src/'+id+'.js').toString()
const parts=['decoder','nav','grade','steps','lamps','relief','detail744','pavement','site-walk','facades78','bridges','contact','tower','profile','gate','planters']
const shaders=src('gl')
const district=shaders.slice(shaders.indexOf('function districtBuffer('),shaders.indexOf('// East stand'))
// Read the baked vertical prisms before the WebGL uploader discards the mesh.
const code=parts.map(src).join('\n').replace('return {bake,trunk,hit,lake,finish,bridges,surface}',
  'return {bake,trunk,hit,lake,finish,bridges,surface,pages,kinds,landings}')+'\n'+district+
  '\n({expandCells,readGrade,readDetails744,readPavement,groundModel,campusBuildings,campusContacts,installFrontage,openArenaGallery,retiredFaces,compactCampusFaces,rideTerrain,gatePlanters,gateStones,districtBuffer})'
const context=vm.createContext({TextDecoder,TextEncoder,atob},{codeGeneration:{strings:false,wasm:false}})
const api=vm.runInContext(code,context,{timeout:30000})
const grade=api.readGrade(unpack('grade.gz')),land=api.groundModel(unpack('assets/campus.gz'))
grade.detail=api.readDetails744(unpack('detail744.gz'),grade)
grade.pavement=api.readPavement(unpack('pavement.gz'))
const nav=JSON.parse(Buffer.from(unpack('site-nav.gz')))
save('walk.json',nav)
grade.buildings=api.campusBuildings(nav)
const con=api.campusContacts(grade,land)
const lower=(x,y)=>con.surface(x,y,grade.detail.support(x,y,api.rideTerrain.surface(x,y,land)+grade.rise(x,y)))
const ground=(x,y)=>grade.zijing(x,y)??lower(x,y)
const all={}
const field={x:-1600,z:-1152,width:3200,height:1984,step:2}
let removed=[]
for(const id of ['ground','built','fine','walls','life','urban','urban_near','streets','districts','shore','pond','site-base','site-hs','site-js','site-xy']){
  const name=({ground:'area',built:'sites',fine:'details'})[id]||id
  const ds=id==='districts'||id.startsWith('site-')
  const bytes=Buffer.from(ds?api.districtBuffer(unpack(id+'.gz')):api.expandCells(unpack('assets/'+name+'.bin.gz')))
  const end=4+bytes.readUInt32LE(0),gs=JSON.parse(bytes.subarray(4,end))
  let p=bytes.subarray(end)
  if(audit){
    // Preserve the original local quantisation and primitive order exactly.
    // The legacy assembly below mutates both the stream and the group table.
    writeFileSync(join(before,id+'.raw'),p)
    rawGroups[id]=structuredClone(gs)
  }
  const traceGround=stage=>{
    if(!audit||id!=='ground')return
    const folder=join(out,stage)
    mkdirSync(folder)
    writeFileSync(join(folder,'ground.raw'),p)
    writeFileSync(join(folder,'groups.json'),JSON.stringify({ground:gs}))
  }
  if(!ds){
    if(id==='life')p=api.compactCampusFaces(gs,p,api.retiredFaces)
    if(id==='ground')p=grade.split(gs,p)
    if(id==='fine')p=api.gatePlanters(gs,api.gateStones(gs,p))
    traceGround('split')
    grade.elevate(id,gs,p)
    traceGround('elevated')
    p=grade.detail.apply(id,gs,p)
    traceGround('detailed')
    p=api.installFrontage(id,gs,p)
    if(id==='ground')removed=removedTreads(gs,p,nav.cuts.ground,field.step)
    grade.buildings.retire(id,p)
    p=api.openArenaGallery(id,gs,p)
  }
  if(!id.startsWith('site-'))con.bake(id,gs,p)
  if(p.byteLength!==gs.reduce((n,g)=>n+14*g[0],0))throw Error('Mismatched face table '+id)
  save(id+'.raw',p)
  all[id]=gs
  console.log(id,p.length/42,'triangles')
}
save('groups.json',all)
if(audit)writeFileSync(join(before,'groups.json'),JSON.stringify(rawGroups))
const forest=[],plants=new DataView(unpack('assets/forest.gz')),roots=grade.detail.roots,n=plants.byteLength/12
for(let j=0;j<n;j++){
  const i=j*12,t=plants.getUint8(i+6)%16
  let x=plants.getInt16(i,true)*.1,y=plants.getInt16(i+2,true)*.1,z=plants.getInt16(i+4,true)*.01
  if(roots[j+3*n]){x+=roots[j]*.001;y+=roots[j+n]*.001;z=roots[j+2*n]+.001*(roots[j+3*n]-1)}
  else z+=grade.rise(x,y)
  if(grade.buildings.tree(x,y))continue
  const r=[4.2,6.4,4.9,4.3,2.9,3,3.7,3.9,4.25][t]*plants.getUint8(i+8)/110
  const h=[10.5,12.8,9.5,8.6,15.4,13,8.5,8,11][t]*plants.getUint8(i+10)/110
  forest.push(x,y,z,r,h,t)
}
save('trees.f32',Float32Array.from(forest))
const summary=con.finish()
console.log(summary,con.kinds,'trees',forest.length/6)
const walls=new Float32Array(summary.faces*13)
con.pages.forEach((v,i)=>walls.set(v.subarray(0,Math.min(v.length,walls.length-i*v.length)),i*v.length))
save('obstacles.f32',walls)
save('kinds.json',con.kinds)
// Explicit floors with holes and sloping paths. Never project upper levels to street altitude.
const faces=[],ribbons=[]
for(const site of nav.sites){
  if(site.existing)continue
  const xyz=(x,y,z)=>site.world([x,y,z])
  for(const [h,outline,holes] of site.floors){
    const rings=[outline,...holes].map(r=>r.map(([x,y])=>new Vector2(x,y)))
    const indices=ShapeUtils.triangulateShape(rings[0],rings.slice(1))
    const vertices=rings.flat().map(p=>xyz(p.x,p.y,h))
    for(const ids of indices)faces.push(...ids.flatMap(i=>vertices[i]))
  }
  for(const [x,y,z,u,v,w,width] of site.ramps){
    const f=width*.5/Math.hypot(x-u,y-v),dx=(y-v)*f,dy=(u-x)*f
    const a=xyz(x+dx,y+dy,z),b=xyz(x-dx,y-dy,z),c=xyz(u-dx,v-dy,w),d=xyz(u+dx,v+dy,w)
    faces.push(...a,...b,...c,...a,...c,...d)
  }
  for(const [x,y,u,v,lo,hi,r] of site.walls)ribbons.push(...xyz(x,y,lo),...xyz(u,v,hi),r*site.placement.scale)
}
save('floors.f32',Float32Array.from(faces))
save('walls.f32',Float32Array.from(ribbons))
for(const file of ['docs/progress/districts/footprints.csv','docs/progress/districts/areas.csv','src/districts/regions.json',
 'src/campus/terrain74/inputs/geo/base.json','src/campus/terrain74/inputs/terrain74/blocks.json',web+'customize.json',web+'districts.json',web+'site-assets.json'])
 save(file.split('/').pop(),read(file))
read('src/campus/dining.py')
read('src/campus/route.py')
if(!read('docs/progress/districts/buildings.csv').equals(readFileSync('content/campus/buildings.csv')))throw Error('Different inventory')
for(const id of ['signs','facade'])save(id+'.webp',read(web+'site-'+id+'.webp'))
const dataset=JSON.parse(gunzipSync(read(web+'tools/ride-lines.json.gz')))
save('ride-lines.json',dataset)
if(audit){
  const pinned=JSON.parse(readFileSync('content/campus/upstream.json'))
  if(pinned.rev!==rev||Object.entries(pinned.sources).some(([k,v])=>sources[k]!==v))throw Error('Input does not match the pinned catalog')
}
save('inputs.json',{rev,sources})
console.log('plaza, door, bridge',ground(97,-467),ground(146.5,-512.7),ground(442,-480))
save('field.json',field)
save('retired-steps.json',retiredSupport(removed,grade,api,land,con,rev))
const count=(field.width/field.step+1)*(field.height/field.step+1)
const lowerField=new Float32Array(count),heights=new Float32Array(count),water=new Uint8Array(count)
let k=0
for(let z=field.z;z<=field.z+field.height;z+=field.step){
  for(let x=field.x;x<=field.x+field.width;x+=field.step){
    lowerField[k]=lower(x,-z)
    heights[k]=grade.zijing(x,-z)??lowerField[k]
    water[k++]=con.lake(x,-z)==null?0:1
  }
}
save('under.f32',lowerField)
const deck=[]
for(let i=0;i<=252;i++){
  const x=307+i,z=487.355-(x-311.48)*3.566/243.518,v=480.489-(x-310.948)*2.282/244.603
  for(const s of [v-3.315,(z+v)/2-.001,(z+v)/2+.001,z+3.315])deck.push(x,-s,grade.zijing(x,-s)??lower(x,-s))
}
save('span.f32',Float32Array.from(deck))
save('height.f32',heights);save('water.u8',water)
console.log('Support samples',k)

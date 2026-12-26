// SPDX-License-Identifier: MIT
// Independent tests on the emitted files. Type-check the literal documents
// directly against the runtime contract without generating a TS source file.
import ts from 'typescript'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {V,readShell,parse,hash,round} from './work-geometry.mjs'

const ids=['f76Arrow','f76Arrow26','f76Furrow','f76Orchard','f76Post','hsCanopyTrike','hsparcel42','hn001']
const read=(id,ext)=>readFileSync('local/v15/rebind/fleet/'+id+'.'+ext)
const models=ids.map(id=>JSON.parse(read(id,'json')))
const source="import type {Mount} from './schema'\nconst mounts = "+JSON.stringify(models)+" satisfies Mount[]\n"
const file=resolve('next/src/fleet/virtual-work.ts')
const options={strict:true,noEmit:true,skipLibCheck:true,types:[],target:ts.ScriptTarget.ES2022,
  module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler}
const host=ts.createCompilerHost(options)
const base=host.getSourceFile.bind(host)
host.getSourceFile=(path,...args)=>path===file?ts.createSourceFile(file,source,options.target):base(path,...args)
const program=ts.createProgram([file],options,host)
const errors=ts.getPreEmitDiagnostics(program)
assert.equal(errors.length,0,ts.formatDiagnostics(errors,host))

function textures({doc,bin}){
  return (doc.images??[]).map(im=>{
    const {byteOffset=0,byteLength}=doc.bufferViews[im.bufferView]
    return hash(bin.subarray(byteOffset,byteOffset+byteLength))
  })
}
function testWheel({g},wheel,fork){
  const p=g.attributes.position,h=V(...wheel.hub)
  const tread=[]
  for(let i=0;i<p.count;i++){
    const y=p.getY(i)-h.y,z=p.getZ(i)-h.z
    if(Math.hypot(y,z)>wheel.radius*.93)tread.push([p.getX(i)-h.x,y,z])
  }
  assert(tread.length>=24)
  let high=-Infinity,low=Infinity
  // Sample the actual tyre across 144 spin phases at each fork angle.
  for(const steer of fork?[-.5,0,.5]:[0]){
    const up=V(0,1,0)
    if(fork)up.applyAxisAngle(V(...fork),-steer)
    for(let i=0;i<144;i++){
      const angle=i*Math.PI/72
      const sn=Math.sin(angle),cs=Math.cos(angle)
      let bottom=Infinity
      for(const [x,y,z] of tread)bottom=Math.min(bottom,h.y+x*up.x+(y*cs-z*sn)*up.y+(y*sn+z*cs)*up.z)
      high=Math.max(high,bottom);low=Math.min(low,bottom)
    }
  }
  return [low,high]
}

let bytes=0,nodes=0,vertices=0,faces=0,wheels=0,seats=0
for(const [i,m] of models.entries()){
  assert.equal(m.id,ids[i])
  const glb=read(m.id,'glb')
  const input=readFileSync(m.source)
  const base=parse(gunzipSync(input))
  assert.equal(hash(input),m.sourceSHA256)
  const shell=await readShell(glb)
  assert.deepEqual(textures(shell),textures(base))
  assert.equal(shell.parts.length,shell.doc.scenes[0].nodes.length)
  let min=Infinity,max=-Infinity
  for(const w of m.wheels){
    const part=shell.parts.find(p=>p.name===w.mesh)
    assert(part)
    const [lo,hi]=testWheel(part,w,m.kind==='trike'&&w.steer?m.steering.axis:undefined)
    min=Math.min(min,lo);max=Math.max(max,hi)
    wheels++
  }
  assert(min>(m.id==='hn001'?-.005:-.0003)&&max<.002)
  const {axis,grips,pivot}=m.steering
  for(const x of [-.5,.5]){
    const a=V(...axis),p=V(...pivot)
    const hands=grips.map(g=>V(...g).sub(p).applyAxisAngle(a,x).add(p))
    assert(hands[0].x>hands[1].x&&hands[0].distanceTo(hands[1])>.18)
    if(m.kind==='trike'){
      const front=V(...m.wheels[0].hub)
      assert(front.clone().sub(p).applyAxisAngle(a,x).add(p).distanceTo(front)<.0001)
    }
  }
  for(const {g} of shell.parts){
    const n=g.attributes.normal
    for(let j=0;j<n.count;j++)assert(Math.abs(V().fromBufferAttribute(n,j).length()-1)<.00001)
    vertices+=n.count;faces+=g.index.count/3
  }
  console.log(m.id,'wheel bottom min / max mm',round(min*1000),round(max*1000))
  bytes+=glb.length;nodes+=shell.parts.length;seats+=m.seats.length
}
console.log('Mount[]',JSON.stringify({count:ids.length,bytes,nodes,vertices,faces,wheels,seats}))

// SPDX-License-Identifier: MIT
// The project preview is entirely reproducible from the checked-out engine.
// Explicit allowlist: never publish workbench character meshes or raw captures.
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
export async function stage(out,artifacts){
 const web='local/v15/web/',models='local/v15/rebind/'
 function put(name,bytes){
   const file=out+name
   mkdirSync(join(file,'..'),{recursive:true})
   writeFileSync(file,bytes)
   artifacts[name]={bytes:Buffer.byteLength(bytes),sha256:createHash('sha256').update(bytes).digest('hex')}
 }
 function copy(from,to){
   for(const f of readdirSync(from,{withFileTypes:true})){
     if(f.isDirectory())copy(from+f.name+'/',to+f.name+'/')
     else if(f.isFile())put(to+f.name,readFileSync(from+f.name))
   }
 }
 for(const file of ['joints.wasm','motions.bin','motions.json'])put(file,readFileSync('next/data/'+file))
 for(const file of ['car.glb','car-binding.json','car-NOTICE.txt'])put(file,readFileSync(models+file))
 put('apron.json',readFileSync(web+'apron.json'))
 copy(web+'fx/','fx/')
 copy(web+'licenses/','licenses/')
 copy('next/licenses/','licenses/')
 const fleet=models+'fleet/',index=[]
 for(const file of readdirSync(fleet).sort()){
   if(!file.endsWith('.json'))continue
   const m=JSON.parse(readFileSync(fleet+file))
   if(m.id+'.json'!==file||!m.wheels||!m.seats)continue
   for(const f of [file,m.id+'.glb'])put('fleet/'+f,readFileSync(fleet+f))
   index.push(m)
 }
 if(index.length!==28)throw Error('Incomplete vehicle set: '+index.length)
 copy(fleet+'licenses/','fleet/licenses/')
 put('fleet/index.json',JSON.stringify(index))
 const html=readFileSync('next/web/index.html','utf8').split('<body>')[1].split('<script')[0].replace('<canvas id="play"></canvas>','')
 const css=readFileSync('next/web/sky.css','utf8').replaceAll('.mobile ','.hud.mobile ').replace('html,body{',':host{').replace('background:#b8def0;','')
 put('movement.json',JSON.stringify({html,css}))
}

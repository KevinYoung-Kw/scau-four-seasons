// SPDX-License-Identifier: MIT
import {build} from 'esbuild'
import {existsSync,readFileSync,writeFileSync,cpSync,copyFileSync,readdirSync,mkdirSync} from 'node:fs'
const out='local/v15/game'
cpSync('next/web',out,{recursive:true})
for(const f of ['campus','pages','fx','atlas.json','east.bin','east.json','apron.json','labels0.webp','labels1.webp'])cpSync('local/v15/web/'+f,out+'/'+f,{recursive:true,force:false})
mkdirSync(out+'/licenses',{recursive:true})
cpSync('next/licenses',out+'/licenses',{recursive:true})
copyFileSync('next/licenses/NOTICE.txt',out+'/NOTICE.txt')
for(const f of readdirSync('local/v15/web/licenses'))if(/^([0-9]|10)-/.test(f))copyFileSync('local/v15/web/licenses/'+f,out+'/licenses/'+f)
for(const f of ['joints.wasm','motions.bin','motions.json','car.glb','car-binding.json','car-NOTICE.txt','ning.glb','ning-low.glb','ning-varsity.glb','ning-varsity-low.glb','ning-source.json'])copyFileSync('local/v15/rebind/'+f,out+'/'+f)
const fleet='local/v15/rebind/fleet',index=[]
mkdirSync(out+'/fleet',{recursive:true})
for(const file of readdirSync(fleet).sort()){
 if(!file.endsWith('.json'))continue
 const m=JSON.parse(readFileSync(fleet+'/'+file))
 if(m.id+'.json'!==file||!m.wheels||!m.seats||!existsSync(fleet+'/'+m.id+'.glb'))continue
 for(const f of [file,m.id+'.glb'])copyFileSync(fleet+'/'+f,out+'/fleet/'+f)
 index.push(m)
}
if(existsSync(fleet+'/licenses'))cpSync(fleet+'/licenses',out+'/fleet/licenses',{recursive:true})
writeFileSync(out+'/fleet/index.json',JSON.stringify(index))
for(const f of ['traversal.json','traversal-NOTICE.txt'])if(existsSync('local/v15/rebind/'+f))copyFileSync('local/v15/rebind/'+f,out+'/'+f)
await build({entryPoints:['next/src/standalone.ts'],bundle:true,minify:true,format:'esm',target:'es2022',outfile:out+'/main.js',legalComments:'eof'})

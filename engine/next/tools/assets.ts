// SPDX-License-Identifier: MIT
import {compileAtlas,readSpatialAsset} from '../../src/content/compileAtlas'
import {unpack} from '../../src/content/surface'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
const o='local/v15/web/'
const {meta}=compileAtlas('content/campus/atlas.json')
const {data}=unpack(readSpatialAsset(meta.geometry))
for(const d of ['campus','pages','fx','licenses'])mkdirSync(o+d,{recursive:true})
writeFileSync(o+'atlas.json',JSON.stringify(meta))
let pos=0
for(const p of meta.pages){
  writeFileSync(o+'pages/'+p[11]+'.bin', data.slice(pos,pos+p[10]))
  pos+=p[10]
}
for(const f of [meta.contact,...meta.layers!,meta.navigation!,meta.cover!,meta.finishes!])copyFileSync('public/'+f.path,o+f.path)
for(const [i,t] of meta.textures.entries())writeFileSync(o+'labels'+i+'.webp',gunzipSync(readFileSync('public/'+t.path)))
const pack=JSON.parse(readFileSync('content/packs/eastlab.json','utf8'))
writeFileSync(o+'east.json',JSON.stringify(pack.entities.filter((e:any)=>e.body?.mode==='fixed'&&e.body.shape==='box').map((e:any)=>[e.id,...e.p,...e.body.size,e.body.rotation||e.yaw||0])))
copyFileSync('public/models/eastlab.glb.gz',o+'east.bin')
for(const [i,f] of ['LICENSING.md','LICENSE-MIT','art/NOTICE.md','content/campus/LICENSE','content/campus/CREDITS.md','content/campus/LICENSE-MIT','content/campus/Apache-2.0.txt','content/audio/index.json','node_modules/three/LICENSE','node_modules/meshoptimizer/LICENSE.md','content/campus/upstream.json'].entries()){
 copyFileSync(f,o+'licenses/'+i+'-'+f.split('/').pop())
}
console.log('Compiled',meta.source,meta.pages.length,pos)

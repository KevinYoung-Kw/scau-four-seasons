// SPDX-License-Identifier: MIT
// Run from engine/. The offline release contains only the approved digest.
// All rule code, scene art, route data and styles ship in a separate file.
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import {publishLocalCatalog} from '../market.mjs'
import {gzipSync} from 'node:zlib'
import {planeArt} from '../art/gear.mjs'
const target='local/outing/五山突围.wspack'
const plane=Object.fromEntries(Object.keys(planeArt).map(file=>{
  const data=readFileSync('optional/art/'+file)
  return file.endsWith('.glb')?[file+'.gz',gzipSync(data,{level:9}).toString('base64')]:[file,data.toString('base64')]
}))
const lanes=readFileSync('local/outing/lanes.json','utf8')
const skyline=readFileSync('local/outing/skyline.bin.gz','base64')
const {outputFiles,metafile}=await build({
  entryPoints:['optional/breakout/index.ts'],bundle:true,format:'esm',platform:'browser',
  target:['es2022','safari17','chrome118'],charset:'utf8',minify:true,write:false,
  outdir:'local/outing/bundle',metafile:true,legalComments:'inline',
  define:{__OUTING_SKYLINE__:JSON.stringify(skyline),__OUTING_LANES__:lanes,__OUTING_PLANE__:JSON.stringify(plane)}
})
const source=ext=>outputFiles.find(f=>f.path.endsWith(ext)).text
if(Object.keys(metafile.inputs).some(k=>k.includes('node_modules/'))||
   Object.values(metafile.outputs).some(o=>o.imports.length))throw Error('Unexpected external dependency')
publishLocalCatalog([{
  manifest:'optional/breakout/manifest.json',cover:'optional/breakout/cover.svg',
  world:readFileSync('local/outing/world.txt','utf8').trim(),
  module:source('.js'),style:source('.css'),copy:target,
  notice:readFileSync('optional/art/NOTICE.md','utf8').replaceAll('\r\n','\n')
}])

// SPDX-License-Identifier: MIT
// Compile the campus resource loader only for --track. The track consumes
// the same compressed assets, hashes and retry policy as play.html.
import {build} from 'esbuild'
import {mkdir, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'

const [out,three,kind]=process.argv.slice(2)
if(!out||!three||kind&&kind!=='collectionBike')throw Error('试车场需要输出目录、Three.js 目录和有效的车型')
await mkdir(out,{recursive:true})
// Keep the documented headless API importable beside the visual lab. These
// entries share a single vehicle registry and the same fixed-step clock.
const simulation=['vehicle','world','boundary','truss','trial','run']
await build({
  // Workers share fixed-step code with the window. Keep all three entry
  // points side by side so new URL('./runner.mjs', import.meta.url) also
  // works from a subdirectory and when the browser is offline on a LAN.
  entryPoints:['main','runner','painter',...simulation].map(k=>'../game/rides/track/'+k+'.mjs'),
  outdir:out, outExtension:{'.js':'.mjs'},bundle:true,splitting:true,
  // Split at source-module boundaries. A pose worker needs matrices and
  // transforms, never the WebGL renderer, glTF importer or shader library.
  alias:{three:join(three,'src/Three.js'),'three/src':join(three,'src'),'three/addons':join(three,'examples/jsm')},
  minify:true,target:'es2022',format:'esm',platform:'browser',
  banner:{js:'// SPDX-License-Identifier: MIT\n// Wushan physics track. See LICENSE-MIT.txt, THREE-LICENSE.txt and ../NOTICE.txt.'}
})

// A procedural vehicle has no asset path in the campus manifest. Bake its
// visible (unhitched) current rig once, with exactly the pivots and colours
// used by the game. Never import towing simulation into the preview page.
if(kind==='collectionBike'){
  const {collectionBike}=await import('../../src/view/vehicle/collection.ts')
  const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
  // The exporter only needs asynchronous reads of Blobs in binary mode.
  globalThis.FileReader??=class {
    readAsArrayBuffer(blob){
      blob.arrayBuffer().then(result=>{this.result=result;this.onloadend()})
    }
  }
  const raw=await new GLTFExporter().parseAsync(collectionBike(),{binary:true,trs:true,onlyVisible:true})
  await writeFile(join(out,'collectionBike.glb.gz'),gzipSync(new Uint8Array(raw),{level:9}),{flag:'wx'})
}

// SPDX-License-Identifier: MIT
import {siteGzip} from './siteGzip.mjs'
import {gunzipSync} from 'node:zlib'
import {MeshoptSimplifier as simplify} from 'meshoptimizer/simplifier'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {readFileSync} from 'node:fs'

/** Index-only alternate detail. Keep the original vertices, materials,
 * names, pivots and animated hierarchy in the source GLB. */
export async function detail(asset,stand){
  const {attachStand}=await import('../src/view/vehicle.ts')
  const src=readFileSync('public/'+asset.path)
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(src)).buffer,'')
  if(stand)attachStand(scene,stand)
  await simplify.ready
  const nodes=[],tables=[]
  let bytes=0
  scene.traverse(n=>{
    if(!n.isMesh||!n.geometry.index||n.geometry.index.count<4200||!n.name)return
    const g=n.geometry,p=g.getAttribute('position'),color=g.getAttribute('color')
    if(p.count>65535||p.isInterleavedBufferAttribute||!color||p.itemSize!==3)return
    const pos=Float32Array.from(p.array),rgb=new Float32Array(p.count*3)
    for(let i=0;i<p.count;i++){
      rgb[i*3]=color.getX(i);rgb[i*3+1]=color.getY(i);rgb[i*3+2]=color.getZ(i)
    }
    const levels=[]
    const source=Uint32Array.from(g.index.array)
    for(const [target,error] of [[.21,.006],[.075,.016],[.024,.036]]){
      const [out,actual]=simplify.simplifyWithAttributes(source,pos,3,rgb,3,[.22,.2,.18],null,
        Math.trunc(source.length*target/3)*3,error,['Permissive','Prune','ErrorAbsolute'])
      if(out.length<3||out.length>source.length||actual>error+.0001)throw Error('Bad detail for '+n.name)
      const row=Buffer.from(Uint16Array.from(out).buffer)
      levels.push([bytes,row.byteLength,+actual.toFixed(6)]);bytes+=row.byteLength
      tables.push(row)
    }
    nodes.push({name:n.name,indices:g.index.count,vertices:p.count,levels})
  })
  if(new Set(nodes.map(n=>n.name)).size!==nodes.length)throw Error('Ambiguous vehicle part names')
  const header=Buffer.from(JSON.stringify({schema:1,source:asset.sha256,nodes})),size=Buffer.alloc(4)
  size.writeUInt32LE(header.byteLength)
  return siteGzip(Buffer.concat([size,header,...tables]),{level:9})
}

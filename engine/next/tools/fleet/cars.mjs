// SPDX-License-Identifier: MIT
// Static assets retain the license in each corresponding GLB and manifest.
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve,dirname,relative} from 'node:path'
import assert from 'node:assert/strict'
import {flatten} from '../rebind.mjs'
import {survey,encode} from './cars-geometry.mjs'

const engine=fileURLToPath(new URL('../../../',import.meta.url))
const out=resolve(engine,'local/v15/rebind/fleet')
const sha=b=>createHash('sha256').update(b).digest('hex')
const files={cove:'粟米 悠七',wagon:'银灰旅行车',sedan:'银白三厢车',hatch:'岩灰两厢车',fastback:'深蓝溜背车'}
const args=process.argv.slice(2)
for(const key of args)assert(Object.hasOwn(files,key)||key==='--test','unknown option '+key)
const ids=Object.keys(files).filter(id=>args.includes(id))
const format=data=>JSON.stringify(data,null,2).replace(/\[\s*[-.\d]+(?:,\s*[-.\d]+)*\s*\]/g,s=>s.replace(/\s+/g,''))+'\n'
const save=(path,buf)=>{
  const dest=resolve(out,path)
  mkdirSync(dirname(dest),{recursive:true})
  writeFileSync(dest,buf)
}
const read=path=>readFileSync(resolve(engine,path))
const sourceDir='licenses/cars/'
const proof={}
for(const id of ids.length?ids:Object.keys(files)){
  const cove=id==='cove'
  const source='public/models/'+id+'.glb.gz',zip=read(source),raw=gunzipSync(zip)
  const header=JSON.parse(raw.toString('utf8',20,20+raw.readUInt32LE(12)))
  const license=cove?'MIT':'GPL-3.0-only'
  const copyright=cove?'Original Wushan geometry, MIT':'Source meshes GPL-3.0-only'
  assert.equal(header.asset.copyright,copyright)
  const {data,parts}=survey(await flatten(raw),cove)
  const binary=encode(parts,copyright)
  const mount={id,name:files[id],kind:'car',source,sourceSHA256:sha(zip),license,...data,
    details:['Measured from the baked triangle meshes. Wheel, seat and door order FL FR RL RR.',
      'Rear openings cut through the side skin. Wheel spin axis +X. Door angle in radians.',
      'Source and modification notice: licenses/cars/README.md']}
  if(args.includes('--test')){
    const {validate}=await import('./cars-check.mjs')
    const again=survey((await flatten(raw)).reverse(),cove)
    assert.deepEqual(again.data,data)
    assert.equal(sha(encode(again.parts,copyright)),sha(binary))
    proof[id]={hash:sha(binary),...await validate(binary,mount)}
    save(sourceDir+'checks/'+id+'.json',format(proof[id]))
  }
  save(id+'.glb',binary)
  save(id+'.json',format(mount))
  save(sourceDir+'engine/'+source,zip)
  console.log(id,binary.length,sha(binary))
}
if(args.includes('--test'))console.log(format(proof))

// Source delivery is separate from fitting. No authoring script or old
// rig description is imported by the geometry pass.
function sources(){
  const upstream='d6991615be2ba2b407329827e34f15ae2f6de513'
  const path='src/campus/ride69/road/distant67.py'
  // The checked-in compressed meshes above are the actual editable inputs.
  // A full project export can also include the pre-mesh Blender recipe.
  const original=resolve(engine,'..',path)
  const recipe=existsSync(original)?readFileSync(original):undefined
  if(recipe&&sha(recipe)==='55aaf6a11f1911a3ad0b5c80945bd775c3ca06b2f05f922b7855fb5074490638')
    save(sourceDir+'upstream/'+path,recipe)
  save(sourceDir+'LICENSE-GPL-3.0-only.txt',read('art/vehicles/GPL-3.0-only.txt'))
  save(sourceDir+'LICENSE-MIT',read('LICENSE-MIT'))
  const included=new Set()
  function include(file){
    if(included.has(file))return
    included.add(file)
    const buf=read(file)
    save(sourceDir+'engine/'+file,buf)
    if(!file.endsWith('.py'))return
    for(const [,dots,name,items] of buf.toString('utf8').matchAll(/^\s*from\s+(\.+)([\w.]*)\s+import\s+([^\n]+)/gm)){
      const names=items.split(',').map(s=>s.trim().split(' ')[0])
      for(const src of name?[name,...names.map(item=>name+'.'+item)]:names){
        if(!/^[\w.]+$/.test(src))continue
        const local=resolve(engine,dirname(file),'../'.repeat(dots.length-1),src.replaceAll('.','/')+'.py')
        if(local.startsWith(resolve(engine,'scripts')+'/')&&existsSync(local))include(relative(engine,local))
      }
    }
  }
  for(const file of ['LICENSE-MIT','package.json','package-lock.json','art/vehicles/GPL-3.0-only.txt',
    'docs/street-vehicles.md','docs/electric-series.md','next/docs/cars.md','next/tools/rebind.mjs','next/src/fleet/schema.ts',
    'next/tools/fleet/cars.mjs','next/tools/fleet/cars-geometry.mjs','next/tools/fleet/cars-check.mjs',
    'scripts/inspection/street_templates.py','scripts/inspection/street_rig.py',
    'scripts/inspection/series/clearance.py','scripts/inspection/series/__main__.py'])include(file)
  const notice=[
    '# Passenger vehicle meshes and editable sources','',
    'Modified 2026-12-26. Project KevinYoung-Kw/scau-four-seasons, engine base 85d014351d53dea1a240a956aa665e10528a3f5e.',
    'wagon, sedan, hatch, fastback and their modified meshes are GPL-3.0-only.',
    'The editable inputs are engine/public/models/{wagon,sedan,hatch,fastback}.glb.gz.',
    'Original Blender recipe used by street_templates.py (also bundled under upstream/ in full exports):',
    'https://github.com/KevinYoung-Kw/scau-four-seasons/blob/'+upstream+'/'+path,
    'cove is original Wushan artwork under MIT. The geometry processing tools are MIT.',
    'See LICENSE-GPL-3.0-only.txt and LICENSE-MIT. Source mesh licences remain independent of the tool licence.','',
    'Changes include world-space flattening, resampling of glass and paint materials, new hinges and grip points,',
    'split rear doors along the original gasket and glazing, and new inner return surfaces. No source pivots are used.','',
    'For a geometry rebuild use the included engine/ directory. Run npm ci and node next/tools/fleet/cars.mjs --test.',
    'When only a subset of source meshes is present, pass their IDs to the command.',
    'To author meshes from scratch, see engine/docs/street-vehicles.md. Set UPSTREAM to a source checkout',
    'of the revision linked above. The bundled compressed meshes suffice to repeat this conversion.',
    'The matching MIT SUV procedure is in engine/docs/electric-series.md.',''
  ].join('\n')
  save(sourceDir+'README.md',notice)
}
sources()

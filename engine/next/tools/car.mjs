// SPDX-License-Identifier: MIT
// Run node next/tools/car.mjs --test for an isolated export and articulation check.
// Pass --refresh only when intentionally updating the measured TypeScript manifest.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { flatten, survey, pack } from './rebind.mjs'

const engine=fileURLToPath(new URL('../../',import.meta.url))
const out=resolve(engine,'local/v15/rebind')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const source='public/models/so7.glb.gz', zip=readFileSync(resolve(engine,source))
const input=gunzipSync(zip)
const header=JSON.parse(input.toString('utf8',20,20+input.readUInt32LE(12)))
assert.equal(header.asset.copyright,'Original Wushan geometry, MIT')
const flat=await flatten(input)
const {data,parts}=survey(flat), binary=pack(parts)
const sha=hash(binary), manifest={source,sourceSHA256:hash(zip),shellSHA256:sha,...data}
const licence=[
  '粟米 So七 · Original Wushan geometry, MIT',
  'KevinYoung-Kw/scau-four-seasons @85d01435 / engine',
  source+' (SHA-256 '+hash(zip)+')',
  'car.glb · static world-space mesh (SHA-256 '+sha+')',
  'Rebuilt from geometry, normals and linear vertex colours. No inherited pivots or rig.',
  'Rear quarter panels cut along the original seams, with new door reveals and inner lining.',
  'Details and access points · car-binding.json',
  'Software references only, no reused code or assets:',
  'OpenRW (GPL-3.0-or-later) · local door hinge',
  'https://github.com/rwengine/openrw/blob/master/rwengine/src/objects/VehicleObject.cpp#L843-L880',
  'SuperTuxKart (GPL-3.0-or-later) · independent visual wheel update',
  'https://github.com/supertuxkart/stk-code/blob/master/src/karts/kart_model.cpp#L1193-L1240',
  '',readFileSync(resolve(engine,'LICENSE-MIT'),'utf8')
].join('\n')
const output=JSON.stringify(manifest,null,2).replace(/\[\s*[-.\d]+(?:,\s*[-.\d]+)*\s*\]/g,s=>s.replace(/\s+/g,''))+'\n'
const sourceFile=resolve(engine,'next/src/hardpoints.ts')
const ts='// SPDX-License-Identifier: MIT\n// Generated solely from static mesh measurements: node next/tools/car.mjs --refresh\nexport const rig = '+output.trimEnd()+' as const\n'
if(process.argv.includes('--refresh'))writeFileSync(sourceFile,ts)
else assert.equal(readFileSync(sourceFile,'utf8'),ts,'Stale hardpoints.ts. Review geometry before using --refresh.')
mkdirSync(out,{recursive:true})
for(const [file,bytes] of [['car.glb',binary],['car-binding.json',output],['car-NOTICE.txt',licence]])
  writeFileSync(resolve(out,file),bytes)
console.log('Static mesh',binary.length,sha)
if(process.argv.includes('--test')){
  const again=survey(flat.slice().reverse())
  assert.deepEqual(again.data,data)
  assert.equal(hash(pack(again.parts)),sha)
  const {validate}=await import('./car-check.mjs')
  const report=await validate(binary,data,parts)
  writeFileSync(resolve(out,'car-check.json'),JSON.stringify({shellSHA256:sha,orderIndependent:true,...report},null,2)+'\n')
  console.log(report)
}

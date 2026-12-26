// SPDX-License-Identifier: MIT
// From engine/ after npm ci: node next/tools/foley.mjs [--verify]
// Keep source bytes, including the original WAV headers, unchanged.
// Never clear an existing output directory or remove other projects' files.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {tsImport} from 'tsx/esm/api'

const source=new URL('../../content/audio/',import.meta.url)
const target=new URL('../../local/v15/web/fx/',import.meta.url)
const credits=new URL('../licenses/',target)
const {foleyPCM}=await tsImport('../src/foley.ts',import.meta.url)
const manifest=readFileSync(new URL('index.json',source))
const info=JSON.parse(manifest)
const metadata=new Map(info.clips.map(row=>[row.id,row]))
const sha=b=>createHash('sha256').update(b).digest('hex')
assert(foleyPCM.length&&new Set(foleyPCM).size===foleyPCM.length,'Missing or duplicate PCM name')
assert(process.argv.slice(2).every(arg=>arg==='--verify'),'Supported option: --verify')
const verify=process.argv.includes('--verify')
// Validate the entire input set before touching any generated assets.
const clips=foleyPCM.map(id=>{
  assert(/^[a-z]+-\d+$/.test(id),'Invalid audio id '+id)
  const meta=metadata.get(id)
  assert(meta&&info.takes[meta.source],'Missing attribution for '+id)
  const name=id+'.wav'
  const wav=readFileSync(new URL(name,source))
  assert.equal(sha(wav),meta.sha256,'Source SHA-256 mismatch for '+name)
  assert.equal(wav.toString('ascii',0,4),'RIFF',name)
  assert.equal(wav.toString('ascii',8,12),'WAVE',name)
  assert.equal(wav.readUInt16LE(20),1,'Expected linear PCM '+name)
  assert.equal(wav.readUInt16LE(22),1,'Expected mono '+name)
  assert.equal(wav.readUInt32LE(24),info.rate,name)
  assert.equal(wav.readUInt16LE(34),16,'Expected 16-bit PCM '+name)
  assert.equal(wav.length,44+meta.frames*2,name)
  return [new URL(name,target),wav]
})
if(!verify)for(const dir of [target,credits])mkdirSync(dir,{recursive:true})
for(const [dest,bytes] of [...clips,[new URL('7-index.json',credits),manifest]]){
  if(!verify)writeFileSync(dest,bytes)
  assert.equal(sha(readFileSync(dest)),sha(bytes),'Export changed '+dest.pathname)
}
console.log(verify?'Verified':'Prepared',clips.length,'PCM files,',
  clips.reduce((sum,[,b])=>sum+b.length,0),'bytes in',fileURLToPath(target))

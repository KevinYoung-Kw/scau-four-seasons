// SPDX-License-Identifier: MIT
import {launch} from '../chrome.mjs'
import {build} from 'esbuild'
import {dirname,resolve} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const out=resolve(process.argv[2]||'local/ripple/cabinet.glb')
const js=await build({bundle:true,platform:'browser',entryPoints:['scripts/art/ripple-model.mjs'],write:false})
const browser=await launch()
try{
  const page=await browser.newPage()
  await page.addScriptTag({content:js.outputFiles[0].text})
  const atlas='data:image/webp;base64,'+readFileSync('art/ripple/jackets.webp','base64')
  const {min,max,data,factor,expected}=await page.evaluate(image=>globalThis.exportRipple(image),atlas)
  console.log({min,max})
  const bytes=Buffer.from(data,'base64')
  const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  assert.equal(doc.nodes.filter(n=>n.name?.includes('.Pad.')).length,16)
  assert.equal(doc.nodes.filter(n=>n.name?.endsWith('.Screen')).length,2)
  assert(doc.images.length>0&&doc.images.every(i=>!i.uri&&Number.isInteger(i.bufferView)))
  assert.equal(doc.buffers.length,1)
  assert(!doc.buffers[0].uri)
  assert(Math.abs(min[1])<.003)
  assert(factor>0&&expected.length===3)
  for(const [i,size] of expected.entries())assert(Math.abs(max[i]-min[i]-size)<.005*factor)
  mkdirSync(dirname(out),{recursive:true})
  writeFileSync(out,bytes,{flag:'wx'})
  console.log(JSON.stringify({bytes:bytes.length,min,max,factor,expected,images:doc.images.length,objects:doc.nodes.length}))
}finally{await browser.close()}

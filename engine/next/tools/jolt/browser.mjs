// SPDX-License-Identifier: MIT
// Run node next/tools/jolt/browser.mjs from engine/. No game server required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const wasm=readFileSync('local/v15/rebind/joints.wasm')
const js=await build({
  stdin:{contents:`
    import {Quaternion,Vector3} from 'three'
    import {initJoints,limit} from './next/src/jolt'
    window.probe=async()=>{
      const q=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),1.2)
      const pending=limit(q,-.3,.52,.8,.2)
      await Promise.all([initJoints(),initJoints()])
      const after=limit(q,-.3,.52,.8,.2)
      return {pending,after,x:q.x,w:q.w}
    }
  `,resolveDir:process.cwd()},write:false,bundle:true,format:'esm'
})
let requests=0
const host=createServer((req,res)=>{
  if(req.url==='/worlds/campus/?movement=1'){
    res.setHeader('Content-Type','text/html')
    res.end('<!doctype html><script type="module" src="./probe.js"></script>')
  }else if(req.url==='/worlds/campus/probe.js'){
    res.setHeader('Content-Type','application/javascript')
    res.end(js.outputFiles[0].contents)
  }else if(req.url==='/worlds/campus/joints.wasm'){
    requests++
    res.setHeader('Content-Type','application/octet-stream')
    res.end(wasm)
  }else res.writeHead(404).end()
})
host.listen(0,'127.0.0.1')
await once(host,'listening')
let browser
try{
  browser=await chromium.launch({channel:'chrome',headless:true})
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+host.address().port+'/worlds/campus/?movement=1')
  const check=await page.evaluate(()=>window.probe())
  assert.equal(requests,1)
  assert.equal(check.pending,0)
  assert.equal(check.after,2)
  assert(Math.abs(check.x-Math.sin(.26))<1e-6)
  assert(Math.abs(check.w-Math.cos(.26))<1e-6)
  console.log(browser.version(),{requests,...check})
}finally{
  await browser?.close()
  host.close()
}

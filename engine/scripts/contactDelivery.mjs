// SPDX-License-Identifier: MIT
// Add only independent, optional delivery representations. In particular,
// the authored atlas, FileRefs and canonical gzip are never rewritten.
import {build} from 'esbuild'
import {siteGzip} from './siteGzip.mjs'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export async function contactDelivery(manifest,emit,out,hash){
  const {encodeContactWire,decodeContactWire,maxContactWireBytes,contactWireStream,streamContactWire}=await import('../src/content/contactWire.ts')
  const options={maxOutputLength:maxContactWireBytes}
  const candidates=new Set()
  for(const {surface} of Object.values(manifest.maps)){
    if(surface)for(const path of [surface.contact,...(surface.layers??[])])candidates.add(path)
  }
  const transfer={}
  for(const path of candidates){
    const ref=manifest.files[path]
    if(ref.bytes<1024*1024)continue
    const data=readFileSync(join(out,path))
    if(data.length!==ref.bytes||hash(data)!==ref.sha256)throw Error('Changed contact input '+path)
    let raw,wire
    try{
      raw=gunzipSync(data,options)
      wire=encodeContactWire(raw)
    }catch{
      console.log('Contact uses original representation',path)
      continue
    }
    const archive=siteGzip(wire,{level:8})
    if(archive.length>8*1024*1024||archive.length>ref.bytes*.9)continue
    const decoded=decodeContactWire(gunzipSync(archive,options),raw.length)
    // A future layout may pass the unbounded reference decoder but not
    // fit the worker's scratch window. Never advertise that representation.
    let streamed
    try{streamed=await streamContactWire(contactWireStream(archive),wire.length,raw.length)}
    catch{console.log('Contact uses original representation',path);continue}
    if(!raw.equals(decoded)||!raw.equals(streamed))throw Error('Inexact contact representation '+path)
    const name='campus/wct.'+hash(archive).slice(0,16)+'.gz'
    manifest.files[name]=emit(name,archive)
    transfer[path]={path:name,source:ref.sha256,expanded:wire.length,raw:{bytes:raw.length,sha256:hash(raw)}}
    console.log('Verified contact transport',path,ref.bytes,archive.length)
  }
  if(!Object.keys(transfer).length)return ''
  manifest.transfer=transfer
  return (await build({entryPoints:['src/app/contact.worker.ts'],write:false,minify:true,bundle:true,
    target:['es2022','safari17','chrome118'],format:'iife',platform:'browser'})).outputFiles[0].text
}

/** Preload exactly one representation. Check that workers can actually run,
 * even under a restrictive worker-src. This code is embedded in the web head
 * at build time; the standalone never opens a Worker. */
function anticipate(files){
  window.__wushanContacts=new Promise(resolve=>{
    let worker,url,done=false
    const select=ok=>{
      if(done)return
      done=true
      clearTimeout(timer)
      worker?.terminate()
      if(url)URL.revokeObjectURL(url)
      resolve(ok)
      for(const pair of files){
        const link=document.createElement('link')
        link.rel='preload'
        link.as='fetch'
        link.crossOrigin='anonymous'
        link.href='./'+pair[ok?1:0]
        document.head.append(link)
      }
    }
    const timer=setTimeout(()=>select(false),1500)
    try{
      if(typeof Worker==='undefined'||typeof DecompressionStream==='undefined')return select(false)
      url=URL.createObjectURL(new Blob(['postMessage(typeof DecompressionStream==="function")'],{type:'text/javascript'}))
      worker=new Worker(url,{name:'wushan-contact'})
      worker.onmessage=e=>select(e.data===true)
      worker.onerror=e=>{e.preventDefault();select(false)}
    }catch{select(false)}
  })
}

export function wireHints(hints,manifest){
  if(!manifest.transfer)return ''
  const pairs=[...hints].filter(p=>manifest.transfer[p]).map(p=>[p,manifest.transfer[p].path])
  for(const pair of pairs){
    if(pair.some(p=>!/^[A-Za-z0-9._/-]+$/.test(p)||p.includes('..')||!Object.hasOwn(manifest.files,p)))throw Error('Unexpected contact preload')
  }
  return '<script>('+anticipate.toString()+')('+JSON.stringify(pairs)+')</script>'
}

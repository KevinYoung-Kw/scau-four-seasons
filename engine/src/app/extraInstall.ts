// SPDX-License-Identifier: MIT
import {approvedExtras} from './knownExtras'
import type {Extension,ExtraHost} from './extraApi'
import {appFile,catalogFile,catalogLimit,compatible,coverFile,marketPath,packageFormat,readCatalog,
  sizeLimit,validInfo,type AppInfo,type PackageInfo,type Registry} from './marketSpec'

export const legacyKey='wushan.local.extensions.1'
type Source={format:string;info:PackageInfo;module:string;style:string;notice:string}
export type Progress=(loaded:number)=>void

const utf8=new TextDecoder('utf-8',{fatal:true})
async function fingerprint(bytes:ArrayBuffer){
  if(!globalThis.crypto?.subtle)throw Error('请使用 HTTPS、本机地址或离线版')
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
}

// Count decoded bytes, including for chunked and HTTP-gzip responses.
export async function limitedBytes(response:Response,limit:number,progress?:Progress,signal?:AbortSignal){
  if(!response.ok||!response.body)throw Error('下载失败 · HTTP '+response.status)
  const reader=response.body.getReader(),parts:Uint8Array[]=[]
  let size=0,complete=false
  try{
    if(!response.headers.has('Content-Encoding')&&Number(response.headers.get('Content-Length'))>limit)
      throw Error('文件超过大小限制')
    while(true){
      signal?.throwIfAborted()
      const {done,value}=await reader.read()
      if(done)break
      size+=value.length
      if(size>limit)throw Error('文件超过大小限制')
      parts.push(value)
      progress?.(size)
    }
    complete=true
  }finally{
    if(!complete)await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
  const bytes=new Uint8Array(size)
  let at=0
  for(const part of parts){bytes.set(part,at);at+=part.length}
  return bytes.buffer
}

async function request(file:string,limit:number,signal:AbortSignal,progress?:Progress){
  if(!/^https?:$/.test(location.protocol))throw Error('离线版请从文件安装')
  const url=new URL(marketPath+file,location.href)
  const response=await fetch(url,{signal,credentials:'omit',mode:'same-origin',cache:'no-store',
    redirect:'error',referrerPolicy:'no-referrer'})
  return limitedBytes(response,limit,progress,signal)
}
export async function directory(signal:AbortSignal){
  const data=await request(catalogFile,catalogLimit,signal)
  let json:unknown
  try{json=JSON.parse(utf8.decode(data))}catch{throw Error('无法读取市场目录，请稍后重试')}
  const apps=readCatalog(json)
  for(const item of apps){
    // Pin the display name, download size and cover too. A server-side
    // entry cannot disguise an approved module as a different app.
    const pin=approvedExtras[item.hash]
    if(pin&&pin.listing!==await fingerprint(new TextEncoder().encode(JSON.stringify(item)).buffer))
      throw Error('目录与当前版本不一致，请刷新重试')
  }
  return apps
}
export async function loadCover(item:AppInfo,signal:AbortSignal){
  if(!item.cover)return ''
  const bytes=await request(coverFile(item),65536,signal)
  if(await fingerprint(bytes)!==item.cover)return ''
  // SVG is displayed only in an image context, never inserted as markup.
  return 'data:image/svg+xml;base64,'+btoa(Array.from(new Uint8Array(bytes),n=>String.fromCharCode(n)).join(''))
}
export async function identifyExtra(bytes:ArrayBuffer,world:string,registry:Registry=approvedExtras,expected?:AppInfo){
  if(!bytes.byteLength||bytes.byteLength>sizeLimit)throw Error('文件过大或为空')
  const hash=await fingerprint(bytes)
  if(expected&&expected.hash!==hash)throw Error('下载内容校验失败，请重试')
  if(!Object.hasOwn(registry,hash))throw Error('文件不完整或与当前基础版不匹配，请安装同版玩法包')
  const data=JSON.parse(utf8.decode(bytes)) as Source
  if(data?.format!==packageFormat||!validInfo(data.info)||!data.module||typeof data.module!=='string'||
    typeof data.style!=='string'||typeof data.notice!=='string')throw Error('玩法包格式不正确')
  const item:AppInfo={...data.info,hash,bytes:bytes.byteLength}
  if(!compatible(item,world,registry))throw Error('地图或引擎版本不匹配，请更新校园')
  if(expected&&(expected.id!==item.id||expected.version!==item.version||expected.bytes!==item.bytes))
    throw Error('安装记录不匹配，请重新安装')
  return {item,data}
}
export async function download(item:AppInfo,world:string,signal:AbortSignal,progress:Progress){
  if(!compatible(item,world,approvedExtras))throw Error('请先更新基础版')
  const bytes=await request(appFile(item),item.bytes,signal,progress)
  if(bytes.byteLength!==item.bytes)throw Error('下载不完整，请重试')
  return bytes
}

// This is a first-party extension. The server, the save and the local
// database cannot authorize code. Check the actual bytes on every launch.
export async function mountExtra(bytes:ArrayBuffer,host:ExtraHost,expected:AppInfo){
  const {data,item}=await identifyExtra(bytes,host.world.def.version,approvedExtras,expected)
  const url=URL.createObjectURL(new Blob([data.module],{type:'text/javascript'}))
  const sheet=document.createElement('style')
  sheet.textContent=data.style
  try{
    const module=await import(/* @vite-ignore */url) as {activate:(h:ExtraHost)=>Extension}
    const session=module.activate(host)
    document.head.append(sheet)
    return {session,item,unmount(){try{session.dispose()}finally{sheet.remove()}}}
  }finally{URL.revokeObjectURL(url)}
}

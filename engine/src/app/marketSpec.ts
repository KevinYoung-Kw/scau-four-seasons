// SPDX-License-Identifier: MIT
// Shared by browser, packer and the file server. Paths are derived here,
// never read from a catalog entry, query string or campus save.
export const marketPath='market/v1/'
export const catalogFile='catalog.json'
export const packageFormat='wushan.activity.1'
export const catalogFormat='wushan.market.1'
export const catalogLimit=96*1024, sizeLimit=64*1024*1024, maxApps=32

export interface Build {
  id:string
  version:string
  world:string
  bytes:number
}
export interface AppInfo extends Build {
  name:string
  title:string
  summary:string
  features:string[]
  controls:string
  hash:string
  cover?:string
}
export type Registry=Readonly<Record<string,Build&{listing:string}>>
export type PackageInfo=Omit<AppInfo,'hash'|'bytes'|'cover'>
export const appFile=(item:AppInfo)=>item.id+'.'+item.hash+'.wspack'
export const coverFile=(item:AppInfo)=>item.id+'.'+item.cover+'.svg'
export const validAppId=(s:unknown):s is string=>typeof s==='string'&&s.length<=64&&/^[a-z][a-z0-9-]*(?:[.][a-z][a-z0-9-]*)+$/.test(s)
const digest=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const line=(s:unknown,max:number):s is string=>typeof s==='string'&&s.length>0&&s.length<=max&&s.trim()===s&&!/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)
export function validInfo(info:PackageInfo){
  return !!info&&validAppId(info.id)&&digest(info.world)&&line(info.version,24)&&
    /^(0|[1-9]\d{0,5})[.](0|[1-9]\d{0,5})[.](0|[1-9]\d{0,5})$/.test(info.version)&&
    line(info.name,12)&&line(info.title,50)&&line(info.summary,112)&&line(info.controls,22)&&
    Array.isArray(info.features)&&info.features.length<=3&&info.features.every(s=>line(s,16))
}
export function validApp(item:AppInfo){
  return validInfo(item)&&digest(item.hash)&&Number.isSafeInteger(item.bytes)&&item.bytes>0&&
    item.bytes<=sizeLimit&&(item.cover===undefined||digest(item.cover))
}
export function compatible(item:Build&{hash:string},world:string,registry:Registry){
  if(!Object.hasOwn(registry,item.hash))return false
  const build=registry[item.hash]
  return item.world===world&&build.world===world&&build.id===item.id&&build.version===item.version&&build.bytes===item.bytes
}
const fields=new Set(['id','version','name','title','summary','features','controls','world','hash','bytes','cover'])
export function readCatalog(data:unknown):AppInfo[]{
  const c=data as {format?:unknown;apps?:AppInfo[]}
  if(c?.format!==catalogFormat||!Array.isArray(c.apps)||c.apps.length>maxApps||
    Object.keys(c).some(key=>key!=='format'&&key!=='apps')||
    c.apps.some(item=>!validApp(item)||Object.keys(item).some(key=>!fields.has(key)))||new Set(c.apps.map(item=>item.id)).size!==c.apps.length)
    throw Error('市场目录格式不正确，请稍后重试')
  return c.apps
}
export function compareVersions(a:string,b:string){
  const v=b.split('.').map(Number)
  return a.split('.').map((s,i)=>Number(s)-v[i]).find(n=>n!==0)??0
}
export function sizeText(n:number){
  return n<1048576?Math.ceil(n/1024)+' KiB':(n/1048576).toFixed(2)+' MiB'
}

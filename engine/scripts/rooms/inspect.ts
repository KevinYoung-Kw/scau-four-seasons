// SPDX-License-Identifier: MIT
// No web fetches, imports from the input files, storage, installs or code execution.
import {openSync,readSync,closeSync,constants,fstatSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {activityLimit,inspectActivity,type Approval} from './rules'
import {validRules,isDigest,difference,packHint,type Rules} from '../../src/online/packs'

function read(path:string,max:number){
  if(!lstatSync(path).isFile())throw Error('请选择普通文件')
  const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
  try {
    const stat=fstatSync(fd)
    if(!stat.isFile()||stat.size<1||stat.size>max)throw Error('文件大小不符合限制')
    const data=Buffer.alloc(stat.size)
    for(let done=0;done<data.length;){
      const n=readSync(fd,data,done,data.length-done,null)
      if(!n)throw Error('读取时文件发生变化')
      done+=n
    }
    if(fstatSync(fd).size!==stat.size)throw Error('读取时文件发生变化')
    return data
  }finally{closeSync(fd)}
}
const text=(file:string,max:number)=>new TextDecoder('utf-8',{fatal:true}).decode(read(file,max))

export function readPins(path:string):Record<string,Approval>{
  const content=text(path,128*1024).trim()
  // #54 emits a TypeScript constant followed by JSON. Parse only the data.
  const tag='export const approvedExtras:Registry='
  const literal=content.startsWith('{')?content:content.split('\n'+tag)[1]
  if(literal===undefined||content.split(tag).length>2)throw Error('无法读取构建认可表')
  const pins=JSON.parse(literal)
  if(!pins||Array.isArray(pins)||typeof pins!=='object'||Object.keys(pins).length>32||
    !Object.keys(pins).every(isDigest))throw Error('构建认可表格式不符')
  return pins
}

export function readRelease(file:string):{world:string,protocol:number|null,mods:Rules}{
  const html=text(file,8*1024*1024)
  const matches=[...html.matchAll(/<script type="application\/json" id="wushan-build">([^<]+)<\/script>/g)]
  if(matches.length!==1)throw Error('需要网页版 play.html')
  const record=JSON.parse(matches[0][1])
  const map=record?.maps?.campus
  const mods=map?.mods===undefined?[]:map.mods
  if(record?.schema!==1||!isDigest(map?.version)||!validRules(mods))throw Error('校园联机清单无效')
  return {world:map.version,protocol:Number.isSafeInteger(map.roomProtocol)?map.roomProtocol:null,mods}
}

export function inspectLocal(args:string[]){
  if(args.length===4&&args[0]==='--activity'){
    const [,pack,pins,world]=args
    const activity=inspectActivity(read(pack,activityLimit),world,readPins(pins))
    return {activity,shared:false}
  }
  if(args.length===1||args.length===2){
    const host=readRelease(args[0])
    if(args.length===1)return host
    const peer=readRelease(args[1])
    if(host.protocol!==2||peer.protocol!==2)return {compatible:false,code:'version',hint:'无法确认双方均使用第 2 版联机协议，请更新游戏包。'}
    const diff=difference(host.mods,peer.mods)
    if(diff)return {compatible:false,...diff,hint:packHint(diff.code,diff.pack)}
    if(host.world!==peer.world)return {compatible:false,code:'world',hint:'地图或规则版本不同，请使用同一版本。'}
    return {compatible:true,protocol:host.protocol,world:host.world,mods:host.mods}
  }
  throw Error('用法 npm run rooms:check -- 房主/play.html [同伴/play.html] 或 --activity 文件.wspack 认可表 校园版本')
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const value=inspectLocal(process.argv.slice(2))
    console.log(JSON.stringify(value,null,2))
    if('compatible' in value&&!value.compatible)process.exitCode=2
  }catch(e){
    // Malformed JSON diagnostics can contain a fragment of an input module.
    console.error(e instanceof SyntaxError?'清单 JSON 无效':e instanceof Error?e.message:'读取失败')
    process.exitCode=1
  }
}

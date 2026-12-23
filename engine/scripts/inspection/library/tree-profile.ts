// SPDX-License-Identifier: MIT
// Re-index the same signed authoring objects after a Blender re-export.
// Changes are written to a new candidate file for review, never to the source.
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import profiles from '../../../src/view/botany/treeProfiles.json'
import {hash} from '../../../src/content/compiler'

type Profile=typeof profiles.authored[number]
type Piece={node:string;firstFace:number;faces:number}
type Page={glbSHA256:string;objects:{name:string;draw?:Piece[]}[]}

export function regionsFor(p:Profile,page:Page,sha:string){
  if(!sha||page.glbSHA256!==sha)throw Error(p.asset+': authoring and GLB out of sync')
  const assigned=new Map<string,number>()
  for(const [label,index] of [[p.stem,1],[p.frond,2]] as const){
    if(!label.length)throw Error(p.asset+': empty selection')
    for(const name of label){
      if(!name||assigned.has(name))throw Error('duplicate tree object '+name)
      assigned.set(name,index)
    }
  }
  const pending=new Set(assigned.keys())
  const rows:number[][]=[]
  for(const item of page.objects){
    const code=assigned.get(item.name)
    if(!code)continue
    if(!item.draw?.length)throw Error('missing draw '+item.name)
    pending.delete(item.name)
    for(const {node,firstFace,faces} of item.draw){
      if(node!==p.node||!Number.isSafeInteger(firstFace)||firstFace<0||!Number.isSafeInteger(faces)||faces<1)
        throw Error('wrong face range '+item.name)
      rows.push([firstFace,faces,code])
    }
  }
  if(pending.size)throw Error('missing tree parts '+[...pending].join(', '))
  const result:number[][]=[]
  for(const row of rows.sort((a,b)=>a[0]-b[0])){
    const last=result.at(-1)
    if(last&&last[0]+last[1]>row[0])throw Error('overlapping faces '+p.node)
    if(last&&last[2]===row[2]&&last[0]+last[1]===row[0])last[1]+=row[1]
    else result.push(row)
  }
  return result
}

export function indexProfile(p:Profile){
  const sha256=hash(readFileSync('public/models/'+p.asset+'.glb.gz'))
  const page:Page=JSON.parse(gunzipSync(readFileSync('content/authoring/'+p.page+'.json.gz'),
    {maxOutputLength:128*1024*1024}).toString())
  const faces=regionsFor(p,page,sha256)
  return {...p,sha256,faces}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [key,file]=process.argv.slice(2)
  const check=key==='--check'
  if(check&&file||!check&&(!key||!file))throw Error('tree-profile.ts --check | <asset> <new profile.json>')
  const selected=profiles.authored.filter(p=>check||p.asset===key)
  if(!selected.length)throw Error('tree-profile not registered: '+key)
  const candidates=selected.map(p=>{
    const next=indexProfile(p)
    if(check&&!isDeepStrictEqual(next,p))throw Error('stale tree finish '+p.asset)
    const sums=[0,0,0]
    for(const [,faces,code]of next.faces)sums[code]+=faces
    console.log(p.asset,p.node,next.sha256,sums[1],'stem faces',sums[2],'frond faces')
    return next
  })
  if(!check)writeFileSync(file,JSON.stringify(candidates,null,2)+'\n',{flag:'wx'})
}

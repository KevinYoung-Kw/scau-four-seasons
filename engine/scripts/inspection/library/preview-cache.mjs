// SPDX-License-Identifier: MIT
// Small data-only index. A different model OR renderer must always get a new job.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'

const hash=b=>createHash('sha256').update(b).digest('hex')
const key=/^[0-9a-f]{64}$/
const prefix='data:image/webp;base64,'
const validSize=v=>v===undefined||(Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))

export function previewEntry(photo){
  if(!photo.image.startsWith(prefix)||!validSize(photo.metres))throw Error('Invalid preview entry')
  return {id:photo.id,sha256:hash(Buffer.from(photo.image.slice(prefix.length),'base64')),metres:photo.metres}
}

export function previousPreviews(web){
  const miss=()=>undefined
  if(!web)return miss
  try{
    const dir=join(realpathSync(resolve(web)),'preview')
    const read=(file,max)=>{
      const path=join(dir,file)
      const stat=lstatSync(path)
      if(!stat.isFile()||stat.size>max||realpathSync(path)!==path)throw Error('Unexpected preview file')
      return readFileSync(path)
    }
    const index=JSON.parse(read('inputs.json',4*1024*1024))
    if(index?.schema!==1||!index.items||Array.isArray(index.items))throw Error('Invalid preview index')
    return (input,id)=>{
      if(!key.test(input)||!Object.hasOwn(index.items,input))return
      try{
        const item=index.items[input]
        if(item.id!==id||typeof item.sha256!=='string'||!key.test(item.sha256)||!validSize(item.metres))return
        const bytes=read(item.sha256.slice(0,24)+'.webp',16*1024*1024)
        if(hash(bytes)!==item.sha256||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP')return
        return {id,image:prefix+bytes.toString('base64'),metres:item.metres}
      }catch{return undefined}
    }
  }catch{
    console.warn('No usable published preview index, rendering missing samples locally')
    return miss
  }
}

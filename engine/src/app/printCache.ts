// SPDX-License-Identifier: MIT
// A single lossless name-free print, scoped to this browser. A new accepted
// sitting replaces it. Missing or disabled storage falls back to the saved rig.
const name='wushan.student.print.1'
type Record={key:string,png:Blob}
function entry(value?:Record){
  return new Promise<Record|undefined>((resolve,reject)=>{
    const open=indexedDB.open(name,1)
    open.onupgradeneeded=()=>open.result.createObjectStore('last')
    open.onerror=open.onblocked=()=>reject(Error('Photo storage unavailable'))
    open.onsuccess=()=>{
      const db=open.result
      try{
        const tx=db.transaction('last',value?'readwrite':'readonly')
        const store=tx.objectStore('last')
        const request=value?store.put(value,0):store.get(0)
        tx.oncomplete=()=>resolve(value?undefined:request.result)
        tx.onabort=()=>reject(Error('Photo storage interrupted'))
      }catch(e){reject(e)}finally{db.close()}
    }
  })
}
let version=0
export function savePrint(key:string,paper:ImageData){
  const take=++version
  try{
    const c=document.createElement('canvas')
    c.width=paper.width;c.height=paper.height
    c.getContext('2d')!.putImageData(paper,0,0)
    c.toBlob(png=>{
      if(png&&take===version)void entry({key,png}).catch(()=>{})
    },'image/png')
  }catch{/* Storage is optional, including file: and private browsing. */}
}
export async function loadPrint(key:string){
  try{
    const record=await entry()
    if(record?.key!==key||!(record.png instanceof Blob)||record.png.type!=='image/png')return
    const image=await createImageBitmap(record.png)
    try{
      if(image.width!==864||image.height!==1140)return
      const c=document.createElement('canvas')
      c.width=image.width;c.height=image.height
      const ctx=c.getContext('2d',{willReadFrequently:true})!
      ctx.drawImage(image,0,0)
      return ctx.getImageData(0,0,c.width,c.height)
    }finally{image.close()}
  }catch{/* A saved portrait can always be photographed again. */}
}

// SPDX-License-Identifier: MIT
import {validApp,type AppInfo} from './marketSpec'

// The home screen reads only the small list. Installation changes the
// index and the payload in a single transaction, including on upgrades.
const index='apps',content='packages'
function open(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const connection=indexedDB.open('wushan.market.1',1)
    connection.onupgradeneeded=()=>{
      const db=connection.result
      db.createObjectStore(index,{keyPath:'id'})
      db.createObjectStore(content)
    }
    connection.onerror=()=>reject(connection.error)
    connection.onsuccess=()=>resolve(connection.result)
  })
}
export interface Library {
  list():Promise<AppInfo[]>
  read(item:AppInfo):Promise<ArrayBuffer>
  change(item:AppInfo,expected:string|undefined,data?:ArrayBuffer):Promise<void>
}
const changed='安装记录已在其他窗口更新，请重新操作'
export const library:Library={
  async list(){
    const db=await open()
    try{
      return await new Promise<AppInfo[]>((resolve,reject)=>{
        const request=db.transaction(index).objectStore(index).getAll()
        request.onsuccess=()=>resolve(request.result.filter(validApp))
        request.onerror=()=>reject(request.error)
      })
    }finally{db.close()}
  },
  async read(item){
    const db=await open()
    try{
      return await new Promise<ArrayBuffer>((resolve,reject)=>{
        const tx=db.transaction([index,content])
        const info=tx.objectStore(index).get(item.id)
        const blob=tx.objectStore(content).get(item.id)
        tx.oncomplete=()=>{
          if(info.result?.hash!==item.hash){reject(Error(changed));return}
          if(!(blob.result instanceof ArrayBuffer)||blob.result.byteLength!==item.bytes){
            reject(Error('本地文件不完整，请在应用市场重新安装'));return
          }
          resolve(blob.result)
        }
        tx.onabort=()=>reject(tx.error??Error('无法读取本地文件'))
      })
    }finally{db.close()}
  },
  async change(item,expected,data){
    const db=await open()
    try{
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction([index,content],'readwrite')
        const apps=tx.objectStore(index),blobs=tx.objectStore(content)
        const last=apps.get(item.id)
        tx.oncomplete=()=>resolve()
        tx.onabort=()=>reject(tx.error??Error(changed))
        last.onsuccess=()=>{
          const previous=last.result
          if((validApp(previous)?previous.hash:undefined)!==expected){tx.abort();return}
          if(data){
            apps.put(item)
            blobs.put(data,item.id)
          }else{
            apps.delete(item.id)
            blobs.delete(item.id)
          }
        }
      })
    }finally{db.close()}
  }
}

// SPDX-License-Identifier: MIT
// Decode each asset into an owned, aligned range on native and older
// browsers alike. No per-channel string reads during palette expansion.
export function decodeBase64(text:string):Uint8Array<ArrayBuffer>{
  const api=Uint8Array as typeof Uint8Array&{fromBase64?:(v:string)=>Uint8Array<ArrayBuffer>}
  if(api.fromBase64)return api.fromBase64(text)
  const raw=atob(text),result=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)result[i]=raw.charCodeAt(i)
  return result
}

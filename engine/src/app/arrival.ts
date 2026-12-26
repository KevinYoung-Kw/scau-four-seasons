// SPDX-License-Identifier: MIT
// Loading is bounded by the *required* set. On-demand building meshes, map
// pages and promotional artwork cannot hold up the player or double-count.
export function startupMeter(bytes:Record<string,{bytes:number}>,files:Iterable<string>,models:number,
  update:(value:number,stage:string)=>void){
  const pending=new Set(files)
  let total=0,decoded=0,assembled=0
  for(const path of pending)total+=bytes[path]?.bytes??0
  function paint(){
    const fraction=decoded/Math.max(1,total)
    const n=8+Math.floor(56*fraction+(models?14*assembled/models:14*fraction))
    update(Math.min(78,n),n>=65?'布置场景':'加载校园')
  }
  return {
    decoded(path:string){
      if(!pending.delete(path))return
      decoded+=bytes[path]?.bytes??0
      paint()
    },
    assembled(){if(assembled<models){assembled++;paint()}}
  }
}

let failed=false
export function status(value:number,message:string){
  // A late, successful GLB must never erase a failure on another branch.
  if(failed)return
  const el=document.getElementById('boot')
  if(!el||el.classList.contains('ready'))return
  const label=el.querySelector('.ws-state [role=status]')!
  if(value<=1){
    failed=true
    el.classList.add('failed')
    label.textContent=message
    return
  }
  const progress=el.querySelector('progress')!
  const next=Math.min(100,Math.max(progress.value,Math.floor(value)))
  if(label.textContent!==message)label.textContent=message
  if(next!==progress.value){
    progress.value=next
    el.style.setProperty('--loaded',String(next/100))
    el.querySelector('em')!.textContent=next+'%'
  }
}
// The opening camera is known only after the first draw. Give the work it
// selected a chance to finish before input starts. Optional content may
// continue streaming, but cannot hold the loading screen indefinitely.
export async function coverOpening(work:(cover:AbortSignal)=>Promise<unknown>,limit=2500){
  const controller=new AbortController()
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
    await Promise.race([work(controller.signal),new Promise<void>(resolve=>{
      timer=setTimeout(resolve,limit)
    })])
  }finally{
    clearTimeout(timer)
    controller.abort()
  }
}
export function handOver(immediate:boolean){
  const el=document.getElementById('boot')
  if(!el||failed)return
  status(100,'准备出发')
  if(immediate||matchMedia('(prefers-reduced-motion: reduce)').matches){el.remove();return}
  // Only a composited fade, completely transparent to input. The world
  // clock and controls start immediately on the first presentable frame.
  el.inert=true
  el.setAttribute('aria-hidden','true')
  el.classList.add('ready')
  el.addEventListener('transitionend',e=>{if(e.target===el)el.remove()})
  window.setTimeout(()=>el.remove(),500)
}

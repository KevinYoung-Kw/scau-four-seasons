// SPDX-License-Identifier: MIT
import type {Controls} from '../app/input'

// On a touchscreen only the first finger reliably creates a click.
// The second finger must still work while the first owns the stick.
// Continuous controls own their own pointer lifetimes via data-hold.
export function bindTapActions(root:HTMLElement,play:HTMLElement,act:(name:string)=>void){
  const secondary=new Map<number,{button:HTMLElement;name?:string;x:number;y:number;drag?:boolean}>()
  const handled=new WeakMap<HTMLElement,number>()
  const find=(target:EventTarget|null)=>target instanceof Element?target.closest<HTMLElement>('[data-action],#handset button'):null
  const blocked=(el:HTMLElement)=>el.matches(':disabled,[data-hold],[aria-disabled=true]')||!!el.closest('[inert],[hidden]')
  root.addEventListener('pointerdown',e=>{
    const button=find(e.target)
    if(!button)return
    handled.delete(button)
    if(e.isPrimary||e.pointerType!=='touch'||blocked(button)||
      !(play.contains(button)||button.closest('#modal,#camera,.exchange.passing')))return
    if([...secondary.values()].some(entry=>entry.button===button))return
    secondary.set(e.pointerId,{button,name:button.dataset.action,x:e.clientX,y:e.clientY})
    button.setPointerCapture(e.pointerId)
  })
  root.addEventListener('pointermove',e=>{
    const entry=secondary.get(e.pointerId)
    if(entry&&!play.contains(entry.button)&&Math.hypot(e.clientX-entry.x,e.clientY-entry.y)>8)entry.drag=true
  })
  const end=(e:PointerEvent)=>{
    const entry=secondary.get(e.pointerId)
    if(!entry)return
    secondary.delete(e.pointerId)
    const {button,name}=entry
    handled.set(button,e.timeStamp)
    // Capture retains the original target even when dragged outside.
    // A newly mounted button must never inherit a tap from an old one.
    if(e.type!=='pointerup'||entry.drag||!root.contains(button)||button.dataset.action!==name||blocked(button)||
       find(document.elementFromPoint(e.clientX,e.clientY))!==button)return
    button.blur()
    if(name)act(name)
    else button.click() // Native controls such as the fleet list's local filters.
  }
  document.addEventListener('pointerup',end)
  document.addEventListener('pointercancel',end)
  document.addEventListener('lostpointercapture',end)
  root.addEventListener('click',e=>{
    const button=find(e.target)
    if(!button||!button.dataset.action||blocked(button))return
    // Some browsers also send a compatibility click. A new pointerdown
    // clears this mark immediately. Keyboard activation has detail zero.
    const at=handled.get(button)
    if(at!==undefined&&e.detail>0&&e.timeStamp-at<750)return
    if(e.detail>0)button.blur()
    act(button.dataset.action)
  })
  return ()=>secondary.clear()
}

/** A drag in the exposed world turns the camera. A tap still stows the
 * phone. Never bind this to the handset, which needs its own scrolling. */
export function bindPhoneLook(glass:HTMLElement,controls:Controls){
  let owner=-1,x=0,y=0,turned=false
  glass.addEventListener('pointerdown',e=>{
    if(owner!==-1)return
    turned=false
    if(!controls.phoneWalk||e.button!==0)return
    owner=e.pointerId;x=e.clientX;y=e.clientY
    glass.setPointerCapture(owner)
  })
  glass.addEventListener('pointermove',e=>{
    if(owner!==e.pointerId)return
    const dx=e.clientX-x,dy=e.clientY-y
    if(!turned&&Math.hypot(dx,dy)<=8)return
    turned=true;x=e.clientX;y=e.clientY
    controls.phoneLook(dx,dy,e.pointerType!=='mouse')
  })
  glass.addEventListener('lostpointercapture',e=>{if(owner===e.pointerId)owner=-1})
  glass.addEventListener('click',e=>{
    if(turned&&e.detail){e.preventDefault();e.stopPropagation()}
  })
}

// SPDX-License-Identifier: MIT
import type {PadState} from '../app/gamepad'
import {screenBox} from '../app/display'
import {confirmPad,padRow} from '../ui/padMenu'

function stops(root:HTMLElement){
  return [...root.querySelectorAll<HTMLElement>('button:enabled,input:enabled,a[href]')].filter(el=>!el.closest('[inert]')&&el.getClientRects().length)
}
function focus(el?:HTMLElement){
  el?.focus({preventScroll:true})
  el?.scrollIntoView({block:'nearest',inline:'nearest'})
}

/** Use the actual position of controls, including the rotated phone viewport.
 * Left/right always reaches every option. Up/down stays in the current column. */
export class RoomCursor{
  private direction=''
  private repeatAt=0
  constructor(private root:HTMLElement){
    const select=(e:Event)=>{
      const el=(e.target as Element).closest<HTMLButtonElement>('button.wl-option:enabled')
      if(!el)return
      if(e.type==='pointermove'){
        if(el!==document.activeElement)el.focus({preventScroll:true})
        return
      }
      for(const option of this.root.querySelectorAll('.wl-option'))option.classList.toggle('current',el===option)
    }
    root.addEventListener('focusin',select)
    // CSS transitions under a stationary mouse also generate pointerover.
    // Only a real movement should transfer focus away from keys or a pad.
    root.addEventListener('pointermove',e=>{
      if(e.pointerType==='mouse'&&(e.movementX||e.movementY))select(e)
    })
  }
  start(key?:string){
    this.direction=''
    const preferred=key?this.root.querySelector<HTMLElement>('[data-wl="'+key+'"]:enabled'):undefined
    const first=preferred?.getClientRects().length?preferred:stops(this.root).find(el=>!el.matches('input,[data-wl="student"]'))
    first?.focus({preventScroll:true})
  }
  private step(key:string,back=false,pad=false){
    const list=stops(this.root).filter(el=>!pad||!el.matches('input'))
    if(!list.length)return
    const i=list.indexOf(document.activeElement as HTMLElement)
    if(i<0){focus(list[0]);return}
    const down=key==='ArrowDown'
    const forward=key==='Tab'?!back:down||key==='ArrowRight'
    let next=(i+(forward?1:-1)+list.length)%list.length
    if(down||key==='ArrowUp'){
      const cells=list.map(el=>{
        const r=screenBox(el)
        return {top:r.top,bottom:r.bottom,x:r.left+r.width/2}
      })
      const at=padRow(cells,i,down)
      if(at>=0)next=at
    }
    focus(list[next])
  }
  keyboard(e:KeyboardEvent,back:()=>void,submit:(key:string)=>void){
    if(e.type!=='keydown')return
    const el=e.target as HTMLElement
    if(e.code==='Escape'){
      e.preventDefault();if(!e.repeat)back()
    }else if(e.code==='Tab'||(!el.matches?.('input')&&e.code.startsWith('Arrow'))){
      e.preventDefault();this.step(e.code,e.shiftKey)
    }else if(e.code==='Enter'||e.code==='NumpadEnter'){
      e.preventDefault()
      if(e.repeat)return
      if(el.id==='wl-nick')submit('save-nick')
      else if(el.id==='wl-code')submit('join')
      else if(el.id==='wl-address')submit('save-address')
      else if(this.root.contains(el))el.click()
      else this.start()
    }
  }
  pad(state:PadState,back:()=>void){
    if(state.hit('b')||state.hit('menu')){back();return}
    const direction=state.navigation??'',now=performance.now()
    if(direction&&(state.directionHit||direction!==this.direction||now>=this.repeatAt)){
      this.repeatAt=now+(direction===this.direction?150:380)
      this.step(direction,false,true)
    }
    this.direction=direction
    const el=document.activeElement
    if(!this.root.contains(el))this.start()
    else if(state.hit('a')){
      if(el instanceof HTMLButtonElement)confirmPad(el)
      else if(el instanceof HTMLAnchorElement)el.click()
    }
  }
}

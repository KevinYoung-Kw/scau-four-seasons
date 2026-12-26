// SPDX-License-Identifier: MIT
import type {CourtInput,RoomActor,Stroke} from './types'
import {clamp} from '../kernel/math'
import {paintStick,stickVector} from '../app/display'
import type {PadState} from '../app/gamepad'
const strokes:Record<string,Stroke>={KeyJ:'primary',Space:'primary',KeyR:'short',KeyK:'power',KeyI:'through'}
type Charge={source:string|number;key:'primary'|'power';start:number}
type BirdPhase='serve'|'rally'|'stopped'
/** Screen-forward is netward for either half. A guest attacks the opposite
 * end; the server always receives a movement vector in shared world axes. */
export function toWorld(a:RoomActor,x:number,y:number){
  const s=a.team===1?-1:1,n=Math.max(1,Math.hypot(x,y))
  return a.mode==='football'?{x:s*x/n,z:s*y/n}:{x:s*y/n,z:-s*x/n}
}
export class MatchControls{
  private keys=new Set<string>()
  private stick={x:0,y:0}
  private gamepad={x:0,y:0,fast:false}
  private finger?:number
  private hold?:Charge
  private phase:BirdPhase='rally'
  constructor(private pad:HTMLElement,padActions:HTMLElement,private actor:()=>RoomActor|undefined,private send:(cmd:CourtInput)=>void){
    const move=(e:PointerEvent)=>{
      if(this.finger!==e.pointerId)return
      this.stick=stickVector(pad,e,.13)
      this.moveThumb()
    }
    const release=(e:PointerEvent)=>{
      if(this.finger!==e.pointerId)return
      this.finger=undefined;this.stick={x:0,y:0};this.moveThumb();this.push()
    }
    pad.onpointerdown=e=>{
      if(this.editing)return
      e.preventDefault()
      if(this.finger!==undefined||!this.actor())return
      pad.setPointerCapture(e.pointerId);this.finger=e.pointerId;move(e);this.push()
    }
    pad.onpointermove=move;pad.onlostpointercapture=pad.onpointercancel=pad.onpointerup=release
    const start=(e:PointerEvent,el:HTMLElement,key:Stroke)=>{
      // Let the first click outside a text field dismiss the keyboard.
      if(this.editing)return
      e.preventDefault()
      this.press(key,e.pointerId)
      if(this.hold?.source===e.pointerId)el.setPointerCapture(e.pointerId)
    }
    const end=(e:PointerEvent)=>this.shoot(e.pointerId)
    const cancel=(e:PointerEvent)=>{if(this.hold?.source===e.pointerId)this.hold=undefined}
    padActions.onpointerdown=e=>{
      const button=(e.target as Element).closest<HTMLElement>('[data-stroke]')
      if(button&&this.actor())start(e,padActions,button.dataset.stroke as Stroke)
    }
    padActions.onpointerup=end
    padActions.onpointercancel=padActions.onlostpointercapture=cancel
    // Only mouse presses on the world canvas belong to the racket. A tap
    // elsewhere, including on the exit dialog, never doubles as a return.
    const view=pad.ownerDocument?.getElementById('view')
    view?.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='mouse'||e.button<0||e.button>2||this.actor()?.mode!=='badminton')return
      start(e,view,e.button===0?'primary':e.button===1?'short':'power')
    })
    view?.addEventListener('pointerup',end)
    view?.addEventListener('pointercancel',cancel)
    view?.addEventListener('lostpointercapture',cancel)
  }
  private get editing(){
    const el=this.pad.ownerDocument?.activeElement as HTMLElement|null
    return el?.isContentEditable||el?.matches('input,textarea,select')
  }
  private moveThumb(){
    this.pad.classList.toggle('pressed',this.finger!==undefined)
    paintStick(this.pad,this.stick)
  }
  set birdPhase(value:BirdPhase){
    this.phase=value
    if(value!=='rally'&&this.hold?.key==='primary')this.hold=undefined
  }
  releasePad(){
    this.gamepad={x:0,y:0,fast:false}
    if(this.hold?.source==='pad')this.hold=undefined
  }
  controller(p:PadState){
    const actor=this.actor()
    if(!actor)return
    this.gamepad={x:p.left.x+Number(p.down('right'))-Number(p.down('left')),
      y:p.left.y+Number(p.down('down'))-Number(p.down('up')),fast:p.rt>.25}
    if(actor.mode==='football'){
      if(p.hit('b'))this.press('power','pad')
      else if(!p.down('b'))this.shoot('pad')
      if(p.hit('y'))this.push('through')
      if(p.hit('a'))this.push('primary')
      else if(p.hit('x'))this.push('short')
    }else if(p.hit('b'))this.press('power','pad')
    else if(p.hit('x'))this.press('short','pad')
    else if(p.hit('a'))this.press('primary','pad')
    else if(!p.down('a'))this.shoot('pad')
  }
  reset(){
    this.releasePad()
    this.keys.clear();this.hold=this.finger=undefined
    this.stick={x:0,y:0};this.moveThumb()
  }
  key(e:KeyboardEvent){
    const down=e.type==='keydown',code=e.code,a=this.actor()
    if(this.editing||e.isComposing){this.reset();return}
    if(!a||down&&(e.repeat||this.keys.has(code)))return
    if(down)this.keys.add(code)
    else this.keys.delete(code)
    const stroke=code==='KeyO'&&a.mode==='football'?'short':strokes[code]
    if(!stroke)this.push()
    else if(down)this.press(stroke,code)
    else this.shoot(code)
  }
  private press(key:Stroke,source:string|number){
    const a=this.actor()
    if(!a)return
    const bird=a.mode==='badminton'
    if(bird&&(this.phase==='stopped'||key==='through'))return
    if(key==='power'&&!bird||key==='primary'&&bird&&this.phase==='rally'){
      this.hold??={source,key,start:performance.now()}
      return
    }
    // Switch from a prepared lift to a quick drop or smash. Releasing
    // the original key or finger must not queue a second swing.
    if(bird)this.hold=undefined
    this.push(key)
  }
  get power(){
    const h=this.hold
    return h?clamp((performance.now()-h.start)/(h.key==='primary'?420:710),.05,1):0
  }
  private shoot(source:string|number){
    const h=this.hold
    if(!h||h.source!==source)return
    const power=this.power
    this.hold=undefined
    if(this.editing||this.actor()?.mode!==(h.key==='primary'?'badminton':'football'))return
    this.push(h.key,h.key==='primary'?power:Math.max(.38,power))
  }
  push(key?:Stroke,power?:number){
    const a=this.actor()
    if(!a)return
    const k=(a:string,b:string)=>Number(this.keys.has(a)||this.keys.has(b))
    const x=k('KeyD','ArrowRight')-k('KeyA','ArrowLeft')+this.stick.x+this.gamepad.x
    const y=k('KeyS','ArrowDown')-k('KeyW','ArrowUp')+this.stick.y+this.gamepad.y
    const move=toWorld(a,x,y)
    this.send({op:'play',...move,fast:this.gamepad.fast||this.keys.has('ShiftLeft')||this.keys.has('ShiftRight')||Math.hypot(this.stick.x,this.stick.y)>.83,key,power})
  }
}

// SPDX-License-Identifier: MIT
import type {CourtInput,RoomActor,Stroke} from './types'
import {clamp} from '../kernel/math'
import {paintStick,stickVector} from '../app/display'
import type {PadState} from '../app/gamepad'
const strokes:Record<string,Stroke>={KeyJ:'primary',Space:'primary',KeyR:'short',KeyK:'power',KeyI:'through'}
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
  private hold?:number
  private ball?:number
  private powerKey=''
  constructor(private pad:HTMLElement,private padActions:HTMLElement,private actor:()=>RoomActor|undefined,private send:(cmd:CourtInput)=>void){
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
      e.preventDefault()
      if(this.finger!==undefined||!this.actor())return
      pad.setPointerCapture(e.pointerId);this.finger=e.pointerId;move(e);this.push()
    }
    pad.onpointermove=move;pad.onlostpointercapture=pad.onpointercancel=pad.onpointerup=release
    padActions.onpointerdown=e=>{
      const button=(e.target as Element).closest<HTMLElement>('[data-stroke]')
      if(!button||!this.actor())return
      e.preventDefault()
      const key=button.dataset.stroke as Stroke
      if(key==='power'&&this.actor()?.mode==='football'){
        if(this.hold!==undefined)return
        this.ball=e.pointerId;padActions.setPointerCapture(e.pointerId);this.charge('touch')
      }else this.push(key)
    }
    padActions.onpointerup=e=>{if(e.pointerId===this.ball){this.ball=undefined;this.shoot('touch')}}
    padActions.onpointercancel=padActions.onlostpointercapture=e=>{
      if(e.pointerId===this.ball){this.ball=undefined;this.hold=undefined}
    }
  }
  private moveThumb(){
    this.pad.classList.toggle('pressed',this.finger!==undefined)
    paintStick(this.pad,this.stick)
  }
  releasePad(){
    this.gamepad={x:0,y:0,fast:false}
    if(this.powerKey==='pad')this.hold=undefined
  }
  controller(p:PadState){
    const actor=this.actor()
    if(!actor)return
    this.gamepad={x:p.left.x+Number(p.down('right'))-Number(p.down('left')),
      y:p.left.y+Number(p.down('down'))-Number(p.down('up')),fast:p.rt>.25}
    if(actor.mode==='football'){
      if(p.hit('b'))this.charge('pad')
      else if(!p.down('b'))this.shoot('pad')
      if(p.hit('y'))this.push('through')
    }else if(p.hit('b'))this.push('power')
    if(p.hit('a'))this.push('primary')
    else if(p.hit('x'))this.push('short')
  }
  reset(){
    this.releasePad()
    this.keys.clear();this.hold=this.ball=this.finger=undefined;this.powerKey=''
    this.stick={x:0,y:0};this.moveThumb()
  }
  key(e:KeyboardEvent){
    const down=e.type==='keydown',code=e.code
    if(!this.actor()||down&&e.repeat)return
    if(down)this.keys.add(code)
    else this.keys.delete(code)
    const stroke=code==='KeyO'&&this.actor()?.mode==='football'?'short':strokes[code]
    if(stroke==='power'&&this.actor()?.mode==='football'){
      if(down)this.charge(code)
      else this.shoot(code)
    }else this.push(down?stroke:undefined)
  }
  private charge(code:string){
    if(this.hold!==undefined)return
    this.hold=performance.now();this.powerKey=code
  }
  get power(){return this.hold===undefined?0:clamp((performance.now()-this.hold)/710,.05,1)}
  private shoot(code:string){
    if(this.hold===undefined||this.powerKey!==code)return
    this.push('power',Math.max(.38,this.power));this.hold=undefined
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

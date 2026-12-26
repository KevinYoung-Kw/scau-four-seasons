// SPDX-License-Identifier: MIT
// Consume the same look deltas, stick, pointer lock, keyboard and camera
// switch as the campus. No second layer of controls lives over the HUD.
import type {Controls as CampusInput} from '../../src/app/input'
import type {View} from '../../src/view/scene'
import type {HUD,MovementHUD} from '../../src/ui/hud'
import type {Game,Input} from './sim'
import type {Foley} from './foley'
import {clamp} from './ground'
import {followInput} from './lens'
import {seatName} from './fleet/access'
import {site} from './court'

export class Controls{
 yaw=site.start[2];pitch=.225;distance=3.1;first=false;lastLook=-10;clock=0
 kit=0;tail=1;face:Record<string,number>={};closet=false
 action:string[]=[]
 private native?:CampusInput
 private brake=false
 private muted=false
 private read?:()=>Game
 constructor(private audio:Foley){}
 clear(){this.action=[];this.brake=false}
 bind(native:CampusInput,hud:HUD,view:View,game:()=>Game,blocked:()=>boolean){
   this.native=native;this.read=game;view.zoom=this.distance
   const unlock=()=>this.audio.unlock()
   window.addEventListener('keydown',unlock,{capture:true})
   window.addEventListener('pointerdown',unlock,{capture:true})
   window.addEventListener('blur',()=>this.clear())
   native.onMovementKey=code=>{
     if(blocked())return false
     const s=game()
     const common:Record<string,string>={KeyE:'use',KeyF:'rear',KeyB:'wave',KeyN:'low',
       KeyX:s.nearDoor!==undefined?'close':'cancel',Space:'jump',KeyY:'seat',KeyG:'lights'}
     const action=common[code]
     if(action){this.act(action,true);return true}
     if(code==='Escape'&&(s.trip||s.shutting||s.p.climb)){
       this.act('cancel',true);return true
     }
     return false
   }
   const original=native.onAction
   native.onAction=id=>{
     if(!blocked()){
       const action:Record<string,string>={jump:'jump',crouch:'low',use:'use',other:'rear',cancel:'cancel',bell:'wave'}
       if(action[id]){this.act(action[id],true);return}
     }
     original(id)
   }
   hud.movement=()=>blocked()?undefined:this.describe(game())
   this.sync=()=>{
     if(this.first!==view.first){
       this.first=view.first;this.pitch=this.first?.06:.205;this.lastLook=-10
     }
     if(this.muted===hud.sound.enabled)this.audio.mute(this.muted=!hud.sound.enabled)
   }
 }
 sync=()=>{}
 private act=(id:string,down:boolean)=>{
   const s=this.read?.()
   if(id==='brake'){this.brake=down;return}
   if(!down||!s)return
   if(id==='seat'){
     const list=s.choices(s.p),selected=list.includes(s.preferred)?s.preferred:list[0]
     if(list.length)s.preferred=list[(list.indexOf(selected)+1)%list.length]
   }else if(id==='camera')this.native?.onAction('camera')
   else this.action.push(id)
 }
 private describe(s:Game):MovementHUD{
   const p=s.p,hint=s.hint(),actions:MovementHUD['actions']=[]
   const car=s.onBoard
   if(p.climb){
     // Use the ordinary jump and crouch slots. E and Space share the
     // same pull while hanging; they should not produce duplicate taps.
     const t=p.climb,grip=t.kind==='ledge'&&(t.phase==='hang'||t.phase==='approach')
     if(grip){
       actions.push({id:'jump',key:'空格',icon:'jump',label:'攀上',context:false},
         {id:'low',key:'N',icon:'down',label:t.phase==='hang'?'松手':'取消'})
     }else if(!t.reversing&&!t.stopping&&t.phase!=='release'){
       actions.push({id:'cancel',key:'X',icon:'down',label:'取消',context:false})
     }
     return {actions,active:true,act:this.act}
   }
   const showUse=hint!=='招手'
   if(showUse)actions.push({id:'use',key:'E',icon:car?'leave':'ride',label:hint,context:hint!=='取消'&&(!s.ride||Math.abs(s.car.speed)<.2)})
   if(s.ride&&!s.trip){
     if(!s.rear){
       actions.push({id:'brake',key:'空格',icon:'brake',label:'刹车',hold:true},
         {id:'wave',key:'B',icon:'bell',label:'鸣笛'},{id:'lights',key:'G',icon:'day',label:'车灯'})
     }
   }else if(!car){
     const choices=s.parked?[]:s.choices(p)
     const rear=s.parked?s.parked.driver&&s.parked.rear:s.canEnter(p)&&s.canEnter(p,true)
     if(rear)actions.push({id:'rear',key:'F',icon:'bench',label:s.parked?'乘车':s.mount?seatName(s.mount,s.passengerIndex(p)):'后排'})
     if(choices.length>1)actions.push({id:'seat',key:'Y',icon:'switch',label:'换座'})
     if(s.nearDoor!==undefined)actions.push({id:'close',key:'X',icon:'door',label:'关门'})
     if(!s.shutting){
       actions.push({id:'jump',key:'空格',icon:'jump',label:'跳跃',context:false})
       actions.push({id:'low',key:'N',icon:'down',label:p.low?'起身':'蹲下'})
       if(!showUse)actions.push({id:'wave',key:'B',icon:'hand',label:'招手'})
     }
   }
   return {actions,speed:s.ride?s.car.speed:undefined,vehicle:s.ride?s.mount?.name??'So7':undefined,act:this.act}
 }
 input(game:Game):Input{
   this.clock=game.time
   const n=this.native
   const sample=n?.motionSample()
   if(sample&&(sample.dx||sample.dy)){
     this.yaw-=sample.dx;this.pitch=clamp(this.pitch+sample.dy,-.6,1.14);this.lastLook=game.time
   }
   if(sample)this.distance=sample.zoom
   const key=(...v:string[])=>Number(v.some(k=>n?.keys.has(k)))
   const x=sample?.x??0,y=sample?.y??0
   const left=key('KeyA','ArrowLeft')-key('KeyD','ArrowRight')-x,move=key('KeyW','ArrowUp')-key('KeyS','ArrowDown')-y
   return {left:clamp(left,-1,1),move:clamp(move,-1,1),run:!!sample?.run||Math.hypot(x,y)>.79||!!key('ShiftLeft','ShiftRight'),
     brake:this.brake||!!key('Space')||!!n?.braking,yaw:this.yaw,actions:this.action.splice(0)}
 }
 ui(game:Game,dt:number){this.sync();followInput(this,game,dt)}
}

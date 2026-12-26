// SPDX-License-Identifier: MIT
import type {Game,Input} from './sim'
import type {Foley} from './foley'
import {clamp} from './ground'
import {followInput} from './lens'
import {seatName} from './fleet/access'
import type {Mount} from './fleet/schema'
import {site} from './court'
let dom:Document|ShadowRoot=document
let hostCanvas:HTMLCanvasElement|undefined
export function embed(root:ShadowRoot,canvas:HTMLCanvasElement){dom=root;hostCanvas=canvas}
export const el=(s:string)=>(hostCanvas&&s==='#play'?hostCanvas:dom.querySelector(s)) as HTMLElement
export class Controls{
 yaw=site.start[2];pitch=.225;distance=3.1;first=false;lastLook=-10;clock=0;kit=0;tail=1
 held=new Set<string>();action:string[]=[];analog=[0,0];muted=false;restart=false;closet=false
 face:Record<string,number>={}
 preferred=-1
 invite='';last='';mobile=matchMedia('(pointer: coarse)').matches||new URLSearchParams(location.search).has('touch')
 blocked=()=>false
 constructor(private audio:Foley){
  el('#hair').oninput=e=>this.tail=+(e.target as HTMLInputElement).value
  const touch=()=>(hostCanvas?el('.hud'):document.body).classList.toggle('mobile',this.mobile)
  touch()
  const one:Record<string,string>={KeyX:'close',KeyG:'invite',KeyE:'use',KeyF:'rear',KeyC:'low',KeyN:'low',KeyQ:'kick',KeyH:'wave',KeyL:'lights',Space:'jump',Escape:'cancel'}
  const press=(k:string)=>{
    if(k==='KeyJ'||k==='Escape'||k==='Slash'||k==='KeyP'){
      el('#fleet').hidden=k!=='KeyJ'||!el('#fleet').hidden
      if(!el('#fleet').hidden){this.closet=false;el('#closet').hidden=el('#guide').hidden=true}
    }
    if(k==='KeyZ')el('#position').click()
    if(k==='KeyB')el('.hud').hidden=!el('.hud').hidden
    if(k==='KeyR')this.restart=true
    if(k==='KeyV'){this.first=!this.first;this.pitch=this.first?.06:.205;this.lastLook=-10}
    if(k==='KeyM'){this.muted=!this.muted;audio.mute(this.muted);el('#sound').classList.toggle('off',this.muted)}
    if(k==='Slash'||k==='Escape')el('#guide').hidden=k==='Escape'||!el('#guide').hidden
    if(k==='KeyP'||k==='Escape'){
      this.closet=k==='KeyP'&&!this.closet
      el('#closet').hidden=!this.closet
      if(this.closet)el('#guide').hidden=true
    }
    if(one[k])this.action.push(one[k])
  }
  window.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||this.blocked())return
    if(hostCanvas){
      if(!/^(Key[WASDERTYUFQCGVHBLJZNX]|Space|Arrow.*|Shift.*|Escape|Slash)$/.test(e.code))return
      e.stopImmediatePropagation()
    }
    if(e.code==='Space')e.preventDefault()
    if(e.repeat)return
    audio.unlock();this.held.add(e.code);press(hostCanvas&&e.code==='KeyT'?'KeyP':hostCanvas&&e.code==='KeyU'?'KeyM':e.code)
  },true)
  window.addEventListener('keyup',e=>this.held.delete(e.code))
  const canvas=el('#play'),pad=el('#stick')
  let drag=-1,x=0,y=0,stick=-1
  window.addEventListener('pointerdown',e=>{
   audio.unlock()
   if(e.pointerType==='touch'&&!this.mobile){this.mobile=true;touch()}
  },{capture:true})
  canvas.onpointerdown=e=>{
    if(this.blocked())return
    if(hostCanvas)e.stopImmediatePropagation()
    canvas.setPointerCapture(e.pointerId)
    drag=e.pointerId;x=e.clientX;y=e.clientY
  }
  canvas.onpointermove=e=>{
    if(e.pointerId!==drag)return
    this.yaw-=(e.clientX-x)*.0051;this.pitch=clamp(this.pitch+(e.clientY-y)*.004,-.6,1.14)
    x=e.clientX;y=e.clientY;this.lastLook=this.clock
  }
  canvas.onlostpointercapture=()=>{drag=-1}
  canvas.onwheel=e=>{this.distance=clamp(this.distance+e.deltaY*.004,1.5,7)}
  canvas.oncontextmenu=e=>e.preventDefault()
  const move=(e:PointerEvent)=>{
    const rect=pad.getBoundingClientRect()
    const x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2
    const scale=Math.max(49,Math.hypot(x,y))
    this.analog=[-x/scale,-y/scale]
    el('#stick i').style.transform='translate('+x/scale*42+'px,'+y/scale*42+'px)'
  }
  pad.onpointerdown=e=>{pad.setPointerCapture(e.pointerId);stick=e.pointerId;move(e)}
  pad.onpointermove=e=>{if(stick===e.pointerId)move(e)}
  const reset=()=>{stick=-1;this.analog=[0,0];el('#stick i').style.transform='none'}
  pad.onlostpointercapture=reset
  window.addEventListener('blur',()=>{reset();this.held.clear();this.action=[];drag=-1})
  dom.querySelectorAll<HTMLButtonElement>('[data-a]').forEach(b=>{
   b.dataset.control=b.dataset.a
   b.onpointerdown=e=>{
    b.setPointerCapture(e.pointerId)
    this.action.push(b.dataset.a!)
    if(b.dataset.a==='jump')this.held.add('Space')
   }
   b.onlostpointercapture=()=>{if(b.dataset.a==='jump')this.held.delete('Space')}
  })
  for(const [id,k] of Object.entries({garage:'KeyJ',help:'Slash',view:'KeyV',sound:'KeyM',style:'KeyP'}))el('#'+id).onclick=()=>press(k)
  dom.querySelectorAll<HTMLElement>('.close').forEach(b=>b.onclick=()=>press('Escape'))
  for(const n of [0,1])el('#kit'+n).onclick=()=>{this.kit=n}
  dom.querySelectorAll<HTMLInputElement>('[data-m]').forEach(b=>b.oninput=()=>this.face[b.dataset.m!]=+b.value)
 }
 fleet(catalog:Mount[],current:Mount|undefined,swap:(m?:Mount)=>Promise<void>){
   let busy=false
   const hint=el('#hint'),label=hint.textContent
   const grouped:Record<string,string>={car:'乘用车与轻卡',bus:'校园巴士',bike:'单车与电动车',board:'滑板车',trike:'三轮车',tractor:'农用车辆',cart:'手推车',race:'方程式'}
   const entries=[undefined,...catalog]
   const buttons=new Map<Mount|undefined,HTMLButtonElement>()
   for(const [kind,title] of Object.entries(grouped)){
     const h=document.createElement('h3')
     h.textContent=title;el('#list').append(h)
     for(const m of entries.filter(v=>(v?.kind??'car')===kind)){
       const b=document.createElement('button')
       buttons.set(m,b)
       b.classList.toggle('active',current===m)
       const small=document.createElement('small')
       small.textContent=m&&!m.seats.length?'无人展车':(m?.seats.length??4)+' 座'
       b.append(m?.name??'粟米 SO7',small)
       b.onclick=async()=>{
         if(busy)return
         busy=true;hint.textContent='正在准备车辆'
         try{
           await swap(m)
           for(const [model,button] of buttons)button.classList.toggle('active',m===model)
           hint.textContent=label;el('#fleet').hidden=true
         }catch(e){hint.textContent='车辆未能加载，当前车辆已保留';console.error(e)}
         finally{busy=false}
       }
       el('#list').append(b)
     }
   }
 }
 input(game:Game):Input{
  const key=(...v:string[])=>Number(v.some(k=>this.held.has(k)))
  this.clock=game.time
  const left=key('KeyA','ArrowLeft')-key('KeyD','ArrowRight')+this.analog[0],move=key('KeyW','ArrowUp')-key('KeyS','ArrowDown')+this.analog[1]
  const fast=Math.hypot(...this.analog)>.79
  return {left:clamp(left,-1,1),move:clamp(move,-1,1),run:fast||!!key('ShiftLeft','ShiftRight'),brake:!!key('Space'),yaw:this.yaw,actions:this.action.splice(0)}
 }
 ui(game:Game,dt:number){
  const drive=game.ride,c=game.car,p=game.p,rear=game.rear
  followInput(this,game,dt)
  if(!drive||game.trip||!game.companion)this.invite=''
  else if(game.tick%6<2||!this.invite)this.invite=rear?game.chauffeur.label:game.guest.label
  const m=game.mount,position=el('#position')
  const choices=m&&!game.parked&&!game.onBoard&&!p.seat&&!p.carry?game.choices(p):[]
  const selected=choices.includes(game.preferred)?game.preferred:choices[0]
  position.hidden=choices.length<2
  if(choices.length>1&&m){
    const label=seatName(m,selected)+'  ›'
    if(position.textContent!==label)position.textContent=label
    position.onclick=()=>{game.preferred=choices[(choices.indexOf(selected)+1)%choices.length];this.last=''}
  }
  const hint=game.hint(),choice=game.parked?game.parked.driver&&game.parked.rear:m?choices.length>0&&!!game.canEnter(p):hint==='驾驶'&&game.canEnter(p,true)!==undefined
  const other=game.parked?'乘车':m&&choices.length?seatName(m,selected):'后排'
  const door=game.nearDoor!==undefined,leaving=!!game.trip&&!game.trip.enter&&game.hinged&&!game.trip.bail
  const s=hint+door+leaving+other+choice+rear+this.first+drive+this.kit+p.low+this.invite+this.closet
  let where='东实南院'
  if(p.z<546.6&&p.x>625&&p.x<805)where='东区实验楼'
  else if(Math.abs(c.x-site.depot[0])<5&&drive)where='车辆服务站'
  else if(p.x<620||p.x>804||p.z>590)where='五山校区'
  if(m&&drive)where=rear?game.label:m.name;else if(rear&&drive)where=game.label
  if(el('#place').textContent!==where)el('#place').textContent=where
  el('#status').style.display=drive?'block':'none'
  if(drive)el('#status').innerHTML='<span>'+(c.speed<-.1?'R':'D')+'</span> <b>'+Math.round(Math.abs(c.speed)*3.6)+'</b> km/h'
  if(s===this.last)return
  this.last=s
  const keys=p.climb?[['空格',p.climb.phase==='hang'?'撑上去':'攀越'],['C','松手'],['Esc','取消']]:drive&&rear?[['E',hint],['V','看车内'],['拖动','环顾']]:drive?[['E',hint],['W S','油门 / 倒车'],['A D','转向'],['空格','刹车'],['H','鸣笛']]:
    [['E',hint],['WASD','移动'],['Shift','跑'],['空格','跳 / 攀'],['Q',p.carry?'扔球':'踢球']]
  if(!game.practice&&!drive&&!p.climb)keys.splice(keys.length-1,1,['C',p.low?'站起':'蹲走'])
  if(choice)keys.splice(1,0,['F',other])
  if(door)keys.splice(1,0,['X','关车门'])
  if(leaving)keys.splice(1,0,['方向键','留门离车'])
  if(this.invite)keys.splice(1,0,['G',this.invite])
  el('#keys').hidden=this.closet||this.first&&drive&&!this.invite&&!rear
  el('#keys').innerHTML=keys.map(([k,v])=>'<span><kbd>'+k+'</kbd>'+v+'</span>').join('')
  for(const n of [0,1])el('#kit'+n).classList.toggle('active',n===this.kit)
  el('#view').classList.toggle('active',this.first)
  el('[data-control=rear]').hidden=!choice
  el('[data-control=rear]').textContent=other
  for(const [k,v] of Object.entries({jump:drive?'刹车':'跳',use:hint,low:p.climb?'松手':p.low?'站':'蹲',wave:drive?'鸣笛':'招手',kick:p.carry?'扔球':'踢球'})){
    const b=el('[data-control='+k+']')
    b.textContent=drive&&k==='kick'?this.invite.replace('邀同学上车','同乘'):v;b.hidden=!drive&&!game.practice&&k==='kick'||drive&&(rear&&['jump','wave'].includes(k)||k==='low'||k==='kick'&&!this.invite)
    b.dataset.a=drive&&k==='kick'?'invite':k
    if(k==='kick'&&door){b.hidden=false;b.dataset.a='close';b.textContent='关门'}
  }
 }
}

// SPDX-License-Identifier: MIT
import type {World} from '../kernel/world'
import type {Cmd} from '../kernel/protocol'
import type {Controls} from '../app/input'
import type {View} from '../view/scene'
import type {AudioBus} from '../app/sound'
import type {PadState} from '../app/gamepad'
import {screenWidth,screenHeight,screenPoint} from '../app/display'
import {codes,tunes,type Song,type Mode} from '../systems/rhythm/songs'
import {total} from '../systems/rhythm/session'
import {ico} from './icons'

type Op=Extract<Cmd,{type:'rhythm'}>['op']
const buttons=['y','b','a','x','down','left','up','right'] as const
const storageKey=(song:Song,level:Mode)=>'wushan.ripple.2.'+song+'.'+level
const speeds=[.75,1,1.25,1.5,1.75]

/** Only the peripheral controls live in HTML. A finger strikes the actual
 * glass plane. Multiple input sources may share one physical pad. */
export class RhythmControls{
  private panel=document.createElement('section')
  private best=new Map<string,number>()
  private menu=false
  private waiting?:{opened:number;song:Song}
  private speed=1
  private hands=new Map<string,number>()
  private last=''
  constructor(private w:World,private view:View,private controls:Controls,private sound:AudioBus,
    private releaseTouch:()=>void){
    const p=this.panel
    p.hidden=true
    p.id='rhythm'
    p.setAttribute('role','dialog')
    p.setAttribute('aria-label','星湖回响')
    document.getElementById('game')!.appendChild(p)
    try{
      const {speed,delay}=JSON.parse(localStorage.getItem('wushan.ripple.tune')||'{}')
      if(Number.isInteger(speed)&&speeds[speed])this.speed=speed
      if(Number.isInteger(delay)&&Math.abs(delay)<=250)sound.library.records.offset=delay
    }catch{}
    view.arcade.prefs.speed=speeds[this.speed]
    for(const song of w.rhythm.cabinets.flatMap(e=>e.rhythm!.songs))for(const mode of [0,1] as const){
      try{
        const k=storageKey(song,mode),v=Number(localStorage.getItem(k))
        if(Number.isInteger(v)&&v>0&&v<=100000)this.best.set(k,v)
      }catch{/* A private window can still play. */}
    }
    view.arcade.record=(s,m)=>this.best.get(storageKey(s,m))??0
    p.addEventListener('click',e=>{
      const action=(e.target as Element).closest('button')?.dataset.rhythmOp
      if(action)this.control(action)
    })
    p.addEventListener('contextmenu',e=>e.preventDefault())
    p.addEventListener('pointerdown',e=>{
      if(this.menu||e.button!==0||(e.target as Element).closest('button'))return
      e.preventDefault()
      const {x,y}=screenPoint(e)
      const cmd=view.arcade.pick(view.camera,x/screenWidth(),y/screenHeight())
      if(!cmd)return
      if('op' in cmd){this.control(cmd.op);return}
      p.setPointerCapture(e.pointerId)
      this.down('finger'+e.pointerId,cmd.lane)
    })
    p.addEventListener('pointermove',e=>{
      const id='finger'+e.pointerId,prev=this.hands.get(id)
      if(prev===undefined||!this.playing||!p.hasPointerCapture(e.pointerId))return
      const {x,y}=screenPoint(e)
      const point=view.arcade.pick(view.camera,x/screenWidth(),y/screenHeight(),true)
      if(!point||!('lane' in point)||point.lane===prev)return
      this.up(id)
      this.down(id,point.lane)
    })
    const up=(e:PointerEvent)=>this.up('finger'+e.pointerId)
    p.addEventListener('pointerup',up)
    p.addEventListener('pointercancel',up)
    p.addEventListener('lostpointercapture',up)
    const key=(e:KeyboardEvent)=>{
      if(p.hidden||e.metaKey||e.ctrlKey||e.altKey)return
      if(e.code==='Tab')return
      if(e.code==='Enter'&&(e.target as Element)?.closest?.('#rhythm button'))return
      e.preventDefault();e.stopImmediatePropagation()
      if(e.repeat)return
      this.sound.gesture()
      if(e.type==='keyup'){this.up(e.code);return}
      if(this.menu){
        if(['Escape','KeyE','Space','Backspace'].includes(e.code))this.control('options')
        return
      }
      switch(e.code){
        case 'KeyE':case 'Escape':this.send('exit');return
        case 'Enter':case 'Space':this.control('play');return
        case 'ArrowLeft':case 'ArrowRight':{
          const r=w.rhythm.active?.round
          if(!r||r.finished)this.send(e.code==='ArrowLeft'?'previous':'next')
          return
        }
        case 'ArrowUp':case 'ArrowDown':this.control('level');return
        case 'KeyV':this.control('sound');return
        case 'Backspace':this.send('menu');return
      }
      const lane=codes.indexOf(e.code)
      if(lane>=0)this.down(e.code,lane)
    }
    window.addEventListener('keydown',key,true)
    window.addEventListener('keyup',key,true)
    const pause=()=>{
      if(p.hidden||!this.playing||this.interrupted)return
      this.interrupted=true
      this.send('pause')
    }
    window.addEventListener('blur',pause)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
  }
  private interrupted=false
  private get playing(){
    const r=this.w.rhythm.active?.round
    return !!r&&!r.finished&&!r.paused
  }
  private send(op:Op,lane?:number){
    if(!['down','up'].includes(op))this.waiting=undefined
    this.w.request(lane===undefined?{type:'rhythm',op}:{type:'rhythm',op,lane})
  }
  private control(action:string){
    const deck=this.w.rhythm.active
    if(!deck)return
    const r=deck.round,song=deck.songs[deck.index],records=this.sound.library.records
    this.sound.gesture()
    if(action==='sound'){this.sound.toggle();this.sync();return}
    if(action==='options'){
      this.waiting=undefined;this.menu=!this.menu;this.sync();return
    }
    if(['slower','faster','early','late','reset'].includes(action)){
      if(action==='reset'){records.offset=0;this.speed=1}
      else if(action==='early'||action==='late')
        records.offset=Math.max(-250,Math.min(250,records.offset+(action==='early'?10:-10)))
      else this.speed=Math.max(0,Math.min(speeds.length-1,this.speed+(action==='faster'?1:-1)))
      this.view.arcade.prefs.speed=speeds[this.speed]
      try{localStorage.setItem('wushan.ripple.tune',JSON.stringify({speed:this.speed,delay:records.offset}))}catch{}
      this.sync();return
    }
    if(action==='play'||action==='resume'){
      if(this.playing){this.send('pause');return}
      if(!r?.paused&&this.sound.enabled&&['failed','loading'].includes(records.state(song))){
        this.waiting={opened:deck.opened,song}
        records.cue(song,true)
        return
      }
      this.send(r?.paused?'resume':'play');return
    }
    if(action==='previous'||action==='next'||action==='level'){
      if(!r||r.finished)this.send(action)
      return
    }
    if(action==='exit'||action==='menu')this.send(action)
  }
  private down(source:string,lane:number){
    if(!this.playing||this.hands.has(source))return
    if(![...this.hands.values()].includes(lane))this.send('down',lane)
    this.hands.set(source,lane)
  }
  private up(source:string){
    const lane=this.hands.get(source)
    if(lane===undefined)return
    this.hands.delete(source)
    if(this.playing&&![...this.hands.values()].includes(lane))this.send('up',lane)
  }
  pad(p:PadState){
    if(this.panel.hidden)return false
    if(p.hit('view'))this.send('exit')
    else if(this.menu){if(p.hit('b')||p.hit('menu'))this.control('options')}
    else if(p.hit('menu'))this.control('play')
    else if(this.playing){
      buttons.forEach((key,i)=>{
        if(p.hit(key))this.down('pad'+i,i)
        if(!p.down(key))this.up('pad'+i)
      })
    }else if(p.hit('b'))this.send(this.w.rhythm.active?.round?'menu':'exit')
    else if(p.hit('a'))this.control('play')
    else if(p.hit('up')||p.hit('down'))this.control('level')
    else if(p.hit('left')||p.hit('right'))this.send(p.hit('left')?'previous':'next')
    return true
  }
  padEnd(){buttons.forEach((_,i)=>this.up('pad'+i))}
  sync(){
    const active=this.w.rhythm.active,p=this.panel,c=this.controls
    if(!active&&p.hidden){
      if(document.body.dataset.rhythm==='return'&&!this.view.arcade.framing)delete document.body.dataset.rhythm
      return
    }
    if(p.hidden){
      this.releaseTouch();c.reset();c.mouse.suspend()
      c.active=false;c.phoneWalk=false
      p.hidden=false
      document.body.dataset.rhythm='on'
    }
    if(!active){
      this.hands.clear();p.hidden=true;this.last='';this.waiting=undefined;this.menu=false
      this.sound.library.records.releaseSoon()
      document.body.dataset.rhythm='return'
      this.view.arcade.pad=false
      c.reset();c.active=true;c.mouse.resume()
      return
    }
    if(!this.playing)this.hands.clear()
    this.interrupted=false
    const song=active.songs[active.index],r=active.round,pad=c.usingPad
    this.view.arcade.pad=pad
    const phase=this.playing?'live':r?.finished?'result':r?.paused?'pause':'menu'
    const records=this.sound.library.records,key=storageKey(song,active.mode)
    records.cue(song)
    const loading=this.sound.enabled?records.state(song):'muted'
    this.view.arcade.prefs.status=loading
    if(this.waiting){
      if(this.waiting.song!==song||active.opened!==this.waiting.opened||loading==='failed')this.waiting=undefined
      else if(loading!=='loading'&&this.view.arcade.ready)this.send('play')
    }
    if(this.playing)this.menu=false
    const state=[key,phase,pad,this.sound.enabled,this.menu,this.speed,records.offset].join('/')
    if(state===this.last)return
    this.last=state
    if(r?.finished&&total(r)>(this.best.get(key)??0)){
      this.best.set(key,total(r))
      try{localStorage.setItem(key,String(total(r)))}catch{}
    }
    const hint=(s:string)=>'<kbd>'+s+'</kbd>'
    const quit=pad?'视图':'Esc'
    const help=hint('← →')+'选曲 '+hint('↑ ↓')+'难度 '+hint(pad?'A':'空格')+'开始'
    const enabled=this.sound.enabled
    const status=phase==='result'?'演奏结束 '+total(r!)+' 分':phase==='pause'?'已暂停':this.playing?'演奏中':'选曲'
    p.dataset.phase=phase
    p.innerHTML=`
      <button data-rhythm-op="exit" aria-label="离开机台">${ico('back')}<span>退出</span>${hint(quit)}</button>
      <aside>
        ${phase==='menu'||phase==='pause'?'<button data-rhythm-op="options" aria-label="谱面设置">'+ico('adjust')+'</button>':''}
        ${phase==='pause'||phase==='result'?'<button data-rhythm-op="menu" aria-label="返回选曲">'+ico('list')+'<span>选曲</span></button>':''}
        <button data-rhythm-op="sound" aria-label="${enabled?'关闭声音':'开启声音'}" aria-pressed="${enabled}">${ico(enabled?'sound':'mute')}</button>
        ${this.playing?'<button data-rhythm-op="play" aria-label="暂停">'+ico('pause')+'</button>':''}
      </aside>
      ${phase==='menu'?'<small>'+help+'</small>':''}
      ${this.menu?this.preferences(records.offset):''}
      <output aria-live="polite">${tunes[song].title} · ${status}</output>`
  }
  private preferences(ms:number){
    const row=(label:string,value:string,less:string,more:string)=>
      '<div><strong>'+label+'</strong><button data-rhythm-op="'+less+'" aria-label="减小'+label+'">−</button><b>'+value+
      '</b><button data-rhythm-op="'+more+'" aria-label="增加'+label+'">+</button></div>'
    return `<div class="rg-scrim"><section class="rg-settings">
      <h3>演奏设置<button aria-label="关闭" data-rhythm-op="options">${ico('close')}</button></h3>
      ${row('音符流速',speeds[this.speed]+' ×','slower','faster')}
      ${row('音乐提前量',(ms>0?'+':'')+ms+' ms','late','early')}
      <p>流速只改变音符移动的速度。耳机的声音偏晚时，增加音乐提前量。</p>
      <ul><li>音符抵达白圈时按下。长条按住到尾端。</li>
      <li>金色星标同时按。绿色箭头沿外圈连续滑动，键盘按顺序扫过。</li></ul>
      <footer><button data-rhythm-op="reset">恢复默认</button><button data-rhythm-op="options">完成</button></footer>
    </section></div>`
  }
}

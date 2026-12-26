import {StampNotice} from './stampNotice'
import {refreshPrints} from './stampArt'
import {StampMoments} from './stampMoments'
import {Milestones} from '../systems/milestones'
import {bindMilestones} from '../adapters/campusMilestones'
import {bike as towBike,fallenInReach,tipLimit,tooClose} from '../systems/collection'
import {Viewfinder,viewfinder} from './viewfinder'
import {SportHud} from './sportHud'
import {singlesFrame} from './singles'
import {journey} from '../systems/shuttleService'
import {nativeEditor,stickVector,paintStick,orientationLabel,turnScreen,screenWidth} from '../app/display'
import {footballActions} from '../app/footballKeys'
import {SkinCycle} from '../systems/skinCycle'
import {isPace} from '../systems/clock'
import {isClimate,isSeason} from '../systems/weather'
import {weatherName} from './weather'
import {touchFace,btn,ico,esc,distance,clock,timeLeft,type Icon} from './icons'
import {WorldMap} from './worldMap'
import {enRoute,platform} from '../systems/shuttleService'
import {shuttleId} from './shuttle'
import {setPaper} from './homeWallpaper'
import {Phone,type Page} from './phone'
import {Atlas} from './map'
import {Locator} from './locator'
import {CommunityHud} from './community'
import type {ExchangeLine} from './exchange'
import {PadMenu} from './padMenu'
import {Presence} from './presence'
import {CatchGuide} from './catchGuide'
import {Trail} from '../view/trail'
import type {World} from '../kernel/world'
import type {Cmd,Save} from '../kernel/protocol'
import {VehicleRestoreError} from '../kernel/upgrade'
import {freeGrip} from '../systems/hands'
import {connected,wrist,spare} from '../systems/tether'
import {HZ} from '../kernel/protocol'
import {attemptText} from './attempt'
import type {Fact} from '../kernel/events'
import type {View} from '../view/scene'
import {FootballHud} from './football'
import type {Controls} from '../app/input'
import {AudioBus} from '../app/sound'
import {RhythmControls} from './rhythm'
import {dist,clamp} from '../kernel/math'
import {manifest} from '../app/assets'
import {vehicleTitle,titleFrame} from './rideTitle'
import {bindTapActions,bindPhoneLook} from './tapActions'

// Movement providers supply state, never markup. An absent frame restores
// the standard campus prompts. A hold always gets one matching release.
export type MovementHUD={
  actions:{id:string,key:string,label:string,icon:Icon,hold?:boolean,touch?:boolean,context?:boolean,short?:string}[]
  active?:boolean // keep ongoing movement actions reachable on touch
  speed?:number // signed metres per second
  vehicle?:string
  act:(id:string,down:boolean)=>void
}
const movementPrefix='movement:'
const touchSlots=['primary','minor','alt','rise','ball-action','ball-action swap']
const touch=(id:string,i:Icon,text:string,cls='',hold=false)=>'<button data-'+(hold?'hold':'action')+'="'+esc(id)+'" class="'+cls+'" aria-label="'+esc(text)+'">'+touchFace(i,text)+'</button>'
const speedometer=(speed:number,name:string)=>'<div class="speed"><b>'+Math.round(Math.abs(speed)*3.6)+'</b><span>km/h<small>'+esc(name)+'</small></span></div>'
const hints=(pairs:string[][])=>pairs.map(([k,t])=>'<span><kbd>'+k+'</kbd>'+esc(t)+'</span>').join('')
const reasons:Record<string,string>={
  'use-passenger-side':'走到小巴右侧踏步旁乘坐','unknown-stop':'这班车暂不接客','no-reservation':'行程已结束','hail-missed':'小巴已驶过，可以在手机上选站叫车',
  'order-pending':'还有一件包裹待领取','no-delivery-space':'附近没有合适的落点','no-parcel':'没有待收包裹',
  'parcel-too-far':'靠近包裹再打开','in-transit':'包裹还在途中',
  'singles-too-far':'去 4 号场边找阿澄','host-too-far':'走到球门旁找队员约球','not-practising':'在球边按 1 开始练习',
  'football-loaded':'球还在车上，先把球取下来','outside-pitch':'先到场边看看','invite-first':'先在场边约球',
  'empty-device':'软弹已用完，装填后继续','device-busy':'手上动作还没完成','already-full':'软弹已装满',
  'hands-full':'双手都有物品','hand-occupied':'这只手已有物品','support-required':'这件装备需要双手',
  'incompatible-grips':'这两件装备无法双持','empty-hand':'这只手没有物品',
  'load-obstructed':'放不进去，物品还在手上',
  'cargo-blocked':'目的地放不下手里的物件，换个落点或先放下',
  'app-unavailable':'此应用暂不可用','outside-map':'地点在地图范围外',
  'cart-full':'先取出筐里的东西，再坐进车','cart-brake':'推车正在滑动，先握住推把',
  'cart-entry':'车头要留出坐下的空间，换个地方再试','cart-exit':'落脚处被挡住了，换个方向再试',
  'seat-blocked':'走到座位正前方，等长凳放稳后再试','unknown-seat':'这个座位已变更',
  'stand-first':'请先起身','no-stand-space':'前方被挡住了，清出过道再起身','in-transition':'动作进行中，按 X 可取消',
  'not-seated':'请先坐下',
  'empty-hands':'先拿起物件','not-in-reach':'再靠近一点，正对物件','outside-zone':'请先抵达场馆',
  'nothing-in-reach':'靠近物件或车辆后再试','actor-busy':'请先放下物件或下车',
  'landing-blocked':'落脚点被占用，换个位置试试','no-dismount-space':'车旁没有落脚点，换一侧再试',
  'no-parking':'附近没有可用停车点','not-playing':'先在球场开始投篮','not-grounded':'落地后再起跳',
  'return-pending':'球还在途中','no-clearance':'前方空间不足','dismount-first':'请先下车',
  'inactive-mission':'这件事已经结束了',
  'not-a-destination':'没有可返回的位置','boarding-blocked':'被挡住了，换一侧上车'
}
const byId=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T
const abbr=(s:string)=>s.slice(0,144)
const download=(name:string,href:string)=>{
  const link=document.createElement('a');link.download=name;link.href=href;link.click()
}
function fileJson(name:string,data:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  download(name+'-'+Date.now()+'.json',url)
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
// The comparison copy includes whole SVGs. Keep it out of the live DOM.
const contents=new WeakMap<HTMLElement,string>()
function setHTML(el:HTMLElement,html:string){
  if(contents.get(el)===html)return
  el.innerHTML=html;contents.set(el,html)
}
const icon=(id:Icon)=>ico(id)
export class HUD{
  movement?:()=>MovementHUD|undefined
  private movementFrame?:MovementHUD
  private releaseMovement=(_actions?:MovementHUD['actions'])=>{}
  phone:Phone
  readonly worldMap:WorldMap
  atlas:Atlas
  sound:AudioBus
  private rhythm?:RhythmControls
  trail:Trail
  private root=byId('hud')
  private sport:SportHud
  private football:FootballHud
  private showingSingles=false
  private cache:Record<string,HTMLElement>={}
  private readonly skins=new SkinCycle()
  private muted=false
  private finder:Viewfinder
  private get photo(){return !!this.view.phoneLens}
  private lastMap=-1e3
  private readonly padMenu=new PadMenu()
  private introducedPad=false
  private readonly pushCarts:string[]
  private cartHintUntil?:number
  private dismiss?:number
  private previousNote?:{text:string;until:number}
  private badge?:{id:string;start:number}
  private pointsUntil=0
  private fps=60
  private samples:number[]=[]
  private lastQuality=0
  private headroom=0
  private moveId=-1
  private readonly catchGuide:CatchGuide
  private presence:Presence
  private community:CommunityHud
  get subtitle(){return this.community.subtitles.current}
  private locator:Locator
  private lastUpdate=-1
  private releaseTouch=(_keepWalk?:boolean)=>{}
  constructor(readonly w:World,readonly view:View,readonly controls:Controls,capture=false,replaying=()=>false){
    const root=this.root
    const atlas=this.atlas=new Atlas(w)
    this.pushCarts=w.rides.filter(e=>e.ride?.cart).map(e=>e.id)
    this.locator=new Locator(atlas)
    this.trail=new Trail(w,view.scene)
    this.sound=new AudioBus(w)
    if(w.rhythm.cabinets.length)this.rhythm=new RhythmControls(w,view,controls,this.sound,()=>this.releaseTouch())
    root.classList.toggle('touch',view.compact)
    this.presence=new Presence(root,view.compact)
    root.innerHTML=`
      <div id="play">
        <section id="place"><div id="compass">${ico('nav')}</div><div><h2></h2><small></small></div></section>
        <div id="quick"></div><div id="ws-pitch" hidden></div>
        <div id="goal"></div><div id="guide"></div>
        <button id="radar" data-action="map" aria-label="打开地图"><canvas></canvas><span>M</span></button>
        <div id="lens" hidden><i></i><i></i><i></i><i></i><span></span></div><div id="sight" aria-hidden="true" hidden></div>
        <div id="vehicle-title" hidden><strong></strong><small></small></div>
        <div id="interaction"></div><div id="hold"><strong></strong><div><i></i><em></em></div></div>
        <div id="keys"></div><div id="mark-center"></div><i id="line-aim" aria-hidden="true" hidden></i>
        <div id="stick" class="game-stick"><i></i></div>
        <div id="touch-buttons"></div>
        <section id="status"></section>
        <div id="stamp-note" role="status" aria-live="polite" aria-atomic="true" hidden></div>
      </div>
      <div id="score"></div>
      <div id="modal" hidden><div id="glass" data-action="dismiss"></div>
        <section id="handset" tabindex="-1" role="dialog" aria-label="随身手机" aria-modal="true"></section>
      </div>
      <section id="world-map" hidden role="dialog" aria-modal="true" aria-label="世界地图" tabindex="-1"></section>
      <div id="messages" role="status"></div><pre id="diagnostic"></pre>
      ${viewfinder()}
      <button data-action="hud" id="resume" hidden aria-label="恢复界面">${ico('eye')}</button>
      <input type="file" id="restore-file" accept=".json,application/json" hidden>`
    for(const item of root.querySelectorAll<HTMLElement>('[id]'))this.cache[item.id]=item
    this.finder=new Viewfinder(this.cache.camera,view,this.sound)
    this.sport=new SportHud(this.cache['ws-pitch'])
    this.football=new FootballHud(this.sport,w,view,controls.footballKeys)
    this.community=new CommunityHud(root,w,controls)
    this.catchGuide=new CatchGuide(w,view,controls,this.cache['line-aim'])
    this.worldMap=new WorldMap(w,atlas,this.cache['world-map'])
    this.phone=new Phone(w,view,this.sound,this.cache.modal,atlas)
    controls.destination=()=>atlas.destination
    this.phone.autoDriving=()=>controls.driver.active
    controls.driver.onEnd=reason=>{
      if(view.cinema)this.endCinema()
      if(reason)this.notice(reason,'nav',2150)
    }
    this.phone.onSwipeBack=()=>this.act('phone-back')
    this.phone.onSwipeHome=()=>this.phone.page==='home'?this.close():this.open('home')
    this.phone.guided=this.presence.guided
    this.phone.minimap=this.presence.minimap
    const padMenu=this.padMenu
    this.phone.padActive=()=>controls.usingPad
    controls.onPadStart=()=>{
      this.root.classList.add('using-pad')
      this.inputHints()
      if(!this.movementFrame&&!this.introducedPad&&!this.editing&&controls.active&&!controls.padSport&&!controls.replying()&&
        !this.w.football.context()?.available&&!this.w.courtPartner&&!this.photo){
        this.notice('手柄 · Y 互动　↑ 手机　菜单键 地图　视图键 切换视角','game',3600)
        this.introducedPad=true
      }
    }
    controls.onPadEnd=()=>{
      this.rhythm?.padEnd()
      this.root.classList.remove('using-pad')
      padMenu.clear()
      this.inputHints()
    }
    controls.onPadMenu=(p,dt)=>{
      if(this.rhythm?.pad(p))return
      if(this.editing){
        // The entry portrait is optional. Do not edit or commit a draft.
        if(p.hit('menu')||p.hit('b'))document.querySelector<HTMLButtonElement>('.admission[data-entry] [data-id="skip"]')?.click()
        return
      }
      const map=this.worldMap
      if(view.transit?.active){if(p.hit('b'))this.act('escape');return}
      if(p.hit('menu')){this.act('map');return}
      if(p.hit('b')){
        if(map.searching)map.toggleList()
        else this.act('escape')
        return
      }
      if(map.open){
        if(p.hit('x')){map.toggleList(false);return}
        if(!map.searching){
          if(p.hit('lb')||p.hit('rb'))map.mapTool(p.hit('lb')?'out':'in')
          if(p.looking){map.pan(-p.right.x*580*dt,-p.right.y*580*dt);padMenu.clear();return}
          if(map.aiming){
            if(p.hit('a')){map.mapCenter();return}
            if(!p.navigation)return
            map.aim(false)
          }
        }
        padMenu.navigate(map.searching?this.cache['world-map'].querySelector<HTMLElement>('#map-drawer')!:this.cache['world-map'],p,dt)
      }else if(this.phone.open){
        padMenu.navigate(this.cache.handset,p,dt)
      }
    }
    controls.onAction=action=>this.act(action)
    controls.replying=()=>this.community.replying
    controls.onReply=(code,repeat)=>this.community.replyKey(code,repeat)
    const cancelTaps=bindTapActions(root,this.cache.play,action=>this.act(action))
    this.bindTouch(cancelTaps)
    bindPhoneLook(this.cache.glass,controls)
    if(view.compact){
      let mode=orientationLabel()
      window.addEventListener('resize',()=>{
        if(mode===orientationLabel())return
        mode=orientationLabel()
        this.releaseTouch()
        controls.reset()
        this.buttons()
        if(this.phone.page==='settings')this.phone.show('settings')
      })
    }
    byId<HTMLInputElement>('restore-file').addEventListener('change',async e=>{
      const el=e.target as HTMLInputElement,f=el.files?.[0];el.value=''
      if(!f)return
      try{
        if(f.size>4*1024*1024)throw Error('oversize')
        this.restoreSave(JSON.parse(await f.text()))
      }catch{this.notice('无法恢复，文件无效或世界版本不同','info')}
    })
    w.events.subscribe(list=>list.forEach(e=>this.receive(e)))
    if(w.def.milestones?.length){
      let shelf:Storage|undefined
      if(!capture&&!w.debug)try{shelf=window.localStorage}catch{/* private browsing */}
      const stamps=this.phone.stamps=new Milestones(bindMilestones(w.def.milestones),w.def.id,shelf)
      const notice=this.phone.stampNotice=new StampNotice(this.cache['stamp-note'],rank=>this.sound.award(rank))
      if(shelf&&stamps.persistent){
        const moments=this.phone.moments=new StampMoments(w.def.id,shelf)
        this.view.keepsakes=moments.frames
        addEventListener('storage',e=>{
          if(e.storageArea!==shelf)return
          if(e.key===stamps.storageKey)stamps.sync(e.newValue)
          else moments.sync(e.key,e.newValue)
        })
      }
      w.events.subscribe(list=>{
        if(replaying())return
        const earned=stamps.observe(w,list)
        if(earned.length){
          notice.push(earned)
          if(!this.editing&&!this.phone.open&&!document.hidden)this.phone.moments?.remember(earned,stamps)
        }
      })
    }
    this.buttons()
    this.update(0)
  }
  onRoom?:()=>void
  onRoomChoice?:(key:string)=>void
  roomRide?:()=>{text:string;seated:boolean}|undefined
  get inviting(){return this.community.inviting}
  get availableForInvitation(){
    return this.community.invitationReady&&this.controls.active&&!this.muted&&!this.paused&&!this.photo&&!this.editing&&
      !this.view.cinema&&!this.view.transit?.active&&!this.view.journey.pending&&!this.phone.open&&!this.worldMap.open&&
      !this.w.actor.riding&&!this.w.actor.transition&&!this.subtitle&&!document.hidden
  }
  invite(line?:ExchangeLine){this.community.invitation=line}
  answerInvitation(code:string,repeat=false){return this.community.invitationKey(code,repeat)}
  private roomLabel=''
  private roomRetry=false
  private roomPending=false
  /** A room is another campus shortcut. Reuse the toolbar hit area, idle
   * fade and menu dispatch. Changes to occupancy do not rebuild the row. */
  roomShortcut(occupancy:string,retry=false,pending=false){
    const label=retry?'五山同行 · 正在重连':occupancy?'五山同行 · '+(pending?'收到邀请 · ':'')+occupancy+' · F2':''
    if(this.roomLabel===label)return
    const mount=!!this.roomLabel!==!!label
    this.roomLabel=label;this.roomRetry=retry;this.roomPending=pending
    if(mount)this.buttons()
    const button=this.cache.quick.querySelector<HTMLButtonElement>('[data-action=room]')
    if(button){
      button.title=label;button.setAttribute('aria-label',label)
      button.classList.toggle('reconnecting',retry)
      button.classList.toggle('waiting-invite',pending)
    }
  }
  openRoom(){
    if(!this.onRoom||this.editing||this.view.transit?.active||this.photo)return
    if(this.phone.open||this.worldMap.open)this.close(false,false)
    this.onRoom()
  }
  onAtelier?:()=>void
  onAdmission?:()=>void
  get editing(){return this.controls.editing}
  get walkingPhone(){return this.controls.phoneWalk}
  private get passenger(){
    const seat=this.w.actor.seated
    return !!this.w.passengerSeat||!!seat&&!!this.w.state.vehicles[seat.host]?.service
  }
  get paused(){
    return this.editing||this.worldMap.open||this.phone.open&&!this.walkingPhone&&
      (!this.passenger||this.phone.page==='saves')
  }
  private onFoot(){
    const phase=this.w.movement?.riding().phase
    if(phase==='riding'||phase==='transfer'||this.w.passengerSeat)return false
    const a=this.w.actor
    // A parcel or a tool stays held. reset() releases any charge/aim
    // gesture, so the handset cannot throw, fire or drop the item.
    return !a.riding&&!a.seated&&!a.transition&&!a.righting&&!a.water?.swimming&&
      !a.tether&&!a.flight&&!this.w.state.badminton
  }
  // Keep shallow drops and stair edges continuous. A real change of mode,
  // such as entering deep water, must never turn walking into another action.
  afterStep(){
    this.rhythm?.sync()
    if(this.walkingPhone&&!this.onFoot())this.suspend()
    // Timetables keep running while a passenger uses the phone. Stow
    // before stepping off so a pending transfer can never pause itself.
    if(this.phone.open&&this.passenger&&this.w.actor.transition?.kind==='stand')this.close(false)
  }
  /** The editor owns input until closed. Leave the live phone, draft, scroll
   * position and tablet route mounted when it was opened from the closet. */
  lockAtelier(){
    const game=byId('game'),focus=document.activeElement
    this.suspend()
    this.controls.editing=true
    game.inert=true
    this.sound.update(true)
    nativeEditor(true)
    return ()=>{
      game.inert=false
      this.controls.editing=false
      nativeEditor(false)
      if(this.phone.page)this.suspend(this.allowWalk(this.phone.page))
      else if(!this.worldMap.open)this.close()
      const back=focus instanceof HTMLElement&&focus.isConnected&&focus!==document.body?
        focus:this.cache.handset.querySelector<HTMLElement>('[data-action="atelier"]')
      back?.focus({preventScroll:true})
    }
  }
  private bindTouch(cancelTaps:()=>void){
    const stick=this.cache.stick,c=this.controls
    const reset=()=>{
      paintStick(stick,{x:0,y:0});c.releaseStick();stick.classList.remove('pressed');this.moveId=-1
    }
    const steer=(e:PointerEvent)=>{
      if(e.pointerId!==this.moveId)return
      c.joystick=stickVector(stick,e)
      paintStick(stick,c.joystick)
    }
    stick.addEventListener('pointerdown',e=>{
      if(!(c.active||c.phoneWalk)||this.moveId!==-1)return
      this.moveId=e.pointerId;stick.setPointerCapture(e.pointerId)
      stick.classList.add('pressed');steer(e)
    })
    stick.addEventListener('pointermove',steer)
    stick.addEventListener('lostpointercapture',e=>{if(e.pointerId===this.moveId)reset()})
    // Each button owns its own pointer. Keep capture on the stable pad:
    // a throw replaces the buttons, but must not release a diving finger.
    const pad=this.cache['touch-buttons'],owners=new Map<string,number>()
    // Keep the callback which received the press. A new frame or a new
    // component replacing the action must not strand a held brake.
    const held=new Map<string,()=>void>()
    const release=(key:string)=>{
      const up=held.get(key)
      if(up){held.delete(key);owners.delete(key);up()}
    }
    this.releaseMovement=actions=>{
      for(const key of held.keys()){
        if(!actions?.some(a=>movementPrefix+a.id===key&&a.hold&&a.touch!==false))release(key)
      }
    }
    const sync=()=>{
      c.braking=owners.has('brake')
      c.stroke=Number(owners.has('surface'))-Number(owners.has('dive'))
    }
    // Mobile browsers can synthesize a click on a replacement button
    // after a hold ends (for example, a brake becoming a dismount).
    let heldPrimary=false
    pad.addEventListener('click',e=>{
      if(heldPrimary&&e.detail>0)e.stopPropagation()
    },true)
    pad.addEventListener('pointerdown',e=>{
      if(e.isPrimary)heldPrimary=false
      const hold=(e.target as Element).closest<HTMLElement>('[data-hold]')?.dataset.hold
      if(!c.active||!hold||owners.has(hold)||hold==='shoot'&&this.view.holding)return
      if(hold.startsWith(movementPrefix)){
        const id=hold.slice(movementPrefix.length),frame=this.movement?.()
        if(!frame?.actions.some(a=>a.id===id&&a.hold&&a.touch!==false))return
        if(e.isPrimary)heldPrimary=true
        pad.setPointerCapture(e.pointerId)
        owners.set(hold,e.pointerId)
        held.set(hold,()=>frame.act(id,false))
        frame.act(id,true)
        return
      }
      pad.setPointerCapture(e.pointerId)
      owners.set(hold,e.pointerId);sync()
      if(hold==='tether')c.lineDown('touch')
      if(hold==='tether-left')c.lineDown('touch-left','left')
      if(hold==='shoot')c.beginShot()
      if(hold==='surface'&&c.stroke===1&&!this.w.actor.water?.submerged)c.onAction('jump')
    })
    const end=(e:PointerEvent)=>{
      if(e.pointerId===this.moveId)reset()
      for(const [hold,id] of owners){
        if(id!==e.pointerId)continue
        if(held.has(hold)){release(hold);break}
        owners.delete(hold);sync()
        if(hold==='tether')c.lineUp('touch')
        if(hold==='tether-left')c.lineUp('touch-left')
        if(hold==='shoot')c.endShot(e.type!=='pointerup','touch')
        break
      }
    }
    window.addEventListener('pointerup',end)
    window.addEventListener('pointercancel',end)
    pad.addEventListener('lostpointercapture',end)
    this.releaseTouch=(keepWalk=false)=>{
      if(owners.has('tether'))c.lineUp('touch')
      if(owners.has('tether-left'))c.lineUp('touch-left')
      cancelTaps()
      if(owners.has('shoot'))c.endShot(true,'touch')
      this.releaseMovement()
      owners.clear();sync();if(!keepWalk)reset()
    }
    window.addEventListener('blur',()=>this.releaseTouch())
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.releaseTouch()})
  }
  private buttons(){
    const v=this.view
    setHTML(this.cache.quick,
      (v.compact?btn('orientation','turnScreen',orientationLabel()):'')+
      btn('camera','switch',v.first?'切换第三人称':'切换第一人称')+
      btn('sound',this.sound.enabled?'sound':'mute',this.sound.enabled?'关闭声音':'开启声音')+
      btn('help','menu','操作和设置')+
      btn('map','map','世界地图','<kbd>M</kbd>','open-atlas')+
      (this.roomLabel?btn('room','friends',this.roomLabel,'',this.roomRetry?'reconnecting':this.roomPending?'waiting-invite':''):'')+
      btn('phone','phone','打开手机','<b>手机</b><kbd>P</kbd>','main-btn'))
    this.inputHints()
    this.cache['mark-center'].classList.toggle('active',v.first&&v.holding)
  }
  private inputHints(){
    // A pointerdown switches prompts before its click. Keep the actual
    // target mounted so the first tap after using a pad still works.
    const pad=this.controls.usingPad
    const label=(parent:HTMLElement,selector:string,key:string)=>{
      const el=parent.querySelector(selector)
      if(el&&el.textContent!==key)el.textContent=key
    }
    label(this.cache.quick,'[data-action=map] kbd',pad?'菜单':'M')
    label(this.cache.quick,'[data-action=phone] kbd',pad?'↑':'P')
    label(this.cache.radar,'span',pad?'菜单':'M')
    label(this.cache['world-map'],'.directory kbd',pad?'X':'/')
    label(this.cache['world-map'],'[data-action=dismiss] kbd',pad?'B':'Esc')
  }
  enterMap(){this.open('map')}
  introduceLook(){
    if(!this.controls.active||!matchMedia('(any-pointer:fine)').matches)return
    const key='wushan.look.intro.1'
    try{if(localStorage.getItem(key)==='seen')return}catch{}
    const hint=document.createElement('aside')
    hint.className='look-intro'
    hint.setAttribute('role','status')
    hint.innerHTML=ico('mouse')+'<span>点击画面，移动鼠标环顾</span><i></i><kbd>L</kbd> 释放鼠标'
    this.cache.play.append(hint)
    let shown=false
    const clear=()=>{
      clearTimeout(timer)
      document.removeEventListener('pointerlockchange',respond)
      removeEventListener('keydown',respond)
      removeEventListener('pointerdown',respond)
    }
    const stop=()=>{
      clear()
      hint.classList.add('done')
      setTimeout(()=>hint.remove(),320)
    }
    const respond=()=>{
      if(this.controls.mouse.engaged){
        if(shown)return
        shown=true
        try{localStorage.setItem(key,'seen')}catch{}
        hint.querySelector('span')!.textContent='移动鼠标环顾'
        clearTimeout(timer);timer=window.setTimeout(stop,2300)
      }else if(shown||!this.controls.active)stop()
    }
    let timer=window.setTimeout(stop,8500)
    // Listen after the controls. An untouched background tab never counts.
    document.addEventListener('pointerlockchange',respond)
    addEventListener('keydown',respond)
    addEventListener('pointerdown',respond)
  }
  private allowWalk(page:Page|'map'){
    return page!=='map'&&page!=='saves'&&this.onFoot()&&(this.w.actor.grounded||this.walkingPhone)
  }
  private suspend(walk=false){
    const c=this.controls
    if(c.active||walk!==c.phoneWalk){
      const keep=walk&&c.active
      c.mouse.suspend()
      this.releaseTouch(keep)
      c.reset(keep)
    }
    c.active=false
    c.phoneWalk=walk
    this.cache.play.inert=!walk
    this.cache.play.hidden=this.muted&&!walk
    this.view.suspended=!walk&&!this.passenger
    document.body.classList.toggle('phone-walk',walk)
  }
  private open(page:Page|'map',choice?:string){
    if((page==='map'||page==='activities')&&!this.view.reducedMotion)void this.view.transit?.warm(choice)
    this.suspend(this.allowWalk(page))
    if(page==='map'){
      this.phone.close()
      this.worldMap.show(choice)
      if(this.controls.usingPad&&this.worldMap.playerSelected)this.worldMap.aim(true)
      this.inputHints()
    }else{
      this.worldMap.close()
      this.phone.show(page,choice)
    }
  }
  private close(keepWalk=this.walkingPhone,resume=true){
    this.padMenu.clear()
    this.view.suspended=false
    this.cache.play.inert=false
    this.cache.play.hidden=this.muted
    this.worldMap.close();this.phone.close()
    this.releaseTouch(keepWalk)
    document.body.classList.remove('phone-walk')
    this.controls.phoneWalk=false;this.controls.active=true
    this.controls.reset(keepWalk);if(resume)this.controls.mouse.resume()
    if(this.view.compact)this.presence.wake()
    else this.presence.fade()
    this.buttons()
  }
  private restoreSave(input:Save,park=false){
    try{
      if(park&&this.phone.recovery)this.w.resume(input,{recover:'parking',vehicle:this.phone.recovery.vehicle})
      else this.w.resume(input)
    }catch(error){
      // Never repair a malformed or unrelated file. The kernel exposes this
      // error only for validated saves which overlap replacement geometry.
      if(park&&this.phone.recovery){
        this.phone.recovery.failed=true
        this.open('saves')
      }else if(error instanceof VehicleRestoreError){
        const actor=input.state.actor
        const withDriver=actor.riding===error.vehicle||actor.transition?.host===error.vehicle
        this.phone.recovery={input,vehicle:error.vehicle,withDriver}
        this.open('saves')
      }else this.notice('无法恢复，文件无效或世界版本不同','info')
      return
    }
    this.close();this.atlas.update(true)
    this.notice(park?'进度已恢复，车辆已回泊位':'进度已恢复','check')
  }
  private save(){
    try{
      localStorage.setItem(this.phone.slot,JSON.stringify({at:Date.now(),place:this.w.place,save:this.w.save()}))
      return true
    }catch{this.notice('浏览器未允许本地保存，可以导出文件','info');return false}
  }
  private priorShot?:{muted:boolean;first:boolean}
  private showInterface(muted:boolean){
    if(muted)this.releaseMovement()
    this.muted=muted
    this.root.classList.toggle('unobstructed',muted)
    this.cache.play.hidden=muted
    this.cache.resume.hidden=!(muted&&this.view.compact)
  }
  private endCinema(){
    const prev=this.priorShot
    if(!prev)return
    this.view.cinema=false;this.view.first=prev.first;this.priorShot=undefined
    this.showInterface(prev.muted);this.buttons()
  }
  private act(action:string){
    if(this.editing)return
    const [name,id,partner]=action.split(':')
    const w=this.w,c=this.controls,v=this.view,p=this.phone,a=w.actor
    if(v.transit?.active){
      if(name==='escape')v.transit.skip()
      return
    }
    const send=(cmd:Cmd)=>{
      if(!c.active)this.close(false)
      if(v.transit?.begin(cmd,v.camera,v.reducedMotion))return
      w.request(cmd)
    }
    if(v.cinema&&['cinema','hud','escape','phone','map','help','camera','photo','use','cancel'].includes(name)){
      this.endCinema()
      if(['cinema','hud','escape'].includes(name))return
    }
    if(this.photo){
      if(['phone','map','help','escape','end-photo','photo-roll'].includes(name)){
        this.finder.leave()
        this.cache.play.hidden=this.muted
        if(name==='phone'||name==='photo-roll')this.open(name==='phone'?'home':'album')
        else c.mouse.resume()
      }else this.finder.act(name,id)
      return
    }
    if(action.startsWith(movementPrefix)){
      const id=action.slice(movementPrefix.length),frame=this.movement?.()
      if(c.active&&frame?.actions.some(a=>a.id===id&&!a.hold))frame.act(id,true)
      return
    }
    if(c.active&&this.community.action(name))return
    const refresh=()=>{this.buttons();if(p.page)p.show(p.page)}
    if(p.open&&name!=='dismiss')this.sound.click()
    if(p.open&&p.studio.input(name,id))return
    switch(name){
      case 'pace':this.notice(id==='walk'?'步行':'小跑','walk',850);break
      case 'escape':case 'phone-back':
        if(this.worldMap.open)this.close()
        else if(p.page==='footprints'&&p.stampOpen)p.albumAction('stamp-return')
        else if(p.recovery){p.recovery=undefined;p.show('saves')}
        else if(p.page==='album'&&p.gallery.zoomed)p.gallery.grid()
        else if(p.garageBack())break
        else if(p.page&&p.page!=='home')this.open(p.backPage)
        else if(p.open)this.close()
        else if(this.muted)this.act('hud')
        else if(v.holding)c.endShot(true)
        else this.open('settings')
        break
      case 'phone':p.open?this.close():this.open('home');break
      case 'dismiss':this.close();break
      case 'map':if(this.worldMap.open)this.close();else this.open('map');break
      case 'track':send({type:'track',id:action.slice('track:'.length)});break
      case 'untrack':send({type:'untrack'});break
      case 'addon':p.show('addon',id);break
      case 'invoke':send({type:'invoke',id});break
      case 'pair':case 'equip':send({type:'order',id,...partner&&{partner}});break
      case 'parcel-pin':if(w.state.parcel)send({type:'pin',p:[...w.state.parcel.p]});break
      case 'parcel-cancel':send({type:'parcel',op:'cancel'});break
      case 'parcel-collect':send({type:'parcel',op:'collect'});break
      case 'release-hand':if(id==='left'||id==='right')send({type:'drop',hand:id});break
      case 'device-swap':if(a.device&&!a.device.offhand&&freeGrip(w.defs.get(a.device.id)!))send({type:'swap'});break
      case 'activate':c.beginShot();break
      case 'aim':if(a.device)send({type:'aim',raised:!a.device.raised});break
      case 'device-alt':{
        const d=a.device
        if(!d)break
        if(d.kind==='blaster')send({type:'reload'})
        else if(d.kind==='prop'){if(!d.offhand)send({type:'swap'})}
        else {
          const zoom=w.state.devices?.[d.id]?.zoom??1
          send({type:'zoom',value:zoom<2?2:zoom<4?4:1})
        }
        break
      }
      case 'wall':case 'make-wall':
        if(name==='wall'?setPaper(id):p.gallery.apply())this.open('home')
        else this.notice('无法保存壁纸，请检查本地储存空间','info')
        break
      case 'inspect-shot':p.gallery.inspect(Number(id));break
      case 'album-grid':p.gallery.grid();break
      case 'stamp-tab':case 'stamp-open':case 'stamp-alerts':case 'stamp-frames':case 'stamp-erase':case 'stamp-return':p.albumAction(name,id);break
      case 'footprints':case 'wallpapers':case 'github':case 'shuttle':case 'album':case 'library':case 'powers':
      case 'missions':case 'gear':case 'home':case 'help':case 'settings':case 'garage':case 'rides':case 'activities':case 'saves':case 'closet':case 'models':case 'worlds':
        this.open(name);break
      case 'world':
        if(Object.hasOwn(manifest.maps,id)&&(id===w.def.id||this.save())){
          const u=new URL(location.href);u.searchParams.set('map',id);u.hash=''
          if(id===w.def.id)this.close();else location.assign(u.href)
        }
        break
      case 'directory':this.worldMap.toggleList(!c.usingPad&&!v.compact);break
      case 'district':this.worldMap.chooseDistrict(id);break
      case 'paper':this.worldMap.mapTool(id);break
      case 'pin':{
        const point=this.worldMap.pinPoint()
        if(point)send({type:'pin',p:point})
        break
      }
      case 'select':this.open('map',id);break
      case 'fleet-group':case 'unit':p.vehicle(id);break
      case 'seats':p.show('seats',id);break
      case 'locate-bike':send({type:'bell',id});break
      case 'room':this.openRoom();break
      case 'room-answer':if(this.inviting&&c.active)this.onRoomChoice?.(id);break
      case 'room-ride':if(c.active)c.onRoomRide?.();break
      case 'admission':this.onAdmission?.();break
      case 'atelier':this.onAtelier?.();break
      case 'skin':{
        if(c.active&&!this.photo)send({type:'appearance',...this.skins.step(w.state.appearance,v.wardrobe.entries,id==='previous')})
        break
      }
      case 'wear':{
        const style=p.studio.selection
        if(style)send({type:'appearance',...style,...style.model==='human'&&{headwear:style.headwear??'auto'}})
        break
      }
      case 'orientation':if(v.compact)turnScreen();break
      case 'camera':v.first=!v.first;refresh();break
      case 'sound':this.sound.toggle();refresh();break
      case 'assist':v.assist=!v.assist;refresh();break
      case 'interface':
        this.presence.toggle();p.guided=this.presence.guided;refresh();break
      case 'quality':
        if(p.automatic){p.automatic=false;v.scale=1}
        else if(v.scale>.96)v.scale=.7
        else{p.automatic=true;v.scale=v.software?.72:1}
        v.resize();refresh();break
      case 'minimap':p.minimap=this.presence.toggleMap();this.lastMap=0;refresh();break
      case 'autodrive':
        if(this.photo)break
        if(!c.active)this.close(false)
        if(!c.driver.active&&a.riding&&!this.atlas.destination){this.open('map');break}
        this.notice(c.toggleDrive(),'nav',2200)
        break
      case 'cinema':
        if(this.photo||a.transition||w.state.football||a.device)break
        if(!c.active)this.close(false)
        this.priorShot={muted:this.muted,first:v.first}
        v.cinema=true;v.first=false
        this.showInterface(true);this.trailVisible(false)
        break
      case 'hud':this.showInterface(!this.muted);break
      case 'photo':
        this.close(this.walkingPhone,false);c.mouse.suspend()
        this.finder.enter();this.cache.play.hidden=true;break
      case 'save':
        if(this.save()){p.show('saves');this.notice('已保存到当前浏览器','check')}
        break
      case 'restore':{
        const stored=p.saved()
        if(stored)this.restoreSave(stored.save)
        break
      }
      case 'ride-reset':
        if(a.riding&&!a.transition)p.show('rideReset')
        break
      case 'ride-reset-confirm':
        if(p.page==='rideReset'&&a.riding===id&&!a.transition){
          c.driver.cancel()
          send({type:'recoverRide',id})
        }
        break
      case 'recover-vehicle':
        if(p.page==='saves'&&p.recovery&&!p.recovery.failed)this.restoreSave(p.recovery.input,true)
        break
      case 'cancel-recovery':
        p.recovery=undefined;p.show('saves')
        break
      case 'outdated':this.notice('请使用匹配的地图版本打开','info');break
      case 'export':fileJson('五山状态',w.save());break
      case 'record':fileJson('五山操作',w.recording);break
      case 'import':this.cache['restore-file'].click();break
      case 'lock':c.lock();break
      case 'inspect':
        if(p.open)this.close()
        v.debug=!v.debug;this.cache.diagnostic.hidden=!v.debug;break
      case 'swap':case 'reverse':case 'dribble':case 'rotate':{
        const d=a.dribble
        if(d){
          if(name==='reverse'||name==='swap')send({type:'dribble',mode:d.mode,side:d.side===1?-1:1})
          else send({type:'dribble',mode:d.mode==='hold'?'auto':'hold'})
        }else if(name==='rotate'||name==='reverse')c.rotate(name==='rotate'?-Math.PI/2:Math.PI/2)
        break
      }
      case 'start':send({type:'action',id});break
      case 'bus-stop':p.stop(Number(id));break
      case 'bus-call':w.request({type:'summon',id:shuttleId,pickup:Number(id)});break
      case 'bus-hail':send({type:'summon',id:shuttleId,pickup:'hail'});break
      case 'bus-cancel':w.request(a.seated?.host===shuttleId?{type:'stand',at:'cancel'}:{type:'summon',id:shuttleId,pickup:'cancel'});break
      case 'bus-exit':w.request({type:'stand',at:Number(id)});break
      case 'bus-pin':{
        const at=platform(shuttleId,Number(id))
        if(at)send({type:'pin',p:[...at]})
        break
      }
      case 'summon':send({type:'summon',id,keepRoute:true});break
      case 'travel':case 'mark':case 'grab':case 'right':case 'ride':send({type:name,id});break
      case 'passenger':case 'cart-seat':send({type:'sit',id});break
      case 'take-seat':{const key=w.seatChoice()?.seat.slot;if(key)send({type:'sit',id:key});else this.notice(reasons['seat-blocked']);break}
      case 'panel':{
        const panel=w.panelFocus()
        if(panel)send({type:'panel',id:panel.id,open:panel.open})
        break
      }
      case 'football':
        if(w.state.football?.drill&&['leave','reset','penalty','free-kick'].includes(id)){
          this.releaseTouch();c.reset()
        }
        if(id==='training'||id==='friendly'||id==='challenge'&&w.state.football?.phase==='huddle')send({type:'football',op:'play',level:id})
        else if(id==='practice'||id==='invite'||id==='start'||id==='leave'||id==='reset'||id==='call'||id==='challenge'||id==='penalty'||id==='free-kick')send({type:'football',op:id})
        break
      case 'foot':if(id==='layout')c.switchFootballKeys();else c.soccer(id);break
      case 'badminton':send({type:'badminton',op:w.defs.get(id)?.court?.partner?.seat?'invite':'start',id});break
      case 'singles':
        if(id==='training'||id==='friendly'||id==='challenge'){
          this.releaseTouch();c.reset()
          send({type:'badminton',op:'start',level:id,id:partner??w.state.badminton?.venue})
        }
        break
      case 'clear':case 'net-drop':case 'smash':c.swing(name==='net-drop'?'drop':name);break
      case 'transfer':c.transfer();break
      case 'crouch':if(!a.seated&&!a.riding&&!a.transition)send({type:'crouch',low:!a.stance?.low});break
      case 'lift':{const e=w.basketFocus()??w.focus();if(e?.grip)send({type:'grab',id:e.id});break}
      case 'toggleTow':case 'unhook':case 'stow':case 'stand':case 'jump':case 'use':case 'bell':case 'serve':case 'back':case 'recover':case 'drop':case 'cancel':case 'unmark':
        send({type:name});break
      case 'weather':
        if(isClimate(id))send({type:'weather',mode:id})
        else this.open('weather')
        break
      case 'cycle':if(isPace(id))send({type:'cycle',pace:id});break
      case 'season':if(isSeason(id))send({type:'season',value:id});break
      case 'time':send({type:'time',hour:Number(id)});break
    }
  }
  private showModel(id:string|undefined,start:number){
    const e=id&&this.w.defs.get(id)
    if(!e||!e.ride)return
    this.badge={id:e.id,start}
    const el=this.cache['vehicle-title'],model=vehicleTitle(e)
    el.querySelector('strong')!.textContent=model.name
    el.querySelector('small')!.textContent=model.category
  }
  private rideLabel(){
    const {badge,w}=this,el=this.cache['vehicle-title']
    if(!badge)return
    const frame=w.actor.riding===badge.id&&!w.actor.transition?titleFrame(badge.start,w.state.tick):undefined
    if(!frame){el.hidden=true;this.badge=undefined;return}
    el.hidden=this.muted||this.photo
    el.style.opacity=frame.opacity.toFixed(3)
    el.style.setProperty('--rise',frame.slide.toFixed(1)+'px')
  }
  notice(message:string,glyph:Icon='info',ms=1850){
    const now=performance.now()
    if(this.muted||this.photo||this.previousNote?.text===message&&now<this.previousNote.until)return
    this.previousNote={text:message,until:now+ms+1100}
    const el=this.cache.messages
    if(this.dismiss)clearTimeout(this.dismiss)
    el.innerHTML=ico(glyph)+esc(message)
    el.classList.add('show')
    this.dismiss=window.setTimeout(()=>el.classList.remove('show'),ms)
  }
  private receive(e:Fact){
    const w=this.w,d=e.data
    switch(e.type){
      case 'football.goal':if(d?.practice)this.football.goal();break
      case 'football.ended':if(d?.reason==='blocked')this.notice('发球区有障碍，清空后再试','info');break
      case 'shuttle.pickup':if(this.phone.page!=='shuttle')this.notice('小巴将在'+d?.stop+'等你','bus',2800);break
      case 'shuttle.hailed':this.notice('司机看到你了','hand',1600);break
      case 'shuttle.halted':this.notice('小巴已停靠','bus',1800);break
      case 'shuttle.destination':if(this.phone.page!=='shuttle')this.notice('在'+d?.stop+'下车','flag',2100);break
      case 'shuttle.boarding':this.notice('紫荆小巴 · 下一站 '+d?.next,'garage',2400);break
      case 'shuttle.departed':if(e.target==='player'&&!d?.initial)this.notice('下一站 · '+d?.next,'garage',2200);break
      case 'shuttle.requested':this.notice('收到，停车后下车','garage',1450);break
      case 'shuttle.arrived':
        if(e.target==='player'){
          const key=this.controls.usingPad?'　Y 下车':this.view.compact?'':'　E 下车'
          this.notice('到站 · '+d?.stop+(w.state.vehicles[e.subject]?.service?.drop!==undefined?'':key),'garage',3200)
        }
        else if(w.state.vehicles[e.subject]?.service?.pickup!==undefined&&w.state.vehicles[e.subject].service!.pickup===w.state.vehicles[e.subject].service!.stop&&
             !enRoute(e.subject,w.state.vehicles[e.subject].service!,w.actor.p))
          this.notice('小巴已到'+d?.stop,'garage',3500)
        break
      case 'shuttle.blocked':if(e.target==='player')this.notice(d?.reason?'踏步受阻，暂时无法下车':'前方受阻，已停车','garage');break
      case 'vehicle.mounted':this.showModel(e.target,e.tick);break
      case 'toy.launched':{
        const aim=this.cache.sight
        if(!aim.hidden&&!matchMedia('(prefers-reduced-motion:reduce)').matches)
          aim.animate([{scale:'1'},{scale:'1.42',offset:.24},{scale:'1'}],{duration:148})
        break
      }
      case 'device.interrupted':
        if(d?.reason==='obstructed')this.notice('前方有遮挡','hand',1100)
        break
      case 'parcel.ordered':
        this.notice('包裹正在送来','unbox',1220);break
      case 'parcel.collected':this.sound.click();break
      case 'command.rejected':
        if(d?.cmd==='football'&&['cooldown','football-too-far','not-playing'].includes(String(d.reason)))break
        if(d?.reason==='not-in-cover')break // live route already shown
        if(d?.reason==='empty-device'){
          const key=this.controls.usingPad?'RB　':this.view.compact?'':'R　'
          this.notice(key+'装填软弹','right',1350);break
        }
        if(!this.presence.guided&&['already-full','not-grounded','return-pending','empty-hands','not-seated'].includes(String(d?.reason)))break
        if(d?.reason==='racket-busy'||d?.reason==='device-busy'||(w.actor.device&&d?.reason==='cooldown'))break
        if(d?.reason!=='nothing-in-reach'&&d?.reason!=='in-transition'||this.presence.guided)
          this.notice(reasons[String(d?.reason)]||'当前无法操作','info',1550)
        break
      case 'ui.notice':if(this.presence.guided||this.controls.usingPad||w.challenge)this.notice(String(d?.text),'pin',2200);break
      case 'actor.blocked':
        if(d?.reason==='dismount')this.notice('本活动设置了车辆边界','garage')
        break
      case 'actor.travelled':case 'author.committed':case 'author.rolled-back':
        this.cache.messages.classList.remove('show')
        this.cache.score.classList.remove('show')
        this.atlas.update(true)
        break
      case 'vehicle.recovered':
        this.atlas.update(true)
        this.notice(d?.close?'车辆已移到附近':'车辆已回到原车位','garage')
        break
      case 'vehicle.summoned':{
        const near=d?.close??(dist(w.actor.p,w.position(e.subject))<3)
        const title=w.defs.get(e.subject)!.name
        if(!near){
          const cab=w.defs.get(e.subject)?.ride?.cabin
          this.notice((w.defs.get(e.subject)?.view?.badge?.name??title)+(cab?'已到路边':'已停在附近'),cab?'car':w.defs.get(e.subject)?.ride?.cart?'cart':'bike')
        }
        break
      }
      case 'gate.blocked':{
        const door=w.defs.get(e.subject)
        if((door?.slide?.manual||door?.ride?.basket?.tailgate)&&dist(w.actor.p,w.position(door.id))<3){
          const reason=e.target==='player'?'往后退一点':(w.defs.get(e.target??'')?.name??'物件')+'挡住了门'
          this.notice((door.ride?'尾板':door.name)+'受阻，'+reason,'hand')
        }
        break
      }
      case 'cargo.interrupted':
        if(d?.reason!=='cancelled')this.notice(w.actor.held?'没放稳，物品还在手上':w.basketContents(e.subject!).includes(e.target!)?'已装好，驾驶位旁需要留出空间':'没放稳，看看车旁','hand',1750)
        break
      case 'transfer.blocked':this.notice('通道被挡住了');break
      case 'grip.obstructed':this.notice('物件被挡住了','axes',1250);break
      case 'navigation.arrived':
        if(this.presence.guided&&e.target!==w.actor.preferred)this.notice('已到达'+w.targetName(e.target!),'pin')
        break
      case 'ring.scored':
        if(!this.presence.guided&&!w.challenge)break
        this.pointsUntil=w.state.tick+147
        this.cache.score.innerHTML=ico('target')+'<b>命中</b><span>第 '+Object.values(w.state.points).reduce((k,v)=>k+v,0)+' 球</span>'
        this.cache.score.classList.add('show');break
      case 'football.restart':case 'scrimmage.accepted':case 'scrimmage.started':
        // The teams' walk-in is long enough for the touch pad to fade.
        if(this.view.compact)this.presence.wake()
        break
      case 'scrimmage.interrupted':
        if(d?.reason==='left-court')this.notice('已离开门廊，组队取消','info',2000)
        else if(d?.reason&&d.reason!=='cancelled')this.notice('场地被挡住了，等一下再组队','info',2200)
        break
      case 'activity.completed':{
        const activity=w.def.actions.find(x=>x.id===e.subject)
        if(activity?.scrimmage)break
        const mark=activity?.result&&attemptText(w.def.rules,activity,w.events.trace(e.id,3).path)
        const title=activity?.title??'挑战完成'
        this.notice(mark?title+' · '+mark:activity?'挑战完成 · '+title:title,'medal',mark?3100:4200)
        break
      }
      case 'activity.expired':this.notice('时间到 · 本次完成 '+d?.count,'timer',3600);break
    }
  }
  private optics(){
    const {view:v,cache:c,w}=this,d=w.actor.device,shot=v.album.lastCapture
    const age=performance.now()-shot
    const finder=!!(d&&d.kind==='camera'&&(v.looking||age<205))&&!this.paused
    c.lens.toggleAttribute('hidden',!finder)
    if(finder){
      c.lens.classList.toggle('exposing',age<138)
      const label=c.lens.querySelector('span')!,zoom=(w.state.devices?.[d!.id]?.zoom??1)+'×'
      if(label.textContent!==zoom)label.textContent=zoom
    }
    const bead=d?.kind==='blaster'&&d.raised&&!this.paused?v.bead():undefined
    c.sight.toggleAttribute('hidden',!bead)
    if(bead){
      c.sight.style.left=bead.x+'%';c.sight.style.top=bead.y+'%'
      c.sight.classList.toggle('empty',!bead.left)
    }
  }
  private movementInteraction(frame:MovementHUD){
    const c=this.cache,compact=this.view.compact
    const tip=compact?'':frame.actions.filter((a,i)=>!a.hold&&a.context!==false&&
      (!i||a.context||a.id==='rear')).map(a=>btn(movementPrefix+a.id,a.icon,a.label,
      '<strong>'+esc(a.label)+'</strong>'+(a.key?'<kbd>'+esc(a.key)+'</kbd>':''),'context')).join('')
    c.interaction.classList.toggle('signal',!!tip)
    setHTML(c.interaction,tip)
    setHTML(c.keys,compact?'':hints(frame.actions.filter(a=>a.key).map(a=>[esc(a.key),a.label])))
    setHTML(c.status,frame.speed!==undefined&&Number.isFinite(frame.speed)?speedometer(frame.speed,frame.vehicle??''):'')
    setHTML(c.goal,'')
    c.hold.hidden=true
    c['mark-center'].classList.remove('active')
    c.play.classList.remove('pad-court')
    if(compact){
      // Preserve the campus driving layout. The largest control brakes,
      // even when the first keyboard prompt is the option to dismount.
      const actions=frame.actions.filter(a=>a.touch!==false)
      const brake=actions.findIndex(a=>a.hold&&a.id==='brake')
      if(brake>0)actions.unshift(...actions.splice(brake,1))
      actions.splice(touchSlots.length)
      this.releaseMovement(actions)
      setHTML(c['touch-buttons'],actions.map((a,i)=>
        touch(movementPrefix+a.id,a.icon,a.short??a.label,touchSlots[i],a.hold)).join(''))
      c.stick.hidden=false
    }
  }
  private interaction(){
    if(this.movementFrame)return this.movementInteraction(this.movementFrame)
    const w=this.w,a=w.actor,c=this.cache,v=this.view
    const item=a.held?w.defs.get(a.held)!:null,bike=a.riding?w.defs.get(a.riding)!:null
    const guided=this.presence.guided||this.controls.usingPad
    const greeting=w.society.errands.greeting()
    const person=greeting?.id??w.society.touch()
    // Teach the second interaction once, at the handle. No per-frame
    // boarding probe while exploring the rest of campus or in a match.
    const cartHint=!guided&&!v.compact&&!person&&!item&&!bike&&!a.transition&&!a.seated&&
      (this.cartHintUntil===undefined||this.cartHintUntil>w.state.tick)&&
      this.pushCarts.some(id=>dist(a.p,w.position(id))<2.25)
    const hail=!person&&!item&&!bike&&w.hailable()
    const shuttle=w.state.vehicles[shuttleId]?.service
    const meeting=shuttle&&(shuttle.hail||shuttle.pickup===shuttle.stop)&&!journey(shuttleId,shuttle).moving&&
      !a.seated&&!a.riding&&!a.transition&&!item&&dist(a.p,w.position(shuttleId))<4
    const cabinet=w.rhythm.focus(w)
    const controlsNeeded=guided||v.compact||!!person||cartHint||!!hail||meeting
    const focus=controlsNeeded?w.focus():undefined,vehicle=bike?w.state.vehicles[bike.id]:null
    const panel=controlsNeeded?w.panelFocus():undefined,storage=controlsNeeded?w.storageFocus():undefined
    const loading=item&&controlsNeeded?w.loadingFocus():undefined
    const panelLabel=panel?(panel.open?'打开':'关上')+panel.name:''
    const fallen=!w.binRide.seat&&fallenInReach(w.state,w.physics)
    const bin=w.binRide.seat?.id??w.binRide.target()
    const nearbySeat=controlsNeeded?w.seatChoice()?.seat:undefined
    const canSit=!cabinet&&nearbySeat&&w.chooseSeat(focus,nearbySeat)
    const portable=canSit&&focus?.grip
    const retrieve=controlsNeeded?w.basketFocus():undefined
    const game=w.challenge,b=w.state.badminton,racket=a.racket
    const court=w.courtPartner
    const foot=w.football.context(),actions=foot&&footballActions(foot)
    const feed=racket&&(!racket.shuttle||racket.landed!==undefined)
    const shooting=!!a.dribble||item?.tags?.includes('basketball')
    const auto=w.state.returnAt>w.state.tick
    const action=w.actions.find(x=>x.zone)
    const holding=v.holding&&item
    let label='',key='E',symbol:Icon='hand',cmd='use',commands:string[][]=[]
    if(a.loading){
      label='取消装载';cmd='cancel';key='X';commands=[['X',label]]
    }else if(a.righting){
      label='松手';key='X';cmd='cancel';commands=[['X','松手']]
    }else if(a.transition){
      label=a.transition.reversing?'退回中':a.transition.inCart?a.transition.kind==='mount'?'坐进车筐':'迈出车筐':a.transition.cart?'握住推把':({mount:'上车中',dismount:'下车中',sit:'落座中',stand:'起身中'})[a.transition.kind]
      key='X';cmd='cancel';commands=[['X','取消动作']]
    }else if(a.seated){
      const service=w.state.vehicles[a.seated.host]?.service
      label=service?journey(a.seated.host,service).action:w.defs.get(a.seated.host)?.ride?'下车':'起身';commands=[['鼠标','环顾'],['E',label],['C','视角']]
    }else if(greeting){
      label=greeting.text;commands=[['E','交谈']]
    }else if(fallen){
      label=tooClose(w.state,w.physics,fallen)?'退半步再扶正':w.state.collection!.train.includes(fallen)?'扶正整队':'扶正垃圾桶'
      commands=[['E',label]]
    }else if(bin){
      label=w.binRide.seat?'钻出垃圾桶':w.binRide.shared?.occupied(bin)?'桶里有人':'钻进垃圾桶'
      symbol=w.binRide.seat?'up':'bench'
      commands=[['E',label],['C','视角']]
    }else if(cabinet){
      label=cabinet.side?'右机 · 演奏':'左机 · 演奏';symbol='game';commands=[['E',label]]
    }else if(canSit){
      label=nearbySeat.entry?'乘坐':'坐下';commands=[['E',label],...(portable?[['G','搬长凳']]:[]),['鼠标','环顾']]
    }else if(vehicle&&bike){
      const cart=bike.ride?.cart
      label=cart&&!vehicle.cartSeat?'松手':'下车';symbol=cart?'cart':'garage'
      commands=vehicle.cartSeat?[['W','蹬地'],['A D','拖脚转向'],['S','脚刹 / 倒蹬'],['空格','刹停'],['E','下车']]:
        cart?[['W S','推拉'],['A D','转向'],['Shift','推跑'],['空格','刹车'],['E','松手']]:[['W S','加减速'],['A D','转向'],['空格','刹车'],['B',bike.ride?.cabin?'鸣笛':'响铃'],['E','下车']]
      if(w.state.collection)commands.push(['T',w.state.collection.enabled?'停止接桶':'开启接桶'])
      if(w.state.collection?.train.length)commands.push(['Y','松尾桶'])
    }else if(loading){
      label=loading.board?'装好上车':'放进车斗';symbol='garage'
      commands=[['E',label],['G','原地放下'],['左键','投出']]
    }else if(item){
      label=storage?.inside?'放入'+storage.name:'放下'+item.name;symbol=shooting?'ball':'hand'
      commands=a.device?[['左键',a.device.kind==='camera'?'拍照':a.device.kind==='prop'?'使用':'发射'],
        ['Q',a.device.kind==='camera'?'取景':a.device.kind==='prop'?'举起':'瞄准'],
        ...a.device.kind==='prop'?[]:[['R',a.device.kind==='camera'?'变焦':'装填']],
        ...freeGrip(item)&&!a.device.offhand?[['Y','换手']]:[],['G','放下']]:racket?[['左键',feed?'发球':'高远'],['R','吊球'],['B','扣杀'],['G','放下']]:shooting?[['按住左键','蓄力投篮'],...(a.dribble?[['R',a.dribble.mode==='hold'?'运球':'抱稳'],['Q','换手']]:[['拖动','瞄准']]),['E','放下']]:
        [['Q R','转向'],['长按左键','投出'],['E','放下']]
    }else if(focus){
      label=(focus.ride?.cart?'推车 · ':focus.ride?.cabin?'驾驶':focus.ride?w.state.vehicles[focus.id].fall?'扶起':'骑上':'拿起')+focus.name;symbol=focus.ride?.cart?'cart':focus.ride?.cabin?focus.tags?.includes('coach')?'bus':'car':focus.ride?'bike':'grab'
    }else if(panel){
      label=panelLabel;cmd='panel'
    }else if(person){
      label='和'+w.targetName(person)+'聊聊'
    }else if(hail){
      label='招手拦车';symbol='hand'
    }else if(game?.item){
      const ball=w.defs.get(game.item)?.body?.shape==='ball'
      symbol=ball?'ball':'grab';key='B';cmd='serve';label=ball?'回球':'取回器材'
      if(auto){label+='中 '+((w.state.returnAt-w.state.tick)/HZ).toFixed(1)+' s';cmd='';key=''}
    }else if(action&&!game){symbol=action.icon;label='手机 · '+action.title;cmd='phone';key='P'}
    const floor=w.floorTransfer
    if(floor&&!greeting){
      label=floor.label;key='E';cmd='travel:'+floor.id;symbol='door'
      commands=[['E',label]]
    }else if(court&&!greeting){
      label='找'+(court.court?.partner?.name??'球友')+'约球';key='E';cmd='badminton:'+court.id;symbol='game'
      commands=[['E','找球友'],['P','手机']]
    }
    if(b){
      label='';cmd=''
      commands=[['J','高远'],['R','轻吊'],['K','扣杀'],['X','结束']]
    }
    if(foot?.available&&(foot.training||foot.play)){
      label='';cmd=''
      const classic=this.controls.footballKeys.classic
      const shot=[classic?'D':'K','射门']
      commands=actions==='watch'?[]:actions==='shoot'?[shot]:
        [[classic?'S':'J',foot.challenge?'抢断':foot.kick?'传球':'要球'],shot,[classic?'W':'I','直塞'],[classic?'A':'O','高传']]
      commands.push(['Q','看球'],foot.play?['X','结束']:['B','回球'])
    }
    if(guided&&a.tether)commands=[['左键 / 右键','各手持索'],['W / S','收放'],['A / D','转向'],['空格',a.tether.other?'松开双索':'接索']]
    if(guided&&!commands.length)commands=[['WASD','移动'],['鼠标','环顾'],['Shift','跑'],['空格','跳跃'],['Ctrl',a.stance?.low?'起身':'蹲下'],['C','视角']]
    const seatCart=!fallen&&focus?.ride?.cart&&!a.tether&&!a.held&&!a.riding&&!a.transition&&!a.seated&&!a.righting&&!panel&&!w.society.dialogue?.other
    const passenger=nearbySeat?.entry&&!a.tether&&!panel&&!seatCart&&!a.righting&&!w.society.dialogue?.other?nearbySeat:undefined
    if(guided&&passenger)commands=canSit?[['E','乘坐'],['P','手机选座']]:[['E',focus?.ride?'驾驶':label],['F','乘坐'],['P','手机选座']]
    const showCart=cartHint&&seatCart&&!retrieve
    if(showCart)this.cartHintUntil??=w.state.tick+6*HZ
    if((guided||showCart)&&seatCart)commands=[['E','推车'],['F','坐进车筐'],...guided?[['Shift','推跑']]:[]]
    if(guided&&retrieve)commands.push(['G','取出'+retrieve.name])
    if(guided&&panel&&cmd!=='panel')commands.push(['F',panelLabel])
    if(guided&&game)commands.push(['X','结束'])
    const parcel=!!w.parcelPrompt()&&!w.state.football&&!b
    if(parcel){label='打开包裹';key='E';symbol='unbox';cmd='parcel-collect'}
    const ride=this.roomRide?.()
    if(ride){
      cmd='room-ride';label=ride.text;key='F';symbol=ride.seated?'up':'bench'
      commands=[]
    }
    const signal=!!ride||!!bin||!!(cmd==='use'&&(hail&&symbol==='hand'||meeting&&canSit&&nearbySeat?.host===shuttleId))
    c.interaction.classList.toggle('signal',signal||!!cabinet)
    // Arrival can outlast the touch idle timer. The actual interaction
    // must be tappable as soon as the driver stops or a parcel lands.
    if((signal||parcel||cabinet)&&v.compact&&!this.phone.open)this.presence.wake()
    const padSport=this.controls.usingPad&&this.controls.padSport
    const padCourt=padSport==='badminton'||padSport==='basketball'
    c.play.classList.toggle('pad-court',padCourt)
    if(this.controls.usingPad){
      const bindings:Record<string,string>={
        WASD:'左摇杆',鼠标:'右摇杆',Shift:'A',空格:vehicle?'RB':'X',Ctrl:'LS',C:'视图',
        E:'Y',F:'→',G:'↓',X:'B',P:'↑',B:vehicle?'LS':'←',R:'RB',Q:a.device?'LT':'LB',Y:'LB',
        W:'RT',S:'LT','W S':'RT / LT','A D':'左摇杆','A / D':'左摇杆','Q R':'LB / RB',拖动:'右摇杆',
        左键:'RT',按住左键:'按住 RT',长按左键:'按住 RT','左键 / 右键':'LT / RT','W / S':'左摇杆'
      }
      key=cmd==='panel'?'→':bindings[key]??key
      if(a.water?.swimming)commands=[['左摇杆','游动'],['X','上浮'],['LS','下潜'],['右摇杆','环顾']]
      else if(padSport==='football')commands=[] // The pitch owns its own prompts, including set pieces.
      else if(padSport==='badminton'){
        label=''
        commands=[[feed||b?.phase==='serve'?'A':'Y',feed||b?.phase==='serve'?'发球':'高远'],['B','吊球'],['X','扣杀'],['RB','跳跃'],['RT','冲刺'],['↓',b?'结束':'放下']]
      }else if(padSport==='basketball'){
        if(item&&!storage&&!loading&&cmd==='use')label=''
        if(cmd==='serve')key='A'
        commands=item?[['按住 X','蓄力投篮'],...(a.dribble?[['LT','抱稳'],['右摇杆横拨','换手']]:[]),['RT','冲刺'],['↓','放下']]:
          [['A','回球'],['RT','冲刺']]
        if(game)commands.push(['B','结束'])
      }else commands=commands.map(([k,t])=>[bindings[k]??k,t])
    }
    const tip=(ride||!(court||foot?.canAsk||foot?.training||w.state.football)&&(guided||cabinet||greeting||person&&cmd==='use'&&!item&&!canSit&&!focus))&&label&&!holding&&(this.controls.usingPad||!v.compact||!cmd)?btn(cmd,symbol,label,'<strong>'+esc(label)+'</strong>'+(key?'<kbd>'+esc(key)+'</kbd>':''),'context'):''
    setHTML(c.interaction,tip)
    if(v.compact){
      const swim=a.water?.swimming
      const rise=swim?touch('surface','up','上浮','minor',true):touch('jump','jump','跳跃','minor')
      const main=floor&&!greeting?touch(cmd,symbol,label,'primary'):a.loading?touch('cancel','close','取消','primary'):loading?touch('use','garage',label,'primary'):a.tether&&!a.grounded?touch('transfer','send',a.tether.other?'脱离':'接索','primary'):a.righting?touch('cancel','close','松手','primary'):a.transition?touch('cancel','close','取消','primary'):a.seated?touch('use','up',label,'primary'):canSit?touch('use','hand',label,'primary'):vehicle?touch('brake','brake','刹车','primary',true):item?touch('shoot',shooting?'ball':'send',shooting?'投篮':'投出','primary',true):
        cmd&&label?touch(cmd,symbol,seatCart&&cmd==='use'?'推车':label,'primary'):swim?touch('surface','up','上浮','primary',true):touch('jump','jump','跳跃','primary')
      const minor=a.loading||a.righting||a.transition||a.seated||retrieve&&focus?.id===retrieve.id?'':retrieve?retrieve.body?.shape==='box'?touch('lift','grab','取袋','minor'):touch('lift','ball','取球','minor'):portable?touch('lift','grab','搬动','minor'):vehicle?touch('use',bike?.ride?.cart?'cart':'garage',bike?.ride?.cart&&!vehicle.cartSeat?'松手':'下车','minor'):item?touch('drop','hand',storage?.inside?'放入':'放下','minor'):
        label&&cmd?rise:''
      const lineReady=w.state.appearance?.reel&&!seatCart&&!passenger&&!a.righting&&!a.transition&&!a.seated&&!swim&&!vehicle&&!item&&!a.device
      const wrists=lineReady?touch('tether-left','go','左索','rise',true)+touch('tether','go','右索','alt',true):''
      const alt=a.loading||a.righting||a.transition||a.seated?'':seatCart?touch('cart-seat:'+focus.id,'bench','坐进车','alt'):passenger&&!canSit?touch('passenger:'+passenger.slot,'bench','乘坐','alt'):swim?touch('dive','down','下潜','alt',true):panel&&cmd!=='panel'?touch('panel','hand',panelLabel,'alt'):vehicle?touch('bell','horn',bike?.ride?.cabin?'鸣笛':'响铃','alt'):item&&!shooting?touch('rotate','right','转向','alt'):item&&shooting?touch('jump','jump','跳跃','alt'):''
      const take=vehicle&&w.state.collection&&!a.transition?touch('toggleTow','cart',w.state.collection.enabled?'停接':'接桶',w.state.collection.train.length?'ball-action':'rise'):''
      const lift=vehicle&&w.state.collection?.train.length?touch('unhook','down','松尾桶','rise'):swim&&item?touch('surface','up','上浮','rise',true):''
      const squat=a.righting||a.seated||a.transition||swim||vehicle||lineReady&&(minor||!a.grounded)?'':touch('crouch',a.stance?.low?'up':'down',a.stance?.low?'起身':'蹲下',lineReady?'minor':'rise')
      const dribble=a.dribble&&!swim?touch('dribble',a.dribble.mode==='hold'?'ball':'grab',a.dribble.mode==='hold'?'运球':'抱稳','ball-action')+
        touch('swap',a.dribble.side===1?'left':'right','换手','ball-action swap'):''
      const d=a.device,photo=d?.kind==='camera',prop=d?.kind==='prop'
      const device=d&&!swim?touch('activate',photo?'shutter':prop?'hand':'target',photo?'拍照':prop?'使用':'发射','primary')+
        touch('aim',photo?'focus':prop?'up':'cross',d.raised?'放低':photo?'取景':prop?'举起':'瞄准','minor')+
        (prop?item&&freeGrip(item)&&!d.offhand?touch('device-swap','right','换手','alt'):''
          :touch('device-alt',photo?'search':'right',photo?'变焦':'装填','alt'))+touch('jump','jump','跳跃','rise')+
        touch('drop','hand','放下','ball-action')+touch('crouch',a.stance?.low?'up':'down',a.stance?.low?'起身':'蹲下','ball-action swap'):''
      const practice=racket&&!swim?touch('clear','up',feed?'发球':'高远','primary')+
        touch('net-drop','send','吊球','minor')+touch('smash','down','扣杀','alt')+touch('jump','jump','跳跃','rise')+
        touch('drop','hand',storage?.inside?'放入':'放下','ball-action')+touch('crouch',a.stance?.low?'up':'down',a.stance?.low?'起身':'蹲下','ball-action swap'):''
      const walkIn=w.state.social?.intro&&!d?touch('jump','jump','跳跃','primary')+
        touch('crouch',a.stance?.low?'up':'down',a.stance?.low?'起身':'蹲下','minor'):''
      const playing=foot?.play
      const sport=foot?.phase==='invite'||w.state.football&&!playing?' ':
        foot?.drill?(actions==='watch'?'':touch('shoot','ball','射门','primary',true))+touch('football:reset','ball','重来','minor')+
          (foot.drill==='penalty'?touch('football:free-kick','up','任意球','alt'):touch('football:penalty','up','点球','alt')):
        playing&&actions!=='all'?(actions==='shoot'?touch('shoot','ball','射门','primary',true):'')+
          touch('foot:find','focus','看球','rise')+touch('football:leave','close','离场','ball-action'):
        foot?.canAsk&&!foot.training?touch('football:invite','game','约球','primary')+
          (foot.kick||foot.carrying?touch('football:practice','ball','踢球','alt'):rise):
        foot&&!foot.training&&!playing&&(foot.carrying||foot.available&&foot.distance<1.82)?
          touch('football:practice','ball','踢球','primary')+rise+
          (foot.carrying?touch('drop','down','放下','alt'):touch('lift','grab','抱球','alt')):
        foot?.available&&(playing||foot.training)?
        (playing||foot.distance<2.9?touch('shoot','ball','射门','primary',true):touch('football:reset','ball','回球','primary'))+
        (playing||foot.kick?touch('foot:use','send',foot.challenge?'抢断':foot.kick?'传球':'要球','minor'):rise)+
        (playing?touch('foot:through','up','直塞','alt'):foot.canAsk?touch('football:invite','game','约球','alt'):touch('football:leave','close','结束','alt'))+
        (foot.training&&foot.zone?touch('football:penalty','up','点球','rise'):playing||foot.kick?touch('foot:find','focus','看球','rise'):'')+
        (playing?touch('football:leave','close','离场','ball-action')+touch('foot:loft','up','高传','ball-action swap'):foot.kick?touch('lift','grab','抱球','ball-action')+touch('football:reset','ball','回球','ball-action swap'):''):''
      setHTML(c['touch-buttons'],ride?touch('room-ride',symbol,ride.text,'primary')+(ride.seated?'':rise):parcel?touch('parcel-collect','unbox','打开包裹','primary')+rise:sport||walkIn||(court&&!greeting?touch('badminton:'+court.id,'game','约球','primary')+rise:b?.phase==='finished'||b?.phase==='invite'||b?.entry?'':b?touch('clear','up',b.phase==='serve'&&b.server==='player'?'长发球':'高远','primary'+(b.ready?' ready':''))+
        touch('net-drop','send',b.phase==='serve'&&b.server==='player'?'短发球':'吊球','minor')+touch('smash','down','扣杀','alt')+touch('jump','jump','跳跃','rise'):device||practice||main+minor+(wrists||alt)+take+lift+squat+dribble))
      // Use the existing controls as contact feedback. This is still
      // legible when the arms are outside a portrait first-person view.
      const group=c['touch-buttons'],reel=a.tether,other=reel?.other??reel?.next
      for(const side of ['left','right'] as const){
        const cable=reel&&(wrist(reel)===side?reel:other&&(other.hand??spare(reel))===side?other:undefined)
        const state=cable?connected(cable,w.state.tick)?cable.tension>2?'taut':'caught':'fired':undefined
        if(state!==group.dataset[side]){
          if(state)group.dataset[side]=state
          else delete group.dataset[side]
        }
      }
      c.stick.toggleAttribute('hidden',!!(a.seated||a.transition||a.righting||ride?.seated))
    }
    if(!v.compact||padCourt)setHTML(c.keys,guided||showCart?hints(commands):'')
    c['mark-center'].classList.toggle('active',v.first&&!a.device&&!!holding)
    c.hold.toggleAttribute('hidden',!holding)
    if(holding){
      const shot=w.shot(a.charge,v.assist)!
      const sweet=shot.sweet,meter=c.hold
      const caption=meter.querySelector('strong')!,instruction=shot.target?'绿区松开投篮':'松手投出'
      if(caption.textContent!==instruction)caption.textContent=instruction
      meter.querySelector('i')!.style.left=(a.charge*100).toFixed(2)+'%'
      const green=meter.querySelector('em')!
      green.toggleAttribute('hidden',!shot.target);green.style.left=(sweet-.079)*100+'%'
    }
    let output=''
    if(vehicle&&bike){
      if(guided)output=speedometer(vehicle.speed,vehicleTitle(bike).name)
      const tow=w.state.collection
      if(tow&&(bike.id===towBike||tow.enabled||tow.train.length||tow.pending.length||tow.notice&&tow.notice.until>w.state.tick)){
        const count=tow.train.length,warning=count>=3&&Math.abs(vehicle.speed)>4.4&&Math.abs(tow.load)>tipLimit(count)*.68
        const hint=tow.spill?'停车下车，靠近倒桶扶正':tow.notice&&tow.notice.until>w.state.tick?tow.notice.text:
          !count?(tow.enabled?'从桶旁骑过，自动挂绳':v.compact?'点接桶开启':'按 T 开启接桶'):vehicle.speed<-.04?'低速倒车 · 注意队尾':warning?'转弯减速 · 注意侧翻':
          v.compact?'点松尾桶逐个解开':'Y 松尾桶 · 每次一个'
        output+='<div class="tow'+(warning?' caution':'')+'"><b>'+(tow.enabled?'自动接桶':'接桶已关')+(count?' · '+count+' 桶':'')+'</b>　'+esc(hint)+'</div>'
      }
    }else if(w.binRide.seat){
      const notice=w.state.collection?.notice
      output='<div class="tow"><b>桶内蹲坐</b>　'+esc(notice&&notice.until>w.state.tick?notice.text:v.compact?'点按钻出垃圾桶':'E 钻出 · C 切换视角')+'</div>'
    }else if(w.state.collection?.lifting){
      output='<div class="tow"><b>正在扶正</b></div>'
    }else if(fallen||w.state.collection?.spill){
      const msg=fallen&&tooClose(w.state,w.physics,fallen)?'退半步，给桶留出扶正空间':fallen?(v.compact?'点按'+label:'按 E '+label):'走到倒下的垃圾桶旁'
      output='<div class="tow caution"><b>连环翻桶</b>　'+esc(msg)+'</div>'
    }else if(guided&&(game?.item&&w.defs.get(game.item)?.tags?.includes('basketball')||w.rings.some(e=>dist(e.p,a.p)<14))){
      output='<div class="points">'+ico('ball')+'<b>'+Object.values(w.state.points).reduce((k,n)=>k+n,0)+'</b><span>进球</span></div>'
    }
    setHTML(c.status,output)
    const challenge=w.state.challenge
    if(!b&&game&&challenge){
      const left=game.timeLimit?timeLeft(game.timeLimit-(w.state.tick-challenge.start)/HZ):''
      const stats=game.goal?challenge.count+' / '+game.goal:game.route?challenge.stage+' / '+game.route.length:game.steps&&game.steps.length>1?(challenge.stage+1)+' / '+game.steps.length:''
      setHTML(c.goal,'<div>'+ico(game.icon)+'<b>'+esc(w.objective?.label??game.title)+'</b>'+(stats?'<strong>'+stats+'</strong>':'')+(left?'<time>'+left+'</time>':'')+btn('cancel','close','结束活动')+'</div>')
    }else setHTML(c.goal,'')
  }
  private get showRoute(){
    const a=this.w.actor
    const id=this.atlas.destination
    return !!id&&(!!this.atlas.mission||this.presence.guided||id!==a.preferred)
  }
  private navigation(){
    const c=this.cache
    const guide=this.atlas.guidance(),w=this.w,d=this.trail.dismount
    const task=this.atlas.mission
    c.guide.classList.toggle('mission-route',!!task)
    const stop=task?'untrack':'unmark',stopLabel=task?'停止跟踪':'取消导航'
    const a=w.actor
    if(guide&&this.showRoute){
      const atDoor=guide.transfer&&guide.distance<2.35
      const turn=atDoor?0:guide.turn
      const upcoming=guide.bend,blocker=guide.blocked?w.defs.get(guide.blocked)?.name:undefined
      const parking=guide.parking??d?.distance
      const text=guide.transfer&&atDoor?(a.riding?'下车后'+guide.transfer.label:guide.transfer.label):guide.arrived?'已抵达附近':!guide.reachable?guide.hint||(blocker||'道路')+'受阻 · 查看地图':
        parking!==undefined&&parking<22?parking<3?'可在这里下车步行':'前方 '+distance(parking)+' 可转步行':
        upcoming&&Math.abs(guide.turn)<.49&&upcoming.metres<(a.riding?27:11)?
        distance(upcoming.metres)+' 后'+(upcoming.yaw<0?'左转':'右转'):
        (Math.abs(guide.turn)<.38?'直行':Math.abs(guide.turn)>2.4?'向后转':guide.turn<0?'向左':'向右')
      const remaining=guide.reachable&&!guide.arrived&&!atDoor?distance(guide.distance):''
      const level=this.controls.driver.active?'自动驾驶':atDoor?undefined:guide.level
      // In both modes the buttons survive a turn, a distance change and a
      // reroute, so a pointer already down still releases on the same node.
      const guided=this.presence.guided
      setHTML(c.guide,'<button'+(guided?'':' class="bearing-info"')+' data-action="map"><i></i><span><b></b><small></small></span></button>'+btn(stop,'close',stopLabel))
      const icon=c.guide.querySelector('i')!
      setHTML(icon,ico(guide.reachable?'up':'info'))
      icon.style.transform='rotate('+(guided||guide.reachable?turn:0)+'rad)'
      const label=c.guide.querySelector('b')!,sub=c.guide.querySelector('small')!
      const name=guided?[guide.label,remaining].filter(Boolean).join(' · '):
        guide.transfer&&this.view.compact?guide.label.split(' · ')[0]:guide.label
      if(label.textContent!==name)label.textContent=name
      const decision=text==='直行'?'':text
      const detail=guided?[text,level].filter(Boolean).join(' · '):
        [level||decision||(!remaining?'':task?'任务':''),(!decision.includes('米')&&remaining)].filter(Boolean).join('  ')
      if(sub.textContent!==detail)sub.textContent=detail
    }else setHTML(c.guide,'')
  }
  refreshPrints(){
    refreshPrints(this.root)
    if(this.phone.page==='footprints')this.phone.albumAction('refresh')
  }
  projectGuides(){
    if(this.movementFrame)return
    this.catchGuide.frame()
    if(!this.showingSingles)this.football.project(this.controls.practiceAim())
  }
  update(dt:number,force=false){
    const c=this.cache,w=this.w,a=w.actor,v=this.view
    this.phone.advance(dt)
    this.rhythm?.sync()
    this.sound.update(this.paused)
    if(w.rhythm.active)return
    this.community.frame(!this.controls.active||this.muted||this.photo,v.eyeView,
      !this.phone.open&&!this.worldMap.open&&!c.messages.classList.contains('show'))
    const award=this.phone.stampNotice
    if(award?.busy)award.frame(performance.now(),document.hidden||this.phone.open||this.editing||this.muted||
      this.photo||!!v.cinema||!!v.transit?.active||this.worldMap.open||!!this.subtitle||this.inviting||
      !this.controls.active&&document.body.classList.contains('wl-busy'),c.score.classList.contains('show'))
    if(this.paused)return
    if(dt>0){
      this.fps+=.05*(1/dt-this.fps)
      // Capture steps span arbitrary simulated time. Only a sustained deficit
      // in real presentation frames should ever resize the backbuffer.
      if(!force&&!v.software&&!document.hidden&&this.phone.automatic){
        this.samples.push(dt)
        if(this.samples.length>=90){
          const q=this.samples.sort((a,b)=>a-b)[64];this.samples=[]
          const t=performance.now()
          this.headroom=q<.018?this.headroom+1:0
          const down=q>.026&&(v.scale>.77||q>.036)
          if(t-this.lastQuality>(down?4200:12000)){
            const scale=down?Math.max(.68,v.scale-.08):this.headroom>=5?Math.min(1,v.scale+.08):v.scale
            if(v.scale!==scale){v.scale=scale;v.resize();this.lastQuality=t;this.headroom=0}
          }
        }
      }
    }
    this.optics()
    this.rideLabel()
    if(v.first)c['mark-center'].style.top=v.reticle.toFixed(2)+'%'
    const now=performance.now()
    // Match the existing 20 Hz prompt budget. Querying available seats can
    // include scene collision tests, so do it only on actual HUD refreshes.
    const refresh=force||now-this.lastUpdate>=50||v.holding||w.state.returnAt
    if(refresh||!this.movement){
      const frame=this.movement?.()
      if(this.movementFrame&&!frame)this.releaseMovement()
      if(frame&&!this.movementFrame){
        this.football.suspend()
        this.sport.frame(false,{})
        this.controls.lineAim=undefined
        c['line-aim'].hidden=true
      }
      this.movementFrame=frame
    }
    // An open pitch has no menu to tap through. Keep the touch controls
    // available on a restart while the player considers a pass.
    if(v.compact&&!this.phone.open){
      // Boarding can outlast the idle fade. Keep actions reachable while
      // a boarding option, cancellation, or vehicle controls are present.
      const frame=this.movementFrame
      const active=frame?frame.active||frame.speed!==undefined||frame.actions.some(a=>a.id==='use'):
        w.state.training||w.state.football?.drill||w.state.football?.set||w.floorTransfer||
        w.courtPartner&&!this.showingSingles||w.state.badminton?.entry||w.state.badminton?.phase==='serve'
      if(active)this.presence.wake()
    }
    this.presence.frame()
    this.atlas.update()
    const hideSport=this.photo||this.muted||this.phone.open||this.worldMap.open
    const singles=!this.movementFrame&&!!(w.state.badminton||w.courtPartner)
    if(singles&&!this.showingSingles)this.football.suspend()
    this.showingSingles=singles
    if(singles)singlesFrame(this.sport,w,v.compact,hideSport,this.controls.usingPad)
    else if(!this.movementFrame)this.football.frame(hideSport,this.controls.usingPad,this.controls.ballCarrier)
    this.trail.update(this.presence.guided&&this.showRoute&&!this.photo&&!this.muted?this.atlas.path:undefined)
    if(this.photo||this.muted){this.trailVisible(false);return}
    if(this.walkingPhone)return
    if(!refresh)return
    this.lastUpdate=now
    const heading=c.place.querySelector('h2')!,subtitle=c.place.querySelector('small')!
    const {name,region}=w.locality.at(a.p)
    if(heading.textContent!==name)heading.textContent=name
    const weather=w.state.weather
    const t=clock(w.state.hour)+' · '+weatherName(weather)+(region&&screenWidth()>560?' / '+region:'')
    if(subtitle.textContent!==t)subtitle.textContent=t
    c.compass.style.transform='rotate('+(-a.yaw-Math.PI*.25)+'rad)'
    const show=this.presence.minimap&&!w.state.badminton
    const inset=show&&(!this.presence.guided||v.compact)
    c.radar.toggleAttribute('hidden',!show)
    c.radar.classList.toggle('bearing',inset)
    c.play.classList.toggle('routing',this.showRoute)
    c.play.classList.toggle('no-minimap',!show)
    if(!show)this.lastMap=0
    else if(!this.lastMap||force||now-this.lastMap>=(inset?48:95)){
      const canvas=c.radar.querySelector('canvas')!
      if(inset&&!w.state.football?.players.length)this.locator.draw(canvas,now,this.showRoute)
      else{
        this.locator.invalidate()
        if(w.state.football?.players.length)this.football.radar(canvas,w.state.football)
        else this.atlas.draw(canvas,'mini')
      }
      this.lastMap=now
    }
    if(this.pointsUntil<w.state.tick)c.score.classList.remove('show')
    this.interaction();this.navigation()
    c.diagnostic.toggleAttribute('hidden',!v.debug)
    if(v.debug){
      const stats=v.metrics,hit=w.explain()
      c.diagnostic.textContent=[
        Math.round(this.fps)+' fps  '+stats.draws+' draws  '+(stats.triangles/1000).toFixed(1)+'k △',
        'XYZ  '+a.p.map(n=>n.toFixed(2)).join('  '),
        w.def.version.slice(0,10)+'  t'+w.state.tick+'  #'+w.events.seq,
        hit?'阻挡  '+hit.id+'\n'+abbr(hit.source?.origin??hit.source?.file??''):a.grounded?'接地':'空中'
      ].join('\n')
    }
  }
  private trailVisible(visible:boolean){if(!visible)this.trail.update(undefined)}
}

// SPDX-License-Identifier: MIT
import type {Assets} from '../app/assets'
import type {HUD} from '../ui/hud'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import {dist} from '../kernel/math'
import {canSeparateOnJoin,roomLanding} from './placement'
import {RoomStage} from './stage'
import {RoomRides} from './rides'
import {drivenPose} from './vehicleTrack'
import {CampusLink,readInvite} from './link'
import {RoomPanel} from './panel'
import {roomOccupancy} from './labels'
import {MatchHUD} from './match'
import {buildDom} from './shell'
import {MatchControls} from './input'
import {PassingDialogue,passingPrompt} from './dialogue'
import {matchCue,roomCue} from './audio'
import {venues,stops,enrollment} from './venues'
import {RATE,type RoomActor,type RoomFrame,type Sport} from './types'
import './rooms.css'
import './hall.css'
import './student.css'

const incoming=()=>readInvite(location.hash)
export class CampusRoom{
  private shell=buildDom()
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.shell.querySelector<T>('#wl-'+id)!
  private link:CampusLink
  private lounge:RoomPanel
  private match:MatchHUD
  private get panel(){return this.lounge.visible}
  private frame?:RoomFrame
  private stage?:RoomStage
  private nextEvent=0
  private lastChime=-Infinity
  private active=false
  private watching=false
  private watchUntil=0
  private previewUntil=0
  private locked=false
  private pads:MatchControls
  private dialogue=new PassingDialogue()
  private arrival?:{sport:Sport;after:number;until:number;last:number}
  private checkSpawn=false
  private calloutUntil=0
  private rideNotice?:string
  private lastPose=0
  private lastUI=0
  private star?:RoomActor
  private autoJoin=!!incoming()
  constructor(private w:World,private view:View,private hud:HUD,private data:Assets,version:string,mods?:import('./packs').Rules,admission?:import('../ui/admission/print').StudentSource){
    this.link=new CampusLink('ws2.campus.'+version.replace(/[^\w.:-]/g,'-').slice(0,78),mods)
    this.pads=new MatchControls(this.get('move'),this.get('shots'),()=>this.controlling?this.star:undefined,value=>this.link.send(value))
    this.lounge=new RoomPanel(this.shell,this.link,()=>this.close(),admission)
    this.match=new MatchHUD(this.shell,this.pads,view.compact)
    this.shell.classList.toggle('touch',view.compact)
    hud.controls.onRoomPad=p=>{
      if(this.panel){this.lounge.cursor.pad(p,()=>this.lounge.back());return true}
      if(this.active){this.match.padMenu(p,key=>this.act(key));return true}
      // Keep the left stick live. D-pad replies are reserved only while
      // an unblocked, optional invitation is visible on foot.
      if(hud.inviting&&hud.controls.active&&(p.hit('right')||p.hit('left'))){
        return hud.answerInvitation(p.hit('right')?'Enter':'Backspace')
      }
      return false
    }
    hud.onRoomChoice=key=>this.act(key)
    hud.controls.onRoomRide=()=>!this.active&&!this.panel&&!hud.paused&&!hud.phone.open&&
      !!this.stage?.rides?.interact()
    hud.roomRide=()=>!this.active&&!this.panel?this.stage?.rides?.hint:undefined
    hud.controls.onRoomPadEnd=()=>this.pads.releasePad()
    hud.onRoom=()=>this.open()
    this.link.onChange=()=>this.changed()
    this.link.onFrame=f=>this.receive(f)
    this.shell.addEventListener('click',e=>{
      const a=(e.target as Element).closest<HTMLElement>('[data-wl]')
      if(a){e.stopPropagation();this.act(a.dataset.wl!)}
    })
    this.shell.oncontextmenu=e=>{if(!(e.target instanceof HTMLInputElement))e.preventDefault()}
    this.shell.addEventListener('pointerdown',e=>e.stopPropagation())
    this.shell.addEventListener('pointerup',e=>e.stopPropagation())
    addEventListener('keydown',e=>this.keyboard(e),true)
    addEventListener('keyup',e=>this.keyboard(e),true)
    const release=()=>{if(this.active){this.pads.reset();this.pads.push()}}
    addEventListener('blur',release)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)release()})
    addEventListener('pagehide',()=>{
      if(this.panel)this.close()
      this.link.leave()
    })
    addEventListener('offline',()=>this.link.disconnected())
    addEventListener('online',()=>this.link.recovered())
    // Pasting a second link over an open tab changes only the fragment.
    // Never switch rooms or send an invitation until the player confirms.
    addEventListener('hashchange',()=>{
      if(!['offline','failed'].includes(this.link.state))return
      const code=incoming()
      this.lounge.incoming(code)
      this.autoJoin=!!code&&!this.panel
    })
    this.sync()
  }
  inspect(){
    // Keep the invitation and the reconnect credential out of Agent APIs,
    // exports and saved games. Observer access is read-only.
    const ride=this.stage?.rides
    return structuredClone({state:this.link.state,id:this.link.id,visible:this.panel,match:!!this.star,watching:this.watching,frame:this.frame,
      sharedVehicles:this.link.sharedVehicles,sharedBins:this.link.sharedBins,passenger:ride?.passenger&&{...ride.passenger,p:this.w.actor.p,eye:this.w.eye},
      renderedVehicles:ride?.inspect()??[]})
  }
  private keyboard(e:KeyboardEvent){
    if(e.isComposing||this.hud.editing)return
    const press=e.type==='keydown'&&!e.repeat
    if(e.code==='F2'&&!e.altKey&&!e.metaKey&&!e.ctrlKey){
      e.preventDefault();e.stopImmediatePropagation()
      if(press&&!this.active)this.panel?this.close():this.hud.openRoom()
      return
    }
    if(this.panel){
      e.stopImmediatePropagation()
      this.lounge.cursor.keyboard(e,()=>this.lounge.back(),key=>this.act(key))
      return
    }
    if((e.ctrlKey||e.metaKey||e.altKey)&&(!this.active||e.type!=='keyup'))return
    if(!this.active){
      if(this.frame&&this.hud.inviting&&this.hud.controls.active&&!this.hud.phone.open&&!this.hud.paused&&
        (e.code==='Enter'||e.code==='NumpadEnter'||e.code==='Backspace')){
        if(e.type==='keydown'&&this.hud.answerInvitation(e.code,e.repeat)){
          e.preventDefault();e.stopImmediatePropagation()
        }
      }
      return
    }
    if(this.match.inPrompt){
      e.stopImmediatePropagation()
      this.loungePrompt(e,press);return
    }
    e.stopImmediatePropagation();e.preventDefault()
    if(press&&e.code==='KeyH'){this.match.help();return}
    if(e.code==='Escape'||e.code==='KeyX'){
      if(press)this.act('quit')
      return
    }
    if(this.watching)return
    if(this.frame?.game?.phase==='over'){
      if(press&&e.code==='Enter')this.act('again')
      return
    }
    if(/^(Arrow(Up|Left|Down|Right)|Key[WASDJKIRO]|Space|ShiftLeft|ShiftRight)$/.test(e.code))this.pads.key(e)
  }
  private loungePrompt(e:KeyboardEvent,press:boolean){
    e.preventDefault()
    if(!press)return
    if(e.code==='Escape'||e.code==='KeyX'){this.act('resume');return}
    if(e.code==='Tab'||e.code.startsWith('Arrow')){
      this.get('exit').querySelector<HTMLButtonElement>('button:not(:focus)')?.focus({preventScroll:true})
    }else if(e.code==='Space'||e.code==='Enter'){
      this.act((document.activeElement as HTMLElement)?.dataset.wl==='quit-now'?'quit-now':'resume')
    }
  }
  private get controlling(){
    const f=this.frame,g=f?.game
    return !this.match.inPrompt&&!!this.star&&this.link.state==='online'&&!!g&&g.phase!=='over'&&!f?.missing?.some(id=>g.players.includes(id))
  }
  private lock(){
    const want=this.active||this.panel,c=this.hud.controls
    if(want===this.locked)return
    this.locked=want
    if(want){c.mouse.suspend();c.reset();c.active=false;c.phoneWalk=false}
    else if(!this.hud.paused&&!this.hud.editing&&!this.view.transit?.active){c.active=true;c.reset()}
    document.body.classList.toggle('wl-busy',want)
  }
  withLocalActivity<T>(run:()=>Promise<T>){
    return this.link.withLocalActivity(run)
  }
  private open(){
    if(this.active||this.hud.editing||this.link.localActivity)return
    this.lounge.open()
    this.hud.sound.click();this.lock();this.sync()
  }
  private close(){
    this.lounge.hide()
    ;(document.activeElement as HTMLElement)?.blur?.()
    this.lock();this.sync()
  }
  private message(text:string,ms=3100){
    if(this.panel)this.lounge.note(text,ms)
    else {
      if(this.hud.inviting)this.dialogue.dismiss()
      this.get('say').textContent=text;this.get('say').hidden=false;this.calloutUntil=performance.now()+ms
    }
  }
  private changed(){
    const link=this.link
    this.lounge.changed()
    if(link.state==='retry'&&this.active)this.pads.reset()
    if(link.state==='offline'||link.state==='failed'){
      this.nextEvent=this.lastPose=0
      this.frame=undefined;this.star=undefined;this.arrival=undefined;this.dialogue=new PassingDialogue()
      this.stage?.dispose();this.stage=undefined;this.view.sharedRoom=undefined
      this.watchUntil=this.previewUntil=0;this.gameplay(false)
      this.get('say').hidden=true
      if(link.state==='failed'&&!this.panel)this.message(link.error,6000)
    }
    if(link.state==='online'){
      this.checkSpawn=!this.stage
      this.stage??=new RoomStage(this.view,this.data)
      if(link.sharedVehicles)this.stage.rides??=new RoomRides(this.w,this.view,link,()=>this.pose(),s=>{
        this.rideNotice=s;this.message(s)
      })
      this.view.sharedRoom=this.stage
      this.pose()
      if(incoming()){
        try{history.replaceState(null,'',location.pathname+location.search)}catch{}
      }
    }
    this.sync()
  }
  private readyToTravel(){
    const s=this.w.state
    if(this.w.actor.riding||this.stage?.rides?.passenger){this.message('先下车，才能使用场地传送。');return false}
    if(s.badminton||s.football||s.social?.match||s.training||this.w.actor.transition||this.view.transit?.active){
      this.message('先结束当前活动，再去赴约。');return false
    }
    return true
  }
  private travel(id:string){
    this.close()
    const point=this.w.defs.get(id)
    const roster=this.frame?.actors.filter(a=>!a.bot)??[]
    const slot=roster.findIndex(a=>a.id===this.link.id)
    if(point?.anchor&&slot>0){
      const at=this.w.landing(point)
      const p=roomLanding(this.w,at,slot,roster,this.link.id)
      if(p){this.w.request({type:'visit',p,yaw:at.yaw,pitch:at.pitch});return}
    }
    this.w.request({type:'travel',id})
  }
  private act(action:string){
    const link=this.link
    if(action==='menu'){this.hud.openRoom();return}
    this.hud.sound.click()
    if(this.lounge.handle(action,this.frame))return
    if(action==='resume'){this.match.resume();return}
    if(action==='quit'&&this.match.confirm())return
    if(action==='quit-now')action='quit'
    if(action==='quit'&&this.watching){this.watchUntil=0;this.gameplay(false);this.sync();return}
    if(action==='quit'){link.send({op:'exit'});if(link.state!=='online')link.leave();return}
    if(link.state!=='online')return
    if(action==='wave'){link.send({op:'wave'});this.close();return}
    if(action==='again'){
      if(!this.match.again&&!this.frame?.missing?.some(id=>this.frame?.game?.players.includes(id))&&link.send({op:'again'}))this.match.request()
      return
    }
    if(action==='decline'){this.dialogue.dismiss();this.close();return}
    if(action==='cancel'){link.send({op:'cancel'});return}
    if(action==='accept'){
      if(!this.readyToTravel())return
      if(this.frame?.parcel?.holder===link.id&&!this.frame.parcel.delivered){this.message('请先把饭递给朋友，或退回西园。');return}
      link.send({op:'accept'});this.close();return
    }
    if(action==='watch'&&this.frame?.game){
      if(this.readyToTravel()){
        this.watchUntil=performance.now()+30000;this.previewUntil=0
        this.travel(venues[this.frame.game.sport].id)
      }
      return
    }
    if(action==='west'||action==='steps'){if(this.readyToTravel())this.travel(stops[action].id);return}
    if(action==='offer'||action==='receive'||action==='return'||action==='deliver'||action==='take'){
      link.send({op:'parcel',act:action});this.close();return
    }
    if(['bird','spar','doubles','pair','duel','drill'].includes(action)){
      if(!this.readyToTravel())return
      if(this.frame?.parcel?.holder===link.id&&!this.frame.parcel.delivered){this.message('先交接饭袋或退回西园，就能去打球。');return}
      const sport=action==='bird'||action==='spar'||action==='doubles'?'badminton':'football'
      const format=action==='doubles'?'doubles':action==='spar'||action==='drill'?'practice':action==='pair'?'together':'versus'
      link.send({op:'ask',sport,format});this.close()
    }
  }
  private pose(){
    if(this.stage?.rides?.passenger)return
    const a=this.w.actor,u=this.w.state.playerPortrait
    const vehicle=this.link.sharedVehicles?drivenPose(this.w):undefined
    const bins=this.stage?.rides?.bins?.samples(!!vehicle)
    this.link.send({op:'pose',p:a.p,yaw:a.facing?.yaw??a.yaw,
      look:u?.look,hair:u?.style,dye:u?.dye,height:u?.height,attire:this.w.state.appearance?.outfit??u?.attire,speed:Math.min(250,Math.hypot(a.v[0],a.v[2])),
      mode:a.riding?'ride':a.seated?'sit':a.water?.swimming?'swim':'foot',...(vehicle?{vehicle}:{}),...(bins?{bins}:{})})
  }
  private gameplay(on:boolean,watching=false){
    if(this.active===on&&this.watching===watching)return
    this.watching=watching
    if(this.stage)this.stage.watching=watching
    this.active=on
    this.match.show(on,watching,this.frame?.game)
    if(on){
      // Use the ordinary HUD handoff to dismiss a map or phone opened
      // while waiting. Our active flag prevents re-opening this panel.
      if(this.hud.worldMap.open||this.hud.phone.open)this.hud.openRoom()
      this.get('say').hidden=true;this.calloutUntil=0
      this.close()
    }
    this.lock()
  }
  private chime(kind:'arrival'|'invite',now:number){
    if(document.hidden||this.active||now-this.lastChime<420&&kind==='arrival')return
    this.hud.sound.remote(roomCue(kind,this.w.state.tick))
    this.lastChime=now
  }
  private receive(f:RoomFrame){
    const l=this.link,id=l.id,now=performance.now(),o=f.offer
    if(f.game&&!this.frame?.game)this.previewUntil=now+7800
    if(o&&!this.frame?.offer&&o.host!==id&&o.format!=='practice')this.chime('invite',now)
    const former=this.frame?.lobby,wasControlling=this.controlling
    const changedHold=!!this.frame?.missing?.length!==!!f.missing?.length
    this.frame=f
    if(former&&f.lobby?.owner===id&&former.owner!==id)this.message('你接任了房主，可在同行里管理房间。')
    this.star=f.game?.players.includes(id)?f.actors.find(a=>a.id===id):undefined
    if(wasControlling&&!this.controlling)this.pads.reset()
    if(!f.game||this.star)this.watchUntil=this.previewUntil=0
    if(this.watchUntil&&now>this.watchUntil){
      this.watchUntil=0;this.message('场地还没准备好，请再试一次。')
    }
    const watch=!!(f.game&&!this.star&&(this.watching||(this.watchUntil&&
      !this.view.journey.pending&&!this.view.transit?.active&&dist(this.w.actor.p,venues[f.game.sport].point)<16)))
    if(watch)this.watchUntil=0
    this.gameplay(!!this.star||watch,watch)
    if(this.checkSpawn&&f.actors.some(a=>a.id===id)){
      this.checkSpawn=false
      const a=this.w.actor,peers=f.actors.filter(a=>!a.bot),slot=peers.findIndex(x=>x.id===id)
      if(slot>0&&!this.stage?.rides?.passenger&&!this.active&&!this.hud.paused&&!this.view.journey.pending&&canSeparateOnJoin(this.w)&&
        peers.slice(0,slot).some(x=>dist(x.p,a.p)<.68)){
        const p=roomLanding(this.w,a,slot,peers,id)
        if(p)this.w.request({type:'visit',p,yaw:a.yaw,pitch:a.pitch})
      }
    }
    const seated=!!this.stage?.rides?.passenger
    this.stage?.push(f,id,now)
    if(!seated&&this.stage?.rides?.passenger&&this.calloutUntil){
      // A passenger may take a newly vacated seat before the previous
      // attempt's hint expires. Keep unrelated invitations and dialogue.
      const note=this.get('say')
      if(this.rideNotice&&note.textContent===this.rideNotice){
        note.hidden=true;this.calloutUntil=0
      }
      this.rideNotice=undefined
    }
    if(o&&enrollment(o).includes(id)&&(o.guest||o.format==='practice')&&!o.ready.includes(id)){
      if(!this.arrival){
        if(!this.readyToTravel()){l.send({op:'cancel'});return}
        this.arrival={sport:o.sport,after:now+320,until:now+34000,last:0}
        const v=venues[o.sport]
        if(dist(this.w.actor.p,v.point)>3)this.travel(v.id)
        else this.close()
      }
      const t=this.arrival,v=venues[t.sport]
      if(now>t.until){
        l.send({op:'cancel'});this.arrival=undefined;this.message('场地暂时到不了，已取消这次约球。')
      }else if(now>t.after&&now-t.last>650&&dist(this.w.actor.p,v.point)<15&&
         Math.abs(this.w.actor.p[1]-v.point[1])<1.85&&!this.view.journey.pending&&!this.view.transit?.active){
        t.last=now;this.pose();l.send({op:'ready'})
      }
    }else this.arrival=undefined
    for(const e of f.events){
      if(e.id<=this.nextEvent)continue
      this.nextEvent=e.id
      if(f.tick-e.at>2*RATE)continue
      if(this.star&&f.game){
        const at=f.actors.find(a=>a.id===e.actor)?.p??f.game.ball
        const cue=matchCue(e,this.w.state.tick,dist(this.star.p,at),(at[0]-this.star.p[0])*.04)
        if(cue&&!document.hidden)this.hud.sound.remote(cue)
      }
      // The speaker already has a response line for this proposal or handoff.
      if(e.kind==='line'&&(o&&e.actor===venues[o.sport].actor||
        f.parcel?.offerUntil&&e.actor===f.parcel.holder&&e.actor!==id||
        f.parcel?.holder===id&&!f.parcel.accepted&&e.actor===stops.west.actor))continue
      if(e.kind==='line'||e.kind==='wave'&&e.actor!==id||e.kind==='arrival'&&e.actor!==id){
        if(!this.active||e.kind!=='arrival'){
          if(former&&e.kind==='arrival')this.chime('arrival',now)
          this.get('say').textContent=(e.by&&e.kind==='line'?e.by+'　':'')+e.text
          this.calloutUntil=now+(e.kind==='line'?3150:1680)
          this.get('say').hidden=false
        }
      }
    }
    // A loss or return can arrive inside a UI throttle interval. The court
    // must accept the first pad stroke even if the next idle frame is 400ms away.
    if(changedHold||wasControlling!==this.controlling||now-this.lastUI>=80){this.sync();this.lastUI=now}
  }
  private sync(){
    const l=this.link,id=l.id,f=this.frame,linked=l.state==='online'||l.state==='retry'
    const p=this.w.actor.p,now=performance.now()
    const prompt=l.state==='online'&&f&&!this.active?passingPrompt(f,id,p,now<this.previewUntil):undefined
    const display=!this.panel&&this.hud.availableForInvitation
    const line=this.dialogue.update(prompt,now,display)
    this.hud.invite(line)
    this.hud.roomShortcut(linked&&f?roomOccupancy(f):'',l.state==='retry',!!prompt?.invite&&!line)
    if(f&&linked&&this.panel)this.lounge.sync(f,p)
    const g=f?.game,me=this.star??(this.watching?f?.actors.find(a=>a.team===0):undefined)
    if(!this.active||!g||!me||!f)return
    this.match.draw(f,g,me,l.state==='retry',this.hud.controls.usingPad)
  }
  update(){
    if(this.autoJoin&&!this.link.localActivity&&!this.hud.editing&&!this.active&&!this.view.transit?.active&&!this.view.journey.pending&&!document.getElementById('boot')){
      this.autoJoin=false;this.hud.openRoom()
    }
    const now=performance.now()
    this.stage?.rides?.update(now)
    if(this.panel)this.lounge.update(now,this.hud.controls.usingPad)
    if(this.link.state==='online'&&now-this.lastPose>=(this.active?55:83)){
      this.lastPose=now
      if(this.star)this.pads.push()
      else this.pose()
    }
    if(this.active)this.match.update(now)
    if(this.calloutUntil&&now>this.calloutUntil){this.get('say').hidden=true;this.calloutUntil=0}
  }
}

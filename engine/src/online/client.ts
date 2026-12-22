// SPDX-License-Identifier: MIT
import type {Assets} from '../app/assets'
import type {HUD} from '../ui/hud'
import type {World} from '../kernel/world'
import type {View} from '../view/scene'
import {dist} from '../kernel/math'
import {canSeparateOnJoin,roomLanding} from './placement'
import {esc,ico} from '../ui/icons'
import {RoomStage} from './stage'
import {CampusLink,defaultEndpoint,readInvite} from './link'
import {Hall} from './hall'
import {MatchControls} from './input'
import {buildDom,fill,btn,friends,gathering,parcelUI,radar,bindings,who} from './layout'
import {matchCue} from './audio'
import {venues,stops,court,enrollment} from './venues'
import {RATE,type RoomActor,type RoomFrame,type Sport} from './types'
import './rooms.css'
import './hall.css'

const incoming=()=>readInvite(location.hash)
const pad=(n:number)=>String(n).padStart(2,'0')
export class CampusRoom{
  private shell=buildDom()
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.shell.querySelector<T>('#wl-'+id)!
  private glass=this.get('glass')
  private address=this.get<HTMLInputElement>('address')
  private code=this.get<HTMLInputElement>('code')
  private clipboard=this.get<HTMLInputElement>('copy')
  private link:CampusLink
  private hall:Hall
  private frame?:RoomFrame
  private stage?:RoomStage
  private nextEvent=0
  private panel=false
  private active=false
  private watching=false
  private watchUntil=0
  private previewUntil=0
  private locked=false
  private pads:MatchControls
  private declined=false
  private arrival?:{sport:Sport;after:number;until:number;last:number}
  private checkSpawn=false
  private statusUntil=0
  private calloutUntil=0
  private lastRoster=0
  private lastPose=0
  private lastUI=0
  private star?:RoomActor
  private touch:boolean
  private instructed=false
  private showTipUntil=0
  private waiting=false
  private autoJoin=!!incoming()
  constructor(private w:World,private view:View,private hud:HUD,private data:Assets,version:string){
    this.link=new CampusLink('ws2.campus.'+version.replace(/[^\w.:-]/g,'-').slice(0,78))
    this.pads=new MatchControls(this.get('move'),this.get('shots'),()=>this.controlling?this.star:undefined,value=>this.link.send(value))
    this.touch=view.compact
    this.shell.classList.toggle('touch',this.touch)
    this.address.value=location.hostname.endsWith('.github.io')?'':defaultEndpoint(location)
    this.address.placeholder='wss:// 或局域网 ws:// 地址'
    this.hall=new Hall(this.shell,this.address,this.link,s=>this.message(s))
    this.code.value=incoming()??''
    this.get('offline-note').textContent=location.protocol==='file:'?
      '离线版可单机游玩。两台设备想一起玩，请打开房主发来的局域网网址，或在房间服务中填写同一地址。':
      this.address.value?'离开房间后，单机进度仍在这台设备。':'本站仅提供游戏。填入自建的 wss:// 地址，或用下载包在同一网络开房。'
    hud.onRoom=()=>this.open()
    hud.roomInUse=()=>this.panel||this.active||!['offline','failed'].includes(this.link.state)
    this.link.onChange=()=>this.changed()
    this.link.onFrame=f=>this.receive(f)
    this.shell.addEventListener('click',e=>{
      const a=(e.target as Element).closest<HTMLElement>('[data-wl]')
      if(a){e.stopPropagation();this.act(a.dataset.wl!)}
      else if(e.target===this.glass)this.close()
    })
    this.shell.oncontextmenu=e=>e.preventDefault()
    this.shell.addEventListener('pointerdown',e=>e.stopPropagation())
    this.shell.addEventListener('pointerup',e=>e.stopPropagation())
    addEventListener('keydown',e=>this.keyboard(e),true)
    addEventListener('keyup',e=>this.keyboard(e),true)
    const release=()=>{if(this.active){this.pads.reset();this.pads.push()}}
    addEventListener('blur',release)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)release()})
    addEventListener('pagehide',()=>this.link.leave())
    addEventListener('offline',()=>this.link.disconnected())
    addEventListener('online',()=>this.link.recovered())
    // Pasting a second link over an open tab changes only the fragment.
    // Never switch rooms or send an invitation until the player confirms.
    addEventListener('hashchange',()=>{
      if(!['offline','failed'].includes(this.link.state))return
      const code=incoming()
      if(!code){this.autoJoin=false;return}
      this.code.value=code
      this.hall.handle('private')
      this.autoJoin=true
    })
    this.sync()
  }
  inspect(){
    // Keep the invitation and the reconnect credential out of Agent APIs,
    // exports and saved games. Observer access is read-only.
    return structuredClone({state:this.link.state,id:this.link.id,visible:this.panel,match:!!this.star,watching:this.watching,frame:this.frame})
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
      if(press&&e.code==='Escape'){e.preventDefault();this.close()}
      else if(press&&e.code==='Enter'&&e.target===this.code){e.preventDefault();this.act('join')}
      if(press&&e.code==='Tab'){
        const list=[...this.glass.querySelectorAll<HTMLElement>('button,input,summary')].filter(x=>x.getClientRects().length&&!x.matches(':disabled'))
        if(list.length&&document.activeElement===(e.shiftKey?list[0]:list.at(-1))){
          e.preventDefault();(e.shiftKey?list.at(-1)!:list[0]).focus()
        }
      }
      return
    }
    if((e.ctrlKey||e.metaKey||e.altKey)&&(!this.active||e.type!=='keyup'))return
    if(!this.active){
      if(press&&this.frame&&!this.hud.phone.open&&!this.hud.paused&&this.hud.controls.active){
        const surface=this.get('invite').hidden?this.get('context'):this.get('invite')
        const call=surface.querySelector<HTMLElement>('.wl-primary')
        if(e.code==='Enter'&&call&&!surface.hidden){e.preventDefault();e.stopImmediatePropagation();this.act(call.dataset.wl!)}
      }
      return
    }
    e.stopImmediatePropagation();e.preventDefault()
    if(e.code==='Escape'||e.code==='KeyX'){
      if(press)this.act('quit')
      return
    }
    if(this.watching)return
    if(this.frame?.game?.phase==='over'){
      if(press&&e.code==='Enter')this.act('again')
      return
    }
    if(/^(Arrow(Up|Left|Down|Right)|Key[WASDJKIR]|Space|ShiftLeft|ShiftRight)$/.test(e.code))this.pads.key(e)
  }
  private get controlling(){
    const f=this.frame,g=f?.game
    return !!this.star&&this.link.state==='online'&&!!g&&g.phase!=='over'&&!f?.missing?.some(id=>g.players.includes(id))
  }
  private lock(){
    const want=this.active||this.panel,c=this.hud.controls
    if(want===this.locked)return
    this.locked=want
    if(want){c.mouse.suspend();c.reset();c.active=false;c.phoneWalk=false}
    else if(!this.hud.paused&&!this.hud.editing&&!this.view.transit?.active){c.active=true;c.reset()}
    document.body.classList.toggle('wl-busy',want)
  }
  private open(){
    if(this.active||this.hud.editing)return
    this.panel=true;this.declined=false;this.glass.hidden=false
    this.hud.sound.click();this.lock();this.sync()
    const focus=this.link.state==='online'?this.glass.querySelector<HTMLButtonElement>('[data-wl=share]'):
      this.glass.querySelector<HTMLButtonElement>(this.code.value?'[data-wl=join]':'[data-wl=create]')
    focus?.focus({preventScroll:true})
  }
  private close(){
    this.panel=false;this.glass.hidden=true;this.clipboard.hidden=true
    ;(document.activeElement as HTMLElement)?.blur?.()
    this.lock();this.sync()
  }
  private message(text:string,ms=3100){
    if(this.panel){this.get('error').textContent=text;this.statusUntil=performance.now()+ms}
    else {this.get('say').textContent=text;this.get('say').hidden=false;this.calloutUntil=performance.now()+ms}
  }
  private changed(){
    const link=this.link
    this.hall.changed()
    if(link.state==='retry'&&this.active)this.pads.reset()
    if(link.state==='offline'||link.state==='failed'){
      this.nextEvent=this.lastPose=this.lastRoster=0
      this.frame=undefined;this.star=undefined;this.arrival=undefined;this.declined=false
      this.stage?.dispose();this.stage=undefined;this.view.sharedRoom=undefined;this.clipboard.hidden=true
      this.waiting=false;this.watchUntil=this.previewUntil=0;this.gameplay(false)
      this.get('say').hidden=true
      if(link.state==='failed'){
        this.message(link.error,6000)
        if(/服务|地址|未连通/.test(link.error))this.get<HTMLDetailsElement>('advanced').open=true
      }
    }
    if(link.state==='online'){
      this.checkSpawn=!this.stage
      this.stage??=new RoomStage(this.view,this.data)
      this.view.sharedRoom=this.stage
      this.pose()
      this.code.value='';this.get('error').textContent=''
      if(incoming()){
        try{history.replaceState(null,'',location.pathname+location.search)}catch{}
      }
    }
    this.sync()
  }
  private copy(){
    const local=location.protocol==='file:'||this.link.endpoint!==defaultEndpoint(location)
    const value=local?this.link.invite:location.origin+location.pathname+'#room='+this.link.invite
    const fallback=()=>{
      this.clipboard.value=value;this.clipboard.hidden=false;this.clipboard.focus();this.clipboard.select()
      let copied=false
      try{copied=document.execCommand('copy')}catch{}
      this.message(copied?'已复制，发给朋友就能加入。':'已选中邀请，请复制后发给朋友。')
    }
    if(navigator.clipboard?.writeText)void navigator.clipboard.writeText(value).then(()=>this.message(local?'邀请码已复制，朋友需连接同一房间服务。':'邀请链接已复制。'),fallback)
    else fallback()
  }
  private readyToTravel(){
    const s=this.w.state
    if(this.w.actor.riding){this.message('先下车，才能使用场地传送。');return false}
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
    if(action==='back'){this.close();return}
    if(this.hall.handle(action,this.frame?.lobby))return
    if(action==='create'||action==='join'){
      if(!this.address.value){this.get<HTMLDetailsElement>('advanced').open=true;this.address.focus();this.message('请输入房间服务地址，或使用下载包开房。');return}
      const code=action==='join'?readInvite(this.code.value):undefined
      if(action==='join'&&!code){this.message('请粘贴完整的邀请链接或邀请码。');this.code.focus();return}
      try{link.connect(this.address.value,code)}
      catch(err){this.get<HTMLDetailsElement>('advanced').open=true;this.message(err instanceof Error?err.message:'请检查服务地址')}
      return
    }
    if(action==='leave'){link.leave();this.message('已退出房间。');return}
    if(action==='quit'&&this.watching){this.watchUntil=0;this.gameplay(false);this.sync();return}
    if(action==='quit'){link.send({op:'exit'});if(link.state!=='online')link.leave();return}
    if(link.state!=='online')return
    if(action==='share'){this.copy();return}
    if(action==='wave'){link.send({op:'wave'});this.close();return}
    if(action==='again'){link.send({op:'again'});this.waiting=true;return}
    if(action==='decline'){this.declined=true;this.close();return}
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
    const a=this.w.actor,u=this.w.state.playerPortrait
    this.link.send({op:'pose',p:a.p,yaw:a.facing?.yaw??a.yaw,
      look:u?.look,hair:u?.style,dye:u?.dye,height:u?.height,attire:this.w.state.appearance?.outfit??u?.attire,speed:Math.min(250,Math.hypot(a.v[0],a.v[2])),
      mode:a.riding?'ride':a.seated?'sit':a.water?.swimming?'swim':'foot'})
  }
  private gameplay(on:boolean,watching=false){
    if(this.active===on&&this.watching===watching)return
    this.watching=watching
    if(this.stage)this.stage.watching=watching
    this.shell.classList.toggle('watching',watching)
    this.shell.querySelector<HTMLElement>('.wl-quit')!.innerHTML=(watching?'结束观战 ':'离场 ')+ico('close')
    this.active=on;this.pads.reset();this.waiting=false
    if(on){
      // Use the ordinary HUD handoff to dismiss a map or phone opened
      // while waiting. Our active flag prevents re-opening this panel.
      if(this.hud.worldMap.open||this.hud.phone.open)this.hud.openRoom()
      this.get('say').hidden=true;this.calloutUntil=0
      this.close()
      this.showTipUntil=performance.now()+8500;this.instructed=false
      const bird=this.frame!.game!.sport==='badminton'
      fill(this.get('shots'),bindings(bird,true))
      fill(this.get('help'),'<span><kbd>WASD</kbd> 移动</span>'+bindings(bird,false)+'<span><kbd>X</kbd> 离场</span>')
    }
    this.lock()
    this.get('match').hidden=!on
    this.shell.classList.toggle('playing',on)
  }
  private receive(f:RoomFrame){
    const l=this.link,id=l.id,now=performance.now(),o=f.offer
    if(f.game&&!this.frame?.game)this.previewUntil=now+7800
    const former=this.frame?.lobby,wasControlling=this.controlling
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
      if(slot>0&&!this.active&&!this.hud.paused&&!this.view.journey.pending&&canSeparateOnJoin(this.w)&&
        peers.slice(0,slot).some(x=>dist(x.p,a.p)<.68)){
        const p=roomLanding(this.w,a,slot,peers,id)
        if(p)this.w.request({type:'visit',p,yaw:a.yaw,pitch:a.pitch})
      }
    }
    this.stage?.push(f,id,now)
    if(!o)this.declined=false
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
    if(f.game?.phase!=='over')this.waiting=false
    for(const e of f.events){
      if(e.id<=this.nextEvent)continue
      this.nextEvent=e.id
      if(f.tick-e.at>2*RATE)continue
      if(this.star&&f.game){
        const at=f.actors.find(a=>a.id===e.actor)?.p??f.game.ball
        const cue=matchCue(e,this.w.state.tick,dist(this.star.p,at),(at[0]-this.star.p[0])*.04)
        if(cue&&!document.hidden)this.hud.sound.remote(cue)
      }
      if(e.kind==='line'||e.kind==='wave'&&e.actor!==id||e.kind==='arrival'&&e.actor!==id||e.kind==='goal'||e.kind==='point'){
        if(!this.active||e.kind!=='arrival'){
          this.get('say').textContent=(e.by&&e.kind==='line'?e.by+'　':'')+e.text
          this.calloutUntil=now+(e.kind==='line'?3150:1680)
          this.get('say').hidden=false
        }
      }
    }
    if(now-this.lastUI>=80){this.sync();this.lastUI=now}
  }
  private sync(){
    const l=this.link,id=l.id,f=this.frame,linked=l.state==='online'||l.state==='retry'
    this.hall.sync(this.panel,f?.lobby)
    this.get('state').textContent={offline:this.hall.status,dial:'入房中',online:'已连接',retry:'正在重连',failed:this.hall.status}[l.state]
    this.get('connect').hidden=linked;this.get('lobby').hidden=!linked
    for(const item of this.shell.querySelectorAll<HTMLButtonElement>('[data-wl=create],[data-wl=join]'))item.disabled=l.state==='dial'
    const invite=this.get('invite'),context=this.get('context'),ribbon=this.get('ribbon')
    const p=this.w.actor.p
    const display=linked&&!!f&&!this.active&&!this.panel&&!this.hud.phone.open&&!this.hud.paused&&!this.hud.editing&&!this.view.transit?.active
    if(display&&f){
      const n=f.actors.filter(a=>!a.bot).length
      fill(ribbon,btn('menu',ico('radio')+' '+(l.state==='retry'?'重连中':n+' 人同行')))
      const raw=f.offer||f.game&&performance.now()<this.previewUntil?gathering(f,id,this.declined):''
      fill(invite,raw)
      let nearby=raw?'':parcelUI(f,id,p,true)
      if(!nearby&&!raw&&!f.game&&!f.parcel){
        const sport=(['badminton','football'] as const).find(k=>dist(p,venues[k].point)<8)
        if(sport){
          const loc=venues[sport]
          nearby='<div class="wl-op">'+ico('hand')+'<div><strong>'+loc.host+' · '+loc.title+'</strong></div>'+btn('menu','约球','wl-primary')+'</div>'
        }
      }
      fill(context,nearby)
    }else invite.hidden=context.hidden=ribbon.hidden=true
    if(f&&linked&&this.panel){
      if(performance.now()-this.lastRoster>500||!this.get('friends').innerHTML){
        fill(this.get('friends'),friends(f,id,p));this.lastRoster=performance.now()
      }
      this.get('choices').hidden=!!f.offer||!!f.game
      fill(this.get('session'),gathering(f,id,false))
      fill(this.get('errand'),f.offer&&enrollment(f.offer).includes(id)?'':parcelUI(f,id,p))
    }
    const g=f?.game,me=this.star??(this.watching?f?.actors.find(a=>a.team===0):undefined)
    if(!this.active||!g||!me||!f)return
    const bird=g.sport==='badminton',clock=bird?(g.phase==='ready'?'先得 5 分':g.hits+' 拍'):Math.floor(g.time/60)+':'+pad(g.time%60)
    let hint=g.hint
    if(l.state==='retry'||f.missing?.some(k=>g.players.includes(k)))hint='连接中断，正在重连'
    else if(this.watching)hint='观战 · '+g.hint
    else if(bird&&g.phase==='ready')hint=g.owner===id?(this.touch?'点高远或轻吊发球':'按 J 或 R 发球'):(me.team===g.serve?'队友发球':g.receiver===id?'准备接发球':'等对方发球')
    else if(bird&&g.phase==='live'){
      const coming=me.team===0?g.velocity[0]>0:g.velocity[0]<0
      if(coming&&g.receiver===id&&g.ball[1]-court[1]<3.5&&Math.abs(g.ball[0]-me.p[0])<2.8)hint=this.touch?'挥拍':'挥拍　J / R / K'
    }
    if(!this.watching&&g.doubles&&g.phase==='live'&&g.receiver===id&&hint===g.hint)hint='你接 · '+hint
    const title=(index:0|1)=>bird?(g.doubles?(index?'琥珀':'翡翠'):who(f,f.actors.find(a=>a.team===index)?.id)):index?'紫荆':'榕树'
    const side=(index:0|1)=>'<span class="wl-side team'+index+'">'+title(index)+(!this.watching&&me.team===index?'<i>我</i>':'')+'</span>'
    fill(this.get('score'),'<div>'+side(0)+'<b>'+g.score[0]+'</b><span class="wl-clock">'+clock+'</span><b>'+g.score[1]+'</b>'+side(1)+'</div><small>'+esc(hint)+'</small>')
    const pitch=this.get<HTMLCanvasElement>('pitch')
    pitch.hidden=bird||this.watching
    if(!pitch.hidden)radar(pitch,f,me)
    fill(this.get('result'),g.phase==='over'?'<small>'+venues[g.sport].title+'</small><h3>'+esc(g.hint)+'</h3><div class="wl-row">'+
      btn('quit','回到场边')+(this.watching?'':btn('again',this.waiting?'等朋友确认':'再来一局','wl-primary'))+'</div>':'')
  }
  update(){
    if(this.autoJoin&&!this.hud.editing&&!this.active&&!this.view.transit?.active&&!this.view.journey.pending&&!document.getElementById('boot')){
      this.autoJoin=false;this.hud.openRoom()
    }
    const now=performance.now()
    if(this.panel)this.hall.update(now)
    if(this.link.state==='online'&&now-this.lastPose>=(this.active?55:83)){
      this.lastPose=now
      if(this.star)this.pads.push()
      else this.pose()
    }
    if(this.active){
      if(!this.instructed&&now>this.showTipUntil){this.get('help').hidden=true;this.instructed=true}
      const t=this.get('timing'),power=this.pads.power
      t.hidden=!power
      if(power)t.style.setProperty('--shot',Math.round(power*100)+'%')
    }
    if(this.statusUntil&&now>this.statusUntil){this.get('error').textContent='';this.statusUntil=0}
    if(this.calloutUntil&&now>this.calloutUntil){this.get('say').hidden=true;this.calloutUntil=0}
  }
}

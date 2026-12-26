// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {esc,ico} from '../ui/icons'
import {RoomCursor} from './cursor'
import {isTopic,topicNames,topics} from './directory'
import {Hall} from './hall'
import {btn,fill,place,row,startingAddress} from './labels'
import {friends,presentGathering,parcelUI} from './layout'
import {endpoint,readInvite,sharedAddress,type CampusLink} from './link'
import {RoomShare} from './share'
import {StudentCard} from './student'
import {keepArt,type Page} from './shell'
import {enrollment} from './venues'
import type {Lobby,RoomFrame} from './types'

const quickStart='https://github.com/KevinYoung-Kw/scau-wushan/blob/main/engine/docs/room-quickstart.md'
const live=(page:Page)=>['room','share','manage','leave'].includes(page)
const helpLink='<a target="_blank" rel="noopener noreferrer" href="'+quickStart+'">联机指南'+ico('go')+'</a>'
const secure=()=>location.protocol==='https:'
const addressTip=()=>startingAddress(location)===sharedAddress?'官网已提供房间服务。使用自己的服务时，请填写 wss:// 地址。':secure()?'请填写房主提供的 wss:// 地址。':'各自打开游戏时，请填房主终端里的 ws:// 地址。'
const startHelp=()=>'<strong>和朋友在同一个 Wi-Fi 下玩</strong>'+
  '<p>房主打开联机包，选择「局域网发链接」，从终端给出的网址进入校园。</p>'+
  '<p>创建好友房，再点「邀请朋友」。朋友用浏览器扫码就能加入。</p>'+
  '<div class="wl-row">'+helpLink+btn('custom',ico('settings')+'已有服务地址','wl-secondary')+'</div>'
const route=(page:Page):Page=>live(page)?'room':page==='public'||page==='join'?page:'home'

/** The room service outlives every sheet. Browsing/backing out of a menu
 * cannot quit a room. Only a confirmed leave releases the player's seat. */
export class RoomPanel{
  private page:Page='home'
  private origin:Page='home'
  private launch:Page='home'
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.root.querySelector<T>('#wl-'+id)!
  private action=(key:string)=>this.root.querySelector<HTMLButtonElement>('#wl-panel [data-wl="'+key+'"]')!
  private address=startingAddress(location)
  private reveal:()=>void
  private share:RoomShare
  private student:StudentCard
  private receipt=false
  private hall:Hall
  readonly cursor:RoomCursor
  private firstView=false
  private lastRoster=0
  private statusUntil=0
  private rosterKey=''
  private get code(){return this.get<HTMLInputElement>('code')}
  private get field(){return this.get<HTMLInputElement>('address')}
  get visible(){return !this.get('glass').hidden}
  constructor(private root:HTMLElement,private link:CampusLink,private close:()=>void,admission:import('../ui/admission/print').StudentSource={}){
    this.student=new StudentCard(root,link,admission)
    this.reveal=keepArt(root)
    this.cursor=new RoomCursor(this.get('panel'))
    this.share=new RoomShare(root,link,s=>this.note(s))
    this.hall=new Hall(root,()=>this.address,link,s=>this.note(s))
    this.get('start').innerHTML=startHelp()
    this.get('instructions').innerHTML='<p>'+addressTip()+' '+helpLink+'</p>'
    this.field.placeholder=location.protocol==='https:'?'wss://…/room':'ws://…/room'
    this.code.addEventListener('input',()=>this.note(''))
    this.field.addEventListener('input',()=>this.note(''))
    this.incoming(readInvite(location.hash))
  }
  incoming(code?:string){
    this.receipt=!!code;this.code.value=code??''
    if(this.visible&&code)this.change('join')
  }
  note(text:string,ms=3600){
    const el=this.get('error')
    el.textContent=text;el.hidden=!text
    this.statusUntil=text?performance.now()+ms:0
  }
  open(){
    this.get('glass').hidden=false
    this.change(this.link.state==='online'||this.link.state==='retry'?'room':this.receipt?'join':'home')
  }
  hide(){
    this.hall.show(false)
    this.share.clear()
    if(this.page==='student')this.student.close()
    this.get('glass').hidden=true
    this.note('')
    if(!this.receipt)this.code.value=''
    if(this.link.state==='dial')this.link.leave()
  }
  back(){
    switch(this.page){
      case 'home':case 'room':this.close();break
      case 'share':case 'leave':case 'manage':this.change('room',this.page==='leave'?'leave':this.page);break
      case 'dial':this.link.leave();this.change(this.launch);break
      case 'student':this.change(this.origin,'student');break
      case 'connection':this.change(this.origin);break
      default:this.change('home',this.page==='join'?'enter':'public')
    }
  }
  private change(next:Page,key?:string){
    if(!this.visible)return
    const old=this.page
    if(old==='share')this.share.clear()
    if(old==='student')this.student.close()
    if(next==='student'){
      this.origin=route(old)
      this.student.open();key='roll'
    }
    if(next==='connection'){
      this.origin=route(old)
      this.get('start').hidden=!!this.address
      this.get('manual-service').hidden=!this.address
      this.field.value=this.address
    }
    if(next==='dial')this.launch=route(old)
    if(next==='join'){
      this.get('manual').hidden=this.receipt
      fill(this.get('received'),this.receipt?ico('ticket')+'<strong>收到一份好友邀请</strong>'+btn('edit','换一个','wl-text'):'')
      this.get('join-tip').textContent=this.receipt?'确认后进入朋友的房间，单人存档留在本机。':'请和朋友使用同一房间服务。'
      key??='join'
    }
    this.page=next
    this.student.show(['home','join','public','room'].includes(next))
    if(!live(next))this.reveal()
    const panel=this.get('panel')
    if(next==='home'){
      const cap=this.action('create').querySelector('small')!
      cap.textContent=this.address===sharedAddress?'最多 4 人':this.address===startingAddress(location)?'最多 6 人':'邀请好友'
    }
    if(next==='home'||next==='public'){
      const heading=panel.querySelector<HTMLElement>('[data-sheet="'+next+'"] .wl-kicker')!
      heading.textContent=this.address===sharedAddress?'在线联机':this.address.startsWith('wss:')?'自建联机':'局域网联机'
    }
    panel.dataset.page=next
    panel.dataset.mode=live(next)?'live':'entry'
    for(const sheet of panel.querySelectorAll<HTMLElement>('[data-sheet]'))sheet.hidden=sheet.dataset.sheet!==next
    this.get('utilities').querySelector<HTMLButtonElement>('[data-wl=settings]')!.hidden=!['home','public','join'].includes(next)
    this.action('leave').hidden=next!=='room'
    this.action('back').querySelector('span')!.textContent=next==='home'||next==='room'?'回到校园':'返回'
    this.hall.show(next==='public')
    if(next==='share')this.share.open()
    this.firstView=next==='room'&&!key
    if(next==='room'){this.lastRoster=0;key??='share'}
    this.note('')
    this.label()
    this.get('content').scrollTop=0
    this.cursor.start(key)
    if(next==='join'&&key!=='student'&&!this.receipt&&!this.root.matches('.touch,.pad'))this.code.focus({preventScroll:true})
  }
  private label(){
    const l=this.link
    const state=l.state==='retry'?'正在重连':l.state==='dial'?'连接中':l.state==='online'?'已连接':place(this.address,location)
    const icon=l.state==='retry'||!this.address?'offline':state==='本机试玩'?'desktop':'wifi'
    fill(this.get('state'),ico(icon)+state)
  }
  changed(){
    const l=this.link
    if(l.state==='online'){
      this.receipt=false;this.code.value=''
      if(this.visible&&this.page==='dial')this.change('room')
    }else if(l.state==='dial')this.change('dial')
    else if(l.state==='failed'&&this.visible){
      this.change(this.page==='dial'?this.launch:'home')
      this.note(l.error,6200)
    }
    if(this.visible)this.label()
  }
  private settings(){
    this.change('connection')
  }
  private manage(l:Lobby){
    const lock=l.locked?row('unlock','unlock','允许新朋友加入'):row('lock','lock','暂停新朋友加入')
    const status=l.locked?'已暂停加入，已在房内的朋友仍可重连':l.open?'对同一服务里的玩家公开':'只有持邀请的朋友可以加入'
    const hide=l.open?row('hide','eye','转为好友房'):''
    const buttons=topics.map(t=>btn('publish-'+t,topicNames[t],l.open&&t===l.topic?'wl-selected':'')).join('')
    fill(this.get('controls'),'<div class="wl-nav">'+lock+hide+'</div><p>'+status+'。</p><strong>'+
      (l.open?'更换公开玩法':'选择玩法并公开房间')+'</strong><div class="wl-modes">'+buttons+'</div>')
  }
  handle(key:string,frame?:RoomFrame){
    if(!this.visible)return false
    const l=this.link,lobby=frame?.lobby
    if(key==='back'){this.back();return true}
    if(key==='stop'&&this.page==='dial'){this.back();return true}
    if(key==='leave'){
      const transfer=lobby?.owner===l.id&&frame!.actors.filter(v=>!v.bot).length>1
      this.get('depart').textContent=(transfer?'房主将交给同伴。':'')+'退出后回到自己的校园，单人存档保留。'
      this.change('leave','stay');return true
    }
    if(key==='stay'){this.change('room');return true}
    if(key==='exit-room'&&this.page==='leave'){l.leave();this.close();return true}
    if(l.state==='retry'){this.note('正在恢复你的座位，请稍候。');return true}
    if(key==='student'){this.change('student');return true}
    if(this.page==='student')return this.student.handle(key,note=>{
      this.change(this.origin,'student')
      if(note)this.note(note)
    })
    if(key==='settings'){this.settings();return true}
    if(key==='custom'){
      this.get('start').hidden=true;this.get('manual-service').hidden=false
      this.cursor.start('save-address')
      if(!this.root.matches('.pad'))this.field.focus({preventScroll:true})
      return true
    }
    if(key==='reset-address'){
      this.field.value=startingAddress(location);this.note('')
      if(!this.field.value){
        this.address='';this.get('start').hidden=false;this.get('manual-service').hidden=true
        this.cursor.start('custom');this.label()
      }
      return true
    }
    if(key==='save-address'){
      try{
        if(!this.field.value.trim())throw Error('请先填入房主提供的地址。')
        const url=endpoint(this.field.value)
        if(secure()&&!url.startsWith('wss:'))throw Error('当前页面需要 wss:// 地址。')
        this.address=url;this.change(this.origin);this.note('已设置本次联机的服务地址')
      }catch(e){
        this.note(e instanceof Error&&!(e instanceof TypeError)?e.message:secure()?'请检查 wss:// 地址和端口。':'请检查地址和端口，例如 ws://127.0.0.1:4188/room',5500)
        this.field.focus()
      }
      return true
    }
    if(key==='edit'){this.receipt=false;this.code.value='';this.change('join');this.code.focus();return true}
    if(key==='enter'){this.change('join');return true}
    if(key==='public'||key==='create'||key==='join'){
      if(!this.address){this.settings();return true}
      if(key==='public'){this.change('public');return true}
      const code=key==='join'?readInvite(this.code.value):undefined
      if(key==='join'&&!code){
        this.note('请粘贴完整的邀请链接或邀请码。')
        this.code.focus();return true
      }
      try{l.connect(this.address,code)}catch{this.settings();this.note('请检查房间服务地址。')}
      return true
    }
    if(this.hall.handle(key))return true
    if(l.state!=='online')return true
    if(key==='share'&&!lobby?.locked){this.change('share');return true}
    if(key==='copy'&&this.page==='share'){void this.share.copy();return true}
    if(lobby?.owner===l.id){
      if(key==='manage'){this.change('manage');this.manage(lobby);this.cursor.start();return true}
      if(key==='hide'||key==='lock'||key==='unlock'){l.send({op:'lobby',kind:key});return true}
      if(key.startsWith('publish-')){
        const topic=key.slice(8)
        if(isTopic(topic))l.send({op:'lobby',kind:'publish',topic})
        return true
      }
    }
    return false
  }
  sync(f:RoomFrame,p:Vec){
    if(!this.visible||!live(this.page))return
    const l=this.link,id=l.id,lobby=f.lobby
    const users=f.actors.filter(a=>!a.bot)
    const retry=l.state==='retry',locked=!!lobby?.locked,full=users.length>=(lobby?.capacity??6)
    if(this.page==='share'&&(locked||retry||full)){
      this.change('room')
      this.note(retry?'连接恢复后可以继续邀请。':locked?'房主已暂停加入。':'房间已满。')
    }
    if(this.page==='manage'&&lobby){
      if(lobby.owner!==id)this.change('room')
      else this.manage(lobby)
    }
    if(this.page!=='room')return
    const mode=(lobby?.open?'公开 · '+topicNames[lobby.topic]:'好友房')+(locked?' · 已锁定':'')
    const manage=lobby?.owner===id?btn('manage',ico('adjust')+'管理','wl-text'):''
    fill(this.get('room-name'),'<div class="wl-kicker">'+mode+'</div><h2>'+esc(lobby?.title??'五山同行')+'</h2>'+
      '<div class="wl-meta"><span>同伴　'+users.length+' / '+(lobby?.capacity??6)+'</span>'+manage+'</div>')
    const key=users.map(u=>u.id+':'+u.name).join('.')+'-'+lobby?.owner+'-'+f.missing?.join('.')
    const now=performance.now()
    if(!this.lastRoster||now-this.lastRoster>500||this.rosterKey!==key){
      this.student.show(true,users.find(a=>a.id===id)?.name)
      fill(this.get('friends'),friends(f,id,p));this.lastRoster=now;this.rosterKey=key
    }
    const share=this.action('share')
    const blocked=retry||locked||full
    share.disabled=blocked
    fill(share,locked?ico('lock')+'暂停加入':full?ico('friends')+'已满员':ico('invite')+'邀请朋友')
    this.get('choices').hidden=!!f.offer||!!f.game
    const nowPlaying=f.game?'正在比赛':f.offer?'场地邀请':'一起玩'
    if(this.get('now').textContent!==nowPlaying)this.get('now').textContent=nowPlaying
    const session=this.get('session')
    presentGathering(session,f,id)
    // Only opening the room may place focus on a waiting RSVP. A new
    // request must never steal the focused action while somebody navigates.
    if(this.firstView&&!retry&&session.querySelector('[data-wl=accept]'))this.cursor.start('accept')
    this.firstView=false
    fill(this.get('errand'),f.offer&&enrollment(f.offer).includes(id)?'':parcelUI(f,id,p))
    for(const area of ['choices','session','errand','controls'])this.get(area).inert=retry
    this.action('wave').disabled=retry
  }
  update(now:number,gamepad:boolean){
    if(this.root.classList.contains('pad')!==gamepad){
      this.root.classList.toggle('pad',gamepad)
      this.get('key-ok').textContent=gamepad?'A':'Enter'
      this.get('key-back').textContent=gamepad?'B':'Esc'
    }
    this.hall.update(now)
    if(this.statusUntil&&now>=this.statusUntil)this.note('')
  }
}

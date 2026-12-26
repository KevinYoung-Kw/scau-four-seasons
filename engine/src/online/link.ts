// SPDX-License-Identifier: MIT
import type {RoomFrame,RoomInput,LobbyAction,Topic} from './types'
import {isLobby,isTopic} from './directory'
import {validFleet} from './vehicles'
import {validBins} from './binBook'
import {courtProtocol,expandDelta,motion,vehicleMotion} from './stream'
import {helloFields,packHint,type Rules} from './packs'
import {validNick} from '../content/studentName'

export const sharedAddress='wss://game.kw-aigc.cn/wushan/room'

const codePattern=/^[A-Za-z0-9_-]{32}$/
export function readInvite(s:string){
  const text=s.trim()
  if(codePattern.test(text))return text
  // Never take a WebSocket endpoint from a pasted link or an inbound hash.
  const m=/#room=([A-Za-z0-9_-]{32})$/.exec(text)
  return m?.[1]
}
export function defaultEndpoint(loc:Pick<Location,'protocol'|'host'|'hostname'|'port'>){
  if(loc.protocol==='file:'||(['localhost','127.0.0.1','[::1]'].includes(loc.hostname)&&loc.port==='4187'))return 'ws://127.0.0.1:4188/room'
  return (loc.protocol==='https:'?'wss://':'ws://')+loc.host+'/room'
}
export function endpoint(text:string){
  if(text.trim()===sharedAddress)return sharedAddress
  const url=new URL(text.trim())
  if(url.username||url.password||url.search||url.hash||!['/','/room'].includes(url.pathname))throw Error('请填房间服务的地址，路径为 /room')
  if(url.protocol!=='wss:'&&(url.protocol!=='ws:'||!(/^(localhost|\[::1\]|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2[0-9]|3[01])\.\d+\.\d+)$/.test(url.hostname))))
    throw Error('公网联机请使用 wss:// 地址')
  return url.origin+'/room'
}
const errors:Record<string,string>={
  quota:'今日联机流量已用完，可用局域网继续。',gone:'房间已关闭或转为好友房，请刷新大厅。',locked:'房主已暂停加入，稍后再试。',version:'联机版本不同，请使用同一个游戏包',world:'地图或规则版本不同，请使用同一个游戏包',
  invite:'邀请已失效，请让朋友重新发一次',resume:'原座位已释放，请用邀请重新加入',
  active:'这个座位仍在线',full:'这间房已满，请稍后再试。',busy:'房间服务已满，请稍后再试或使用局域网。',
  rate:'操作太频繁，请稍后重试',input:'此操作与房间版本不兼容',timeout:'连接超时，请检查房间地址'
}
const short=(s:unknown,max=80)=>typeof s==='string'&&s.length<=max
const coordinate=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<1e5
// The local API can supply sparse arrays, which Array.every skips.
const pos=(p:unknown)=>Array.isArray(p)&&p.length===3&&coordinate(p[0])&&coordinate(p[1])&&coordinate(p[2])
export function validFrame(f:any):f is RoomFrame{
  if(!f||!Number.isSafeInteger(f.tick)||f.tick<0||!Array.isArray(f.actors)||f.actors.length>16||
     !Array.isArray(f.events)||f.events.length>12)return false
  if(f.lobby!==undefined&&!isLobby(f.lobby))return false
  const sport=(v:unknown)=>v==='badminton'||v==='football'
  const g=f.game,o=f.offer
  if(g&&(!sport(g.sport)||!pos(g.ball)||!pos(g.velocity)||(g.target!==undefined&&!pos(g.target))||
      !Array.isArray(g.players)||g.players.length>(g.sport==='football'?6:g.doubles?4:2)||g.players.length<1||new Set(g.players).size!==g.players.length||!g.players.every((s:unknown)=>short(s))||
      !Array.isArray(g.score)||g.score.length!==2||!g.score.every(Number.isSafeInteger)||
      !Number.isFinite(g.time)||!Number.isSafeInteger(g.hits)||!short(g.hint,160)||
      !['live','point','ready','over'].includes(g.phase)))return false
  if(o&&(!sport(o.sport)||!short(o.host)||!Number.isSafeInteger(o.ends)||!Array.isArray(o.ready)||
    !Array.isArray(o.extra)||o.extra.length>4||!['practice','together','versus','doubles'].includes(o.format)))return false
  if(f.parcel&&!short(f.parcel.holder)||f.missing!==undefined&&!Array.isArray(f.missing))return false
  if(new Set(f.actors.map((a:any)=>a?.id)).size!==f.actors.length||!validFleet(f.vehicles,f.actors,f.game?.players))return false
  if(!validBins(f))return false
  return f.actors.every((a:any)=>a&&short(a.id)&&short(a.name,24)&&pos(a.p)&&Number.isFinite(a.yaw)&&Number.isFinite(a.speed)&&
    (a.look==null||short(a.look,30))&&(a.hair==null||short(a.hair,30))&&(a.attire==null||short(a.attire,30))&&
    (a.dye==null||short(a.dye,30))&&(a.height==null||Number.isFinite(a.height))&&
    (a.team==null||a.team===0||a.team===1)&&['badminton','football','foot','ride','sit','swim'].includes(a.mode))&&
    f.events.every((e:any)=>e&&Number.isSafeInteger(e.id)&&Number.isSafeInteger(e.at)&&short(e.text,200)&&(e.by==null||short(e.by)))
}
type State='offline'|'dial'|'online'|'retry'|'failed'
/** One in-memory reservation. Reconnect never silently creates a different room. */
export class CampusLink{
  endpoint=''
  state:State='offline'
  id=''
  invite=''
  error=''
  onChange=()=>{}
  onFrame=(_frame:RoomFrame)=>{}
  private resume=''
  private timer?:number
  private ws?:WebSocket
  private seq=0
  private until=0
  private lastPacket=0
  private down=false
  private attempt=0
  private last=-1
  private listing?:string
  private make?:Topic
  private localOnly=false
  nickname=''
  supportsStudent=false
  private streamV2=false
  private binStream=false
  get sharedBins(){return this.sharedVehicles&&this.binStream}
  /** Wait for both ends to negotiate vehicle updates on this socket. */
  get sharedVehicles(){return this.state==='online'&&this.streamV2}
  private pendingName=false
  // A profile edit persists through a brief stall. Only keep the last value,
  // never the pose or match inputs that were suppressed at the same time.
  private publishName(){
    this.pendingName=this.state==='online'&&this.supportsStudent&&validNick(this.nickname)&&
      !this.send({op:'student',name:this.nickname})
  }
  chooseName(name:string){
    if(!validNick(name))return false
    this.nickname=name
    this.publishName()
    return true
  }
  /** For reviewed single-player activities. Installation alone has no effect.
   * Keep the reservation during retries. Never leave a room behind the player's back. */
  async withLocalActivity<T>(run:()=>Promise<T>):Promise<T> {
    if(this.localOnly)throw Error('已有单人玩法在运行。')
    if(this.state!=='offline'&&this.state!=='failed')throw Error('请先离开房间，再启动单人玩法。')
    this.localOnly=true
    try{return await run()}finally{this.localOnly=false}
  }
  get localActivity(){return this.localOnly}
  private sentPose=''
  private sentLook=''
  private fullAt=-Infinity
  constructor(readonly world:string,readonly mods:Rules=[]){helloFields(world,mods)}
  connect(address:string,invite?:string,opening?:{listing:string}|{make:Topic}){
    if(this.localOnly)throw Error('请先结束单人玩法，再加入房间。')
    if(opening&&invite)throw Error('请只选择一个房间')
    if(opening&&('listing' in opening?!/^[A-Za-z0-9_-]{16}$/.test(opening.listing):!isTopic(opening.make)))throw Error('请重新选择房间')
    const url=endpoint(address)
    if(invite&&!codePattern.test(invite))throw Error('邀请码不完整')
    this.leave()
    this.endpoint=url;this.invite=invite??''
    if(opening){
      if('listing' in opening)this.listing=opening.listing
      else this.make=opening.make
    }
    this.open()
  }
  disconnected(){
    if(this.state!=='online'&&this.state!=='retry')return
    this.down=true
    if(this.ws)this.lost(this.ws)
  }
  recovered(){
    if(!this.down)return
    this.down=false
    if(this.state==='retry'&&!this.ws){
      window.clearTimeout(this.timer)
      this.open()
    }
  }
  private open(){
    if(this.until&&Date.now()>=this.until)return this.fail('重连超时，请重新加入')
    if(this.down){
      this.timer=window.setTimeout(()=>this.open(),900)
      return
    }
    this.state=this.resume?'retry':'dial';this.onChange()
    let ws:WebSocket
    // Custom hosts and LAN packages need no subprotocol support.
    try{ws=this.endpoint===sharedAddress ? new WebSocket(this.endpoint,courtProtocol) : new WebSocket(this.endpoint)}catch{return this.fail('无法连接，请检查房间地址或改用 wss://')}
    this.ws=ws
    this.streamV2=false
    this.binStream=false
    this.sentPose=this.sentLook='';this.fullAt=-Infinity
    let base:RoomFrame|undefined
    const watch=()=>{
      this.lastPacket=performance.now()
      window.clearTimeout(this.timer)
      this.timer=window.setTimeout(()=>{
        if(this.ws!==ws)return
        this.lost(ws)
        ws.close()
      },this.state==='online'?8000:7000)
    }
    watch()
    ws.onopen=()=>{
      if(this.ws===ws)ws.send(JSON.stringify({type:'hello',...helloFields(this.world,this.mods),listing:this.listing,make:this.make,invite:this.invite||undefined,resume:this.resume||undefined}))
    }
    ws.onmessage=e=>{
      if(this.ws!==ws)return
      let msg
      if(typeof e.data!=='string'||e.data.length>65536)return this.fail('房间数据异常')
      try{msg=JSON.parse(e.data)}catch{return this.fail('无法读取房间数据')}
      if(msg?.type==='error'){
        if(msg.code==='active'&&this.resume)return this.lost(ws)
        return this.fail(packHint(msg.code,msg.pack)??(Object.hasOwn(errors,msg.code)?errors[msg.code]:'连接中断，请重新加入'))
      }
      if(msg?.type==='welcome'&&this.state!=='online'&&/^p[0-9a-z]{1,16}$/.test(msg.id)&&codePattern.test(msg.invite)&&codePattern.test(msg.resume)){
        if(this.invite&&msg.invite!==this.invite||this.id&&this.id!==msg.id)return this.fail('房间身份不一致')
        this.listing=this.make=undefined
        this.id=msg.id;this.invite=msg.invite;this.resume=msg.resume
        this.attempt=this.until=0;this.state='online';watch()
        // A LAN host may not speak WebSocket subprotocols. Opt in only
        // after its welcome, before a name, pose or passenger input.
        if(msg.stream===2){
          this.binStream=msg.bins===true
          ws.send(this.binStream?'{"type":"stream","v":2,"bins":true}':'{"type":"stream","v":2}')
          this.streamV2=true
        }
        // Older v2 services do not accept a name input. Wait for a positive
        // capability before sending it, ahead of the first pose.
        this.supportsStudent=msg.student===true
        this.publishName()
        this.onChange();return
      }
      if(this.state==='online'){
        const frame=msg?.type==='frame'?msg.frame:expandDelta(base,msg)
        if(validFrame(frame)){
          watch()
          if(this.pendingName)this.publishName()
          base=frame
          if(frame.tick>this.last){this.last=frame.tick;this.onFrame(frame)}
          return
        }
      }
      this.fail('房间数据无效，请确认游戏版本')
    }
    ws.onclose=()=>this.lost(ws)
  }
  private lost(ws:WebSocket){
    if(this.ws!==ws)return
    this.ws=undefined;window.clearTimeout(this.timer);ws.close()
    if(!this.resume)return this.fail(this.endpoint===sharedAddress?'暂时连不上公共服务，请稍后重试。':'房间未连通，请先启动房间服务，再核对地址')
    const now=Date.now()
    if(!this.until)this.until=now+26000
    if(this.until<=now)return this.fail('重连超时，请重新加入')
    this.state='retry';this.onChange()
    this.timer=window.setTimeout(()=>this.open(),Math.min(3000,400*2**this.attempt++))
  }
  private fail(message:string){
    this.clear();this.state='failed';this.error=message;this.onChange()
  }
  private clear(){
    window.clearTimeout(this.timer)
    const old=this.ws;this.ws=undefined
    if(old?.readyState===WebSocket.OPEN)old.send('{"type":"bye"}')
    this.listing=this.make=undefined
    this.supportsStudent=this.pendingName=false
    old?.close();this.id=this.invite=this.resume=this.error=''
    this.seq=this.attempt=this.until=0;this.last=-1;this.down=false
  }
  leave(){
    this.clear();this.state='offline';this.onChange()
  }
  send(input:RoomInput|LobbyAction|{op:'student',name:string}){
    const ws=this.ws
    if(this.state!=='online'||!ws||ws.readyState!==WebSocket.OPEN)return false
    // Never replay stale positions or button presses in a burst after
    // a silent network break, even when the OS still reports 'online'.
    if(this.down||performance.now()-this.lastPacket>900)return false
    if(ws.bufferedAmount>49152&&(input.op==='pose'||input.op==='play'&&!input.key))return false
    if(!this.sharedBins){
      if(input.op==='bin')return false
      if(input.op==='pose'&&input.bins)input={...input,bins:undefined}
    }
    if(!this.sharedVehicles){
      if(input.op==='board'||input.op==='alight'||input.op==='glance')return false
      if(input.op==='pose'&&input.vehicle)input={...input,vehicle:undefined}
    }
    if(input.op==='pose'){
      const now=performance.now(),coords=motion(input),v=input.vehicle
      const chassis=v&&vehicleMotion(v)
      const pose=[...coords,input.mode,...(chassis??[]),input.bins?.join(';')].join('|')
      // A new socket, switch of car, cart interaction or dismount needs
      // the complete identity. Wheel motion alone needs only nine numbers.
      const look=JSON.stringify([input.look,input.hair,input.attire,input.height,input.dye,v?.id,v?.cart])
      if(look===this.sentLook && now-this.fullAt<2200){
        if(this.sentPose===pose)return true
        if(!input.bins){
          ws.send(JSON.stringify(chassis?['v',++this.seq,...coords,chassis]:['p',++this.seq,...coords,input.mode]))
          this.sentPose=pose
          return true
        }
      }
      this.sentLook=look;this.sentPose=pose;this.fullAt=now
    }else if(input.op==='play'||input.op==='alight'||input.op==='board'||input.op==='bin')this.sentPose=''
    ws.send(JSON.stringify({type:'input',seq:++this.seq,input}))
    return true
  }
}

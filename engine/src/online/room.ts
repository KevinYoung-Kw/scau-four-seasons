// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {dist} from '../kernel/math'
import {RATE,type MatchEngine,type RoomFrame,type RoomEvent,type Offer,type RoomActor,type RoomInput,type Parcel,type Say} from './types'
import {ShuttleMatch} from './shuttles'
import {availableNick,validNick} from '../content/studentName'
import {Soccer} from './soccer'
import {stops,venues,capacity,enrollment,invitationLine} from './venues'
import {VehicleBook} from './vehicleBook'
import {validVehicle} from './vehicles'
import {isBin,validSamples} from './binBook'

const names=['榕风','木棉','青禾','晚樱','知夏','照野']
const num=(x:unknown,max:number)=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=max
const near=(a:RoomActor,p:Vec,r=4)=>Math.abs(a.p[1]-p[1])<1.9&&dist(a.p,p)<=r
function intent(v:unknown):v is RoomInput {
  if(!v||typeof v!=='object'||Array.isArray(v))return false
  const s=v as Record<string,unknown>
  switch(s.op){
    case 'pose':return Array.isArray(s.p)&&s.p.length===3&&[0,1,2].every(i=>num((s.p as unknown[])[i],5000))
      &&num(s.yaw,1e6)&&num(s.speed,300)&&Number(s.speed)>=0&&['foot','ride','sit','swim'].includes(s.mode as string)
      &&[s.look,s.hair,s.attire,s.dye].every(f=>f===undefined||typeof f==='string'&&/^[a-zA-Z0-9_.-]{1,30}$/.test(f))
      &&(s.height===undefined||num(s.height,220)&&Number(s.height)>120)
      &&(s.vehicle===undefined||s.mode==='ride'&&validVehicle(s.vehicle))
      &&(s.bins===undefined||validSamples(s.bins))
    case 'bin':return isBin(s.bin)
    case 'board':return [s.id,s.driver].every(x=>typeof x==='string'&&x.length>0&&x.length<=100)
    case 'alight':return true
    case 'glance':return num(s.turn,1.4)
    case 'ask':return (s.sport==='badminton'||s.sport==='football')&&(s.format==='versus'||s.format==='practice'||s.sport==='football'&&s.format==='together'||s.sport==='badminton'&&s.format==='doubles')
    case 'play':return num(s.x,1.001)&&num(s.z,1.001)&&typeof s.fast==='boolean'&&
      (s.key===undefined||['primary','short','power','call','through'].includes(s.key as string))&&
      (s.power===undefined||num(s.power,1)&&Number(s.power)>=0)
    case 'parcel':return ['take','offer','receive','deliver','return'].includes(s.act as string)
    default:return ['wave','accept','decline','exit','again','cancel','ready'].includes(s.op as string)
  }
}
/** One scheduler per invitation. Free-roam positions are social presence only.
 * No inventory, score, player id, NPC state or executable command is accepted. */
export class RoomGame {
  private missing=new Set<string>()
  private tick=0
  private serial=0
  private visitors=new Map<string,RoomActor>()
  private fleet=new VehicleBook(this.visitors)
  private lastDrive=new Map<string,number>()
  private posed=new Set<string>()
  private requests=new Map<string,string>()
  private pending=new Map<string,string>()
  private events:RoomEvent[]=[]
  private cooldown=new Map<string,number>()
  private offer?:Offer
  private match?:MatchEngine & {releaseInputs():void}
  private parcel?:Parcel
  private previous?:Offer
  private rematch=new Set<string>()
  private finishAt=0
  private say:Say=(kind,text,by,actor)=>{
    this.events.push({kind,text,id:++this.serial,at:this.tick,by,actor})
    if(this.events.length>8)this.events.shift()
  }
  add(id:string){
    if(this.visitors.has(id))return
    const inUse=new Set([...this.visitors.values()].map(a=>a.name))
    const name=names.find(n=>!inUse.has(n))??'同学'
    this.visitors.set(id,{id,name,p:[0,0,0],yaw:0,speed:0,mode:'foot'})
  }
  // The seat owns the name. A rejoin keeps the same suffix, even if the
  // other person has left. Repeated edits only queue the latest spelling.
  student(id:string,name:unknown){
    const actor=this.visitors.get(id)
    if(!actor||this.missing.has(id)||!validNick(name))return false
    if(this.requests.get(id)===name){this.pending.delete(id);return true}
    if(this.posed.has(id)&&!this.allow(id,'name',RATE*2)){
      this.pending.set(id,name)
      return true
    }
    this.pending.delete(id)
    this.requests.set(id,name)
    actor.name=availableNick(name,[...this.visitors.values()].filter(a=>a!==actor).map(a=>a.name))
    const playing=this.match?.actors.find(a=>a.id===id)
    if(playing)playing.name=actor.name
    return true
  }
  // A lost socket keeps its reserved seat, team and parcel. Pause only the
  // affected match; spectators and unrelated errands continue normally.
  suspend(id:string){
    const actor=this.visitors.get(id)
    if(!actor||this.missing.has(id))return
    this.missing.add(id);actor.speed=0
    this.fleet.stop(id)
    // The reconnecting client will confirm its actual position before kickoff.
    this.unready(id)
    if(this.match?.game.players.includes(id)){
      this.match.releaseInputs()
      this.say('line',actor.name+' 掉线了，留位 30 秒。')
    }
  }
  resume(id:string){
    const actor=this.visitors.get(id)
    if(!actor||!this.missing.delete(id))return
    if(this.match?.game.players.includes(id)){
      this.say('line',actor.name+'回来了。')
      this.tryRematch()
    }
  }
  remove(id:string){
    this.missing.delete(id)
    const a=this.visitors.get(id)
    if(!a)return
    this.withdraw(id)
    this.fleet.release(id)
    this.lastDrive.delete(id)
    this.visitors.delete(id)
    this.pending.delete(id);this.requests.delete(id)
    const visible=this.posed.delete(id)
    for(const key of this.cooldown.keys())if(key.startsWith(id+'/'))this.cooldown.delete(key)
    if(visible)this.say('arrival',a.name+'离开了',undefined,id)
  }
  private withdraw(id:string){
    if(this.offer&&(this.offer.host===id||this.offer.guest===id)){
      this.offer=undefined;this.say('line','先散了，想玩随时再约。')
    }
    if(this.offer?.extra.includes(id)){
      this.offer.extra=this.offer.extra.filter(p=>p!==id)
      this.unready(id)
    }
    if(this.match?.game.players.includes(id)){
      const m=this.match
      if(m.game.players.length>1&&m.game.phase!=='over'&&m.substitute?.(id)){
        this.rematch.delete(id)
        const [host,guest,...extra]=m.game.players
        if(this.previous)this.previous={...this.previous,host,guest,extra,ready:[...m.game.players]}
      }else{
        this.match=undefined;this.previous=undefined;this.rematch.clear()
        this.say('line','散场了，下回接着打。')
      }
    }
    if(this.parcel?.holder===id&&!this.parcel.delivered)this.returnParcel()
  }
  private returnParcel(){
    this.parcel=undefined
    this.say('line','饭先放我这儿，等你们顺路再来拿。','小宁','town.ning')
  }
  private allow(id:string,action:string,delay:number){
    const key=id+'/'+action
    if(this.tick<(this.cooldown.get(key)??0))return false
    this.cooldown.set(key,this.tick+delay);return true
  }
  private handover(a:RoomActor,act:Extract<RoomInput,{op:'parcel'}>['act']){
    const p=this.parcel
    if(!this.posed.has(a.id)||this.match?.game.players.includes(a.id)||this.offer&&enrollment(this.offer).includes(a.id))return
    if(act!=='return'&&a.mode!=='foot')return
    if(act==='take'&&!p&&near(a,stops.west.point)){
      this.parcel={holder:a.id,first:a.id,since:this.tick}
      this.say('line',a.name+'，袋子下面托一下！你俩顺路给阿禾捎过去吧。','小宁','town.ning')
    }else if(p&&!p.delivered){
      if(act==='receive'&&p.holder!==a.id&&p.offerUntil&&p.offerUntil>this.tick){
        const giver=this.visitors.get(p.holder)
        if(!giver||giver.mode!=='foot'||this.missing.has(giver.id)||!near(a,giver.p,3))return
        p.accepted=a.id;p.holder=a.id;p.offerUntil=undefined
        this.say('line',giver.name+'把饭递给了'+a.name,undefined,a.id)
      }else if(p.holder===a.id){
        if(act==='return')this.returnParcel()
        else if(act==='offer'&&!p.accepted&&this.allow(a.id,'offer',RATE*2)){
          p.offerUntil=this.tick+RATE*12
          this.say('line','帮我接一下，袋里有汤。',a.name,a.id)
        }else if(act==='deliver'&&p.accepted&&near(a,stops.steps.point)){
          p.delivered=this.tick+RATE*12
          this.say('line','还热着呢！你俩一人跑一段啊？下次我去西园。','阿禾','town.he')
        }
      }
    }
  }
  private atVenue(a:RoomActor,o:Offer){
    return this.posed.has(a.id)&&a.mode==='foot'&&near(a,venues[o.sport].point,16)
  }
  private unready(id:string){
    const o=this.offer
    if(o?.ready.includes(id))o.ready=o.ready.filter(p=>p!==id)
  }
  private tryStart(o:Offer){
    if(!o.guest&&o.format!=='practice')return
    const ids=enrollment(o)
    if(ids.some(id=>!o.ready.includes(id)||this.missing.has(id)))return
    if(o.lockAt&&this.tick<o.lockAt&&ids.length<Math.min(capacity(o),this.visitors.size))return
    this.start(o)
  }
  private tryRematch(){
    const g=this.match?.game
    if(g?.phase!=='over'||!this.previous||g.players.some(id=>this.missing.has(id)||!this.rematch.has(id)))return false
    this.start(this.previous)
    return true
  }
  private start(offer:Offer){
    const humans=enrollment(offer).map(id=>this.visitors.get(id)!)
    for(const a of humans)this.fleet.release(a.id)
    this.match=offer.sport==='badminton'?new ShuttleMatch(humans,this.say,offer.format==='doubles'):new Soccer(humans,offer.format==='together',this.say)
    this.finishAt=0;this.previous=offer;this.offer=undefined;this.rematch.clear()
  }
  input(id:string,value:unknown):boolean{
    const a=this.visitors.get(id)
    if(!a||this.missing.has(id)||!intent(value))return false
    const m=this.match,o=this.offer,v=value
    const playing=m?.game.players.includes(id)
    const carrying=this.parcel?.holder===id&&!this.parcel.delivered
    switch(v.op){
      case 'pose':
        if(!playing&&!this.fleet.passenger(id)){
          const old=this.fleet.get(id)
          if(old&&old.id===v.vehicle?.id&&(old.passengers.length||this.fleet.bins.list()?.some(b=>b.driver===id))){
            // A saved game or recovery can relocate a car between two
            // publishes. Keep the guests on their side of the jump. A
            // long gap (background tab or reconnect) gets real travel time.
            const seconds=(this.tick-(this.lastDrive.get(id)??this.tick))/RATE
            const reach=18+Math.max(65,Math.abs(old.speed),Math.abs(v.vehicle.speed))*seconds
            if(dist(v.vehicle.p,old.p)>reach)this.fleet.release(id)
          }
          a.p=[...v.p];a.yaw=Math.atan2(Math.sin(v.yaw),Math.cos(v.yaw));a.mode=v.mode;a.speed=v.speed
          this.fleet.drive(a,v.vehicle,v.bins)
          if(v.bins)this.fleet.bins.update(a,this.fleet.get(id),v.bins)
          if(this.fleet.get(id))this.lastDrive.set(id,this.tick)
          else this.lastDrive.delete(id)
          if(this.allow(id,'look',RATE*2)){
            a.look=v.look;a.hair=v.hair;a.dye=v.dye;a.height=v.height;a.attire=v.attire
          }
          // Wait for the first pose so the optional student name arrives
          // before any visible character or greeting.
          if(!this.posed.has(id))this.say('arrival',a.name+'来了',undefined,id)
          this.posed.add(id)
          if(o?.ready.includes(id)&&!this.atVenue(a,o))this.unready(id)
        }
        break
      case 'bin':
        if(!playing&&!carrying&&this.posed.has(id)&&!this.fleet.passenger(id)&&!this.fleet.get(id)&&
          this.allow(id,'board',RATE/5)&&this.fleet.bins.board(id,v.bin))this.unready(id)
        break
      case 'board':
        if(!playing&&this.posed.has(id)&&!this.missing.has(v.driver)&&this.allow(id,'board',RATE/5)){
          if(this.fleet.board(id,v.driver,v.id)){
            this.lastDrive.set(v.driver,this.tick)
            this.unready(id)
          }
        }
        break
      case 'alight':this.fleet.alight(id);break
      case 'glance':
        if(!playing&&this.allow(id,'head',4))this.fleet.glance(id,v.turn)
        break
      case 'play':if(m&&playing&&!m.game.players.some(p=>this.missing.has(p)))m.play(id,v);break
      case 'wave':
        if(!playing&&this.allow(id,'wave',2*RATE)){
          a.action='wave';a.actionId=(a.actionId??0)+1
          this.say('wave',a.name+'朝你挥了挥手',a.name,id)
          if(this.posed.has(id)){
            for(const k of ['west','steps'] as const){
              const stop=stops[k]
              if(near(a,stop.point)&&this.allow(id,'talk',6*RATE))this.say('line',k==='west'?
                this.parcel?'饭已经有人带过去了。':'正好你们在，帮我给阿禾捎个饭？':
                this.parcel?.delivered?'谢谢啦，回头见！':'小宁还在西园吧？我等她的饭呢。',stop.who,stop.actor)
            }
          }
        }
        break
      case 'parcel':this.handover(a,v.act);break
      case 'ask':
        if(m||o||carrying||!this.allow(id,'ask',RATE))break
        this.offer={host:id,sport:v.sport,format:v.format,ends:this.tick+RATE*65,ready:[],extra:[]}
        this.say('line',invitationLine(this.offer,a.name),venues[v.sport].host,venues[v.sport].actor)
        break
      case 'accept':
        if(o&&!enrollment(o).includes(id)&&enrollment(o).length<capacity(o)&&!carrying&&(!o.lockAt||this.tick<o.lockAt)){
          if(!o.guest){
            o.guest=id
            if(capacity(o)>2&&this.visitors.size>2)o.lockAt=this.tick+RATE*10
          }else o.extra.push(id)
          o.ends=this.tick+RATE*65
          this.say('line',a.name+'应约了，场上见。')
        }
        break
      case 'ready':
        if(!o||(!o.guest&&o.format!=='practice')||!enrollment(o).includes(id)||!this.atVenue(a,o))break
        if(!o.ready.includes(id))o.ready.push(id)
        this.tryStart(o)
        break
      case 'cancel':case 'decline':
        if(o&&enrollment(o).includes(id))this.withdraw(id)
        break
      case 'exit':if(playing||o&&enrollment(o).includes(id))this.withdraw(id);break
      case 'again':
        if(m&&playing&&m.game.phase==='over'&&this.previous&&!this.rematch.has(id)){
          this.rematch.add(id)
          if(!this.tryRematch())this.say('line',a.name+'还想再来一局。')
        }
    }
    return true
  }
  step(){
    this.tick++
    for(const [id,name] of this.pending){
      if(!this.missing.has(id)&&this.tick>=(this.cooldown.get(id+'/name')??0))this.student(id,name)
    }
    if(this.offer&&this.tick>=this.offer.ends){this.offer=undefined;this.say('line','约球超时，等人齐再约。')}
    if(this.offer?.lockAt)this.tryStart(this.offer)
    if(this.parcel){
      if(this.parcel.delivered&&this.tick>=this.parcel.delivered)this.parcel=undefined
      else if(this.parcel.offerUntil&&this.tick>=this.parcel.offerUntil)this.parcel.offerUntil=undefined
      else if(!this.parcel.delivered&&this.tick-this.parcel.since>RATE*900)this.returnParcel()
    }
    if(this.match&&!this.match.game.players.some(id=>this.missing.has(id))){
      this.match.step()
      if(this.match.game.phase==='over'){
        if(!this.finishAt)this.finishAt=this.tick+45*RATE
        if(this.tick>=this.finishAt)this.withdraw(this.match.game.players[0])
      }
    }
    while(this.events.length&&this.tick-this.events[0].at>4*RATE)this.events.shift()
  }
  frame():RoomFrame{
    const m=this.match
    const actors=[...this.visitors.values()].filter(a=>this.posed.has(a.id)&&!m?.game.players.includes(a.id))
    if(m)actors.push(...m.actors)
    const p=this.parcel
    if(p&&!p.delivered){
      const i=actors.findIndex(a=>a.id===p.holder)
      if(i>=0)actors[i]={...actors[i],parcel:p.offerUntil?'offer':'hold'}
    }
    const vehicles=this.fleet.list(),bins=this.fleet.bins.list()
    return {tick:this.tick,actors,events:this.events,offer:this.offer,game:m?.game,host:this.previous?.host,parcel:this.parcel,missing:this.missing.size?[...this.missing]:undefined,...(vehicles?{vehicles}:{}),...(bins?{bins}:{})}
  }
}

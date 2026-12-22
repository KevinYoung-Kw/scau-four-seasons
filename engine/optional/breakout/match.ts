// SPDX-License-Identifier: MIT
import type {Vec,Entity} from '../../src/content/schema'
import type {World} from '../../src/kernel/world'
import type {Fact} from '../../src/kernel/events'
import {DT,HZ,type Cmd} from '../../src/kernel/protocol'
import {clamp,delta,dist,forward,look,mul,norm,plane,right,vadd,wave} from '../../src/kernel/math'
import {playerInZone} from '../../src/kernel/zones'
import {actorHeight} from '../../src/systems/stance'
import {face} from '../../src/systems/facing'
import type {Catalog,Stock} from '../../src/systems/inventory'
import {Network,type Drop} from './lanes'
import {autoOpen,itinerary,along,groundAt,landingAt,type AirRoute} from './flight'
import {atHeight,availability,buildCaches,circleAt,contact,exits,inGarage,locationOf,makeCircles,outside,people,randomSource,span,
  type Cache,type Pace,type Phase,type Port,type Ring} from './rules'
import {bag,type End,type Finish,type Goods} from './profile'

export type Bot={
  id:number;p:Vec;yaw:number;node:number;route:number[];state:'in'|'out'|'away';hp:number;guard:number
  tags:number;pack:Stock;goal:number;think:number;fire:number;velocity:number;target:number;searched:number
  lastSeen?:Vec;memory:number;preferExit:boolean;exitId:number;wait:number;nextTurn:number
  loaded:number;reload:number;flash:number;hit:number;lootAt:number;landed:boolean
}
export type Paint={owner:number;pos:Vec;old:Vec;velocity:Vec;life:number;item?:string}
export type Burst={kind:'hit'|'shot'|'aid'|'tag'|'loot'|'land'|'extract'|'zone'|'empty'|'start';p:Vec;at:number;id?:number}
export type Prompt={op:'search'|'exit'|'ride'|'off'|'ready';title:string;note:string;exit?:Port;box?:Cache;ride?:string}
type Move={p:Vec;id:number;hp:number;guard:number}
const gun='kit.wave'
const bounded=(u:number)=>clamp(u,0,1)
export class Round{
  readonly rand:()=>number
  readonly bots:Bot[]=[]
  readonly boxes:Cache[]
  readonly ports:Port[]
  onSound?:(event:Burst)=>void
  readonly shots:Paint[]=[]
  readonly notes:{at:number;text:string}[]=[]
  readonly duration:number
  readonly circles:number[][]
  readonly you={id:0,p:[0,0,0] as Vec,hp:100,guard:0}
  readonly line:AirRoute
  readonly drop:Drop
  assisted=true
  private approach?:Vec
  private approachAt=0
  get flightTime(){return this.line.release}
  get altitude(){return Math.max(0,this.w.actor.p[1]-groundAt(this.w,this.w.actor.p))}
  phase:Phase='flight'
  clock=0
  age=0
  stageAt=0
  flightAge=0
  tags=0
  private openedByPlayer=new Set<number>()
  get searched(){return this.openedByPlayer.size}
  reloads=2
  from=-1
  hitTime=-100
  hitMarked=-100
  private gearAt=-1
  private requestedRide=''
  holstered=false
  ring:Ring
  result?:Finish
  port?:Port
  zoneCooldown=0
  left=0
  clip=8
  landedAt=0
  outOfBounds=false
  private stepIndex=0
  private equipped=false
  private nextUid=1000
  private lastWarn=-10
  constructor(readonly w:World,readonly net:Network,readonly inv:Goods,readonly types:Catalog,readonly id:string,
              readonly items:Stock,readonly pace:Pace,seed:number,readonly onNotice:(s:string)=>void=()=>{},drop?:Drop){
    const rand=this.rand=randomSource(seed)
    this.duration=span(pace)
    // Launch the independent activity at a clear daytime hour. The original
    // campus clock and weather are restored with the caller's snapshot.
    w.run({type:'time',hour:14.3})
    this.drop=drop??net.drops[Math.floor(rand()*net.drops.length)]
    this.circles=makeCircles(net,rand)
    this.ring=circleAt(this.circles,0,this.duration)
    this.ports=exits(net,this.duration)
    this.line=itinerary(net,this.drop,rand)
    this.boxes=buildCaches(net,types,rand,this.drop.p)
    const used=new Set<number>()
    const order=net.drops.map(d=>({d,weight:rand()})).sort((a,b)=>a.weight-b.weight)
    for(let i=1;i<people.length;i++){
      const site=i<=2?this.drop:order[(i-3)%order.length].d
      const gap=i===1?55:i===2?102:44+rand()*102
      const angle=rand()*2*Math.PI
      const mark=vadd(site.p,forward(angle),gap)
      const node=net.closest(mark,j=>{
        const point=net.points[j]
        if(net.near[j].length<2||inGarage(point)||plane(point,this.drop.p)<39)return false
        for(const k of used)if(plane(point,net.points[k])<36)return false
        return true
      })
      if(node<0)throw Error('对手起点不足')
      used.add(node)
      const p=[...net.points[node]] as Vec
      p[1]+=210+rand()*6
      this.bots.push({id:i,p,node,yaw:rand()*6.28-3.14,route:[],state:'in',hp:100,guard:0,tags:0,pack:{},goal:-1,think:0,
        fire:2+rand()*9,velocity:0,target:-1,searched:0,memory:0,preferExit:i%4===0,exitId:-1,wait:0,nextTurn:0,loaded:8,
        reload:0,flash:-2,hit:-2,lootAt:0,landed:false})
    }
    for(const [id,g] of Object.entries(w.state.gates))if(id.startsWith('arena.door.north-'))g.mode='open'
    // Move the campus props out of the drop zones until the host restores
    // its snapshot. Keep both display sets together beside the garage wall.
    w.physics.warp('freight.crate',[96.6,-4.45,575.92])
    for(const id of ['kit.case','kit.rack','kit.camera','kit.toy','kit.sun',gun]){
      const e=w.defs.get(id)
      if(!e?.body)continue
      const q=e.p
      w.physics.warp(id,[q[0]+.4,q[1]-4.8,q[2]+105.54],w.physics.q(id))
    }
    const a=w.actor
    a.p=[...this.line.from];a.yaw=this.line.yaw;a.facing=face(a.yaw);a.pitch=-.54
    a.v=[0,0,0];a.grounded=false;w.physics.place(a.p)
    this.you.p=a.p
    w.activityAllows=cmd=>this.permits(cmd)
  }
  get living(){return this.bots.filter(b=>b.state==='in').length+Number(this.you.hp>0)}
  get waiting(){return this.phase==='flight'}
  get airborne(){return this.phase==='fall'||this.phase==='glide'}
  get progress(){return this.port?bounded(this.left/this.port.seconds):0}
  get reserves(){return this.reloads+(this.items.pods??0)}
  get armed(){return this.w.actor.held===gun}
  get vehicle(){
    const id=this.w.actor.riding
    if(!id)return
    const state=this.w.state.vehicles[id]
    return {id,name:this.w.defs.get(id)!.name,speedKmh:Math.round(Math.abs(state.speed)*3.6)}
  }
  private get wantGun(){
    const a=this.w.actor
    return !this.holstered&&!this.requestedRide&&!a.riding&&!a.transition&&!a.water?.swimming
  }
  toggleWeapon(){
    if(this.phase!=='play'||this.result)return
    if(this.w.actor.riding||this.w.actor.transition||this.requestedRide){this.onNotice('下车后再切换装备');return}
    this.holstered=!this.holstered
    this.gearAt=0
    this.onNotice(this.holstered?'已收枪 · G 拔枪':'拔枪')
  }
  // Keep the manual choice across a ride. Release in the simulation first
  // so mounting never competes with a shot or an unfinished reload.
  board(id:string){
    if(this.phase!=='play'||this.result||this.requestedRide||this.w.actor.transition||this.w.actor.riding)return
    if(this.port)this.cancelExit('上车会中断撤离')
    this.requestedRide=id
    this.gearAt=0
  }
  nearestVehicle(id?:string){
    const a=this.w.actor
    let best=Infinity,found:Entity|undefined
    for(const e of this.w.rides){
      if(id&&id!==e.id||!this.rideable(e))continue
      const p=this.w.position(e.id)
      if(!id&&inGarage(p)!==inGarage(a.p))continue
      const d=dist(p,a.p)
      if(d<best){best=d;found=e}
    }
    if(found)return {title:found.name,p:[...this.w.position(found.id)] as Vec,vehicle:found.id}
  }
  rideable(e:Entity){
    const state=this.w.state.vehicles[e.id]
    return e.id!==this.w.actor.riding&&!e.ride?.cart&&!state.service&&!state.fall
  }
  private permits(cmd:Cmd){
    if(this.result)return false
    if(cmd.type==='look'||cmd.type==='move')return true
    if(this.phase!=='play')return false
    if(cmd.type==='equip')return this.wantGun&&cmd.id===gun&&!cmd.partner
    if((cmd.type==='activate'||cmd.type==='aim'||cmd.type==='reload')&&(!this.wantGun||!this.armed))return false
    if(cmd.type==='drop')return this.armed&&!this.wantGun
    if(cmd.type==='reload'){
      if(!this.reserves)this.empty()
      return this.reserves>0
    }
    if(cmd.type==='activate'&&!this.clip){this.empty();return false}
    if(cmd.type==='ride')return this.w.availableRide()?.id===cmd.id
    return ['jump','crouch','aim','activate','dismount','bell','cancel','right','panel'].includes(cmd.type)
  }
  signal(kind:Burst['kind'],p:Vec=this.you.p,id?:number){
    this.onSound?.({kind,at:this.clock,p:[...p],id})
  }
  note(text:string){
    this.notes.unshift({at:this.clock,text});this.notes.length=Math.min(this.notes.length,4)
  }
  jump(){
    const a=this.w.actor
    if(this.waiting){
      this.phase='fall';this.stageAt=this.clock
      this.assisted=plane(a.p,this.drop.p)<245
      a.v=mul(this.line.axis,12);a.v[1]=-2
      this.signal('start')
    }else if(this.phase==='fall'){
      this.phase='glide';this.stageAt=this.clock;this.signal('land')
    }
  }
  private flight(){
    const a=this.w.actor
    if(this.waiting){
      this.flightAge+=DT
      a.p=along(this.line,this.flightAge);a.v=[0,0,0];a.grounded=false
      this.w.physics.place(a.p)
      if(this.flightAge>=this.flightTime)this.jump()
      return
    }
    const alt=this.altitude
    if(this.phase==='fall'&&alt<=autoOpen)this.jump()
    const open=this.phase==='glide',age=this.clock-this.stageAt
    const x=a.motion.right,y=a.motion.forward,steer=vadd(mul(right(a.yaw),x),forward(a.yaw),y)
    const moving=norm(steer)>.12
    if(moving&&this.assisted){
      this.assisted=false
      this.onNotice('自由滑翔 · 松开方向键可自动寻找附近空地')
    }
    const speed=open?18:20
    let target=mul(steer,speed/Math.max(1,norm(steer)))
    if(this.assisted)this.approach=this.drop.p
    else if(open&&alt<56&&(!moving||alt<16)){
      if(!this.approach&&this.clock>=this.approachAt){
        this.approachAt=this.clock+.55
        const predict=vadd(a.p,a.v,clamp(alt/14,.2,1))
        this.approach=landingAt(this.w,this.net,predict[0],predict[2])?.p
      }
    }else this.approach=undefined
    if(this.approach){
      const d=plane(a.p,this.approach)
      const pace=Math.min(speed,d*2.3,Math.max(8,d*7.5/Math.max(alt-30,1)))
      target=mul(delta(this.approach,a.p),pace/Math.max(d,.01))
    }
    const [l,t,width,height]=this.net.data.area
    const factor=1-Math.exp(-DT*(open?5:2.6))
    for(const k of [0,2] as const){
      a.v[k]+=(target[k]-a.v[k])*factor
      const lo=k===0?l+1:t+1,hi=k===0?l+width-1:t+height-1
      a.v[k]=clamp(a.v[k],Math.min(0,(lo-a.p[k])/.5),Math.max(0,(hi-a.p[k])/.5))
    }
    if(open){
      const gap=this.approach?plane(a.p,this.approach):0
      const goal=gap>alt*1.4&&alt>11?-3.45:alt<6?-3.55:moving?-7.25:-6.25
      a.v[1]=Math.max(-31,a.v[1]+(goal+1.65-a.v[1])*Math.min(1,DT*(3.1+Math.min(age*4,4))))
    }
  }
  before(){
    if(this.result)return
    this.stepIndex++
    this.clock=this.stepIndex*DT
    if(this.phase!=='play')this.flight()
    else{
      const w=this.w,a=w.actor
      if(this.armed&&!this.wantGun){
        w.request({type:'drop'})
      }else if(this.requestedRide){
        const id=this.requestedRide
        this.requestedRide=''
        if(w.availableRide()?.id===id)w.request({type:'ride',id})
        else this.onNotice('靠近车门或车把，留出上下车空间')
      }else if(!a.held&&this.wantGun&&this.clock>=this.gearAt){
        this.gearAt=this.clock+.4
        w.request({type:'equip',id:gun})
      }
    }
  }
  after(events:readonly Fact[]){
    if(this.result)return
    const a=this.w.actor
    this.you.p=a.p
    if(this.waiting)return
    if(this.airborne){
      if(a.grounded||a.water?.swimming){
        this.phase='play';this.stageAt=this.clock;this.landedAt=this.clock
        const supply=this.closestCache()
        if(supply&&plane(supply.p,a.p)<35&&!a.motion.forward&&!a.motion.right){
          a.yaw=look(a.p,supply.p);a.facing=face(a.yaw)
        }
        a.pitch=-.155;a.v=[0,0,0]
        if(a.grounded)this.w.state.lastSafe=this.w.view
        this.signal('land')
        this.note('已着陆 · 训练发射器就绪')
        if(!supply||plane(supply.p,a.p)>140)this.onNotice('按 M 查看周边和撤离路线')
      }else{
        const alt=this.altitude
        for(const b of this.bots){
          const floor=this.net.points[b.node][1]
          b.p[1]=floor+alt*(1+.09*Math.sin(b.id*2.25)*bounded((210-alt)/35))
        }
        return
      }
      for(const b of this.bots){
        b.p=[...this.net.points[b.node]];b.landed=true
        b.think=this.clock+this.rand()*.72;b.fire=this.clock+12+this.rand()*9
        if(plane(b.p,a.p)<24){b.fire+=10;b.think+=2}
      }
    }
    this.age=this.clock-this.landedAt
    const previous=this.ring
    this.ring=circleAt(this.circles,this.age,this.duration)
    if(previous.stage!==this.ring.stage||previous.moving!==this.ring.moving){
      this.signal('zone')
      this.onNotice(this.ring.moving?'安全区开始收缩':this.ring.stage===4?'收圈加快 · 请离开地库':'第 '+this.ring.stage+' 阶段 · 前往白圈')
    }
    if(!previous.closing&&this.ring.closing)this.onNotice('所有撤离点关闭 · 争取最后一席')
    for(const e of events)this.fact(e)
    if(!this.armed&&!this.w.physics.stored.has(gun))this.w.physics.packTool(gun,true)
    if(this.armed&&!this.equipped){this.equipped=true;this.signal('start')}
    if(this.stepIndex%3===0)this.aiStep(3*DT)
    if(this.result)return
    this.paintStep()
    if(this.result)return
    this.outOfBounds=outside(a.p,this.ring)
    if(this.age>=this.zoneCooldown){
      this.zoneCooldown=this.age+.5
      const damage=this.age>=this.duration?22:[.5,1,2,3,6,10][this.ring.stage-1]
      for(const bot of this.bots)if(bot.state==='in'&&(outside(bot.p,this.ring)||this.age>=this.duration))this.hit(bot,-1,damage,true)
      if((this.outOfBounds||this.age>=this.duration)&&this.you.hp>0)this.hit(this.you,-1,damage,true)
    }
    if(this.result)return
    if(this.living===1){this.end('champion',locationOf(this.w,this.you.p));return}
    if(this.port){
      const which=this.port
      if(!this.inside(which)||availability(which,this.age,!!this.items.permit)!=='open'||this.hitTime>this.clock-this.left-DT*.5){
        this.cancelExit('撤离中断，重新确认后可继续')
      }else{
        this.left+=DT
        if(this.left>=which.seconds){
          if(which.permit)this.inv.take(this.items,'permit')
          which.used++;this.end('extract',which.title)
        }
      }
    }
  }
  private fact(e:Fact){
    if(e.type==='toy.launched'&&e.subject===gun&&e.target){
      const velocity=mul(e.data!.axis as Vec,39)
      const pos=this.w.physics.p(e.target)
      // The scene's soft round is the same object, with competition velocity.
      // No independent hit event can pass a wall or a reload.
      this.w.physics.object(e.target).setLinvel({x:velocity[0],y:velocity[1],z:velocity[2]},true)
      this.clip=Number(e.data!.remaining)
      this.shots.push({owner:0,pos,old:pos,velocity,life:1.25,item:e.target})
      this.signal('shot',pos,0)
      if(this.port)this.cancelExit('发射会中断撤离')
    }else if(e.type==='toy.reloaded'&&e.target===gun){
      this.clip=8
      if(this.reloads>0)this.reloads--
      else this.inv.take(this.items,'pods')
      this.shots.splice(0,this.shots.length,...this.shots.filter(s=>s.owner!==0))
      this.signal('loot')
    }else if(e.type==='device.interrupted'&&e.data?.reason==='empty-device')this.empty()
    else if(e.type==='vehicle.mounted')this.onNotice('WASD 驾驶 · 空格刹车 · E 下车')
    else if(e.type==='vehicle.dismounted')this.gearAt=0
    else if(e.type==='command.rejected'&&e.data?.cmd==='ride')this.onNotice('车门前需要留出空间')
    else if(e.type==='command.rejected'&&e.data?.cmd==='dismount')this.onNotice('停稳后在空旷处下车')
    else if(e.type==='actor.recovered'){
      this.note('已回到最近的安全落脚处')
    }
  }
  empty(){
    if(this.clock-this.lastWarn<1.4)return
    this.lastWarn=this.clock;this.signal('empty')
    this.onNotice(this.reserves?'按 R 换筒':'需要寻找彩弹补充筒')
  }
  private inside(e:Port){
    const a=this.w.actor
    const gate={id:'point.'+e.code,name:e.title,p:atHeight(e.p,1.25),zone:{size:[5.8,2.5,5.8]}} as Entity
    return !!(a.grounded&&!a.riding&&!a.seated&&!a.transition&&
      Math.abs(a.p[1]-e.p[1])<.84&&plane(a.p,e.p)<=2.8&&playerInZone(a.p,gate))
  }
  canReach(box:Cache){
    const a=this.w.actor
    if(!a.grounded||a.riding||a.transition||a.seated||Math.abs(a.p[1]-box.p[1])>.83||plane(a.p,box.p)>3.2)return false
    return !this.w.physics.cast(atHeight(a.p),atHeight(box.p,.46),.048,['player',gun])
  }
  closestCache(){
    let found:Cache|undefined,best=Infinity
    for(const c of this.boxes){
      if(!Object.keys(c.items).length)continue
      const cost=dist(c.p,this.you.p)+(inGarage(c.p)!==inGarage(this.you.p)?160:0)+(this.openedByPlayer.has(c.uid)?320:0)
      if(cost<best){best=cost;found=c}
    }
    return found
  }
  prompt():Prompt|undefined{
    const a=this.w.actor
    if(this.phase!=='play'||a.transition)return
    if(a.riding)return {op:'off',title:'下车',note:'停稳后下车'}
    const port=this.ports.find(e=>this.inside(e))
    if(port){
      const state=availability(port,this.age,!!this.items.permit)
      if(state==='open')return {op:'exit',exit:port,title:this.port?'取消撤离':'确认撤离',note:port.title+' · 停留 '+port.seconds+' 秒'}
    }
    const box=this.boxes.filter(c=>Object.keys(c.items).length&&this.canReach(c)).sort((l,r)=>plane(a.p,l.p)-plane(a.p,r.p))[0]
    if(box)return {op:'search',box,title:box.opened?'查看物品':'搜索',note:box.name}
    const focus=this.w.rideFocus()
    if(focus?.ready)return {op:'ride',ride:focus.vehicle.id,title:'驾驶',note:focus.vehicle.name}
    if(focus)return {op:'ready',title:focus.vehicle.name,note:'退半步或换到另一侧上车'}
    if(port)return {op:'ready',title:port.title,note:this.portHint(port)}
  }
  portHint(port:Port){
    const s=availability(port,this.age,!!this.items.permit)
    return s==='closed'?'已关闭':s==='wait'?Math.ceil(port.opens-this.age)+' 秒后开放':s==='locked'?'需要车库通行券':
      '剩 '+(port.limit-port.used)+' 席 · '+Math.ceil(port.closes-this.age)+' 秒后关闭'
  }
  interact(){
    if(this.waiting||this.airborne){this.jump();return}
    if(this.phase!=='play')return
    const prompt=this.prompt()
    if(!prompt){this.onNotice('靠近物资、车辆或绿色撤离标记');return}
    if(this.port){this.cancelExit('已取消撤离');return}
    if(prompt.op==='search'&&prompt.box){
      const b=prompt.box
      if(!b.loot)this.openedByPlayer.add(b.uid)
      b.opened=true;this.signal('loot',b.p);return b
    }
    if(prompt.op==='exit'){this.port=prompt.exit;this.left=0;this.signal('extract');return}
    if(prompt.op==='off'){this.w.request({type:'dismount'});return}
    if(prompt.ride){this.board(prompt.ride);return}
    this.onNotice(prompt.note)
  }
  cancelExit(reason:string){this.left=0;this.port=undefined;this.onNotice(reason)}
  consume(id:string){
    const t=this.types.get(id)
    if(!t||this.phase!=='play'||!this.items[id])return false
    const guard=t.kind==='guard'
    if(!guard&&!['food','aid','drink'].includes(t.kind))return false
    const meter=guard?'guard':'hp',max=guard?75:100
    if(this.you[meter]>=max||!this.inv.take(this.items,id))return false
    this.you[meter]=Math.min(max,this.you[meter]+t.power)
    this.signal('aid');this.onNotice('已使用 '+t.name);return true
  }
  quickUse(shield:boolean){
    const keys=Object.keys(this.items).filter(k=>shield?this.types.get(k)?.kind==='guard':['food','drink','aid'].includes(this.types.get(k)!.kind))
    keys.sort((a,b)=>this.types.get(b)!.power-this.types.get(a)!.power)
    if(!keys.length||!this.consume(keys[0]))this.onNotice(shield?'没有可用护具或防护已满':'没有可用补给或体力已满')
  }
  discard(id:string){
    if(!this.items[id]||this.phase!=='play'||this.w.actor.riding||!this.w.actor.grounded)return false
    const point=vadd(this.you.p,forward(this.w.actor.yaw),1.04)
    const low=this.w.physics.support(point,.32,.48,['player'])
    if(!low||this.w.physics.cast(atHeight(this.you.p),atHeight(point,.4),.23,['player',gun]))return false
    point[1]=low.y+.016
    if(!this.inv.take(this.items,id))return false
    const last=this.boxes.find(b=>b.loot&&dist(point,b.p)<1.5)
    if(last)last.items[id]=(last.items[id]??0)+1
    else this.boxes.push({uid:this.nextUid++,name:'放下的物品',kind:'pack',yaw:this.w.actor.yaw,items:{[id]:1},p:point,opened:true,claimed:false,loot:true})
    return true
  }
  end(end:End,exit=''){
    if(this.result)return
    this.result={id:this.id,end,place:end==='champion'?1:this.living+Number(this.you.hp<=0),exit,items:{...this.items},
      searched:this.searched,tags:this.tags,seconds:Math.round(this.age)}
    this.phase='over';this.port=undefined
  }

  private getAgent(id:number):Move|undefined{
    if(!id)return this.you
    const b=this.bots[id-1]
    if(b?.state==='in')return b
  }
  private visible(a:Vec,b:Vec){
    const p=this.w.physics
    const from=atHeight(a,1.37),to=atHeight(b,1.05)
    const hit=p.cast(from,to,.036,['player',gun])
    return !hit&&!p.stream?.data.cover?.cast(from,to)
  }
  private setPath(b:Bot,point:Vec,avoid=-1,goal=this.net.closest(point)){
    if(goal===b.goal&&b.route.length&&avoid<0)return
    b.goal=goal
    const node=this.net.points[b.node]
    if(plane(b.p,node)>.2&&b.route.length){
      const first=b.route[0],to=this.net.points[first]
      if(dist(b.p,to)<dist(b.p,node)&&first!==avoid)b.node=first
    }
    b.route=this.net.route(b.node,goal,avoid)
    if(!b.route.length&&b.node!==goal&&avoid>=0){b.goal=-1;b.think=this.clock+.8;return}
    if(dist(this.net.points[b.node],b.p)>.2)b.route.unshift(b.node)
  }
  private plan(b:Bot){
    const now=this.clock,r=this.rand
    const hard=this.ring.stage>=5
    b.think=now+.36+r()*.24
    const nextGap=plane(b.p,this.ring.next)-this.ring.target
    const self=outside(b.p,this.ring)
    const mustMove=self||nextGap>0&&(this.ring.moving||nextGap>this.ring.seconds*2.1)||
      inGarage(b.p)&&this.ring.stage>=3
    const opening=this.age<(this.pace==='quick'?30:42)
    if(opening&&b.route.length&&b.target<0&&this.clock-b.hit>4)return
    const enemy=this.getAgent(b.target)
    const choices:Move[]=[this.you,...this.bots.filter(o=>o.state==='in'&&o.id!==b.id)]
    let rival:Move|undefined,score=Infinity
    for(const other of choices){
      const d=dist(other.p,b.p)
      const safeUntil=this.pace==='quick'?14:22
      const wandering=this.age<this.duration*.34
      if(other.hp<=0||d>(hard?34:wandering?24:29)||!other.id&&this.age<safeUntil&&this.clock-b.hit>1.5)continue
      if(opening&&this.clock-b.hit>2&&b.searched<1)continue
      const theta=Math.abs(wave(look(b.p,other.p)-b.yaw))
      if(d>7&&theta>1.71&&enemy?.id!==other.id&&this.clock-b.hit>1.8)continue
      const rank=d*(enemy?.id===other.id?.7:1)
      if(rank<score&&this.visible(b.p,other.p)){score=rank;rival=other}
    }
    b.target=rival?.id??-1
    if(rival){b.memory=now+2.1;b.lastSeen=[...rival.p]}
    if(mustMove){
      b.exitId=-1;b.wait=0
      const ring=this.ring,goal=this.net.points[b.goal]
      if(b.route.length&&goal&&!inGarage(goal)&&plane(goal,ring.next)<=Math.max(2,ring.target*.89))return
      const theta=look(ring.next,b.p)+.82*(r()-.5),offset=ring.target*(.36+.4*r())
      const aim=vadd(ring.next,forward(theta),offset)
      const node=this.net.closest(aim,i=>!inGarage(this.net.points[i])&&plane(this.net.points[i],ring.next)<=Math.max(2,ring.target*.87))
      if(node>=0)this.setPath(b,aim,-1,node)
      else this.setPath(b,ring.next)
      return
    }
    if(rival&&b.wait<=0){
      b.exitId=-1
      if(plane(b.p,rival.p)>9)this.setPath(b,rival.p)
      else if(!b.route.length||now>=b.nextTurn){
        b.nextTurn=now+1.3+r()*1.7
        const angle=look(b.p,rival.p)+(r()<.5?1:-1)*(1.05+r()*.95)
        this.setPath(b,vadd(b.p,forward(angle),3.2+r()*3))
      }
      return
    }
    if(b.preferExit&&b.searched>=1&&this.age>this.duration*.14&&!this.ring.closing){
      const options=this.ports.filter(e=>availability(e,this.age,!!b.pack.permit)==='open'&&e.closes>this.age+e.seconds+2+dist(b.p,e.p)*.32&&!outside(e.p,this.ring))
        .sort((a,c)=>dist(b.p,a.p)-dist(b.p,c.p))
      if(options.length){
        b.exitId=this.ports.indexOf(options[0])
        this.setPath(b,options[0].p);return
      }
    }
    b.exitId=-1;b.wait=0
    if(b.lastSeen&&b.memory>now){this.setPath(b,b.lastSeen);return}
    if(!b.route.length||b.goal<0||this.boxes.some(c=>c.claimed&&(c.access===b.goal||dist(c.p,this.net.points[b.goal])<1.5))){
      const available=this.boxes.filter(c=>!c.claimed&&Object.keys(c.items).length&&!outside(c.p,this.ring)&&
        (this.ring.stage<3||!inGarage(c.p))&&(!hard||plane(c.p,this.ring.next)<this.ring.target))
      const target=available.map(c=>({c,score:dist(c.p,b.p)*(1+r()*.68)+(Math.abs(b.p[1]-c.p[1])>3?18:0)}))
        .sort((a,c)=>a.score-c.score)[0]?.c
      if(target&&b.searched<5)this.setPath(b,target.p,-1,target.access)
      else{
        const turn=2*Math.PI*r(),radius=this.ring.target*.55*r()
        this.setPath(b,vadd(this.ring.next,forward(turn),radius))
      }
    }
  }
  private botLoot(b:Bot){
    const chest=this.boxes.find(c=>!c.claimed&&Object.keys(c.items).length>0&&dist(c.p,b.p)<2.67)
    if(!chest||!this.visible(b.p,chest.p))return
    chest.claimed=true
    chest.opened=true;b.searched++
    const keys=Object.keys(chest.items).sort((a,c)=>this.types.get(c)!.price-this.types.get(a)!.price)
    for(const key of keys.slice(0,2)){
      if(!this.inv.moveItems(chest.items,b.pack,key,1,this.types,bag))continue
      const t=this.types.get(key)!
      if(t.kind==='guard'&&b.guard<45){this.inv.take(b.pack,key);b.guard=Math.min(75,b.guard+t.power)}
    }
    if(b.hp<83){
      const aid=Object.keys(b.pack).find(id=>['aid','drink','food'].includes(this.types.get(id)!.kind))
      if(aid&&this.inv.take(b.pack,aid))b.hp=Math.min(100,b.hp+this.types.get(aid)!.power)
    }
    b.lootAt=this.clock+.95
    b.think=this.clock+.3
  }
  private aiStep(dt:number){
    const p=this.w.physics
    for(const b of this.bots){
      if(b.state!=='in')continue
      if(this.clock>=b.think)this.plan(b)
      const foe=this.getAgent(b.target)
      if(b.exitId>=0){
        const port=this.ports[b.exitId]
        if(dist(b.p,port.p)<2.55&&availability(port,this.age,!!b.pack.permit)==='open'){
          b.wait+=dt
          if(b.wait>=port.seconds){
            b.state='away';port.used++
            this.note(people[b.id]+' 从 '+port.code+' 点撤离');continue
          }
        }else b.wait=0
      }
      const to=b.route.length?this.net.points[b.route[0]]:null
      const target=foe?.p??to
      if(target)b.yaw=wave(b.yaw+clamp(wave(look(b.p,target)-b.yaw),-5.8*dt,5.8*dt))
      const speed=b.wait||!to?0:outside(b.p,this.ring)?5.65:foe?2.15:plane(b.p,this.net.points[b.goal])>69?4.9:3.42
      b.velocity+=clamp(speed-b.velocity,-14*dt,11*dt)
      if(to&&b.velocity>0){
        const d=dist(b.p,to)
        if(d<.04){b.node=b.route.shift()!;b.p=[...to]}
        else{
          const part=Math.min(b.velocity*dt/d,1)
          const next=vadd(b.p,delta(to,b.p),part)
          // Cars can move after baking. Recheck nearby dynamic blockers.
          const obstacle=(this.stepIndex/3+b.id)%4===0&&plane(b.p,this.you.p)<55&&p.traceWalk(b.p,to,['player',gun])
          if(obstacle&&(obstacle.id.startsWith('fleet.')||obstacle.id.startsWith('arena.door.'))){
            const skip=b.route[0],goal=this.net.points[b.goal]
            b.route=[];b.velocity=0
            if(goal)this.setPath(b,goal,skip)
          }else{
            b.p=next
            if(part>=1)b.node=b.route.shift()!
          }
        }
      }else if(!foe&&!b.wait)b.yaw=wave(b.yaw+.7*dt)
      if((this.stepIndex/3+b.id)%8===0&&this.clock>=b.lootAt)this.botLoot(b)
      if(!foe||foe.hp<=0||this.clock<b.fire||this.clock<b.reload||b.wait>0)continue
      const d=dist(b.p,foe.p)
      if(d>28||this.clock-b.hit<.26||Math.abs(wave(look(b.p,foe.p)-b.yaw))>.17||!this.visible(b.p,foe.p))continue
      const from=atHeight(vadd(b.p,forward(b.yaw),.43),1.34)
      const toAim=atHeight(foe.p,foe.id===0&&actorHeight(this.w.actor)<1.4?.85:1.05)
      const r=this.rand,sigma=.32+d*(this.ring.stage>=5?.047:.073)
      for(const k of [0,2])toAim[k]+=(r()-.5)*2*sigma
      toAim[1]+=(r()-.5)*sigma+.5*9.81*(d/31)**2
      const aim=delta(toAim,from)
      this.shots.push({owner:b.id,pos:from,old:from,velocity:mul(aim,31/Math.max(.1,norm(aim))),life:1.16})
      this.signal('shot',from,b.id)
      b.loaded--;b.flash=this.clock
      b.fire=this.clock+(this.ring.stage>=5?.64:this.pace==='standard'?3.6:2)+r()*1.9
      if(!b.loaded){b.reload=this.clock+2.8;b.loaded=8}
    }
  }
  private hit(obj:Move,owner:number,n:number,storm=false){
    if(obj.hp<=0)return
    const shield=storm?0:Math.min(obj.guard,n)
    obj.guard-=shield;obj.hp=Math.max(0,obj.hp-(n-shield))
    if(obj.id===0){
      this.hitTime=this.clock;this.from=owner
      if(!storm)this.signal('hit',obj.p,0)
    }else{
      const b=this.bots[obj.id-1]
      b.wait=0
      if(!storm){b.hit=this.clock;b.think=0;b.fire=Math.max(b.fire,this.clock+.35)}
      if(owner===0){this.hitMarked=this.clock;this.signal('hit',b.p,obj.id)}
    }
    if(obj.hp>0)return
    const cause=owner<0?'安全区':people[owner]
    if(owner===0)this.tags++
    if(owner>0)this.bots[owner-1].tags++
    if(obj.id===0){this.end('out',cause);return}
    const bot=this.bots[obj.id-1]
    bot.state='out'
    const items={...bot.pack}
    if(!Object.keys(items).length)items.bandage=1
    this.boxes.push({p:[...bot.p],uid:this.nextUid++,name:people[bot.id]+' 的掉落包',kind:'pack',yaw:bot.yaw,loot:true,items,opened:false,claimed:false})
    this.note(cause+'　·　'+people[obj.id]+' 出局')
    if(!owner)this.signal('tag',obj.p)
  }
  private paintStep(){
    const p=this.w.physics
    for(let i=this.shots.length-1;i>=0;i--){
      const shot=this.shots[i],from=shot.pos
      shot.life-=DT
      shot.velocity[1]-=DT*9.81
      const end=shot.item?p.p(shot.item):vadd(from,shot.velocity,DT)
      const travel=dist(from,end)
      if(shot.life<=0||travel>1.1||shot.item&&p.stored.has(shot.item)){
        this.shots.splice(i,1);continue
      }
      const stop=p.cast(from,end,.019,['player',gun,shot.item??''])
      let victim:Move|undefined,first=stop?stop.distance/Math.max(travel,.0001):1.001
      for(let j=0;j<=this.bots.length;j++){
        const m=this.getAgent(j)
        if(!m||m.hp<=0||shot.owner===j||Math.abs(from[0]-m.p[0])>2||Math.abs(from[2]-m.p[2])>2)continue
        const s=contact(from,end,m.p,m.id?1.78:actorHeight(this.w.actor),m.id?.402:.34)
        if(s<first){first=s;victim=m}
      }
      shot.old=from;shot.pos=end
      if(victim||stop){
        if(victim)this.hit(victim,shot.owner,shot.owner===0?36:this.ring.stage>=5?25:this.ring.stage>=2?16:this.pace==='quick'?12:8)
        if(shot.item&&victim)p.object(shot.item).setLinvel({x:0,y:-.5,z:0},true)
        this.shots.splice(i,1)
      }
    }
  }
  status(){
    return {phase:this.phase,elapsed:this.age,clock:this.clock,pace:this.pace,drop:this.drop,line:this.line,
      assisted:this.assisted,height:this.altitude,player:{...this.you,p:[...this.w.actor.p]},
      holstered:this.holstered,armed:this.armed,vehicle:this.vehicle??null,
      ring:this.ring,living:this.living,searched:this.searched,tags:this.tags,clip:this.clip,reloads:this.reserves,
      portals:this.ports,progress:this.progress,position:locationOf(this.w,this.you.p),bag:{...this.items},result:this.result,
      boxes:this.boxes.map(c=>({uid:c.uid,p:c.p,name:c.name,kind:c.kind,opened:c.opened,left:Object.keys(c.items).length})),
      bots:this.bots.map(b=>({p:b.p,state:b.state,id:b.id,tags:b.tags,hp:b.hp,searched:b.searched})),prompt:this.prompt()}
  }
}

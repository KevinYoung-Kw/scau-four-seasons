// SPDX-License-Identifier: MIT
import pack from '../../content/packs/campus.football.json' with {type:'json'}
import {attacks,axes,worldPoint,type Field,type Player} from '../content/pitch'
import type {Vec} from '../content/schema'
import {clamp,delta,forward,look,mul,plane,vadd,wave,zero} from '../kernel/math'
import {G,HZ} from '../kernel/protocol'
import {direction,other,speed,type Ball,type Match,type Runner} from '../systems/football/state'
import {crossing,lane,loft,option,outOfPlay,pass,shot,type Strike} from '../systems/football/strikes'
import {catchShot,decision,ownerOf,think} from '../systems/football/tactics'
import {RATE,type CourtInput,type LiveMatch,type MatchEngine,type RoomActor,type Say,type Side} from './types'

// Use the same field transform, goal geometry, team sheet and playing rules as solo.
// This process owns one match and no map renderer. Only room snapshots use world axes.
const field=pack.entities.find(e=>e.pitch) as unknown as Field
const players=pack.entities.filter(e=>e.footballer) as unknown as Player[]
const radius=pack.entities.find(e=>e.id===field.pitch.ball)!.body!.radius
const {seconds,teams,win,length,width,goal}=field.pitch
const end=length/2,side=width/2,dt=1/RATE
type Member={actor:RoomActor;r:Runner;pace:number;input:Vec;last:number;cool:number;pressUntil:number}
// The home striker is the solo player's slot, absent from the pack of nine.
const reserve={id:'liuyi.team.yan',name:'阿言',pace:7.1,look:'jun'}
const inside=(p:Vec):Vec=>[clamp(p[0],.2-side,side-.2),0,clamp(p[2],.2-end,end-.2)]
function member(actor:RoomActor,team:Side,role:Runner['role'],pace:number):Member{
  const r:Runner={id:actor.id,team,role,p:zero(),v:zero(),yaw:0,stride:0,aim:zero(),task:'wait'}
  return {r,pace,actor:{...actor,mode:'football',team,speed:0},input:zero(),last:-Infinity,cool:0,pressUntil:-1}
}

export class Soccer implements MatchEngine{
  readonly actors:RoomActor[]
  readonly game:LiveMatch
  private readonly roster:Member[]
  private readonly all:Runner[]
  private readonly match:Match
  private readonly ball:Ball={p:[0,radius,0],v:zero()}
  private frame=0
  private remaining=seconds*RATE
  private pause=0
  private waitingKick=false
  // Only the latest live request per team can affect the next pass.
  private calls=new Map<Side,{to:Runner;until:number;through:boolean}>()
  private talkAt=0
  private action=0
  private holder?:Member
  private get tick(){return Math.floor(this.frame*HZ/RATE)}

  constructor(humans:RoomActor[],together:boolean,private say:Say){
    if(!humans.length||humans.length>6||new Set(humans.map(a=>a.id)).size!==humans.length||
       humans.some(a=>!a.id||a.id===reserve.id||players.some(p=>a.id===p.id)))throw Error('六一足球需要一至六位不同的玩家')
    // Replace the front line in arrival order. Both teams retain their own
    // named keeper and centre-back even with six connected players.
    const count=[0,0],roles=['forward','right','left'] as const
    this.roster=humans.map((a,i)=>{
      const team:Side=(together&&i<2)||count[0]<=count[1]?0:1
      const role=roles[count[team]++]
      return member({id:a.id,name:a.name,p:zero(),yaw:0,speed:0,mode:'football',look:a.look,
        height:a.height,hair:a.hair,dye:a.dye},team,role,8.1)
    })
    for(const {id,name,footballer:f} of players){
      if(this.roster.some(m=>f.team===m.r.team&&f.role===m.r.role))continue
      this.roster.push(member({id,name,p:zero(),yaw:0,speed:0,mode:'football',bot:true,look:f.appearance?.look},f.team,f.role,f.pace))
    }
    this.actors=this.roster.map(m=>m.actor)
    this.all=this.roster.map(m=>m.r)
    this.game={sport:'football',phase:'ready',score:[0,0],serve:0,players:humans.map(a=>a.id),time:seconds,ball:zero(),velocity:zero(),hits:0,hint:''}
    this.match={field:field.id,cause:0,phase:'play',since:0,score:this.game.score,elapsed:0,level:'friendly',arrivalHour:0,extra:false,
      players:this.roster.filter(m=>m.actor.bot).map(m=>m.r),controlAt:0,serve:0,restart:'kickoff',spot:zero(),nextThink:0,
      passes:[0,0],shots:[0,0],saves:[0,0]}
    this.kickoff(0)
    this.project()
  }

  /** Hand the existing body to the substitute. No new touch, whistle, or
   * spawn: a pass in flight and the timing of the next challenge survive. */
  substitute(id:string):boolean{
    const {game,match}=this
    const index=this.roster.findIndex(m=>m.r.id===id&&!m.actor.bot)
    if(index===-1||game.players.length<=1||game.phase==='over')return false
    const m=this.roster[index],{r,actor}=m
    const pick=players.find(p=>p.footballer.team===r.team&&p.footballer.role===r.role)
    const sub=pick?{id:pick.id,name:pick.name,pace:pick.footballer.pace,look:pick.footballer.appearance?.look}
      :r.team===0&&r.role==='forward'?reserve:undefined
    if(!sub||this.all.some(a=>a.id===sub.id))return false

    m.actor=this.actors[index]={id:sub.id,name:sub.name,look:sub.look,mode:'football',team:r.team,bot:true,
      p:actor.p,yaw:actor.yaw,speed:actor.speed}
    m.pace=sub.pace
    m.input=zero();m.last=-Infinity;m.cool=0;m.pressUntil=-1
    if(this.calls.get(r.team)?.to===r)this.calls.delete(r.team)
    r.id=sub.id
    game.players=game.players.filter(player=>player!==id)
    match.players=this.roster.filter(p=>p.actor.bot).map(p=>p.r)
    match.nextThink=0
    if(this.holder===m){
      match.owner=game.owner=r.id
      if(this.waitingKick){
        this.waitingKick=false
        match.controlAt=this.tick
      }
      game.hint=sub.name+(game.phase==='ready'?' 发球':' 控球')
    }
    if(match.last?.id===id)match.last.id=r.id
    if(match.last?.to===id)match.last.to=r.id
    if(match.firstTouch===id)match.firstTouch=r.id
    if(match.server===id)match.server=r.id
    if(match.scorer===id)match.scorer=r.id
    if(game.receiver===id)game.receiver=r.id
    for(const p of this.all)if(p.mark===id)p.mark=r.id
    if(!this.holder&&game.phase==='live'&&(match.last?.id===r.id||game.receiver===r.id)){
      const target=this.actors.find(a=>a.id===game.receiver)
      game.hint=target?'传向'+target.name:sub.name+' 已出球'
    }
    const position=r.role==='forward'?'前锋':r.role==='right'?'右路':'左路'
    this.say('line',teams[r.team]+'换人，'+sub.name+'接替'+actor.name+'打'+position+'。','裁判')
    this.talkAt=this.frame+2*RATE
    return true
  }

  private kickoff(team:Side){
    for(const m of this.roster){
      const {r}=m,sign=-attacks(r.team)
      const x=r.role==='left'?-.47*side:r.role==='right'?.47*side:r.role==='back'?-.067*side*sign:0
      const z=r.role==='keeper'?end-3.5:r.role==='back'?.49*end:r.role==='forward'?(r.team===team?.72:9.45):end*(r.team===team?.1:.22)
      r.p=[x,0,z*sign];r.yaw=r.team?Math.PI:0
    }
    this.restart(team,'kickoff',zero(),this.roster.find(m=>m.r.team===team&&m.r.role==='forward')!)
  }

  private restart(team:Side,reason:Match['restart'],spot:Vec,server:Member){
    this.game.phase='ready'
    this.game.serve=this.match.serve=team
    this.pause=Math.round(.7*RATE)
    this.waitingKick=reason==='kickoff'&&!server.actor.bot
    this.match.restart=reason
    this.match.spot=spot
    this.calls.clear()
    let displaced=0
    for(const m of this.roster){
      const r=m.r
      r.v=zero();r.task='wait';delete r.dive;delete r.kick;delete r.mark
      m.input=zero();m.last=-Infinity;m.cool=0;m.pressUntil=-1;delete m.actor.action
      if(reason!=='kickoff'){
        if(m===server){
          r.yaw=look(spot,[0,0,0])
          r.p=inside(vadd(spot,forward(r.yaw),-.72))
        }else if(plane(r.p,spot)<3.5){
          // Keep the restart lane clear without teleporting a crowd onto
          // the same point. Fan outward from the infield direction.
          const offset=Math.ceil(displaced/2)*(displaced%2?1:-1)*.28
          displaced++
          r.p=inside(vadd(spot,forward(look(spot,zero())+offset),3.5))
        }
      }
    }
    if(displaced)this.separate()
    // A dribble straight out from a restart still belongs to the server.
    this.give(server)
    this.ball.p=[spot[0],radius,spot[2]];this.ball.v=zero()
    this.game.hint=teams[team]+(reason==='corner'?'角球':reason==='sideline'?'边线球':reason==='goal-kick'?'球门球':'开球')
    this.say('whistle',this.game.hint,'裁判')
    if(this.waitingKick)this.game.hint=server.actor.name+' 开球 · 移动或传射'
  }

  private startPlay(){
    this.game.phase='live'
    this.match.controlAt=this.tick
    if(!this.waitingKick)this.game.hint=this.holder!.actor.name+' 控球'
  }

  private project(){
    for(const {actor,r} of this.roster){
      actor.p=worldPoint(field,r.p)
      actor.speed=speed(r.v)
      actor.yaw=wave(r.yaw+(field.yaw??0))
    }
    this.projectBall()
  }

  private projectBall(){
    this.game.ball=worldPoint(field,this.ball.p)
    this.game.velocity=axes(this.ball.v,field.yaw)
  }

  private give(m?:Member){
    this.holder=m
    delete this.game.receiver
    this.match.owner=this.game.owner=m?.r.id
    this.match.controlAt=this.tick
    this.match.nextThink=0
    if(m){
      this.calls.delete(other(m.r.team))
      if(this.calls.get(m.r.team)?.to===m.r)this.calls.delete(m.r.team)
      m.pressUntil=-1
      this.ball.v=[...m.r.v]
      this.match.last={id:m.r.id,team:m.r.team,at:this.tick,kind:'touch'}
      if(this.game.phase==='live')this.game.hint=m.actor.name+' 控球'
    }
  }

  private line(m:Member,text:string){
    if(this.frame<this.talkAt)return
    this.talkAt=this.frame+Math.round(RATE*1.85)
    this.say('line',text,m.actor.name,m.actor.id)
  }

  private kick(m:Member,hit:Strike){
    const {r,actor}=m
    this.ball.v=hit.v
    this.give()
    this.match.last={id:r.id,team:r.team,kind:hit.kind,to:hit.to,at:this.tick}
    if(hit.to)this.game.receiver=hit.to
    this.calls.delete(r.team)
    this.game.hits++
    r.yaw=look(zero(),hit.v)
    actor.action='kick';actor.actionId=++this.action
    const recv=this.actors.find(a=>a.id===hit.to)
    const what=hit.kind==='save'?'扑救':hit.kind==='shot'?'射门':hit.kind==='loft'?'高传':hit.kind==='through'?'直塞':hit.kind==='clear'?'解围':'传球'
    this.game.hint=recv?actor.name+' → '+recv.name:actor.name+' '+what
    this.say('kick',what,actor.name,actor.id)
    if(recv&&actor.bot)this.line(m,recv.name+'，接一下！')
    if(hit.kind==='save')this.line(m,'我挡住了，往外走！')
    // A play command can be observed before the next simulation tick.
    // Only the kicker's facing and the ball have changed at this point.
    actor.yaw=wave(r.yaw+(field.yaw??0))
    this.projectBall()
  }

  releaseInputs(){
    this.calls.clear()
    for(const m of this.roster){
      m.input=zero();m.last=-Infinity;m.pressUntil=-1
    }
  }
  play(id:string,input:CourtInput){
    const m=this.roster.find(p=>p.r.id===id&&!p.actor.bot)
    if(!m||this.game.phase==='over'||!Number.isFinite(input.x)||!Number.isFinite(input.z))return
    const mov=axes([clamp(input.x,-1,1),0,clamp(input.z,-1,1)],-(field.yaw??0))
    m.last=this.frame
    m.input=mul(mov,m.pace*(input.fast?1:.67)/Math.max(1,speed(mov)))
    // The first intentional touch can beat the presentation pause. Zero
    // packets, slight stick drift and other players cannot start the press.
    if(this.waitingKick&&m===this.holder){
      if(speed(mov)<=.12&&(!input.key||input.key==='call'))return
      this.waitingKick=false
      this.startPlay()
    }
    if(!input.key||this.game.phase!=='live'||this.frame<m.cool)return
    const {r}=m
    if(this.holder!==m){
      if(input.key==='power'){
        if(this.waitingKick)return
        // Allow a challenge just before the boot arrives, never after stale input.
        m.pressUntil=this.frame+Math.ceil(.23*RATE)
        if(this.holder&&this.holder.r.team!==r.team)this.contest(m)
        m.cool=this.frame+Math.round(.47*RATE)
      }else{
        this.calls.set(r.team,{to:r,until:this.frame+2*RATE,through:input.key==='through'})
        m.actor.action='wave';m.actor.actionId=++this.action
        this.line(m,input.key==='through'?'往前塞！':'这边！');m.cool=this.frame+Math.round(.35*RATE)
      }
      return
    }
    if(input.key==='call')return
    const aim=speed(mov)>.1?direction(zero(),mov):forward(r.yaw)
    if(input.key==='power'){
      const force=Number.isFinite(input.power)?clamp(input.power!):.63
      const sideAim=Math.abs(aim[0])>.15?Math.sign(aim[0]):(r.p[0]>0?-1:1)
      const target=sideAim*(goal[0]/2-.84)
      this.kick(m,shot(field,this.ball,r.team,aim,force,-.19,target))
    }else{
      const through=input.key==='through'
      // A neutral pass accepts a team-mate's call. Explicit aim always wins.
      const call=this.calls.get(r.team)
      const request=call&&call.until>this.frame&&speed(mov)<=.1
        ?option(field,this.match,r,[call.to],this.ball.p,this.tick,undefined,through):undefined
      const pick=request??option(field,this.match,r,this.all,this.ball.p,this.tick,aim,through)
        ??option(field,this.match,r,this.all,this.ball.p,this.tick,undefined,through)
      const at=pick?.target??vadd(this.ball.p,aim,9)
      this.kick(m,input.key==='short'?loft(this.ball.p,at,pick?.id):pass(this.ball.p,at,pick?.id,through))
    }
    m.cool=this.frame+Math.round(.25*RATE)
  }

  private contest(m:Member){
    const opponent=this.holder
    if(!opponent||opponent.r.team===m.r.team||this.tick-this.match.controlAt<19)return
    const dist=plane(m.r.p,this.ball.p)
    if(dist>(m.actor.bot?.91:1.42)||this.ball.p[1]>.83)return
    this.give(m)
    m.actor.action='kick';m.actor.actionId=++this.action
    this.say('kick','抢断',m.actor.name,m.actor.id)
    if(m.actor.bot)this.line(m,'走，反击！')
    this.projectBall()
  }

  private move(m:Member){
    const {r,actor}=m
    let target=zero()
    if(actor.bot&&!this.waitingKick){
      const pivot=r.task==='keep'||r.task==='cover'||r.task==='wait'
      const d=plane(r.aim,r.p)
      const limit=m.pace*(r.role==='keeper'&&r.dive?1.13:this.holder===m?.82:1)
      target=mul(direction(r.p,r.aim),Math.min(limit,Math.max(0,d-.08)*(pivot?4:6.5)))
      if(r.dive&&this.tick-r.dive.at>HZ*.5)delete r.dive
      for(const p of this.all){
        if(p===r)continue
        const space=p.team===r.team?1.7:.75
        if(Math.abs(p.p[0]-r.p[0])>=space||Math.abs(p.p[2]-r.p[2])>=space)continue
        const gap=plane(p.p,r.p)
        if(gap<space){
          const away=direction(p.p,r.p)
          target=vadd(target,away,5*(space-gap))
          // Step around a team-mate in the running lane, rather than
          // continually pushing straight against a stationary body.
          if(p.team===r.team&&this.holder!==m){
            const across:Vec=[-away[2],0,away[0]]
            const lateral=target[0]*across[0]+target[2]*across[2]
            target=vadd(target,across,(lateral<-.15?-1:1)*3*(space-gap))
          }
        }
      }
    }else if(this.frame-m.last<=RATE*.3)target=mul(m.input,this.holder===m?.9:1)
    const shift=delta(target,r.v)
    const v=vadd(r.v,shift,Math.min(1,dt*23/Math.max(.001,speed(shift))))
    let next=inside(vadd(r.p,v,dt))
    if(this.waitingKick){
      // Off-ball players can reposition on their half. Opponents must
      // remain outside the centre circle until the ball moves.
      const sign=-attacks(r.team)
      next[2]=sign*Math.max(.35,next[2]*sign)
      const min=r.team===this.game.serve?1.6:9.15
      if(speed(next)<min)next=mul(next,min/speed(next))
    }
    r.v=mul(delta(next,r.p),RATE)
    const face=actor.bot&&(r.task==='keep'||r.task==='mark'||speed(r.v)<.3)?this.ball.p:next
    if(plane(face,r.p)>.001)r.yaw=wave(r.yaw+clamp(wave(look(r.p,face)-r.yaw),-10*dt,10*dt))
    r.p=next
  }

  private moveBall(){
    if(!this.holder)return
    const r=this.holder.r
    const nose=forward(r.yaw)
    this.ball.p=vadd(r.p,nose,.61+.023*speed(r.v))
    this.ball.p[1]=radius
    this.ball.v=[...r.v]
  }

  private botTouch(m:Member){
    const r=m.r
    const call=this.calls.get(r.team)
    if(call&&call.until>this.frame&&call.to!==r){
      const d=plane(this.ball.p,call.to.p)
      if(d>1.6&&d<46){
        // Give the keeper time to settle a return before the generic
        // clearance routine. A through request leads the runner into space.
        if(this.tick-this.match.controlAt<=(r.role==='keeper'?10:18))return
        const ahead=call.through?option(field,this.match,r,[call.to],this.ball.p,this.tick,undefined,true):undefined
        const at=ahead?.target??inside(vadd(call.to.p,call.to.v,Math.min(.9,d/22)))
        this.kick(m,d>9&&lane(this.ball.p,at,r.team,this.all)<.44
          ?loft(this.ball.p,at,call.to.id):pass(this.ball.p,at,call.to.id,!!ahead))
        return
      }
    }
    const hit=decision(this.match,field,r,this.ball,this.all,this.tick)
    if(hit&&hit.kind!=='touch'&&hit.kind!=='stop')this.kick(m,hit)
  }

  private freeBall(){
    const b=this.ball
    const save=catchShot(this.match,field,b,this.all,this.tick)
    if(save){
      this.kick(this.roster.find(m=>m.r===save.r)!,save.action)
      return
    }
    // Always advance the flight in physical seconds, independent of the snapshot rate.
    b.v[1]-=G*dt
    b.p=vadd(b.p,b.v,dt)
    const bounced=b.p[1]<=radius
    if(bounced){
      b.p[1]=radius
      b.v[1]=b.v[1]<-1.24?-b.v[1]*.57:0
    }
    const v=speed(b.v)
    const drag=bounced&&b.v[1]===0?1.96+.14*v:.035*v
    const k=v>0?Math.max(0,1-drag*dt/v):0
    b.v[0]*=k;b.v[2]*=k
  }

  private boundary(from:Vec){
    const hit=crossing(field,from,this.ball.p,radius)
    if(!hit)return false
    if(hit.goal){
      const team=hit.team
      const finish=++this.game.score[team]>=win
      this.game.serve=other(team)
      this.ball.p=hit.at
      this.game.hint=teams[team]+'进球！ '+this.game.score.join(' : ')
      this.say('goal',this.game.hint,'裁判')
      this.freeze()
      if(finish)this.finish()
      else{this.game.phase='point';this.pause=RATE*2}
    }else{
      const kick=outOfPlay(field,this.match,hit)
      const candidates=this.roster.filter(p=>p.r.team===kick.side)
      const server=kick.type==='goal-kick'?candidates.find(p=>p.r.role==='keeper')!:
        candidates.filter(p=>p.r.role!=='keeper').sort((a,b)=>plane(a.r.p,kick.spot)-plane(b.r.p,kick.spot))[0]
      this.restart(kick.side,kick.type,kick.spot,server)
    }
    return true
  }

  private freeze(){
    this.waitingKick=false
    this.give()
    for(const m of this.roster)m.r.v=zero()
    this.ball.v=zero()
  }

  private finish(){
    this.freeze()
    const [a,b]=this.game.score
    this.game.phase='over'
    this.game.hint=(a===b?'平局':teams[a>b?0:1]+'胜')+' · '+a+' : '+b
    this.say('whistle',this.game.hint,'裁判')
  }

  private separate(){
    // Resolve body contact separately from ball ownership. A second
    // neighbour can close the gap just opened by a first correction.
    const carrier=this.holder?.r
    for(let pass=0;pass<4;pass++){
      let settled=true
      for(let i=0;i<this.all.length;i++){
        const a=this.all[i]
        for(let j=i+1;j<this.all.length;j++){
          const b=this.all[j]
          if(Math.abs(a.p[0]-b.p[0])>=.62||Math.abs(a.p[2]-b.p[2])>=.62)continue
          const d=plane(a.p,b.p)
          if(d>=.62)continue
          if(d<.60)settled=false
          const axis:Vec=d>.0001?direction(a.p,b.p):[1,0,0]
          // Friends yield to the carrier. A defender still takes full contact.
          const share=a.team!==b.team ? .5 : a===carrier ? .08 : b===carrier ? .92 : .5
          a.p=inside(vadd(a.p,axis,-(.62-d)*share))
          b.p=inside(vadd(b.p,axis,(.62-d)*(1-share)))
        }
      }
      if(settled)break
    }
  }

  private inbound(){
    const last=this.match.last,b=this.ball
    if(this.holder||!last?.to||this.tick-last.at>=2.5*HZ||speed(b.v)<2)return
    const recipient=this.all.find(p=>p.id===last.to)
    if(!recipient)return
    const to=delta(recipient.p,b.p)
    if(to[0]*b.v[0]+to[2]*b.v[2]>0)return recipient
  }

  private live(){
    if(this.waitingKick){
      for(const member of this.roster)if(member!==this.holder)this.move(member)
      this.separate()
      return
    }
    const m=this.match
    const before=this.ball.p
    const recipient=this.inbound()
    if(this.tick>=m.nextThink){
      think(m,field,this.all,this.ball,this.tick)
      // The closest field player can be a human watching the action. Keep one
      // other defender engaged if the human has stopped providing movement.
      for(const team of [0,1] as const){
        if(this.holder?.r.team===team)continue
        const bots=m.players.filter(r=>r.team===team&&r.role!=='keeper')
        // Keep the lane to a named receiver open, including a team-mate
        // who just took over. Resume the loose-ball chase after a miss.
        if(recipient?.team===team){
          const along=mul(this.ball.v,1/speed(this.ball.v))
          const normal:Vec=[-along[2],0,along[0]]
          for(const bot of bots){
            if(bot===recipient)continue
            const rel=delta(bot.p,before)
            const gap=rel[0]*normal[0]+rel[2]*normal[2],ahead=rel[0]*along[0]+rel[2]*along[2]
            if(Math.abs(gap)<1.5&&ahead>0&&ahead<10){
              bot.task='cover';bot.aim=inside(vadd(bot.p,normal,(gap<0?-1:1)*1.7-gap))
            }else if(bot.task==='press'){
              bot.task='cover';bot.aim=bot.p
            }
          }
          continue
        }
        if(!bots.some(r=>r.task==='press'||r.task==='receive')){
          const lead=bots.sort((a,b)=>plane(a.p,before)-plane(b.p,before))[0]
          lead.task='press';lead.aim=inside(vadd(before,this.ball.v,.18))
        }
      }
    }
    for(const member of this.roster)this.move(member)
    this.separate()
    if(this.holder)this.moveBall()
    else this.freeBall()
    if(this.boundary(before))return
    if(this.holder){
      // Keep the original roster order on equal gaps. Avoid allocating
      // and sorting every opponent on every dribble tick.
      let closest:Member|undefined,nearest=Infinity
      for(const p of this.roster){
        if(p.r.team===this.holder.r.team||!p.actor.bot&&p.pressUntil<this.frame)continue
        const gap=plane(p.r.p,this.ball.p)
        if(gap<nearest){closest=p;nearest=gap}
      }
      if(closest)this.contest(closest)
    }else{
      // A supporting bot should let an intended pass run through. Keep
      // defenders, manual interventions and goalkeepers eligible to touch it.
      const eligible=recipient&&this.game.receiver===recipient.id
        ?this.all.filter(p=>p===recipient||p.team!==recipient.team||p.role==='keeper'||!m.players.includes(p))
        :this.all
      const r=ownerOf(this.ball,m,eligible,this.tick)
      if(r){
        const receiver=this.roster.find(p=>p.r===r)!
        const planned=m.last?.to===r.id
        this.give(receiver)
        if(receiver.actor.bot&&planned)this.line(receiver,'接到了，你往前跑！')
      }
    }
    if(this.holder?.actor.bot)this.botTouch(this.holder)
  }

  step(){
    if(this.game.phase==='over')return
    this.frame++
    if(this.game.phase==='point'){
      if(--this.pause>0)return
      this.kickoff(this.game.serve)
    }else if(this.game.phase==='ready'){
      if(--this.pause<=0)this.startPlay()
      return
    }else{
      this.live()
      this.game.time=Math.ceil(--this.remaining/RATE)
      if(this.remaining<=0&&this.game.score.every(s=>s<win))this.finish()
    }
    this.project()
  }
}

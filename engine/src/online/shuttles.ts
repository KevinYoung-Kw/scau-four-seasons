// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {HZ} from '../kernel/protocol'
import {clamp,plane} from '../kernel/math'
import {advance,launch,predict} from '../systems/badmintonFlight'
import {planReturn,type StrokeIntent} from './shuttleStroke'
import {smashHeight} from './shuttleLabels'
import {court as c} from './venues'
import {RATE,type MatchEngine,type CourtInput,type LiveMatch,type RoomActor,type Say,type Side} from './types'

const [X,Y,Z]=c
const dir=(side:Side)=>side===0?1:-1
const other=(side:Side):Side=>side===0?1:0
const at=(side:Side,x:number,z:number):Vec=>[X+dir(side)*x,Y,Z+z]
type Shot=StrokeIntent['shot']
type Move={x:number;z:number;fast:boolean;until:number;strike?:StrokeIntent;expires:number;rest:number;chase:number}
const reserves=[
  {id:'sport.bird.ning',name:'小宁',look:'ning'},
  {id:'sport.bird.chen',name:'阿澄',look:'lin'},
  {id:'sport.bird.yang',name:'阿扬',look:'jun'},
  {id:'sport.bird.yu',name:'小雨',look:'qiao'}
]
const depth=(p:Vec)=>Math.abs(p[0]-X)
function idle():Move{return {x:0,z:0,fast:false,until:0,expires:0,rest:0,chase:0}}
/** A fixed step match. Only footwork and stroke intent cross the wire.
 * The same drag, net sweep and cork contact code runs here and in solo play. */
export class ShuttleMatch implements MatchEngine{
  actors:RoomActor[]
  game:LiveMatch
  private moves:Move[]
  private ticks=0
  private phaseAt=0
  private debt=0
  private crossed=false
  private lane=0
  private last:Side=0
  private first=false
  private meet?:Vec
  private serial=0
  private lastHit=0
  private attacking=false
  private right=[0,1]
  private receiver=1
  private server=0
  private speaker=-4*RATE
  private readAt=0
  private homes:Vec[]=[]
  private attackLane=[0,0]
  constructor(humans:RoomActor[],private say:Say,private doubles=false){
    if(!humans.length||humans.length>(doubles?4:2))throw Error('羽毛球人数超出球场容量')
    if(new Set(humans.map(a=>a.id)).size!==humans.length||humans.some(a=>a.bot||reserves.some(b=>b.id===a.id)))
      throw Error('羽毛球场需要不同的玩家')
    // Even slots are the near side. In doubles the first two friends play
    // together. A bot owns each unfilled slot, never a second copy of the ball.
    const slot=doubles?[0,2,1,3]:[0,1]
    this.actors=slot.map((_,i)=>{
      const a=humans[slot.indexOf(i)],team=i%2 as Side
      const identity=a?{id:a.id,name:a.name,look:a.look,hair:a.hair,dye:a.dye,height:a.height}:reserves[i]
      return {...identity,bot:!a,mode:'badminton',team,p:at(team,4,0),yaw:dir(team)*Math.PI/2,speed:0}
    })
    this.moves=this.actors.map(idle)
    this.game={sport:'badminton',phase:'ready',score:[0,0],players:humans.map(a=>a.id),time:0,doubles,
      ball:[...c],velocity:[0,0,0],serve:0,hits:0,hint:''}
    this.setup()
  }
  /** A slot, not a connection, owns its service box and pending contact.
   * The room calls this only when a departure has been confirmed. */
  substitute(id:string):boolean{
    const g=this.game
    if(!this.doubles||g.phase==='over'||g.players.length<=1)return false
    const slot=this.actors.findIndex(a=>a.id===id&&!a.bot)
    if(slot<0)return false
    const old=this.actors[slot]
    // A fresh actor ID must not replay a shot from several seconds ago.
    const swinging=this.ticks<=this.moves[slot].rest+12
    const next:RoomActor={...reserves[slot],team:old.team,mode:'badminton',bot:true,
      p:[...old.p],yaw:old.yaw,speed:old.speed,action:swinging?old.action:undefined,actionId:old.actionId}
    this.actors[slot]=next
    // Discard the player's held keys and queued swing, retain recovery time.
    this.moves[slot]={...idle(),rest:this.moves[slot].rest,chase:this.moves[slot].chase}
    g.players=g.players.filter(p=>p!==id)
    const serving=g.owner===id,receiving=g.receiver===id
    if(serving){
      g.owner=next.id;g.hint=next.name+'发球'
      this.phaseAt=this.ticks
    }
    if(receiving)g.receiver=next.id
    this.speaker=this.ticks
    this.say('line',serving?'我补上。这球我发。':receiving?'我来接，你照旧！':'这边我来，接着打！',next.name,next.id)
    return true
  }
  private seat(side:Side,even:boolean){return this.doubles?(even?this.right[side]:this.right[side]^2):side}
  private setup(){
    const g=this.game
    this.phaseAt=this.ticks;g.phase='ready';g.hits=0;g.target=undefined;this.meet=undefined
    this.lane=g.score[g.serve]%2?1:-1
    this.server=this.seat(g.serve,this.lane===-1)
    this.receiver=this.seat(other(g.serve),this.lane===-1)
    this.actors.forEach((a,i)=>{
      const team=a.team!,playing=i===this.server||i===this.receiver
      this.moves[i]=idle()
      a.speed=0;a.action=undefined;a.yaw=dir(team)*Math.PI/2
      a.p=at(team,i===this.server?3.94:playing?4.48:5.04,dir(team)*this.lane*(playing?1.05:-1.34))
    })
    this.first=true;this.crossed=false
    this.homes.length=0
    const server=this.actors[this.server]
    g.owner=server.id;g.receiver=this.actors[this.receiver].id;g.ball=[server.p[0]-dir(g.serve)*.52,Y+1.04,server.p[2]]
    g.velocity=[0,0,0];g.hint=server.name+'发球'
  }
  releaseInputs(){
    this.moves=this.moves.map(({rest,chase})=>({...idle(),rest,chase}))
  }
  play(id:string,cmd:CourtInput){
    const i=this.actors.findIndex(a=>a.id===id&&!a.bot)
    if(i<0||this.game.phase==='point'||this.game.phase==='over')return
    const m=this.moves[i],n=Math.max(1,Math.hypot(cmd.x,cmd.z))
    m.x=cmd.x/n;m.z=cmd.z/n;m.fast=cmd.fast;m.until=this.ticks+17
    if(!cmd.key||cmd.key==='call'||cmd.key==='through'||this.ticks<m.rest||m.strike)return
    const shot=cmd.key==='power'?'smash':cmd.key==='short'?'drop':'clear'
    const eligible=this.game.phase==='ready'?i===this.server:
      this.actors[i].team!==this.last&&(!this.first||i===this.receiver)
    if(!eligible){
      // Don't replay a late copy of the other racket on a shared return.
      if(this.game.phase==='ready'||this.ticks-this.lastHit>=8)this.miss(i,shot)
      return
    }
    // A release or a subsequent movement packet must not erase the aim
    // or change the force of an already committed stroke.
    const power=Number.isFinite(cmd.power)?clamp(cmd.power!):.67
    m.strike={shot,power,aim:m.z,deep:m.x*dir(this.actors[i].team!),fast:m.fast}
    m.expires=this.ticks+16
  }
  private miss(slot:number,shot:Shot){
    const a=this.actors[slot],m=this.moves[slot]
    a.action=shot;a.actionId=++this.serial
    m.strike=undefined;m.rest=this.ticks+8
  }
  private hit(slot:number,stroke:Shot){
    const g=this.game,a=this.actors[slot],i=a.team!,m=this.moves[slot],serve=g.phase==='ready',opp=this.actors[other(i)]
    const shot=serve&&stroke==='smash'?'clear':stroke
    let z:number
    if(serve){
      z=-dir(i)*this.lane*1.28
      g.velocity=launch(g.ball,at(other(i),shot==='clear'?5.67:2.87,z),c,shot,true)
      g.hint=shot==='clear'?'高远球':'吊球'
    }else{
      const input=m.strike??{
        shot,power:.77,deep:0,fast:false,aim:this.doubles?
          this.openLane(i,shot==='clear'?5.38:shot==='drop'?1.14:3.8,shot)/2.6:opp.p[2]>Z?-.81:.81
      }
      const plan=planReturn(g.ball,a.p,input,this.doubles)
      z=plan.z;g.velocity=plan.velocity;g.hint=plan.label
    }
    this.first=serve;this.crossed=false;this.last=i;this.lastHit=this.ticks
    this.attacking=shot==='smash'
    a.action=this.attacking&&g.ball[1]-Y<smashHeight?'drop':shot;a.actionId=++this.serial
    g.owner=undefined;g.hits++;g.phase='live'
    // Track a drive to a waist-high block. A head-high intercept on that
    // path would send both defenders running straight into the net.
    const pred=predict({p:g.ball,v:g.velocity},c,this.attacking?.96:1.66)
    this.meet=pred.meet;g.target=pred.hitsNet?undefined:pred.landing
    if(!serve){
      // A return is open to either partner. Do not signal a perfect read
      // at launch. Wait for the visible trajectory before committing.
      this.receiver=other(i)
      g.receiver=this.doubles?undefined:this.actors[this.receiver].id
    }
    this.readAt=this.ticks+(this.doubles?11+(slot+g.hits*3)%5:0)
    if(this.doubles){
      // The partner yields this ball, even if the return comes straight back.
      this.moves[slot^2].strike=undefined
      this.homes.length=0;this.recover(slot,shot,serve,z)
    }
    this.say('swing',g.hint,a.name,a.id)
    m.strike=undefined;m.rest=this.ticks+18
  }
  private point(i:Side,reason:string){
    const g=this.game
    this.expireSwings(true)
    // The serving pair exchanges left/right boxes only after winning on serve.
    if(this.doubles&&i===g.serve)this.right[i]^=2
    g.score[i]++;g.phase=g.score[i]>=5?'over':'point'
    g.serve=i;g.owner=g.receiver=undefined;g.velocity=[0,0,0];g.target=undefined
    g.hint=reason+' · '+(this.doubles?(i?'琥珀':'翡翠'):this.actors[i].name)+(g.phase==='over'?'拿下这一局':'得分')
    this.phaseAt=this.ticks
    this.actors.forEach(a=>a.speed=0)
    this.say('point',g.hint)
  }
  // Choose open court from the visible pair, never from either input.
  private openLane(team:Side,distance:number,shot:Shot){
    const side=other(team),a=this.actors[side],b=this.actors[side+2]
    const mid=clamp((a.p[2]+b.p[2])/2-Z,-1.8,1.8)
    let best=-Infinity,lane=0
    const corner=shot==='smash'?2.51:2.15
    for(const z of [-corner,mid,corner]){
      const target=at(side,distance,z)
      const gap=Math.min(plane(a.p,target),plane(b.p,target))
      const repeat=Math.abs(this.attackLane[team]-z)<.3?.42:0
      const score=gap-repeat+(shot==='smash'&&z===mid?.36:0)
      if(score>best){best=score;lane=z}
    }
    return this.attackLane[team]=lane
  }
  private recover(slot:number,shot:Shot,serve:boolean,z:number){
    const side=this.last,mate=slot^2,a=this.actors[slot],b=this.actors[mate]
    if(shot==='clear'){
      // On a lift, spread to defend. Use current lanes, not the service
      // order: crossing back to the original box leaves a free corridor.
      const lane=a.p[2]<b.p[2]?-1.39:1.39
      this.homes[slot]=at(side,3.79,lane+z*.16)
      this.homes[mate]=at(side,3.79,-lane+z*.16)
    }else{
      // The short server follows the shot in. On attack keep a front
      // player covering the block and a second behind for the lift.
      const front=serve||depth(a.p)<depth(b.p)?slot:mate
      this.homes[front]=at(side,1.92,.48*z)
      this.homes[front^2]=at(side,4.58,-.21*z)
    }
  }
  private readFlight(){
    const target=this.meet
    if(!target)return
    const side=other(this.last)
    if(!this.first){
      const cost=(slot:number)=>{
        const a=this.actors[slot]
        // Prefer the teammate already on the line. On close calls yield
        // to human players; a committed runner never oscillates mid-flight.
        return plane(a.p,target)+(a.bot?.48:0)+Math.max(0,this.moves[slot].rest-this.ticks)*.055
      }
      this.receiver=cost(side)<=cost(side+2)?side:side+2
    }
    const next=this.actors[this.receiver],mate=this.receiver^2
    this.game.receiver=next.id
    const x=depth(target),lane=target[2]>Z?-1:1
    this.homes[this.receiver]=target
    this.homes[mate]=x>3.86?at(side,2.06,lane*.57):x<2.75?at(side,4.62,lane*.85):at(side,3.54,lane*1.44)
    if(!this.actors[mate].bot&&next.bot&&this.ticks-this.speaker>RATE*4){
      this.speaker=this.ticks
      const line=x>3.86?'后场我来，你看网前！':x<2.75?'网前我接！':'这球我来！'
      this.say('line',line,next.name,next.id)
    }
  }
  private move(slot:number){
    const a=this.actors[slot],m=this.moves[slot],i=a.team!,g=this.game
    if(this.ticks>m.until)m.x=m.z=0
    let dx=m.x,dz=m.z,speed=m.fast?5.64:3.94
    const age=this.ticks-this.lastHit,receiving=i!==this.last
    if(!dx&&!dz){
      // Idle players get recovery steps but must initiate their own shots.
      let target:Vec|undefined
      if(this.doubles){
        if(receiving?this.ticks>=this.readAt:age>=9)target=this.homes[slot]
      }else if(receiving&&age>(a.bot?14:7))target=this.meet
      else if(!receiving&&age>16)target=at(i,3.62,0)
      if(target){
        dx=target[0]-a.p[0];dz=target[2]-a.p[2]
        const n=Math.max(.23,Math.hypot(dx,dz));dx/=n;dz/=n
        // Sustained chasing takes the edge off automatic recovery steps.
        // Standing still recovers them. Manual movement stays responsive.
        speed=(a.bot?3.92:4.55)*(1-.36*clamp((m.chase-9)/16))
        if(this.doubles&&slot!==this.receiver){
          // The covering partner yields space before shoulders touch.
          const partner=this.actors[slot^2].p
          const x=a.p[0]-partner[0],z=a.p[2]-partner[2],gap=Math.hypot(x,z)
          if(gap>0&&gap<1.21){
            const avoid=Math.max(0,-(dx*x+dz*z))*clamp((1.21-gap)/.45)/(gap*gap)
            dx+=x*avoid;dz+=z*avoid
          }
        }
      }
    }
    const x=a.p[0],z=a.p[2]
    a.p[0]=X+dir(i)*clamp(dir(i)*(x-X+dx*speed/RATE),.43,7.46)
    a.p[2]=Z+clamp(z-Z+dz*speed/RATE,-3.25,3.25)
    a.speed=RATE*Math.hypot(a.p[0]-x,a.p[2]-z)
    m.chase=clamp(m.chase+(a.speed-.84)/RATE,0,25)
    if(this.doubles&&(!receiving||this.ticks>=this.readAt)){
      const turn=dir(i)*Math.atan2(g.ball[2]-a.p[2],Math.max(1,Math.abs(g.ball[0]-a.p[0])))
      a.yaw+=clamp(dir(i)*Math.PI/2+clamp(turn,-.58,.58)-a.yaw,-.078,.078)
    }
  }
  private separate(side:Side){
    const a=this.actors[side],b=this.actors[side+2]
    const gap=plane(a.p,b.p),clearance=.74
    if(gap>=clearance)return
    const x=gap?(a.p[0]-b.p[0])/gap:0,z=gap?(a.p[2]-b.p[2])/gap:1
    const shift=(p:Vec,amount:number)=>{
      p[0]=X+dir(side)*clamp(dir(side)*(p[0]-X+amount*x),.43,7.46)
      p[2]=Z+clamp(p[2]-Z+amount*z,-3.25,3.25)
    }
    const part=a.bot===b.bot?.5:a.bot?.85:.15
    shift(a.p,(clearance-gap)*part)
    shift(b.p,-(clearance-gap)*(1-part))
    // A sideline can absorb one player's share of the correction.
    // Give the remaining gap to the partner on the unobstructed side.
    shift(a.p,Math.max(0,clearance-plane(a.p,b.p)))
    shift(b.p,Math.min(0,plane(a.p,b.p)-clearance))
    if(plane(a.p,b.p)<clearance-1e-6){
      const dz=Math.sqrt(Math.max(0,clearance**2-(a.p[0]-b.p[0])**2))
      const [left,right]=a.p[2]<b.p[2]?[a.p,b.p]:[b.p,a.p]
      left[2]=clamp((left[2]+right[2]-dz)/2,Z-3.25,Z+3.25-dz)
      right[2]=left[2]+dz
    }
  }
  private expireSwings(ended=false){
    for(let slot=0;slot<this.moves.length;slot++){
      const m=this.moves[slot]
      if(m.strike&&(ended||m.expires<=this.ticks))this.miss(slot,m.strike.shot)
    }
  }
  private contact(){
    const g=this.game,side=other(this.last),h=g.ball[1]-Y
    // Leave room for the racket on our side of the tape. In particular
    // a buffered lift must not fire a centimetre after the crossing.
    if(!this.crossed||dir(side)*(g.ball[0]-X)<.22||h<.22||h>2.72)return
    // Resolve both intents after both moves. A legal human swing takes
    // priority regardless of array order, and only the diagonal receiver
    // can return a serve. A point cannot be hit twice in one physics tick.
    const human=(slot:number)=>{
      const m=this.moves[slot],a=this.actors[slot]
      if(a.bot||!m.strike)return false
      // A stretched racket cannot reach behind the runner or take a
      // head-high pass and a wide lunge at the same time.
      const reach=1.28-.35*clamp((h-2)/.72)-.26*clamp((.84-h)/.62)
      if(dir(side)*(g.ball[0]-a.p[0])>.52||plane(g.ball,a.p)>reach)return false
      this.hit(slot,m.strike.shot)
      return true
    }
    if(human(this.receiver)||this.doubles&&!this.first&&human(this.receiver^2))return
    const a=this.actors[this.receiver],age=this.ticks-this.lastHit
    // Read the same marker as a player. Let an obvious long/wide one go,
    // but keep playing a close line call. Only landing can award the point.
    if(g.target&&(depth(g.target)>6.75||Math.abs(g.target[2]-Z)>(this.doubles?3.10:2.64)))return
    const reach=1.08-.38*clamp((1.26-h)/.95)-.12*clamp((a.speed-2)/1.8)
    if(!a.bot||age<17||this.ticks<this.moves[this.receiver].rest||
      g.velocity[1]>=0||h>2.25||plane(g.ball,a.p)>=reach||dir(side)*(g.ball[0]-a.p[0])>.52)return
    const front=depth(this.actors[this.last].p)
    if(!this.doubles){
      this.hit(this.receiver,front>4.38?'drop':g.hits%4===3&&h>2.02?'smash':'clear')
      return
    }
    const partner=this.actors[this.receiver^2]
    if(!this.first&&!partner.bot&&plane(g.ball,partner.p)<1.16&&h>1.29)return
    const second=depth(this.actors[this.last+2].p)
    const space=Math.min(front,second)
    // Keep a high safety margin while stretched. With a partner already
    // covering the block, cut short from the centre or drive a high lift.
    const covered=depth(partner.p)<2.85,balanced=a.speed<3.3&&plane(a.p,g.ball)<.98
    const reset=a.action==='smash'&&depth(a.p)>4.4
    const net=depth(g.ball)<2.5
    // Jump on a loose short lift, even with the partner covering behind.
    // When pinned by repeated smashes take pace off a reachable block.
    const kill=!this.first&&net&&h>=1.96&&a.speed<3.8
    const block=this.attacking&&a.action==='clear'&&h>.72&&depth(g.ball)>1.55
    const short=space>4.18||!this.first&&(space>3.38&&Math.abs(g.ball[2]-Z)<.8&&h<2.19||
      net&&a.action==='clear')
    const drop=block||short&&h>1.32&&a.action!=='drop'
    const attack=!this.first&&h>=2.08&&covered&&balanced
    // If the last rear-court smash came straight back, lift and recover
    // side by side instead of trapping the same partner up front forever.
    const shot=kill?'smash':reset?'clear':drop?'drop':attack?'smash':'clear'
    this.hit(this.receiver,shot)
  }
  step(){
    this.ticks++
    const g=this.game
    if(g.phase==='over')return
    if(g.phase==='point'){if(this.ticks-this.phaseAt>=96)this.setup();return}
    if(g.phase==='ready'){
      const i=this.server,m=this.moves[i]
      if(this.ticks>m.until)m.z=0
      if(m.strike&&m.expires>=this.ticks)this.hit(i,m.strike.shot)
      else if(this.actors[i].bot&&this.ticks-this.phaseAt>=78)this.hit(i,g.score[g.serve]%2?'drop':'clear')
      return
    }
    if(this.doubles&&this.ticks===this.readAt)this.readFlight()
    for(let slot=0;slot<this.actors.length;slot++)this.move(slot)
    if(this.doubles){this.separate(0);this.separate(1)}
    this.contact()
    this.expireSwings()
    // HZ=90 and the room runs at 60 Hz. Preserve the fractional substep.
    this.debt+=HZ
    while(this.debt>=RATE){
      this.debt-=RATE
      const state=advance({p:g.ball,v:g.velocity},c,this.crossed)
      if(state==='crossed')this.crossed=true
      if(state==='net'){this.point(other(this.last),'下网');return}
      if(state==='landed'){
        const x=dir(this.last)*(X-g.ball[0]),z=g.ball[2]-Z
        const fault=this.first&&(x<1.98||this.doubles&&x>5.94||z*dir(this.last)*this.lane>0)
        const outside=x<=0||x>6.70||Math.abs(z)>(this.doubles?3.05:2.59)
        this.point(fault||outside?other(this.last):this.last,fault?'发球区外':outside?'出界':'落地')
        return
      }
    }
  }
}

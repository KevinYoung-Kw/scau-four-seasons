// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import type {Group,Scene,Texture,Vector3} from 'three'
import {Sightlines} from './sightlines'
import {crouchDepth} from '../systems/stance'
import type {World} from '../kernel/world'
import {disposePigment,type Cage} from './atelier/cage'
import {CoverMarks} from './communityFocus'
import {HZ,type TravelState} from '../kernel/protocol'
import {clamp,look,plane,wave} from '../kernel/math'
import {drillRoster} from '../systems/football/state'
import {cue as courtCue} from '../systems/courtMentor/cue'
import {gripTime} from '../systems/errands/receipt'
import {passTicks} from '../systems/community/habits'
import {laceAt} from '../systems/story/lace'
import {changeTicks} from '../systems/community/game'
import {players,teamAt} from '../systems/community/squads'
import {boundPose,feet} from '../systems/community/bound'
import {residentProp,type HandProp} from './handStories'
import {ResidentView} from './residents'
import {teamRows} from './pitch'
import {ParticipantView,type Participant} from './participants'
import {participantGround} from './participantsGround'
import type {BodyRig} from './avatar/identity'
import type {Offer} from './equipmentOffer'

export class Neighbours{
  private sight=new Sightlines()
  warmSight?:(objects:Group)=>void
  private marks:CoverMarks
  private local:ResidentView
  private participants:ParticipantView
  private floor=(p:Vec)=>this.w.physics.support(p,.25,.31)?.y
  private grass:ReturnType<typeof participantGround>
  private props=new Map<string,HandProp['kind']>()
  private still=new Set<string>()
  private walkers=new Set<string>()
  constructor(private w:World,scene:Scene,player:{rig:BodyRig},compact:boolean,readonly atelier?:Cage,bodies?:import('../app/bodyLibrary').ModelSource){
    const live=new Set<string>()
    for(const {story} of w.society.stories.scenes.values())if(story.walk){
      live.add(story.cast[0].id)
      this.walkers.add(story.cast[0].id)
    }
    for(const {errand:r} of w.society.errands.offers.values()){
      live.add(r.host)
      if(r.kind==='deliver')live.add(r.recipient)
    }
    for(const e of w.society.neighbours){
      const kind=residentProp(e)
      if(kind){live.add(e.id);this.props.set(e.id,kind)}
    }
    const locals=w.society.neighbours.filter(({resident:r,id})=>!live.has(id)&&!r.walk&&!r.camo&&!r.returnItem&&!(r.offer&&w.society.games.has(r.offer))).map(e=>{
      this.still.add(e.id)
      return {id:e.id,p:e.p,yaw:e.yaw??0,outfit:e.resident.outfit,face:e.resident.face,appearance:e.resident.appearance}
    })
    this.marks=new CoverMarks(scene)
    this.grass=participantGround(w,scene)
    this.local=new ResidentView(scene,player,compact,locals,atelier,bodies)
    this.participants=new ParticipantView(scene,player,compact,atelier,bodies,w.defs)
  }
  warm(compile:(objects:Group,map:Texture,loan?:string)=>void){
    // Entering via a pitch anchor should warm the people about to play,
    // not the equipment and five faces at a distant club activity.
    const field=this.w.football.nearby()
    if(field){
      const group=drillRoster(field,'free-kick')
      if(field.host&&!group.includes(field.host))group.unshift(field.host)
      this.participants.warm(group.map(({id,footballer:r})=>({
        id,outfit:'court',face:r.face,team:r.team===0?'jade':'amber',appearance:r.appearance
      })),compile)
      return
    }
    const distance=(host:string)=>plane(this.w.actor.p,this.w.defs.get(host)!.p)
    const event=[...this.w.society.games.values()].sort((a,b)=>distance(a.scrimmage.host)-distance(b.scrimmage.host))[0]
    if(!event)return
    this.participants.warm(players(event.scrimmage,true).map((actor,i)=>{
      const kit=this.w.society.kits.get(actor)!
      const person=this.w.defs.get(actor)!.resident!
      return {id:actor,outfit:person.outfit,face:person.face,team:teamAt(i+1),
        appearance:person.appearance,overlay:this.w.state.social?.people[actor]?.appearance,
        toy:person.kit==='kit.sun'?'kit.sun':kit.grip?.handling?.stance==='long'?'kit.wave':'kit.toy'}
    }),(objects,map)=>{
      objects.add(this.marks.segment())
      compile(objects,map,event.item)
    })
  }
  update(s:TravelState,dt:number,offer?:Offer,shared?:{resident?:{id:string;elapsed:number;face?:Vec};onPitch:boolean}){
    this.marks.frame(this.w,s)
    const q=s.social,t=s.tick,observer=s.actor.p,rows:Participant[]=[]
    if(!shared?.onPitch)teamRows(this.w,s,rows)
    const sharedLine=shared?.resident
    if(!q){this.participants.update(observer,t,dt,rows);return}
    const b=q.match
    this.local.update(observer,t,dt,q.reply?.id,q.people,q.reply?.tick)
    const game=q.transit?.id??q.intro?.id??b?.id
    const venue=game?this.w.society.games.get(game)?.scrimmage:undefined
    for(const e of this.w.society.rows){
      if(this.still.has(e.id)||!this.w.society.active(e.id,q))continue
      const id=e.id,m=q.people[id],r=e.resident,slot=b?.slots.find(row=>row.id===id)
      const kit=this.w.society.kit(id,q)
      const ago=(when?:number)=>when===undefined?undefined:(t-when)/HZ
      // Play the pointing take once, within the official's 1.31 s cue.
      // A finished match must not reinterpret this clock as an invitation.
      const signal=!b||(b.relief?.out??venue?.host)!==id?0:m.reason==='point-jade'?-1:m.reason==='point-amber'?1:0
      const cue=r.offer&&q.result?.id===r.offer&&(m.wave??0)<q.result.at?undefined:ago(m.wave)
      const styled=this.atelier&&(r.appearance||m.appearance)
      // The host is already on duty when the player arrives. A loan,
      // the starting signal or a substitution must not change the jacket.
      const hosting=!!r.offer&&this.w.society.games.get(r.offer)?.scrimmage.host===id
      const kind=this.props.get(id)
      const prop=kind&&{kind,home:kind==='reader'?e.p:undefined,turn:q.reply?.id===id?q.reply.aside:undefined,
        peer:kind==='reader'?q.people['town.wen']?.p:kind==='artist'?q.people['town.qiao']?.p:undefined,
        paused:kind==='artist'&&q.contacts?.some(c=>c.who===id&&c.topic==='blank'&&c.choice==='pause')}
      // Only the seated reader turns her head independently of the stool.
      const line=sharedLine?.id===id&&!q.reply?sharedLine:undefined
      const yaw=kind==='reader'?e.yaw??0:m.yaw
      const row={id,prop,p:feet(m,t),bound:boundPose(m,t),lace:m.lace&&laceAt((t-m.lace.at)/HZ),yaw,pitch:m.pitch,velocity:m.v,stride:m.stride,outfit:r.outfit,face:r.face,
        appearance:r.appearance,overlay:m.appearance,
        speech:line?.elapsed??ago(q.reply?.id===id?q.reply.tick:b?.call?.who===id?b.call.tick:undefined),
        team:slot?.team??(venue&&kit?venue.roster[0]===id||venue.extra?.roster[0]===id?'jade':'amber':'none'),camo:r.camo&&(!styled||r.face!=='lin'||hosting),
        toy:kit?this.w.defs.get(kit.id)!.resident!.kit==='kit.sun'?'kit.sun':kit.grip?.handling?.stance==='long'?'kit.wave':'kit.toy':undefined,
        coach:r.courtMentor?courtCue(this.w,id):undefined,
        headYaw:line?.face?clamp(wave(look(m.p,line.face)-yaw),-.76,.76):kind==='reader'?wave(m.yaw-yaw+(m.headYaw??0)):m.headYaw,crouch:m.crouch,observing:m.intent==='greet'||m.intent==='watch'&&m.reason==='guiding',
        focus:m.intent==='play'&&m.reason==='sight'?1:m.intent==='support'||m.intent==='search'?.48:0,
        tag:ago(slot?.tag),fire:ago(slot?.fire),wave:line?.elapsed??(signal&&cue!==undefined?cue*1.43:cue),offer:offer?.host===id?offer:undefined,
        floor:kind==='reader'||this.walkers.has(id)||r.offer&&this.w.society.games.has(r.offer)?this.floor:kit?this.grass:undefined,
        gesture:signal||q.intro?.host===id?'guide':q.reply?.id===id&&q.reply.kind==='offer'&&!q.reply.page&&r.inviteRange?'invite':'speak',
        guideYaw:signal?m.yaw+signal*clamp(signal*(m.headYaw??0),.31,.78):
          venue?.host===id&&venue.guide[0]?look(e.p,venue.guide[0]):undefined,
        reload:kit&&slot?.reload!==undefined?clamp((t-slot.reload)/changeTicks(kit)):undefined,
        receiving:q.errands?.exchange?.person===id&&q.errands.exchange.placed===undefined?
          this.w.position(q.errands.exchange.item):undefined,
        returnBall:q.errands?.exchange?.person===id?gripTime(q.errands.exchange,t):m.handling?clamp((t-m.handling.at)/passTicks):undefined} as const
      rows.push(row)
    }
    this.participants.update(observer,t,dt,rows)
  }
  protect(s:TravelState,eye:Vector3,dt:number,first:boolean){
    this.sight.begin(dt,this.warmSight)
    const match=s.football
    const talking=match?.phase==='invite'||match?.phase==='huddle'
    const host=talking?this.w.football.current?.host?.id:s.social?.reply?.id
    const ball=match?.players.length&&!talking?this.w.football.current?.field.pitch.ball:undefined
    const at=ball?this.w.position(ball):undefined
    const low=!!s.actor.seated||crouchDepth(s.actor)>.5
    const visit=(body:Group,id:string)=>{
      if(id!==host)this.sight.apply(body,eye,s.actor.p,first,dt,at,low)
    }
    this.local.visitMounted(visit)
    this.participants.visitMounted(visit)
  }
  restore(){this.sight.end()}
  dispose(){
    this.sight.dispose()
    this.marks.dispose();this.local.dispose();this.participants.dispose()
    if(this.atelier)disposePigment(this.atelier)
  }
}

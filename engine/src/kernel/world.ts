import {homeCourt} from '../systems/badmintonVenue'
import {benchDuration,benchMotion,entryMotion,liftTicks} from '../systems/benchReturn'
import {entityLayout} from '../systems/layout'
import type {WorldDef,Entity,Vec,Activity,Quat} from '../content/schema'
import {envelope} from '../content/lathe'
import {strokeAt} from '../systems/swimming'
import {playerSensorPoint} from './zones'
import {History,matches,type Fact,type Origin} from './events'
import {DT,HZ,REST_TICKS,EYE,G,HEIGHT,RADIUS,checkCommand,rest,type Cmd,type Request,type TravelState,type Save,type Position,type Recording} from './protocol'
import {validateSave} from './restore'
import {panelAim,panelBlocker,panelPose,shelfGrip} from '../systems/panels'
import {connected,flightTicks,lineReach,lineSight,pickLine,pullLine,socket,spare,steerFlight,wrist,type Cable,type Wrist} from '../systems/tether'
import {Wakes} from '../systems/wake'
import {Physics,chassisMass,personMass} from './physics'
import {clamp,dist,norm,dot,forward,right,yawQ,euler,delta,vec,xyz,zero,inBox,plane,look,wave,approach,mul,vadd,rot} from './math'
import {gripTwist,gripDepth,uprightDepth,gripStiffness,gripDamping,turnSpeed} from '../systems/grip'
import {departurePaths} from '../systems/departure'
import {tailShape,gateTicks} from './vehicleShell'
import {loadTarget,loadingGuide,tailFocus} from '../systems/freight'
import {basketGrip,basketLoad,basketPickup,relocateBasket} from '../systems/basket'
import {parcelLift} from '../systems/parcelLift'
import {advanceCollection,detachForRecovery,fallenInReach,liftBins,patrol,reverseTrain,startCollection,toggleTow,unload} from '../systems/collection'
import {advanceTraffic,reliefSlot} from '../systems/shuttleFoot'
import {hailPoint} from '../systems/shuttleCall'
import {boardService,dispatch,journey,services,startService,stopAt,requestPickup,cancelPickup,borrowWheel,returnWheel} from '../systems/shuttleService'
import {advanceChassis,parkingPose} from '../systems/chassis'
import {crush,peakDamage} from '../physics/vehicleDamage'
import {slideChassis,strike,strikeLoose,type Crash} from '../physics/vehicleImpact'
import {bikeAngles,calm,imbalance} from '../systems/balance'
import {liftDuration,planRighting,rightingSample,sideParking,type LiftBike} from '../systems/rightBike'
import {pushRoom} from '../systems/cargo'
import {shaft} from '../systems/powertrain'
import {sittingInCart} from '../systems/cart'
import {cabinDoor,pilot,chassisCenter,interactAt} from '../systems/cabin'
import {SeatIndex,passengerFrame,cabinApproach,cabinTransfer,cartTransfer,cartSeatTransfer,seatedSole,maxCabinApproach,movedTransfer,entering,seated,passengerTransfer,planTransfer,passage,transferSample,helmetClearance,residentTransfers,type TransferSpace} from '../systems/transfer'
import {chairPassage,sideLanding} from '../systems/chairStep'
import {arrivalActive,focusTarget,BoardingHint} from '../systems/focus'
import {pickupOptions} from '../systems/pickup'
import {beginReach,reachTarget} from '../systems/reach'
import {toVehicle,vehicleFoot,vehicleBody,vehicleQ,vehicleClearance,boardingSole,parkingOptions} from '../systems/riding'
import type {Transition,Causes} from './protocol'
import {displacement,floatBody,immersion,splash,swimDraft,wade,type Splash} from '../systems/fluid'
import {solar} from '../systems/solar'
import {startCycle,tickSky,selectPace,forecast} from '../systems/clock'
import {advanceWeather,fairWeather,tractionLoss,type Climate,type Season} from '../systems/weather'
import {Rhythm} from '../systems/rhythm/session'
import {actorDecision,actorState,type ActorContext} from '../systems/actor'
import {upgrade,recoveryBay,refreshZones,type RestoreOptions} from './upgrade'
import {Applications} from '../systems/apps'
import {openingStride,stride} from '../systems/stride'
import {advanceFacing,face,handYaw} from '../systems/facing'
import {Space} from '../systems/space'
import {Locality} from '../systems/locality'
import {Rules} from './rules'
import {landing as deliverySite,orderable,parcelReach,parcelCompatible} from '../systems/delivery'
import {bottoms,shoes,headwear,headColors,pinSides,hairPin} from '../systems/garments'
import {wearing,initialPersona,models,outfits,personalHelmet} from '../systems/persona'
import {footSpeed} from '../systems/pace'
import {actorHeight,actorEye,crouchDepth,advanceStance} from '../systems/stance'
import {badmintonStart,returnToServe,createBadminton,swingBadminton,stepBadminton} from '../systems/badminton'
import {basketPair,cargoDiameter} from '../content/basket'
import {capacity,roundId,radiusOf} from '../content/loads'
import {actionTarget,attachment,refillOrder} from '../systems/itemActions'
import {exchange,feedOf,freeGrip,handItem,heldBy,indexOfRound,opposite,passTicks,sideOf,type Side} from '../systems/hands'
import {devicePose,moveDevice,advanceDevicePose,report,reading,editable,optic,releasePoint,readyToUse} from '../systems/handheld'
import {racketPose} from '../systems/racket'
import {freeSwing,practiceStep} from '../systems/racketPractice'
import {angularDrive,placeHandPose,rotateBy} from '../systems/handPose'
import {scored,trajectory} from '../systems/ballistics'
import {canDribble,chooseDribble,createDribble,deferThrow,isLoose,stepDribble} from '../systems/dribble'

import {Community} from '../systems/community'
import {Football} from '../systems/football'
import {activeMission} from '../systems/mission'
import {wearPlayerKit} from '../systems/playerPortrait'
import {editPortrait} from '../systems/community/portraits'
import {feet} from '../systems/community/bound'

const briefingInputs=new Set<Cmd['type']>(['move','look','crouch','jump','appearance','portrait','mark','unmark','pin','track','untrack',
  'action','invoke','badminton','travel','recover','back','visit','weather','time','cycle','season',
  'aim','reload','activate','drop','cancel','talk','use'])

export class World{
  readonly rhythm:Rhythm
  readonly football:Football
  readonly society:Community
  readonly physics:Physics
  private readonly resident:TransferSpace
  private readonly boardingHint=new BoardingHint()
  readonly defs=new Map<string,Entity>()
  readonly events=new History()
  readonly wakes=new Wakes()
  readonly rules:Rules
  readonly zones:Entity[]
  readonly doors:Entity[]
  readonly rides:Entity[]
  private readonly fleetReach:number
  readonly courts:Entity[]
  readonly singlesHost?:Entity
  get singlesSeat(){
    const slot=this.singlesHost?.court?.partner?.seat
    return slot?this.seats.resolve(slot):null
  }
  get floorTransfer(){
    const a=this.actor
    if(!a.destination||a.riding||a.seated||a.transition||a.righting||a.held||this.challenge||this.state.badminton)return
    const link=this.defs.get(a.destination)?.anchor?.transfer
    if(link&&dist(a.p,this.defs.get(link.entrance)!.p)<2.35)
      return {id:a.destination,label:link.label}
  }
  get courtPartner(){
    const a=this.actor,seat=this.singlesSeat
    if(!seat||a.riding||a.seated||a.transition||a.held&&!a.racket||this.state.football||
      this.challenge||this.state.badminton||this.state.benchReturn&&!this.state.benchReturn.declined||dist(a.p,seat.p)>3.15)return
    return this.singlesHost
  }
  readonly rings:Entity[]
  private readonly candidates:Entity[]
  readonly tools:Entity[]
  get grabs(){return this.physics.stored.size?this.candidates.filter(e=>!this.physics.stored.has(e.id)):this.candidates}
  equipment(){return this.tools.map(e=>report(e,this.state,this.physics)!)}
  readonly anchors:Entity[]
  readonly apps:Applications
  readonly locality:Locality
  readonly seats:SeatIndex
  readonly recording:Recording
  state:TravelState
  private queue:Request[]=[]
  // Directional input is quiet. Remember who actually applied it for
  // observers, without changing the event journal, a save or a recording.
  private steering?:Origin
  get movementOrigin(){return this.steering}
  private current?:number
  private origin:Origin='system'
  private impacts:Record<string,number>={}
  private collisions:Crash[]=[]
  private causes:Causes={items:{}}
  private blocked:string|null=null
  private jam=0
  private loads=new Map<string,string>()
  private nextLoads=new Map<string,string>()
  private stepping=false
  private ruleFault:string|null=null
  constructor(readonly def:WorldDef,readonly debug=false){
    const ents=def.entities
    for(const e of ents)this.defs.set(e.id,e)
    this.zones=ents.filter(e=>e.zone)
    this.doors=ents.filter(e=>e.slide)
    this.rhythm=new Rhythm(ents,(type,id,data,cause)=>this.emit(type,'player',id,data,cause).id)
    this.rides=ents.filter(e=>e.ride)
    this.fleetReach=this.rides.reduce((r,e)=>e.ride?.cabin?
      Math.max(r,...e.ride.cabin.entry.map(q=>norm(q)+maxCabinApproach)):r,3.6)
    this.courts=ents.filter(e=>e.court)
    this.singlesHost=this.courts.find(e=>e.court?.partner?.seat&&e.tags?.includes('sport.featured'))
    this.rings=ents.filter(e=>e.ring)
    this.candidates=ents.filter(e=>e.grip)
    this.tools=this.candidates.filter(e=>e.grip?.tool)
    this.anchors=ents.filter(e=>e.anchor)
    this.apps=new Applications(def)
    this.rules=new Rules(def)
    this.recording={version:def.version,ticks:0,steps:[]}
    const spawn=this.landing(this.defs.get(def.spawn)!)
    this.physics=new Physics(def,spawn.p)
    this.resident=residentTransfers(this.physics)
    this.locality=new Locality(def,this.physics.stream?.data.roads)
    this.seats=new SeatIndex(ents,this.physics)
    this.state={tick:0,actor:{...spawn,facing:face(spawn.yaw),v:zero(),grounded:true,held:null,riding:null,seated:null,transition:null,turn:0,charge:0,lastThrow:-1000,returnPoint:null,destination:null,motion:rest()},
      gates:{},vehicles:{},timers:[],flags:{},cooldowns:{},inside:[],settled:[],points:{},challenge:null,
      weather:fairWeather(),pin:null,hour:def.sky?.startHour??16.4,returnAt:0,lastHeld:null,lastSafe:spawn}
    if(def.sky?.cycle){
      this.state.weather.cycle=startCycle()
      const initial=def.sky.cycle.forecast[0].mode
      if(initial!=='clear')this.changeWeather(initial,0)
    }
    const initial=immersion(this.physics,this.actor)
    if(initial)this.actor.water=initial
    for(const d of this.doors)this.state.gates[d.id]={fraction:0,mode:d.slide!.manual?'closed':'auto',until:-1,dir:0,blocked:null}
    for(const r of this.rides)this.state.vehicles[r.id]={...r.ride!.pedals&&{crank:0},yaw:r.yaw??0,speed:0,steer:0,odometer:0,wheelTravel:0,frontTravel:0,support:1,steerRate:0,roll:0,pitch:r.ride!.parkPitch??0,side:1,lastBell:-90}
    if(def.packs.includes('campus.collection'))this.state.collection=startCollection(ents)
    this.resetBaskets()
    this.society=new Community(this,(...args)=>this.emit(...args))
    this.football=new Football(this,(...args)=>this.emit(...args),()=>this.release())
  }
  // Stationary vehicles can only be wet at their parking spot. Reuse
  // that fact until a real drive or warp changes a physics transform.
  private waterParking?:Set<string>
  private spatial?:Space
  get space(){return this.spatial??=new Space(this)}
  get actor(){return this.state.actor}
  lineTarget(){
    const a=this.actor
    if(a.tether?.other)return
    if(!this.state.appearance?.reel||a.held||a.riding||a.seated||a.transition||a.righting||
      a.water?.swimming||this.state.badminton)return
    return a.tether?.next?{host:a.tether.next.host,point:[...a.tether.next.point] as Vec,
      distance:dist(socket(a),a.tether.next.point)}:pickLine(this.physics,a,undefined,true)
  }
  get pendingCommands(){return structuredClone(this.queue)}
  get eye(){
    const a=this.actor,s=a.seated
    if(a.riding){
      const spec=this.defs.get(a.riding)!.ride!,v=this.state.vehicles[a.riding]
      if(spec.cart)return vadd(a.p,[0,v.cartSeat?spec.basket!.floor[1]+.788:actorEye(a),0])
      if(spec.cabin)return vadd(chassisCenter(a.p,spec,v),toVehicle(spec.cabin.eye,v.yaw,v.pitch,v.roll))
    }
    const y=s?s.height+.75:a.riding?this.defs.get(a.riding)!.ride!.seat[1]+.73:actorEye(a)
    return vadd(a.p,[0,y,0])
  }
  containsPin(p:Vec){
    const data=this.physics.stream?.data
    if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite))return false
    if(data)return data.inBounds(p[0],p[2],.54)&&Math.abs(p[1]-data.height(p[0],p[2]))<80
    // A hand-authored room has no terrain atlas. Use its immutable extent,
    // never the current (and possibly airborne) positions of movable props.
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    for(const e of this.defs.values()){
      const b=e.body
      if(!b||b.mode!=='fixed')continue
      const c=Math.abs(Math.cos(e.yaw??0)),s=Math.abs(Math.sin(e.yaw??0))
      const [x,y,z]=envelope(b)
      const span=[c*x+s*z,y,s*x+c*z]
      for(let i=0;i<3;i++){
        lo[i]=Math.min(lo[i],e.p[i]-span[i]/2)
        hi[i]=Math.max(hi[i],e.p[i]+span[i]/2)
      }
    }
    return p.every((n,i)=>n>=lo[i]-(i===1?HEIGHT:0)&&n<=hi[i]+(i===1?HEIGHT:0))
  }
  targetName(id:string){return id==='navigation.pin'?'地图标记':this.defs.get(id)?.name??this.seats.resolve(id)?.name??id}
  position(id:string):Vec{
    if(id==='navigation.pin'&&this.state.pin)return this.state.pin
    if(id==='player')return this.actor.p
    const e=this.defs.get(id)
    if(e?.footballer&&this.football.active(id))return this.physics.p(id)
    if(e?.resident)return feet(this.state.social!.people[id],this.state.tick)
    if(e)return e.body&&e.body.mode!=='fixed'?this.physics.p(id):e.p
    const seat=this.seats.resolve(id)
    if(seat)return seat.p
    throw Error('unknown-position: '+id)
  }
  inside(id:string){return this.state.inside.includes('player/'+id)}
  get place(){return this.locality.at(this.actor.p).name}
  get actions(){return this.def.actions.filter(a=>!a.zone||this.inside(a.zone))}
  get challenge(){return this.def.actions.find(a=>a.id===this.state.challenge?.id)}
  get view(){const a=this.actor;return {p:[...a.p] as Vec,yaw:a.yaw,pitch:a.pitch}}
  landing(e:Entity):Position{
    const p=vadd(e.p,[0,.016,0]),t=e.anchor!.target
    return {p,yaw:look(p,t),pitch:clamp(Math.atan2(t[1]-p[1]-EYE,plane(p,t)),-.38,.28)}
  }
  private emit(type:string,subject='player',target?:string,data?:Record<string,unknown>,cause=this.current){
    return this.events.emit({tick:this.state.tick,origin:this.origin,type,subject,target,data,cause})
  }
  request(cmd:Cmd,origin:Origin='player'){
    const error=checkCommand(cmd,this.debug&&origin==='debug')
    if(error)throw Error(error)
    if(this.queue.length>=256)throw Error('command-capacity')
    if(!['agent','player'].includes(origin)&&!(origin==='debug'&&this.debug))throw Error('invalid-origin')
    this.queue.push({cmd:structuredClone(cmd),origin})
  }
  run(cmd:Cmd,origin:Origin='player'){this.request(cmd,origin);return this.step()}
  private season(season:Season,depth=0){
    const w=this.state.weather,from=w.season??'spring'
    if(season===from)return
    w.season=season
    this.emit('season.changed','world',undefined,{from,season,depth})
  }
  private changeWeather(mode:Climate,seconds=2.4,depth=0){
    const state=this.state.weather
    const duration=Math.max(1,Math.round(HZ*seconds))
    if(state.remaining)this.emit('weather.interrupted','world',undefined,{mode:state.mode,next:mode,depth:state.depth},state.cause)
    const start=this.emit('weather.changing','world',undefined,{from:state.mode,mode,duration,depth})
    state.mode=mode;state.remaining=duration;state.cause=start.id;state.depth=depth
  }
  private environment(){
    const s=this.state,weather=s.weather
    const plan=this.def.sky?.cycle
    if(plan&&weather.cycle){
      const hour=Math.floor(s.hour)
      const next=tickSky(s,plan,HZ)
      if(Math.floor(s.hour)!==hour)this.emit('time.hour','world',undefined,{hour:Math.floor(s.hour),day:weather.cycle.day})
      if(next)this.changeWeather(next.mode,next.seconds)
    }
    if(advanceWeather(weather,DT)){
      const {mode,depth,cause}=weather
      this.emit('weather.changed','world',undefined,{mode,depth},cause)
      delete weather.cause;delete weather.depth
    }
    if(s.tick===1||s.tick%12===0||this.travelled){
      const zone=this.zones.find(e=>e.tags?.includes('interior')&&this.inside(e.id))
      const roof=zone?undefined:this.physics.roof(this.actor.p)
      const covered=!!(zone||roof)
      if(covered!==weather.covered){
        weather.covered=covered
        this.emit(covered?'shelter.entered':'shelter.exited','player',zone?.id??roof?.id,undefined,this.travelled)
      }
    }
  }
  get conditions(){
    const point=this.actor.p,space=this.locality.at(point),contact=this.physics.probe(point)
    return {tick:this.state.tick,hour:this.state.hour,place:space,contact,
      sun:solar(this.state.hour,this.state.weather.season,this.def.sky),water:Object.fromEntries(this.waterContacts()),
      forecast:this.def.sky?.cycle&&this.state.weather.cycle?forecast(this.state.weather.cycle,this.def.sky.cycle,HZ):null,
      weather:{season:'spring',...structuredClone(this.state.weather)},roadWetness:tractionLoss(this.state.weather)}
  }
  private travelled?:number
  describeActor(context:ActorContext={}){
    const focus=this.focus(),slot=this.seatChoice(),panel=this.panelFocus()
    const talk=this.society.touch()
    const offer=this.society.errands.target()??this.society.errands.greeting()
    const bin=fallenInReach(this.state,this.physics)
    const beat=this.rhythm.focus(this)
    const interaction=offer?'talk':bin?'right':beat?'rhythm':this.chooseSeat(focus,slot?.seat)?'sit':focus?.ride?'ride':focus?'grab':panel?'panel':talk?'talk':null
    const pushing=this.actor.riding&&!this.state.vehicles[this.actor.riding].cartSeat&&this.defs.get(this.actor.riding)?.ride?.cart?this.actor.riding:undefined
    const description=actorState(this.state,{active:this.challenge??null,focus:interaction,canLoad:!!this.loadingFocus(),...context,pushing})
    const storage=this.storageFocus(),retrieve=this.basketFocus()?.id
    const aim=offer?{id:offer.id,kind:'talk'}:bin?{id:bin,kind:'right'}:beat?{id:beat.e.id,kind:'rhythm',side:beat.side}:interaction==='sit'?{id:slot!.seat.host,kind:'sit'}:
      focus?{id:focus.id,kind:focus.ride&&this.state.vehicles[focus.id].fall?'right':interaction}:panel?{id:panel.id,kind:'panel'}:talk?{id:talk,kind:'talk'}:null
    const objective=this.society.objective()
    if(objective){
      const p=description.permissions
      for(const key of Object.keys(p) as (keyof typeof p)[])if(!briefingInputs.has(key))
        p[key]={ok:false,effect:'deny',reason:'in-transition',recover:'cancel'}
      p.talk=p.use=objective.action?{ok:true,effect:'apply'}:objective.phase==='assemble'?
        {ok:true,effect:'ignore',reason:'already-signalled'}:{ok:false,effect:'deny',reason:'not-in-cover',recover:'approach'}
    }
    const football=this.football.context()
    const pack=this.state.parcel
    const parcel=pack?{...pack,p:[...pack.p],ready:this.state.tick>=pack.arrival,reachable:parcelReach(this)}:undefined
    return {...description,...parcel&&{parcel},...football&&{football},focus:objective?null:aim,...objective?{objective}:{},...(retrieve?{retrieve}:{}),appearance:{...(this.state.appearance??initialPersona)},
      ...(this.state.playerPortrait?{portrait:{...this.state.playerPortrait}}:{}),models:[...models],outfits:[...outfits],bottoms:[...bottoms],shoes:[...shoes],headwear:[...headwear],headColors:[...headColors],pinSides:[...pinSides],...(panel?{panel}:{}),...(storage?{storage}:{})}
  }
  private apply(c:Cmd,fromAction=false):string|undefined{
    const s=this.state,a=s.actor,p=this.physics
    if(s.social?.intro){
      if(c.type==='cancel'){this.society.clear('cancelled',this.current);return}
      if(c.type==='use'||c.type==='talk'&&c.id===s.social.intro.host||
        c.type==='action'&&c.id===s.social.intro.id)return this.society.signal()
      if(!briefingInputs.has(c.type)||c.type==='talk')return 'in-transition'
    }
    if(c.type==='invoke'){
      const cmd=this.apps.resolve(s,c.id)
      if(!cmd)return 'app-unavailable'
      const request=this.current
      this.current=this.emit('app.invoked','player',c.id,{cmd:cmd.type}).id
      const result=this.apply(cmd)
      this.current=request
      return result
    }
    const action=c.type==='action'?this.def.actions.find(x=>x.id===c.id)??null:undefined
    if(this.rhythm.active&&(c.type==='cancel'||c.type==='use')){
      this.rhythm.close('exit');return
    }
    const decision=actorDecision(s,c,{action,holdingFootball:c.type==='football'&&!!a.held&&this.football.fields.some(g=>g.field.pitch.ball===a.held),canLoad:c.type==='ride'&&!!a.held&&!!loadTarget(this,c.id),active:c.type==='serve'?this.challenge??null:undefined})
    if(!decision.ok)return decision.reason
    if(decision.effect==='reverse'){a.transition!.reversing=true;return}
    if(decision.effect==='ignore')return
    switch(c.type){
      case 'tether':{
        if(c.op==='release'){this.detach('release',c.hand);return}
        const hand=a.tether?spare(a.tether):c.hand??'right'
        const hit=pickLine(p,a,c.aim,false,c.op==='cast'&&a.tether?hand:undefined)
        if(!hit){this.emit('tether.missed','player',undefined,{reason:'no-surface',hand});return}
        const travel=flightTicks(hit.distance)
        const cause=this.emit('tether.fired','player',hit.host,{at:hit.point,distance:hit.distance,ticks:travel,hand})
        const shot={host:hit.host,hand,point:hit.point,from:socket(a),start:s.tick,travel,cause:cause.id,length:hit.distance,rate:0,tension:0}
        if(!a.tether)a.tether=shot
        else if(c.op==='transfer')a.tether.next=shot
        else a.tether.other=shot
        return
      }
      case 'sit':return this.sit(c.id)
      case 'stand':return this.stand(c.at)
      case 'move':
        // Releasing the stick cannot reassign an already coasting vehicle.
        if(c.forward||c.right||c.vertical)this.steering=this.origin
        if(this.current&&c.vertical)this.causes.stroke=this.current
        if(!c.vertical)delete this.causes.stroke
        a.motion={forward:c.forward,right:c.right,sprint:!!c.sprint,brake:!!c.brake,...(c.vertical?{vertical:c.vertical}:{}),...(c.orient?{orient:c.orient}:{})}
        return
      case 'crouch':{
        if(!a.stance&&!c.low)return
        a.stance={phase:a.stance?.phase??0,low:c.low,cause:this.current}
        return
      }
      case 'look':
        if(s.badminton?.entry&&(Math.abs(wave(c.yaw-a.yaw))>.001||Math.abs(c.pitch-a.pitch)>.001))
          s.badminton.entry.manualLook=true
        a.yaw=wave(c.yaw);a.pitch=clamp(c.pitch,-1.25,1.12)
        if(a.arrivalAim&&!arrivalActive(a,s.tick))delete a.arrivalAim
        return
      case 'jump':{
        const platform=a.grounded&&!a.water?.swimming?this.physics.platformVelocity(a.p):undefined
        a.v[1]=a.water?.swimming?2.52:4.62
        if(platform)a.v=vadd(a.v,platform)
        a.grounded=false;this.causes.jump=this.emit('actor.jumped').id;return
      }
      case 'charge':
        if(!a.dribble?.pending)a.charge=c.value
        return
      case 'dribble':{
        if(!a.dribble||!a.held)return 'not-dribblable'
        chooseDribble(a.dribble,c.mode,c.side,s.tick)
        a.dribble.cause=this.emit('dribble.changed','player',a.held,{mode:c.mode,side:a.dribble.side}).id
        return
      }
      case 'turn':
        a.turn=wave(a.turn+c.radians);this.emit('grip.turned','player',a.held!,{radians:a.turn});return
      case 'drop':case 'throw':
        if(c.type==='drop'&&c.hand){
          if(!a.device)return 'not-a-device'
          const id=handItem(a.device,c.hand)
          if(!id)return 'empty-hand'
          if(a.device.offhand){this.releaseOne(id);return}
        }
        if(c.type==='throw'&&deferThrow(a,c.charge,c.assist!==false,s.tick,this.current))return
        this.release(c.type==='throw'?c.charge:undefined,c.type==='throw'?c.assist!==false:false);return
      case 'panel':return this.setPanel(c.id,c.open)
      case 'order':return this.order(c.id,c.partner)
      case 'parcel':return this.receive(c.op)
      case 'equip':return this.equip(c.id,c.hand,c.partner)
      case 'swap':return this.swap()
      case 'aim':{
        const d=a.device!
        if(!c.raised)this.stopDevice('lowered')
        d.raised=c.raised
        this.emit('device.aimed','player',d.id,{raised:c.raised})
        return
      }
      case 'zoom':{
        const id=a.device!.id
        editable(s,id).zoom=c.value
        this.emit('camera.zoomed','player',id,{zoom:c.value})
        return
      }
      case 'activate':{
        const d=a.device!,request=actionTarget(this.defs,s,c.hand)
        if('error' in request)return request.error
        const {id,hand}=request
        d.pending={at:s.tick,id,cause:this.emit('device.triggered','player',id,{kind:d.kind,hand}).id}
        return
      }
      case 'reload':{
        const ids=refillOrder(s,c.hand)
        if(!ids)return 'empty-hand'
        if(!ids.length)return 'already-full'
        this.startFeed(ids[0],ids[1])
        return
      }
      case 'talk':return this.society.talk(c.id,id=>this.apply({type:'action',id}),c.choice)
      case 'grab':return this.grab(c.id)
      case 'rhythm':return this.rhythm.command(c,s.tick)
      case 'use':{
        if(a.seated)return this.stand()
        if(a.riding)return this.off()
        if(this.parcelPrompt())return this.receive('collect')
        if(s.social?.reply?.kind==='offer'||s.social?.reply?.story||s.social?.reply?.aside?.step==='reply')return this.apply({type:'talk',id:s.social.reply.id})
        const hand=this.society.errands.target()??this.society.errands.greeting()
        if(hand)return this.apply({type:'talk',id:hand.id})
        if(a.held){
          const load=this.loadingFocus()
          if(load)return this.startLoading(load.host.id,load.board)
          if(loadTarget(this,undefined,true))return 'load-obstructed'
          this.release();return
        }
        if(liftBins(s,p))return
        if(this.rhythm.open(this)){a.motion=rest();return}
        const target=this.focusCandidate()
        if(target?.ride&&s.vehicles[target.id].fall)return this.rightBike(target.id,false)
        const plan=target?.ride?this.planBoarding(target.id,p):undefined
        const e=typeof plan==='string'?undefined:target
        const slot=this.pickSeat(p)
        if(slot&&this.chooseSeat(e,slot.seat))return this.begin(slot.t)
        const reserved=e?.ride&&s.vehicles[e.id]?.service
        if(reserved&&(reserved.hail||reserved.pickup===reserved.stop))return 'use-passenger-side'
        if(!e){
          const panel=this.panelFocus()
          if(panel)return this.setPanel(panel.id,panel.open)
          const resident=this.society.touch()
          if(resident)return this.apply({type:'talk',id:resident})
          const shuttle=this.hailable()
          if(shuttle)return this.summon(shuttle,'hail')
          return typeof plan==='string'?plan:'nothing-in-reach'
        }
        return e.ride?this.mount(e.id,plan):this.grab(e.id)
      }
      case 'visit':{
        // A shared position is a proposed landing, never a trusted pose.
        // Check the same footprint, solid support and cargo as named travel.
        if(!this.containsPin(c.p))return 'outside-map'
        return this.travel({p:[...c.p],yaw:wave(c.yaw),pitch:clamp(c.pitch??0,-1.25,1.12)},'shared.position',fromAction)
      }
      case 'travel':case 'back':case 'recover':{
        const point=c.type==='travel'?this.defs.get(c.id):null
        const loc=c.type==='recover'?s.lastSafe:c.type==='back'?a.returnPoint:point?.anchor?.travel?this.landing(point):null
        if(!loc)return 'not-a-destination'
        const arrival=point?.id&&point.id===this.floorTransfer?.id?this.causes.navigation:undefined
        const error=this.travel(loc,point?.id??c.type,fromAction)
        if(!error&&arrival)this.emit('navigation.arrived','player',point!.id,undefined,arrival)
        return error
      }
      case 'right':return this.rightBike(c.id,false)
      case 'load':return this.startLoading(c.id,false)
      case 'ride':return a.held?this.startLoading(c.id,true):s.vehicles[c.id]?.fall?this.rightBike(c.id,true):this.mount(c.id)
      case 'dismount':return this.off()
      case 'stow':
        this.emit('equipment.stowed','player',a.helmet)
        delete a.helmet;return
      case 'summon':return this.summon(c.id,c.pickup,c.keepRoute)
      case 'toggleTow':toggleTow(s);return
      case 'unhook':
        if(!a.riding||s.collection?.owner!==a.riding||!s.collection.train.length)return 'no-trailer'
        unload(s,this.emit.bind(this))
        return
      case 'recoverRide':return this.recoverRide(c.id)
      case 'repairRide':{
        const vehicle=s.vehicles[c.id],previous=peakDamage(vehicle)
        if(previous){
          delete vehicle.damage
          this.physics.fleet.noteDamage(c.id,false)
          this.emit('vehicle.repaired',c.id,'player',{previous})
        }
        return
      }
      case 'bell':{
        const id=c.id??a.riding
        if(!id)return 'not-riding'
        if(!Object.hasOwn(s.vehicles,id))return 'not-a-vehicle'
        s.vehicles[id].lastBell=s.tick
        this.emit('vehicle.bell',id,undefined,c.id?{remote:true,at:this.position(id)}:undefined)
        return
      }
      case 'season':this.season(c.value);return
      case 'cycle':{
        const plan=this.def.sky?.cycle,cycle=s.weather.cycle
        if(!plan||!cycle)return 'no-cycle'
        selectPace(cycle,plan,s.weather.mode,c.pace)
        this.emit('cycle.changed','world',undefined,{pace:c.pace})
        return
      }
      case 'weather':
        if(s.weather.cycle)s.weather.cycle.holdWeather=true
        this.changeWeather(c.mode,c.seconds);return
      case 'track':
        if(!activeMission(this,s,c.id))return 'inactive-mission'
        this.trackMission(c.id,'selected');return
      case 'untrack':this.trackMission(undefined,'dismissed');return
      case 'pin':
        if(!this.containsPin(c.p))return 'outside-map'
        this.trackMission(undefined,'pin')
        delete a.arrivalAim
        s.pin=[...c.p];a.destination='navigation.pin'
        this.causes.navigation=this.emit('navigation.marked','player',a.destination,{p:s.pin}).id;return
      case 'time':
        if(s.weather.cycle)s.weather.cycle.holdTime=true
        s.hour=c.hour%24;this.emit('time.changed','world',undefined,{hour:s.hour});return
      case 'serve':{
        const game=this.challenge
        if(!game?.item||game.zone&&!this.inside(game.zone))return 'not-playing'
        if(s.returnAt&&s.tick<s.returnAt)return 'return-pending'
        return this.supply(game.item)
      }
      case 'portrait':return editPortrait(this,c.id,c.appearance,(...args)=>this.emit(...args),c.replace)
      case 'appearance':{
        if((c.mask!==undefined||c.maskStyle!==undefined)&&(c.model??s.appearance?.model??'human')!=='human')return 'mask-unavailable'
        if((c.bottom!==undefined||c.shoes!==undefined||c.headwear!==undefined||c.headColor!==undefined||c.pinSide!==undefined)&&(c.model??s.appearance?.model??'human')!=='human')return 'garment-unavailable'
        const hat=c.headwear??s.appearance?.headwear
        if(c.pinSide!==undefined&&!hairPin(hat)||c.headColor!==undefined&&(!hat||hat==='auto'||hat==='none'))return 'garment-unavailable'
        s.appearance=wearing(s.appearance,c)
        wearPlayerKit(s)
        if(!s.appearance.reel)this.detach('stowed')
        this.emit('appearance.changed','player',undefined,{...s.appearance})
        return
      }
      case 'football':return this.football.command(c)
      case 'badminton':{
        if(c.op==='end'){this.endMatch('cancelled');return}
        const invite=s.badminton?.phase==='invite'?s.badminton:undefined
        const venue=c.id?this.defs.get(c.id):invite?this.defs.get(invite.venue):homeCourt(this.courts,a.p)
        if(!venue?.court)return 'unknown-court'
        const center=venue.court.center
        if(c.op==='invite'){
          const seat=this.singlesSeat
          if(!seat||this.courtPartner?.id!==venue.id)return 'singles-too-far'
          const cause=this.emit('badminton.invited','player',venue.id,{partner:venue.court.partner!.id}).id
          const b=createBadminton(center,s.tick)
          b.phase='invite';b.ready=false;b.message='约球';b.opponent.p=[...seat.p]
          delete s.benchReturn
          s.badminton={...b,venue:venue.id,cause}
          return
        }
        // Invitations are physical encounters. Keep the two actors, their
        // return point and the camera in the same hall. Direct starts from
        // packs on other courts retain their explicit drill placement.
        const previous=s.badminton,seat=this.singlesSeat
        if(seat&&previous?.venue===venue.id&&venue.id===this.singlesHost?.id&&
          (previous.phase==='invite'||previous.phase==='finished')){
          const rematch=previous.phase==='finished'
          const cause=this.emit('badminton.started','player',venue.id,{level:c.level??'friendly'},previous.cause).id
          const start=createBadminton(center,s.tick,c.level)
          start.phase='entering';start.ready=false;start.message=''
          start.opponent.p=[...previous.opponent.p]
          start.entry={lane:a.p[2]<center[2]?-1:1,...rematch&&{rematch:[...previous.opponent.p] as Vec}}
          s.badminton={...start,venue:venue.id,cause}
          return
        }
        const inside=homeCourt(this.courts,a.p,true)
        const outside=inside&&venue.tags?.includes('sport.singles')?a.returnPoint:null
        const error=this.travel(badmintonStart(center),venue.id)
        if(error)return error
        // A rematch or move to the next mat must not erase the way out.
        if(outside)a.returnPoint=outside
        const cause=this.emit('badminton.started','player',venue.id,{level:c.level??'friendly'},invite?.cause).id
        delete s.benchReturn
        s.badminton={...createBadminton(center,s.tick,c.level),venue:venue.id,cause}
        return
      }
      case 'swing':{
        const b=s.badminton
        if(!b){
          if(!a.racket)return 'not-playing'
          if(!freeSwing(a,s.tick,c.shot,c.aim))return 'racket-busy'
          a.racket.cause=this.emit('racket.swung','player',a.racket.id,{shot:c.shot,aim:c.aim??0}).id
          return
        }
        if(!swingBadminton(b,a,s.tick,c.shot,c.aim))return 'racket-busy'
        b.cause=this.current??b.cause
        return
      }
      case 'action':{
        if(!action)return 'unknown-action'
        if(action.story)return this.society.stories.open(action.id,id=>this.apply({type:'travel',id},true),
          (p,yaw)=>this.apply({type:'visit',p,yaw,pitch:-.08},true))
        if(action.errand)return this.society.errands.open(action.id,{
          travel:id=>this.apply({type:'travel',id},true),take:id=>this.grab(id),supply:id=>this.supply(id)})
        if(action.scrimmage)return this.society.meet(this.society.games.get(action.id)!,id=>this.apply({type:'travel',id},true))
        const nearbyOffer=s.social?.reply?.kind==='offer'&&this.defs.get(s.social.reply.id)?.resident?.offer===action.id
        if(action.at&&!nearbyOffer){
          const dest={...this.landing(this.defs.get(action.at)!),...action.facing}
          const error=this.travel(dest,action.at,true)
          if(error)return error
        }
        this.stopAction()
        if(action.item){
          const error=this.supply(action.item)
          if(error)return error
        }
        const cause=this.emit('activity.started',action.id,'player').id
        // Opt-in equipment is additive. Never replace a model, outfit,
        // offhand or the player's original equipment when an outing ends.
        if(action.equip?.reel&&!s.appearance?.reel){
          s.appearance=wearing(s.appearance,action.equip)
          wearPlayerKit(s)
          this.emit('appearance.changed','player',undefined,{...s.appearance},cause)
        }
        s.challenge={id:action.id,start:s.tick,count:0,stage:0,cause}
        if(action.steps||action.route||action.progress?.type==='zone.settled')this.followMission(action.id,cause)
        this.guideActivity(action)
        return
      }
      case 'cancel':if(a.loading)this.stopLoading('cancelled')
        else if(s.football||s.training)this.football.leave()
        else if(s.social?.reply)this.society.decline()
        else if(s.social?.match)this.stopAction()
        else if(a.righting)this.releaseBike(a.righting,'cancelled')
        else if(a.device&&(a.device.raised||a.device.pending||a.device.feed)){
          this.stopDevice('cancelled');this.cancelFeed('cancelled');a.device.raised=false
        }
        else if(a.tether)this.detach('cancelled')
        else if(s.challenge||s.badminton||s.social?.intro||s.social?.coaching)this.stopAction()
        else this.society.errands.cancel()
        return
      case 'mark':
        if(!this.defs.has(c.id)&&!this.seats.resolve(c.id)&&!(c.id==='navigation.pin'&&s.pin))return 'unknown-id'
        this.trackMission(undefined,'mark')
        delete a.arrivalAim
        if(a.preferred!==c.id)delete a.preferred
        a.destination=c.id;this.causes.navigation=this.emit('navigation.marked','player',c.id).id;return
      case 'unmark':
        this.trackMission(undefined,'unmark')
        if(a.destination)this.emit('navigation.cleared','player',a.destination)
        delete a.arrivalAim
        a.destination=null;delete this.causes.navigation;return
      case 'debug.pose':
        if(a.riding||a.held)return 'actor-busy'
        delete a.arrivalAim
        this.detach('relocated');delete a.flight
        a.p=c.p;a.yaw=c.yaw;a.facing=face(c.yaw);a.pitch=c.pitch??0;a.v=zero();a.motion=rest()
        this.steering=this.origin
        p.place(a.p);this.emit('debug.moved');return
      case 'debug.place':
        if(a.seated?.host===c.id||p.stored.has(c.id)||!p.mutable.includes(c.id)||this.defs.get(c.id)?.slide||a.riding===c.id||heldBy(a,c.id))return 'not-free'
        delete this.causes.items[c.id]
        if(s.vehicles[c.id]?.fall){p.balance(this.defs.get(c.id)!,'upright');delete s.vehicles[c.id].fall}
        p.warp(c.id,c.p,yawQ(c.yaw??0),c.velocity)
        if(s.vehicles[c.id]){delete s.vehicles[c.id].coast;delete s.vehicles[c.id].axles}
        if(s.vehicles[c.id])Object.assign(s.vehicles[c.id],{yaw:c.yaw??0,pitch:0,speed:0,steer:0,roll:0,steerRate:0})
        this.emit('debug.moved',c.id);return
      case 'debug.gate':
        if(!this.defs.get(c.id)?.slide)return 'not-a-gate'
        s.gates[c.id].mode=c.mode;return
    }
  }
  get objective(){return this.challenge?.steps?.[this.state.challenge!.stage]}
  /** A user mark and a mission can name the very same person. Only the
   * live receipt identifies a managed errand. Activity and story guides
   * have no personal navigation cause. */
  private get personalRoute(){
    const {destination}=this.actor,n=this.society.errands.book?.route
    return !!destination&&!!this.causes.navigation&&
      !(n&&n.cause===this.causes.navigation&&n.target===destination)
  }
  /** An explicitly marked entity, map pin or requested ride. Never a mission waypoint. */
  get personalDestination(){return this.personalRoute?this.actor.destination:null}
  private trackMission(id:string|undefined,reason:string,parent=this.current){
    const s=this.state,previous=s.mission,n=this.society.errands.book?.route
    if(id===previous&&(id!==undefined||!n))return
    // The legacy notebook can own an actual route even before a save
    // knows about mission tracking. It must not outlive an explicit stop.
    if((previous||n)&&s.actor.destination&&!this.personalRoute)this.errandNavigation(null,parent)
    this.society.errands.relinquish()
    if(previous){
      delete s.mission
      this.emit('navigation.untracked','player',previous,{reason:id?'replaced':reason},parent)
    }
    if(id){
      s.mission=id
      this.emit('navigation.tracked','player',id,{reason},parent)
    }
  }
  /** Called exactly once on acceptance. Never resurrect dismissed guidance
   * at a waypoint, basket transition, travel or load. */
  followMission(id:string,cause:number){
    if(!this.personalRoute)this.trackMission(id,'accepted',cause)
  }
  storyRoute(id:string,target:string,cause:number){
    if(this.state.mission!==id||this.personalRoute)return
    this.errandNavigation(target,cause)
    // Same semantics as an activity waypoint. Selecting a personal mark
    // later creates its own navigation receipt, even for the same target.
    delete this.causes.navigation
  }
  private guideActivity(action:Activity){
    if(this.state.mission!==action.id||this.personalRoute)return
    const a=this.actor,c=this.state.challenge!
    delete a.arrivalAim
    if(action.steps||action.route){
      a.destination=action.steps?.[c.stage]?.guide??action.route?.[c.stage]??null
      delete this.causes.navigation
    }
    if(action.progress?.type==='zone.settled'){
      a.destination=a.held===action.progress.subject?action.progress.target??null:action.progress.subject??null
    }
  }
  private endMatch(reason:string){
    const b=this.state.badminton
    if(!b)return
    const declined=b.phase==='invite'
    const cause=declined?b.cause:this.emit('badminton.ended','player',b.venue,
      {reason,player:b.score[0],opponent:b.score[1],rally:b.best},this.current??b.cause).id
    const seat=this.singlesSeat
    if(seat&&this.singlesHost?.id===b.venue){
      const age=this.state.tick-b.since
      const stop=b.entry&&entryMotion(b.entry,seat,b.center,age)
      this.state.benchReturn={seat:seat.slot,from:[...stop?.p??b.opponent.p],since:this.state.tick,declined,cause,
        ...stop&&{yaw:stop.yaw},...b.entry&&!b.entry.rematch&&age<liftTicks&&{rise:age}}
    }
    delete this.state.badminton
  }
  /** Use the same fixed-step gait and surface contacts as other walkers.
   * The player can be standing still while the partner crosses the hall. */
  private partnerStep(walker:{stride?:number},at:Vec,v:Vec,yaw:number,cause?:number){
    const partner=this.singlesHost?.court?.partner
    const speed=Math.hypot(v[0],v[2])
    if(!partner||speed<.075){delete walker.stride;return}
    const next=stride(walker.stride??openingStride(v,yaw),speed,v,yaw)
    walker.stride=next.phase
    if(!next.foot)return
    const point=vadd(at,right(yaw),next.foot==='left'?-.094:.094)
    const floor=this.physics.footprint(point)??this.physics.footprint(at)
    if(!floor)return
    point[1]=floor.y
    this.emit('resident.footstep',partner.id,floor.id,{at:point,surface:this.surfaceAt(floor.id,point),
      foot:next.foot,speed,longitudinal:dot(forward(yaw),v),lateral:dot(right(yaw),v)},cause)
  }
  private rally(){
    const {badminton:b,actor:a,tick}=this.state
    if(!b)return
    if(a.held&&!a.racket||a.riding||a.seated||a.transition||dist(a.p,b.center)>13){
      this.endMatch('left');return
    }
    if(b.phase==='invite'&&dist(a.p,b.opponent.p)>3.55){this.endMatch('left');return}
    if(b.entry){
      const seat=this.singlesSeat!
      const motion=entryMotion(b.entry,seat,b.center,tick-b.since)
      b.opponent.p=motion.p;b.opponent.v=mul(forward(motion.yaw),motion.speed)
      this.partnerStep(b.opponent,motion.p,b.opponent.v,motion.yaw,b.cause)
      const target=badmintonStart(b.center)
      if(!b.entry.manualLook){
        const yaw=wave(target.yaw-a.yaw)
        a.yaw=wave(a.yaw+clamp(yaw*.049,-.024,.024))
        a.pitch+=(target.pitch-a.pitch)*.038
      }
      // There is no countdown or invisible barrier. Walking off, looking
      // around or cancelling during either walk remains possible.
      const inside=b.center[0]-a.p[0]
      const lane=a.p[2]-b.center[2]
      if(!motion.ready||inside<2.06||inside>6.62||lane<.08||lane>2.51)return
      delete b.entry
      b.phase='serve';b.since=tick
      this.emit('badminton.ready','player',b.venue,{level:b.level??'friendly'},b.cause)
    }
    for(const {type,...fields} of stepBadminton(b,a,tick)){
      this.emit(type,'player',b.venue,{...fields,player:b.score[0],opponent:b.score[1],rally:b.rally},b.cause)
    }
    if(b.venue===this.singlesHost?.id&&b.phase!=='invite'&&b.phase!=='finished')
      this.partnerStep(b.opponent,b.opponent.p,b.opponent.v,Math.PI/2,b.cause)
  }
  private stopAction(reason='cancelled',cause=this.current??this.state.challenge?.cause){
    const s=this.state
    this.endMatch(reason)
    this.society.clear(reason,cause)
    if(!s.challenge)return
    if(reason==='completed'&&s.social&&this.society.neighbours.some(e=>e.resident.offer===s.challenge?.id))s.social.thanks[s.challenge.id]=s.tick
    this.emit('activity.'+reason,s.challenge.id,'player',{count:s.challenge.count,stage:s.challenge.stage},cause)
    if(!this.causes.navigation)s.actor.destination=null
    s.challenge=null;s.returnAt=0
  }
  errandNavigation(target:string|null,parent?:number){
    const a=this.actor,from=a.destination
    delete a.arrivalAim;delete a.preferred
    a.destination=target
    if(target)return this.causes.navigation=this.emit('navigation.marked','player',target,undefined,parent).id
    delete this.causes.navigation
    return this.emit('navigation.cleared','player',from??undefined,undefined,parent).id
  }
  private travel(dest:Position,id:string,fromAction=false){
    const a=this.actor,s=this.state
    if(a.riding)return 'dismount-first'
    const physics=this.physics
    physics.ensure(dest.p)
    const float=physics.waterAt(dest.p),off=a.device?.offhand
    if(!physics.canStand(dest.p,a.held??undefined,0,off?[off.id]:[])||(!physics.support(dest.p,.28,.34)&&!(float&&float.depth>=1.035)))return 'landing-blocked'
    // The hand and its cargo travel as a single assembly. If the destination
    // can't fit both, leave the entire assembly at its original location.
    if(a.held){
      const item=this.defs.get(a.held)!,p=this.carryPoint(item,dest)
      const q=item.grip?.tool==='racket'?this.racketPose(item,dest).q:a.device?devicePose(item,s,dest).q:
        item.body?.shape==='box'?yawQ(dest.yaw+a.turn):physics.q(a.held)
      const from=vadd(dest.p,[0,1.15,0])
      if(!physics.canPlaceHeld(a.held,from,p,q,off?.id))return 'cargo-blocked'
      if(off){
        const pose=devicePose(this.defs.get(off.id)!,s,dest)
        if(!physics.canPlaceHeld(off.id,from,pose.p,pose.q,a.held))return 'cargo-blocked'
        physics.warp(off.id,pose.p,pose.q);delete off.jam
      }
      physics.warp(a.held,p,q)
      if(a.racket)a.racket={id:a.held}
      delete a.reach
      if(a.dribble){
        delete a.dribble.cycle;delete a.dribble.pending
        a.dribble.next=s.tick+14;a.dribble.idle=s.tick+HZ*2
        physics.hold(a.held,true)
      }
      this.jam=0
    }
    if(this.challenge||s.badminton||s.social?.reply||s.social?.intro||s.social?.coaching)this.stopAction()
    this.football.clear('travel');delete s.footwork;delete s.footRun;delete s.training
    const from=this.view
    this.detach('travel');delete a.flight
    if(!fromAction||!this.personalRoute){
      delete this.causes.navigation
      this.society.errands.relinquish()
      a.destination=null
    }
    delete this.causes.jump
    a.returnPoint=from
    this.steering=undefined
    delete a.preferred;delete a.arrivalAim
    a.p=[...dest.p];a.yaw=dest.yaw;a.facing=face(dest.yaw);a.pitch=dest.pitch;a.v=zero();a.motion=rest()
    const layout=entityLayout(this.defs.get(id)?.tags)
    if(layout){
      s.flags[layout.key]=layout.index
      physics.applyLayouts(s.flags)
    }
    this.physics.place(a.p);this.travelled=this.emit('actor.travelled','player',id,{from,to:this.view,carrying:a.held,...off&&{other:off.id}}).id
    return
  }
  private hotspot(e:Entity){
    const s=e.ride,p=this.position(e.id)
    if(s?.cart){
      const v=this.state.vehicles[e.id]
      return vadd(p,toVehicle(delta([0,s.grip[1],s.grip[2]],s.offset),v.yaw,v.pitch,v.roll))
    }
    if(!s?.cabin)return p
    const v=this.state.vehicles[e.id]
    return interactAt(vehicleFoot(p,s,v.yaw,v.pitch,v.roll),s,v,this.actor.p)
  }
  private isNear(e:Entity){
    if(this.state.social?.loan?.item===e.id||this.society.errands.holds(e.id))return false
    const a=this.actor,p=this.hotspot(e),from=vadd(a.p,[0,1.12,0]),diff=delta(p,from)
    if(Math.abs(diff[1])>1.5)return false
    if(norm(diff)>(e.ride?2.82:2.48)){
      if(!e.ride?.cabin||plane(p,a.p)>maxCabinApproach)return false
      const v=this.state.vehicles[e.id]
      const foot=vehicleFoot(this.position(e.id),e.ride,v.yaw,v.pitch,v.roll)
      if(plane(p,a.p)>cabinApproach(e,foot,v.yaw,a.p))return false
    }
    if(!e.ride&&plane(a.p,p)>.68&&dot(forward(a.yaw),diff)<.05)return false
    // The approach sphere is wider than a flat handle. Its first contact
    // with the tool is sufficient. Continuing to the centre would reject
    // every thin object resting on the floor or on a shelf.
    if(e.grip?.tool||e.ride&&this.state.vehicles[e.id].fall){
      const hit=this.physics.cast(from,p,.035,['player'])
      return !hit||hit.id===e.id
    }
    const ignore=['player',e.id]
    if(e.ride?.basket)for(const [item,host] of this.loads)if(host===e.id)ignore.push(item)
    return !this.physics.cast(from,p,.035,ignore)
  }
  /** The prompt, Use and Agent state share one decision, including when
   * a row of handlebars is behind a bench. Explicit commands stay literal. */
  chooseSeat(e:Entity|undefined,seat?:{host:string;p:Vec}){
    if(!seat)return false
    if(!e||!e.ride&&e.id===seat.host)return true
    // An explicit invitation to board takes priority over the driver's
    // position. Unreserved parked vehicles retain the usual E/F choice.
    const service=this.state.vehicles[seat.host]?.service
    if(e.id===seat.host&&service&&(service.hail||service.pickup===service.stop))return true
    if(!e.ride||e.id===seat.host||e.id===this.actor.preferred||e.id===this.actor.arrivalAim?.id&&arrivalActive(this.actor,this.state.tick))return false
    const a=this.actor,f=forward(a.yaw)
    const score=(p:Vec)=>{
      const d=plane(p,a.p),bearing=dot(delta(p,a.p),f)/Math.max(d,.12)
      return d+1.38*(1-bearing)
    }
    return score(seat.p)<score(this.hotspot(e))
  }
  private focusCandidate(){
    const a=this.actor
    if(a.held||a.riding||a.righting||a.transition||a.seated)return
    // Looking down into the fork selects a parcel. Looking up at the
    // handlebars still boards the bike. Balls keep their separate lift.
    if(this.loads.size&&a.pitch<-.36){
      const load=this.basketFocus()
      if(load?.body?.shape==='box')return load
    }
    const candidates=[...this.grabs,...this.physics.fleet.near(a.p,this.fleetReach)].filter(e=>!this.loads.has(e.id)&&this.isNear(e))
    if(candidates.length<2)return candidates[0]
    // Mark and Use may share one input frame. The arrival event is due
    // after movement, so preview the same test without consuming the mark.
    const pending=this.stepping&&a.destination&&this.causes.navigation&&candidates.find(e=>e.ride&&e.id===a.destination)
    const intent=pending&&this.space.arrived(pending.id)?{...a,preferred:pending.id}:a
    return focusTarget(intent,this.eye,this.state.tick,candidates.map(e=>{
      const body=this.position(e.id),s=e.ride,v=this.state.vehicles[e.id]
      const seat=s&&!s.cabin&&!s.cart?vadd(vehicleFoot(body,s,v.yaw,v.pitch,v.roll),toVehicle(s.seat,v.yaw,v.pitch,v.roll)):undefined
      return {e,at:s?.cabin||s?.cart?this.hotspot(e):body,body,seat}
    }))
  }
  focus(){
    const e=this.focusCandidate()
    // Don't offer a blocked boarding or substitute the bike behind it.
    if(e?.ride&&this.state.vehicles[e.id].fall)return e
    if(e?.ride&&!this.boardingHint.available(this.physics,this.state,this.doors,e.id,()=>typeof this.boarding(e.id)!=='string'))return
    return e
  }
  loadingFocus(){return this.actor.loading?undefined:loadTarget(this)}
  private startLoading(id:string,board:boolean){
    const a=this.actor,item=a.held
    if(!item||!loadTarget(this,id))return 'cargo-blocked'
    const cause=this.emit('cargo.loading',id,item,{board}).id
    a.loading={host:id,item,at:this.state.tick,board,cause,phase:'lift'}
    if(a.dribble)a.dribble.mode='hold'
    delete a.reach
    a.charge=0
  }
  private stopLoading(reason:string){
    const f=this.actor.loading
    if(!f)return
    delete this.actor.loading
    this.emit('cargo.interrupted',f.host,f.item,{reason},f.cause)
  }
  private stepLoading(){
    const a=this.actor,f=a.loading
    if(!f)return
    if(!a.grounded||a.water?.swimming||this.state.tick-f.at>HZ*3)return this.stopLoading('out-of-reach')
    if(f.phase==='wait'){
      if(this.loads.get(f.item)!==f.host||norm(this.physics.velocity(f.item))>.32)return
      delete a.loading
      if(f.board){
        this.current=f.cause
        const error=this.mount(f.host)
        this.current=undefined
        if(error)this.emit('cargo.interrupted',f.host,f.item,{reason:error},f.cause)
      }
      return
    }
    const guide=loadingGuide(this,this.defs.get(f.item)!)
    if(!guide||a.held!==f.item)return this.stopLoading('no-clearance')
    if(!guide.inside||a.dribble?.cycle)return
    if(f.phase==='lift')f.phase='over'
    else{
      this.release(undefined,false,f.cause)
      if(f.board){f.phase='wait';a.loading=f}
    }
  }
  private resetBaskets(){
    const baskets=this.physics.baskets
    baskets.reset(this.state.vehicles)
    baskets.observe(this.state.vehicles,this.loads)
  }
  private cargoEvents(){
    const baskets=this.physics.baskets
    if(!baskets.active&&!this.loads.size)return
    baskets.observe(this.state.vehicles,this.nextLoads)
    const report=(from:Map<string,string>,to:Map<string,string>,type:string)=>{
      for(const [item,host] of from)if(to.get(item)!==host)
        this.emit(type,host,item,{at:this.position(item),speed:this.state.vehicles[host].speed},this.causes.items[item])
    }
    report(this.loads,this.nextLoads,'basket.left')
    report(this.nextLoads,this.loads,'basket.entered')
    const old=this.loads;this.loads=this.nextLoads;this.nextLoads=old
  }
  basketContents(id:string){
    const items:string[]=[]
    for(const [item,host] of this.loads)if(host===id)items.push(item)
    return items
  }
  // Read current ownership, not a history of where a body used to rest.
  // All returned arrays are fresh and no query wakes an unloaded zone.
  cargo(id:string,vehicle?:string){
    const entity=this.defs.get(id),basket=entity?.ride?.basket
    if(basket&&!vehicle)return {kind:'basket' as const,vehicle:id,rim:[...basket.rim],
      contents:this.basketContents(id),fallen:!!this.state.vehicles[id]?.fall}
    const diameter=cargoDiameter(entity)
    if(!entity||diameter===undefined)return null
    const stored=this.physics.stored.get(id)?.carrier,host=this.loads.get(id),hand=heldBy(this.actor,id)
    const resident=this.society.errands.holds(id)
    const state=stored?'stored':hand||resident?'held':host?'loaded':'loose'
    const pair=vehicle?basketPair(this.defs.get(vehicle),entity):undefined
    return {kind:'item' as const,item:id,diameter,state,
      carrier:stored??(hand?'player':resident??host??null),
      ...(vehicle?{vehicle,fits:!!pair,loaded:host===vehicle}:{}),
      ...(pair?{rim:pair.rim}:{})}
  }
  basketFocus(id?:string){return basketPickup(this,this.loads,id)}
  storageFocus(){
    const held=this.actor.held
    if(!held)return
    const item=this.defs.get(held)!
    const hint=shelfGrip(this,item)
    if(hint)return {id:hint.slot.id,name:hint.slot.name,inside:hint.inside}
    const guide=basketGrip(this,item)
    if(guide&&!guide.withdraw)return {id:guide.host.id,name:guide.host.ride!.cabin?'车斗':'车筐',inside:guide.inside}
  }
  panelFocus(){
    let target:Entity|undefined,best=-Infinity
    for(const e of this.doors){
      const score=panelAim(this,e)
      if(score!==undefined&&score>best){target=e;best=score}
    }
    if(!target)return tailFocus(this)
    const gate=this.state.gates[target.id]
    return {id:target.id,name:target.name,open:gate.mode==='auto'?gate.fraction<.5:gate.mode!=='open'}
  }
  private setPanel(id:string,open:boolean){
    const e=this.defs.get(id)
    if(e?.ride?.basket?.tailgate){
      if(!tailFocus(this,id))return 'not-in-reach'
      const v=this.state.vehicles[id],last=v.tail
      if(!!last?.open===open)return
      const cause=this.emit('gate.requested',id,'player',{mode:open?'open':'closed'}).id
      v.tail={step:last?.step??0,open,cause:this.emit(open?'gate.opening':'gate.closing',id,id,undefined,cause).id}
      return
    }
    if(!e?.slide?.manual)return 'not-manual'
    if(panelAim(this,e)===undefined)return 'not-in-reach'
    const c=this.state.gates[id],mode=open?'open':'closed'
    if(c.mode===mode)return
    c.mode=mode;c.until=-1
    c.cause=this.emit('gate.requested',id,'player',{mode}).id
  }
  private moveTail(e:Entity,t:NonNullable<import('./protocol').Vehicle['tail']>){
    const id=e.id,p=this.physics,end=t.open?gateTicks:0
    if(t.step===end)return
    const next=t.step+(t.open?1:-1),shape=tailShape(e,next)
    const hit=p.blocked(p.p(id),shape,[id],p.q(id))
    if(hit){
      if(hit!==t.blocked)this.emit('gate.blocked',id,hit,{fraction:t.step/gateTicks},t.cause)
      t.blocked=hit
      return
    }
    delete t.blocked
    t.step=next
    p.moveTail(id,shape)
    if(t.step===end){
      this.emit(t.open?'gate.opened':'gate.closed',id,id,undefined,t.cause)
      if(!t.open)delete this.state.vehicles[id].tail
    }
  }
  private gripYaw(e:Entity){
    const span=e.body?.shape==='box'?Math.hypot(e.grip!.reach,e.body.size[0]*.5,e.body.size[2]*.5):0
    return handYaw(this.actor,span)
  }
  parcelPrompt(){
    const parcel=this.state.parcel
    return parcel&&parcelReach(this)&&parcelCompatible(this,parcel.id,parcel.partner)?parcel:undefined
  }
  private order(id:string,partner?:string){
    const s=this.state,a=s.actor
    if(s.parcel)return 'order-pending'
    if(!orderable(this.defs,id,partner))return 'not-a-tool'
    if(a.device?.feed||a.device?.pass||!a.grounded||a.water?.swimming)return 'actor-busy'
    if(!parcelCompatible(this,id,partner))return 'hands-full'
    for(const key of partner?[id,partner]:[id]){
      if(this.loads.has(key)||this.physics.stored.has(key))return 'in-device'
    }
    const site=deliverySite(this)
    if(!site)return 'no-delivery-space'
    const pair=partner?{partner}:{}
    const cause=this.emit('parcel.ordered','player',id,{...pair,at:[...site.p],height:site.height,ticks:site.arrival-site.at}).id
    s.parcel={...site,id,...pair,cause}
  }
  private receive(op:'cancel'|'collect'){
    const box=this.state.parcel
    if(!box)return 'no-parcel'
    const {id,partner,cause}=box
    if(op==='cancel'){
      delete this.state.parcel
      this.emit('parcel.cancelled','player',id,{reason:'cancelled'},cause)
      return
    }
    if(this.state.tick<box.arrival)return 'in-transit'
    if(!parcelReach(this))return 'parcel-too-far'
    if(!parcelCompatible(this,id,partner))return 'hands-full'
    const denied=actorDecision(this.state,{type:'equip',id,partner})
    if(!denied.ok)return denied.reason
    if(this.actor.device?.feed||this.actor.device?.pass)return 'device-busy'
    const error=this.equip(id,undefined,partner)
    if(error)return error
    delete this.state.parcel
    this.emit('parcel.collected','player',id,partner?{partner}:undefined,cause)
  }
  private tickDelivery(){
    const box=this.state.parcel
    if(!box)return
    const {id,partner,cause}=box
    const occupied=(key:string)=>heldBy(this.actor,key)||this.loads.has(key)||this.physics.stored.has(key)
    if(occupied(id)||partner&&occupied(partner)){
      delete this.state.parcel
      this.emit('parcel.cancelled','player',id,{reason:'occupied'},cause)
    }else if(this.state.tick===box.arrival){
      this.emit('parcel.arrived',id,'player',partner?{partner}:undefined,cause)
    }
  }
  private equip(id:string,hand?:Side,partner?:string,near=false):string|undefined{
    const a=this.actor,d=a.device,p=this.physics,item=this.defs.get(id)
    if(!item?.grip?.tool)return 'not-a-tool'
    if(d?.pass)return 'device-busy'
    if(heldBy(a,id)&&!partner){
      if(!hand||d&&sideOf(d,id)===hand)return
      return this.swap()
    }
    if(d?.offhand?.id===partner&&a.held===id&&partner)return
    if(!a.held&&!partner&&hand!=='left'){
      if(near||this.isNear(item))return this.grab(id)
      return this.supply(id)
    }
    const plan=attachment(this.defs,this.state,p,id,hand,partner)
    if('error' in plan)return plan.error
    for(const move of plan.moves){
      if(!near)p.warp(move.id,move.p,move.q)
      if(move.id===plan.first){
        this.gripOn(plan.first)
        if(plan.side==='left')a.device!.side=plan.side
      }else{
        a.device!.offhand={id:move.id}
        p.hold(move.id,true);delete this.causes.items[move.id]
        const cause=this.emit('grip.taken','player',move.id).id
        this.emit('grip.paired','player',plan.first,{partner:move.id,hand:plan.side},cause)
      }
      if(!near)this.emit('item.served',move.id,'player')
    }
    return
  }
  private swap(){
    const a=this.actor,d=a.device
    if(!d||d.offhand||!freeGrip(this.defs.get(d.id)!))return 'support-required'
    if(a.reach||d.pending||d.feed||d.pass)return 'device-busy'
    const side=opposite(d.side??'right')
    const pose=devicePose(this.defs.get(d.id)!,this.state,a,side)
    if(!this.physics.canPlaceHeld(d.id,this.position(d.id),pose.p,pose.q))return 'no-clearance'
    const from=d.side??'right'
    d.pass={at:this.state.tick,from,cause:this.emit('grip.passing','player',d.id,{from,hand:side,ticks:passTicks}).id}
    return
  }
  private startFeed(id:string,after?:string,cause=this.current){
    const s=this.state,d=s.actor.device!,e=this.defs.get(id)!
    const returned=Array.from({length:reading(s,id).spent!},(_,i)=>roundId(id,i))
    const request=this.emit('toy.reloading','player',id,{hand:sideOf(d,id),ticks:feedOf(e).ticks,returned},cause)
    d.feed={id,at:s.tick,cause:request.id,...after&&{after}}
  }
  private advanceFeed(){
    const s=this.state,d=s.actor.device!,p=this.physics
    const f=d.feed!,id=f.id,e=this.defs.get(id)!,m=exchange(e,s)!
    if(m.age===Math.ceil(.32*m.ticks))this.emit('toy.ejected','player',id,{hand:m.side},f.cause)
    if(m.age===Math.ceil(.61*m.ticks))this.emit('toy.seating','player',id,{hand:m.side},f.cause)
    // Returning a round to the cassette and disabling its loose collider
    // are the same transition, exactly at the latch, even across a save.
    if(m.age===m.seat){
      const u=editable(s,id),returned=Array.from({length:u.spent!},(_,i)=>roundId(id,i))
      for(const key of returned){
        if(s.actor.destination===key){s.actor.destination=null;delete this.causes.navigation}
        delete this.causes.items[key];delete this.impacts[key]
      }
      u.spent=0;u.reload=s.tick
      p.loadRounds(e)
      this.emit('toy.reloaded','player',id,{remaining:capacity(e),returned},f.cause)
    }
    p.moveRounds(e,indexOfRound(s,e),m.offset)
    if(m.age>=m.ticks){
      delete d.feed
      if(f.after&&reading(s,f.after).spent)this.startFeed(f.after,undefined,f.cause)
    }
  }
  private cancelFeed(reason:string){
    const d=this.actor.device
    if(!d?.feed)return
    const f=d.feed,e=this.defs.get(f.id)!
    this.physics.moveRounds(e,indexOfRound(this.state,e))
    this.emit('device.interrupted','player',f.id,{reason},f.cause)
    delete d.feed
  }
  private stopDevice(reason:string,by?:string){
    const d=this.actor.device
    if(!d?.pending)return
    this.emit('device.interrupted','player',d.pending.id??d.id,{reason,...by&&{by}},d.pending.cause)
    delete d.pending
  }
  // Sample the body at the press, after the hand and contacts advanced.
  private operate(){
    const s=this.state,d=s.actor.device,p=this.physics
    if(!d?.pending)return
    const e=this.defs.get(d.pending.id??d.id)!,check=readyToUse(s,p,e),hand=sideOf(d,e.id)
    const {cause,at}=d.pending
    if(!check.ready){
      // A press into cover cannot be queued to fire when the player
      // steps out again. Let an ordinary lift finish as before.
      const grip=d.offhand?.id===e.id?d.offhand:d
      if(grip.brace)this.stopDevice('obstructed')
      else if(s.tick-at>=HZ*1.5)this.stopDevice(check.reason)
      return
    }
    const stats=editable(s,e.id)
    if(d.kind==='camera'){
      const lens=optic(p,e,stats.zoom)
      const object=p.cast(p.p(e.id),lens.p,.012,['player',e.id])
      if(object){this.stopDevice('obstructed',object.id);return}
      const axis=rotateBy([0,0,-1],lens.q)
      this.emit('camera.captured','player',e.id,{at:lens.p,q:lens.q,axis,zoom:lens.zoom,fov:lens.fov,
        index:stats.uses+1,hour:s.hour},cause)
    }else if(d.kind==='prop'){
      this.emit('device.used','player',e.id,{hand,index:stats.uses+1,at:p.p(e.id)},cause)
    }else{
      const used=stats.spent??0
      if(used>=capacity(e)){this.stopDevice('empty-device');return}
      const launch=releasePoint(p,e,used)
      if(launch.blocked!==undefined){this.stopDevice('obstructed',launch.blocked);return}
      const {id,start,q,velocity,axis}=launch
      const spin=mul(rotateBy([1,0,0],q),-.168/radiusOf(e))
      stats.spent=used+1
      p.loadRounds(e,stats.spent)
      p.warp(id,start,q,velocity,spin)
      this.causes.items[id]=this.emit('toy.launched',e.id,id,{at:start,velocity,axis,hand,
        remaining:capacity(e)-stats.spent,index:stats.uses+1},cause).id
    }
    if(d.offhand)d.next=e.id===d.id?d.offhand.id:d.id
    stats.uses++;stats.last=s.tick
    delete d.pending
  }
  private gripOn(id:string){
    const a=this.actor
    delete a.preferred;delete a.arrivalAim
    this.detach('grip')
    if(this.state.social?.loan?.item===id)delete this.state.social.loan
    a.held=id;a.charge=0
    const e=this.defs.get(id)!
    a.turn=e.body?.shape==='box'?gripTwist(this.physics.q(id),this.gripYaw(e)):0
    if(e.grip?.tool==='racket'){a.racket={id};a.turn=0}
    const kind=e.grip?.tool
    if(kind==='camera'||kind==='blaster'||kind==='prop'){a.device={id,kind,lift:0,raised:false};a.turn=0}
    this.state.lastHeld=id;this.physics.hold(id,true)
    this.jam=0
    delete this.causes.items[id]
    const cause=this.emit('grip.taken','player',id).id
    if(canDribble(e))a.dribble={...createDribble(this.state.tick),cause}
    if(this.challenge)this.guideActivity(this.challenge)
  }
  private grab(id:string):string|undefined{
    const e=this.defs.get(id)
    if(!e?.grip)return 'not-portable'
    if(this.physics.stored.has(id))return 'in-device'
    if(!this.actor.device&&this.actor.held||this.actor.riding)return 'actor-busy'
    if(this.loads.has(id)?!this.basketFocus(id):!this.isNear(e))return 'not-in-reach'
    if(this.actor.device)return this.equip(id,undefined,undefined,true)
    const reach=beginReach(this.actor,e,this.position(id),this.physics.velocity(id),this.gripYaw(e))
    if(reach&&this.physics.resting(id,true))this.actor.reach=reach
    this.gripOn(id)
    return
  }
  private supply(id:string){
    if(this.actor.held===id)return
    if(this.actor.held||this.actor.riding)return 'actor-busy'
    if(this.physics.stored.has(id))return 'in-device'
    const e=this.defs.get(id)!
    const target=this.carryPoint(e)
    const hit=this.physics.cast(vadd(this.actor.p,[0,1.15,0]),target,.13,['player',id])
    if(hit)return 'no-clearance'
    const pose=e.grip?.tool==='racket'?this.racketPose(e):e.grip?.tool?devicePose(e,this.state):undefined
    if(pose&&this.physics.blocked(target,this.physics.object(id).collider(0).shape,['player',id],pose.q))return 'no-clearance'
    this.physics.warp(id,target,pose?.q);this.gripOn(id)
    this.emit('item.served',id,'player')
    return
  }
  private racketPose(e:Entity,at:Position=this.actor){
    const a=this.actor,s=this.state,active=at===a,b=active?s.badminton:undefined
    const stroke=active?b?.player??a.racket?.stroke:undefined
    const serving=b?b.phase==='serve'&&b.server==='player':!!stroke?.serve&&!stroke.done
    if(e.body?.shape!=='box')throw Error('invalid-racket-body')
    const pose=racketPose(e.body.size[1],s.tick,stroke,serving,crouchDepth(a),a.turn,!b,e.grip?.sockets?.right.p)
    return placeHandPose(pose,at.p,active?(a.facing?.yaw??at.yaw):at.yaw)
  }
  carryPoint(e:Entity,at:Position=this.actor,basket:ReturnType<typeof basketGrip>|null=at===this.actor?basketGrip(this,e):null){
    const a=this.actor,b=e.body!,round=b.shape==='ball',t=a.charge
    if(e.grip?.tool==='racket')return this.racketPose(e,at).p
    if(e.grip?.tool)return devicePose(e,this.state,at).p
    const guide=at===a&&(shelfGrip(this,e)??basket)
    if(guide)return guide.target
    const yaw=at===a?this.gripYaw(e):at.yaw
    const f=forward(yaw),r=right(yaw)
    const half=b.shape!=='box'?0:at===a&&a.held===e.id?
      gripDepth(b.size,this.physics.q(e.id),yaw,a.turn):uprightDepth(b.size,a.turn)
    const d=Math.max(e.grip!.reach,(round?.355:RADIUS+.08)+half)
    const raised=round?Math.min(1,t*2.45):0
    const low=crouchDepth(a)
    const x=round?.235-raised*.051-.025*low:0
    const y=Math.max(round?.44:.55,(round?1.07+raised*.76-(.44+.13*raised)*low:1.005-.365*low)+
      Math.sin(at.pitch)*(.5-raised*.34)*(1-.7*low))
    const immersion=at===a?a.water?.depth:this.physics.waterAt(at.p)?.depth
    const lift=clamp(((immersion??0)-.78)/.42)
    const clearance=b.shape==='ball'?b.radius+.014:.12
    // A wading player lifts a load above the waterline. Once the body
    // descends, the hands follow the chest, not the distant surface.
    // Derive this from the support point so travel checks, prediction and
    // the actual grip agree even before the next immersion event.
    const surface=lift?y+(Math.max(y,Math.min(swimDraft,immersion!)+clearance)-y)*lift:y
    const tDive=clamp(((immersion??0)-swimDraft)/.54)
    const dive=tDive*tDive*(3-2*tDive)
    const chest=(round?1.18+.53*raised:1.12)+Math.sin(at.pitch)*(.168-.08*raised)
    const height=surface+(chest-surface)*dive
    const reach=round?Math.max(.38,d-raised*.076)+.056*dive+.03*low:d+.035*low
    return vadd(vadd(vadd(at.p,[0,height,0]),r,x*(1-.48*dive)),f,reach)
  }
  shot(charge=this.actor.charge,assist=true){
    const a=this.actor
    if(!a.held)return null
    return trajectory(this.defs.get(a.held)!,this.rings,this.position(a.held),a.yaw,a.pitch,charge,assist)
  }
  private unhand(id:string){
    const p=this.physics,v=p.velocity(id)
    if(norm(v)>2.5)p.object(id).setLinvel(xyz(mul(v,2.5/norm(v))),true)
    this.causes.items[id]=this.emit('grip.released','player',id).id
    p.hold(id,false)
  }
  private releaseOne(id:string){
    const a=this.actor,d=a.device!,off=d.offhand!
    if(d.feed?.id===id)this.cancelFeed('dropped')
    else if(d.feed?.after===id)delete d.feed.after
    if(d.pending&&(d.pending.id??d.id)===id)this.stopDevice('dropped')
    if(id===d.id){
      d.side=opposite(d.side??'right')
      d.id=a.held=off.id;this.state.lastHeld=off.id
      this.jam=off.jam??0;delete a.reach
      if(off.brace)d.brace=off.brace
      else delete d.brace
    }
    delete d.offhand;delete d.next
    this.unhand(id)
  }
  private release(charge?:number,assist=false,cause=this.current){
    const a=this.actor,id=a.held!,p=this.physics,o=p.object(id)
    const shot=charge===undefined?null:this.shot(charge,assist)
    if(shot){
      o.setLinvel(xyz(shot.velocity),true);o.setAngvel(xyz(mul(right(a.yaw),-6.2)),true)
      this.causes.items[id]=this.emit('grip.thrown',id,shot.target,{at:[...p.p(id)],velocity:shot.velocity,charge,assist},cause).id
      a.lastThrow=this.state.tick
      const game=this.challenge
      if(game?.returnAfter&&game.item===id)this.state.returnAt=this.state.tick+Math.ceil(HZ*game.returnAfter)
    }else {
      const v=p.velocity(id)
      if(!isLoose(a.dribble)&&norm(v)>2.5)o.setLinvel(xyz(mul(v,2.5/norm(v))),true)
      this.causes.items[id]=this.emit('grip.released','player',id).id
    }
    delete a.loading
    p.hold(id,false);a.held=null;a.charge=0;a.turn=0;this.jam=0
    if(a.device){
      this.stopDevice('dropped');this.cancelFeed('dropped')
      if(a.device.offhand)this.unhand(a.device.offhand.id)
      delete a.device
    }
    if(a.racket){delete a.racket;this.endMatch('dropped')}
    delete a.reach
    delete a.dribble
  }
  private pull(id:string,step:Vec,heading:number){
    const e=this.defs.get(id)!,o=this.physics.object(id),b=e.body!
    const basket=this.actor.loading?loadingGuide(this,e):basketGrip(this,e)
    const racket=e.grip?.tool==='racket'?this.racketPose(e):undefined
    const tool=racket??(this.actor.device?advanceDevicePose(e,this.state,this.physics,step):undefined)
    const hand=tool?.p??this.carryPoint(e,this.actor,basket??null)
    const carry=tool||basket||b.shape!=='box'?hand:parcelLift(this,e,hand)
    // Approaching an open storage bay is a deliberate carry. Leave room
    // for the existing shelf guide to place the ball through the aperture.
    const action=this.actor.dribble&&stepDribble(this.physics,e,this.actor,this.state.tick,step,this.gripYaw(e),
      carry,wave(this.gripYaw(e)-heading)*HZ,!!basket||this.doors.some(door=>door.slide?.pocket&&this.state.gates[door.id].fraction>.05&&
        plane(this.actor.p,door.p)<1.36&&panelAim(this,door)!==undefined))
    if(action?.event){
      const d=this.actor.dribble!,c=d.cycle!
      this.emit(action.event,'player',id,{side:c.side,phase:c.phase,speed:norm(this.physics.velocity(id)),
        at:this.position(id)},d.cause)
    }
    if(action?.free)return
    if(action?.lost){
      const cause=this.actor.dribble?.cause
      this.release()
      this.emit('grip.lost','player',id,{reason:action.lost},cause)
      return
    }
    if(action?.shot){
      this.release(action.shot.charge,action.shot.assist,action.shot.cause)
      return
    }
    const point=this.position(id),goal=action?.target??carry
    const target=this.actor.reach?reachTarget(this.actor,point,goal,norm(step)*HZ,this.gripYaw(e)):goal
    const diff=delta(target,point),d=target===goal?norm(diff):dist(goal,point)
    // Damping is relative to the moving wrist. Use the collision-resolved
    // step, including the body's actual angular advance. Instant look and
    // charge commands move a target but cannot inject an impulse.
    const a=this.actor,arm=delta(target,a.p)
    const maxRate=b.shape==='box'?turnSpeed(b.size):Infinity
    const yaw=this.gripYaw(e)
    const rate=clamp(wave(yaw-heading)*HZ,-maxRate,maxRate)
    const wrist=mul(step,HZ)
    const rise=Math.max(Math.abs(a.v[1]),Math.hypot(wrist[0],wrist[2]))
    wrist[1]=clamp(wrist[1],-rise,rise)
    wrist[0]+=arm[2]*rate
    wrist[2]-=arm[0]*rate
    // A capped damped spring. Obstacles can oppose the grip. A long object
    // cannot be rotated through a doorway by teleporting its endpoints.
    const v=delta(vec(o.linvel()),wrist),spring=delta(mul(diff,gripStiffness),mul(v,gripDamping))
    const stroke=racket&&(this.state.badminton?.player??a.racket?.stroke)
    const striking=!!stroke&&this.state.tick-stroke.at<=17
    // During the snap the racket can traverse its own width in a few
    // ticks. Use a one-step velocity target, still capped by the same
    // force budget. Rapier, not the hand, determines the final pose.
    const force=striking?mul(delta(mul(diff,HZ),vec(o.linvel())),o.mass()):mul(spring,o.mass()*DT)
    const limit=(160+o.mass()*39)*DT
    o.applyImpulse(xyz(mul(force,Math.min(1,limit/(norm(force)||1)))),true)
    if(a.reach){
      // Held bodies normally have no gravity. Before the palms close the
      // supporting surface, not the grip, must carry the actual weight.
      const age=a.reach.age-a.reach.contact
      if(age<=0)o.applyImpulse({x:0,y:-o.mass()*G*DT,z:0},true)
      if(a.reach.roll&&b.shape==='ball'&&age<=6){
        const v=o.linvel(),spin=clamp(1-age/6)/b.radius
        o.setAngvel({x:v.z*spin,y:0,z:-v.x*spin},true)
      }
    }
    if(tool){
      const lift=a.reach?a.reach.age-a.reach.contact:Infinity
      if(lift>3)o.setAngvel(xyz(angularDrive(this.physics.q(id),tool.q,striking?57:12,striking?HZ:a.device?32:19)),true)
    }else if(b.shape==='box'&&basket?.q){
      o.setAngvel(xyz(angularDrive(this.physics.q(id),basket.q,maxRate)),true)
    }else if(b.shape==='box'){
      const q=o.rotation(),goal=yaw+a.turn
      const {y,w}=rot(yawQ(goal))
      const dir=q.w*w+q.y*y<0?-1:1
      const error:Vec=[-w*q.x-y*q.z,y*q.w-w*q.y,-w*q.z+y*q.x]
      const desired=mul(error,dir*23)
      o.setAngvel(xyz(mul(desired,Math.min(1,turnSpeed(b.size)/(norm(desired)||1)))),true)
    }
    const off=a.device?.offhand,second=off?.id===id
    const jam=d>.54&&(!a.reach||a.reach.age>a.reach.contact+13)?(second?off.jam??0:this.jam)+1:0
    if(second)off.jam=jam
    else this.jam=jam
    if(jam===20)this.emit('grip.obstructed','player',id)
    if(d>2.6||jam>HZ&&d>1.08){
      if(off)this.releaseOne(id)
      else this.release()
      this.emit('grip.lost','player',id)
    }
  }
  private passengerHeight(){
    const a=this.actor,t=a.transition
    const seat=a.seated??(t&&seated(t)?this.seats.resolve(t.id):null)
    const id=a.riding??(t&&!seated(t)?t.host:null)
    const pose=t?transferSample(t):null
    if(id&&this.defs.get(id)?.ride?.cart){
      const seated=this.state.vehicles[id].cartSeat
      return seated?HEIGHT+(this.defs.get(id)!.ride!.basket!.floor[1]+1-HEIGHT)*(pose?.dock??1):HEIGHT
    }
    const top=seat?seat.height+.95:id?this.defs.get(id)!.ride!.seat[1]+.985:HEIGHT
    if(!pose)return id||seat?top:actorHeight(a)
    const raised=id?clamp(1-Math.abs(pose.gear-.61)/.19)*.225:0
    return HEIGHT+(top-HEIGHT)*pose.dock+raised
  }
  private begin(t:Transition):undefined{
    this.detach('transfer')
    const a=this.actor
    delete a.stance;delete a.arrivalAim
    a.transition=t;a.motion=rest();a.v=zero();a.grounded=true
    // mountStart has already checked the vertical correction against the
    // exact ground and swept the full body. Start the first stride there,
    // not a few centimetres below the pavement with the shins embedded.
    if(t.kind==='mount'&&a.p[0]===t.walk[0]&&a.p[2]===t.walk[2]&&t.walk[1]>a.p[1]&&t.walk[1]-a.p[1]<.06){
      a.p=[...t.walk];this.physics.follow(a.p)
    }
    this.physics.setRiding(true,this.passengerHeight())
    if(seated(t))this.physics.reserve(t.host,true)
    t.cause=this.emit('transfer.started','player',t.id,{kind:t.kind,side:t.side,duration:t.duration}).id
  }
  private animateTransfer(t:Transition){
    const a=this.actor,p=this.physics
    const rolling=t.rolling!==undefined
    if(rolling)this.drive(t.host,t)
    const index=Math.max(0,t.index+(t.reversing?-1:1))
    const pose=transferSample({...t,index})
    if(!seated(t)&&!rolling){
      const vehicle=this.state.vehicles[t.host]
      vehicle.support=approach(vehicle.support,1,5*DT)
      vehicle.steer=approach(vehicle.steer,0,1.63*DT)
      vehicle.steerRate=0
    }
    const exiting=t.reversing===entering(t)
    const above=!seated(t)&&!t.reversing&&pose.gear>.27&&pose.gear<.88?helmetClearance(p,t.via,t.dock,t.host):null
    const ride=seated(t)?undefined:this.defs.get(t.host)!.ride!
    const stepping=ride&&!rolling&&!t.cabin&&!t.cart
    const height=!ride?0:stepping?boardingSole(ride,this.state.vehicles[t.host],t.side):t.inCart?seatedSole(ride):ride.foot[1]
    const sole=height*pose.dock
    const aisle=seated(t)&&sideLanding(t),step=aisle?transferSample(t).stage:0
    const solid=aisle||t.passenger&&!pose.stage||t.cart&&!(t.inCart&&pose.stage>0)?undefined:t.host
    const obstruction=above||(aisle&&(step||pose.stage)?chairPassage(p,t,step,pose.stage):
      passage(p,a.p,pose.p,solid,stepping?height*transferSample(t).dock:sole,sole)||
      (!p.canStand(pose.p,solid,sole)?'clearance':null))||
      (exiting&&(index<=0||index>=t.duration)&&!p.canStand(t.walk)?'landing':null)
    if(obstruction){
      if(t.blocked!==obstruction)this.emit('transfer.blocked','player',obstruction,{id:t.id,kind:t.kind},t.cause)
      if(rolling){
        const current=transferSample(t)
        a.p=current.p
        p.setRiding(true,this.passengerHeight());p.follow(a.p)
      }
      t.blocked=obstruction
      if(!t.reversing)t.reversing=true
      return
    }
    delete t.blocked
    if(t.cabin){
      const old=cabinDoor(t),open=cabinDoor({...t,index})
      if((old===0)!==(open===0)){
        const type=old===0?'vehicle.door.opening':'vehicle.door.latched'
        this.emit(type,t.host,'player',{side:t.side,kind:t.kind,at:[...t.via],opening:t.swing??1},t.cause)
      }
    }
    t.index=index;a.p=pose.p
    if(!rolling){a.yaw=pose.yaw;a.pitch=pose.pitch}
    p.setRiding(true,this.passengerHeight());p.follow(a.p)
    if(index>0&&index<t.duration)return
    a.transition=null
    if(exiting){
      if(seated(t)){
        p.reserve(t.host,false);a.seated=null
      }else{
        const v=this.state.vehicles[t.host]
        a.riding=null
        if(t.inCart)delete v.cartSeat
        if(rolling){
          // Tangential momentum survives separation. The walk controller
          // deals with friction on the next tick, including reverse travel.
          const floor=p.support(t.walk,.02,.038)
          a.grounded=!!floor
          const free=v.axles?.air===3
          a.v=mul(forward(v.yaw),v.speed*(free?1:Math.cos(v.pitch)))
          if(!a.grounded)a.v[1]=free?(v.axles!.front+v.axles!.rear)/2:v.speed*Math.sin(v.pitch)
          if(t.inCart){
            // Standing up is not a jump. Never convert the height of a
            // seat or a moving front gate into extra vertical velocity.
            a.v[1]=Math.min(a.v[1],0)
          }else if(!t.cabin&&!this.defs.get(t.host)?.ride?.deck&&!personalHelmet(this.state.appearance))a.helmet=t.host
          else delete a.helmet
        }else{
          if(!t.reversing&&!t.cart)delete a.helmet
          v.speed=0;v.steer=0;v.steerRate=0;if(!t.cabin&&!t.cart)v.roll=0
        }
      }
      p.setRiding(false)
      a.p=[...t.walk];p.place(a.p);a.motion=rest()
      if(!rolling)a.yaw=t.reversing?t.initialYaw:t.yaw
      // Leave a trike looking out of the opening, as in the final pose.
      if(!t.reversing&&t.kind==='dismount'&&this.defs.get(t.host)?.ride?.cabin?.trike){
        a.yaw=wave(t.yaw-t.side*Math.PI/2)
        a.facing=face(a.yaw)
      }
    }else if(seated(t)){
      const info=this.seats.resolve(t.id)!
      a.seated={slot:t.id,host:t.host,yaw:t.yaw,height:info.height,depth:info.depth}
      a.pitch=-.065
    }else{
      a.riding=t.host
      if(!t.reversing)this.steering=undefined
      if(this.state.vehicles[t.host].service)borrowWheel(this,t.host)
      this.state.vehicles[t.host].lastUsed=this.state.tick
      if(!rolling)a.pitch=t.cabin?-.248:-.105
      if(!t.reversing&&!t.cart)delete a.helmet
      this.state.vehicles[t.host].side=t.side
    }
    if(t.reversing){
      this.emit('transfer.cancelled','player',t.id,{kind:t.kind},t.cause)
      return
    }
    if(a.destination===t.host||a.destination===t.id){
      a.destination=null;delete this.causes.navigation
    }
    if(t.kind==='mount'&&!a.destination&&this.challenge)this.guideActivity(this.challenge)
    if(t.kind==='mount')this.emit('vehicle.mounted','player',t.host,{side:t.side},t.cause)
    else if(t.kind==='dismount'){
      const v=this.state.vehicles[t.host],data={odometer:v.odometer,side:t.side}
      v.side=t.side
      const cause=this.emit('vehicle.dismounted','player',t.host,{...data,speed:v.speed,airborne:!a.grounded,vertical:a.v[1]},t.cause).id
      if(!a.grounded)this.causes.jump=cause
      if(v.speed!==0||v.axles?.air===3)v.coast={cause}
      else{
        delete v.axles;delete v.engine
        this.emit('vehicle.parked',t.host,'player',data,cause)
      }
    }
    else{
      const cause=this.emit(t.kind==='sit'?'seat.occupied':'seat.vacated','player',t.id,{host:t.host},t.cause)
      if(t.passenger&&t.kind==='sit'){
        const next=boardService(this,t.host)
        if(next)this.emit('shuttle.boarding',t.host,'player',{next},cause.id)
      }
    }
  }
  private rightBike(id:string,ride:boolean){
    const e=this.defs.get(id),p=this.physics,a=this.actor,v=this.state.vehicles[id]
    if(!e?.ride||!v)return 'not-a-vehicle'
    if(!a.grounded)return 'not-grounded'
    if(!this.isNear(e))return 'not-in-reach'
    const r=planRighting(p,e,v,a,ride)
    if(typeof r==='string')return r
    if(v.fall?.phase==='loose'){
      p.balance(e,'down',v.steer)
      v.fall.phase='down'
    }
    this.detach('righting')
    a.righting=r;a.motion=rest();a.v=zero()
    delete a.arrivalAim;delete a.preferred;delete a.stance
    p.resizeActor(a.p,HEIGHT)
    r.cause=this.emit('vehicle.righting','player',id,{side:r.side,duration:liftDuration(r),ride}).id
  }
  private releaseBike(r:LiftBike,reason:string){
    const a=this.actor,e=this.defs.get(r.id)!,v=this.state.vehicles[r.id]
    delete a.righting;a.v=zero();a.motion=rest()
    const cause=this.emit('vehicle.released','player',r.id,{side:r.side,reason},r.cause).id
    if(v.fall?.phase==='down'&&Math.abs(v.roll-r.roll)>.0001){
      if(Math.abs(v.roll)<.025){
        this.finishLift(r)
        return
      }
      // Let go at the actual angle. The tape does not run backwards.
      this.physics.balance(e,'loose',v.steer)
      v.fall={phase:'loose',cause,since:this.state.tick,quiet:0}
    }
  }
  private finishLift(r:LiftBike){
    const p=this.physics,a=this.actor,e=this.defs.get(r.id)!,v=this.state.vehicles[r.id]
    const point=vehicleBody(r.end,e.ride!,r.yaw,r.slope)
    p.balance(e,'upright')
    p.warp(r.id,point,vehicleQ(r.yaw,r.slope))
    v.pitch=r.slope;v.roll=0;v.support=1;v.side=r.side;v.speed=0
    delete v.fall;delete a.righting
    a.preferred=r.id;a.motion=rest();a.v=zero()
    this.emit('vehicle.righted','player',r.id,{at:point,side:r.side},r.cause)
  }
  private advanceLift(r:LiftBike){
    const a=this.actor,p=this.physics,e=this.defs.get(r.id)!,v=this.state.vehicles[r.id]
    if(v.fall?.phase!=='down'){this.releaseBike(r,'contact');return zero()}
    r.index++
    const sample=rightingSample(p,e,r)
    const {yaw,gaze,roll,pitch,progress,centre,q,at,hull}=sample
    const foot=p.support(at,.285,.29)
    const goal:Vec=[at[0],foot?foot.y+.014:at[1],at[2]]
    const host=progress>0?r.id:undefined
    if(!foot||!p.canStand(goal,host)||Math.abs(goal[1]-a.p[1])>.241||
       !!p.traceWalk(a.p,goal,host?['player',host]:['player'])||
       progress>0&&p.blocked(centre,hull,[r.id,'player'],q)){
      this.releaseBike(r,'blocked')
      return zero()
    }
    const move=delta(goal,a.p)
    a.p=goal;a.yaw=yaw;a.pitch=gaze;a.facing=face(yaw);a.v=mul(move,HZ)
    p.follow(goal)
    if(progress>0){
      v.pitch=pitch;v.roll=roll
      const o=p.object(r.id)
      p.watchChassis(r.id)
      o.setNextKinematicTranslation(xyz(centre));o.setNextKinematicRotation(rot(q))
    }
    if(r.index>=liftDuration(r)){
      this.finishLift(r)
      if(r.ride){
        const result=this.mount(r.id)
        if(result)this.emit('vehicle.released','player',r.id,{side:r.side,reason:result},r.cause)
      }
    }
    return move
  }
  boarding(id:string){return this.planBoarding(id,this.resident)}
  private planBoarding(id:string,space:TransferSpace,preview=false):Transition|string{
    const e=this.defs.get(id),s=this.state,a=this.actor
    if(!e?.ride||e.body?.shape!=='box')return 'not-a-vehicle'
    if(a.held&&!preview||a.riding||a.seated||a.transition||a.righting)return 'actor-busy'
    if(!a.grounded)return 'not-grounded'
    if(!this.isNear(e))return 'not-in-reach'
    const v=s.vehicles[id],foot=vehicleFoot(this.position(id),e.ride,v.yaw,v.pitch,v.roll)
    if(v.service&&journey(id,v.service).moving)return 'boarding-blocked'
    if(v.fall)return 'needs-righting'
    if(this.riderHit(e,foot,v.yaw)||this.noRide(e,foot,v.yaw))return 'boarding-blocked'
    if(e.ride.cart)return cartTransfer(space,a,e,v,foot,this.current)??'boarding-blocked'
    if(e.ride.cabin)return cabinTransfer(space,a,e,v,foot,false,v.side,this.current)??'boarding-blocked'
    return planTransfer(space,a,'mount',id,id,foot,v.yaw,v.side,this.current,e.body.size,
      personalHelmet(this.state.appearance)?{personal:true,equipped:true}:a.helmet?{equipped:true}:{},
      side=>boardingSole(e.ride!,v,side))??'boarding-blocked'
  }
  private mount(id:string,t=this.planBoarding(id,this.physics)){
    if(typeof t==='string')return t
    const v=this.state.vehicles[id]
    if(v.coast){
      this.emit('vehicle.caught','player',id,{speed:v.speed},v.coast.cause)
      delete v.coast;delete v.axles
      v.speed=0;if(!t.cabin&&!t.cart)v.roll=0;v.steerRate=0
      const spec=this.defs.get(id)!.ride!
      this.physics.warp(id,vehicleBody(chassisCenter(t.dock,spec,v),spec,v.yaw,v.pitch,v.roll),vehicleQ(v.yaw,v.pitch,v.roll))
    }
    delete this.actor.preferred
    this.begin(t)
  }
  private off(){
    const a=this.actor,id=a.riding
    if(!id)return 'not-riding'
    const v=this.state.vehicles[id]
    const side=Math.sign(a.motion.right)||v.side
    if(v.cartSeat){
      const cart=this.defs.get(id)!,foot=chassisCenter(a.p,cart.ride!,v)
      const path=departurePaths(this.physics,cart,v,tractionLoss(this.state.weather),
        (q,yaw,roll)=>this.noRide(cart,q,yaw,roll))
      const t=cartSeatTransfer(this.physics,a,cart,v,foot,true,this.current,path,side)
      if(!t)return 'cart-exit'
      v.cartSeat=sittingInCart()
      return this.begin(t)
    }
    if(this.defs.get(id)!.ride!.cart){
      // The operator is already standing in real walking space. Let go
      // in place; only the unoccupied frame keeps its rolling momentum.
      if(!this.physics.canStand(a.p))return 'no-dismount-space'
      a.riding=null;a.motion=rest()
      this.physics.setRiding(false);this.physics.place(a.p)
      const data={odometer:v.odometer,side:v.side}
      const cause=this.emit('vehicle.dismounted','player',id,{...data,speed:v.speed,airborne:false,vertical:a.v[1]}).id
      if(v.speed||v.axles?.air===3)v.coast={cause}
      else{
        delete v.axles;v.steer=0;v.steerRate=0;v.support=1
        this.emit('vehicle.parked',id,'player',data,cause)
      }
      return
    }
    const paths=departurePaths(this.physics,this.defs.get(id)!,v,tractionLoss(this.state.weather),
      (q,yaw,roll)=>this.noRide(this.defs.get(id)!,q,yaw,roll))
    const e=this.defs.get(id)!,spec=e.ride!
    if(spec.cabin){
      const t=cabinTransfer(this.physics,a,e,v,chassisCenter(a.p,spec,v),true,side,this.current,paths)
      if(!t)return 'no-dismount-space'
      return this.begin(t)
    }
    const plan=(rolling:boolean)=>planTransfer(this.physics,a,'dismount',id,id,a.p,v.yaw,side,this.current,
      undefined,{...(rolling?{rolling:v.speed}:{}),...(personalHelmet(this.state.appearance)?{personal:true,equipped:true}:{})},
      rolling?spec.foot[1]:flank=>boardingSole(spec,v,flank),rolling?paths:undefined,!!a.motion.right)
    // Returning the helmet to the saddle is optional under a low canopy.
    const t=v.speed||v.roll||v.axles?.air?plan(true):plan(false)??plan(true)
    if(!t)return 'no-dismount-space'
    this.begin(t)
  }
  seatChoice(id?:string){return this.pickSeat(this.resident,id)}
  private pickSeat(space:TransferSpace,id?:string){
    const a=this.actor
    if(a.seated||a.riding||a.held||a.transition||!a.grounded)return
    const options=id&&this.seats.byKey.has(id)?[this.seats.resolve(id)!]:this.seats.near(a.p,2.2,a.yaw)
    if(!id&&options.length>1){
      // Prefer a separate opening when another rider is changing seats.
      // A manually selected seat is still honoured, including that row.
      const shared=(seat:typeof options[number])=>{
        const guest=this.state.vehicles[seat.host]?.service?.seat
        if(!guest||!seat.entry)return 0
        const other=this.seats.resolve(seat.host+'.'+guest)?.entry
        return other&&plane(other,seat.entry)<.55?1:0
      }
      options.sort((a,b)=>shared(a)-shared(b))
    }
    for(const seat of options){
      if((id&&id!==seat.host&&id!==seat.slot)||!seat.stable)continue
      if(seat.slot===this.singlesHost?.court?.partner?.seat)continue
      const vehicle=seat.entry&&this.state.vehicles[seat.host]
      if(vehicle&&(vehicle.coast||vehicle.speed||vehicle.axles?.air))continue
      const relief=vehicle?vehicle.curb?.relief:undefined
      if(relief&&(seat.slot===seat.host+'.'+reliefSlot||relief.guest&&seat.slot===seat.host+'.'+relief.seat))continue
      if(vehicle&&vehicle.service){
        const bus=vehicle.service
        if(journey(seat.host,bus).moving||seat.slot===seat.host+'.'+bus.seat&&
          (bus.guestAt===undefined||this.state.tick>=bus.guestAt))continue
      }
      const t=seat.entry?passengerTransfer(space,a,seat,false,this.current):
        planTransfer(space,a,'sit',seat.host,seat.slot,seat.p,seat.yaw,1,this.current)
      if(t)return {seat,t}
    }
  }
  private sit(id:string){
    if(this.actor.riding||this.actor.held||this.actor.seated)return 'actor-busy'
    const e=this.defs.get(id)
    if(e?.ride?.cart){
      const v=this.state.vehicles[id],p=this.physics
      if(!this.isNear(e))return 'not-in-reach'
      if(v.coast||v.speed||v.axles?.air)return 'cart-brake'
      if(this.basketContents(id).length||basketLoad(p,e,v).length)return 'cart-full'
      const foot=vehicleFoot(this.position(id),e.ride,v.yaw,v.pitch,v.roll)
      // Also reject an unregistered load such as a loose oversized box.
      if(vehicleClearance(p,e,foot,v.yaw,v.pitch,0,true,v.roll,[],true)||this.noRide(e,foot,v.yaw))return 'cart-entry'
      const seat=sittingInCart(),t=cartSeatTransfer(p,this.actor,e,{...v,cartSeat:seat},foot,false,this.current)
      if(!t)return 'cart-entry'
      v.cartSeat=seat
      return this.begin(t)
    }
    if(!this.seats.byKey.has(id)&&!this.defs.get(id)?.seat)return 'unknown-seat'
    const choice=this.pickSeat(this.physics,id)
    if(!choice)return 'seat-blocked'
    this.begin(choice.t)
  }
  private stand(at?:number|'cancel'){
    const a=this.actor,seat=a.seated
    if(!seat)return 'not-seated'
    const bus=this.state.vehicles[seat.host]?.service
    if(at!==undefined){
      const line=services.get(seat.host)
      if(!bus||!line)return 'unknown-stop'
      if(at==='cancel'){
        if(bus.drop===undefined)return 'no-reservation'
        this.emit('shuttle.cancelled',seat.host,'player',{stop:line.stops[bus.drop].name},this.current)
        delete bus.drop
        return
      }
      if(!line.stops[at])return 'unknown-stop'
      if(bus.exit)return 'actor-busy'
      if(bus.phase!=='boarding'||bus.stop!==at){
        bus.drop=at
        this.emit('shuttle.destination',seat.host,'player',{stop:line.stops[at].name},this.current)
        return
      }
    }
    if(bus)delete bus.drop
    if(bus&&journey(seat.host,bus).moving){
      if(!bus.exit)this.emit('shuttle.requested',seat.host,'player',{},bus.cause)
      bus.exit=true
      return
    }
    const location=this.seats.resolve(seat.slot)!
    const t=location.entry?passengerTransfer(this.physics,a,location,true,this.current):
      planTransfer(this.physics,a,'stand',seat.host,seat.slot,a.p,seat.yaw,1,this.current)
    if(!t)return 'no-stand-space'
    this.begin(t)
  }
  hailable(){
    for(const id of services.keys())if(hailPoint(this,id,true))return id
  }
  // Only the confirmed command can relocate the current ride. Reuse the
  // parking search without summoning, boarding or replacing the vehicle.
  private recoverRide(id:string){
    const p=this.physics,a=this.actor,v=this.state.vehicles[id],e=this.defs.get(id)!,r=e.ride!
    const from=vehicleFoot(p.p(id),r,v.yaw,v.pitch,v.roll)
    const yaw=e.yaw??0,home={p:vehicleFoot(e.p,r,yaw,r.parkPitch??0),yaw,pitch:0}
    const here={p:from,yaw:v.yaw,pitch:0}
    const spots=parkingOptions(p,here,id,[home],r,basketLoad(p,e,v))
    for(const {spot,close} of spots){
      const {yaw}=spot
      if(p.dryEdge(spot.p)||this.noRide(e,spot.p,yaw))continue
      const bay=recoveryBay(this,id,v,true,spot.p,yaw)
      if(!bay)continue
      const {fit,center,q,load}=bay,{pitch,roll}=fit
      if(this.noRide(e,fit.p,yaw,roll))continue
      const parked={...v,yaw,pitch,roll,speed:0,steer:0,steerRate:0,support:0}
      delete parked.axles
      const driver=pilot(fit.p,r,parked),rider={p:driver,yaw,pitch:0}
      const exit=r.cart?v.cartSeat?cartSeatTransfer(p,rider,e,parked,fit.p,true):{walk:driver}:
        r.cabin?cabinTransfer(p,rider,e,parked,fit.p,true,v.side):
        planTransfer(p,rider,'dismount',id,id,fit.p,yaw,v.side)
      if(!exit||!p.canStand(exit.walk,id))continue
      // No writes until a complete pose (including a way out) is valid.
      const moved=new Map<string,Vec>([[id,center],['player',playerSensorPoint(driver)]])
      detachForRecovery(this.state,id,yaw,this.emit.bind(this))
      p.warp(id,center,q)
      for(const item of load){
        p.warp(item.key,item.point,item.q)
        moved.set(item.key,item.point)
      }
      a.yaw=wave(a.yaw+wave(yaw-v.yaw))
      a.p=driver;a.facing=face(yaw);a.motion=rest();a.v=zero();a.grounded=true
      p.place(driver)
      Object.assign(v,parked)
      delete v.coast;delete v.axles;delete v.engine;delete v.lastScrape;delete v.casters
      if(fit.springs)v.springs=fit.springs
      this.blocked=null
      this.state.lastSafe={p:[...exit.walk],yaw,pitch:0}
      refreshZones(this,this.state,moved)
      this.travelled=this.emit('vehicle.recovered',id,'player',{close}).id
      return
    }
    return 'no-parking'
  }
  private summon(id:string,pickup?:number|'cancel'|'hail',keepRoute=false){
    const a=this.actor,p=this.physics,e=this.defs.get(id)
    if(!e?.ride?.summon||e.body?.shape!=='box')return 'not-summonable'
    const vehicle=this.state.vehicles[id]
    if(vehicle.curb?.relief){
      if(a.riding||a.seated||a.transition)return 'actor-busy'
      if(pickup==='hail'||pickup==='cancel'||typeof pickup==='number'&&!services.get(id)?.stops[pickup])return 'unknown-stop'
      returnWheel(this,id,()=>this.emit('shuttle.driver',id,id+'.driver',{seat:'00'}).id,true)
      if(!vehicle.service)return 'boarding-blocked'
    }
    const bus=vehicle.service
    if(pickup!==undefined&&(!bus||typeof pickup==='number'&&!services.get(id)?.stops[pickup]))return 'unknown-stop'
    if(pickup==='hail'){
      const at=hailPoint(this,id)
      if(!bus||!at)return 'hail-missed'
      cancelPickup(bus,this.state.tick)
      const stops=services.get(id)!.stops,next=(bus.stop+1)%stops.length
      if(plane(at,stops[next].at)<4)requestPickup(id,bus,a.p,this.state.tick,next)
      else bus.hail={at,tick:this.state.tick}
      this.emit('shuttle.hailed',id,'player',{p:at},this.current)
      return
    }
    if(pickup==='cancel'){
      if(!bus)return 'unknown-stop'
      const existing=bus.pickup
      if(existing===undefined&&!bus.hail)return 'no-reservation'
      cancelPickup(bus,this.state.tick)
      this.emit('shuttle.cancelled',id,'player',{stop:existing===undefined?'路边':services.get(id)!.stops[existing].name},this.current)
      return
    }
    if(a.riding)return 'actor-busy'
    if(bus){
      if(a.seated||a.transition)return 'actor-busy'
      const stop=requestPickup(id,bus,a.p,this.state.tick,pickup)
      this.emit('shuttle.pickup',id,'player',{stop:stop.name,p:stop.at},this.current)
      return
    }
    const spots=e.ride.parking.map(k=>this.defs.get(k)!).sort((x,y)=>dist(a.p,x.p)-dist(a.p,y.p))
    const fallback=spots.filter(k=>!p.stream||plane(k.p,a.p)<84).map(k=>this.landing(k))
    // When recalling a loaded cart from close by, its old load must
    // not obstruct its own new bay. Validate the full relocated load below.
    const aboard=e.ride.cart?basketLoad(p,e,this.state.vehicles[id]):[]
    // Leave space to kneel at the open front of an empty cart whenever
    // possible. In tight aisles the first safe push-only bay still works.
    const proposals=pickupOptions(p,a,e,fallback,()=>this.space.navigation,aboard)
    let pushOnly:Position|undefined
    // Calling a campus shuttle from its origin should let a passenger
    // repeat the route. The original bay still has to pass every clearance,
    // approach and occupancy check, just like any other proposed bay.
    const depot=services.has(id)&&e.ride.access&&dist(e.ride.access.entry,a.p)<6
      ?{p:vehicleFoot(e.p,e.ride,e.yaw??0,e.ride.parkPitch??0),yaw:e.yaw??0,pitch:0}:undefined
    function* bays(){
      if(depot)yield {spot:depot,close:true}
      yield* proposals
      if(pushOnly)yield {spot:pushOnly,close:true}
    }
    for(const {spot,close} of bays()){
      const foot=spot.p,yaw=spot.yaw
      if(this.noRide(e,foot,yaw)||p.dryEdge(foot))continue
      p.ensure(foot)
      const fit=parkingPose(p,e,foot,yaw)
      if(!fit)continue
      if(vehicleClearance(p,e,fit.p,yaw,fit.pitch,0,true,fit.roll,aboard))continue
      if(!e.ride.cabin&&!e.ride.cart&&!planTransfer(p,{...a,p:fit.p},'dismount',id,id,fit.p,yaw))continue
      const v=this.state.vehicles[id]
      const to=v.fall?sideParking(p,e,v,fit.p,yaw,fit.pitch):vehicleBody(fit.p,e.ride,yaw,fit.pitch,fit.roll)
      if(!to)continue
      if(!v.fall&&!e.ride.cabin&&p.box(to,[e.body.size[0]+.15,e.body.size[1]-.09,e.body.size[2]+.14],[id,...aboard],yaw,true))continue
      if(e.ride.cabin&&vehicleClearance(p,e,fit.p,yaw,fit.pitch,0,false,fit.roll))continue
      const before=p.pose(id),motion={...v}
      const load=v.fall?[]:relocateBasket(p,e,v,to,{yaw,pitch:fit.pitch,roll:fit.roll,steer:0})
      if(!load)continue
      const roll=v.fall?v.roll:fit.roll
      p.warp(id,to,vehicleQ(yaw,fit.pitch,roll))
      delete v.casters
      Object.assign(v,{pitch:fit.pitch,speed:0,steer:v.fall?v.steer:0,steerRate:0,roll,support:1,yaw})
      // Recheck the actual walk to the handlebar with the relocated chassis
      // present. A valid empty parking bay alone says nothing about boarding.
      const reachable=()=>{
        if(v.fall){
          const pose={...v,fall:{...v.fall,phase:'down' as const}}
          return !close||this.isNear(e)&&typeof planRighting(p,e,pose,a,false)!=='string'
        }
        if(close){
          if(typeof this.planBoarding(id,p,true)==='string')return false
          if(e.ride!.cart&&!aboard.length&&spot!==pushOnly&&(
            vehicleClearance(p,e,fit.p,yaw,v.pitch,0,true,v.roll,[],true)||
            !cartSeatTransfer(p,a,e,{...v,cartSeat:sittingInCart()},fit.p,false))){
            pushOnly??=spot
            return false
          }
          return true
        }
        if(!e.ride!.cabin)return true
        const path=this.space.navigation.to(id,a.p,'walk')
        if(!path.reachable||!path.boarding||path.approach)return false
        const at=path.points.at(-1)!
        const board=cabinTransfer(p,{p:at,yaw:path.boarding.yaw,pitch:0},e,v,fit.p,false,v.side)
        return !!board
      }
      if(!reachable()){
        Object.assign(v,motion)
        p.warp(id,before.p,before.q,before.v,before.spin,before.sleep)
        continue
      }
      for(const {key,point,q} of load)p.warp(key,point,q)
      delete v.coast;delete v.axles;delete v.lastScrape;delete v.engine
      if(fit.springs)v.springs=fit.springs
      delete a.arrivalAim
      // A vehicle delivered within boarding distance is a means to reach
      // the current destination. Keep its receipt (or mission owner) intact.
      // A remote pickup still needs directions. Replaying untagged commands
      // must retain the original explicit find-vehicle semantics.
      const keep=keepRoute&&close&&!!(this.state.mission||a.destination&&a.destination!==id)
      if(!keep){
        this.trackMission(undefined,'summon')
        a.destination=id
      }
      v.lastUsed=this.state.tick
      if(close)a.preferred=id
      else delete a.preferred
      const cause=this.emit('vehicle.summoned',id,'player',{p:to,odometer:v.odometer,close}).id
      if(!keep)this.causes.navigation=cause
      if(v.fall){
        p.balance(e,'loose',v.steer)
        v.fall={phase:'loose',since:this.state.tick,cause,quiet:0}
      }
      return
    }
    return 'no-parking'
  }
  private riderHit(e:Entity,foot:Vec,yaw:number){
    const v=this.state.vehicles[e.id],s=e.ride!
    // The parked shell already exists. Testing its entire volume as if
    // spawning a second car rejects a bag on the bonnet, a bank under
    // one bumper or a neighbouring vehicle at a perfectly clear door.
    // Walk-in and seat are swept separately by cabinTransfer.
    if(s.cabin){
      if(!s.cabin.trike){
        // Keep fixed overhead/door obstructions. Loose items above the
        // passenger shell are supported cargo, not a lintel.
        return vehicleClearance(this.physics,e,foot,yaw,v.pitch,0,true,v.roll,this.physics.pushables())
      }
      if(e.body?.shape!=='box'||s.cabin.eye[1]+.16<=e.body.size[1])return
      const head=vadd(foot,toVehicle(s.cabin.eye,yaw,v.pitch,v.roll))
      return this.physics.box(head,[.39,.32,.39],['player',e.id],yaw)
    }
    return vehicleClearance(this.physics,e,foot,yaw,v.pitch,0,true,e.ride?.cabin||e.ride?.cart?v.roll:0,e.ride?.cart?this.basketContents(e.id):e.ride?.basket?basketLoad(this.physics,e,v):[])
  }
  private noRide(e:Entity,point:Vec,yaw:number,roll=0){
    // Only explicitly authored custom-course boundaries have authority.
    // Street classifications and route suggestions never touch the throttle.
    if(!e.ride?.noRide?.length||e.body?.shape!=='box')return
    const hx=e.body.size[0]*.5+.015+Math.abs(roll)*1.46,hz=e.body.size[2]*.5+.045
    const c=Math.cos(yaw),s=Math.sin(yaw),C=Math.abs(c),S=Math.abs(s)
    return e.ride!.noRide?.find(k=>{
      const z=this.defs.get(k)!,size=z.zone!.size
      const x=point[0]-z.p[0],y=point[1]-z.p[1],t=point[2]-z.p[2]
      const bx=size[0]*.5,bz=size[2]*.5
      // SAT on the vehicle's two axes and the two world axes. Centroid-only
      // tests let the front wheel enter a walk-only area when turning.
      return Math.abs(y)<size[1]*.5+.1&&Math.abs(x)<bx+C*hx+S*hz&&Math.abs(t)<bz+S*hx+C*hz&&
        Math.abs(c*x-s*t)<hx+bx*C+bz*S&&Math.abs(s*x+c*t)<hz+bx*S+bz*C
    })
  }
  private dent(target:string,cause:number|undefined,...hit:Parameters<typeof crush>){
    const data=crush(...hit)
    if(data){
      this.physics.fleet.noteDamage(hit[0].id,true)
      this.emit('vehicle.damaged',hit[0].id,target,data,cause)
    }
    return data
  }
  private trafficContact(a:Entity,id:string,incoming:Vec,occupied:boolean,cause?:number){
    const b=this.defs.get(id)
    if(!b?.ride||this.state.vehicles[id]?.service||this.actor.riding===id||this.actor.seated?.host===id||this.actor.transition?.host===id||id===a.id)return false
    this.collisions.push({a,b,incoming,occupied,cause})
    return true
  }
  private trafficResponse(){
    const {vehicles}=this.state
    for(const request of this.collisions){
      const loose=vehicles[request.b.id]
      if(loose.fall){
        const data=strikeLoose(this.physics,vehicles[request.a.id],request,loose.steer)
        if(data){
          const {a,b}=request
          const cause=loose.fall.phase==='loose'&&this.state.tick-loose.fall.since<36?loose.fall.cause:
            this.emit('vehicle.displaced',b.id,a.id,data,request.cause).id
          this.dent(b.id,cause,a,vehicles[a.id],this.physics.p(a.id),data.normal,data.impulse/data.sourceMass,data.at)
          this.dent(a.id,cause,b,loose,this.physics.p(b.id),mul(data.normal,-1),data.impulse/data.mass,data.at)
          loose.fall={phase:'loose',since:this.state.tick,cause,quiet:0}
        }
        continue
      }
      const result=strike(this.physics,vehicles,request,(...hit)=>
        this.dent(hit[0]===request.a?request.b.id:request.a.id,request.cause,...hit))
      if(!result)continue
      const {a,b,cause}=request
      const next=vehicles[b.id],last=next.coast?.slide
      const link=last&&last.source===a.id?next.coast!.cause:
        this.emit('vehicle.displaced',b.id,a.id,result.data,cause).id
      const tilt=imbalance(b,next,result.slide)
      if(tilt){
        const {linear,angular,lateral,available,barrier}=tilt,p=this.physics
        const cause=this.emit('vehicle.tipping',b.id,a.id,{lateral,available,barrier},link).id
        p.balance(b,'loose',next.steer)
        const o=p.object(b.id)
        o.setLinvel(xyz(linear),true);o.setAngvel(xyz(angular),true)
        next.fall={phase:'loose',cause,since:this.state.tick,quiet:0}
        next.speed=next.steerRate=0
        delete next.axles;delete next.coast
      }else next.coast={cause:link,slide:result.slide}
      next.steerRate=0
      delete next.engine
    }
    this.collisions.length=0
  }
  private falling(){
    const p=this.physics
    if(!p.looseFrames.size)return
    const before=new Map<string,Vec>()
    for(const id of p.looseFrames){
      const at=p.p(id),o=p.object(id)
      before.set(id,at);p.ensure(at)
      // Keep the same gravity and surface solver in water, adding only
      // drag. Water must not pin the chassis to its dry-land pitch.
      const depth=p.waterAt(at)?.depth??0
      o.setLinearDamping(.22+clamp(depth)*3.6)
      o.setAngularDamping(.84+clamp(depth)*2.83)
      // The handle can outrun the centre of mass by several m/s as
      // a frame tips. Refine on its arc as well as on hub travel.
      const speed=norm(vec(o.linvel()))+norm(vec(o.angvel()))*1.02
      p.refineContact(speed/HZ,.051)
    }
    return before
  }
  private fallen(before:Map<string,Vec>){
    const {physics:p,state:s}=this
    for(const [id,from] of before){
      const e=this.defs.get(id)!,v=s.vehicles[id],fall=v.fall!,body=p.object(id),point=p.p(id)
      const lin=vec(body.linvel()),spin=vec(body.angvel())
      const d=delta(point,from),travel=dot(d,forward(v.yaw,v.pitch))
      const hit=p.frameHits.get(id)
      if(hit&&hit.impulse>body.mass()*.235&&s.tick-(this.impacts[id]??-16)>9){
        const at=hit.at??point
        this.impacts[id]=s.tick
        const arm=delta(at,point),distance=norm(arm)
        const link=this.emit('vehicle.clattered',id,hit.target,{at,impulse:hit.impulse,mass:body.mass(),surface:this.surfaceAt(hit.target,at)},fall.cause).id
        if(distance>.01)this.dent(hit.target,link,e,v,point,mul(arm,1/distance),hit.impulse/body.mass(),at)
      }
      v.odometer+=norm(d);v.wheelTravel+=travel;v.frontTravel+=travel
      Object.assign(v,bikeAngles(p.q(id)))
      fall.quiet=calm(lin,spin)?fall.quiet+1:0
      if(this.lost(point)){
        p.balance(e,'upright');delete v.fall
        v.yaw=e.yaw??0;v.pitch=e.ride!.parkPitch??0;v.roll=v.steer=0
        p.warp(id,e.p,vehicleQ(v.yaw,v.pitch))
        this.emit('vehicle.parked',id,'player',{odometer:v.odometer,side:v.side},fall.cause)
        continue
      }
      if(fall.quiet<30&&!body.isSleeping())continue
      // A gentle contact or letting go almost upright can balance on
      // the tyres. Only restore the driving box when it actually fits.
      if(Math.abs(v.roll)<.085){
        const foot=vehicleFoot(point,e.ride!,v.yaw,v.pitch,v.roll)
        const fit=parkingPose(p,e,foot,v.yaw)
        if(fit&&!vehicleClearance(p,e,fit.p,v.yaw,fit.pitch,v.steer,true,0)){
          p.balance(e,'upright')
          p.warp(id,vehicleBody(fit.p,e.ride!,v.yaw,fit.pitch),vehicleQ(v.yaw,fit.pitch))
          v.pitch=fit.pitch;v.roll=0;v.support=1;delete v.fall
          this.emit('vehicle.parked',id,'player',{odometer:v.odometer,side:v.side},fall.cause)
          continue
        }
      }
      p.balance(e,'down',v.steer)
      fall.phase='down'
      const side=v.roll>0?-1:1
      const cause=this.emit('vehicle.fallen',id,'player',{at:point,roll:v.roll,pitch:v.pitch,side},fall.cause).id
      this.emit('vehicle.parked',id,'player',{odometer:v.odometer,side},cause)
    }
  }
  private passiveSlide(e:Entity){
    const id=e.id,v=this.state.vehicles[id],link=v.coast!.cause
    const {blocked,velocity,stop}=slideChassis(this.physics,e,v,tractionLoss(this.state.weather),
      (pos,yaw,roll)=>this.noRide(e,pos,yaw,roll))
    if(blocked){
      const speed=norm(velocity)
      const cause=speed>2.25?this.emit('vehicle.impact',id,blocked,{speed,
        surface:e.body?.surface??'metal',otherSurface:this.surfaceAt(blocked)},link).id:link
      if(!this.trafficContact(e,blocked,velocity,false,cause)&&speed>1.45&&!blocked.startsWith('edge.')&&blocked!=='road.edge'&&!e.ride?.noRide?.includes(blocked))
        this.dent(blocked,cause,e,v,this.physics.p(id),mul(velocity,1/speed),speed)
    }
    if(stop){
      delete v.coast;delete v.axles;delete v.engine
      v.speed=v.steerRate=0
      this.emit('vehicle.parked',id,'player',{odometer:v.odometer,side:v.side},link)
    }
  }
  private rideShuttle(id:string){
    const bus=this.state.vehicles[id].service!
    if(this.actor.seated?.host!==id&&bus.phase!=='boarding')this.physics.ensure(this.physics.p(id))
    const controls=dispatch(this,id,bus,(...args)=>this.emit(...args))
    if(controls)this.drive(id,undefined,controls)
    else if(bus.phase==='boarding'&&bus.drop===bus.stop&&!this.actor.transition&&this.state.tick-bus.since>=HZ*5.64){
      // The previous rider has cleared the footboard and the next one
      // has folded into the seat. An explicit stand can still go earlier.
      const reason=this.stand()
      if(reason)this.emit('shuttle.blocked',id,'player',{reason},bus.cause)
    }else if(bus.exit){
      bus.exit=false
      if(this.actor.seated?.host!==id)return
      const reason=this.stand()
      if(reason)this.emit('shuttle.blocked',id,'player',{reason},bus.cause)
    }
  }
  private drive(id:string,t?:Transition,service?:ReturnType<typeof rest>){
    const a=this.actor,p=this.physics,e=this.defs.get(id)!,v=this.state.vehicles[id]
    const cause=v.coast?.cause??t?.cause??v.service?.cause,occupied=a.riding===id||!!service
    const before=v.yaw,spec=e.ride!
    // If the rider sample is corrupt, reconstruct it from the actual body.
    // Never replace a finite ride position just because it is below grade.
    if(occupied&&!service&&!t&&!a.p.every(Number.isFinite)){
      a.p=pilot(vehicleFoot(p.p(id),spec,v.yaw,v.pitch,v.roll),spec,v)
    }
    const from=occupied&&!service?chassisCenter(t?t.dock:a.p,spec,v):vehicleFoot(p.p(id),spec,v.yaw,v.pitch,v.roll)
    if(!occupied)p.ensure(from)
    // Releasing the controls removes motor torque. A dismount is not a
    // brake request, and an unattended vehicle is not steered by the player.
    const tow=this.state.collection
    const stop=tow?.owner===id&&tow.spill&&this.state.tick-tow.spill.start>12
    const input=stop?{...rest(),brake:true}:service??(t||!occupied?rest():a.motion)
    const reversing=v.speed<0||v.speed===0&&input.forward<0
    const trailer=tow&&!tow.spill&&!t&&a.riding===id&&(!tow.owner||tow.owner===id)&&
      (tow.train.length||reversing)?reverseTrain(tow,p,e,from,v.yaw):undefined
    const backing=reversing&&trailer?.ids.length
    // Keep the tail sweep small while manoeuvring a loaded vehicle.
    const m=backing?{...input,right:input.right*.32,forward:Math.max(input.forward,spec.cabin?-.32:-.65)}:input
    const check=t?(q:Vec,yaw:number)=>{
      const pose=transferSample(movedTransfer(p,t,pilot(q,spec,{yaw,pitch:v.pitch,roll:v.roll,cartSeat:v.cartSeat}),yaw,t.index))
      const sole=seatedSole(spec)*pose.dock
      return passage(p,a.p,pose.p,id,sole)||(!p.canStand(pose.p,id,sole)?'clearance':null)
    }:undefined
    const {foot,blocked,scrape}=advanceChassis(p,e,v,from,m,tractionLoss(this.state.weather),occupied,
      (pos,yaw,roll)=>this.noRide(e,pos,yaw,roll),check,trailer)
    if(spec.cabin){
      const from=v.engine?.gear??0,engine=v.engine=shaft(spec,v,m)
      if(from!==engine.gear&&occupied)
        this.emit('vehicle.shifted',id,service?id+'.driver':'player',{from,gear:engine.gear,rpm:engine.rpm,speed:v.speed},cause)
    }
    if(scrape){
      const {id:target,speed,normalSpeed,normal,at,wheel}=scrape
      if(this.state.tick-(v.lastScrape??-HZ)>12){
        const link=this.emit('vehicle.scraped',id,target,{speed,normalSpeed,normal,at,
          surface:wheel===undefined?e.body?.surface??'metal':'rubber',otherSurface:this.surfaceAt(target,at),
          ...wheel!==undefined&&{wheel}},cause).id
        this.dent(target,link,e,v,vehicleBody(foot,spec,v.yaw,v.pitch,v.roll),mul(normal,-1),Math.abs(normalSpeed),at)
      }
      v.lastScrape=this.state.tick
    }
    if(blocked){
      const {kind,speed}=blocked
      let link=cause
      if((kind==='support'||kind==='contact')&&Math.abs(speed)>2.25){
        const contact=blocked.contact,wheel=contact?.wheel
        link=this.emit('vehicle.impact',id,blocked.id,{speed,
          surface:wheel===undefined?e.body?.surface??'metal':'rubber',otherSurface:this.surfaceAt(blocked.id,contact?.at),
          ...wheel!==undefined&&{wheel},
          ...contact&&{at:contact.at,normal:contact.normal,
            normalSpeed:Math.max(0,-speed*dot(forward(v.yaw,v.pitch),contact.normal))}},cause).id
      }
      const pushed=kind==='contact'&&!t&&this.trafficContact(e,blocked.id,mul(forward(v.yaw),speed),occupied,link)
      if(!pushed&&kind==='contact'&&Math.abs(speed)>1.45){
        const hit=blocked.contact,dir=forward(v.yaw,v.pitch)
        const out=hit?mul(hit.normal,-1):mul(dir,Math.sign(speed))
        const dv=speed*dot(dir,out)
        this.dent(blocked.id,link,e,v,vehicleBody(foot,spec,v.yaw,v.pitch,v.roll),out,dv,hit?.at)
        // In-service and occupied vehicles cannot be sent sliding. They
        // still take the opposite impulse at the same point of contact.
        const other=this.state.vehicles[blocked.id]
        if(other&&dv>1.45){
          const target=this.defs.get(blocked.id)!
          this.dent(id,link,target,other,this.physics.p(blocked.id),mul(out,-1),dv*chassisMass(e,occupied)/chassisMass(target,true),hit?.at)
        }
      }
      if(occupied&&!service&&!pushed)this.obstruction(blocked.id,kind)
    }else if(occupied&&!service)this.blocked=null
    if(!occupied){
      if(!v.speed&&v.axles?.air!==3){
        delete v.coast;delete v.axles;delete v.engine
        this.emit('vehicle.parked',id,'player',{odometer:v.odometer,side:v.side},cause)
      }
      return
    }
    if(service&&a.seated?.host!==id)return
    a.yaw=wave(a.yaw+wave(v.yaw-before))
    if(service){
      const seat=a.seated!,slot=this.seats.byKey.get(seat.slot)!.slot
      const point=passengerFrame(slot,{p:vehicleBody(foot,spec,v.yaw,v.pitch,v.roll),
        q:vehicleQ(v.yaw,v.pitch,v.roll),v:zero(),spin:zero(),sleep:false})
      seat.yaw=point.yaw
      a.p=point.p
      p.follow(a.p)
      return
    }
    const driver=pilot(foot,spec,v)
    if(t){
      Object.assign(t,movedTransfer(p,t,driver,v.yaw,t.index))
      return
    }
    p.follow(driver)
    const starting=spec.cart&&norm(a.v)<.075
    a.v=mul(delta(driver,a.p),HZ);a.grounded=true
    if(spec.cart&&!v.cartSeat)this.footsteps(delta(driver,a.p),norm(a.v),!!starting)
  }
  private obstruction(id:string,reason:string){
    if(id!==this.blocked){
      this.blocked=id
      this.emit('actor.blocked','player',id,{reason,at:this.actor.p,source:this.def.index[id]??null})
    }
  }
  /** Resolve the material touched by a shoe or object. A finish can vary
   * across one support slab without changing its rigid-body coefficients. */
  surfaceAt(id:string|undefined,at?:Vec){
    if(!id)return 'solid'
    return this.defs.get(id)?.body?.surface??
      this.physics.stream?.surfaceAt(id,at)??'solid'
  }
  private footsteps(step:Vec,speed:number,starting:boolean){
    const a=this.actor
    if(!a.grounded||a.water?.swimming||speed<.075||this.travelled)return
    const yaw=a.facing?.yaw??a.yaw
    const phase=starting?openingStride(step,yaw,a.facing?.course?.side):a.stride??.22
    const next=stride(phase,speed,step,yaw,crouchDepth(a))
    a.stride=next.phase
    if(!next.foot)return
    const point=vadd(a.p,right(yaw),next.foot==='left'?-.094:.094)
    const floor=this.physics.footprint(point,a.held)??this.physics.footprint(a.p,a.held)
    if(!floor)return
    const at:Vec=[point[0],floor.y,point[2]]
    const depth=a.water?.depth??0
    this.emit('actor.footstep','player',floor.id,{at,surface:this.surfaceAt(floor.id,at),foot:next.foot,speed,
      longitudinal:dot(forward(yaw),step)*HZ,lateral:dot(right(yaw),step)*HZ,turnRate:a.facing?.rate??0,
      depth,...(a.water?{water:a.water.id}:{}),
      wet:depth>0?1:this.state.weather.covered?0:this.state.weather.rain})
  }
  private impact(id:string,target:string,relative:Vec,strike:()=>{normal?:Vec;at?:Vec;impulse:number},flip=false){
    const s=this.state,speed=norm(relative)
    if(speed<.66||s.tick-(this.impacts[id]??-9)<4)return
    this.impacts[id]=s.tick
    // Relative translational energy in J. Impulse is the normal momentum
    // transfer in N s, whether supplied by the controller or contact solver.
    const machine=s.vehicles[target],mass=this.defs.get(id)?.body?.mass??1
    const other=machine?chassisMass(this.defs.get(target)!,this.actor.riding===target):
      target==='player'?personMass:this.physics.object(target)?.isDynamic()?this.defs.get(target)?.body?.mass:undefined
    const reduced=other?mass*other/(mass+other):mass
    const hit=strike(),normal=hit.normal&&(flip?mul(hit.normal,-1):hit.normal)
    const normalSpeed=normal?Math.abs(dot(relative,normal)):speed,at=hit.at??this.physics.p(id)
    const link=this.emit('body.impact',id,target,{speed,normalSpeed,energy:reduced*speed*speed*.5,
      at,...(normal?{normal}:{}),impulse:hit.impulse,
      surface:this.surfaceAt(id,at),otherSurface:this.surfaceAt(target,at)},this.causes.items[id]??machine?.coast?.cause).id
    if(machine&&other&&hit.impulse>other*1.45){
      const point=this.physics.p(target),arm=delta(at,point),d=norm(arm)
      if(d>.01)this.dent(id,link,this.defs.get(target)!,machine,point,mul(arm,1/d),hit.impulse/other,at)
    }
  }
  private posture(){
    const a=this.actor,s=a.stance,p=this.physics
    if(!s)return
    if(a.water?.swimming)s.low=false
    const before=s.phase,old=s.blocked
    if(s.low&&before===1)return
    advanceStance(s,to=>p.overhead(a.p,to,a.held??undefined))
    if(s.blocked&&old!==s.blocked)this.emit('actor.overhead','player',s.blocked,{height:actorHeight(a)},s.cause)
    if(before!==s.phase){
      const height=actorHeight(a)
      p.resizeActor(a.p,height)
      if(!s.phase||s.phase===1)this.emit(s.low?'actor.crouched':'actor.stood','player',undefined,{height},s.cause)
    }
    if(!s.phase&&!s.low)delete a.stance
  }
  private releaseCable(t:Cable,reason:string){
    this.emit('tether.released','player',t.host,{reason,at:t.point,speed:norm(this.actor.v),tension:t.tension,hand:wrist(t)},t.cause)
  }
  private detach(reason:string,hand?:Wrist){
    const a=this.actor,t=a.tether
    if(!t)return
    const second=t.other??t.next
    if(hand&&wrist(t)!==hand){
      if(second&&wrist(second)===hand){
        this.releaseCable(second,reason)
        delete t.other;delete t.next
      }
      return
    }
    // Releasing one wrist promotes the other without resetting its spring,
    // flight time, event parent or momentum, even before its tip arrives.
    if(hand&&t.other)a.tether=t.other
    else{
      if(second)this.releaseCable(second,reason)
      delete a.tether
    }
    this.releaseCable(t,reason)
  }
  private cable(){
    const a=this.actor,tick=this.state.tick
    let t=a.tether
    if(!t)return
    const relay=t.next
    let previous:string|undefined
    if(relay&&connected(relay,tick)){
      delete t.next
      const miss=lineSight(this.physics,a,relay)
      if(miss)this.emit('tether.missed','player',undefined,{reason:miss,at:relay.point,hand:wrist(relay)},relay.cause)
      else{
        previous=t.host
        if(a.flight?.launch)a.flight.launch.relays++
        this.detach('handoff')
        a.tether=t=relay
      }
    }
    // A shorter second shot can attach first. Test both against the same
    // capsule pose. A blocked line must never cancel a valid partner.
    const other=t.other
    let boost=0
    const check=(b:Cable)=>{
      if(!connected(b,tick))return true
      const fault=lineSight(this.physics,a,b)
      if(fault){this.releaseCable(b,fault);return false}
      if(tick===b.start+b.travel){
        b.length=clamp(dist(socket(a),b.point),2.24,lineReach)
        const hand=wrist(b)
        b.cause=this.emit('tether.attached','player',b.host,{length:b.length,at:b.point,hand},b.cause).id
        if(previous)this.emit('tether.transferred','player',b.host,{from:previous,speed:norm(a.v),at:b.point,hand},b.cause)
        const rise=b.point[1]-socket(a)[1]
        if(!previous&&a.grounded&&rise>.32)boost=Math.max(boost,Math.sqrt(2*G*clamp(rise*.47,.58,5.85)))
        if(!a.grounded||boost)this.causes.jump=b.cause
      }
      return true
    }
    const primary=check(t)
    if(other&&!check(other))delete t.other
    if(!primary){
      const keep=t.other??t.next
      if(keep)t=a.tether=keep
      else{delete a.tether;return}
    }
    if(boost){a.v[1]=boost;a.grounded=false}
    if(connected(t,tick)||t.other&&connected(t.other,tick))return t
  }
  private airTrack(depart?:Vec){
    const a=this.actor,tick=this.state.tick
    if(a.grounded||a.seated||a.transition||a.riding||a.water?.swimming){
      delete a.flight
      return
    }
    if(!a.flight&&a.tether&&(connected(a.tether,tick)||a.tether.other&&connected(a.tether.other,tick)))
      a.flight={start:tick,peak:Math.max(a.p[1],depart?.[1]??a.p[1]),
        launch:{at:[...depart??a.p],relays:0,paired:false}}
    const f=a.flight
    if(!f)return
    const t=a.tether
    if(f.launch&&t?.other&&connected(t,tick)&&connected(t.other,tick))f.launch.paired=true
    f.peak=Math.max(f.peak,a.p[1])
    if(a.v[1]>.72)delete f.fall
    if(a.v[1]<-.13&&f.fall===undefined&&(!f.launch||f.peak>f.launch.at[1]+.07)){
      f.fall=tick
      this.emit('actor.apex','player',undefined,{height:a.p[1],speed:norm(a.v),at:[...a.p]},this.causes.jump)
    }
  }
  private walk(){
    const a=this.actor,m=a.motion
    const q=this.physics.water.at(a.p[0],a.p[2],a.p[1]),fluid=q&&wade(a,q)
    const match=this.state.football
    const approachBall=match?.set||this.state.footRun?this.football.restartVelocity():undefined
    const runUp=match&&(match.phase==='play'||match.phase==='out')||this.state.training&&!match?(m.sprint?1.31:1.51):1
    const speed=footSpeed(m.sprint,crouchDepth(a))*runUp*(a.held?.84:1)*(fluid?.speed??1)/Math.max(1,Math.hypot(m.forward,m.right))
    const line=this.cable()
    const ballistic=!a.grounded&&Math.hypot(a.v[0],a.v[2])>Math.max(6,speed+.15)
    const deltaV=(a.grounded?22*(1-.14*tractionLoss(this.state.weather)):7)*DT
    const v=vadd(mul(forward(a.yaw),m.forward*speed),right(a.yaw),m.right*speed)
    if(this.state.badminton&&!m.forward&&!m.right&&a.grounded&&!fluid)
      returnToServe(this.state.badminton,a.p,this.state.tick,v)
    if(fluid){v[0]+=fluid.driftX;v[2]+=fluid.driftZ}
    // Walking velocity is a motor target. Turning away from a contact
    // need not brake against a speed the capsule never reached. Retain
    // continuous input over a rough slope or a glancing side contact.
    if(this.blocked&&a.grounded&&v[0]*a.v[0]+v[2]*a.v[2]<0&&this.physics.pressing(this.blocked,a.v))
      a.v[0]=a.v[2]=0
    if(!line){
      // Preserve a launch or dismount faster than the walking motor.
      // Steer toward a new input without clamping release momentum.
      if(a.flight&&!a.grounded&&!fluid)steerFlight(a)
      else if(ballistic&&!fluid){
        for(const i of [0,2])a.v[i]+=DT*(v[i]*.73-.068*a.v[i])
      }else for(const i of [0,2])a.v[i]=approachBall?.[i]??approach(a.v[i],v[i],deltaV)
    }
    const vertical=fluid?.vertical??Math.max(-32,a.v[1]-G*DT)
    a.v[1]=a.grounded&&vertical<=0?-.135:vertical
    if(line)pullLine(a,line,this.state.tick)
    const d=mul(a.v,DT)
    const limit=this.physics.outside(vadd(a.p,d))
    if(limit){a.v[0]=a.v[2]=d[0]=d[2]=0;this.obstruction(limit,'boundary')}
    const result=this.physics.move('player',d,a.held,this.blocked)
    for(const hit of result.impacts)if(hit.id!==this.blocked)this.impact(hit.id,'player',hit.relative,()=>hit)
    // A freshly resident floor can miss a single broad-phase sweep after
    // loading a save or crossing a tile seam. Resolve the actual support at
    // the new feet inside two controller skins, including pending triangles.
    // There is no grace period over a real ledge and jumping remains ballistic.
    if(!result.grounded&&a.grounded&&a.v[1]<=0&&!fluid){
      const foot=vadd(a.p,result.d)
      result.grounded=!!this.physics.support(foot,.006,.024)||(result.d[1]>0&&this.physics.onIncline(foot))
    }
    const requested=Math.hypot(d[0],d[2])
    const progress=d[0]*result.d[0]+d[2]*result.d[2]
    const hit=result.hit,continuing=hit&&hit===this.blocked
    const movable=hit&&this.physics.object(hit)?.isDynamic()
    // A yielding object can slow the player. Only a constrained load in
    // front of the capsule is a blocker. A rising step is progress, too.
    const impeded=hit&&(requested>.004||continuing&&requested>.0001)&&result.d[1]<.002&&
      progress<(movable&&!continuing?.08:.92)*requested*requested&&
      (!movable||pushRoom(this.physics,hit,'player',false,[d[0]/requested,0,d[2]/requested],requested+.002)!==undefined)
    if(impeded){
      this.obstruction(hit,'contact')
      if(a.grounded&&movable){
        // A pinned load receives the controller's impulse before stepping.
        // Do not keep feeding it the free-running motor speed.
        a.v[0]=result.d[0]*HZ;a.v[2]=result.d[2]*HZ
      }
    }else if(!limit&&this.blocked&&!this.physics.pressing(this.blocked,v))this.blocked=null
    if(!a.grounded&&result.grounded&&a.v[1]<-2){
      const at=vadd(a.p,result.d),floor=this.physics.footprint(at,a.held)
      // Reload the stance foot on impact. An airborne stride frozen just
      // shy of toe-off must not trigger a second strike on the same tick.
      if(a.stride!==undefined)a.stride=a.stride<.5?0:.5
      this.emit('actor.landed','player',floor?.id,{speed:-a.v[1],at,surface:this.surfaceAt(floor?.id,at)},this.causes.jump)
    }
    // An actual support transition ends one traversal, even after a
    // soft touchdown. Travel, water, recovery and re-grips cannot mint
    // distance. The landing points back to the last load-bearing catch.
    if(!a.grounded&&result.grounded&&a.v[1]<=0&&a.flight?.launch&&!fluid){
      const f=a.flight,l=a.flight.launch,at=vadd(a.p,result.d)
      const floor=this.physics.footprint(at,a.held)
      this.emit('flight.landed','player',floor?.id,{at,distance:plane(l.at,at),
        rise:Math.max(f.peak,at[1])-l.at[1],seconds:(this.state.tick-f.start)*DT,
        relays:l.relays,paired:l.paired},this.causes.jump)
    }
    if(result.grounded&&a.v[1]<=0)delete this.causes.jump
    if(a.grounded&&a.v[1]<=0&&!fluid){
      const shift=this.physics.carryPlatform(a.p,result.d,a.held,d)
      if(shift&&!result.grounded)a.v=vadd(a.v,shift,HZ)
    }
    a.grounded=result.grounded&&a.v[1]<=0
    if(!a.grounded&&(line||a.flight||ballistic)&&hit&&progress<requested*requested*.98){
      a.v[0]=result.d[0]*HZ;a.v[2]=result.d[2]*HZ
    }
    if(a.grounded||a.v[1]>0&&result.d[1]<d[1]*.3)a.v[1]=0
    return result.d
  }
  private gates(){
    const s=this.state,p=this.physics
    for(const e of this.doors){
      const c=s.gates[e.id],slide=e.slide!,sensor=this.defs.get(slide.gate)!
      if(e.body?.shape!=='box')continue
      if(c.mode==='auto'&&inBox(this.eye,sensor.p,sensor.zone!.size)){
        if(s.tick>c.until&&c.fraction<1)c.cause=this.emit('gate.triggered',e.id,slide.gate,{by:'player'},this.travelled).id
        c.until=s.tick+Math.ceil((slide.delay??.9)*HZ)
      }
      const opening=c.mode==='open'||s.tick<c.until
      const f=approach(c.fraction,opening?1:0,DT/slide.seconds)
      const constrained='hinge'in slide||slide.manual
      if(f===c.fraction){c.dir=0;if(constrained)c.blocked=null;continue}
      const next=panelPose(e,f)
      let blocker:string|null=null
      if(constrained)blocker=panelBlocker(p,e,c.fraction,f)
      else if(f<c.fraction){
        // Legacy automatic sliders intentionally retract into their walls.
        const hit=p.box(next.p,e.body.size,['player',...this.doors.map(d=>d.id)],e.yaw,true,.003)
        const danger= !this.actor.riding&&inBox(vadd(this.actor.p,[0,.88,0]),next.p,vadd(e.body.size,[.62,1.75,.62]))
        blocker=hit??(danger?'player':null)
      }
      if(blocker){
        if(c.blocked!==blocker)c.cause=this.emit('gate.blocked',e.id,blocker,{fraction:c.fraction},c.cause).id
        c.blocked=blocker
        if(!constrained)c.until=s.tick+Math.round(HZ*.85)
        c.dir=0;continue
      }
      if(constrained||f<c.fraction)c.blocked=null
      const dir=Math.sign(f-c.fraction)
      if(dir&&dir!==c.dir)c.cause=this.emit(dir===1?'gate.opening':'gate.closing',e.id,slide.gate,undefined,c.cause).id
      if(f!==c.fraction&&(f===1||f===0))this.emit(f?'gate.opened':'gate.closed',e.id,slide.gate,undefined,c.cause)
      if(f===0)c.cause=undefined
      c.dir=dir;c.fraction=f
      const body=p.object(e.id)
      body.setNextKinematicTranslation(xyz(next.p))
      if('hinge'in slide)body.setNextKinematicRotation(rot(yawQ(next.yaw)))
    }
  }
  private sensorList?:string[]
  private clearParking=new Set<string>()
  private sensorRevision=-1
  private subjects:string[]=[]
  // The campus has hundreds of parked subjects. Cache only a broad phase,
  // never membership or resting state. A move beyond the padding or a
  // restore does one complete sweep so even remote exits keep their order.
  private sensorBounds=new Map<string,{origin:Vec;near:Entity[]}>()
  private nearbyZones(subject:string,pos:Vec){
    if(this.zones.length<12)return this.zones
    const row=this.sensorBounds.get(subject)
    if(row&&Math.abs(pos[0]-row.origin[0])<2&&Math.abs(pos[1]-row.origin[1])<2&&Math.abs(pos[2]-row.origin[2])<2)
      return row.near
    const near=this.zones.filter(z=>inBox(pos,z.p,z.zone!.size,2.04))
    this.sensorBounds.set(subject,{origin:[...pos],near})
    return this.zones
  }
  private sensors(){
    const s=this.state,p=this.physics
    const next:string[]=[],rested:string[]=[]
    let settling:Record<string,number>|undefined
    if(!this.sensorList){
      this.sensorList=['player',...p.mutable.filter(id=>!s.gates[id])]
      for(const e of this.rides)if(!this.zones.some(z=>inBox(e.p,z.p,z.zone!.size,.04)))
        this.clearParking.add(e.id)
    }
    // Index last tick's sparse memberships, including restored ones. Keep
    // subject/zone traversal order for events and first-contact resting tests.
    // Far pairs never need a joined key or a linear scan of all occupants.
    const occupied=new Map<string,Set<string>>()
    for(const key of s.inside){
      const cut=key.indexOf('/'),subject=key.slice(0,cut)
      let prior=occupied.get(subject)
      if(!prior)occupied.set(subject,prior=new Set())
      prior.add(key.slice(cut+1))
    }
    const settled=new Set(s.settled)
    // Rebuild only when a chassis enters or leaves its original bay.
    // One complete pass observes outstanding exits, also after a load.
    let scan=this.subjects
    if(this.sensorRevision!==p.fleet.parkingRevision){
      this.sensorRevision=p.fleet.parkingRevision
      this.subjects=this.sensorList.filter(id=>!this.clearParking.has(id)||p.fleet.displaced.has(id))
      scan=this.sensorList
    }
    for(const subject of scan){
      const prior=occupied.get(subject),stored=p.stored.has(subject)
      if(!prior&&(stored||scan===this.sensorList&&this.clearParking.has(subject)&&!p.fleet.displaced.has(subject)))continue
      const pos=subject==='player'?playerSensorPoint(this.actor.p):this.position(subject)
      let resting:Vec|null|undefined
      for(const z of this.nearbyZones(subject,pos)){
        const was=prior?.has(z.id)
        if(!stored&&inBox(pos,z.p,z.zone!.size,was?.025:0)){
          const k=subject+'/'+z.id
          next.push(k)
          const entry=!was?this.emit('zone.entered',subject,z.id,undefined,subject==='player'?this.travelled:this.causes.items[subject]):undefined
          if(resting===undefined){
            const item=this.defs.get(subject)
            resting=item?.grip&&!heldBy(this.actor,subject)&&p.resting(subject,!!s.settling?.[k]||settled.has(k))?p.extent(item):null
          }
          if(resting?.every((r,i)=>Math.abs(pos[i]-z.p[i])+r<=z.zone!.size[i]*.5+.014)){
            if(!settled.has(k)){
              // Support must persist across more than a transient rebound.
              // Checkpoints retain the exact progress of a pending delivery.
              const ticks=(s.settling?.[k]??0)+1
              if(ticks<REST_TICKS){(settling??={})[k]=ticks;continue}
              this.emit('zone.settled',subject,z.id,undefined,entry?.id??this.causes.items[subject])
            }
            rested.push(k)
          }
        }else if(was)this.emit('zone.exited',subject,z.id,undefined,subject==='player'?this.travelled:this.causes.items[subject])
      }
    }
    s.inside=next;s.settled=rested
    if(settling)s.settling=settling
    else if(s.settling)delete s.settling
  }
  private delayed(){
    const s=this.state
    if(this.ruleFault){
      const trigger=this.causes.rule
      this.emit('rule.limit',this.ruleFault,undefined,trigger?{reason:trigger.reason}:undefined,trigger?.event)
      this.ruleFault=null;delete this.causes.rule
    }
    if(!s.timers.length)return
    const timers=s.timers;s.timers=[]
    this.origin='rule'
    for(const job of timers){
      if(job.at>s.tick){s.timers.push(job);continue}
      const op=job.effect
      this.current=job.cause
      const meta={depth:job.depth,rule:job.rule}
      switch(op.op){
        case 'season':this.season(op.value,job.depth);break
        case 'weather':this.changeWeather(op.mode,op.seconds,job.depth);break
        case 'notice':this.emit('ui.notice',job.rule,undefined,{...meta,text:op.text});break
        case 'measure':case 'increment':case 'flag':{
          const previous=s.flags[op.key]
          const value=op.op==='flag'?op.value:op.op==='measure'?job.sample!:(Number(previous)||0)+op.amount
          if(op.op==='measure'&&typeof previous==='number'&&
             (previous===value||op.keep==='max'&&previous>job.sample!||op.keep==='min'&&previous<job.sample!))break
          s.flags[op.key]=value
          if(op.key.startsWith('layout.'))this.physics.applyLayouts(s.flags)
          this.emit('state.changed',job.rule,undefined,{...meta,key:op.key,value});break
        }
        case 'signal':this.emit(op.type,op.subject??job.rule,op.target,meta);break
        case 'gate':{
          const panel=s.gates[op.entity]
          panel.mode=op.mode
          panel.cause=this.emit('gate.requested',op.entity,job.rule,{...meta,mode:op.mode}).id
          break
        }
      }
    }
    this.current=undefined
  }
  private progress(events:readonly Fact[]){
    const s=this.state,a=this.challenge,c=s.challenge
    if(!a||!c)return
    if(a.zone&&!this.inside(a.zone)){
      this.stopAction('cancelled',events.find(e=>e.type==='zone.exited'&&e.subject==='player'&&e.target===a.zone)?.id)
      return
    }
    if(a.timeLimit&&s.tick-c.start>=a.timeLimit*HZ){this.stopAction('expired');return}
    for(const e of events){
      // Commands from another task can share this tick. Only consume
      // events that occurred after this instance actually started.
      if(e.id<=(c.cause??0))continue
      const step=a.steps?.[c.stage]
      if(step){
        // Test relationships after contact, grip transfer and basket sensing.
        // A guard observes the shared world. It cannot alter ordinary play.
        if(!matches(e,step.on)||step.inside&&!this.inside(step.inside)||
           step.riding!==undefined&&step.riding!==!!s.actor.riding||
           step.holding&&!heldBy(s.actor,step.holding)||
           step.inBasket&&this.loads.get(step.inBasket.item)!==step.inBasket.vehicle)continue
        c.stage++;c.count++
        const hit=this.emit('activity.waypoint',a.id,e.target??e.subject,{stage:c.stage,label:step.label},e.id)
        if(c.stage>=a.steps!.length){this.stopAction('completed',hit.id);break}
        this.guideActivity(a)
      }else if(a.route&&e.type==='zone.entered'&&e.subject==='player'&&a.route[c.stage]===e.target){
        c.stage++
        const hit=this.emit('activity.waypoint',a.id,e.target,{stage:c.stage},e.id)
        if(c.stage>=a.route.length){this.stopAction('completed',hit.id);break}
        this.guideActivity(a)
      }else if(a.progress&&matches(e,a.progress)){
        c.count++
        const hit=this.emit('activity.progress',a.id,e.subject,{count:c.count},e.id)
        if(c.count>=(a.goal??1)){this.stopAction('completed',hit.id);break}
      }
    }
  }
  private lost(p:Vec){
    const grid=this.physics.stream?.data
    return p[1]<(grid?grid.height(p[0],p[2])-18:this.defs.get(this.def.spawn)!.p[1]-20)
  }
  private contacts(before:Map<string,Vec>){
    const s=this.state,p=this.physics,a=s.actor
    for(const id of p.dynamic){
      const e=this.defs.get(id)!,pos=p.p(id)
      if(this.lost(pos)){
        if(heldBy(a,id)){
          if(a.device?.offhand)this.releaseOne(id)
          else this.release()
        }
        p.warp(id,e.p,e.body?.rotation?euler(e.body.rotation):yawQ(e.yaw??0));this.emit('item.recovered',id,undefined,undefined,this.causes.items[id])
        delete this.causes.items[id];continue
      }
      if(e.body?.shape!=='ball'||id===a.held)continue
      for(const ring of this.rings){
        if(scored(e,ring,before.get(id)!,pos)){
          const points=(s.points[ring.id]??0)+1
          s.points[ring.id]=points
          this.emit('ring.scored',id,ring.id,{count:points},this.causes.items[id])
        }
      }
    }
    if(s.returnAt&&s.tick>=s.returnAt){
      const item=this.challenge?.item
      const zone=this.challenge?.zone
      if(item&&!a.held&&!a.seated&&!a.riding&&!a.transition&&(!zone||this.inside(zone)))this.supply(item)
      s.returnAt=0
    }
  }
  /** Derived from physical transforms, never graphics. Restoring a save
   * in water therefore cannot fire a second entry event or splash. */
  waterContacts(){
    const p=this.physics,a=this.actor,s=this.state
    const contacts=new Map<string,Splash>()
    if(!p.water.bodies.length)return contacts
    const actor=p.water.at(a.p[0],a.p[2],a.p[1])
    if(actor)contacts.set('player',splash(actor,a.p,a.v))
    if(!this.waterParking){
      this.waterParking=new Set()
      for(const e of this.rides){
        const [x,y,z]=vehicleFoot(e.p,e.ride!,e.yaw??0,e.ride!.parkPitch??0)
        if(p.water.at(x,z,y))this.waterParking.add(e.id)
      }
    }
    const readVehicle=(id:string)=>{
      const v=s.vehicles[id]
      const base=vehicleFoot(p.p(id),this.defs.get(id)!.ride!,v.yaw,v.pitch,v.roll)
      const q=p.water.at(base[0],base[2],base[1])
      if(q)contacts.set(id,splash(q,base,mul(forward(v.yaw,v.pitch),v.speed)))
    }
    for(const id of this.waterParking)readVehicle(id)
    for(const id of p.fleet.displaced)if(!this.waterParking.has(id))readVehicle(id)
    for(const id of p.dynamic){
      const wet=displacement(p,this.defs.get(id)!)
      if(wet)contacts.set(id,splash(wet.sample,wet.base,p.velocity(id)))
    }
    return contacts
  }
  private sampleWater(before:Map<string,Splash>){
    const a=this.actor,previous=a.water,after=this.waterContacts()
    this.wakes.record(this.state.tick,before,after)
    const contact=immersion(this.physics,a)
    if(contact)a.water=contact
    else delete a.water
    const cause=(id:string)=>this.travelled??(id==='player'?this.causes.jump:
      this.causes.items[id]??this.state.vehicles[id]?.coast?.cause)
    for(const [id,wet] of before)if(after.get(id)?.id!==wet.id)
      this.emit('water.exited',id,wet.id,{...wet},cause(id))
    let entry:number|undefined
    for(const [id,wet] of after)if(before.get(id)?.id!==wet.id){
      const event=this.emit('water.entered',id,wet.id,{...wet},cause(id))
      if(id==='player')entry=event.id
    }
    if(contact?.swimming&&!previous?.swimming)
      this.emit('swim.started','player',contact.id,{level:contact.level},entry??cause('player'))
    if(previous?.submerged&&(!contact?.submerged||contact.id!==previous.id)){
      this.emit('dive.ended','player',previous.id,
        {level:previous.level,depth:contact?.id===previous.id?contact.depth:0,vertical:a.v[1]},this.causes.dive)
      delete this.causes.dive
    }
    if(contact?.submerged&&(!previous?.submerged||previous.id!==contact.id))
      this.causes.dive=this.emit('dive.started','player',contact.id,
        {level:contact.level,depth:contact.depth,vertical:a.v[1]},this.causes.stroke??entry??cause('player')).id
    if(previous?.swimming&&contact?.swimming&&previous.id===contact.id&&previous.submerged===contact.submerged&&!this.travelled){
      const beat=strokeAt(a,this.state.tick)
      if(beat)this.emit('swim.stroke','player',contact.id,beat,this.causes.stroke??cause('player'))
    }
    if(!a.motion.vertical)delete this.causes.stroke
    if(previous?.swimming&&!contact?.swimming)
      this.emit('swim.ended','player',previous.id,{level:previous.level},cause('player'))
  }
  // Optional locomotion provider. The world keeps command processing,
  // streaming, contacts and destinations on the normal simulation clock.
  movement?:{vehicle?:()=>string|undefined,tick:(travelled:boolean)=>Vec}
  step(){
    if(this.stepping)throw Error('A world cannot be stepped recursively')
    this.stepping=true
    try{
      const s=this.state,p=this.physics,a=s.actor
      this.travelled=undefined
      const resting=a.grounded&&!a.motion.forward&&!a.motion.right&&!a.v[0]&&!a.v[2]&&!a.transition&&!a.righting
      const water=p.water.bodies.length?this.waterContacts():undefined
      s.tick++;this.recording.ticks++
      this.origin='system';this.current=undefined
      this.delayed()
      if(s.parcel)this.tickDelivery()
      const requests=this.queue;this.queue=[]
      for(const req of requests){
        const {cmd,origin}=req
        if(this.recording.steps.length<200000)this.recording.steps.push({...req,tick:this.recording.ticks})
        else this.recording.truncated=true
        this.origin=origin
        const kick=cmd.type==='move'&&cmd.vertical&&Math.sign(cmd.vertical)!==Math.sign(a.motion.vertical??0)
        const quiet=cmd.type==='look'||cmd.type==='move'&&!kick||cmd.type==='charge'
        const target='id' in cmd?cmd.id:undefined
        this.current=quiet?undefined:this.emit('command.requested','player',target,{cmd:cmd.type}).id
        const error=this.apply(cmd)
        if(error)this.emit('command.rejected','player',target,{cmd:cmd.type,reason:error})
        else if(!quiet)this.emit('command.accepted','player',target,{cmd:cmd.type})
        this.current=undefined
      }
      this.origin='physics'
      this.society.before(id=>this.supply(id),id=>this.grab(id),()=>this.release())
      this.football.before()
      if(!this.movement)this.posture()
      if(a.loading)this.stepLoading()
      this.gates()
      // Advance already detached bodies once, before any new release.
      for(const machine of this.rides){
        const tail=s.vehicles[machine.id].tail
        if(tail)this.moveTail(machine,tail)
        const active=s.vehicles[machine.id].coast
        if(active?.slide)this.passiveSlide(machine)
        else if(active)this.drive(machine.id)
      }
      // Scheduled vehicles have their own controls and do not consume the
      // player's action, camera or navigation. Never move during a transfer.
      for(const id of services.keys()){
        const v=s.vehicles[id]
        if(v?.curb){
          advanceTraffic(this,id)
          if(v.curb?.relief){
            returnWheel(this,id,()=>this.emit('shuttle.driver',id,id+'.driver',{seat:'00'}).id)
            if(!v.service)continue
          }
        }
        if(!v||v.coast||v.fall||a.riding===id)continue
        if(!v.service&&!v.speed&&a.transition?.host!==id&&stopAt(id,p.p(id),v.yaw)){
          const onDuty=this.emit('shuttle.driver',id,id+'.driver',{seat:'00'})
          startService(this,id,onDuty.id)
        }
        if(v.service)this.rideShuttle(id)
      }
      const depart=a.tether&&!a.flight?[...a.p] as Vec:undefined
      let step:Vec|undefined
      const transferring=a.transition,lifting=a.righting
      if(this.movement)step=this.movement.tick(!!this.travelled)
      else if(lifting)step=this.advanceLift(lifting)
      else if(transferring)this.animateTransfer(transferring)
      else if(a.riding)this.drive(a.riding)
      else if(!a.seated&&!s.collection?.lifting)step=this.walk()
      // Resolve once both participants have proposed their next pose. A
      // newly displaced vehicle never also consumes one of this tick's steps.
      if(this.collisions.length)this.trafficResponse()
      const movement=step?HZ*Math.hypot(step[0],step[2]):0
      const held=a.held?this.defs.get(a.held)!:null
      const heading=held?this.gripYaw(held):0
      const lift=s.collection?.lifting
      const toward=lift?look(a.p,p.p(lift.id)):undefined
      const mount=toward!==undefined?wave((a.facing?.yaw??a.yaw)+clamp(wave(toward-(a.facing?.yaw??a.yaw)),-.16,.16)):transferring?transferSample(transferring).body:a.riding?s.vehicles[a.riding].yaw:a.seated?.yaw
      const receiving=s.social?.intro?.handoff
      const reaching=!!receiving&&!held&&movement<.13&&plane(a.p,s.social!.people[receiving.host].p)<1.85
      const approachCourt=s.badminton?.entry&&!a.motion.forward&&!a.motion.right&&movement>.43
      const turned=!this.movement&&!lifting&&advanceFacing(a,movement,mount,held?.body?.shape==='box'?turnSpeed(held.body.size):undefined,reaching,
        approachCourt?Math.atan2(-a.v[0],-a.v[2]):undefined)
      if(turned)this.emit('actor.turned','player',undefined,turned)
      if(a.device){
        moveDevice(a)
        const d=a.device,m=d.pass
        if(m&&s.tick-m.at===passTicks/2){
          d.side=opposite(m.from)
          this.emit('grip.swapped','player',d.id,{hand:d.side},m.cause)
        }
        if(m&&s.tick-m.at>=passTicks)delete d.pass
        if(d.feed)this.advanceFeed()
      }
      if(a.held)this.pull(a.held,step??zero(),heading)
      if(a.device?.offhand)this.pull(a.device.offhand.id,step??zero(),heading)
      if(water)for(const id of p.dynamic)if(!heldBy(a,id))floatBody(p,this.defs.get(id)!)
      const before=new Map(p.dynamic.map(id=>[id,p.p(id)] as const))
      const speeds=new Map(p.pushables().map(id=>[id,p.velocity(id)]))
      if(s.collection)advanceCollection(s,p,this.emit.bind(this),a.riding?this.defs.get(a.riding):undefined)
      const frames=this.falling()
      p.baskets.sync(s.vehicles)
      p.step((i,j,strike)=>{
        if(s.football)this.football.contact(i,j)
        const id=speeds.has(i)?i:j,target=i===id?j:i
        const velocity=speeds.get(id)
        if(!velocity)return
        if(s.social?.match)this.society.contact(i,j,norm(velocity))
        // The motor may already report a stop. The solver saw the actual
        // kinematic displacement completed before the obstruction.
        const body=p.object(target)
        const relative=delta(velocity,speeds.get(target)??(body?.isKinematic()?vec(body.linvel()):zero()))
        this.impact(id,target,relative,strike,i!==id)
      },!!a.riding&&!a.transition)
      if(frames)this.fallen(frames)
      if(a.riding&&!a.transition){
        const v=s.vehicles[a.riding]
        const r=this.defs.get(a.riding)!.ride!
        a.p=pilot(vehicleFoot(p.p(a.riding),r,v.yaw,v.pitch,v.roll),r,v)
      }else if(a.seated&&!a.transition&&s.vehicles[a.seated.host]?.service){
        const point=this.seats.resolve(a.seated.slot)!
        a.p=point.p;a.seated.yaw=point.yaw
      }else if(!a.seated&&!a.transition)a.p=p.foot()
      if(!a.seated&&!a.transition&&!a.righting&&!a.riding&&a.grounded&&s.tick%200===0&&!p.waterAt(a.p)&&p.canStand(a.p))s.lastSafe=this.view
      // A low vehicle can be on a valid lower deck. Height alone must
      // never eject its driver or send the vehicle home.
      if(!this.movement&&!a.riding&&this.lost(a.p)){
        if(a.held)this.release()
        this.detach('recovery');delete a.flight
        a.p=[...s.lastSafe.p];a.facing=face(a.yaw);a.v=zero();a.motion=rest()
        p.place(a.p);this.emit('actor.recovered')
      }
      if(a.preferred&&plane(a.p,this.hotspot(this.defs.get(a.preferred)!))>2.82)delete a.preferred
      if(a.arrivalAim&&!arrivalActive(a,s.tick))delete a.arrivalAim
      this.contacts(before)
      this.football.after(before)
      if(a.device?.pending)this.operate()
      for(const e of this.tools)if(e.grip?.feed?.pattern==='carousel'&&a.device?.feed?.id!==e.id&&
        s.tick-(s.devices?.[e.id]?.last??-HZ)<=Math.ceil(.152*HZ))
        p.moveRounds(e,indexOfRound(s,e))
      this.cargoEvents()
      if(water)this.sampleWater(water)
      this.airTrack(depart)
      if(step)this.footsteps(step,movement,resting&&!!(a.motion.forward||a.motion.right))
      if(s.badminton)this.rally()
      else if(a.racket?.cause&&held?.id===a.racket.id&&held.body?.shape==='box'){
        const id=a.racket.id,cause=a.racket.cause
        for(const {type,...fields} of practiceStep(a,s.tick,{p:p.p(id),q:p.q(id)},held.body.size,
          (from,to,r)=>p.cast(from,to,r,['player',id],false,undefined,true))){
          this.emit(type,'player',id,fields,cause)
        }
      }
      if(s.benchReturn){
        const r=s.benchReturn,seat=this.singlesSeat
        // A transfer to a different district can end the visual part of
        // the walk. Never retire it in the hall or behind a turned camera.
        if(!seat||plane(a.p,seat.p)>125||s.tick-r.since>=benchDuration(r,seat)){
          if(seat&&!r.declined)this.emit('badminton.returned',this.singlesHost!.id,
            this.singlesHost!.court!.partner!.id,{seat:seat.slot},r.cause)
          delete s.benchReturn
        }else if(!r.declined&&r.rise===undefined){
          const step=benchMotion(r,seat,s.tick)
          this.partnerStep(r,step.p,mul(forward(step.yaw),step.speed),step.yaw,r.cause)
        }
      }
      this.sensors();this.environment()
      if(a.destination&&(!s.challenge||this.causes.navigation)&&this.space.arrived(a.destination)){
        this.emit('navigation.arrived','player',a.destination,undefined,this.causes.navigation)
        if(this.causes.navigation&&this.defs.get(a.destination)?.ride&&!a.riding&&!a.held&&!a.seated&&!a.transition)
          a.arrivalAim={id:a.destination,p:[...a.p],yaw:a.yaw,pitch:a.pitch,tick:s.tick}
        a.destination=null;delete this.causes.navigation
      }
      this.rhythm.step(this)
      const first=this.events.flush()
      const terminal=this.society.observe(first)
      this.origin='system'
      const events=[...first,...this.events.flush()]
      if(terminal)this.stopAction(terminal,events.filter(e=>e.type==='scrimmage.tagged').at(-1)?.id)
      else this.progress(events)
      const completed=[...events,...this.events.flush()]
      if(s.mission&&!activeMission(this,s,s.mission)){
        const end=completed.find(f=>(f.subject===s.mission||f.target===s.mission)&&
          /\.(completed|cancelled|expired)$/.test(f.type))??
          completed.find(f=>f.type==='mentor.ended'||f.type==='badminton.finished'||f.type==='badminton.ended')
        this.trackMission(undefined,end?.type.split('.')[1]??'ended',end?.id)
        completed.push(...this.events.flush())
      }
      this.ruleFault=this.rules.schedule(s,completed,this.causes)
      const tasks=this.society.errands
      if(tasks.dirty||this.society.stories.dirty||completed.some(f=>f.type==='football.organising'||f.type==='football.invited'||f.type==='football.ended'||f.type.startsWith('mentor.')||f.type==='resident.asked'||f.type==='resident.replied'&&f.data?.topic)){
        tasks.dirty=false;this.society.stories.dirty=false
        this.events.retain([...this.society.causes(),s.football?.cause])
      }
      return completed
    }finally{this.stepping=false}
  }
  advance(ticks:number){
    if(!Number.isInteger(ticks)||ticks<0||ticks>360000)throw Error('Invalid step count')
    for(let i=0;i<ticks;i++)this.step()
  }
  nearby(radius=6,center=this.actor.p){
    return this.def.entities.filter(e=>this.society.active(e.id)&&(!e.footballer||this.football.active(e.id))&&!this.physics.stored.has(e.id)).map(e=>({id:e.id,name:e.name,distance:dist(this.position(e.id),center),
      p:[...this.position(e.id)] as Vec,capabilities:Object.keys(e).filter(k=>['ride','seat','zone','grip','slide','ring','anchor','plot','water','resident','pitch','footballer'].includes(k))}))
      .filter(o=>o.distance<=radius).sort((x,y)=>x.distance-y.distance)
  }
  explain(id=this.blocked){
    if(!id)return null
    return structuredClone({id,definition:this.defs.get(id)??this.apps.find(id)??
      this.def.actions.find(a=>a.id===id)??this.def.rules.find(r=>r.id===id)??this.def.paths.find(r=>r.id===id)??this.seats.resolve(id)??this.physics.stream?.data.cover?.inspect(id),source:this.def.index[id],references:this.def.refs[id]??[],
      events:this.events.since(Math.max(0,this.events.seq-200)).events.filter(x=>x.subject===id||x.target===id).slice(-12)})
  }
  save():Save{
    const objects=Object.fromEntries(this.physics.mutable.map(k=>[k,this.physics.pose(k)]))
    const s=this.state
    const parents=this.events.ancestors([this.causes.rule?.event,s.actor.righting?.cause,s.actor.device?.pending?.cause,s.actor.device?.feed?.cause,s.actor.device?.pass?.cause,s.football?.cause,s.badminton?.cause,s.actor.racket?.cause,s.actor.stance?.cause,s.actor.tether?.cause,s.actor.tether?.next?.cause,s.actor.tether?.other?.cause,s.challenge?.cause,s.actor.transition?.cause,s.weather.cause,
      s.actor.dribble?.cause,s.actor.dribble?.pending?.cause,s.actor.loading?.cause,s.badminton?.cause,s.benchReturn?.cause,
      ...this.society.causes(),...Object.values(s.vehicles).flatMap(v=>[v.coast?.cause??v.fall?.cause,v.tail?.cause,v.service?.cause]),
      this.causes.navigation,this.causes.jump,this.causes.stroke,this.causes.dive,...Object.values(this.causes.items),
      ...Object.values(s.gates).map(d=>d.cause),...s.timers.map(t=>t.cause)])
    return {format:1,version:this.def.version,compatibility:this.def.compatibility,map:this.def.id,seq:this.events.seq,state:structuredClone(this.state),objects,transient:{parents,jam:this.jam,causes:structuredClone(this.causes),impacts:{...this.impacts},blocked:this.blocked,ruleFault:this.ruleFault}}
  }
  compatibility(input:Save){
    if(input?.format!==1||input.map!==this.def.id)return 'incompatible'
    if(input.version===this.def.version)return 'exact'
    if(this.def.compatibility&&input.compatibility===this.def.compatibility)return 'presentation'
    if(this.def.upgrades?.some(u=>u.from.includes(input.compatibility??'')))return 'upgrade'
    return 'incompatible'
  }
  // Explicit player migration only. Transactions and recordings still
  // require the complete original version, even for a visual rebuild.
  resume(input:Save,options?:RestoreOptions){
    const kind=this.compatibility(input)
    if(kind==='incompatible')throw Error('incompatible-save')
    if(kind==='upgrade'){
      const trial=new World(this.def)
      try{this.load(upgrade(trial,input,options))}finally{trial.dispose()}
    }else this.load({...input,version:this.def.version})
    return kind
  }
  load(input:Save){
    if(this.stepping)throw Error('busy')
    const data=validateSave(this,input)
    const p=this.physics,s=data.state,a=s.actor
    for(const e of this.tools)if(capacity(e)){
      p.loadRounds(e,reading(s,e.id).spent)
      p.moveRounds(e,indexOfRound(s,e),exchange(e,s)?.offset)
    }
    for(const e of this.rides)if(s.vehicles[e.id].fall)p.ensure(data.objects[e.id].p)
    this.society.restore(s.social,s.tick)
    this.football.restore(s.football)
    for(const e of this.rides)if(e.ride!.basket?.tailgate)p.moveTail(e.id,tailShape(e,s.vehicles[e.id].tail?.step??0))
    p.applyLayouts(s.flags)
    p.primeRestore(a.p,data.objects)
    const old=this.actor.seated?.host??this.actor.transition?.host
    if(old)p.reserve(old,false)
    if(this.actor.held)p.hold(this.actor.held,false)
    if(this.actor.device?.offhand)p.hold(this.actor.device.offhand.id,false)
    this.sensorBounds.clear();this.sensorRevision=-1
    this.rhythm.active=undefined
    this.state=s;this.queue=[];this.collisions.length=0;this.steering=undefined
    p.fleet.damaged.clear()
    for(const e of this.rides)if(peakDamage(s.vehicles[e.id]))p.fleet.noteDamage(e.id,true)
    this.causes=data.transient?.causes??{items:{}}
    this.blocked=data.transient?.blocked??null;this.impacts=data.transient?.impacts??{}
    this.jam=data.transient?.jam??0;this.ruleFault=data.transient?.ruleFault??null
    for(const k of p.mutable){
      if(p.stored.has(k))continue
      const v=data.objects[k],drive=s.vehicles[k]
      if(drive&&(drive.fall||p.leaning.has(k))){
        p.balance(this.defs.get(k)!,drive.fall?.phase??'upright',drive.steer)
        p.warp(k,v.p,v.q,v.v,v.spin,v.sleep)
        continue
      }
      // Kinematic velocities are a consequence of consecutive poses.
      // A zero-time terrain refresh can clear those velocities. Avoid a
      // second quaternion normalisation for an identical parked pose.
      if((drive||p.wheelieBins.has(k)||k===patrol)&&dist(v.p,p.p(k))===0){
        const same=p.q(k)
        if(v.q.every((x,i)=>x===same[i]))continue
      }
      p.warp(k,v.p,v.q,v.v,v.spin,v.sleep)
    }
    for(const m of Object.values(s.social?.people??{}))if(m.handling?.held)p.hold(m.handling.item,true)
    const donor=s.social?.loan??s.social?.intro?.handoff
    if(donor&&donor.taken===undefined)p.hold(donor.item,true)
    const receipt=s.social?.errands?.exchange
    if(receipt&&this.society.errands.holds(receipt.item))p.hold(receipt.item,true)
    if(a.held)p.hold(a.held,true)
    if(a.device?.offhand)p.hold(a.device.offhand.id,true)
    if(a.held&&isLoose(a.dribble))p.object(a.held).setGravityScale(1,true)
    const support=a.seated?.host??a.transition?.host
    if(support)p.reserve(support,true)
    p.setRiding(!!(a.riding||a.seated||a.transition),this.passengerHeight());p.place(a.p)
    this.resetBaskets()
    p.refresh(a.p);p.world.propagateModifiedBodyPositionsToColliders()
    this.events.restore(data.seq,data.transient?.parents)
    this.events.retain([...this.society.causes(),s.football?.cause])
    this.wakes.clear()
    this.recording.ticks=0;this.recording.steps=[];delete this.recording.truncated;this.recording.base=this.save()
  }
  dispose(){this.physics.dispose()}
}

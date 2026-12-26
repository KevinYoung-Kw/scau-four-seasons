import {isPortraitPatch,type Portrait} from '../content/portrait'
import type {Effect,Vec,Quat} from '../content/schema'
import type {Parcel} from '../systems/delivery'
import {bottoms,shoes,headwear,headColors,pinSides} from '../systems/garments'
import {models,outfits,digestId,type Persona} from '../systems/persona'
import type {Stance} from '../systems/stance'
import type {Badminton,BadmintonShot} from '../systems/badminton'
import type {Dribble,DribbleMode} from '../systems/dribble'
import type {Facing} from '../systems/facing'
import type {Origin,Fact} from './events'
import {isPace,type Pace} from '../systems/clock'
import {isClimate,isSeason,type Season,type Climate,type Weather} from '../systems/weather'
export const REST_TICKS=5
export const HZ=90,DT=1/HZ, HEIGHT=1.76, RADIUS=.29,EYE=1.61,G=9.81
export type Cmd =
 | {type:'rhythm';op:'play'|'previous'|'next'|'level'|'pause'|'resume'|'menu'|'exit'|'down'|'up';lane?:number}
 | {type:'tether';op:'cast'|'transfer'|'release';aim?:Vec;hand?:'left'|'right'}
 | {type:'visit';p:Vec;yaw:number;pitch?:number}
 | {type:'talk';id:string;choice?:string}
 | {type:'order';id:string;partner?:string}
 | {type:'parcel';op:'collect'|'cancel'}
 | {type:'equip';id:string;hand?:'left'|'right';partner?:string}
 | {type:'drop';hand?:'left'|'right'}
 | {type:'swap'}
 | {type:'aim';raised:boolean}
 | {type:'activate'|'reload';hand?:'left'|'right'}
 | {type:'zoom';value:number}
 | {type:'crouch';low:boolean}
 | ({type:'appearance'}&Partial<Persona>)
 | {type:'portrait';id:string;appearance:Partial<Portrait>|null;replace?:boolean}
 | {type:'football';op:import('../systems/football/state').Op;id?:string;power?:number;heading?:number;corner?:number;level?:import('../systems/football/state').Level}
 | {type:'badminton';op:'start'|'end'|'invite';id?:string;level?:import('../systems/badminton').SinglesLevel}
 | {type:'swing';shot:BadmintonShot;aim?:number}
 | {type:'bell';id?:string}
 | {type:'dribble';mode:DribbleMode;side?:-1|1}
 | {type:'move';forward:number;right:number;orient?:'travel'|'view';vertical?:number;sprint?:boolean;brake?:boolean}
 | {type:'look';yaw:number;pitch:number}
 | {type:'stand';at?:number|'cancel'}
 | {type:'toggleTow'|'unhook'|'jump'|'use'|'back'|'dismount'|'stow'|'cancel'|'unmark'|'untrack'|'recover'|'serve'}
 | {type:'summon';id:string;pickup?:number|'cancel'|'hail';keepRoute?:boolean}
 | {type:'right'|'sit'|'grab'|'load'|'ride'|'recoverRide'|'repairRide'|'travel'|'action'|'mark'|'track'|'invoke';id:string}
 | {type:'panel';id:string;open:boolean}
 | {type:'charge';value:number}
 | {type:'throw';charge:number;assist?:boolean}
 | {type:'turn';radians:number}
 | {type:'cycle';pace:Pace}
 | {type:'time';hour:number}
 | {type:'season';value:Season}
 | {type:'weather';mode:Climate;seconds?:number}
 | {type:'pin';p:Vec}
 | {type:'debug.pose';p:Vec;yaw:number;pitch?:number}
 | {type:'debug.place';id:string;p:Vec;yaw?:number;velocity?:Vec}
 | {type:'debug.gate';id:string;mode:GateMode}
export type Request={cmd:Cmd;origin:Origin}
export type Recording={version:string;base?:Save;ticks:number;truncated?:boolean;steps:Array<Request&{tick:number}>}
export type Motion={forward:number;right:number;orient?:'travel'|'view';vertical?:number;sprint:boolean;brake:boolean}
export type GateMode='auto'|'open'|'closed'
export type Door={fraction:number;until:number;mode:GateMode;dir:number;blocked:string|null;cause?:number}
export type Position={p:Vec;yaw:number;pitch:number}
export const columnTicks=234,cabinTicks=164
export type Transition={
  host:string; id:string; kind:'mount'|'dismount'|'sit'|'stand'; walk:Vec; corner?:Vec; via:Vec; dock:Vec
  /** Fraction of the authored opening arc admitted by the parked surroundings. */
  cabin?:true; column?:true; passenger?:true; swing?:number; cart?:true; inCart?:true; flank?:Vec
  /** Signed launch speed when leaving a moving support. A rider returning
   * with a helmet can skip the saddle pickup. */
  rolling?:number; equipped?:boolean; personal?:true
  side:number; yaw:number; initialYaw:number; initialBody?:number; initialPitch:number; index:number; duration:number; cause?:number; reversing:boolean; blocked?:string
}
export type Occupancy={host:string;slot:string;yaw:number;height:number;depth:number}
/** Height of the fluid surface in world space and feet below that surface.
 * The simulation owns these values. They are never sampled from a shader. */
export type Immersion={id:string;level:number;depth:number;swimming:boolean;submerged?:true}
export type Actor=Position & {flight?:import('../systems/tether').Flight;tether?:import('../systems/tether').Tether;stance?:Stance;stride?:number;water?:Immersion;preferred?:string;helmet?:string;v:Vec;facing?:Facing;grounded:boolean;held:string|null;riding:string|null;seated:Occupancy|null;transition:Transition|null;turn:number;
  device?:import('../systems/handheld').Handheld
  loading?:import('../systems/freight').Loading
  righting?:import('../systems/rightBike').LiftBike
  reach?:import('../systems/reach').Reach
  racket?:import('../systems/racketPractice').PortableRacket
  arrivalAim?:Position&{id:string;tick:number};dribble?:Dribble;charge:number;lastThrow:number;returnPoint:Position|null;destination:string|null;motion:Motion}
/** Vertical hub speeds, m/s. Air bits 1 and 2 indicate an unloaded front and rear tyre. */
// A loose wheel on a loaded axle still has vertical momentum. Zero marks
// a supported wheel. Two-wheel vehicles keep the original axle state.
export type Axles={front:number;rear:number;air:number;falling?:Corners}
/** Signed rolling distance at the four contact patches, keyed FL FR RL RR. */
export type Corners=[number,number,number,number]
/** A foot-propelled ride is an occupied cart, never a second body. */
export type CartSeat={phase:number;side:-1|1;power:number;drag:number;brake:number;reverse?:true}
export type Vehicle={damage?:number[];curb?:import('../systems/shuttleFoot').PlatformTraffic;service?:import('../systems/shuttleService').Service;tail?:{step:number;open:boolean;cause:number;blocked?:string};cartSeat?:CartSeat;fall?:import('../systems/balance').TipState;engine?:import('../systems/powertrain').DriveShaft;springs?:Corners;corners?:Corners;casters?:[number,number];crank?:number;lastUsed?:number;lastScrape?:number;axles?:Axles;coast?:{cause:number;slide?:{x:number;z:number;spin:number;source:string}};speed:number;odometer:number;wheelTravel:number;frontTravel:number;support:number;pitch:number;roll:number;side:number;steer:number;steerRate:number;yaw:number;lastBell:number}
export type Challenge={id:string;start:number;count:number;stage:number;cause?:number}
export type Causes={items:Record<string,number>;navigation?:number;jump?:number;stroke?:number;dive?:number;
  rule?:{event:number;reason:'depth'|'timers'}}
export type Delayed={at:number;rule:string;effect:Effect;cause:number;depth:number;sample?:number}
export type Pose={p:Vec;q:Quat;v:Vec;spin:Vec;sleep:boolean}
export type TravelState={collection?:import('../systems/collection').Collection;tick:number;actor:Actor;hour:number;weather:Weather;pin:Vec|null;gates:Record<string,Door>;vehicles:Record<string,Vehicle>;
  flags:Record<string,number|boolean>;timers:Delayed[];cooldowns:Record<string,number>;inside:string[];settled:string[];settling?:Record<string,number>;
  mission?:string
  football?:import('../systems/football/state').Match
  training?:string
  footRun?:import('../systems/football/state').RunUp&{spot:Vec}
  footwork?:import('../systems/football/state').Kick
  social?:import('../systems/community/state').Social
  parcel?:Parcel
  appearance?:Persona
  playerPortrait?:Portrait
  devices?:Record<string,import('../systems/handheld').DeviceState>
  badminton?:Badminton&{venue:string;cause:number}
  benchReturn?:import('../systems/benchReturn').BenchReturn
  points:Record<string,number>;challenge:Challenge|null;returnAt:number;lastHeld:string|null;lastSafe:Position}
export type Save={format:1;version:string;compatibility?:string;map:string;seq:number;state:TravelState;objects:Record<string,Pose>;transient?:{jam:number;blocked:string|null;impacts:Record<string,number>;ruleFault:string|null;causes?:Causes;parents?:Fact[]}}
export const rest=():Motion=>({forward:0,right:0,sprint:false,brake:false})
export const specs={
  rhythm:{op:'rhythm',lane:'pad?'},
  tether:{op:'tether',aim:'vec3?',hand:'side?'},
  crouch:{low:'boolean'},
  portrait:{id:'id',appearance:'portrait',replace:'boolean?'},
  appearance:{model:'model?',outfit:'outfit?',bottom:'bottom?',shoes:'shoes?',headwear:'hat?',headColor:'tint?',pinSide:'pinSide?',reel:'boolean?',mask:'boolean?',maskStyle:'cover?',asset:'sha256?'},
  football:{op:'football',id:'id?',power:'0..1?',heading:'radians?',corner:'-1..1?',level:'football-level?'},
  badminton:{op:'match',id:'id?',level:'singles-level?'},swing:{shot:'stroke',aim:'-1..1?'},
  order:{id:'id',partner:'id?'},parcel:{op:'parcel-op'},
  talk:{id:'id',choice:'id?'},equip:{id:'id',hand:'side?',partner:'id?'},swap:{},aim:{raised:'boolean'},activate:{hand:'side?'},reload:{hand:'side?'},zoom:{value:'1..4'},
  dribble:{mode:'dribble',side:'hand?'},
  move:{forward:'-1..1',right:'-1..1',orient:'orientation?',vertical:'-1..1?',sprint:'boolean?',brake:'boolean?'},look:{yaw:'radians',pitch:'radians'},
  jump:{},sit:{id:'id'},stand:{at:'stop?'},use:{},panel:{id:'id',open:'boolean'},grab:{id:'id'},drop:{hand:'side?'}, charge:{value:'0..1'},turn:{radians:'radians'},throw:{charge:'0..1',assist:'boolean?'},
  right:{id:'id'},load:{id:'id'},ride:{id:'id'},recoverRide:{id:'id'},repairRide:{id:'id'},dismount:{},toggleTow:{},unhook:{},stow:{},bell:{id:'id?'},summon:{id:'id',pickup:'station?',keepRoute:'boolean?'},travel:{id:'id'},visit:{p:'vec3',yaw:'radians',pitch:'radians?'},back:{},mark:{id:'id'},unmark:{},track:{id:'id'},untrack:{},
  action:{id:'id'},invoke:{id:'id'},cancel:{},recover:{},serve:{},cycle:{pace:'pace'},time:{hour:'0..24'},season:{value:'season'},weather:{mode:'weather',seconds:'0..60?'},pin:{p:'vec3'},
  'debug.pose':{p:'vec3',yaw:'radians',pitch:'radians?'},'debug.place':{id:'id',p:'vec3',yaw:'radians?',velocity:'vec3?'},
  'debug.gate':{id:'id',mode:'gate'}
} as const
export function checkCommand(cmd:unknown,debug=false):string|null{
  if(!cmd||typeof cmd!=='object'||Array.isArray(cmd))return 'invalid-command'
  const row=cmd as Record<string,unknown>,key=row.type
  if(typeof key!=='string'||!Object.hasOwn(specs,key))return 'unknown-command'
  if(key.startsWith('debug.')&&!debug)return 'debug-only'
  const spec=specs[key as keyof typeof specs]
  if(Object.keys(row).some(k=>k!=='type'&&!Object.hasOwn(spec,k)))return 'extra-field'
  for(const [k,kind]of Object.entries(spec) as [string,string][]){
    const v=row[k]
    if(kind.endsWith('?')&&v===undefined)continue
    const n=(a:unknown)=>typeof a==='number'&&Number.isFinite(a)&&Math.abs(a)<1e5
    const t=kind.replace('?','')
    const ok=t==='id'?typeof v==='string'&&/^[a-z][.a-zA-Z0-9_-]{0,99}$/.test(key==='track'?v.replace(/^badminton:/,''):v)
      :t==='portrait'?v===null||isPortraitPatch(v)
      :t==='model'?models.some(m=>m===v):t==='outfit'?outfits.some(m=>m===v):t==='sha256'?digestId(v)
       :t==='rhythm'?typeof v==='string'&&['play','previous','next','level','pause','resume','menu','exit','down','up'].includes(v)
      :t==='pad'?typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<8
      :t==='parcel-op'?v==='collect'||v==='cancel'
      :t==='pinSide'?pinSides.some(m=>m===v):t==='hat'?headwear.some(m=>m===v):t==='tint'?headColors.some(m=>m===v)
      :t==='bottom'?bottoms.some(m=>m===v):t==='shoes'?shoes.some(m=>m===v)
      :t==='station'||t==='stop'?v==='cancel'||t==='station'&&v==='hail'||typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
      :t==='cover'?v==='silk'||v==='visor'
      :t==='side'?v==='left'||v==='right'
      :t==='tether'?v==='cast'||v==='transfer'||v==='release'
      :t==='football-level'||t==='singles-level'?v==='training'||v==='friendly'||v==='challenge'
      :t==='football'?typeof v==='string'&&['practice','play','invite','start','leave','reset','shoot','pass','through','loft','challenge','call','penalty','free-kick'].includes(v)
      :t==='match'?v==='start'||v==='end'||v==='invite':t==='stroke'?v==='clear'||v==='drop'||v==='smash'
      :t==='dribble'?v==='auto'||v==='once'||v==='hold':t==='hand'?v===1||v===-1
      :t==='orientation'?v==='travel'||v==='view':t==='boolean'?typeof v==='boolean':t==='weather'?isClimate(v):t==='pace'?isPace(v):t==='season'?isSeason(v):t==='gate'?v==='auto'||v==='closed'||v==='open'
      :t==='vec3'?Array.isArray(v)&&v.length===3&&Array.from(v).every(n)
      :t==='radians'?n(v):n(v)&&Number(v)>=Number(t.split('..')[0])&&Number(v)<=Number(t.split('..')[1])
    if(!ok)return 'invalid-'+k
  }
  if(key==='rhythm'&&(row.op==='down'||row.op==='up')!==(row.lane!==undefined))return 'invalid-lane'
  if(key==='football'&&row.heading!==undefined&&!['shoot','pass','through','loft','challenge'].includes(String(row.op)))return 'unexpected-heading'
  if(key==='football'&&row.corner!==undefined&&row.op!=='shoot')return 'unexpected-corner'
  if(key==='badminton'&&row.level!==undefined&&row.op!=='start')return 'unexpected-level'
  if(key==='football'&&row.level!==undefined&&row.op!=='play')return 'unexpected-level'
  if(key==='football'&&row.power!==undefined&&row.op!=='shoot')return 'unexpected-power'
  if(key==='tether'&&row.op==='release'&&row.aim!==undefined)return 'unexpected-aim'
  if(key==='appearance'){
    if(!['model','outfit','asset','reel','mask','maskStyle','bottom','shoes','headwear','headColor','pinSide'].some(k=>row[k]!==undefined))return 'empty-appearance'
    if((row.bottom!==undefined||row.shoes!==undefined||row.headwear!==undefined||row.headColor!==undefined||row.pinSide!==undefined)&&row.model!==undefined&&row.model!=='human')return 'invalid-garment'
    if((row.mask!==undefined||row.maskStyle!==undefined)&&row.model!==undefined&&row.model!=='human')return 'invalid-mask'
    if((row.model==='custom')!==(row.asset!==undefined))return 'invalid-asset'
  }
  return null
}

// SPDX-License-Identifier: MIT
// The same vocabulary is used by the content compiler, CLI and web client.
// Descriptors name the role of the subject / target, not a specific map ID.
// Only scalar data fields can be selected in a declarative "where" clause.
import {neutral,portraitChoices,portraitRanges} from '../content/portrait'
import type {WorldDef} from '../content/schema'
import type {Origin} from './events'
import {damageFaces,damageLevels} from '../physics/vehicleDamage'
// Omit origins when producers have mixed or evolving sources. A cause
// can have a different origin: e.g. an agent drops an item, physics
// reports the impact and a rule emits a custom signal.
type Descriptor={subject:string;target?:string;fields:readonly string[];origins?:readonly Origin[];
  numbers?:readonly string[];values?:Record<string,readonly (string|number|boolean)[]>}
// Only scalar, finite fields with a stable physical meaning can feed a
// measurement. Neither dotted paths nor renderer data can be dereferenced.
const measurements=new Set(['distance','speed','height','rise','seconds','relays','ticks','length','tension',
  'odometer','charge','count','duration','hour','immersion','impulse','remaining','rally','index','stage'])
const event=(subject:string,target?:string,...fields:string[]):Descriptor=>({subject,target,fields,
  ...(fields.some(k=>measurements.has(k))?{numbers:fields.filter(k=>measurements.has(k))}:{}),
  ...(fields.includes('hand')?{values:{hand:['left','right']}}:{})})
const source=(...origins:Origin[])=>(...args:Parameters<typeof event>):Descriptor=>({...event(...args),origins})
const physics=source('physics'),effect=source('rule'),input=source('player','agent','debug')
export const signalDescriptor=effect('entity or rule','entity?','rule','depth')
const activity=event('activity','player','count','stage')
const door=event('panel','sensor')
const zone=physics('actor or item','zone')
const grip=event('player','item')
const bounce=physics('player','item','side','speed','phase')
const navigation=event('player','destination')
const command=input('player','entity?','cmd')
const stroke=physics('player','court','side','shot','reason','speed','player','opponent','rally')
const seat=event('player','slot','host')
export const catalog:Readonly<Record<string,Descriptor>>={
  'rhythm.opened':event('player','cabinet','side'),
  'rhythm.selected':event('player','cabinet','song','side','mode'),
  'rhythm.started':event('player','cabinet','song','side','bpm','count','mode'),
  'rhythm.held':event('player','cabinet','song','lane','index'),
  'rhythm.note':event('player','cabinet','song','lane','index','grade','error','combo','score'),
  'rhythm.paused':event('player','cabinet','song'),
  'rhythm.resumed':event('player','cabinet','song'),
  'rhythm.stopped':event('player','cabinet','song','side'),
  'rhythm.finished':{...event('player','cabinet','song','side','mode','score','combo','hits','perfect','misses','rank','seconds'),
    numbers:['score','combo','hits','perfect','misses','seconds']},
  'rhythm.closed':event('player','cabinet','song','reason','side'),
  'resident.invited':event('resident','player','offer','at'),
  'resident.declined':input('player','resident','offer'),
  'scrimmage.accepted':input('activity','resident','at','extra','substitute','replaced','receipt'),
  'scrimmage.signalled':input('activity','resident','node','at','word'),
  'scrimmage.partner':physics('activity','resident','node','at'),
  'scrimmage.call':physics('resident','activity','line'),
  'scrimmage.assembled':physics('activity','player','members','at'),
  'errand.accepted':event('activity','resident','kind','at'),
  'errand.changed':event('activity','player','stage','carrier'),
  'errand.cue':event('activity','resident or player','text'),
  'errand.frame':event('activity','entity','ok','reason','tip','index','distance','coverage','water','accepted'),
  'errand.noticed':event('resident','player','job','at'),
  'errand.offered':event('player','resident','job','item'),
  'errand.interrupted':event('activity','resident','item'),
  'errand.completed':event('activity','resident','seconds','kind','index'),
  'errand.cancelled':event('activity','player','stage'),
  'mentor.began':event('resident','player','why','practice','ring','ball','at'),
  'mentor.demonstrated':event('resident','ring','at'),
  'mentor.watching':event('resident','item','ring','at','distance'),
  'mentor.feedback':event('resident','item','ring','made','verdict','text','trend','side','depth','contact','count','streak','hits'),
  'mentor.pair':event('resident','player','ring','hits'),
  'mentor.ended':event('resident','player','reason','count','hits'),
  'resident.asked':input('player','resident','topic','label','choice'),
  'resident.replied':event('resident','player','line','text','offer','at','page','story','topic','choice','turn','variant'),
  'story.chosen':input('player','activity','speaker','page','choice','label','next','variant'),
  'story.spoken':event('resident','activity','text'),
  'story.arrived':physics('activity','resident','at'),
  'story.completed':input('activity','resident','page','ending'),
  'resident.portrait':physics('player','resident','camera','distance','hour','index','at'),
  'resident.jumped':physics('resident','collider','reason','at','lead'),
  'resident.footstep':physics('resident','collider','at','surface','foot','speed','longitudinal','lateral'),
  'resident.intent':physics('resident','focus','from','to','reason'),
  'resident.offered':physics('resident','item','at','activity'),
  'resident.handed':physics('resident','item','at','activity','receiver'),
  'resident.received':physics('resident','item','at'),
  'resident.returned':physics('resident','item','at','velocity'),
  'resident.released':physics('resident','item','reason'),
  'scrimmage.started':event('activity','player','seconds','points','extra','substitute','replaced','receipt'),
  'scrimmage.launched':physics('resident','item','at','velocity','remaining','index'),
  'scrimmage.reloading':physics('resident','item','ticks'),
  'scrimmage.tagged':physics('actor','actor','round','team','jade','amber','at','index'),
  'scrimmage.interrupted':event('activity','player','reason'),
  'scrimmage.finished':event('activity','player','jade','amber','reason','winner','seconds','substitute','replaced','receipt'),
  'football.drill':input('player','pitch','kind'),
  'football.deflected':event('footballer','ball','field','team'),
  'football.foul':event('footballer','footballer','field','team','kind','at'),
  'football.practice':event('player','ball','field','on'),
  'football.gathered':event('pitch','ball','minutes','players'),
  'football.invited':input('player','pitch'),'football.organising':input('player','pitch'),
  'football.started':event('pitch','ball','minutes','players','level'),
  'football.kick':event('footballer','ball','kind','receiver','team','speed','field','at'),
  'football.save':event('footballer','ball','team','field'),
  'football.goal':event('pitch','ball','team','scorer','home','away','practice','x','y','side','at'),
  'football.restart':event('pitch','ball','team','kind','server'),
  'football.called':input('player','pitch'),'football.whistle':event('pitch','ball','reason'),
  'football.finished':event('pitch','ball','home','away','reason'),
  'football.ended':event('player','pitch','reason'),
  'football.returned':event('player','ball','field'),
  'badminton.ready':event('player','court','level'),
  'badminton.returned':event('court','partner','seat'),
  'badminton.invited':input('player','court','partner'),
  'badminton.started':input('player','court','level'),'badminton.ended':event('player','court','reason','player','opponent','rally'),
  'badminton.hit':stroke,'badminton.missed':stroke,'badminton.net':stroke,'badminton.landed':stroke,
  'badminton.point':stroke,'badminton.finished':stroke,
  'grip.paired':event('player','item','partner','hand'),
  'grip.passing':event('player','item','from','hand','ticks'),
  'grip.swapped':event('player','item','hand'),
  'device.used':event('player','item','hand','index','at'),
  'device.aimed':event('player','item','raised'),
  'device.triggered':event('player','item','kind','hand'),
  'device.interrupted':event('player','item','reason','by'),
  'camera.zoomed':event('player','item','zoom'),
  'camera.captured':physics('player','item','at','q','axis','zoom','fov','index','hour'),
  'toy.launched':physics('item','item','at','velocity','axis','remaining','index','hand'),
  'toy.reloading':event('player','item','hand','ticks','returned'),
  'toy.ejected':event('player','item','hand'),
  'toy.seating':event('player','item','hand'),
  'toy.reloaded':event('player','item','remaining','returned'),
  'racket.swung':input('player','item','shot','aim'),
  'racket.hit':physics('player','item','speed'),
  'racket.missed':physics('player','item'),
  'racket.landed':physics('player','item','speed','obstacle'),
  'tether.fired':input('player','collider','distance','ticks','hand'),
  'tether.missed':event('player',undefined,'reason','hand'),
  'tether.transferred':physics('player','collider','from','speed','hand'),
  'actor.apex':physics('player',undefined,'height','speed'),
  'flight.landed':{...physics('player','collider?','distance','rise','seconds','relays','paired'),values:{paired:[false,true]}},
  'tether.attached':physics('player','collider','length','hand'),
  'tether.released':event('player','collider','reason','speed','tension','hand'),
  'portrait.changed':{...input('resident or player',undefined,...Object.keys(neutral),'reset'),
    numbers:Object.keys(portraitRanges),values:{...portraitChoices,reset:[false,true]}},
  'appearance.changed':input('player',undefined,'model','outfit','reel','mask','maskStyle','asset','bottom','shoes','headwear','headColor','pinSide'),
  'app.invoked':event('player','app entry','cmd'),
  'command.requested':command,'command.accepted':command,'command.rejected':input('player','entity?','cmd','reason'),
  'actor.crouched':physics('player',undefined,'height'),'actor.stood':physics('player',undefined,'height'),
  'actor.overhead':physics('player','collider','height'),
  'actor.blocked':physics('player','collider','reason'),'actor.jumped':input('player'),
  'actor.turned':event('player',undefined,'angle','yaw','step'),
  'actor.footstep':physics('player','collider','surface','foot','speed','wet','depth','water','longitudinal','lateral','turnRate'),
  'actor.landed':physics('player','collider','surface','speed'),'actor.travelled':event('player','destination','carrying'),
  'actor.recovered':physics('player'),'body.impact':physics('item','collider','speed','energy','normalSpeed','impulse','surface','otherSurface'),
  'zone.entered':zone,'zone.exited':zone,'zone.settled':physics('item','zone'),
  'transfer.started':event('player','vehicle or slot','kind','side','duration'),
  'transfer.blocked':event('player','collider','id','kind'),'transfer.cancelled':event('player','vehicle or slot','kind'),
  'seat.occupied':seat,'seat.vacated':seat,
  'shuttle.pickup':event('vehicle','player','stop','p'),'shuttle.cancelled':event('vehicle','player','stop'),
  'shuttle.approaching':physics('vehicle','player','stop','p'),'shuttle.hailed':event('vehicle','player','p'),
  'shuttle.halted':physics('vehicle','player','p'),'shuttle.destination':event('vehicle','player','stop'),
  'shuttle.driver':physics('vehicle','npc','seat'),'shuttle.boarded':physics('vehicle','npc','seat','stop'),
  'shuttle.alighted':physics('vehicle','npc','seat','stop'),
  'shuttle.boarding':event('vehicle','player','next'),'shuttle.requested':event('vehicle','player'),
  'shuttle.departed':physics('vehicle','player','stop','next','initial'),'shuttle.arrived':physics('vehicle','player','stop','next'),
  'shuttle.blocked':physics('vehicle','player','next','reason'),
  'tow.attached':event('vehicle','entity','count'),'tow.released':event('vehicle','entity','count','reason'),
  'tow.tipped':event('vehicle','entity','count','speed'),'tow.righted':event('player','entity'),
  'vehicle.summoned':event('vehicle','player','odometer','close'),'vehicle.mounted':event('player','vehicle','side'),
  'vehicle.recovered':input('vehicle','player','close'),
  'vehicle.repaired':{...input('vehicle','player','previous'),numbers:['previous']},
  'vehicle.damaged':{...physics('vehicle','collider','face','deltaV','previous','peak','level'),
    numbers:['deltaV','previous','peak'],values:{face:damageFaces,level:damageLevels}},
  'vehicle.dismounted':event('player','vehicle','side','speed','odometer','airborne','vertical'),
  'vehicle.caught':event('player','vehicle','speed'),'equipment.stowed':event('player','vehicle'),
  'cargo.loading':event('vehicle','item','board'),'cargo.interrupted':event('vehicle','item','reason'),
  'basket.entered':physics('vehicle','item','at','speed'),'basket.left':physics('vehicle','item','at','speed'),
  'vehicle.parked':event('vehicle','player','side','odometer'),'vehicle.bell':event('vehicle',undefined,'remote','at'),
  'vehicle.righting':event('player','vehicle','side','duration','ride'),
  'vehicle.righted':event('player','vehicle','side','at'),
  'vehicle.released':event('player','vehicle','side','reason'),
  'vehicle.tipping':physics('vehicle','collider','lateral','available','barrier'),
  'vehicle.clattered':physics('vehicle','collider','at','impulse','mass','surface'),
  'vehicle.fallen':physics('vehicle','player','at','roll','pitch','side'),
  'vehicle.displaced':physics('vehicle','vehicle','at','normal','impulse','speed','spin','sourceMass','mass'),
  'vehicle.scraped':event('vehicle','collider','speed','normalSpeed','surface','otherSurface','wheel'),
  'vehicle.door.opening':event('vehicle','player','side','kind','opening'),
  'vehicle.door.latched':event('vehicle','player','side','kind','opening'),
  'vehicle.shifted':event('vehicle','player','from','gear','rpm','speed'),
  'vehicle.impact':event('vehicle','collider','speed','normalSpeed','surface','otherSurface','wheel'),
  'grip.taken':grip,'grip.lost':grip,'grip.released':grip,'grip.obstructed':grip,
  'dribble.changed':input('player','item','mode','side'),
  'dribble.released':bounce,'dribble.bounced':bounce,'dribble.caught':bounce,
  'grip.turned':event('player','item','radians'),'grip.thrown':event('item','ring?','charge'),
  'parcel.ordered':input('player','item','partner','height','ticks'),
  'parcel.arrived':event('item','player','partner'),
  'parcel.collected':input('player','item','partner'),
  'parcel.cancelled':event('player','item','reason'),
  'item.served':event('item','player'),'item.recovered':event('item'),
  'ring.scored':event('item','ring','count'),
  'gate.triggered':event('panel','sensor','by'),'gate.requested':event('panel','rule or player','mode','rule','depth'),
  'gate.blocked':event('panel','collider','fraction'),'gate.opening':door,'gate.opened':door,'gate.closing':door,'gate.closed':door,
  'navigation.tracked':event('player','activity','reason'),'navigation.untracked':event('player','activity','reason'),
  'navigation.marked':navigation,'navigation.cleared':navigation,'navigation.arrived':navigation,
  'water.entered':physics('body','water','id','at','level','immersion','speed','vertical'),
  'water.exited':physics('body','water','id','at','level','immersion','speed','vertical'),
  'swim.stroke':{...physics('player','water','mode','cycle','depth','speed','power'),
    numbers:['cycle','depth','speed','power'],values:{mode:['pull','kick','scull','dive']}},
  'swim.started':physics('player','water','level'),'swim.ended':physics('player','water','level'),
  'dive.started':physics('player','water','level','depth','vertical'),
  'dive.ended':physics('player','water','level','depth','vertical'),
  'weather.changing':event('world',undefined,'mode','from','duration','depth'),
  'weather.changed':event('world',undefined,'mode','depth'),
  'weather.interrupted':event('world',undefined,'mode','next','depth'),
  'shelter.entered':event('player','roof or zone'),'shelter.exited':event('player'),
  'season.changed':event('world',undefined,'from','season','depth'),
  'time.changed':event('world',undefined,'hour'),
  'time.hour':event('world',undefined,'hour','day'),
  'cycle.changed':event('world',undefined,'pace'),
  'activity.started':event('activity','player'),'activity.progress':event('activity','subject','count'),
  'activity.waypoint':event('activity','target or subject','stage','label'),
  'activity.completed':activity,'activity.cancelled':activity,'activity.expired':activity,
  'state.changed':effect('rule',undefined,'key','value','rule','depth'),
  'ui.notice':effect('rule',undefined,'text','rule','depth'),'rule.limit':source('system')('rule',undefined,'reason'),
  'author.committed':event('world',undefined,'id','author','simulatedTicks'),
  'author.rolled-back':event('world',undefined,'id','author','simulatedTicks'),
  'debug.moved':event('entity or player')
}
/** Finite discriminator domains are shared by discovery, content and
 * assertion validation. Reject impossible terms even on "expect zero". */
export function invalidSelector(kind:Descriptor,key:string,value:unknown){
  if(kind.numbers?.includes(key)){
    if(typeof value==='number'&&Number.isFinite(value))return
    if(value&&typeof value==='object'&&!Array.isArray(value)&&
        Object.entries(value).length&&Object.entries(value).every(([k,n])=>(k==='gte'||k==='lte')&&Number.isFinite(n)))return
    return ['number','numeric range']
  }
  const values=kind.values&&Object.hasOwn(kind.values,key)?kind.values[key]:undefined
  return values&&!values.some(v=>v===value)?values:undefined
}
export function eventCatalog(def:WorldDef){
  const kinds={...catalog}
  for(const r of def.rules)for(const op of r.do)if(op.op==='signal')
    kinds[op.type]=signalDescriptor
  return structuredClone(kinds)
}

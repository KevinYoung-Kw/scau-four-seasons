// The schema is also published as JSON Schema. Tooling never evaluates contributed code.
import {z} from 'zod'
import {songs} from '../systems/rhythm/songs'
import {attire,dyes,isPortraitPatch,looks,modelPattern,paintPattern,portraitRanges,styles,type Portrait} from './portrait'
import {validProfile} from './lathe'
import {surfaces} from './materials'
import {paces} from '../systems/clock'
import {climates,seasons} from '../systems/weather'
const num = z.number().min(-100000).max(100000)
const positive = z.number().positive().max(10000)
const id = z.string().regex(/^[a-z][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*$/).max(100)
  .refine(s => !s.split('.').some(k=>['constructor','prototype','__proto__'].includes(k)))
const label = z.string().trim().min(1).max(80)
const vec = z.tuple([num,num,num]).describe('Metres, right handed. X east, Y up, Z south.')
const size = z.tuple([positive,positive,positive]).describe('Full lengths in metres')
const xyz = z.tuple([num,num,num]).describe('Euler XYZ, radians')
const props = {mass:positive.optional(),surface:z.enum(surfaces).optional(),friction:z.number().min(0).max(3).optional(),
  restitution:z.number().min(0).max(1).optional(), rotation:xyz.optional(),
  mode:z.enum(['fixed','dynamic','kinematic'])}
const body = z.discriminatedUnion('shape',[
  z.strictObject({...props,shape:z.literal('box'),size}),
  z.strictObject({...props,shape:z.literal('ball'),radius:positive}),
  z.strictObject({...props,shape:z.literal('lathe'),mode:z.literal('fixed'),
    sides:z.number().int().min(8).max(64),
    profile:z.array(z.tuple([num,z.number().min(0).max(100)])).min(2).max(64).refine(validProfile,'Invalid lathe profile')
      .describe('Meridian from the lowest ring up the outside, optionally back down the inside. Local Y and radius, metres. Ends close to the axis.')}),
])
export const tools=['racket','camera','blaster','prop'] as const
export type HandTool=typeof tools[number]
const palmSocket=z.strictObject({
  p:vec.describe('Grip centre or support contact, metres from the rigid body centre'),
  fingers:vec.describe('Direction from wrist to knuckles in the rigid body frame'),
  back:vec.describe('Dorsal normal, pointing away from the palm in the rigid body frame'),
  shape:z.enum(['wrap','support','trigger','shutter']),
  radius:z.number().min(.004).max(.06).optional().describe('Grip radius in metres'),
  button:vec.optional().describe('Point touched by the index finger on activation'),
  swivel:z.boolean().optional().describe('Let the wrist roll about a cylindrical shaft'),
})
const palmSockets=z.strictObject({right:palmSocket,left:palmSocket.optional()})
export type PalmSocket=z.infer<typeof palmSocket>
export type PalmSockets=z.infer<typeof palmSockets>
const view = z.strictObject({
  detailAsset:id.optional().describe('Optional near vehicle mesh. Match the regular asset’s rigid node names and local frames.'),
  footing:positive.optional().describe('Visible infill beneath a fixed slab, in metres. Top contact and clearance stay unchanged.'),
  badge:z.strictObject({name:label.max(24),category:label.max(16),short:label.max(6).optional()}).optional().describe('Vehicle model and category. A parking location or fleet number stays in the entity name.'),
  kind:z.enum(['model','node','box','ball','football','crate','bench','sphere','vehicle','cart','lathe','case','sideline','camera','racket','blaster','takeaway','pickupCounter','collectionBike','wheelieBin','rhythm']),
  design:z.enum(['alto','whirl']).optional().describe('Built-in sport toy mould. Rendering only.'),
  color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),asset:id.optional(),node:label.optional(),offset:vec.optional(),
})
// Select only first-level scalar facts. Content packs cannot execute code,
// walk arbitrary object graphs or subscribe to a different map's state.
const term=z.union([num,z.boolean(),z.string().max(160),
  z.strictObject({gte:num.optional(),lte:num.optional()}).refine(v=>
    (v.gte!==undefined||v.lte!==undefined)&&(v.gte??-Infinity)<=(v.lte??Infinity))])
const match = z.strictObject({type:id,subject:id.optional(),target:id.optional(),
  origin:z.enum(['player','agent','rule','physics','system','debug']).optional(),
  where:z.record(id,term).refine(o=>Object.keys(o).length<=12).optional()})
const rule = z.strictObject({
  id, on:match, when:z.strictObject({key:id,equals:z.union([z.boolean(),num])}).optional(),
  cooldown:z.number().min(0).max(3600).optional(),delay:z.number().min(0).max(3600).optional(),
  do:z.array(z.discriminatedUnion('op',[
    z.strictObject({op:z.literal('notice'),text:label}),
    z.strictObject({op:z.literal('flag'),key:id,value:z.boolean()}),
    z.strictObject({op:z.literal('increment'),key:id,amount:num}),
    z.strictObject({op:z.literal('measure'),key:id,field:id,keep:z.enum(['max','min','last'])}),
    z.strictObject({op:z.literal('season'),value:z.enum(seasons)}),
    z.strictObject({op:z.literal('weather'),mode:z.enum(climates),seconds:z.number().min(0).max(60).optional()}),
    z.strictObject({op:z.literal('gate'),entity:id,mode:z.enum(['auto','open','closed'])}),
    z.strictObject({op:z.literal('signal'),type:id.regex(/^custom\./),subject:id.optional(),target:id.optional()}),
  ])).min(1).max(16),
})
const tyreSection=z.strictObject({width:positive,outset:num})
const singleTread=z.strictObject({width:positive,offsetX:num})
const ride = z.strictObject({
  access:z.strictObject({entry:vec,stand:vec,exit:z.union([z.literal(1),z.literal(-1)]).optional(),trail:z.array(vec).min(1).max(96).optional()}).optional().describe('Initial parking bay: walk from entry to a verified boarding point, in world metres'),
  parkPitch:z.number().min(-.85).max(.85).optional().describe('Initial chassis pitch in radians, after yaw'),
  seat:vec,grip:vec,foot:vec,frontHub:vec.optional(),rearHub:vec.optional(),steeringPivot:vec.optional(),wheelRadius:positive,wheelbase:positive,
  deck:z.strictObject({rear:vec,parkHeight:positive}).optional().describe('Stand-up scooter. foot locates the lead shoe, deck.rear the trailing shoe. seat is the standing hip datum.'),
  frontRadius:positive.min(.025).optional().describe('Front rolling radius in metres for staggered wheels. Otherwise both axles use wheelRadius.'),
  maxSpeed:positive, steeringAxis:vec,summon:z.boolean(),offset:vec,
  tyres:z.tuple([singleTread,singleTread]).optional()
    .describe('Two-wheel rigs: front and rear sections in metres, positive offsetX along the axle to the right'),
  basket:z.strictObject({floor:vec,base:z.tuple([positive,positive]),rim:z.tuple([positive,positive]),height:positive,tailgate:z.literal(true).optional()}).optional()
    .describe('Open container. Fixed to a cabin chassis as its cargo bed, a cart frame or the steering fork of a two-wheeler.'),
  cart:z.strictObject({track:positive,rearTrack:positive,trail:z.number().min(0).max(.08)})
    .optional().describe('Hand-pushed frame. Front and rear caster track and trail in metres. Seat XZ marks the standing operator behind the handle.'),
  cabin:z.strictObject({
    deck:z.array(z.tuple([z.number().min(-1).max(1),positive])).min(2).max(10).optional()
      .describe('Walkable body profile [longitudinal position as fraction of half-length, top in metres above road]. From nose (-1) through roof to tail (+1).'),
    canopy:z.strictObject({
      front:z.number(),rear:z.number(),skin:positive.max(.1),
      profile:z.array(z.tuple([z.number(),positive])).min(2).max(12)
    }).optional().describe('Cargo cab awning. Front and rear Z, thickness and ordered [X, top Y] arch points in chassis metres. The space underneath stays open.'),
    track:positive,rearTrack:positive.optional().describe('Rear hub spacing if different from the front track, in metres.'),
    eye:vec,entry:z.array(vec).min(1).max(16),headlights:z.array(vec).max(8),
    tyres:z.tuple([tyreSection,tyreSection,tyreSection,tyreSection]).optional()
      .describe('FL, FR, RL, RR tread widths and offsets in metres. Positive outset moves the section outboard of the steering pivot.'),
    trike:z.strictObject({front:singleTread,rear:z.tuple([tyreSection,tyreSection])}).optional()
      .describe('One handlebar-driven front fork and two independent rear contacts. Track measures rear hubs.'),
    steeringRatio:z.number().min(1).max(32),
    loadHeight:positive.optional().describe('Effective centre of mass for cornering, metres above road. Defaults to the raised seat proxy.'),
    yoke:z.strictObject({tube:positive.max(.036),depth:z.number().min(-.05).max(.05)}).optional().describe('Reclined open cockpit. Hold the two steering grips directly. The display rotates with the yoke.'),
    steeringLimit:z.number().min(.16).max(.618).optional().describe('Author-verified maximum centre steer, radians'),
    electricReduction:z.number().min(1).max(32).optional()
      .describe('Single-speed electric drive. Rotor turns per wheel revolution. Omit for a multi-gear combustion engine.'),
    springTravel:positive.max(.19).optional()
      .describe('Maximum vertical compression or droop at each wheel centre from the rest pose, in metres. Defaults to 0.155.'),
    door:z.strictObject({hinge:vec,tip:vec,yaw:z.number().positive().max(Math.PI*.65),
      span:z.tuple([positive,positive]).optional().describe('Lowest and highest points of the moving door leaf above the road')}).optional()
      .describe('Swinging front door. Right hinge and closed trailing edge in metres, opening about local +Y in radians. Mirror X and yaw on the left.'),
    steps:z.array(vec).min(1).max(8).describe('Right-hand sill and boarding steps, lowest first. Mirrored for the left door.'),
    dashboard:z.strictObject({center:vec,size:z.tuple([positive,positive]),normal:vec,
      strip:z.strictObject({center:vec,size:z.tuple([positive,positive])}).optional()
        .describe('Optional driver display parallel to the main screen. Speed, selector and actual drive load.')
    }).optional()
  }).optional().describe('Multi-track vehicle with a seat. Anchors are chassis local, in metres, right hand and right foot measured from the same origin as the seat.'),
  pedals:z.strictObject({
    pivot:vec,left:vec,right:vec,shoeOffset:z.number().min(0).max(.055),
    ratio:z.number().min(.35).max(8).describe('Rear wheel turns per forward crank revolution')
  }).optional().describe('Crank axis +X, each pedal rotates about its own level spindle'),
  // Optional low rear profile: [longitudinal start Z, half-width] in metres.
  clearance:z.strictObject({below:positive,bands:z.array(z.tuple([num,positive])).min(1).max(8),
    frontHalfWidth:positive.optional().describe('Lower chassis half-width ahead of the first band, before steering')
  }).optional(),
  stand:z.strictObject({node:label,pivot:vec,min:vec,max:vec,angle:num,faces:z.number().int().positive()}).optional(),
  parking:z.array(id).max(64),noRide:z.array(id).optional()
})
const seating = z.strictObject({
  // Contact centre in the host frame, yaw relative to the host (-Z faces forward).
  slots:z.array(z.strictObject({id,at:vec,yaw:num.optional(),height:z.number().min(.24).max(.78),
    depth:z.number().min(.18).max(.8),
    entry:vec.optional().describe('Passenger step at ground level, in the same body-centred coordinates as the cushion.'),
    source:z.string().max(180).optional()})).min(1).max(8192),
})
// A plot points into a shared spatial pack. It adds neither an invisible
// collision box nor a new instance of a model which is already in the atlas.
const surveyId=z.string().regex(/^[A-Z]{2}-[0-9]{3}$/)
const outline=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const ring=z.array(z.tuple([num,num])).min(3).max(2048)
// Optional ink only. Blocks are local centre XZ, width and depth (metres).
const plan=z.strictObject({
  origin:z.tuple([num,num]),yaw:num,
  blocks:z.array(z.tuple([z.enum(['plaza','walk','road','bed','building']),num,num,positive,positive])).max(128),
  walls:z.array(ring.max(128)).max(32).optional()
})
const placeAlias=z.strictObject({
  name:label,kind:z.enum(['label','group','component','landmark','point','corridor']),
  code:surveyId.optional(),entry:id.optional(),source:z.string().trim().min(1).max(240)
})
export type PlaceAlias=z.infer<typeof placeAlias>
const plot=z.strictObject({
  aliases:z.array(placeAlias).max(32).optional(),
  key:outline,area:id,shape:z.array(z.array(ring).min(1).max(24)).min(1).max(24),
  base:num,site:id.optional(),patches:z.array(id).max(64),
  inventory:z.array(surveyId).max(64),candidates:z.array(surveyId).max(64),
  model:z.number().int().nonnegative(),contacts:z.number().int().nonnegative(),
  entries:z.array(id).max(64),source:label,survey:label,floorsHint:label.optional()
})
const water=z.strictObject({
  depth:z.number().positive().max(250).describe('Maximum depth in metres below the free surface'),
  density:z.number().min(1).max(3000).optional().describe('Fluid density in kg/m³, default 1000'),
  flow:z.tuple([z.number().min(-20).max(20),z.number().min(-20).max(20)]).optional(),
  size:z.tuple([positive,positive]).optional().describe('Rectangular footprint in metres, local XZ'),
  faces:z.array(z.tuple([vec,vec,vec])).min(1).max(4096).optional().describe('Alternative to size, local XYZ triangles on the free surface'),
  basin:z.boolean().optional().describe('Shape the lake bed only at surveyed wet terrain samples')
})
const panel={gate:id,seconds:positive,delay:z.number().min(0).max(20).optional(),manual:z.boolean().optional(),pocket:id.optional()}
const slide=z.union([
  z.strictObject({...panel,travel:vec}),
  z.strictObject({...panel,hinge:z.strictObject({
    pivot:vec.describe('Point on the local vertical hinge in metres from the closed body centre'),
    angle:z.number().min(-Math.PI).max(Math.PI).describe('Signed rotation about +Y, radians')
  })})
])
const handling=z.strictObject({
  paired:z.boolean().optional().describe('Allow a second independent one-handed item'),
  stance:z.enum(['compact','long']).optional().describe('Two-hand support for long props'),
  carry:vec.optional().describe('Resting body centre in the standing player frame. Forward is -Z.'),
  sight:vec.optional().describe('Raised body centre at zero pitch. Mirrored when using the left hand.'),
})
const softFeed=z.strictObject({
  port:vec.describe('Centre of the removable cassette face, from the rigid body centre'),
  axis:vec.describe('Outward direction of the cassette slide, local frame'),
  seconds:z.number().min(.45).max(4).optional(),
  pattern:z.enum(['rack','carousel']).optional(),
  muzzle:vec.optional().describe('Local front of the toy. Balls always leave along local -Z.'),
  speed:z.number().min(1).max(19).optional(),
  radius:z.number().min(.013).max(.029).optional(),
  mass:z.number().min(.005).max(.06).optional(),
  restitution:z.number().min(.15).max(.92).optional(),
  palette:z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(12).optional(),
})
// Addressed lines get the listener's short name from the live roster.
const callCue=z.enum([
  'playerTie','playerLead','payback','praise','enemyPoint','oneBehind','comfort',
  'selfTie','selfLead','firstPoint','palLead','palTie','palAgain','palFirst','tagged',
  'playerReload','allyReload','reload','crossing','yield','retreat'
])
export type CallCue=z.infer<typeof callCue>
const calls=z.partialRecord(callCue,z.array(z.string().trim().min(1).max(16)).max(6))
  .describe('Contextual text, no voice. An empty list mutes one cue for this role.')
const portraitNumbers=Object.fromEntries(Object.entries(portraitRanges).map(([key,[lo,hi]])=>
  [key,(key==='height'?z.number().int():z.number()).min(lo).max(hi)])) as Record<keyof typeof portraitRanges,z.ZodNumber>
const portraitPaint=z.string().regex(paintPattern) as z.ZodType<Portrait['hairColor']>
export const PortraitPatchSchema=z.strictObject({
  model:z.string().regex(modelPattern),hairColor:portraitPaint,tipColor:portraitPaint,browColor:portraitPaint,irisColor:portraitPaint,lipColor:portraitPaint,
  ...portraitNumbers,attire:z.enum(attire),look:z.enum(looks),style:z.enum(styles),dye:z.enum(dyes)
}).partial().refine(isPortraitPatch,'Expected a nonempty portrait patch').meta({minProperties:1})
// Short conversations use a player's question, one spoken turn and one
// remembered answer. Walks, quests and long sequences still belong in story.
const aside=z.strictObject({
  id:id.max(48),
  when:z.strictObject({
    line:z.number().int().min(0).max(11).optional(),
    time:z.enum(['day','night']).optional(),rain:z.boolean().optional(),
    job:id.optional(),before:id.optional(),
    heard:z.strictObject({who:id,topic:id,choice:id.optional()}).optional()
      .describe('Unlock a question for the player. No other resident learns the answer automatically.')
  }).optional(),
  lead:label.optional().describe('Optional greeting, sampled once when the player approaches.'),
  ask:label.max(14),reply:label,
  answers:z.array(z.strictObject({id,label:label.max(14),reply:label})).min(1).max(2)
})
export type Aside=z.infer<typeof aside>
// A resident has one feet transform. Its collision capsule is derived from
// this component, including on restore. A voice slot is intentionally empty.
const resident=z.strictObject({
  appearance:PortraitPatchSchema.optional(),
  calls:calls.optional(),
  outfit:z.enum(['varsity','trail','court']),
  lines:z.array(label).min(1).max(12),
  asides:z.array(aside).min(1).max(12).optional()
    .describe('Optional follow-up questions. The first eligible unanswered one is shown beside the greeting.'),
  voice:z.null().optional(),camo:z.boolean().optional(),
  face:z.enum(['he','jun','qiao','lin','rain','peng','yu','wen','yang','ning']).optional(),
  inviteRange:z.number().min(1).max(6).optional().describe('Approach invitation once per visit, with a clear sightline.'),
  offer:id.optional().describe('An activity offered on the second interaction, never on proximity.'),
  invitation:label.optional(),thanks:label.optional(),
  portrait:z.boolean().optional(),
  returnItem:id.optional().describe('A free ball that this person can help return.'),
  courtMentor:z.strictObject({
    practice:id,ring:id,range:z.number().min(3).max(14).default(10)
  }).optional().describe('Observe a registered practice ball at one physical basket. Does not create a new ball.'),
  kit:id.optional().describe('Reference to a soft-ball toy template. Its ammunition is owned individually.'),
  walk:z.array(vec).min(1).max(12).optional(),
})
const station=z.number().int().min(0).max(95)
const wing=z.strictObject({
  screen:id,
  path:z.array(station).min(3).max(20).describe('First point is behind the screen. The last point meets the playable court.')
})
// Score, team size and identity come from the live match, never prose.
// A court can supply its own lines without shipping script code.
const roundLines=z.partialRecord(z.enum(['brief','pair','return','quit','win','loss','draw','byOne','oneShort',
  'quiet','substitute','played','reserve','pass','lead','follow','relieve','offer','right','left']),
  label.max(44).regex(/^(?:[^{}]|\{(?:points|partner|reserve|guest|host|tags)\})+$/u))
const scrimmage=z.strictObject({
  calls:calls.optional(),lines:roundLines.optional(),
  host:id,meet:id,
  guide:z.array(vec).min(1).max(24),walk:z.array(vec).min(1).max(24),
  roster:z.tuple([id,id,id]).describe('One partner, then two opponents. May be controlled by a remote guest.'),
  nodes:z.array(vec).min(4).max(96).describe('Verified foot positions, shared in both directions.'),
  edges:z.array(z.tuple([station,station])).min(3).max(256),
  spawns:z.tuple([station,station,station,station]),
  extra:z.strictObject({roster:z.tuple([id,id]),spawns:z.tuple([station,station])}).optional()
    .describe('One extra partner and one visitor, in this order. Enabled at signup for this round only.'),
  entrance:z.strictObject({
    outside:z.array(station).min(1).max(48).describe('Walk-in approaches. Excluded from in-game route selection.'),
    gates:z.array(station).min(2).max(12),
    meet:z.tuple([station,station]).describe('Two places where a partner can be seen on the way in.'),
    wings:z.tuple([wing,wing]).describe('Independent, screened approaches for the two visiting players.')
  }).optional(),
  seconds:z.number().int().min(15).max(600),points:z.number().int().min(1).max(30)
})
const entity = z.strictObject({
  id,name:label,p:vec,stair:id.optional(),yaw:num.optional(),tags:z.array(id).max(24).optional(),
  body:body.optional(),view:view.optional(),grip:z.strictObject({reach:positive,dribble:z.boolean().optional(),
    tool:z.enum(tools).optional().describe('Interaction of this held object. Independent of the artwork and entity ID.'),
    handling:handling.optional(),feed:softFeed.optional(),
    rounds:z.number().int().min(1).max(12).optional().describe('Reusable soft projectiles, from one to twelve. The compiler indexes each child as <carrier>.soft.<number>.'),
    sockets:palmSockets.optional().describe('Replace the built-in palm contacts. Omit left for a one-handed tool.'),
  }).optional(),
  anchor:z.strictObject({target:vec,meet:id.optional(),travel:z.boolean().optional(),aliases:z.array(label).max(24).optional(),plan:plan.optional(),
    transfer:z.strictObject({entrance:id,room:id,label:label.max(18),
      lanes:z.array(z.array(vec).min(1).max(6)).max(8).optional()}).optional()
      .describe('Route to an accessible entrance outside the room. Confirm travel there. Optional waypoint polylines inside the room are checked against real obstacles.')
  }).optional(),
  rhythm:z.strictObject({reach:positive.max(2.5),songs:z.array(z.enum(songs)).min(1).max(songs.length)})
    .optional().describe('Fixed twin-screen cabinet. The accessible face is local +Z.'),
  resident:resident.optional(),
  pitch:z.strictObject({
    entry:id,host:id.optional().describe('A member of the squad who waits by the goal and hosts in-person invitations'),ball:id,width:z.number().min(28).max(90),length:z.number().min(44).max(125),
    goal:z.tuple([z.number().min(3).max(9),z.number().min(1.8).max(3),z.number().min(.8).max(3)]),
    teams:z.tuple([label,label]),seconds:z.number().int().min(30).max(900),win:z.number().int().min(1).max(12),
    talk:z.strictObject({invite:label,gather:label,run:label}).optional(),
    board:z.strictObject({p:vec,yaw:num,size:z.tuple([z.number().positive().max(50),z.number().positive().max(25)])}).optional(),
    gatherMinutes:z.number().int().min(0).max(60)
  }).optional().describe('Centre at grass level. Home attacks local −Z. The two goal frames and nets compile from this component.'),
  footballer:z.strictObject({field:id,team:z.union([z.literal(0),z.literal(1)]),
    role:z.enum(['keeper','back','left','right','forward']),number:z.number().int().min(1).max(99),
    pace:z.number().min(4).max(9),face:resident.shape.face,appearance:PortraitPatchSchema.optional()
  }).optional().describe('A registered player, activated only during the game at this field.'),
  court:z.strictObject({sport:z.literal('badminton'),center:vec,
    partner:z.strictObject({id,name:label,seat:id.optional(),invite:label,win:label,loss:label}).optional()}).optional(),
  slide:slide.optional(),
  zone:z.strictObject({size,door:z.boolean().optional(),place:z.boolean().optional(),priority:num.optional()}).optional(),
  water:water.optional(),ride:ride.optional(),seat:seating.optional(),plot:plot.optional(),
  ring:z.strictObject({radius:positive,tube:positive,toward:vec,accept:id}).optional(),
})
const memory=z.union([
    z.strictObject({job:id}),
    z.strictObject({story:id,page:id,choice:id.optional()}),
    z.strictObject({heard:z.strictObject({who:id,topic:id,choice:id.optional()})})
  ])
export type Memory=z.infer<typeof memory>
const replies=z.array(z.strictObject({id,when:memory,received:label,late:label.optional()})).min(1).max(8)
// Conversations offer a favour. Its evidence (a physical parcel or
// a shutter fact) survives other activities and crossing streamed cells.
const errand=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('deliver'),host:id,parcel:id,recipient:id,stop:id,
    answer:label,request:label,received:label,late:label,recall:label,reactions:replies.optional()}),
  z.strictObject({kind:z.literal('sketch'),host:id,stop:id,answer:label,request:label,received:label,recall:label,reactions:replies.optional(),
    frame:z.strictObject({landmark:id,water:id,camera:id,center:vec,radius:positive,height:positive})})
])
// A conversation is an authored graph. A response can leave the
// conversation, continue with another person, or start a physical walk.
// The first cast member leads the walk. No scripts run from a content pack.
const response=z.strictObject({id,label:label.max(16),next:id,walk:z.literal(true).optional()})
// A response can depend on a committed event elsewhere in the world.
// A variant replaces the spoken line and optionally its two choices.
// The first match wins; every page still has an independent default.
const variant=z.strictObject({
  id,text:label,answers:z.array(response).min(1).max(2).optional(),
  when:memory,hint:label.max(52).optional()
})
const story=z.strictObject({
  topic:z.strictObject({activity:id,question:label,join:label,relief:id.optional()}).optional(),
  cast:z.array(z.strictObject({id,at:id})).min(1).max(8),
  walk:z.strictObject({
    arrival:id,path:z.array(vec).min(2).max(48),waitGesture:z.literal('laces').optional(),start:label,ahead:label,wait:label,back:label,blocked:label,arrive:label,
    lines:z.array(z.strictObject({at:z.number().positive().lt(1),text:label})).max(16)
  }).optional(),
  pages:z.array(z.strictObject({
    id,who:id,text:label,known:z.strictObject({job:id,text:label}).optional(),
    variants:z.array(variant).min(1).max(8).optional(),
    answers:z.array(response).min(1).max(2).optional(),
    gesture:z.literal('laces').optional(),ending:label.optional(),memory:z.array(label).min(1).max(8).optional()
  })).min(2).max(48)
})
const activity = z.strictObject({
  id,title:label,description:label,icon:z.enum(['ball','flag','box','bell','ride','game','camera']),
  zone:id.optional(),at:id.optional(),item:id.optional(),scrimmage:scrimmage.optional(),errand:errand.optional(),story:story.optional(),
  // Optional first view at the chosen start, in radians. Never steers a
  // moving actor, decides what will be hit or supplies an invisible target.
  facing:z.strictObject({yaw:z.number().min(-Math.PI).max(Math.PI),pitch:z.number().min(-1.25).max(1.12)}).optional(),
  equip:z.strictObject({reel:z.literal(true)}).optional(),
  result:z.strictObject({key:id,label:label.max(14),unit:z.enum(['m','s','count','points'])}).optional(),
  timeLimit:positive.optional(),returnAfter:positive.optional(),goal:z.number().int().positive().max(1000).optional(),
  progress:match.optional(),route:z.array(id).min(1).max(30).optional(),
  steps:z.array(z.strictObject({label,on:match,guide:id.optional(),inside:id.optional(),
    riding:z.boolean().optional(),holding:id.optional(),
    inBasket:z.strictObject({vehicle:id,item:id}).optional()})).min(1).max(32).optional(),
})
const appIcon=z.enum(['ball','game','ride','box','flag','camera','sun','bench','map','compass','route','bell','bookmark','light','timer','hand','pin','moon','day','evening','rain','cloud','fog'])
// A milestone listens to committed facts. It cannot send commands or write flags.
// Only engine adapters can supply extra evidence (e.g. a personal basket).
const milestone=z.strictObject({
  id,title:label.max(24),group:label.max(12),hint:label,secret:label.optional(),guide:id.optional(),
  icon:appIcon.or(z.enum(['medal','walk','bike','bus','car','garage','cart','up','target','ring','picture','heart','check'])).optional(),
  art:z.enum(['badminton','lake','pavilion','golden','goal','pass']).optional(),
  on:match,goal:z.int().min(1).max(10000).optional(),
  rarity:z.enum(['normal','rare','legendary']).optional(),proof:id.optional()
})
export type MilestoneSpec=z.infer<typeof milestone>
const entryCommand=z.discriminatedUnion('type',[
  z.strictObject({type:z.enum(['action','mark','travel','summon']),id}),
  z.strictObject({type:z.literal('cycle'),pace:z.enum(paces)}),
  z.strictObject({type:z.literal('time'),hour:z.number().min(0).max(24)}),
  z.strictObject({type:z.literal('season'),value:z.enum(seasons)}),
  z.strictObject({type:z.literal('weather'),mode:z.enum(climates),seconds:z.number().min(0).max(60).optional()}),
  z.strictObject({type:z.literal('back')})
])
const app=z.strictObject({
  id,title:label,description:label,icon:appIcon,zone:id.optional(),
  entries:z.array(z.strictObject({id,title:label,description:label.optional(),icon:appIcon,
    cmd:entryCommand,when:z.strictObject({key:id,equals:z.union([z.boolean(),num])}).optional()})).min(1).max(32)
})
export const PackSchema=z.strictObject({
  schema:z.literal(1), id, map:id,title:label,
  sky:z.strictObject({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180),utcOffset:z.number().min(-12).max(14),
    startHour:z.number().min(0).lt(24).optional(),
    cycle:z.strictObject({daySeconds:z.int().min(24).max(86400),transitionSeconds:z.number().min(0).max(60),
      forecast:z.array(z.strictObject({mode:z.enum(climates),seconds:z.int().min(1).max(86400)})).min(1).max(512)
    }).optional()}).optional(),
  spawn:id.optional(),requires:z.array(id).optional(),
  models:z.record(id,z.string().regex(/^models\/[a-zA-Z0-9_-]+\.glb\.gz$/)).optional(),
  entities:z.array(entity).max(50000),rules:z.array(rule).max(512).optional(),
  milestones:z.array(milestone).max(32).optional(),
  actions:z.array(activity).max(128).optional(),apps:z.array(app).max(32).optional(),
  paths:z.array(z.strictObject({id,points:z.array(vec).min(2).max(1000),walkOnly:z.boolean().optional(),rideOnly:z.boolean().optional(),destination:id.optional(),site:id.optional()})
    .refine(p=>!p.rideOnly||(!p.walkOnly&&!p.destination),'A vehicle lane cannot also be a pedestrian corridor')).max(512).optional(),
  links:z.array(z.strictObject({a:id,b:id,rise:z.number().min(0).max(.6),gap:positive})).optional()
})
export type Pack=z.infer<typeof PackSchema>
export type Entity=z.infer<typeof entity>
export type Rule=z.infer<typeof rule>
export type Match=z.infer<typeof match>
export type Effect=Rule['do'][number]
export type Activity=z.infer<typeof activity>
export type PhoneApp=z.infer<typeof app>
export type Vec=[number,number,number]
export type Quat=[number,number,number,number]
export type SourceRef={file:string;pointer:string;pack:string;origin?:string}
export type Asset={path:string;sha256:string;bytes:number;rawBytes:number;nodes:number;triangles:number;instances:number}
/** A horizontal slab retained under new grade. Only the named, signed
 * walking faces may replace this support during an approved restore. */
export type Resurfacing={base:string;layer:string;cover:string[];rise:number}
/** A known old foothold has disappeared. Only a failed pedestrian restore
 * inside this volume can use its designated contact family or travel stop. */
export type GroundChange={bounds:[Vec,Vec]}&(
  {fallback:string|Vec;regrade?:{layer:string;cover:string[];band:[number,number];driveway?:string}}|
  {layer:string;kind:string;maxShift:number;refitTyres?:true;obstacle?:{kind:string;radius:number}}|
  // A contiguous street or sports parcel can have multiple walking materials.
  // Never allow an unlisted roof, ledge or adjacent district as a replacement.
  {layer:string;floors:string[];solids:string[];maxShift:number;radius:number;refitTyres?:true}
)
/** A stationary host moved to a new post and no longer offers this activity. */
export type RetiredRoom={anchor:string;zone:string;p:Vec;size:Vec;fallback:string}
export type RetiredOffer={resident:string;offer:string;at:Vec}
export type CastUpdate={newPlayers?:string[];repost?:Record<string,Vec[]>}
/** A passenger seat can keep its entrance while its number or cushion moves.
 * Each address is local to a single host, pinned by both checkpoint digests. */
export type Refit=Record<string,Record<string,{slot:string;at?:Vec}>>
export type CheckpointUpgrade=CastUpdate&{relief?:string;bankOnly?:true;terracesOnly?:true;bridgeRefit?:'zijing';refit?:Refit;from:string[];introduced?:string[];parked?:string[];repark?:Record<string,Vec>;resurfaced?:Resurfacing[];retiredOffer?:RetiredOffer;retiredRoom?:RetiredRoom;onGroundChange?:GroundChange[]}
export type WorldDef={schema:1;upgrades?:CheckpointUpgrade[];sky?:Pack['sky'];compatibility?:string;milestones?:MilestoneSpec[];apps?:PhoneApp[];atlas?:import('./surface').Atlas;id:string;version:string;spawn:string;title:string;packs:string[];
  entities:Entity[];rules:Rule[];actions:Activity[];index:Record<string,SourceRef>;
  paths:NonNullable<Pack['paths']>;models:Record<string,Asset>;refs:Record<string,string[]>}

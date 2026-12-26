// Offline compiler. Pure data in; renderer-agnostic indexed maps out.
import {capacity,companions,roundId,practiceKit} from './loads'
import {uniformCabinet} from '../systems/rhythm/dimensions'
import {canDribble} from '../systems/dribble'
import {goalBodies,isField,isFootballer} from './pitch'
import {basketPair} from './basket'
import {panelPath} from '../systems/panels'
import {supportsProof} from '../adapters/campusMilestones'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {resolve} from 'node:path'
import {z} from 'zod'
import {PackSchema,type Pack,type Asset,type WorldDef,type Memory,type SourceRef,type Vec} from './schema'
import {compileAtlas} from './compileAtlas'
import {registerSurface,surfaceFor} from './surface'
import {simulationKey} from './compatibility'
import {applyStreetAccess,type SourceAccess} from './reliefAccess'
import {socketIssue} from '../systems/palmSockets'
import {hasPort,type Port} from './addons'
import {dist,plane} from '../kernel/math'
import {catalog,invalidSelector,signalDescriptor} from '../kernel/catalog'
import type {CastUpdate,GroundChange,Match,Refit,Resurfacing,RetiredOffer,RetiredRoom} from './schema'
import {publishes,unconditionalSignal} from './emissions'
// Compiler-only receipt for a survey released on an earlier map. Null
// means that the layer did not exist yet. These are never runtime assets.
type ReliefHistory={parent:string;entities:string[];paths:string[];layers:Record<string,string|null>}
export type Input = {file:string;data:unknown;origins?:Record<string,string>;generated?:boolean;atlas?:string
  fragments?:import('./surface').Atlas['fragments']
  upgrades?:(CastUpdate&{relief?:string;priorRelief?:string;reliefHistory?:ReliefHistory;bridgeRefit?:'zijing';refit?:Refit;from:string[];to:string;introduced?:string[];parkedTag?:string|string[];repark?:Record<string,Vec>;resurfaced?:Resurfacing[];retiredOffer?:RetiredOffer;retiredRoom?:RetiredRoom;onGroundChange?:GroundChange[]})[]
  mount?:{source:string;ports:Record<string,Port>;bindings:Record<string,string>}}
export type Issue={code:string;message:string;objects:string[];files:string[]}
export class CompileError extends Error {
  constructor(public issues:Issue[]){super(issues.map(i=>i.code+' '+i.message+' @ '+i.files.join(', ')).join('\n'))}
}
export const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
export const packSchema=()=>z.toJSONSchema(PackSchema,{target:'draft-2020-12',unrepresentable:'any'})

export function inspectGLB(file:string){
  const zip=readFileSync(file)
  const raw=gunzipSync(zip,{maxOutputLength:256*1024*1024})
  if(raw.readUInt32LE(0)!==0x46546c67||raw.readUInt32LE(4)!==2||raw.readUInt32LE(8)!==raw.length||raw.readUInt32LE(16)!==0x4e4f534a)throw Error('Expected a GLB v2 file')
  const g=JSON.parse(raw.toString('utf8',20,20+raw.readUInt32LE(12)))
  if([...(g.images||[]),...(g.buffers||[])].some(o=>o.uri))throw Error('External GLB references are not portable')
  const names=new Set<string>(),dups=new Set<string>()
  let triangles=0,instances=0
  for(const node of g.nodes){
    if(node.name){if(names.has(node.name))dups.add(node.name);names.add(node.name)}
    if(node.mesh===undefined)continue
    const ext=node.extensions?.EXT_mesh_gpu_instancing?.attributes
    const count=ext?g.accessors[Object.values(ext)[0] as number].count:1
    instances+=count
    for(const prim of g.meshes[node.mesh].primitives){
      if(prim.mode!=null&&prim.mode!==4)continue
      triangles+=count*g.accessors[prim.indices??prim.attributes.POSITION].count/3
    }
  }
  return {names,dups,asset:{path:file,sha256:hash(zip),bytes:zip.byteLength,rawBytes:raw.byteLength,nodes:g.nodes.length,triangles,instances} as Asset}
}
export function readPacks(inputs:Input[]){
  const issues:Issue[]=[]
  const packs:Pack[]=[]
  const seen=new Map<string,string>()
  for(const {file,data} of inputs){
    const parsed=PackSchema.safeParse(data)
    if(!parsed.success){
      for(const i of parsed.error.issues)issues.push({code:'schema',files:[file+'#/'+i.path.join('/')],objects:[],message:i.message})
      continue
    }
    const pack=parsed.data,other=seen.get(pack.id)
    if(other)issues.push({code:'duplicate-pack',files:[other,file],objects:[pack.id],message:pack.id})
    seen.set(pack.id,file)
    packs.push(pack)
  }
  if(issues.length)throw new CompileError(issues)
  return packs
}
// A single additive relief layer may carry the parent map's approvals
// forward. Recompute that exact parent from the current simulation first:
// a new road, rule, entity or another layer must not inherit this route.
type ApprovedCheckpoint=NonNullable<Input['upgrades']>[number]&{terracesOnly?:true}
function checkpointInputs(out:WorldDef,rows:NonNullable<Input['upgrades']>,source?:SourceAccess):ApprovedCheckpoint[]{
  // A content row must prove its original map. It cannot select which
  // parts of the signed terrain revision to apply to that map.
  if(rows.some(r=>Object.hasOwn(r,'terracesOnly')||Object.hasOwn(r,'bankOnly')))throw Error('invalid-checkpoint-mode')
  const routes=rows.filter(r=>r.relief!==undefined&&r.to===out.compatibility)
  if(!routes.length){
    if(rows.some(r=>r.priorRelief!==undefined&&r.to===out.compatibility))throw Error('missing-checkpoint-relief')
    return rows
  }
  const {atlas}=out,route=routes[0],layer=surfaceFor(out)?.layers?.relief
  if(routes.length!==1||!layer||!atlas?.layers?.length||
     route.relief!==layer.file.sha256||atlas.layers.at(-1)?.sha256!==route.relief)
    throw Error('invalid-checkpoint-relief')
  // Recreate only the exact original access paths signed by this packet.
  const mounted=atlas.layers.slice(0,-1)
  let layers=mounted
  const parent=simulationKey({...out,...source,atlas:{...atlas,layers}})
  if(!Array.isArray(route.from)||route.from.length!==1||route.from[0]!==parent)
    throw Error('invalid-checkpoint-relief-parent')
  // Reconstruct the earlier parent using only a previously approved upgrade.
  // Exclude its introduced vehicles from the digest but keep their original
  // upgrade rule, including the signed ground changes and occupied-bay checks.
  const history=route.reliefHistory
  let before:SourceAccess=source??out,after:SourceAccess|undefined
  let inherited:typeof route|undefined
  if(history!==undefined){
    const invalid=()=>Error('invalid-checkpoint-relief-history')
    if(!source||!history||!Array.isArray(history.entities)||!Array.isArray(history.paths)||
       !history.layers||typeof history.layers!=='object'||Array.isArray(history.layers))throw invalid()
    inherited=rows.find(r=>r.to===parent&&r.from.includes(history.parent))
    if(!inherited||inherited.relief||inherited.priorRelief)throw invalid()
    const tags=typeof inherited.parkedTag==='string'?[inherited.parkedTag]:inherited.parkedTag
    const parked=out.entities.filter(e=>tags?.some(t=>e.tags?.includes(t))).map(e=>e.id)
    const omit=<T extends {id:string}>(items:T[],ids:string[])=>{
      const excluded=new Set(ids),result=items.filter(e=>!excluded.has(e.id))
      if(items.length-result.length!==ids.length)throw invalid()
      return result
    }
    const earlier=(map:SourceAccess)=>({entities:omit(map.entities,[...history.entities,...parked]),paths:omit(map.paths,history.paths)})
    before=earlier(source);after=earlier(out)
    const revisions=new Map(Object.entries(history.layers))
    layers=layers.flatMap(file=>{
      const sha256=revisions.get(file.path)
      if(!revisions.delete(file.path))return [file]
      if(sha256===null)return []
      if(typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256))throw invalid()
      return [{...file,sha256}]
    })
    if(revisions.size||simulationKey({...out,...before,atlas:{...atlas,layers}})!==history.parent)throw invalid()
  }
  // The two survey previews used the original access paths. The finished
  // shore already has the revised paths, so must not receive a second lift.
  const priorKey=(access:SourceAccess,sha256:string,stack=layers)=>simulationKey({...out,...access,atlas:{...atlas,layers:[
    ...stack,{...atlas.layers!.at(-1)!,sha256}
  ]}})
  return rows.map(row=>{
    if(row.to===parent&&row.relief===undefined&&row.priorRelief===undefined)return {...row,to:route.to,relief:route.relief}
    if(row.priorRelief===undefined||row.to!==out.compatibility)return row
    if(row.relief!==undefined||!layer.spec.restoreBank?.length||typeof row.priorRelief!=='string'||
       !/^[0-9a-f]{64}$/.test(row.priorRelief)||!Array.isArray(row.from)||row.from.length!==1||
       inherited&&Object.keys(row).some(k=>!['from','to','priorRelief'].includes(k)))
      throw Error('invalid-checkpoint-previous-relief')
    if(row.from[0]===priorKey(before,row.priorRelief))return {...inherited,...row,relief:route.relief}
    if(inherited&&after&&row.from[0]===priorKey(after,row.priorRelief)){
      const approved={...inherited,to:row.to,from:row.from}
      return layer.spec.terraces?{...approved,relief:route.relief,terracesOnly:true}:approved
    }
    // The playable release already includes every depot vehicle, route,
    // post and street layer. Only its terminal relief packet may differ.
    if(inherited&&layer.spec.terraces&&row.from[0]===priorKey(out,row.priorRelief,mounted))
      return {from:row.from,to:row.to,relief:route.relief,terracesOnly:true}
    throw Error('invalid-checkpoint-previous-relief')
  })
}
export function compile(inputs:Input[],map:string,options:{root?:string;disabled?:string[]}={}):WorldDef{
  inputs=inputs.filter(i=>!(i.data&&typeof i.data==='object'&&'map' in i.data&&typeof i.data.map==='string'&&i.data.map!==map))
  const all=readPacks(inputs)
  const byId=new Map(all.map((p,i)=>[p.id,{p,src:inputs[i]}]))
  const issues:Issue[]=[]
  const index:Record<string,SourceRef>=Object.create(null)
  const refs:Record<string,string[]>=Object.create(null)
  const disabled=new Set(options.disabled||[])
  const active=all.filter(p=>p.map===map&&!disabled.has(p.id)).sort((a,b)=>a.id<b.id?-1:1)
  const authored=new Map(active.flatMap(p=>p.entities).map(e=>[e.id,e]))
  const bases=active.filter(p=>p.spawn)
  if(bases.length!==1)throw new CompileError([{code:'map-base',objects:[map],message:'A map needs exactly one spawn pack ('+map+')',files:bases.map(p=>byId.get(p.id)!.src.file)}])
  const base=bases[0]
  const out:WorldDef={schema:1,id:map,title:base.title,version:'',spawn:base.spawn!,entities:[],rules:[],actions:[],paths:[],index,refs,models:Object.create(null),packs:active.map(p=>p.id)}
  function issue(code:string,message:string,...objects:string[]){
    issues.push({code,message,objects,files:objects.map(id=>index[id]?index[id].file+'#'+index[id].pointer:byId.get(id)?.src.file).filter(Boolean) as string[]})
  }
  if(base.sky)out.sky=base.sky
  for(const pack of active)if(pack!==base&&pack.sky)issue('sky-owner','Only the spawn pack sets the solar reference',pack.id)
  const visiting=new Set<string>(),visited=new Set<string>()
  function visit(pack:Pack){
    if(visited.has(pack.id))return
    if(visiting.has(pack.id)){issue('cycle','Dependency cycle through '+pack.id,...visiting);return}
    visiting.add(pack.id)
    for(const dep of pack.requires??[]){
      const other=active.find(o=>o.id===dep)
      if(!other)issue('missing-pack',pack.id+' requires '+dep,pack.id,dep)
      else visit(other)
    }
    visiting.delete(pack.id);visited.add(pack.id)
  }
  const assets=new Map<string,ReturnType<typeof inspectGLB>>()
  for(const pack of active){
    visit(pack)
    const input=byId.get(pack.id)!.src
    if(input.atlas){
      if(!input.generated||out.atlas||!/^content\/campus\/[a-zA-Z0-9_-]+\.json$/.test(input.atlas))issue('spatial-package','Invalid or duplicate atlas',pack.id)
      else try{
        const {meta,surface}=compileAtlas(input.atlas,options.root)
        out.atlas=input.fragments?{...meta,fragments:structuredClone(input.fragments)}:meta
        registerSurface(out,surface)
      }catch(e){issue('spatial-package',String(e),pack.id)}
    }
    function add(id:string,pointer:string){
      const source:SourceRef=input.mount?
        {pack:pack.id,file:input.mount.source,pointer:'/content'+pointer,origin:input.file+'#/bindings'}:
        {pack:pack.id,file:input.file,pointer,origin:input.origins?.[id]}
      if(id.length>100)issue('long-id','Compound id cannot be addressed by commands',pack.id,id)
      if(index[id]||id==='player'||id==='world'||id==='navigation.pin'){
        issues.push({code:'duplicate-id',objects:[id],files:[index[id]?.file||'runtime',input.file],message:id+' is already defined'})
      }else index[id]=source
    }
    const payload=[]
    for(const [i,e] of pack.entities.entries()){
      if(isField(e))for(const part of goalBodies(e)){
        add(part.id,'/entities/'+i+'/pitch/goal')
        payload.push(part)
      }
      const kit=e.resident?.kit?practiceKit(e,authored.get(e.resident.kit)):undefined
      for(const item of companions(kit??e)){
        add(item.id,'/entities/'+i+(kit?'/resident/kit':'/grip/'+(e.grip?.rounds===undefined?'tool':'rounds')))
        payload.push(item)
      }
    }
    pack.entities.forEach((e,i)=>{
      add(e.id,'/entities/'+i)
      e.seat?.slots.forEach((s,j)=>{
        const key=e.id+'.'+s.id
        add(key,'/entities/'+i+'/seat/slots/'+j)
        if(s.source)index[key].origin=s.source
      })
    })
    pack.apps?.forEach((e,i)=>{
      add(e.id,'/apps/'+i)
      e.entries.forEach((entry,j)=>add(e.id+'.'+entry.id,'/apps/'+i+'/entries/'+j))
      out.apps??=[]
      out.apps.push(e)
    })
    pack.milestones?.forEach((m,i)=>{
      add(m.id,'/milestones/'+i)
      out.milestones??=[]
      out.milestones.push(m)
    })
    pack.actions?.forEach((e,i)=>add(e.id,'/actions/'+i))
    pack.rules?.forEach((e,i)=>add(e.id,'/rules/'+i))
    pack.paths?.forEach((e,i)=>{
      add(e.id,'/paths/'+i)
      for(const [n,point] of e.points.entries()){
        const prev=e.points[n-1]
        if(prev&&plane(prev,point)<.01)issue('degenerate-path','Path segment has no horizontal extent',e.id)
      }
    })
    out.paths.push(...pack.paths??[])
    out.entities.push(...pack.entities,...payload);out.actions.push(...pack.actions||[]);out.rules.push(...pack.rules||[])
    for(const [name,path] of Object.entries(pack.models||{})){
      const key='asset.'+name
      add(key,'/models/'+name)
      try{
        let asset=assets.get(path)
        if(!asset){asset=inspectGLB(resolve(options.root??'.','public',path));assets.set(path,asset)}
        out.models[name]={...asset.asset,path}
      }catch(e){issue('invalid-asset',String(e),key)}
    }
  }
  let sourceAccess:SourceAccess|undefined
  try{
    const surface=surfaceFor(out)
    surface?.layers?.verifyModels(out.models)
    sourceAccess=applyStreetAccess(out,surface)
  }
  catch(e){issue('spatial-package',String(e),base.id)}
  const entities=new Map(out.entities.map(e=>[e.id,e]))
  function ref(from:string,to:string,type?:'anchor'|'zone'|'grip'|'slide'|'water'|'ride'|'ring'){
    if(to==='world'||to==='player'){
      if(type)issue('missing-capability',to+' needs '+type,from,to)
      return
    }
    const dst=index[to],src=index[from]
    if(!dst){issue('missing-reference',from+' → '+to,from,to);return}
    if(type&&!entities.get(to)?.[type])issue('missing-capability',to+' needs '+type,from,to)
    if(src&&src.pack!==dst.pack&&!byId.get(src.pack)!.p.requires?.includes(dst.pack))
      issue('undeclared-dependency',src.pack+' must declare '+dst.pack,from,to)
    const list=refs[to]??(refs[to]=[])
    if(!list.includes(from))list.push(from)
  }
  for(const pack of active){
    const mount=byId.get(pack.id)!.src.mount
    if(!mount)continue
    const paired=new Set<string>()
    for(const [key,role] of Object.entries(mount.ports)){
      const id=mount.bindings[key],target=entities.get(id)
      if(!target||!hasPort(target,role))
        issue('incompatible-binding',pack.id+' port '+key+' needs '+role,pack.id,id)
      else if(!pack.requires?.includes(index[id]?.pack))
        issue('undeclared-dependency',pack.id+' must declare '+index[id]?.pack,pack.id,id)
      else if(role==='pair.prop'||role==='pair.blaster'){
        if(paired.has(id))issue('incompatible-binding',pack.id+' port '+key+' needs a distinct paired item',pack.id,id)
        paired.add(id)
      }
    }
  }
  for(const app of out.apps??[]){
    if(app.zone)ref(app.id,app.zone,'zone')
    for(const {cmd,id} of app.entries){
      const owner=app.id+'.'+id
      if(!('id'in cmd))continue
      ref(owner,cmd.id)
      const e=entities.get(cmd.id)
      if(cmd.type==='action'?!out.actions.some(a=>a.id===cmd.id):cmd.type==='travel'?!e?.anchor?.travel:
        cmd.type==='summon'?!e?.ride?.summon:!e)
        issue('app-command','Invalid '+cmd.type+' target '+cmd.id,owner,cmd.id)
    }
  }
  if(!entities.get(out.spawn)?.anchor)issue('spawn','Missing spawn anchor '+out.spawn,base.id,out.spawn)
  // A follow-up belongs to the person the player questioned. Check all
  // prerequisite chains once here so runtime selection never recurses.
  const questions=new Map<string,string>()
  const owners=new Map<string,string>()
  for(const e of out.entities){
    const r=e.resident
    if(!r?.asides)continue
    if(r.kit)issue('aside-speaker','A match-only actor cannot answer off-court questions',e.id)
    for(const a of r.asides){
      const slot=e.id+'/'+a.id
      if(owners.has(slot)||new Set(a.answers.map(v=>v.id)).size!==a.answers.length||
         a.when?.line!==undefined&&a.when.line>=r.lines.length)
        issue('aside-question','Check unique topics, unique answers and the greeting index for '+a.id,e.id)
      owners.set(slot,e.id)
      if(a.when?.job&&a.when.job===a.when.before)
        issue('aside-job','A conversation cannot be before and after the same errand',e.id)
      for(const job of [a.when?.job,a.when?.before])if(job){
        ref(e.id,job)
        if(!out.actions.some(v=>v.id===job&&v.errand))
          issue('aside-job','Expected an errand for '+a.id,e.id,job)
      }
      const h=a.when?.heard
      if(!h)continue
      if(h.who!==e.id)ref(e.id,h.who)
      const other=entities.get(h.who)?.resident?.asides?.find(v=>v.id===h.topic)
      if(!other||h.choice&&!other.answers.some(v=>v.id===h.choice))
        issue('aside-memory','Unknown conversation or answer for '+a.id,e.id,h.who)
      questions.set(slot,h.who+'/'+h.topic)
    }
  }
  const checked=new Set<string>()
  for(const start of questions.keys()){
    const seen=new Set<string>()
    for(let k:string|undefined=start;k&&!checked.has(k);k=questions.get(k)){
      if(seen.has(k)){issue('aside-loop','Circular conversation prerequisite '+k,owners.get(k)!);break}
      seen.add(k)
    }
    for(const k of seen)checked.add(k)
  }
  const plots=new Map<string,string>()
  const coaches=new Set<string>(),balls=new Set<string>()
  for(const e of out.entities){
    const {id,body,view,slide,ride}=e
    if(isField(e)){
      const f=e.pitch,b=entities.get(f.ball),squad=out.entities.filter(isFootballer).filter(r=>r.footballer.field===id)
      if(f.host&&!squad.some(r=>r.id===f.host))issue('pitch-host','Choose the organiser from this pitch’s roster',id,f.host)
      ref(id,f.entry,'anchor')
      if(!entities.get(f.entry)?.anchor?.travel)issue('pitch-entry','Use a travel anchor by the touchline',id,f.entry)
      ref(id,f.ball,'grip')
      if(!b||b.body?.shape!=='ball'||b.body.mode!=='dynamic'||b.body.radius<.08||b.body.radius>.14||b.grip?.tool||
        !b.tags?.includes('football')||!!b.grip?.dribble||balls.has(f.ball)||body||e.grip||f.width>=f.length)
        issue('pitch-ball','Give each pitch one portable football with its own dynamic body',id,f.ball)
      balls.add(f.ball)
      const roles=new Set(['0:forward']),kits=new Set<string>()
      for(const r of squad){
        const {role,team,number}=r.footballer
        roles.add(team+':'+role);kits.add(team+':'+number)
      }
      if(squad.length!==9||roles.size!==10||kits.size!==9)
        issue('pitch-roster','Each team needs a keeper, back and two wide runners. Only the visiting team also needs a forward. Use unique squad numbers.',id)
    }
    if(e.footballer){
      const key=e.footballer.field
      ref(id,key)
      if(!entities.get(key)?.pitch||body||e.resident||e.zone||e.grip||e.seat||ride||e.anchor||e.view||e.pitch||e.slide||e.ring||e.water||e.court)
        issue('pitch-player','A footballer needs a pitch and a dedicated actor capsule',id,key)
    }
    if(e.anchor?.transfer){
      const {entrance,room}=e.anchor.transfer
      ref(id,entrance);ref(id,room)
      const gate=entities.get(entrance),area=entities.get(room)
      if(!e.anchor.travel||!gate?.anchor?.travel||gate.anchor.transfer||entrance===id||!area?.zone)
        issue('floor-transfer','A transfer needs a travel destination, a separate direct entrance and a room volume',id,entrance)
    }
    if(e.anchor?.meet){
      ref(id,e.anchor.meet)
      const host=entities.get(e.anchor.meet)
      if(!host?.resident||host.resident.kit||dist(e.p,host.p)>2.6||plane(e.p,host.p)<.72)
        issue('meeting-point','Use a nearby unoccupied place within conversation range',id,e.anchor.meet)
    }
    if(e.resident){
      const r=e.resident
      if(body||e.water||e.slide||ride||e.view||e.seat||e.ring||e.grip||e.anchor||e.zone||e.court)
        issue('resident-body','A person owns a dedicated capsule with the origin at their feet',id)
      if(r.kit){
        ref(id,r.kit,'grip')
        if(entities.get(r.kit)?.grip?.tool!=='blaster')issue('resident-kit','Expected a soft-ball toy',id,r.kit)
      }
      if(r.returnItem){
        ref(id,r.returnItem,'grip')
        const ball=entities.get(r.returnItem)
        if(!canDribble(ball)||ball?.body?.shape!=='ball'||Math.abs(ball.body.radius-.122)>.021)issue('resident-ball','Expected a dribblable ball',id,r.returnItem)
      }
      if(r.courtMentor){
        const {practice,ring,range}=r.courtMentor
        ref(id,practice);ref(id,ring,'ring')
        const drill=out.actions.find(a=>a.id===practice)
        const basket=entities.get(ring),ball=r.returnItem&&entities.get(r.returnItem)
        const line=drill?.at&&entities.get(drill.at)
        if(!ball||!basket?.ring||!ball.tags?.includes(basket.ring.accept)||!drill||drill.item!==ball.id||
            drill.scrimmage||drill.returnAfter||drill.timeLimit||!line||!line.anchor||
            plane(e.p,basket.p)>range||plane(e.p,line.p)>range||Math.abs(line.p[1]-e.p[1])>1.25||
            r.kit||r.offer||r.portrait||coaches.has(practice))
          issue('resident-mentor','Each mentor needs a nearby compatible basket, a unique free practice and its return ball',id,practice,ring)
        coaches.add(practice)
      }
      if(r.inviteRange&&!r.offer)issue('resident-offer','Approach invitations need an activity',id)
      if(r.offer){
        ref(id,r.offer)
        if(!out.actions.some(a=>a.id===r.offer))issue('resident-offer','Expected an activity',id,r.offer)
      }else if(r.invitation||r.thanks)issue('resident-offer','Specify the activity for this invitation',id)
      if(r.walk?.some(p=>plane(p,e.p)>50||Math.abs(p[1]-e.p[1])>5))issue('resident-walk','Local stroll points must stay near home',id)
    }
    if(e.water){
      const {size,faces,basin}=e.water
      if(!!size===!!faces)issue('water-surface','A water surface needs one of size or faces',id)
      if(body||slide||ride||e.grip)issue('water-body','Water is a volume. Put any solid basin or platform on a separate entity',id)
      if(basin&&!out.atlas)issue('water-terrain','The basin option requires surveyed terrain',id)
      if(faces?.some(([[x,,z],[a,,b],[c,,d]])=>Math.abs((a-x)*(d-z)-(b-z)*(c-x))<1e-7))
        issue('water-face','A water triangle must have a nonzero horizontal area',id)
    }
    if(e.plot){
      const plot=e.plot
      for(const key of ['plot.'+plot.key,...plot.inventory]){
        const other=plots.get(key)
        if(other)issue('plot-conflict','Duplicate binding '+key,other,id)
        plots.set(key,id)
      }
      for(const entry of plot.entries)ref(id,entry,'anchor')
      for(const a of plot.aliases??[]){
        if(a.kind==='corridor'){
          if(!a.entry||!plot.entries.includes(a.entry)||!a.code||!plot.inventory.includes(a.code))
            issue('plot-corridor','Corridor must reference an assigned inventory code and existing entry',id)
        }else if(a.entry)issue('plot-corridor','Only a named corridor may resolve to an indoor entry',id)
        if(a.kind==='group'&&(!a.code||!plot.candidates.includes(a.code)))
          issue('plot-group','Shared outlines must retain their unassigned candidate codes',id)
      }
      if((plot.inventory.length||plot.aliases?.length)&&plot.model<4)issue('plot-evidence','Insufficient source geometry',id)
      if(Math.abs(e.p[1]-plot.base)>.001)issue('plot-datum','Vertical datum differs from model base',id)
      if(plot.candidates.some(k=>plot.inventory.includes(k)))issue('plot-ambiguous','Candidate cannot be a binding',id)
      if(body||view)issue('plot-duplicate','The model is provided by the spatial pack',id)
    }
    if(e.seat){
      const passenger=ride?.cabin&&body?.shape==='box'&&body.mode==='kinematic'
      if(body?.shape!=='box'||!passenger&&(body.mode==='kinematic'||ride)||slide)
        issue('seat-host','A seat needs a support or a vehicle cabin with a passenger entrance',id)
      const unique=new Set<string>()
      for(const slot of e.seat.slots){
        const key=id+'.'+slot.id
        if(unique.has(key)||entities.has(key)||key.length>100)issue('seat-id','Duplicate, ambiguous or oversized seat key '+key,id)
        if(body?.shape==='box'&&slot.at.some((v,i)=>Math.abs(v)>body.size[i]/2+.12))issue('seat-pose','Seat outside support '+key,id)
        if(!!slot.entry!==!!passenger)issue('seat-entry','Cabin seats require a ground entry, other seats cannot declare one',id)
        if(passenger&&slot.entry&&body?.shape==='box'){
          const [x,y,z]=slot.entry,[w,,l]=body.size
          if(Math.abs(x)<w/2+.30||Math.abs(x)>w/2+.76||Math.abs(y+ride.offset[1])>.09||
            Math.abs(z)>l*.5+.19||Math.abs(z-slot.at[2])>.83||Math.abs(slot.at[0])>w*.5-.12||
            slot.at[1]-slot.height-y<0||slot.at[1]-slot.height-y>.62||e.seat.slots.length>64)
            issue('seat-entry','Passenger step must be alongside its own row at road height',id)
        }
        unique.add(key)
      }
    }
    if(e.grip&&body?.mode!=='dynamic')issue('grip','Only dynamic bodies may be carried',id)
    const tool=e.grip?.tool
    if((e.grip?.rounds!==undefined||e.grip?.feed)&&tool!=='blaster')issue('tool-payload','Soft rounds require a toy launcher',id)
    for(let i=0;i<capacity(e);i++)ref(roundId(id,i),id,'grip')
    if(tool&&(body?.shape!=='box'||e.seat||e.grip?.dribble))
      issue('tool-body','Hand tools require a movable box without seat slots or dribbling',id)
    const h=e.grip?.handling,f=e.grip?.feed
    if(e.rhythm||view?.kind==='rhythm'){
      if(!e.rhythm||new Set(e.rhythm.songs).size!==e.rhythm.songs.length||view?.kind!=='rhythm'||view.asset||
        body?.shape!=='box'||body.mode!=='fixed'||body.rotation||e.seat||e.slide||ride||e.grip||
        !uniformCabinet(body.size))
        issue('rhythm-cabinet','A twin console needs a uniformly scaled 2.03 × 2.20 × 0.84 m fixed box and a distinct song list',id)
    }
    if(view?.design&&view.kind!=='blaster')issue('tool-view','Toy moulds need the built-in toy view',id)
    if(view?.kind==='cart'&&!ride?.cart)issue('cart-view','Shopping cart geometry needs a pushable frame',id)
    if(h&&tool!=='prop'&&tool!=='blaster')issue('tool-stance','Handling requires a prop or a soft toy',id)
    if(h?.stance==='long'&&!e.grip?.sockets?.left)issue('tool-stance','A long prop needs a support contact',id)
    if(h?.paired&&(h.stance==='long'||e.grip?.sockets?.left))
      issue('tool-stance','Pairing requires one free hand',id)
    if(tool==='prop'&&!e.grip?.sockets)issue('tool-sockets','An authored prop needs an explicit right hand contact',id)
    for(const point of [h?.carry,h?.sight])if(point&&(point[0]<0||point[0]>.62||point[1]<.6||point[1]>1.92||point[2]>0||point[2]<-.82))
      issue('tool-stance','Carry and sight must be within the standing hand envelope',id)
    if(f&&body?.shape==='box'){
      const inside=(p:number[])=>p.every((v,k)=>Math.abs(v)<=body.size[k]/2+.001)
      if(!inside(f.port)||Math.hypot(...f.axis)<1e-5||f.muzzle&&(!inside(f.muzzle)||f.muzzle[2]>-.5*body.size[2]+.002))
        issue('tool-feed','Use an in-body port, a nonzero slide axis and a muzzle on the front face',id)
    }
    if(e.grip?.sockets){
      const message=tool&&body?.shape==='box'?socketIssue(tool,body.size,e.grip.sockets):'A palm contact requires a hand tool'
      if(message)issue('tool-sockets',message,id)
    }
    if(view&&(view.kind==='camera'||view.kind==='racket'||view.kind==='blaster')&&view.kind!==tool)
      issue('tool-view','Procedural hand tool art must agree with grip.tool',id)
    if(e.grip?.dribble&&body?.shape!=='ball')issue('grip','Dribbling requires a dynamic ball',id)
    if(body?.mode==='dynamic'&&!body.mass)issue('mass','Dynamic body needs mass (kg)',id)
    if(body?.rotation&&e.yaw!==undefined)issue('orientation','Supply rotation or yaw once',id)
    if(slide){
      ref(id,slide.gate,'zone')
      if(slide.pocket){
        ref(id,slide.pocket,'zone')
        const pocket=entities.get(slide.pocket)
        if(pocket&&body?.shape==='box'){
          const dx=pocket.p[0]-e.p[0],dz=pocket.p[2]-e.p[2],yaw=e.yaw??0
          if(slide.pocket===slide.gate||Math.hypot(dx,dz)<.05||Math.hypot(dx,dz)>1.4||
            Math.abs(dx*Math.cos(yaw)-dz*Math.sin(yaw))>.025||Math.abs(e.p[1]-pocket.p[1])>.035)
            issue('panel-pocket','Centre the storage zone directly behind the panel',id)
        }
      }
      if(body?.mode!=='kinematic'||body.shape!=='box'||ride||body.rotation)
        issue('slide','A panel needs a dedicated kinematic box. Orient it with yaw.',id)
      else {
        const distance=panelPath(slide,body.size)
        if(distance<.01)issue('slide','A panel needs at least 1 cm of travel at its outer edge',id)
        if('hinge'in slide){
          const {pivot,angle}=slide.hinge
          if(Math.abs(angle)<.01||[0,2].some(i=>Math.abs(pivot[i])>body.size[i]/2+.08))
            issue('hinge','Place the vertical axis on or within 8 cm of the panel and use a nonzero angle',id)
        }
        if(('hinge'in slide||slide.manual)&&(distance/slide.seconds>12||Math.min(...body.size)<.012))
          issue('panel-speed','Manual and hinged panels require at least 12 mm thickness and at most 12 m/s tip speed',id)
      }
    }
    if(ride){
      if(body?.mode!=='kinematic'||body.shape!=='box')issue('ride','Expected a kinematic vehicle body',id)
      if(ride.access){
        const {stand,entry}=ride.access
        const extent=ride.cabin&&body?.shape==='box'?Math.hypot(body.size[0]*.5+1.45,body.size[2]*.5):2.2
        if(plane(stand,e.p)<.36||plane(stand,e.p)>extent||Math.abs(stand[1]-e.p[1])>(ride.cabin?ride.offset[1]+.86:1.6)||
          plane(stand,entry)>6||Math.abs(stand[1]-entry[1])>1.1)
          issue('vehicle-access','Initial boarding point must be beside the chassis and connected to its bay',id)
      }
      if(ride.deck&&body?.shape==='box'){
        const {rear}=ride.deck,[w,h,l]=body.size
        const fits=([x,y,z]:Vec)=>Math.abs(x)<w/2&&y>0&&y<h&&Math.abs(z-ride.offset[2])<l/2
        if(ride.pedals||ride.cabin||ride.cart||!ride.tyres||![rear,ride.foot].every(fits)||
          ride.deck.parkHeight>ride.seat[1]||ride.deck.parkHeight<ride.seat[1]-.17||
          Math.abs(rear[1]-ride.foot[1])>.045||rear[2]-ride.foot[2]<.17||rear[2]-ride.foot[2]>.46||
          ride.seat[1]-ride.foot[1]<.6||ride.seat[1]-ride.foot[1]>.82)
          issue('deck-fit','Keep both shoes in staggered positions on the footboard beneath the standing rider',id)
      }
      if(ride.frontRadius!==undefined&&(!ride.frontHub||!ride.rearHub||ride.cart||Math.abs(ride.frontHub[1]-ride.frontRadius)>.003||
        Math.abs(ride.rearHub[1]-ride.wheelRadius)>.003||Math.abs(ride.frontRadius-ride.wheelRadius)>=ride.wheelbase*.5))
        issue('vehicle-fit','Staggered wheels need front and rear hubs at their respective rolling radii',id)
      if(ride.parkPitch!==undefined&&body?.rotation)issue('vehicle-fit','Choose vehicle yaw and parkPitch, not a second body rotation',id)
      if(ride.wheelbase<.2||ride.wheelRadius<.025||ride.maxSpeed>24||Math.hypot(...ride.steeringAxis)<.1)issue('vehicle-fit','Invalid axle, wheel, speed or steering axis',id)
      if(ride.cart&&body?.shape==='box'){
        const {cart,frontHub:f,rearHub:r,wheelRadius:radius,seat,grip,offset}=ride
        const [w,h,l]=body.size
        if(ride.cabin||ride.pedals||ride.stand||ride.tyres||ride.clearance||!ride.basket||!f||!r||
          Math.min(cart.track,cart.rearTrack)<.15||Math.max(cart.track,cart.rearTrack)>w||
          Math.abs(r[2]-f[2]-ride.wheelbase)>.003||cart.trail>radius||
          [f,r].some(q=>q[0]!==0||Math.abs(q[1]-radius)>.003||Math.abs(q[2]-offset[2])+radius>l*.5)||
          offset[0]!==0||Math.abs(offset[1]-.5*h)>.003||seat[0]!==0||seat[2]<offset[2]+l*.5+.3||
          seat[2]-grip[2]>.56||seat[2]-grip[2]<.24||grip[0]<=0||grip[0]>w*.5||
          grip[1]<.72||grip[1]>Math.min(h,1.27)||Math.abs(grip[2]-offset[2])>l*.5)
          issue('vehicle-fit','Push carts need four wheel contacts and a standing operator within reach of the crossbar',id)
      }
      if(ride.tyres&&body?.shape==='box'&&(ride.cabin||!ride.frontHub||!ride.rearHub||
        ride.tyres.some(({width,offsetX},i)=>Math.abs((i?ride.rearHub!:ride.frontHub!)[0]+offsetX)+width*.5>body.size[0]*.5+.0075)))
        issue('vehicle-fit','Two-wheel sections require front and rear hubs and must fit within the handlebar envelope',id)
      if(ride.basket){
        const {floor:[x,y,z],base,rim,height}=ride.basket
        const [cx,cy,cz]=ride.offset
        if(ride.cabin){
          if(body?.shape!=='box'||ride.cabin.deck||height<.055||Math.abs(x-cx)+rim[0]/2+.012>body.size[0]/2||
            base.some((n,i)=>n<.12||rim[i]!==n)||z+rim[1]/2+.012>cz+body.size[2]/2||
            z-rim[1]/2<Math.max(ride.seat[2]+.23,cz-body.size[2]/2+.25)||
            y<cy-body.size[1]/2+.14||y+height>cy+body.size[1]/2)
            issue('vehicle-fit','A chassis bed must fit aft of the driver with room for its floor and four sides',id)
        }else if(ride.basket.tailgate||!ride.cart&&!ride.steeringPivot||body?.shape!=='box'||height<.025||
          base.some((n,i)=>n<.05||n>rim[i]||rim[i]>.85||rim[i]-n>height*2)||
          Math.abs(x-cx)+rim[0]/2>body.size[0]/2||y<cy-body.size[1]/2+.03||
          y+height>cy+body.size[1]/2||z-rim[1]/2<cz-body.size[2]/2||z+rim[1]/2>cz+(ride.cart?body.size[2]/2:0))
          issue('vehicle-fit','Basket needs a tapered open rim inside the front steering envelope',id)
      }
      if(ride.cabin&&body?.shape==='box'){
        const {eye,steeringRatio,track,entry,steps,dashboard,door,trike,deck}=ride.cabin
        const [w,h,l]=body.size
        if(deck&&(deck[0][0]!==-1||deck.at(-1)![0]!==1||
          deck.some(([z,y],i)=>y<=ride.offset[1]-h/2+.08||y>ride.offset[1]+h/2+.001||i>0&&(z-deck[i-1][0])*l<.1)))
          issue('vehicle-fit','Cabin deck must run from nose to tail in increasing order inside the shell',id)
        const canopy=ride.cabin.canopy
        if(canopy){
          const {front,rear,profile,skin}=canopy,[cx,cy,cz]=ride.offset
          if(!ride.basket||rear-front<.1||front<cz-l/2||rear>cz+l/2||skin<.006||
            profile.some(([x,y],i)=>Math.abs(x-cx)>w/2+.001||y>cy+h/2+.001||
              y-skin<eye[1]+.15||i>0&&x-profile[i-1][0]<.025))
            issue('vehicle-fit','Keep the cargo canopy inside the body, above the driver, with increasing X',id)
        }
        const fits=([x,y,z]:Vec)=>Math.abs(x)<w*.5&&y>.01&&y<h&&Math.abs(z)<l*.5
        if(trike){
          // The single fork turns through its own front hub. A parallel
          // but offset axis needs moving hub contacts, not this layout.
          const f=ride.frontHub,r=ride.rearHub,p=ride.steeringPivot,[x,y,z]=ride.steeringAxis
          if(ride.cabin.tyres||ride.cabin.yoke||steeringRatio!==1||!f||!r||!p||
            Math.abs(f[0])+Math.abs(r[0])+Math.abs(p[0])+Math.abs(x)>.001||y<.85||
            Math.abs((f[1]-p[1])*z-(f[2]-p[2])*y)>.001||
            Math.abs(f[1]-(ride.frontRadius??ride.wheelRadius))>.001||Math.abs(r[1]-ride.wheelRadius)>.001||
            Math.abs(trike.front.offsetX)+trike.front.width*.5>w*.5||
            trike.rear.some(({width,outset})=>width>=track||Math.abs(track*.5+outset)+width*.5>w*.5+.0075))
            issue('trike-fit','Align the steering axis with the front hub and declare three tyre sections within the chassis',id)
        }
        if(ride.cabin.loadHeight!==undefined&&(ride.cabin.loadHeight<ride.wheelRadius||ride.cabin.loadHeight>h))
          issue('vehicle-fit','Cornering load height must fit between the axle and the roof',id)
        if(door?.span&&(door.span[0]>door.hinge[1]||door.span[1]<door.hinge[1]||
          door.span[1]-door.span[0]<.23||door.span[1]>h+.01))
          issue('door-sweep','Door span must include its hinge and fit below the roof',id)
        if(door&&(!fits(door.hinge)||!fits(door.tip)||door.hinge[0]<w*.28||door.tip[0]<w*.28||
          door.tip[2]-door.hinge[2]<.56||Math.abs(door.tip[1]-door.hinge[1])>.19||
          (door.tip[2]-door.hinge[2])*Math.sin(door.yaw)+(door.tip[0]-door.hinge[0])*(Math.cos(door.yaw)-1)<.66))
          issue('door-sweep','The front door must pivot at the side of the chassis and leave a body-width opening',id)
        // A low, open racing cockpit is entered over the side sill.
        // Its final step can be above the bucket but below the eye.
        const stepLimit=ride.cabin.yoke&&!door&&ride.seat[1]<.25?eye[1]:ride.seat[1]
        const rear=ride.cabin.rearTrack??track
        if(ride.pedals||!ride.steeringPivot||!ride.frontHub||!ride.rearHub||
          trike&&ride.cabin.rearTrack!==undefined||[track,rear].some(t=>t<.62||t>w||t>1.4*ride.wheelbase)||
          ride.cabin.tyres?.some(({width,outset},i)=>Math.max(width,2*Math.abs(outset))>=(i<2?track:rear))||
          steeringRatio<1||ride.wheelbase>l||Math.abs(ride.rearHub[2]-ride.frontHub[2]-ride.wheelbase)>.02||
          ![ride.seat,ride.foot,ride.grip,ride.steeringPivot].every(fits)||eye[1]<=ride.seat[1]||
          !(fits(eye)||trike&&eye[1]<=ride.seat[1]+.85&&fits([eye[0],ride.seat[1],eye[2]]))||
          entry.some(([x,y,z])=>Math.abs(x)<w*.5+.26||Math.abs(x)>w*.5+1.4||Math.abs(y)>.4||Math.abs(z)>l*.5)||
          steps.some(([x,y,z],i)=>x<0||x>w*.5+.44||y<=0||y>stepLimit||Math.abs(z)>l*.5||i>0&&y<=steps[i-1][1])||
          dashboard&&(!fits(dashboard.center)||Math.hypot(...dashboard.normal)<.1))
          issue('cabin-fit','Check axle spacing, cab anchors, steps and door access against the chassis envelope',id)
      }
      if(ride.pedals){
        const {pivot,left,right,shoeOffset}=ride.pedals
        const radius=Math.hypot(right[1]-pivot[1],right[2]-pivot[2])
        if(radius<.06||radius>.27||pivot[1]-radius-shoeOffset<=.01||
          left[0]>=pivot[0]||right[0]<=pivot[0]||pivot.some((x,i)=>Math.abs(left[i]+right[i]-2*x)>.003)||
          ride.foot.some((x,i)=>Math.abs(x-right[i]-(i===1?shoeOffset:0))>.003))
          issue('pedal-fit','Use opposing cranks with ground clearance and register the right shoe on top of its pedal',id)
      }
      if(ride.clearance&&body?.shape==='box'){
        const {below,bands,frontHalfWidth}=ride.clearance
        const [width,height,length]=body.size
        if(frontHalfWidth!==undefined&&(!ride.tyres||frontHalfWidth>width*.5+.0075))
          issue('vehicle-fit','A lower front profile needs two measured wheels and must fit within the handlebar envelope',id)
        if(below<=.12||below>=height||bands.some(([start,half],i)=>start<0||start>=length*.5+.096||
            i>0&&start<=bands[i-1][0]||half<.02||half>width*.5+.0075))
          issue('vehicle-fit','Rear profile must stay inside the lower vehicle envelope',id)
      }
      for(const p of ride.parking)ref(id,p,'anchor')
      for(const z of ride.noRide??[])ref(id,z,'zone')
    }
    if(view?.footing!==undefined&&(view.kind!=='box'||body?.mode!=='fixed'||body.shape!=='box'||body.rotation))
      issue('footing-body','Foundation infill requires a level fixed box',id)
    if(view?.kind==='sideline'&&(body?.shape!=='box'||body.mode!=='fixed'||body.size[0]<.12||body.size[1]<1||body.size[2]<1))
      issue('sideline-body','A club screen needs a fixed box in metres with room for the padded frame',id)
    if(view?.kind==='case'&&body?.shape!=='box')issue('case-body','A flight case needs a box collider',id)
    if(view?.kind==='lathe'&&body?.shape!=='lathe'||body?.shape==='lathe'&&view&&!['lathe','node','model'].includes(view.kind))
      issue('lathe-view','A rotational primitive must use the same profile for visible and physical geometry',id)
    if(view?.detailAsset){
      const detail=view.detailAsset
      if(!ride||view.kind!=='vehicle'||!out.models[detail]||out.entities.some(q=>q.view?.asset===detail))
        issue('vehicle-detail','A dedicated near mesh must be a registered vehicle detail asset',id)
      else ref(id,'asset.'+detail)
    }
    if(view&&['model','vehicle','node'].includes(view.kind)){
      const asset=view.asset&&out.models[view.asset]
      if(!view.asset||!asset)issue('model','No such model '+view.asset,id)
      else{
        ref(id,'asset.'+view.asset)
        const info=assets.get(asset.path)!
        if(view.kind==='node'&&(!view.node||!info.names.has(view.node)||info.dups.has(view.node)))issue('node','Need exactly one GLB node '+view.node,id)
      }
    }
    if(e.ring&&e.ring.radius<=e.ring.tube)issue('ring','Invalid ring dimensions',id)
  }
  if(out.atlas?.fragments){
    const pages=new Set(out.atlas.pages.map(row=>row[11]))
    for(const [key,rows] of Object.entries(out.atlas.fragments)){
      if(!pages.has(key))issue('fragment','Unknown page '+key,out.id)
      rows.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
      let chunk=-1,end=0
      for(const [slot,start,count,id] of rows){
        if(!entities.has(id)||![slot,start,count].every(Number.isSafeInteger)||slot<0||start<0||count<=0||
          slot===chunk&&start<end)issue('fragment','Invalid or overlapping spatial range '+key,id)
        chunk=slot;end=start+count
      }
    }
  }
  const corridors=new Set<string>()
  for(const p of out.paths)if(p.destination){
    const to=entities.get(p.destination),bay=to?.ride?.access?.stand
    ref(p.id,p.destination,bay?'ride':'anchor')
    if(!p.site||!p.walkOnly||corridors.has(p.destination)||to&&plane(bay??to.p,p.points.at(-1)!)>.75)
      issue('corridor','Missing site, duplicate or disconnected walk route',p.id,p.destination)
    for(let i=1;i<p.points.length;i++){
      const a=p.points[i-1],b=p.points[i]
      if(Math.abs(a[1]-b[1])>plane(a,b)*1.08+.24)issue('corridor-rise','Route jumps between floors',p.id)
    }
    corridors.add(p.destination)
  }
  const producers=new Map(out.rules.map(r=>[r.id,r]))
  function listen(from:string,on:Match){
    const desc=Object.hasOwn(catalog,on.type)?catalog[on.type]:on.type.startsWith('custom.')?signalDescriptor:undefined
    if(!desc)issue('unknown-event','Unknown event '+on.type,from)
    if(desc?.origins&&on.origin&&!desc.origins.includes(on.origin))
      issue('unknown-event-origin',on.type+' comes from '+desc.origins.join(', '),from)
    if(desc&&on.where)for(const key of Object.keys(on.where)){
      if(!desc.fields.includes(key))issue('unknown-event-field',on.type+' does not expose '+key,from)
      const allowed=invalidSelector(desc,key,on.where[key])
      if(allowed)issue('invalid-event-value',on.type+'.'+key+' expects '+allowed.join(' or '),from)
    }
    for(const key of [on.subject,on.target])if(key)ref(from,key)
    if(on.type==='actor.footstep'&&on.where?.water!==undefined){
      if(typeof on.where.water==='string')ref(from,on.where.water,'water')
      else issue('invalid-event-source','actor.footstep water needs a water ID',from)
    }
    if(desc?.fields.includes('rule')&&on.where?.rule!==undefined){
      const id=on.where.rule
      if(typeof id!=='string')issue('invalid-event-source',on.type+' rule needs a rule ID',from)
      else{
        ref(from,id)
        const producer=producers.get(id)
        if(!producer||!publishes(producer,on))
          issue('invalid-event-source',id+' cannot emit this '+on.type,from,id)
      }
    }
    if((on.type==='seat.occupied'||on.type==='seat.vacated')&&typeof on.where?.host==='string'){
      const id=on.where.host
      ref(from,id)
      if(!entities.get(id)?.seat)issue('missing-capability',id+' needs seat',from,id)
    }
  }
  for(const m of out.milestones??[]){
    listen(m.id,m.on)
    if(m.guide)ref(m.id,m.guide,'anchor')
    if(m.on.origin==='agent'||m.on.origin==='debug')
      issue('invalid-milestone-origin','Milestones observe gameplay only',m.id)
    if(m.proof&&!supportsProof(m))
      issue('invalid-milestone-proof','Unknown proof or wrong event for '+m.proof,m.id)
  }
  const remembers=(c:Memory,owner:string,page?:string)=>{
    if('job' in c)return owner!==c.job&&out.actions.some(t=>t.id===c.job&&t.errand)
    if('heard' in c){
      const peer=entities.get(c.heard.who)?.resident?.asides?.find(row=>row.id===c.heard.topic)
      return !!peer&&(!c.heard.choice||peer.answers.some(row=>row.id===c.heard.choice))
    }
    const source=out.actions.find(t=>t.id===c.story)?.story?.pages.find(row=>row.id===c.page)
    return !!source?.answers&&!(c.story===owner&&c.page===page)&&(!c.choice||
      source.answers.some(row=>row.id===c.choice)||source.variants?.some(v=>v.answers?.some(row=>row.id===c.choice)))
  }
  const errandParcels=new Set<string>(),topics=new Set<string>()
  for(const a of out.actions){
    if(a.story){
      const {cast,walk,pages,topic}=a.story,lead=cast[0],start=entities.get(lead.id)
      if(topic){
        ref(a.id,topic.activity)
        const game=out.actions.find(v=>v.id===topic.activity)?.scrimmage
        if(!game||game.host!==lead.id||game.meet!==lead.at||cast.length!==1||walk||topics.has(topic.activity))
          issue('story-topic','Link one optional conversation to its own sign-up host',a.id,topic.activity)
        if(topic.relief&&!pages.some(p=>p.id===topic.relief&&p.ending&&p.who===lead.id))
          issue('story-relief','Choose an ending spoken by the sign-up host',a.id,topic.relief)
        topics.add(topic.activity)
      }
      if(a.at!==lead.at||pages[0].who!==lead.id||a.errand||a.scrimmage||a.item||a.equip||
        a.facing||a.zone||a.steps||a.progress||a.route||a.result||a.timeLimit||a.returnAfter)
        issue('invalid-story','Start with the first speaker at their own meeting point',a.id)
      const roles=new Set<string>(),distance=(p:Vec,q:Vec)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])
      for(const role of cast){
        ref(a.id,role.id);ref(a.id,role.at,'anchor')
        const e=entities.get(role.id),at=entities.get(role.at)
        if(roles.has(role.id)||!e?.resident||e.resident.kit||e.resident.inviteRange&&!topic||
          !at?.anchor?.travel||distance(e.p,at.p)>(topic?e.resident.inviteRange??0:2.7))issue('story-speaker','Each speaker needs a reachable post',a.id,role.id)
        roles.add(role.id)
      }
      const replies=(p:typeof pages[number])=>[...p.answers??[],...p.variants?.flatMap(v=>v.answers??[])??[]]
      if(walk){
        ref(a.id,walk.arrival,'anchor')
        const end=entities.get(walk.arrival)
        if(!start||!end?.anchor?.travel||distance(start.p,walk.path[0])>.24||
          distance(end.p,walk.path.at(-1)!)>2.7||walk.lines.some((v,i)=>i>0&&walk.lines[i-1].at>=v.at)||
          walk.path.some((p,i)=>i&&(plane(p,walk.path[i-1])<.5||distance(p,walk.path[i-1])>45||
            Math.abs(p[1]-walk.path[i-1][1])>4))||!pages.some(p=>replies(p).some(v=>v.walk)))
          issue('story-walk','Check the physical start, arrival, path and ordered cues',a.id)
      }
      const book=new Map(pages.map(p=>[p.id,p])),visited=new Set<string>(),stack=new Set<string>()
      if(book.size!==pages.length)issue('story-page','Give each page a unique name',a.id)
      for(const p of pages){
        if(!roles.has(p.who)||p.gesture&&(!p.ending||p.who!==lead.id||topic)||!!p.ending===!!p.answers||!!p.ending!==!!p.memory||
          p.memory&&p.memory.length!==cast.length||p.known&&!out.actions.some(t=>t.id===p.known!.job&&t.errand)||
          p.answers&&new Set(p.answers.map(a=>a.id)).size!==p.answers.length||
          replies(p).some(v=>!book.has(v.next)||v.walk&&(!walk||p.who!==lead.id||book.get(v.next)?.who!==lead.id)))
          issue('story-page','Use a known speaker, distinct valid responses or one ending with a memory for each person',a.id,p.id)
        const ids=new Set<string>(),guards=new Set<string>()
        for(const v of p.variants??[]){
          const c=v.when,signature=JSON.stringify(c)
          const valid=remembers(c,a.id,p.id)&&(!v.hint||p===pages[0])
          if(!valid||ids.has(v.id)||guards.has(signature)||v.answers&&
             (p.ending||new Set(v.answers.map(row=>row.id)).size!==v.answers.length))
            issue('story-variant','Check each remembered event, unique variant and its possible responses',a.id,p.id,v.id)
          guards.add(signature);ids.add(v.id)
        }
      }
      const seek=(id:string)=>{
        if(stack.has(id)){issue('story-loop','A scene must reach a conclusion',a.id,id);return}
        if(visited.has(id))return
        visited.add(id);stack.add(id)
        const page=book.get(id)
        if(page)for(const v of replies(page))seek(v.next)
        stack.delete(id)
      }
      seek(pages[0].id)
      if(pages.some(p=>!visited.has(p.id)))issue('story-orphan','Unreachable conversation',a.id)
    }
    if(a.errand){
      const r=a.errand,host=entities.get(r.host),meet=a.at?entities.get(a.at):undefined,stop=entities.get(r.stop)
      ref(a.id,r.host);ref(a.id,r.stop,'anchor')
      if(r.reactions&&(new Set(r.reactions.map(v=>v.id)).size!==r.reactions.length||
        new Set(r.reactions.map(v=>JSON.stringify(v.when))).size!==r.reactions.length||
        r.reactions.some(v=>!remembers(v.when,a.id)||v.late&&r.kind!=='deliver')))
        issue('errand-reaction','Check remembered events and distinct received lines',a.id)
      if(!host?.resident?.invitation||host.resident.offer!==a.id||host.resident.kit||host.resident.inviteRange||
        !meet?.anchor?.travel||!stop?.anchor?.travel||Math.hypot(...host.p.map((x,i)=>x-meet.p[i]))>2.65||
        a.scrimmage||a.item||a.equip||a.facing||a.zone||a.steps||a.progress||a.route||a.result||a.timeLimit||a.returnAfter)
        issue('invalid-errand','An errand needs a nearby meeting, a travel stop and one willing host',a.id)
      if(r.kind==='deliver'){
        ref(a.id,r.parcel,'grip');ref(a.id,r.recipient)
        const box=entities.get(r.parcel),to=entities.get(r.recipient)
        if(!box?.grip||box.grip.tool||box.body?.mode!=='dynamic'||box.body.shape!=='box'||
          Math.max(...box.body.size)>.32||errandParcels.has(r.parcel)||!to?.resident||to.resident.kit||
          to.id===r.host||!stop||Math.hypot(...to.p.map((x,i)=>x-stop.p[i]))>2.65)
          issue('invalid-parcel','Use a unique hand-sized portable box and a reachable recipient',a.id)
        errandParcels.add(r.parcel)
      }else{
        const f=r.frame
        ref(a.id,f.camera,'grip');ref(a.id,f.water);ref(a.id,f.landmark)
        const subject=entities.get(f.landmark)
        if(entities.get(f.camera)?.grip?.tool!=='camera'||!entities.get(f.water)?.water||
          !subject||Math.hypot(...f.center.map((x,i)=>x-subject.p[i]))>f.height+f.radius+4)
          issue('invalid-frame','Check the lens, water and landmark bounds',a.id)
      }
    }
    if(a.scrimmage){
      const m=a.scrimmage
      const people=[...m.roster,...m.extra?.roster??[]],starts=[...m.spawns,...m.extra?.spawns??[]]
      if(m.extra&&!m.entrance)issue('scrimmage-entry','Extra participants require real entry lanes',a.id)
      const home=a.at&&entities.get(a.at)
      if(!home||!home.anchor?.travel||!a.item||entities.get(a.item)?.grip?.tool!=='blaster'||
        a.zone||a.route||a.progress||a.steps||a.timeLimit||a.returnAfter||a.equip)
        issue('scrimmage-start','Use a travel point, a soft-ball toy and the match clock',a.id)
      ref(a.id,m.host);ref(a.id,m.meet,'anchor')
      const host=entities.get(m.host),meet=entities.get(m.meet)
      if(host?.resident?.offer!==a.id||!host.resident.inviteRange||people.includes(m.host)||
        !meet?.anchor?.travel||plane(meet.p,host.p)>host.resident.inviteRange||!home||
        [...m.guide,...m.walk].some(p=>plane(home.p,p)>42||Math.abs(p[1]-home.p[1])>8)||
        plane(home.p,m.walk.at(-1)!)>.5)
        issue('scrimmage-intro','Bind the host, meeting point, guide and player paths to this court',a.id)
      if(new Set(people).size!==people.length)issue('scrimmage-roster','Each place needs a different person',a.id)
      for(const person of people){
        ref(a.id,person)
        if(!entities.get(person)?.resident?.kit)issue('scrimmage-roster','A participant needs a registered practice kit',a.id,person)
      }
      const seen=new Set<number>(),links=m.nodes.map(()=>new Set<number>())
      for(const [i,j] of m.edges){
        if(!m.nodes[i]||!m.nodes[j]||i===j||links[i].has(j)||plane(m.nodes[i],m.nodes[j])<.21||
          Math.abs(m.nodes[i][1]-m.nodes[j][1])>2.4){
          issue('scrimmage-edge','Invalid, duplicate or degenerate walking edge',a.id)
          continue
        }
        links[i].add(j);links[j].add(i)
      }
      const entry=m.entrance
      if(entry){
        const exits=new Set(entry.outside),anchors=[...entry.outside,...entry.meet]
        const lanes=new Set<number>()
        if(anchors.some(n=>!m.nodes[n])||new Set(anchors).size!==anchors.length||
          new Set(entry.gates).size!==entry.gates.length||entry.gates.some(n=>!exits.has(n))||
          starts.some(n=>exits.has(n))||entry.wings[0].screen===entry.wings[1].screen)
          issue('scrimmage-entry','Choose distinct court and off-court points and two different screens',a.id)
        for(const {screen,path} of entry.wings){
          ref(a.id,screen)
          const board=entities.get(screen),origin=m.nodes[path[0]]
          if(board?.view?.kind!=='sideline'||!origin||plane(board.p,origin)>3||
            path.some((n,j)=>!m.nodes[n]||exits.has(n)||lanes.has(n)||j>0&&!links[path[j-1]]?.has(n))||
            new Set(path).size!==path.length)
            issue('scrimmage-wing','Each approach must start at its own screen and follow connected, distinct points',a.id,screen)
          for(const n of path)lanes.add(n)
        }
      }
      const visit=(i:number)=>{if(!seen.has(i)){seen.add(i);links[i].forEach(visit)}}
      visit(0)
      if(seen.size!==m.nodes.length||starts.some(i=>!m.nodes[i])||new Set(starts).size!==starts.length||
        home&&m.nodes.some(p=>plane(p,home.p)>42||Math.abs(p[1]-home.p[1])>8)||
        home&&m.nodes[m.spawns[0]]&&plane(home.p,m.nodes[m.spawns[0]])>.25)
        issue('scrimmage-graph','Connect every point and place the arrival at the first start',a.id)
    }
    if(a.zone)ref(a.id,a.zone,'zone')
    if(a.at)ref(a.id,a.at,'anchor')
    if(a.facing&&!a.at)issue('missing-start','A starting view requires an actual anchor',a.id)
    if(a.item)ref(a.id,a.item,'grip')
    if(a.result){
      const writers=out.rules.filter(r=>r.do.some(op=>
        (op.op==='measure'||op.op==='increment')&&op.key===a.result!.key))
      if(!writers.length)issue('unknown-result','No numeric writer for '+a.result.key,a.id)
      for(const writer of writers)ref(a.id,writer.id)
    }
    if(a.returnAfter!==undefined&&!a.item)issue('invalid-return','Automatic return needs an item',a.id)
    if(a.progress)listen(a.id,a.progress)
    for(const z of a.route??[])ref(a.id,z,'zone')
    if([a.steps,a.progress,a.route].filter(Boolean).length>1||a.goal&&!a.progress)
      issue('ambiguous-goal','Choose steps, route or a counted event. Only a counted event takes goal.',a.id)
    for(const step of a.steps??[]){
      listen(a.id,step.on)
      if(step.inside)ref(a.id,step.inside,'zone')
      if(step.holding)ref(a.id,step.holding,'grip')
      if(step.inBasket){
        const {vehicle,item}=step.inBasket
        ref(a.id,vehicle,'ride');ref(a.id,item)
        if(!basketPair(entities.get(vehicle),entities.get(item)))
          issue('incompatible-load','The named vehicle needs a basket that accepts this loose object',a.id,vehicle,item)
        if(step.holding===item)
          issue('incompatible-load','An item cannot be held and loose in a basket at once',a.id,item)
      }
      if(step.guide){
        ref(a.id,step.guide)
        if(!entities.has(step.guide))issue('invalid-guide','A waypoint needs a spatial entity',a.id,step.guide)
      }
    }
  }
  for(const r of out.rules){
    listen(r.id,r.on)
    for(const op of r.do){
      if(op.op==='measure'&&!catalog[r.on.type]?.numbers?.includes(op.field))
        issue('invalid-measurement',r.on.type+' has no numeric measurement '+op.field,r.id)
      if(op.op==='gate')ref(r.id,op.entity,'slide')
      if(op.op==='signal'){
        if(op.type===r.on.type&&unconditionalSignal(r)&&publishes(r,r.on))
          issue('event-cycle','Unbounded direct signal recursion',r.id)
        if(op.subject)ref(r.id,op.subject)
        if(op.target)ref(r.id,op.target)
      }
    }
  }
  for(const p of active)for(const link of p.links??[]){
    const a=entities.get(link.a),b=entities.get(link.b)
    if(!a?.anchor||!b?.anchor)issue('seam-anchor','Seam endpoints must be anchors',p.id,link.a,link.b)
    else if(Math.abs(a.p[1]-b.p[1])>link.rise||plane(a.p,b.p)>link.gap)
      issue('seam','Gap '+plane(a.p,b.p).toFixed(3)+' m, rise '+Math.abs(a.p[1]-b.p[1]).toFixed(3)+' m',link.a,link.b)
  }
  if(issues.length)throw new CompileError(issues)
  surfaceFor(out)?.layers?.cuts?.validateModels(out)
  out.compatibility=simulationKey(out)
  // Opt-in restore paths bind both ends by simulation hash. An author's
  // physics edits therefore invalidate an old approval automatically.
  const seen=new Set<string>()
  let layers:Map<string,Set<string>>|undefined
  const obstacles=new Map<string,Set<string>>()
  for(const pack of active)for(const item of checkpointInputs(out,byId.get(pack.id)!.src.upgrades??[],sourceAccess)){
    if(item.to!==out.compatibility)continue
    for(const digest of item.from){
      if(!/^[0-9a-f]{64}$/.test(digest)||digest===item.to||seen.has(digest))throw Error('invalid-checkpoint-source')
      seen.add(digest)
    }
    const added=item.introduced?.slice()??[]
    const {newPlayers,repost}=item
    if(newPlayers!==undefined){
      if(!Array.isArray(newPlayers)||!newPlayers.length)throw Error('invalid-checkpoint-roster')
      for(const id of newPlayers){
        const e=entities.get(id),kit=e?.resident?.kit&&practiceKit(e,entities.get(e.resident.kit))
        if(!kit||!out.actions.some(a=>a.scrimmage?.extra?.roster.includes(id)))throw Error('invalid-checkpoint-roster')
        for(let i=0;i<capacity(kit);i++)added.push(roundId(id,i))
      }
    }
    if(repost!==undefined){
      if(!repost||typeof repost!=='object'||Array.isArray(repost))throw Error('invalid-checkpoint-post')
      for(const [id,path] of Object.entries(repost)){
        const r=entities.get(id)?.resident
        if(!r||r.kit||r.returnItem||r.offer||!Array.isArray(path)||!path.length||path.length>64||
          path.some(p=>!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)))throw Error('invalid-checkpoint-post')
      }
    }
    if(added&&(!Array.isArray(added)||added.length!==new Set(added).size||added.some(id=>{
      const e=entities.get(id)
      return !e||e.body?.mode!=='dynamic'||e.ride||e.slide
    })))throw Error('invalid-checkpoint-introductions')
    if(item.bridgeRefit!==undefined&&(item.bridgeRefit!=='zijing'||!out.models.zijingspan||
      !entities.get('fleet.zijing')?.ride?.cabin))throw Error('invalid-checkpoint-bridge')
    const refit=item.refit
    if(refit)for(const [id,renumber] of Object.entries(refit)){
      const host=entities.get(id)
      if(!host?.ride||!host.seat||!renumber||!Object.keys(renumber).length)throw Error('invalid-checkpoint-vehicle')
      for(const [old,r] of Object.entries(renumber)){
        const slot=host.seat.slots.find(s=>s.id===r?.slot)
        if(!/^[a-z][.a-zA-Z0-9_-]{0,79}$/.test(old)||!slot?.entry||
          r.at!==undefined&&(!Array.isArray(r.at)||r.at.length!==3||!r.at.every(Number.isFinite)||dist(slot.at,r.at)>.65))
          throw Error('invalid-checkpoint-seat')
      }
    }
    const tags=typeof item.parkedTag==='string'?[item.parkedTag]:item.parkedTag
    const parked=tags?out.entities.filter(e=>tags.some(tag=>e.tags?.includes(tag))):undefined
    if(parked&&(!parked.length||parked.some(e=>!e.ride)))throw Error('invalid-checkpoint-vehicles')
    if(item.repark)for(const [id,old] of Object.entries(item.repark)){
      if(!entities.get(id)?.ride||parked?.some(e=>e.id===id)||!Array.isArray(old)||old.length!==3||!old.every(Number.isFinite))
        throw Error('invalid-checkpoint-bay')
    }
    const retired=item.retiredOffer
    if(retired!==undefined){
      const r=entities.get(retired?.resident)?.resident
      if(!r||r.offer||r.kit||r.walk||r.returnItem||r.portrait||
         !PackSchema.shape.id.safeParse(retired.offer).success||out.actions.some(a=>a.id===retired.offer)||
         !Array.isArray(retired.at)||retired.at.length!==3||!retired.at.every(Number.isFinite))
        throw Error('invalid-checkpoint-offer')
    }
    const room=item.retiredRoom
    if(room!==undefined){
      if(!entities.get(room?.fallback)?.anchor?.travel||
        ![room.anchor,room.zone].every(id=>PackSchema.shape.id.safeParse(id).success&&!entities.has(id))||
        ![room.p,room.size].every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))||
        room.size.some(n=>n<=0))throw Error('invalid-checkpoint-room')
    }
    const changes=item.resurfaced,ground=item.onGroundChange
    if((changes||ground)&&!layers){
      layers=new Map()
      for(const pages of surfaceFor(out)?.pages.values()??[])for(const p of pages)if(p.layer){
        const index=p.support?layers:obstacles
        if(!index.has(p.layer))index.set(p.layer,new Set())
        index.get(p.layer)!.add(p.kind)
      }
    }
    if(ground!==undefined){
      if(!Array.isArray(ground)||!ground.length||ground.length>64)throw Error('invalid-checkpoint-ground')
      for(const g of ground){
        if(!Array.isArray(g?.bounds)||g.bounds.length!==2||
           !g.bounds.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite))||
           g.bounds[0].some((n,i)=>n>=g.bounds[1][i]))throw Error('invalid-checkpoint-ground')
        if('fallback' in g){
          const at=g.fallback
          const valid=typeof at==='string'?entities.get(at)?.anchor?.travel:
            Array.isArray(at)&&at.length===3&&at.every(Number.isFinite)&&g.bounds.every(v=>dist(v,at)<=2)
          if(!valid||'layer' in g||'floors' in g||'kind' in g||'maxShift' in g||'obstacle' in g||'refitTyres' in g)
            throw Error('invalid-checkpoint-ground')
          if(g.regrade!==undefined){
            // Reproject only onto an explicitly signed, single replacement
            // floor band. Its adjacent travel anchor is the last resort.
            const r=g.regrade,anchor=typeof at==='string'?entities.get(at)?.p:undefined
            const drive=typeof r?.driveway==='string'?entities.get(r.driveway):undefined
            if(!anchor||!r||!Array.isArray(r.cover)||!r.cover.length||
              r.driveway!==undefined&&(!drive?.anchor?.travel||plane(anchor,drive.p)>20)||
              r.cover.some(k=>!layers?.get(r.layer)?.has(k))||
              !Array.isArray(r.band)||r.band.length!==2||!r.band.every(Number.isFinite)||
              r.band[0]>=r.band[1]||r.band[1]-r.band[0]>2||
              anchor[1]<r.band[0]||anchor[1]>r.band[1]||
              [0,2].some(i=>anchor[i]<g.bounds[0][i]||anchor[i]>g.bounds[1][i]))
              throw Error('invalid-checkpoint-ground')
          }
        }else if('floors' in g){
          const names=(a:string[],match:(key:string)=>boolean)=>Array.isArray(a)&&a.length>0&&
            a.length<=16&&new Set(a).size===a.length&&a.every(match)
          const floor=(k:string)=>!!layers?.get(g.layer)?.has(k)
          // A wall cap supports standing on top but must not become a
          // landing spot for a former sidewalk user below the cap.
          const solid=(k:string)=>!g.floors.includes(k)&&(floor(k)||!!obstacles.get(g.layer)?.has(k))
          if('regrade' in g||'kind' in g||'obstacle' in g||!names(g.floors,floor)||!names(g.solids,solid)||
            !Number.isFinite(g.maxShift)||g.maxShift<=0||g.maxShift>2||!Number.isFinite(g.radius)||g.radius<0||g.radius>2||
            g.refitTyres!==undefined&&g.refitTyres!==true)
            throw Error('invalid-checkpoint-ground')
        }else if('regrade' in g||!layers?.get(g.layer)?.has(g.kind)||!Number.isFinite(g.maxShift)||g.maxShift<=0||g.maxShift>2)
          throw Error('invalid-checkpoint-ground')
        else if(g.refitTyres!==undefined&&(g.refitTyres!==true||g.obstacle!==undefined||g.maxShift>1))
          throw Error('invalid-checkpoint-ground')
        else if(g.obstacle!==undefined&&(!obstacles.get(g.layer)?.has(g.obstacle?.kind)||
            !Number.isFinite(g.obstacle.radius)||g.obstacle.radius<=0||g.obstacle.radius>2||g.maxShift>.3))
          throw Error('invalid-checkpoint-ground')
      }
    }
    if(changes!==undefined){
      if(!Array.isArray(changes)||!changes.length||changes.length>32)throw Error('invalid-checkpoint-grade')
      const bases=new Set<string>()
      for(const change of changes){
        const base=entities.get(change?.base),b=base?.body,kinds=layers?.get(change?.layer)
        if(!base||b?.mode!=='fixed'||b.shape!=='box'||b.rotation?.some(a=>a!==0)||bases.has(base.id)||
          !kinds||!Array.isArray(change.cover)||!change.cover.length||new Set(change.cover).size!==change.cover.length||
          change.cover.some(k=>!kinds.has(k))||!Number.isFinite(change.rise)||change.rise<=0||change.rise>4)
          throw Error('invalid-checkpoint-grade')
        bases.add(base.id)
      }
    }
    out.upgrades??=[]
    out.upgrades.push({from:[...item.from],...item.relief&&{relief:item.relief},...item.priorRelief&&{bankOnly:true},
      ...item.terracesOnly&&{terracesOnly:true},...item.bridgeRefit&&{bridgeRefit:item.bridgeRefit},...refit&&{refit:structuredClone(refit)},...added?.length&&{introduced:[...added]},...item.repark&&{repark:structuredClone(item.repark)},
      ...ground&&{onGroundChange:structuredClone(ground)},
      ...newPlayers&&{newPlayers:[...newPlayers]},...repost&&{repost:structuredClone(repost)},
      ...retired&&{retiredOffer:structuredClone(retired)},...room&&{retiredRoom:structuredClone(room)},
      ...changes&&{resurfaced:structuredClone(changes)},...parked&&{parked:parked.map(e=>e.id)}})
  }
  out.version=hash(JSON.stringify(out))
  return out
}

// Adapter for a Blender export. The simulation never imports campus coordinates.
import {garage as garageSite,garageEntities,garageFleet,flight} from './arenaGarage'
import {installLockers,lockerParts} from './arenaLockers'
import {arenaSeats,arenaParts,arenaInstances} from './arenaSeats'
import {partReader} from '../content/parts'
import {gateObjects} from './gate'
import {existsSync,readFileSync} from 'node:fs'
import type {Pack,Entity,Vec} from '../content/schema'
import type {Input} from '../content/compiler'
import {vehicleBody} from '../systems/riding'
import {measureBikeTyres,measureTrikeTyres,measureTyres} from './tyres'
import {vadd,mul} from '../kernel/math'
import type rawArena from '../../content/venues/arena.json'
import type rawBike from '../../content/vehicles/blue.json'
const read=(file:string)=>JSON.parse(readFileSync(file,'utf8'))
function identity(asset:string,model:string){
  const badge=identities[asset]
  return badge??{name:model,category:'车辆'}
}
const identities:Record<string,{name:string;category:string;short?:string}>=existsSync('content/vehicles/identity.json')?read('content/vehicles/identity.json'):{}
// A site revision can move the same set of initially parked vehicles for
// many releases. Keep its former world coordinates in one authored record.
// Expand before validation so the engine keeps one migration protocol.
type Upgrade=NonNullable<Input['upgrades']>[number]
function checkpointRules(file:string,slabs:string[]):Upgrade[]{
  const rows:(Upgrade&{baySets?:string[];groundSets?:string[]})[]=read(file)
  let sets:Record<string,Record<string,Vec>>|undefined
  let surfaces:Record<string,NonNullable<Upgrade['onGroundChange']>>|undefined
  return rows.map(({baySets,groundSets,...row})=>{
    if(groundSets){
      if(!Array.isArray(groundSets)||!groundSets.length||new Set(groundSets).size!==groundSets.length)
        throw Error('Invalid ground history')
      const all=surfaces??=read('content/campus/ground-history.json')
      row.onGroundChange=[...row.onGroundChange??[],...groundSets.flatMap(key=>{
        if(typeof key!=='string'||!Object.hasOwn(all,key)||!Array.isArray(all[key])||!all[key].length)
          throw Error('Unknown ground history '+key)
        return all[key]
      })]
    }
    // The old northern parking apron now spans several coplanar boxes.
    // Restore only those original supports. Ramp and underground surfaces
    // must never be treated as garden fill, even at the same XZ.
    if(row.resurfaced)row.resurfaced=row.resurfaced.flatMap(r=>r.base==='arena.floor'?
      slabs.map(base=>({...r,base})):[r])
    if(!baySets)return row
    if(!Array.isArray(baySets)||!baySets.length)throw Error('Empty bay history')
    const merged={...row.repark}
    for(const key of baySets){
      const all=sets??=read('content/campus/bay-history.json') as Record<string,Record<string,Vec>>
      if(typeof key!=='string'||!Object.hasOwn(all,key)||!Object.keys(all[key]).length)
        throw Error('Unknown bay history '+key)
      for(const [id,p] of Object.entries(all[key])){
        if(Object.hasOwn(merged,id))throw Error('Duplicate historic bay '+id)
        merged[id]=p
      }
    }
    return {...row,repark:merged}
  })
}
export function campusInputs(options:{projectBays?:boolean}={}):Input[]{
  const file='content/venues/arena.json'
  const arena:typeof rawArena=read(file)
  const origins:Record<string,string>={}
  const entities:Entity[]=[]
  const put=(entity:Entity,part:string,filename=file)=>{origins[entity.id]=filename+'#/'+part;entities.push(entity)}
  put({id:'arena.shell',name:arena.name,p:[0,0,0],view:{kind:'model',asset:'arena'}},'outline')
  const garageFile='content/venues/garage.json'
  const outdoors='content/venues/grounds.json'
  const grounds=existsSync(outdoors)?read(outdoors):{boxes:[]}
  const replacements=new Set<string>(grounds.replaces??(grounds.boxes.length?['west-stair','west-inner','edge-east']:[]))
  for(const [name,boxes] of [[file,arena.boxes],[outdoors,grounds.boxes]] as const){
    boxes.forEach((b:typeof arena.boxes[number]&{rotation?:Vec;yaw?:number},i:number)=>{
      if(name===file&&replacements.has(b.id))return
      if(name===file&&b.id==='floor'){
        for(const entity of garageEntities(b.center as Vec,b.size as Vec)){
          if(entity.tags?.includes('arena.slab'))put(entity,'boxes/'+i)
          else put(entity,'site',garageFile)
        }
        return
      }
      put({id:(name===file?'arena.':'grounds.')+b.id,name:b.id,stair:b.id.includes('-step-')?'grounds.'+b.id.split('-step-')[0]+'-stairs':undefined,p:b.center as Vec,yaw:b.yaw,
        body:{mode:'fixed',shape:'box',size:b.size as Vec,friction:.72,rotation:b.rotation}},'boxes/'+i,name)
    })
  }
  const rows=arenaInstances()
  const seats=arenaSeats(entities,origins,rows)
  installLockers(entities,origins,rows.lockers)
  const labels:Record<string,string>={plaza:'西北广场',north:'竞赛馆北门',westWalk:'树伞步道',lobby:'北门大厅',court:'主球场',west:'西侧罚球线',east:'东侧罚球线'}
  for(const [key,s] of Object.entries(arena.spawns)){
    put({id:'arena.point.'+key,name:labels[key]||key,p:s.position as Vec,
      ...(key==='court'&&arena.hoops.length===2?{court:{sport:'badminton' as const,
        center:arena.hoops[0].center.map((n,i)=>i===1?s.position[1]:(n+arena.hoops[1].center[i])*.5) as Vec}}:{}),
      tags:['north','westWalk'].includes(key)?['route.entry']:undefined,
      anchor:{target:s.target as Vec,travel:['plaza','north','lobby','court','westWalk'].includes(key)}},'spawns/'+key)
  }
  for(const [i,d] of arena.doors.entries()){
    const gate='arena.sensor.'+d.id
    put({id:gate,name:'北门感应区',p:d.triggerCenter as Vec,zone:{size:d.triggerSize as Vec,door:true}},'doors/'+i)
    for(const [j,l] of d.leaves.entries()){
      put({id:'arena.door.'+l.node,name:'北门'+(j===0?'左扇':'右扇'),p:vadd(l.closed as Vec,l.centerOffset as Vec),
        body:{mode:'kinematic',shape:'box',size:l.size as Vec},view:{kind:'node',asset:'arena',node:l.node,offset:mul(l.centerOffset as Vec,-1)},
        slide:{gate,travel:l.slide as Vec,seconds:.64,delay:1.15}},'doors/'+i+'/leaves/'+j)
    }
  }
  arena.hoops.forEach((h,i)=>put({id:'arena.hoop.'+h.id,name:(i?'东':'西')+'侧篮圈',p:h.center as Vec,
    ring:{radius:h.radius,tube:h.tube,toward:h.towardCourt as Vec,accept:'basketball'}},'hoops/'+i))
  const base:Pack={schema:1,id:'arena',map:'campus',title:'华南农业大学 · 五山校区',spawn:'arena.point.plaza',
    sky:read('content/campus/sky.json'),models:{arena:'models/arena.glb.gz'},entities}
  base.paths=Object.entries(arena.paths).map(([name,points])=>{
    const id='arena.route.'+name
    origins[id]=file+'#/paths/'+name
    return {id,points:points as Vec[],walkOnly:true}
  })
  const g=garageSite
  const route='arena.route.garage'
  base.paths.push({id:route,walkOnly:true,points:[
    [146.5,g.top,492],[g.stair,g.top,492],[g.stair,g.top,g.landing],
    [g.stair,g.level,g.landing+g.steps*g.tread],[g.stair,g.level,523.5],
    [g.x,g.level,525],[g.x,g.level,543.8],[g.x,g.level,565.35]
  ]})
  origins[route]=garageFile+'#/site'
  // Aisle junctions on each side of the ramp walls. Keep the cycle
  // connection on the same green line shown on the underground map.
  const west=g.x-17*g.bay,east=g.x+8*g.bay
  for(const [name,points] of [
    ['cycles',[[west,487],[west,503],[west,523.5],[g.stair,523.5]]],
    ['west',[[west,523.5],[west,543.8],[west,565.35]]],
    ['east',[[east,503],[east,523.5],[east,543.8],[east,565.35]]]
  ] as const){
    const id=route+'.'+name
    base.paths.push({id,walkOnly:true,points:points.map(([x,z]):Vec=>[x,g.level,z])})
    origins[id]=garageFile+'#/site'
  }
  // Use the same grade breakpoints as the collision boxes. Keep this
  // crossing out of walking directions where a protected stair exists.
  const ramp=route+'.ramp'
  base.paths.push({id:ramp,rideOnly:true,points:flight.map(([z,y]):Vec=>[g.x,y,z])})
  origins[ramp]=garageFile+'#/site'
  const rides='content/vehicles/parking.json'
  const config=read(rides)
  const vehicles:Entity[]=[],sources:Record<string,string>={}
  const models:Record<string,string>={}
  for(const item of config.vehicles){
    const metadata='content/vehicles/'+item.asset+'.json'
    const info:typeof rawBike=read(metadata)
    const tyres=info.parts?.FrontWheel||info.parts?.RearWheel?measureBikeTyres(info,item.asset):undefined
    // Widths come from the authored GLB sweep, including any forward
    // fork wider than the rear. Older profiles omit this optional field.
    const clearance=item.clearance
    const [w,h,l]=info.box.size
    const id='fleet.'+item.asset
    models[item.asset]='models/'+item.asset+'.glb.gz'
    sources[id]=metadata+'#/box'
    const offset:Vec=[0,h*.5+.02,0]
    vehicles.push({id,...item.tags&&{tags:item.tags},name:info.name,p:vadd(item.p,offset),yaw:item.yaw,
      body:{mode:'kinematic',shape:'box',size:[w,h,l]},
      view:{kind:'vehicle',asset:item.asset,badge:identity(item.asset,info.name),offset:mul(offset,-1)},
      ride:{offset,...item.basket&&{basket:item.basket},...item.pedals&&{pedals:item.pedals},clearance,tyres,stand:(info as {stand?:NonNullable<Entity["ride"]>["stand"]}).stand,frontHub:info.frontHub as Vec,rearHub:info.rearHub as Vec,steeringPivot:info.steeringPivot as Vec,seat:info.seat as Vec,grip:item.grip,foot:item.foot,wheelRadius:info.wheelRadius,wheelbase:info.axleLength,
        steeringAxis:info.steeringAxis as Vec,maxSpeed:item.maxSpeed,summon:item.summon,parking:config.parking,noRide:config.noRide}})
  }
  // The baked page remains the far representation of this same id. The
  // uncompressed masks and upstream provenance do not enter simulation JSON.
  const templates=new Map(vehicles.map(e=>[e.view!.asset,e]))
  const contacts=read('content/campus/atlas.json')
  const linkFile='content/vehicles/links.json'
  const aisle=!options.projectBays&&existsSync(linkFile)?read(linkFile):undefined
  if(aisle&&(aisle.schema!==1||aisle.contact!==contacts.contact.sha256||aisle.navigation!==contacts.navigation.sha256))
    throw Error('Recompile vehicle approaches for these contact and road layers')
  // Unlike a WSP parking mask, an author-exported bay contributes no
  // parked shell or blocker. Only its vehicle occupies the bay, at any LOD.
  const bayFile='content/vehicles/depot.json'
  if(existsSync(bayFile)){
    const asset='hsCanopyTrike',spec=read('content/vehicles/'+asset+'.json')
    const name='蓝篷三轮车',detailAsset=spec.near.asset
    models[detailAsset]='models/'+detailAsset+'.glb.gz'
    spec.ride.cabin.trike=measureTrikeTyres(spec,asset)
    models[asset]='models/'+asset+'.glb.gz'
    templates.set(asset,{id:asset,p:[0,0,0],name,tags:['commuter','garage.special'],
      view:{kind:'vehicle',asset,detailAsset,badge:{name,category:'快递电动三轮车'},offset:mul(spec.ride.offset,-1)},
      body:{mode:'kinematic',shape:'box',size:spec.size,mass:285,surface:'metal'},
      ride:{...spec.ride,parking:config.parking,noRide:config.noRide,summon:true}})
  }
  const accessPaths:Pack['paths']=[]
  for(const group of ['stock','commuter','depot']){
    const stockFile='content/vehicles/'+group+'.json'
    if(!existsSync(stockFile))continue
    const stock=read(stockFile)
    if(stock.schema!==1||!Array.isArray(stock.units))throw Error('Unknown parking projection')
    for(const [index,u] of stock.units.entries()){
      const model=templates.get(u.asset)
      if(!model?.ride||u.id!=='fleet.'+group+'.'+u.key)throw Error('Invalid vehicle reference at '+index)
      const depot=group==='depot'
      const ride={...model.ride,parkPitch:u.pitch,access:{entry:u.entry,stand:u.approach,trail:aisle?.links[u.id],...depot&&{exit:u.exit}}}
      // Public fleet codes stay short on the map and the in-world phone.
      // The original mesh and instance keys remain stable in every entity id.
      const badge=depot?u.code:String(u.key).replace(/^([a-z])[a-z]*-(\d{3})-(\d{2})$/,(_,area,row,no)=>
        area.toUpperCase()+String(Number(row)).padStart(2,'0')+no)
      const tags=['shared',...(model.tags??[])]
      if(depot)tags.push('depot.parked','parking.flexible')
      if(u.origin?.site)tags.push('site.'+u.origin.site)
      vehicles.push({...model,id:u.id,name:model.name+' · '+badge,tags,yaw:u.yaw,
        p:vehicleBody(u.p,ride,u.yaw,u.pitch),ride})
      sources[u.id]=stockFile+'#/units/'+index
      if(depot&&u.path){
        const id='walk.'+u.id
        accessPaths.push({id,points:u.path,walkOnly:true,site:'parking.'+u.origin.site,destination:u.id})
        sources[id]=sources[u.id]+'/path'
      }
    }
  }
  // Each signed street projection owns its real vehicles. An entry can
  // reuse a handlebar template or supply an independent cabin model.
  type Ride=NonNullable<Entity['ride']>
  function cabin(asset:string,id:string,p:Vec,yaw:number,tags:string[],maxSpeed:number,
                 name?:string,access?:Ride['access'],pitch=0){
    if(!/^[a-z][a-z0-9-]*$/.test(asset))throw Error('Invalid cabin asset '+asset)
    const meta='content/vehicles/'+asset+'.json'
    const spec=read(meta)
    const {track,eye,entry,steps,dashboard,headlights,steeringRatio,frontHub,rearHub,steeringPivot,steeringAxis,
      seat,grip,foot,wheelRadius,axleLength,door,springTravel,electricReduction}=spec
    const [w,h,l]=spec.box.size,offset:Vec=[0,h/2+.02,0]
    const ride:Ride={offset,frontHub,rearHub,steeringPivot,steeringAxis,seat,grip,foot,
      wheelRadius,wheelbase:axleLength,maxSpeed,parking:config.parking,summon:true,...access&&{parkPitch:pitch,access},
      cabin:{track,...spec.deck&&{deck:spec.deck},tyres:measureTyres(spec,asset),eye,entry,steps,dashboard,headlights,steeringRatio,...door&&{door},
        ...springTravel!==undefined&&{springTravel},...electricReduction!==undefined&&{electricReduction}}}
    models[asset]='models/'+asset+'.glb.gz'
    sources[id]??=meta+'#/box'
    vehicles.push({id,name:name??spec.name,tags,yaw,p:vehicleBody(p,ride,yaw,pitch),body:{mode:'kinematic',shape:'box',size:[w,h,l]},
      view:{kind:'vehicle',asset,badge:identity(asset,spec.name),offset:mul(offset,-1)},ride})
  }
  for(const group of ['coach','street']){
    const roadFile='content/vehicles/'+group+'-parked.json'
    if(!existsSync(roadFile))continue
    const file=read(roadFile)
    if(file.schema!==1||file.geometry!==contacts.geometry.sha256||!Array.isArray(file.units))
      throw Error('Regenerate '+group+' catalogue')
    for(const [i,u] of file.units.entries()){
      if(u.id!=='fleet.'+group+'.'+u.key||!/^[a-z][a-z0-9-]*$/.test(u.asset))throw Error('Invalid '+group+' '+i)
      const {name,id,yaw}=u,access={entry:u.entry,stand:u.approach,trail:u.roadPath.slice(0,-1)}
      const model=templates.get(u.asset)
      const tags=['shared',group]
      sources[u.id]=roadFile+'#/units/'+i
      if(model?.ride){
        const ride={...model.ride,parkPitch:u.pitch,access}
        vehicles.push({...model,id,name,tags:[...tags,...model.tags??[]],yaw,p:vehicleBody(u.p,ride,yaw,u.pitch),ride})
        continue
      }
      if(group==='street')tags.push('auto')
      cabin(u.asset,id,u.p,yaw,tags,group==='coach'?16.67:21.67,name,access,u.pitch)
    }
  }
  for(const u of config.cars??[])cabin(u.asset,'fleet.'+u.asset,u.p,u.yaw,['auto',...u.tags??[]],u.maxSpeed)
  for(const [i,u] of garageFleet().entries()){
    const tags=['shared','garage.parked']
    const {id,asset,name,yaw,access}=u
    sources[id]=garageFile+'#/parking/'+i
    // From the saddle or door on the way out, clear the parked vehicle
    // before turning across its row. The inward journey uses ride.access.
    const aisle=route+'.'+id.split('.').at(-1)
    base.paths.push({id:aisle,walkOnly:true,points:[access.stand,access.entry]})
    origins[aisle]=sources[id]
    if(u.cycle){
      const model=templates.get(asset)
      if(!model?.ride)throw Error('Unknown garage cycle '+asset)
      const ride={...model.ride,access}
      vehicles.push({...model,ride,id,name,tags,yaw,p:vehicleBody(u.p,ride,yaw,0)})
    }else cabin(asset,id,u.p,yaw,[...tags,'auto'],21.67,name,access)
  }
  const parking='content/campus/parking.json'
  if(existsSync(parking))for(const [i,branch] of read(parking).branches.entries()){
    const destination='fleet.commuter.'+branch.key,id='walk.'+destination
    accessPaths.push({id,points:branch.points,walkOnly:true,site:'parking.'+branch.key.split('-')[0],destination})
    sources[id]=parking+'#/branches/'+i
  }
  const catalog='content/campus/locations.json',places:Entity[]=[],records:Record<string,string>={}
  for(const item of read(catalog)){
    places.push({id:item.id,name:item.name,p:item.p,anchor:{target:item.target,travel:true,...item.aliases&&{aliases:item.aliases},
      ...item.plan!==undefined&&{plan:item.plan}},tags:['campus',item.kind,'district.'+item.area]})
    records[item.id]=item.origin
  }
  const plots='content/campus/plots.json',links=read('content/campus/links.json')
  const placeNames=read('content/campus/places.json')
  if(placeNames.schema!==1||placeNames.ref!==links.ref)throw Error('Stale campus search index')
  const byOutline=new Map<string,string[]>()
  for(const [id,ref] of Object.entries(links.candidates) as [string,{outline:string}][]){
    const ids=byOutline.get(ref.outline)??[]
    byOutline.set(ref.outline,[...ids,id])
  }
  for(const [i,raw] of read(plots).entries()){
    const {id,name,p,label,hits,...row}=raw
    const entries:string[]=row.inventory.flatMap((uid:string)=>{
      const binding=links.bindings[uid]
      if(!binding||(binding.plot??binding.entity)!==id||binding.outline!==row.key)throw Error('Invalid binding '+uid)
      return binding.entries
    })
    if(row.site)for(const anchor of places){
      if(anchor.anchor&&anchor.id.startsWith('campus.'+row.site+'.'))entries.push(anchor.id)
    }
    const names=placeNames.places[row.key]
    const plot={...row,entries:[...new Set(entries)],candidates:byOutline.get(row.key)??[],aliases:names?.aliases}
    places.push({id,name:names?.name??name,p,plot,tags:['campus','building','district.'+row.area]})
    records[id]=plots+'#/'+i
  }
  const waterFile='content/campus/hydrology.json'
  for(const [i,entry] of read(waterFile).entries()){
    const {id,name,p,water}=entry
    places.push({id,name,p,water,tags:['campus','water']})
    records[id]=waterFile+'#/'+i
  }
  const paths:Pack['paths']=[]
  const walkfile='content/campus/corridors.json'
  for(const [i,site] of read(walkfile).entries()){
    for(const [destination,branch] of Object.entries(site.branches) as [string,Vec[]][]){
      const id='walk.'+destination
      const points:Vec[]=[...site.approach,...branch.slice(1)]
      const endpoint=places.find(e=>e.id===destination)!.p
      const last=points.at(-1)!
      if(points.length<2||Math.hypot(endpoint[0]-last[0],endpoint[2]-last[2])>.18)points.push(endpoint)
      paths.push({id,points,walkOnly:true,site:site.id,destination})
      records[id]=walkfile+'#/'+i+'/branches/'+destination
    }
  }
  const gate=gateObjects()
  places.push(...gate.entities)
  Object.assign(records,gate.origins)
  const atlas:Input={file:catalog,data:{schema:1,id:'campus.world',map:'campus',title:'五山校区 · 十区',requires:['arena','campus.fixtures','campus.street'],entities:places,paths},
    generated:true,origins:records,atlas:'content/campus/atlas.json',fragments:gate.fragments}
  const upgrades='content/campus/checkpoints.json'
  if(existsSync(upgrades))atlas.upgrades=checkpointRules(upgrades,entities.filter(e=>e.tags?.includes('arena.slab')).map(e=>e.id))
  partReader(atlas,()=>[...read('content/campus/fixtures.json'),...gate.parts])
  const streetFile='content/campus/street.pack.json'
  const street=partReader({file:streetFile,data:read(streetFile),generated:true},()=>read('content/campus/street.parts.json'))
  const hall=partReader({file,data:base,origins,generated:true},function*(def){
    yield* arenaParts(def,seats)
    yield* lockerParts(def)
  })
  return [hall,{file:rides,data:{schema:1,id:'fleet',map:'campus',title:'校园车行',requires:['campus.paths'],models,entities:vehicles,...accessPaths.length&&{paths:accessPaths}},origins:sources,generated:true},atlas,street]
}

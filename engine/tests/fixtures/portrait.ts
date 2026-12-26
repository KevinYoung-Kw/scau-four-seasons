// SPDX-License-Identifier: MIT
// Opt-in example of the previous campus configuration. Recompile the
// authored pack, including its old station, for real round-trip saves.
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync} from 'node:fs'
import {resolve,join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import type {Pack,Vec} from '../../src/content/schema'
import parkway from './ten/parkway.json'

const ten=fileURLToPath(new URL('./ten/',import.meta.url))
// Keep the previous contact page & matching GLB together. These bytes
// never enter either build. Reuse unchanged assets without weakening
// any of the compiler's model or layer checks.
export function compileTen(sources:ReturnType<typeof loadSources>){
  const root=mkdtempSync(join(tmpdir(),'wushan-ten-'))
  try{
    mkdirSync(join(root,'content/campus'),{recursive:true})
    copyFileSync(join(ten,'atlas.json'),join(root,'content/campus/atlas.json'))
    for(const group of ['public/campus','public/models']){
      mkdirSync(join(root,group),{recursive:true})
      for(const f of readdirSync(group,{withFileTypes:true})){
        if(!f.isFile())continue
        const old=join(ten,f.name),to=join(root,group,f.name)
        const from=existsSync(old)?old:resolve(group,f.name)
        try{symlinkSync(from,to)}catch{copyFileSync(from,to)}
      }
    }
    // The historical garden layer, tree colliders and east fence are
    // one version. Keep these few authored poses out of the live street.
    const prior=structuredClone(sources)
    // The old court stood on one unbroken slab. Recreate the ten-activity
    // build with its original planting, driveway and fleet, including the
    // matching finishes.bin.gz page. The garage and its doors came later.
    const arena=prior.find(s=>s.file==='content/venues/arena.json')!.data as Pack
    arena.entities=arena.entities.filter(e=>!e.id.startsWith('arena.deck.')&&!e.id.startsWith('arena.garage.'))
    arena.paths=arena.paths!.filter(p=>!p.id.startsWith('arena.route.garage'))
    const slab=arena.entities.findIndex(e=>e.id==='arena.floor')
    if(slab<0)throw Error('Missing historical court slab')
    arena.entities[slab]={id:'arena.floor',name:'floor',p:[142,-.21,513],
      body:{mode:'fixed',shape:'box',size:[118,.62,130],friction:.72}}
    for(const id of ['grounds.grove-19','grounds.basin-19'])arena.entities.find(e=>e.id===id)!.p[0]=165.5
    // The former HS-012/013 corridor branches end on the old two-wing
    // stairs. They must travel with their original ascent and cover pages.
    const paths:NonNullable<Pack['paths']>=JSON.parse(readFileSync(join(ten,'hsPaths.json'),'utf8'))
    const district=prior.find(s=>(s.data as Pack).id==='campus.world')!.data as Pack
    for(const path of paths){
      const index=district.paths!.findIndex(p=>p.id===path.id)
      if(index<0)throw Error('Missing historic path '+path.id)
      district.paths![index]=path
    }
    const parking=JSON.parse(readFileSync(join(ten,'hsParking.json'),'utf8'))
    const fleet=prior.find(s=>(s.data as Pack).id==='fleet')!.data as Pack
    fleet.entities=fleet.entities.filter(e=>!e.id.startsWith('fleet.garage.')&&!e.id.startsWith('fleet.depot.'))
    fleet.paths=fleet.paths!.filter(p=>!p.destination?.startsWith('fleet.depot.'))
    delete fleet.models!.hsCanopyTrike
    delete fleet.models!.hsCanopyTrikeNear
    for(const {id,p,yaw,access,path} of parking){
      const vehicle=fleet.entities.find(e=>e.id===id)
      const entry=fleet.paths!.find(e=>e.destination===id)
      if(!vehicle?.ride||!entry)throw Error('Missing historic bay '+id)
      vehicle.p=p;vehicle.yaw=yaw;vehicle.ride.access=access
      entry.points=path
    }
    // The old contact atlas also predates the activity-centre bay and
    // the survey of the 14–16 block. Preserve the old model/road pairing.
    // The original plaza bay predates the turn-in for the shuttle.
    const cove=fleet.entities.find(e=>e.id==='fleet.cove')
    if(!cove?.ride)throw Error('Missing historic plaza SUV')
    cove.p=[183.9,.92,455.62]
    const stock=fleet.entities.find(e=>e.id==='fleet.stock.139')
    const places=prior.find(s=>s.file==='content/campus/locations.json')!.data as Pack
    // The old west plaza predates the east planter rail at the departure.
    const terrace=places.entities.find(e=>e.id==='campus.xy.fan')!
    // The adapter extends corridors only when the destination lies
    // outside the last sample. Restore the pre-rail corridor too.
    const spur=places.paths!.find(p=>p.destination===terrace.id)!.points
    if(spur.at(-1)![0]!==terrace.p[0])throw Error('Missing west plaza extension')
    spur.pop()
    terrace.p=[-1120.6039,-2.873,-412.6644]
    const crossing=places.entities.find(e=>e.id==='campus.zijing')!
    crossing.p=[289.5,2.7375,487.68]
    crossing.anchor!.target=[301.4987,3.8775,487.5043]
    // The east stand landing moved one metre with the replacement pitch.
    const stand=places.entities.find(e=>e.id==='campus.liuyi')
    if(!stand)throw Error('Missing historic east stand')
    stand.p=[-248.6,-2.876,-603.6]
    const block=places.entities.find(e=>e.id==='campus.plot.317145478')
    if(!stock?.ride||!block?.plot)throw Error('Missing historic Huashan survey')
    stock.p=[-973.3671587184906,2.276197452360675,-200.95388860451615]
    stock.ride.parkPitch=.02579
    stock.ride.access={entry:[-972.66124,1.73744,-202.15002],stand:[-972.71848,1.7075,-201.11666],
      trail:[[-972,1.72,-202],[-972.66124,1.73744,-202.15002]]}
    block.p[1]=block.plot.base=7.92
    const boxes=new Map(parkway.map(row=>['grounds.'+row.id,row]))
    for(const input of prior){
      for(const entity of (input.data as Pack).entities??[]){
        const box=boxes.get(entity.id)
        if(!box)continue
        if(entity.body?.shape!=='box')throw Error('Missing historical fixture '+entity.id)
        entity.p=[...box.center] as Vec;entity.body.size=[...box.size] as Vec
        boxes.delete(entity.id)
      }
    }
    if(boxes.size)throw Error('Missing historical fixtures')
    return compile(prior,'campus',{root})
  }finally{rmSync(root,{recursive:true,force:true})}
}

export function beforeStories(){
  const added=['story','visits','cart','northbank','shuttle76','fleet76','hsroads','gates','community','football','liuyi','liuyiprops','hs17','tianhe','shuttles','exteriors','footprints','ripple','collection','hn001','parcel42','zijing','tsexpress','northfield','eastapproach'].map(k=>'content/packs/campus.'+k+'.json')
  const sources=loadSources('campus').filter(s=>!added.includes(s.file))
  // The pre-story vehicle package predates the walkable roof profiles.
  for(const source of sources)for(const entity of (source.data as Pack).entities??[])
    if(entity.ride?.cabin)delete entity.ride.cabin.deck
  // A pre-story checkpoint must use the actual historical roster and dialogue,
  // even after future cast additions and dialogue revisions.
  const row=sources.find(input=>input.file==='content/packs/campus.people.json')!
  const people:Pack=JSON.parse(readFileSync(new URL('./beforeStories.people.json',import.meta.url),'utf8'))
  row.data=people
  for(const s of sources)if(['campus.qilin.json','campus.district.paths.json'].includes(basename(s.file)))
    s.data=JSON.parse(readFileSync(join(ten,basename(s.file)),'utf8'))
  const taishan=sources.find(s=>s.file==='content/packs/campus.taishan.json')!.data as Pack
  // The PR 57 car park was commissioned after this save format.
  taishan.entities=taishan.entities.filter(e=>e.id!=='district.huijinggate.parking')
  const entry=taishan.entities.find(e=>e.id==='district.huijinggate.entry')!
  delete entry.anchor!.aliases
  return {sources,people}
}

export function beforeCoachingSources(){
  const old=beforeStories(),people=old.people
  const sources=old.sources.filter(s=>s.file!=='content/packs/campus.errands.json')
  people.actions=people.actions!.filter(a=>!a.errand)
  people.requires=people.requires!.filter(r=>!['campus.errands','campus.world','campus.districts'].includes(r))
  for(const e of people.entities)if(e.resident?.offer?.startsWith('errand.')){
    delete e.resident.offer;delete e.resident.invitation;delete e.resident.thanks
  }
  const jun=people.entities.find(e=>e.id==='town.jun')!
  jun.p=[142.5,.1,539.6];jun.yaw=-1.962
  delete jun.resident!.walk;delete jun.resident!.courtMentor
  const sport=sources.find(input=>input.file==='content/packs/campus.sport.json')!.data as Pack
  sport.actions!.find(a=>a.id==='sport.practice')!.description='从西侧罚球线开始，自由投篮'
  return {sources,people}
}
function original(){
  const {sources,people}=beforeCoachingSources()
  const court=people.actions!.find(a=>a.scrimmage)!.scrimmage!
  if(court.entrance){
    const n=Math.min(...court.entrance.outside)
    court.nodes.length=n
    court.edges=court.edges.filter(pair=>pair.every(i=>i<n))
    const pads=court.entrance.wings.map(wing=>wing.screen)
    people.entities=people.entities.filter(e=>!pads.includes(e.id))
    delete court.entrance
  }
  return {sources,people}
}
export function beforeWings(){
  return compileTen(original().sources)
}
export function withPortrait(){
  const {sources,people}=original()
  const id='town.qiao',offer='town.portrait'
  people.entities[people.entities.findIndex(e=>e.id===id)]={
    id,name:'乔一',p:[815.08,-11.9401,-297.78],yaw:1.302,
    resident:{outfit:'trail',lines:['从连廊看过去，日落特别漂亮。','顺着这条路走，圆柱门廊那边有人在等队友。'],
      voice:null,portrait:true,offer,invitation:'想留张有连廊的照片，能帮我拍一张吗？',thanks:'拍到了！我喜欢这张。',face:'qiao'}
  }
  people.actions!.push({
    id:offer,title:'连廊留影',description:'启林南 40 栋 · 给乔一拍张照',icon:'camera',at:'district.qilin40.entry',
    item:'kit.camera',facing:{yaw:-1.84,pitch:-.09},progress:{type:'resident.portrait',subject:'player',target:id},goal:1
  })
  return compileTen(sources)
}

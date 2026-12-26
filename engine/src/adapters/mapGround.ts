// SPDX-License-Identifier: MIT
// Node authoring query only. No synthetic World entities or mounted colliders.
import {z} from 'zod'
import {ensure} from '../authoring/contract'
import {digest} from '../authoring/storage'
import {PackSchema,type Vec,type WorldDef} from '../content/schema'
import type {XZ} from '../content/roads'
import {surfaceFor} from '../content/surface'
import {treeID,treeOrigins,treePoint} from './treeIdentity'
import {WaterField} from '../content/water'
import {spraysFor,crownCode} from './siteSprays'
import {plantingFor} from './sitePlantings'
import {families,family,groveRoot} from '../view/botany/forms'
import {groundProbe,horizontal,pageSample,project,round,shore} from './mapGroundSite'

const shape=PackSchema.shape.entities.element.shape
const {id,p:point}=shape
const metre=z.number().min(-100000).max(100000)
const kind=z.enum(['tree','road','bridge','water','ground'])
// Accept an entire pick().hits[i], including unrelated future fields.
const hit=z.object({point,entity:id.optional(),instance:z.string().max(512).optional(),
  treeRoot:point.optional(),treeCode:z.number().int().optional(),treeContact:z.string().max(96).optional()})
export const mapGroundRequest=z.strictObject({
  schema:z.literal(1),id:id.optional(),kind:kind.optional(),query:z.string().trim().min(1).max(128).optional(),
  point:point.optional(),xz:z.tuple([metre,metre]).optional(),hit:hit.optional(),
  around:z.strictObject({center:z.union([id,point]),radius:z.number().positive().max(500)}).optional(),
  limit:z.number().int().positive().max(128).optional(),
  cursor:z.strictObject({version:z.string(),filter:z.string(),offset:z.number().int().nonnegative()}).optional()
})
type Kind=z.infer<typeof kind>
type Detail={p?:Vec;xz?:XZ;source:object;links?:string[];material?:string;collision?:{id:string;firstFace?:number;[field:string]:unknown};capabilities:string[];
  reason?:string;[field:string]:unknown}
type Row={id:string;kind:Kind;name:string;distance?:number;detail:()=>Detail}
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase()
const nearby=(at:XZ,x:number,z:number)=>Math.hypot(at[0]-x,at[1]-z)
const grove=/^grounds\.grove-(\d+)$/
const batch=/^五山 · ([a-z]+) [012]#\d+$/
// A physical page may contain several floors above a single XZ. A
// location key preserves the exact decimal sample, host and layer ordinal.
function sampleKey(xz:XZ,host:string,level:number){
  return 'ground.sample.'+xz.map(n=>String(n).replace('.','_')).join('.')+'.'+level+'.'+host
}
function sampleXZ(key:string):XZ|undefined{
  const m=/^ground\.sample\.([^.]+)\.([^.]+)\.\d+\./.exec(key)
  if(!m)return
  const x=Number(m[1].replace('_','.')),z=Number(m[2].replace('_','.'))
  if(Math.abs(x)<=100000&&Math.abs(z)<=100000)return [x,z]
}
const trunk=/^surface\.trunk\.(-?\d+)\.(-?\d+)$/

/** Local enumeration uses the packed forest bins. Even a global census
 * materializes only the requested details. Distances are horizontal metres. */
export function mapGround(def:WorldDef,input:unknown){
  const {limit=32,cursor,...f}=mapGroundRequest.parse(input)
  const atlas=def.atlas
  if(!atlas)return {available:false as const,reason:'no-spatial-archive'}
  const s=surfaceFor(def)!,h=s.shape,r=s.roads,water=WaterField.for(def,s)
  const {version}=def,filter=digest(f),offset=cursor?.offset??0
  if(cursor)ensure(cursor.version===version&&cursor.filter===filter,'stale-cursor',{version})
  const {hit,around}=f,center=around?.center
  ensure([hit,around,f.point,f.xz].filter(Boolean).length<=1&&!(hit&&f.id),'multiple-ground-locators')
  const site=plantingFor(atlas),crowns=spraysFor(atlas)
  const planting=(key:string)=>site?.byId.get(key)??crowns?.byId.get(key)
  const atTree=(id:string)=>{
    const p=treePoint(s,id)
    return p&&{p,id,name:'树木'}
  }
  const anchor=typeof center==='string'?(def.entities.find(e=>e.id===center)??planting(center)??atTree(center)):undefined
  if(typeof center==='string')ensure(anchor,'not-spatial',{id:center})
  const at=hit?.point??f.point??(typeof center==='string'?anchor!.p:center)
  const root=hit?.treeRoot,draw=hit?.instance&&batch.exec(hit.instance)
  const waterHit=hit?.entity&&water.bodies.find(b=>b.id===hit.entity)
  const target=f.id??(waterHit?waterHit.id:undefined)
  const lookup=target&&!at&&!f.xz?target:undefined
  const fixed=lookup&&def.entities.find(e=>e.id===lookup&&e.body?.mode==='fixed'&&e.body.shape==='box'&&!grove.test(e.id))
  const planted=lookup&&(planting(lookup)??atTree(lookup))
  const pageOnly=fixed?horizontal(fixed.p):planted?horizontal(planted.p):lookup?pageSample(s,lookup):undefined
  const xz=at?horizontal(at):f.xz??pageOnly??(lookup?sampleXZ(lookup):undefined),radius=around?.radius??24
  const probe=xz&&groundProbe(def,s,water,xz,at?.[1])
  const treeHit=!!root||!!draw
  const wanted=(k:Kind)=>(!f.kind||f.kind===k)&&(!treeHit||k==='tree')
  const q=f.query&&normalize(f.query)
  const rows:Row[]=[]
  let total=0
  // Global lists preserve archive order. Local lists sort by distance.
  function offer(k:Kind,key:string,name:string,distance:number|undefined,detail:()=>Detail){
    if(q&&!normalize(key+' '+name).includes(q))return
    if(xz){
      if(!root&&(!target||around)&&distance!==undefined&&distance>radius)return
    }else if(++total<=offset||total>offset+limit)return
    rows.push({id:key,kind:k,name,distance,detail})
  }

  if(wanted('tree')){
    const stem=target&&trunk.exec(target),single=target&&/^ground\.tree\.(-?\d+)\.(-?\d+)$/.exec(target)
    const a=s.trees,t=h.tile
    // Preserve the catalogue identity a contributor saved before a verge
    // was rebuilt. The new position is also a valid alias within its cell.
    const transplants=treeOrigins(s)
    const group=draw?draw[1]:undefined
    const valid=(x:number,y:number,z:number,code:number)=>{
      if(group&&families[family(code)]!==group)return false
      if(!root)return true
      return (!hit?.treeContact||hit.treeContact===atlas.contact.sha256)&&
        (hit?.treeCode===undefined||hit.treeCode===code)&&Math.hypot(x-root[0],y-root[1],z-root[2])<.001
    }
    function tile(ids:number[]|undefined){
      if(!ids)return
      for(let j=0;j<ids.length;j++){
        const i=ids[j],x=a[i],y=a[i+1],z=a[i+2],code=a[i+5]
        const origin=transplants.get(i/6),location=treeID(x,z)
        const key=origin?.id??location,page='surface.trunk.'+Math.floor(x/t)+'.'+Math.floor(z/t)
        if(target&&target!==key&&target!==location&&target!==origin?.alias&&target!==origin?.earlier&&target!==page||!valid(x,y,z,code))continue
        const name=families[family(code)]
        offer('tree',key,name,xz&&nearby(xz,x,z),()=>{
          const width=a[i+3],height=a[i+4],base=Math.min(.32,Math.max(.067,width*.045))
          const planted=s.saplings[i/6-h.trees]
          return {p:[round(x),round(y),round(z)],code,width:round(width),height:round(height),material:'wood',
            source:planted?{channel:'saplings',...planted}:{channel:'contact',row:i/6,recipe:'scripts/campus/roots.py',
              ...origin&&{transplant:{...origin,from:[...origin.from]},location}},
            collision:{id:page,firstFace:j*16,faces:16,radius:round(base),topRadius:round(base*.69),
              bottom:round(y-.18),top:round(y+height*.69)},
            capabilities:['render','trunk-contact'],reason:'shared-trunk-page'}
        })
      }
    }
    if(stem)tile(s.forest.get(+stem[1]*65536+Number(stem[2])))
    else if(single){
      const pos=treePoint(s,single[0])
      if(pos)tile(s.forest.get(s.cell(pos[0],pos[2])))
    }
    else if(!target){
      const focus=root?horizontal(root):xz
      if(focus){
        const [x,z]=focus,reach=root ? .001 : radius
        for(let i=Math.floor((x-reach)/t);i<=Math.floor((x+reach)/t);i++)
          for(let j=Math.floor((z-reach)/t);j<=Math.floor((z+reach)/t);j++)tile(s.forest.get(i*65536+j))
      }else for(const ids of s.forest.values())tile(ids)
    }
    // Site palms and broadleaf trees keep the original site's narrow stem prisms.
    // A single support can cross a page edge. Keep all spans in its authoring record.
    if(site)for(const tree of site.trees){
      const {id,p:[x,y,z],code,contact}=tree
      if(target&&target!==id||!valid(x,y,z,code))continue
      offer('tree',id,tree.name,xz&&nearby(xz,x,z),()=>({
        p:tree.p,code,family:families[family(code)],host:tree.host,width:tree.radius,height:tree.h,
        material:'wood',limewash:tree.white,
        source:{channel:'site',key:tree.source,revision:site.spec.source,sha256:site.spec.planting,
          path:'tools/site-geometry/planting.json',recipe:'scripts/inspection/sitefit/plantings.py',originalFaces:tree.faces},
        collision:{id:contact.spans[0][0],...contact,
          activeSpans:contact.spans.map(row=>s.layers?.fit?.activeSpan(row)??row)},
        capabilities:['render','trunk-contact'],reason:'shared-site-contact'}))
    }
    // Crown-only replacements leave the author's wood and collision pages
    // intact. A crown may be picked, but does not own a second trunk.
    if(crowns)for(const tree of crowns.byId.values()){
      const {id,p:[x,y,z]}=tree
      if(target&&target!==id||!valid(x,y,z,crownCode))continue
      offer('tree',id,tree.name,xz&&nearby(xz,x,z),()=>({
        p:tree.p,code:crownCode,family:families[family(crownCode)],sprays:tree.sprays.length,
        material:'foliage',capabilities:['render'],reason:'authored-wood',
        source:{channel:'site',key:tree.source,revision:crowns.source.source,sha256:crowns.source.planting,
          path:'tools/site-geometry/planting.json',recipe:'scripts/inspection/sitefit/sprays.py',originalFaces:tree.faces}}))
    }
    // The stadium and arboretum share the survey's render batches.
    // Keep the fixed host's actual material and shape, not a survey trunk.
    for(const e of def.entities){
      const m=grove.exec(e.id)
      if(!m||target&&target!==e.id)continue
      const [x,centerY,z]=e.p
      const {y,code}=groveRoot(+m[1],centerY,e.body?.shape==='box'?e.body.size[1]:0)
      if(!valid(x,y,z,code))continue
      offer('tree',e.id,e.name,xz&&nearby(xz,x,z),()=>({
        p:[x,round(y),z],code,family:families[family(code)],source:def.index[e.id],material:e.body?.surface??'solid',
        collision:e.body&&{id:e.id,p:e.p,body:e.body},capabilities:e.body?['render','trunk-contact']:['render'],
        reason:e.body?undefined:'missing-collider'}))
    }
  }

  function route(k:'bridge'|'road',sourceID:string,name:string,width:number,points:XZ[],index:number,category?:string){
    const key='ground.'+k+'.'+sourceID
    if(target&&target!==key)return
    const foot=project(points.slice(1).map((b,i)=>({a:points[i],b,index:i})),xz)
    if(!foot)return
    offer(k,key,name,xz&&Math.max(0,foot.distance-width/2),()=>{
      const {distance,...where}=foot
      const links=k==='bridge'?r?.meta.roads.filter(a=>a[0].split('.')[0]===sourceID).map(a=>'ground.road.'+a[0]):
        r?.meta.crossings.filter(c=>c.id===sourceID.split('.')[0]).map(c=>'ground.bridge.'+c.id)
      const flights=k==='road'?s.layers?.components(key).filter(c=>c.role==='steps'&&c.added>0):undefined
      const surveyed=flights?.length?{surfaces:flights,capabilities:['centreline','step-surfaces'],
        links:[...links??[],...flights.map(c=>c.id)]}:{links,capabilities:['centreline'],reason:'navigation-only'}
      return {...where,width,category,centreDistance:xz?round(distance):undefined,
        source:{channel:'navigation',table:k==='road'?'roads':'crossings',row:index,id:sourceID},
        ...surveyed}
    })
  }
  if(wanted('road'))r?.meta.roads.forEach(([key,name,width,type,points],i)=>
    route('road',key,name||type,width,points,i,type))
  if(wanted('bridge'))r?.meta.crossings.forEach(({id,width,sides:[a,b]},i)=>
    route('bridge',id,id,width,a.map((v,j)=>[(v[0]+b[j][0])/2,(v[2]+b[j][2])/2]),i))

  if(wanted('water'))for(const basin of water.bodies){
    if(target&&target!==basin.id)continue
    const edge=project(shore(basin),xz)
    if(!edge)continue
    const inside=probe?.water?.id===basin.id
    offer('water',basin.id,basin.name,xz&&(inside?0:edge.distance),()=>{
      const face=Math.floor(edge.segment/3),index=edge.segment%3,f=basin.faces[face]
      const y=f[index][1]+(f[(index+1)%3][1]-f[index][1])*edge.fraction
      return {p:[edge.xz[0],round(y),edge.xz[1]],source:def.index[basin.id],material:'water',
        shore:{face,edge:index,fraction:edge.fraction,distance:xz?round(edge.distance):undefined},
        water:{depth:basin.depth,density:basin.density,flow:basin.flow,carve:basin.carve},
        capabilities:['water-field','shore'],reason:'field-without-rigid-body'}
    })
  }

  // A floor page can cross one XZ at multiple heights. Keep a row per
  // support and include the exact sample; the collider key is shared.
  if(probe&&wanted('ground')){
    const stack=new Map<string,number>()
    for(const {id:host,...layer} of probe.layers){
      const level=stack.get(host)??0,key=sampleKey(probe.xz,host,level)
      stack.set(host,level+1)
      if(target&&target!==host&&target!==key||grove.test(host))continue
      offer('ground',key,host,0,()=>({...layer,collision:{id:host,shape:layer.shape},
        capabilities:['contact'],reason:layer.materialSource==='default'?'no-finish-chart':undefined}))
    }
  }
  if(xz){
    total=rows.length
    rows.sort((a,b)=>(a.distance??0)-(b.distance??0)||a.id.localeCompare(b.id))
  }
  const page=xz?rows.slice(offset,offset+limit):rows
  const items=page.map(({detail,distance,...row})=>({...row,...detail(),distance:distance===undefined?undefined:round(distance)}))
  const end=offset+page.length
  const reason=root&&hit?.treeContact&&hit.treeContact!==atlas.contact.sha256?'stale-tree-contact':
    root&&!total?'tree-root-not-found':root&&total>1?'ambiguous-tree-root':
    draw&&!root?'tree-root-unavailable':target&&trunk.test(target)&&total>1?'shared-trunk-page':
    !total&&target?'no-match':!r&&(f.kind==='road'||f.kind==='bridge')?'no-navigation-archive':
    f.kind==='ground'&&!probe?'ground-point-required':hit&&!root&&!waterHit?'spatial-context-only':probe?.reason
  return structuredClone({available:true as const,version,
    origin:{source:atlas.source,contact:atlas.contact,navigation:atlas.navigation,finishes:atlas.finishes},
    counts:{surveyTrees:h.trees,plantedTrees:s.saplings.length,siteTrees:site?.trees.length??0,siteCrowns:crowns?.trees.length??0,
      managedTrees:def.entities.filter(e=>grove.test(e.id)).length,
      roads:r?.meta.roads.length,bridges:r?.meta.crossings.length,waters:water.bodies.length},
    anchor:anchor&&{id:anchor.id,name:anchor.name,p:anchor.p,source:def.index[anchor.id]??planting(anchor.id)?.source},
    sample:pageOnly?'page-example':xz?'requested':undefined,probe,layers:probe?.layers??[],reason,
    items,total,next:end<total?{version,filter,offset:end}:undefined})
}

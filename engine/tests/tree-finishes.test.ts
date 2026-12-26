// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import * as T from 'three'
import {compile,hash} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {mapGround} from '../src/adapters/mapGround'
import {surfaceFor} from '../src/content/surface'
import {treeID} from '../src/adapters/treeIdentity'
import {treeRoots} from '../scripts/inspection/library/tree-roots'
import {compileAtlas} from '../src/content/compileAtlas'
import {trunkPaint,plantRegions,dressTrees} from '../src/view/botany/treeStyles'
import profiles from '../src/view/botany/treeProfiles.json'
import {survey,matchCrowns} from '../scripts/inspection/library/tree-check'
import {indexProfile,regionsFor} from '../scripts/inspection/library/tree-profile'
import {sourcePages} from '../scripts/inspection/library/catalog'

test('tree kit / paint follows the two measured trunks and the rebuilt verge is free of faceted duplicates',()=>{
  const {surface}=compileAtlas('content/campus/atlas.json')
  const painted=trunkPaint(surface)
  assert.deepEqual([...painted],[[542,1.337],[604,1.337],
    ...surface.saplings.flatMap(({wash},i)=>wash?[[surface.shape.trees+i,wash]]:[])])
  const model=survey('public/models/hsparcel.glb.gz')
  assert.deepEqual(model.review,[])
  const kit=profiles.forest[0]
  assert.equal(hash(readFileSync('public/models/'+kit.asset+'.glb.gz')),kit.sha256)
  for(const t of kit.trunks){
    const [x,y,z,w,h]=surface.trees.slice(6*t.id,6*t.id+5)
    assert.ok(Math.abs(y-surface.height(x,z))<.006)
    assert.ok(Math.hypot(x-t.x,z-t.z)<.001&&Math.abs(.045*w-t.radius)<.001&&Math.abs(h-t.height)<.001)
  }
})

test('tree kit / mixed export keeps the sculpted palms and every original triangle address',async()=>{
  const profile=profiles.authored[0],b=readFileSync('public/models/'+profile.asset+'.glb.gz')
  for(const p of profiles.authored)assert.deepEqual(indexProfile(p),p)
  const id=hash(b)
  assert.equal(id,profile.sha256)
  const page=JSON.parse(gunzipSync(readFileSync('content/authoring/'+profile.page+'.json.gz')).toString())
  assert.equal(page.glbSHA256,id)
  const spans:number[][]=[]
  for(const row of page.objects){
    const band=profile.stem.includes(row.name)?1:profile.frond.includes(row.name)?2:0
    if(!band)continue
    for(const {node,firstFace,faces} of row.draw){
      assert.equal(node,profile.node)
      const prev=spans.at(-1)
      if(prev?.[2]===band&&prev[0]+prev[1]===firstFace)prev[1]+=faces
      else spans.push([firstFace,faces,band])
    }
  }
  assert.deepEqual(spans,profile.faces)
  const loader=new GLTFLoader().register(()=>({name:'no_browser_images',loadTexture:async()=>new T.Texture()}))
  const {scene}=await loader.parseAsync(Uint8Array.from(gunzipSync(b)).buffer,'')
  const object=scene.getObjectByName(T.PropertyBinding.sanitizeNodeName(profile.node)) as T.Mesh
  assert(object?.isMesh)
  const geometry=object.geometry,idx=geometry.index!,original=object.material
  const env={} as Parameters<typeof dressTrees>[3]
  assert.equal(dressTrees(scene,profile.asset,'other',env),0)
  assert.equal(dressTrees(scene,profile.asset,id,env),1)
  assert.equal(dressTrees(scene,profile.asset,id,env),0)
  assert.equal(object.geometry,geometry)
  assert.equal(geometry.index,idx)
  assert.notEqual(object.material,original)
  const bands=geometry.getAttribute('plantBand')
  const counts=[0,0,0]
  for(let i=0;i<idx.count;i+=3)counts[bands.getX(idx.getX(i))]++
  assert.deepEqual(counts,[idx.count/3-27024,6224,20800])
})

test('tree kit / a facade sharing a vertex stays intact',()=>{
  const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(new Float32Array(12),3))
  g.setIndex([0,1,2,1,2,3])
  assert.equal(plantRegions(g,[[0,1,2]]),undefined)
  assert.equal(plantRegions(g,[[0,3,2]]),undefined)
  assert.equal(plantRegions(g,[[0,1,1],[1,1,2]]),undefined)
  assert.equal(plantRegions(g,[[0,1,1],[0,1,1]]),undefined)
  assert.equal(plantRegions(g,[[1,1,1],[0,1,1]]),undefined)
  assert.equal(plantRegions(g,[]),undefined)
})

test('tree review / distinguish faceted leaves from a green roof, flat ground and a sign',()=>{
  type Leaves=Parameters<typeof matchCrowns>[1]
  const leaves:Leaves=[]
  const stems:Parameters<typeof matchCrowns>[0]=[{base:[0,0,0],radius:.13,height:1.6,node:'post',face:4}]
  for(let i=0;i<8;i++)for(const d of [-1,1]){
    const x=Math.sin(i*.7854),z=Math.cos(i*.7854)
    leaves.push({p:[x,4+d,z],area:.42,node:'model',face:5+i,normal:[x*.8,d*.6,z*.8]})
  }
  assert.equal(matchCrowns(stems,leaves).length,1)
  assert.equal(matchCrowns(stems,leaves.map(q=>({...q,normal:[0,1,0]}))).length,0)
  assert.equal(matchCrowns(stems,leaves.map(q=>({...q,normal:[0,0,1]}))).length,0)
  const roof=survey('public/models/huarui.glb.gz',sourcePages('.'))
  assert.equal(roof.review.length,0)
  assert('identified'in roof&&roof.identified.some(q=>q.crownSource?.role==='roof'))
})

test('tree kit / changed Blender object order rebuilds ranges and missing parts block the candidate',()=>{
  const p={...profiles.authored[0],stem:['stem'],frond:['brush']}
  const part=(name:string,firstFace:number)=>({name,draw:[{node:p.node,firstFace,faces:7}]})
  const page={glbSHA256:'new',objects:[part('brush',32),part('stem',2),part('wall',9),part('brush',25)]}
  assert.deepEqual(regionsFor(p,page,'new'),[[2,7,1],[25,14,2]])
  assert.throws(()=>regionsFor(p,page,'old'),/out of sync/)
  assert.throws(()=>regionsFor({...p,stem:['gone']},page,'new'),/missing tree parts/)
  assert.throws(()=>regionsFor({...p,node:'wall'},page,'new'),/wrong face range/)
  assert.throws(()=>regionsFor(p,{...page,objects:[...page.objects,part('stem',29)]},'new'),/overlapping/)
})

test('tree kit / root index uses the Agent address, preserving planters and transplants',()=>{
  const d=compile(loadSources('campus'),'campus')
  const index=treeRoots(d),{summary,rows,crowns}=index
  const surface=surfaceFor(d)!
  assert.equal(summary.survey,d.atlas!.trees)
  assert.equal(summary.saplings,surface.saplings.length)
  assert.equal(summary.forest,d.atlas!.trees+summary.saplings)
  assert.equal(rows.filter(r=>r.planting).length,summary.saplings)
  for(const [i,source] of surface.saplings.entries()){
    const row=rows[summary.survey+i]
    assert.equal(row.host,source.asset)
    assert.equal(row.source,d.models[source.asset].sha256)
    assert.deepEqual(row.planting,{site:source.site,row:source.row})
    assert.equal(row.relief,undefined)
  }
  assert.equal(summary.count,summary.forest+summary.arena+summary.planted)
  assert.equal(summary.missing,0)
  const held=rows.filter(r=>r.reservedBy)
  assert.equal(held.length,summary.reserved)
  assert.deepEqual(held.filter(r=>r.reservedBy==='tsexpress').map(r=>r.row),[3492,7504,7592,15335,15336,15337,15338])
  assert.deepEqual(held.filter(r=>r.reservedBy==='huijinggate').map(r=>r.row),[3263,3264,15083])
  for(const row of held)assert.equal(row.host,row.reservedBy)
  for(const tree of rows){
    assert.equal(!!tree.addresses,!!tree.from)
    if(!tree.addresses)continue
    const {before,current}=tree.addresses
    assert.deepEqual(new Set([before,current]),new Set(tree.alias?[tree.id,tree.alias]:[tree.id]))
    // The address belongs to the runtime instance. Printing XZ first can
    // change a decimetre tie by one cell. Do not freeze editable positions.
    const i=tree.row!*6
    assert.equal(current,treeID(surface.trees[i],surface.trees[i+2]))
    assert.equal(before,treeID(tree.from![0],tree.from![2]))
    assert.equal(tree.id,tree.street||tree.host.startsWith('apron.')?before:current)
  }
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
  assert.ok(summary.transplants>0&&summary.arena>0&&summary.planted>0&&summary.crownOnly>0)
  assert.ok(rows.filter(r=>r.basis==='box').every(r=>r.inset===-.006))
  const planter=rows.find(r=>r.id==='site.tree.js.trees.0')!
  assert.equal(planter.inset,.45)
  assert.ok(planter.residual!==null&&planter.residual>.3)
  const original=rows.find(r=>r.alias&&r.id!==r.alias)!
  assert.ok(original)
  const samples=[original,rows.find(r=>r.basis==='box')!,planter,rows.find(r=>r.basis==='boundary')!]
  for(const {id,p,alias} of [...samples,...crowns.map(r=>({...r,alias:undefined}))]){
    for(const key of alias?[id,alias]:[id]){
      const result=mapGround(d,{schema:1,kind:'tree',id:key})
      assert.ok(result.available)
      assert.equal(result.total,1,key)
      assert.equal(result.items[0].id,id)
      const at=result.items[0].p!
      assert.ok(Math.hypot(at[0]-p[0],at[1]-p[1],at[2]-p[2])<.002,key)
    }
  }
})

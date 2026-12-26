// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {compile,hash} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {footprintDistance,mapModels} from '../src/adapters/mapModels'
import {modelHit,registerModel} from '../src/view/modelSource'
import districts from '../content/authoring/districts/index.json'
const d=compile(loadSources('campus'),'campus')
const models=(body:object={})=>{
  const result=mapModels(d,{schema:1,...body})
  assert.ok(result.available)
  return result
}
test('integrated Blender, original survey, additional sites and current engine bindings',()=>{
  const r=models()
  assert.deepEqual(r.totals,{survey:372,bound:225,dedicated:41,sites:42,places:33,plots:574,additional:102})
  assert.notEqual(r.revisions.atlas,r.revisions.study)
  for(const [layer,count] of [['survey',372],['additional',102],['plots',574]])assert.equal(models({layer}).total,count)
  assert.equal(models({query:'田家炳'}).items[0].id,'center-tianjiabing')
  assert.equal(models({frame:268}).items[0].id,'center-archives')
  assert.equal(models({layer:'survey',query:'西园饭堂'}).items[0].id,'HS-052')
  assert.equal(models({id:'TS-010'}).items[0].id,models({id:'TS-009'}).items[0].id)
  assert.equal(models({layer:'plots',id:'HS-012'}).items[0].id,models({layer:'plots',id:'HS-013'}).items[0].id)
  // An installed model has a position. Its ambiguous historical inventory
  // number still cannot certify a parcel or serve as a navigation anchor.
  assert.equal(models({id:'TS-012'}).items[0].id,'taishan-maker18')
  assert.equal(models({layer:'survey',id:'TS-012'}).items[0].gap,'number-conflict')
  assert.equal(models({layer:'plots',id:'TS-012'}).total,0)
  // Both meshes are installed, while their original R79 outlines remain
  // absent from the plot set. Installation does not certify those parcels.
  const missing=models({gap:'no-plot'}).items
  assert.deepEqual(missing.map(s=>s.id).sort(),['south-linfeng','taishan-eastpool'])
  assert(missing.every(s=>'installed' in s&&s.installed))
  assert.equal(models({gap:'not-exported'}).total,0)
  assert.equal(models({layer:'survey',gap:'no-outline'}).total,123)
  assert.equal(models({layer:'plots',around:{center:'center-archives',radius:1}}).items[0].distance,0)
  const a=models({limit:1})
  assert.notEqual(a.items[0].id,models({cursor:a.next}).items[0].id)
  assert.throws(()=>models({layer:'plots',cursor:a.next}),/stale-cursor/)
  assert.throws(()=>models({around:{center:'TS-012',radius:5}}),/not-spatial/)
})

test('the original work register remains distinct when district assets are not installed',()=>{
  const old={...d,models:{...d.models}}
  for(const {asset} of districts.sites)delete old.models[asset]
  const r=mapModels(old,{schema:1,gap:'no-plot'})
  assert(r.available)
  assert.deepEqual(r.totals,{survey:372,bound:225,dedicated:41,sites:12,places:13,plots:574,additional:102})
  assert.equal(r.total,2)
  const candidate=mapModels(old,{schema:1,id:'TS-012'})
  assert(candidate.available)
  assert.equal(candidate.items[0].gap,'number-conflict')
})

// Independent world-space vertical rays. Moving an owner together with its
// registration bounds must not let a misplaced or empty building pass.
const samples:Record<string,[x:number,y:number,z:number,role:string]>={
  house14:[-634,13.39058,91.6,'roof'],ys8:[-82,35.115,-605,'roof'],
  hs17:[-1052,24.4,-370,'roof'],
  tianhe:[-522.82,44.15,-583.29,'roof'],
  liuyiprops:[-237.34488,-2.952,-656.52555,'other'],
  liuyi:[-235.67,-2.33,-626.66,'seat'],liuyistore:[-233.4022,-.325,-571.8546,'roof'],
  archives:[-464.735,16.73,-95.577,'roof'],dingying:[-509.2507,9.7733,93.6622,'window'],
  dulei:[-480.3079,8.112,87.6411,'roof'],infobldg:[-532.3187,15.87,41.7287,'roof'],
  tianjiabing:[-93.8702,19.7586,246.9532,'roof'],zhuyuan:[-212.8121,8.152,283.2814,'roof'],
  bamboo:[-181.679,4.905,242.1893,'roof'],arbgate:[167.3242,6.463,433.3685,'sign'],
  gardenland:[123.836,1.6656,457.3961,'stair'],huarui:[-509.0538,2.5834,314.2393,'roof'],
  linfeng:[99.2447,10.3816,449.987,'roof'],poyang:[-300.36,-5.94,400.8333,'stair'],
  ruting:[-358.4308,-3.9593,453.8517,'roof'],ruyuan:[-384.2175,-6.35,310.5667,'other'],
  northfield:[632.7,.363,247,'court'],eastapproach:[602,2.8493,473.58,'floor'],
  eastpool:[709.195,-4.84,429.541,'other'],eastwall:[652.9033,3.8812,472.0527,'column'],
  westgate:[-1253.15,4.715,-668.17,'wall'],
  tsexpress:[1128,.526947,646,'roof'],
  huijinggate:[965.6933,-4.118,697.3066,'roof'],maker18:[1094.7639,14.43,667.9841,'roof'],
  tsnorth:[828.2134,.31,492.58,'roof'],weststand:[568.6528,22.1077,363.0057,'roof'],
  qilin31:[968.805,10.19704,-99.78,'roof'],qilin32:[947.343,19.25705,-125.331,'other'],
  qilin35:[959.485,24.696,-197.146,'roof'],qilin36:[929.964,22.64652,-221.154,'other'],
  twelve:[-709,6.77853,159,'roof'],thirteen:[-656,3.04692,158,'roof'],hospital:[-541,20.405,-749,'roof'],
  sichuang36:[895.012,-2.1045,-221.03,'wall'],sichuangfood:[902.491,-2.139,-221.083,'wall'],
  qilin37:[844.522,14.21811,-271.244,'roof'],qilin40:[901.888,14.06459,-301.165,'roof']
}
type Source={id:string;role:string;draw:{node:string;firstFace?:number;instance?:number;faces:number}[]}
function checkFace(mesh:T.Mesh,source:string,faceIndex:number,instanceId?:number){
  const index=mesh.geometry.index,k=faceIndex*3
  const face={a:index?.getX(k)??k,b:index?.getX(k+1)??k+1,c:index?.getX(k+2)??k+2}
  const hit=modelHit(d,mesh,{faceIndex,face,instanceId})
  assert.equal(hit?.glb.sourceId,source)
  assert.equal(hit.glb.ordinal,instanceId,source)
}
test('district assets / every real GLB and source range resolves through the game picker',async()=>{
  const loader=new GLTFLoader().register(()=>({name:'no_browser_images',loadTexture:async()=>new T.Texture()}))
  const all=models({limit:100})
  assert.equal(all.total,42)
  assert.equal(districts.sites.length,42)
  const anchors=new Set<string>()
  let faces=0,objects=0,instances=0,uniqueFaces=0
  for(const site of districts.sites){
    const {id,owner,asset,glbSHA256}=site
    const record=all.items.find(m=>m.id===id)
    assert(record&&'installed' in record&&record.installed,id)
    const entity=d.entities.find(e=>e.id===owner)
    assert(entity?.view?.asset===asset,id)
    for(const key of site.anchors){
      assert(d.entities.some(e=>e.id===key&&e.anchor),key)
      anchors.add(key)
    }
    const bytes=readFileSync('public/'+d.models[asset].path)
    assert.equal(hash(bytes),glbSHA256,id)
    const packet=readFileSync('content/authoring/districts/'+id+'.json.gz')
    assert.equal(hash(packet),site.digest,id)
    const page=JSON.parse(gunzipSync(packet).toString())
    assert.equal(page.glbSHA256,glbSHA256)
    assert.equal(page.sha256,site.sha256)
    assert.equal(page.objects.length,site.objects)
    // The park junction recut only the soil. The two original stair runs
    // still own all 216 stone faces in their original order.
    if(asset==='gardenland')assert.deepEqual(
      (page.objects as Source[]).flatMap(o=>o.draw.map(r=>[o.id,r.node,r.firstFace,r.faces])),
      [['garden.ridge.soil','gardenland.soil',0,31612],
       ['way.853584769.return','gardenland.stone',0,132],
       ['way.856024876.approach','gardenland.stone',132,84]])
    const glb=await loader.parseAsync(Uint8Array.from(gunzipSync(bytes)).buffer,'')
    registerModel(asset,glb,false)
    glb.scene.position.fromArray(entity.p)
    glb.scene.rotation.y=entity.yaw??0
    glb.scene.updateMatrixWorld(true)
    const meshes=new Map<string,T.Mesh>()
    let rendered=0,linked=0
    glb.scene.traverse(m=>{
      if(!(m instanceof T.Mesh))return
      const index=glb.parser.associations.get(m)!.nodes!
      meshes.set(glb.parser.json.nodes[index].name,m)
      const n=(m.geometry.index?.count??m.geometry.getAttribute('position').count)/3
      uniqueFaces+=n
      rendered+=n*(m instanceof T.InstancedMesh?m.count:1)
    })
    const [x,y,z,role]=samples[asset]
    const ray=new T.Raycaster(new T.Vector3(x,site.bounds[1][1]+1,z),new T.Vector3(0,-1,0))
    const hit=ray.intersectObject(glb.scene,true)[0]
    assert(hit?.face&&hit.object instanceof T.Mesh&&Math.abs(hit.point.y-y)<.01,id)
    const selected=modelHit(d,hit.object,{face:hit.face,faceIndex:hit.faceIndex,instanceId:hit.instanceId})!.glb
    assert.equal(selected.sha256,glbSHA256,id)
    const source=(page.objects as Source[]).find(o=>o.id===selected.sourceId)
    assert(source,id)
    assert.equal(source.role,role,id)
    for(const part of page.objects as Source[]){
      assert(part.draw.length>0,part.id)
      for(const {node,firstFace=0,instance,faces:n} of part.draw){
        const m=meshes.get(node)!
        assert(m&&n>0&&3*(firstFace+n)<=(m.geometry.index?.count??m.geometry.getAttribute('position').count),part.id)
        if(m instanceof T.InstancedMesh){
          assert(instance!==undefined&&instance>=0&&instance<m.count,part.id)
          instances++
        }else assert.equal(instance,undefined)
        for(const face of [firstFace,firstFace+n-1])checkFace(m,part.id,face,instance)
        linked+=n
      }
    }
    assert.equal(rendered,linked,id)
    objects+=page.objects.length
    faces+=rendered
  }
  // Shared prototypes are stored once. Each source placement references
  // the full prototype, even when the renderer streams only a subset.
  assert.deepEqual([anchors.size,objects,instances,uniqueFaces,faces],[119,29947,24309,9723857,115775617])
})
test('holes, second wing and independent world',()=>{
  const outline:Parameters<typeof footprintDistance>[0]=[[[[0,0],[10,0],[10,10],[0,10]],[[3,3],[7,3],[7,7],[3,7]]],
    [[[11,3],[12,3],[12,4],[11,4]]]]
  assert.equal(footprintDistance(outline,[5,5]),2)
  assert.equal(footprintDistance(outline,[11.5,3.2]),0)
  assert.equal(footprintDistance(outline,[1,1]),0)
  assert.equal(footprintDistance(outline,[10.5,3]),.5)
  assert.equal(mapModels(compile(loadSources('workshop'),'workshop'),{schema:1}).available,false)
})

test('rooms / original editing files are searchable separately from installed spaces',()=>{
  const list=models({layer:'rooms'})
  assert.equal(list.total,13)
  assert.equal(models({layer:'rooms',query:'423'}).items[0].id,'taishan-eastlab')
  assert.equal(models({layer:'rooms',query:'537 机房'}).items[0].id,'huashan-college58')
  assert.equal(models({layer:'rooms',id:'TS-001'}).total,2)
  assert.equal(models({layer:'rooms',id:'TS-025'}).items[0].id,'ts-shop-13')
  assert.equal(models({layer:'rooms',around:{center:'taishan-eastlab',radius:2}}).items[0].distance,0)
  assert.equal(models({layer:'plots',query:'西亚兴安'}).items[0].id,'campus.plot.205502524')
  assert.equal(models({layer:'plots',id:'taishan-eastlab'}).items[0].id,'campus.plot.205381523')
  assert.equal(models({layer:'rooms',query:'A702'}).items[0].id,'qilin-teaching5-a702')
  assert.throws(()=>models({layer:'rooms',around:{center:'huahong-h01',radius:30}}),/not-spatial/)
})

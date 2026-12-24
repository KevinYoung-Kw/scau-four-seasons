// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {compile,hash} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {matchesPlace,placeMatcher} from '../src/content/places'
import type {Vec} from '../src/content/schema'
import {surfaceFor} from '../src/content/surface'
import {mapLibrary} from '../src/adapters/mapLibrary'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {dist,plane} from '../src/kernel/math'
import {driver} from '../scripts/qa/path-driver'
import {entrances,walk} from '../scripts/inspection/huashan/walk'
import {parcelWalk,walkSurface} from '../scripts/inspection/hs48/walkSurface'
import index from '../content/authoring/huashan/index.json'
import grades from '../scripts/inspection/huashan/root-grades.json'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const def=compile(loadSources('campus'),'campus')
await ready()

test('Huashan / source pointers, bounded regional GLBs and signed replacements',()=>{
  const s=surfaceFor(def)!,layers=s.layers!
  const assets=new Set(index.sites.map(r=>r.asset))
  const cuts=layers.cuts!.sites.filter(p=>assets.has(p.asset))
  assert.equal(assets.size,24+11)
  assert.equal(new Set(index.sites.flatMap(s=>s.parcels)).size,29)
  // #48 now exports 29 authored parking marks instead of parked bodies.
  // The legacy carriageway loses 1091 faces inside the replacement.
  // The apron, labels and new junction remove a further 518 net faces.
  // 146 mirrored kerb quads, 283+123 covered guard joints and 44
  // three-box ceramic fascias have become single exposed surfaces.
  const retired=42776+1091+518+146*2+(283+123)*4+44*10
  assert.equal(index.sites.reduce((n,s)=>n+s.triangles,0),1260597+146288+496743-retired)
  assert.equal(cuts.flatMap(p=>p.render.flatMap(r=>r.drop)).reduce((n,r)=>n+r[1],0),262832+16+1152+196+1+658)
  assert.equal(cuts.flatMap(p=>p.physical.flatMap(r=>r.drop)).reduce((n,r)=>n+r[1],0),14653+225+24+262)
  const trees=cuts.flatMap(p=>p.trees??[])
  const moved=trees.filter(([,x,,z,a,,b])=>x!==a||z!==b)
  const settled=trees.filter(([,x,,z,a,,b])=>x===a&&z===b)
  assert.equal(new Set(moved.map(([k])=>k)).size,336)
  assert.equal(new Set(trees.map(([k])=>k)).size,354)
  assert.equal(grades.length,18)
  assert.deepEqual(settled.sort((a,b)=>a[0]-b[0]),grades.filter(([id])=>![146,11870].includes(id))
    .map(([id,x,y,z,h])=>[id,x,y,z,x,id===12018?-165:h,z]).concat([[12141,-104650,-50,-28400,-104650,-52,-28400],
      [15983,-101710,529,-35850,-101710,153,-35850]]))
  for(const [id]of trees){
    const [x,y,z]=s.trees.subarray(id*6,id*6+3)
    assert(Math.abs(y-s.height(x,z))<=.0051,'root '+id)
  }
  // Pin the 14 long-distance transplants, including the fitted planter
  // beds and two real trunks replacing the parcel verge's baked crowns.
  assert.deepEqual(trees.filter(([,x,,z,a,,b])=>Math.hypot(a-x,b-z)>1000).sort((a,b)=>a[0]-b[0]),[
    [118,-144470,-519,-31390,-143670,-664,-33220],
    [479,-106220,17,-35290,-104615,-165,-35174],
    [542,-99950,355,-28870,-99225,15,-29897],
    [604,-98510,507,-30650,-98285,248,-29639],
    [4554,-106280,296,-36180,-105024,-165,-36265],
    [4557,-107680,719,-45850,-107098,317,-44442],
    [4607,-102660,680,-43450,-103480,559,-41186],
    [4658,-96910,182,-20240,-97530,157,-18120],
    [8582,-107320,-188,-35610,-105218,-165,-34165],
    [8584,-105600,456,-40610,-105260,433,-41862],
    [8632,-101410,569,-34400,-102835,-165,-35832],
    [12143,-103620,484,-34770,-103434,-165,-35853],
    [12253,-95440,199,-20290,-94380,140,-18580],
    [12254,-96490,156,-19570,-94920,129,-18020]
  ])
  assert.equal(new Set(index.ways).size,114)
  assert.equal(s.roads!.meta.roads.filter(r=>r[0].startsWith('hs.')).length,86)
  for(const v of index.sites){
    const {bytes,path,sha256}=def.models[v.asset]
    assert(bytes<1_350_000,v.asset)
    const region=layers.regionSites.find(r=>r.asset===v.asset)
    assert(region&&'bounds'in region&&region.sha256===sha256,v.asset)
    // Additive-only verge sites have no previous render spans to withdraw.
    assert.equal(region.site,region.render.length?v.id:'hsreal.'+v.asset)
    assert.equal(sha256,v.glbSHA256)
    assert.equal(def.entities.find(e=>e.id===v.owner)?.view?.asset,v.asset)
    const archive=gunzipSync(readFileSync('public/'+path))
    const glb=JSON.parse(archive.subarray(20,20+archive.readUInt32LE(12)).toString())
    const page=readFileSync('content/authoring/huashan/'+v.id+'.json.gz')
    assert.equal(hash(page),v.digest)
    const refs=JSON.parse(gunzipSync(page).toString())
    assert.equal(refs.glbSHA256,sha256)
    assert.equal(refs.objects.reduce((n:number,o:{triangles:number})=>n+o.triangles,0),v.triangles)
    let total=0
    for(const node of glb.nodes){
      const [start,n,id]=node.extras.sourceSpans[0]
      const primitive=glb.meshes[node.mesh].primitives[0]
      assert.equal(start,0)
      assert.equal(n*3,glb.accessors[primitive.indices].count)
      assert(refs.objects.find((o:{id:string})=>o.id===id)?.draw.some(
        (d:{node:string;faces:number})=>d.node===node.name&&d.faces===n))
      total+=n
    }
    assert.equal(total,v.triangles)
  }
  const packet='tools/gamekit/huashan_colleges.py'
  const source=mapLibrary(def,{schema:1,layer:'sources',asset:'hschem',site:'HS-025',role:'building'})
  assert(source.items.length>1)
  assert(source.items.every(s=>'packet'in s&&s.packet===packet&&s.sha256===index.files[packet]))
})

test('Huashan / the split stone bridge withdraws the original span exactly once',()=>{
  const layers=surfaceFor(def)!.layers!,cuts=layers.cuts!.sites
  const packet='tools/gamekit/huashan_landmarks.py'
  for(const [asset,faces]of [['hsarch',85880],['hslinks',58040]] as const){
    const refs=mapLibrary(def,{schema:1,layer:'sources',asset,role:'building'})
    assert.equal(refs.total,3,asset)
    let total=0
    for(const row of refs.items){
      assert('packet'in row&&row.packet===packet&&row.sha256===index.bridge[packet])
      assert(row.draw&&typeof row.draw.faces==='number')
      assert(row.draw.node.startsWith(asset+'-613986242-')&&row.triangles===row.draw.faces)
      total+=row.draw.faces
    }
    assert.equal(total,faces,asset)
    assert.equal(layers.regionSites.filter(r=>r.asset===asset).length,1,asset)
  }
  const banks=mapLibrary(def,{schema:1,layer:'sources',asset:'hsarch',role:'ground'})
  assert.equal(banks.total,1)
  const bank=banks.items[0]
  assert('packet'in bank&&bank.packet==='engine/scripts/inspection/hs40/bridge.py')
  assert.equal(bank.triangles,2368)
  const changes=cuts.filter(s=>s.asset==='hsarch'||s.asset==='hslinks')
  assert.deepEqual(changes.map(c=>c.asset),['hsarch'])
  const [span]=changes
  assert.equal(span.physical.length,0)
  assert.equal(span.retire?.length??0,0)
  // Only the old bridge faces are removed. Its neighbours share chunks.
  const faces=new Set<string>()
  for(const r of span.render){
    assert.equal(r.lower.length,0)
    for(const [start,n]of r.drop)for(let i=start;i<start+n;i++){
      const key=r.page+'/'+(r.fragment+i)
      assert(!faces.has(key),key)
      faces.add(key)
    }
  }
  assert.equal(faces.size,488)
  for(const c of cuts)if(c!==span)for(const r of c.render){
    if(!span.render.some(a=>a.page===r.page&&a.chunk===r.chunk))continue
    for(const [start,n]of r.drop)for(let i=start;i<start+n;i++)
      assert(!faces.has(r.page+'/'+(r.fragment+i)),c.asset)
  }
})

test('Huashan / level lake causeways flank a short arch on the same walking surface',()=>{
  const s=surfaceFor(def)!
  const length=Math.hypot(7.966,29.991),u=7.966/length,v=29.991/length
  const expected=(t:number)=>{
    const x=Math.abs(t)
    const road=t<0?-5.169:-4.803
    const rise=x>=7.5?0:x<5.2?1-x*x/(7.5*5.2):(7.5-x)**2/(7.5*2.3)
    return road+(-3.04-road)*rise
  }
  for(const side of [-1.15,-.70,0,.70,1.15]){
    for(let i=-153;i<=153;i++){
      const t=i/10,x=-1223.424+u*t+v*side,z=-353.7905+v*t-u*side
      const deck=s.levels(x,z).find(q=>q.id.startsWith('surface.hsreal-bridge-deck.'))
      assert(!s.isWet(x,z),'water on deck '+t+'/'+side)
      assert(deck&&Math.abs(deck.y-expected(t))<.018,'deck '+t+'/'+side+' '+deck?.y)
      if(!side)assert(Math.abs(s.height(x,z)-expected(t))<.065,'route '+t)
    }
  }
  // Both points fall in the same wet raster cell, only one on the bridge.
  assert(!s.isWet(-1222.94,-355.08))
  assert(s.isWet(-1221.9,-355.08))
  // The 2.70 m deck carries two 198 mm stone edge caps. Both chain
  // lines and the stone posts must stay outside the 2.30 m clear path.
  const rails=[...new Set([...s.pages.values()].flat())].filter(r=>r.kind==='hsreal-bridge-rail')
  let vertices=0
  for(const row of rails){
    const p=s.triangles(row)
    for(let i=0;i<p.length;i+=3){
      const lateral=(p[i]+1223.424)*v-(p[i+2]+353.7905)*u
      assert(Math.abs(Math.abs(lateral)-1.35)<.008,'rail '+lateral)
      vertices++
    }
  }
  assert(vertices>0)
  // Each shore has its own road elevation. The approach stays there
  // across the shoreline and the full 8 m causeway out to the arch.
  for(const d of [-1,1]){
    for(let i=75;i<=(d<0?193:217);i++){
      const t=d*i/10,x=-1223.424+u*t,z=-353.7905+v*t
      const deck=s.levels(x,z).find(q=>q.id.startsWith('surface.hsreal-bridge-deck.'))
      assert(deck&&Math.abs(deck.y-expected(t))<.012,'level shore '+t+' '+deck?.y)
    }
  }
})

test('Huashan / new travel points and existing dormitory and Xiyuan landings',()=>{
  const w=new World(def)
  try{
    w.advance(24)
    const points=def.entities.filter(e=>e.anchor?.travel&&/^(huashan\.|campus\.(hs|xy)\.)/.test(e.id))
    assert.equal(points.filter(e=>e.id.startsWith('huashan.')).length,42)
    assert(points.length>=60)
    for(const [query,id]of [['星湖石拱桥','huashan.bridge'],['星湖桥','huashan.bridge'],
      ['新学活','huashan.activity'],['华山西看台','huashan.stands']]){
      const match=placeMatcher(query)
      assert.deepEqual(def.entities.filter(e=>e.anchor?.travel&&matchesPlace(def,e,match)).map(e=>e.id),[id])
    }
    assert.deepEqual(w.defs.get('huashan.activity')!.p,[-962,1.51,-184])
    assert.deepEqual(w.defs.get('huashan.stands')!.p,[-1406,-6.36,-289])
    for(const {id,p}of points){
      const route=w.space.route({id},'walk')
      assert(route.reachable&&dist(route.points.at(-1)!,p)<.06,id)
      assert(w.run({type:'travel',id}).some(e=>e.type==='actor.travelled'),id)
      w.advance(24)
      assert(w.actor.grounded&&dist(w.actor.p,p)<.03,id)
      assert.equal(w.locality.at(w.actor.p).reference,id)
    }
  }finally{w.dispose()}
})

test('Huashan / lobby mats face into both halls and their thresholds work on foot in both directions',()=>{
  const w=new World(def,true)
  const halls:[string,Vec,Vec][]=[
    ['campus.hs.d08-09.lobby',[-943.377,4.06,-262.98],[-947,4.042,-262.98]],
    ['campus.hs.d10-11.lobby',[-994.362,5.93,-320.63],[-998,5.912,-320.63]]
  ]
  const move=driver(w,'',(cmd,n)=>{
    if(cmd.type==='move')cmd.sprint=false
    w.request(cmd,'agent')
    for(let k=0;k<n;k++){
      for(const e of w.step())
        assert(!['actor.blocked','actor.jumped','actor.travelled','actor.recovered','command.rejected'].includes(e.type),e.type)
      assert(w.actor.grounded,'lost contact at '+w.actor.p)
    }
  })
  try{
    for(const [id,mat,inside]of halls){
      const e=w.defs.get(id)!
      assert(dist(e.p,mat)<.001,id)
      assert(dist(e.anchor!.target!,[mat[0]-5,mat[1]+1.49,mat[2]])<.001,id)
      assert(w.run({type:'travel',id}).some(e=>e.type==='actor.travelled'),id)
      w.advance(18)
      for(const end of [inside,mat]){
        move.walk([w.actor.p,end])
        assert(plane(end,w.actor.p)<.14&&Math.abs(w.actor.p[1]-end[1])<.03,id+' at '+w.actor.p)
      }
    }
  }finally{w.dispose()}
})

test('Huashan / parcel verge uses forest heights and a single trunk per planting',()=>{
  const s=surfaceFor(def)!
  const sites=s.layers!.cuts!.sites.filter(p=>p.asset==='hscourts')
  assert.deepEqual(sites.flatMap(e=>e.treeSizes??[]).sort((a,b)=>a[0]-b[0]),
    [[542,431,1012,282,761],[604,756,1548,427,746]])
  for(const [id,x,y,z,width,height]of [[542,-99225,15,-29897,282,761],[604,-98285,248,-29639,427,746]]){
    const local:number[]=[]
    for(let i=0;i<s.trees.length;i+=6){
      if(Math.hypot(s.trees[i]-x/100,s.trees[i+2]-z/100)<.5)local.push(i/6)
    }
    assert.deepEqual(local,[id])
    assert.deepEqual(Array.from(s.trees.subarray(6*id,6*id+5),q=>Math.round(q*100)),[x,y,z,width,height])
  }
})

test('Huashan / all four stair flights keep their rises, the two B1 wall crossings stay solid',()=>{
  const w=new World(def,true),s=w.physics.stream!.data
  try{
    const levels=new Set<number>()
    for(let i=0;i<=805;i++)for(const hit of s.levels(-1024+i*.02,-355.5)){
      if(hit.id.startsWith('surface.hsreal-east-steps.'))levels.add(Math.round(hit.y*100))
    }
    assert.deepEqual([...levels],Array.from({length:49},(_,i)=>-140+15*i))
    for(const x of [-1047.53,-1027]){
      const a:Vec=[x,-1.54,-363.12]
      w.physics.refresh(a)
      const hit=w.space.trace(a,[x,-1.54,-365.1],'walk')
      assert.equal(hit.status,'blocked')
      assert.equal(hit.evidence,'live')
      assert.match(hit.reason?.id??'',/^surface\.hsreal-east-rail\./)
    }
  }finally{w.dispose()}
})

test('Huashan / every dormitory walk clears the remote street grid and the live contacts in both directions',()=>{
  const w=new World(def,true),s=w.physics.stream!.data
  try{
    const lines=s.roads!.meta.roads.filter(([id])=>id.startsWith('hs.walk.'))
    assert.equal(lines.length,38)
    assert.equal(lines.filter(([key])=>!parcelWalk(key)).length,36)
    // Complete the remote pass before bringing any dormitory tiles into
    // memory. Loaded contacts alone cannot catch a blocked street cell.
    for(const evidence of ['static','live']){
      for(const [id,,,,line]of lines){
        const onDeck=parcelWalk(id)||evidence==='live'&&id==='hs.walk.d10-11.court'
        const point=(x:number,z:number):Vec=>onDeck?walkSurface(s,x,z):[x,s.height(x,z),z]
        let from=point(...line[0])
        if(evidence==='live')w.physics.refresh(from)
        for(let i=1;i<line.length;i++){
          const [x,z]=line[i-1],dx=line[i][0]-x,dz=line[i][1]-z
          const n=Math.ceil(2*Math.hypot(dx,dz))
          for(let j=1;j<=n;j++){
            const to=point(x+dx*j/n,z+dz*j/n)
            if(evidence==='live')w.physics.ensure(to)
            for(const [p,q]of [[from,to],[to,from]]){
              // The two #48 walks enter a raised shop. A 2D street cell
              // cannot certify its interior. Check the entire unloaded
              // contact strip against the signed mesh, then live sweeps.
              if(evidence==='static'&&parcelWalk(id)){
                for(const t of [0,.25,.5,.75,1]){
                  const x=p[0]+t*(q[0]-p[0]),z=p[2]+t*(q[2]-p[2])
                  const y=p[1]+t*(q[1]-p[1])
                  assert(!s.isWet(x,z)&&s.levels(x,z).some(v=>Math.abs(v.y-y)<.24),id+' lost contact at '+[x,y,z])
                }
              }else{
                const r=w.space.trace(p,q,'walk')
                assert(r.status==='clear'&&r.evidence===evidence,JSON.stringify({id,evidence,p,q,r}))
              }
            }
            from=to
          }
        }
      }
    }
  }finally{w.dispose()}
})

test('Huashan / retained entrances, real stairs and lake crossing in both directions',()=>{
  const w=new World(def,true)
  try{
    assert.deepEqual(entrances(w),{entrances:46,treads:210,adjacent:328,links:92})
    const result=walk(w)
    assert.equal(result.passes,6)
  }finally{w.dispose()}
})

test('Huashan / each replaced roof follows its actual GLB, including the high laboratory and low link',async()=>{
  const s=surfaceFor(def)!,loader=new GLTFLoader()
  const pages=new Set([...s.pages.values()].flat())
  const casts=new Map<number,number>()
  for(const site of s.layers!.cuts!.sites){
    if(!index.sites.some(s=>s.asset===site.asset)||!site.retire?.length)continue
    const blob=gunzipSync(readFileSync('public/'+def.models[site.asset].path))
    const model=await loader.parseAsync(Uint8Array.from(blob).buffer,'')
    model.scene.updateMatrixWorld(true)
    if(site.asset==='hsyard'){
      const landings=[[-1099.285,-484.16],[-1042.057,-453.245],[-1061.935,-457.075],
        [-1054.72,-466.245],[-1065.775,-475.64],[-1091.84,-493.645]]
      const cast=new T.Raycaster()
      cast.near=.1
      for(const [x,z]of landings){
        for(const dx of [-.3,0,.3])for(const dz of [-.3,0,.3]){
          cast.set(new T.Vector3(x+dx,8.36,z+dz),new T.Vector3(0,1,0))
          const [hit]=cast.intersectObject(model.scene,true)
          // The side of opening 6 looks into the sky beyond its short lintel.
          const sky=x===-1061.935&&(dx===.3||dx===0&&dz===-.3)
          if(sky)assert.equal(hit,undefined)
          else assert(hit&&hit.distance>=2.1&&hit.distance<3.6,'door clearance at '+[x+dx,z+dz]+' = '+hit?.distance)
        }
      }
    }
    for(const part of site.retire){
      const key=Number(part.split('.')[2]),kind='hsreal-roof-'+key
      assert(!casts.has(key))
      const points:{p:T.Vector3;area:number}[]=[]
      for(const row of pages){
        assert(!['architecture-roof-'+key,'architecture-edge-'+key].includes(row.kind),part)
        if(row.kind!==kind)continue
        const data=s.triangles(row)
        for(let i=0;i<data.length;i+=9){
          const t=new T.Triangle(new T.Vector3().fromArray(data,i),
            new T.Vector3().fromArray(data,i+3),new T.Vector3().fromArray(data,i+6))
          points.push({p:t.getMidpoint(new T.Vector3()),area:t.getArea()})
        }
      }
      const check=(p:T.Vector3)=>{
        const ray=new T.Raycaster(p.clone().add(new T.Vector3(0,.02,0)),new T.Vector3(0,-1,0),0,.04)
        return ray.intersectObject(model.scene,true).some(hit=>hit.object.name.startsWith(site.asset+'-'+key+'-')&&
          Math.abs(hit.point.y-p.y)<.01)
      }
      const largest=points.sort((a,b)=>b.area-a.area).slice(0,4)
      assert.equal(largest.length,4,part)
      for(const {p}of largest)assert(check(p),part+' '+p.toArray().join(','))
      casts.set(key,largest[0].p.y)
      if(key===693341419){
        const hit=s.levels(-1417.61319,-66.62144).find(v=>v.id.startsWith('surface.'+kind))
        assert(hit&&check(new T.Vector3(-1417.61319,hit.y,-66.62144)))
      }
    }
  }
  assert.equal(casts.size,24)
  assert(Math.abs(casts.get(8503652)!-13.89)<.006)
  assert(Math.abs(casts.get(8503654)!-41.68)<.006)
})

test('Huashan / four threshold ties use the rendered stone grade and leave the path clear',()=>{
  const s=surfaceFor(def)!
  for(const [id,ax,az,bx,bz] of [
    ['hscivil',-1041.2,-176.8,-1040.72,-173.56],
    ['hswen',-879.35,-370.54,-878.62,-366.47],
    ['hsarch37',-1029.4,-117.72,-1029.34,-117.06],
    ['hsmech',-1366.17,67.64,-1366.2,65.62]
  ] as const){
    const front=s.layers!.fit!.frontages.find(f=>f.spec.id===id)!
    assert(front&&front.spec.contacts>=2,id)
    // levels() coalesces surfaces within 5 mm. The last mechanical
    // engineering tread shares its elevation with the adjoining stone.
    const support=(p:{id:string})=>p.id.startsWith('surface.sitefit-'+id+'-floor.')||
      id==='hsmech'&&p.id.startsWith('surface.architecture-entry-3-1065818652.')
    const pages=new Set([...s.pages.values()].flat().filter(p=>p.kind==='sitefit-'+id+'-floor'))
    assert.equal([...pages].reduce((n,p)=>n+p.length,0),front.spec.contacts)
    const [ox,oy,oz]=front.spec.origin
    const view=new DataView(front.data.buffer,front.data.byteOffset,front.data.byteLength)
    for(let i=0;i<front.spec.contacts;i++){
      const centre=(axis:number)=>[0,1,2].reduce((n,k)=>n+view.getInt16(22*i+6*k+axis*2,true),0)/1500
      const x=ox+centre(0),y=oy+centre(1),z=oz+centre(2)
      assert(s.levels(x,z).some(p=>support(p)&&Math.abs(p.y-y)<.012),id)
    }
    for(let j=0;j<=20;j++){
      const x=ax+(bx-ax)*j/20,z=az+(bz-az)*j/20
      const floor=s.levels(x,z).find(support)
      assert(floor&&floor.y>=s.height(x,z)-.01,id+' gap at '+[x,z])
    }
  }
  const [x,,z]=s.trees.subarray(753*6,753*6+3)
  assert(x < -881.9&&z < -366.5)
})

// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {mapGround} from '../src/adapters/mapGround'
import service from '../content/authoring/roads/qnsouth.json'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor,type SurfaceData} from '../src/content/surface'
import {SiteFit,type SiteFitSpec} from '../src/content/siteFit'
import {roadSurfaces,roadParcels} from '../src/view/roads'
import {RoadOverlay} from '../src/view/roadOverlay'

const def=compile(loadSources('campus'),'campus'),atlas=def.atlas!
const s=surfaceFor(def)!,fit=s.layers!.fit!,roads=s.roads!
const lane=(id:string)=>roads.meta.roads.find(w=>w[0]===id)![4]

test('junction / Huashan: keep the stair support, taper the square and release the actual crossing',()=>{
  const inner=lane('1062376768.0'),outer=lane('613986269.0')
  assert.deepEqual(inner.slice(0,13),[
    [-1084.9,-433.25],[-1034,-414.4],[-1023.52,-410.41],[-1017,-408.76],
    [-1011.54,-407.87],[-1008.55,-406.67],[-1006.54,-404.73],[-1005.42,-402.18],
    [-1004.82,-399.18],[-1004.44,-393],[-1004.53,-385.37],[-1003.06,-377.48],
    [-999.12,-353.38]
  ])
  assert.deepEqual(outer.slice(-13),[
    [-993.13,-356.94],[-998.06,-378.6],[-999.84,-386.57],[-1000.01,-393],
    [-1000.33,-399.7],[-1001.1,-403.7],[-1002.94,-407.38],[-1005.91,-410.3],
    [-1010.2,-412.2],[-1016,-413.14],[-1022,-414.66],[-1032.12,-419.41],
    [-1081.73,-437.76]
  ])
  for(const id of ['1062376768.0','613986269.0','1062376772.0']){
    const edits=fit.spec.lanes!.filter(e=>e.id===id)
    assert.equal(edits.length,1,id)
    assert.notDeepEqual(edits[0].before,edits[0].after)
    assert.deepEqual(roads.meta.roads.filter(r=>r[0]===id).map(r=>r[4]),[edits[0].after])
  }
  assert.deepEqual(lane('1062376772.0'),[outer.at(-4),inner[3]])
  assert.deepEqual(lane('hs.link.hs.front'),[inner[10],[-1008,-385]])
  assert.deepEqual(lane('693294867.0'),[outer.at(-11),[-984.87,-391.45],[-979.5,-397.27]])
  const span=fit.spec.contact.find(c=>c.retract)!
  assert.equal(span.page,'surface.building.-32.-13')
  const p=fit.physical(span.page)!
  assert.equal(p.length,span.faces*9)
  assert.ok(Math.max(...p.filter((_,i)=>i%3===0))<-1023.5)
  const ramps=fit.frontages.filter(a=>a.spec.id==='hscross')
  assert.equal(ramps.length,1)
  const [ramp]=ramps
  const buf=new DataView(ramp.data.buffer,ramp.data.byteOffset,ramp.data.length)
  assert.equal(ramp.spec.contacts,1392)
  assert.equal(ramp.spec.faces,1604)
  // The old shelter aisle must continue onto the retained apron.
  assert.ok(s.levels(-1024,-399.8).some(q=>q.id.startsWith('surface.sitefit-hscross-floor.')&&
    Math.abs(q.y-6.4703)<.001))
  for(let i=0;i<ramp.spec.faces;i++){
    const point=ramp.spec.origin.map((v,j)=>v+
      [0,1,2].reduce((sum,k)=>sum+buf.getInt16(22*i+6*k+2*j,true),0)*.002/3)
    const [x,y,z]=point
    if(ramp.data[22*i+21]===94)continue // vertical skirt
    const levels=s.levels(x,z)
    assert.ok(levels.some(q=>q.id.startsWith('surface.sitefit-hscross-floor.')&&Math.abs(q.y-y)<.012),
      JSON.stringify({i,point,levels}))
  }
})

test('junction / lake: a continuous centreline avoids the stair and only replaces verified asphalt',()=>{
  const line=lane('613986273.0')
  assert.ok(line.length>=32)
  let worst=0
  for(let i=1;i<line.length;i++){
    const [x,z]=line[i-1],[u,v]=line[i],len=Math.hypot(u-x,v-z)
    assert.ok(len>.1)
    const grade=Math.abs((s.roadHeight(x,z)-s.roadHeight(u,v))/len)
    worst=Math.max(grade,worst)
    assert.equal(s.isWet(x,z),false)
  }
  assert.ok(worst<.32,String(worst))
  const lake=roadParcels.find(r=>r.id==='lake')!
  const overlay=roadSurfaces(atlas,false)
  // The new embankment owns the grass and upper lane. Only the stone
  // landing at the bottom remains from the original overlay.
  assert.ok(line.some(([x,z])=>x===-1108.11&&z===-407.02))
  // Seven of the old twelve panels now belong to the quay cut. They
  // remain traceable at their original addresses but cannot repaint it.
  const patch=fit.spec.display.find(p=>p.page==='181bf4c80ada1e4e'&&p.chunk===8)!
  const omitted=new Set(patch.omit!.flatMap(([i,n])=>Array.from({length:n},(_,j)=>i+j)))
  const covered=[141,212,214,215,216,1785,1790]
  assert(covered.every(i=>omitted.has(i)))
  assert.deepEqual(lake.chunks.flatMap(c=>c.paving!),[1787,25,26,192,193])
  assert.equal(lake.chunks.flatMap(c=>c.paving!).length+covered.length,12)
  const stale=roadSurfaces({...atlas,layers:atlas.layers!.filter(f=>f.path!=='campus/sitefit.bin.gz')},false)
  for(const {page,chunk,frame,panels,paving} of lake.chunks){
    assert.deepEqual(panels!.map(p=>p[0]),paving)
    const f:[number,number,number,number,number,number]=[frame[0],frame[1],frame[2],frame[3],frame[4],0]
    const p=new Int16Array(f[0]*9),ink=new Uint8Array(f[0]*12)
    for(const [id,...r] of panels!){
      p.set(r.slice(0,9),id*9)
      for(let i=0;i<3;i++)ink.set(r.slice(9,13),id*12+4*i)
    }
    assert.equal(stale.fit(page,chunk,f,p,ink),undefined)
    p[9*paving![0]]++
    assert.throws(()=>overlay.fit(page,chunk,f,p,ink),/Stale road vertex/)
    p[9*paving![0]]--
    const result=overlay.fit(page,chunk,f,p,ink)!
    assert.equal(result.extra,0)
    for(const id of paving!)assert.notEqual(result.ink[id*12+3],5)
  }
  const copy=structuredClone(lake)
  const b=copy.chunks.find(c=>'paving' in c&&c.paving?.length)!
  const panel=b.panels!.find(r=>r[0]===b.paving![0])!
  assert.equal(panel[13],5)
  panel[13]=4
  assert.throws(()=>new RoadOverlay(lake.geometry,copy),/retired road/)
})

test('junction / reject drift in a wall, centreline or permission bit before replacing any path',()=>{
  const toll=fit.spec.costs![0]
  for(const [k,a,b]of fit.spec.costs!){
    assert.equal(roads.cost[k],b)
    assert.equal(a&192,b&192)
    assert.ok(a&63)
  }
  const base:SiteFitSpec={schema:1,grid:[],roots:[],display:[],contact:[],roadbed:fit.spec.roadbed}
  const wrap=(spec:Partial<SiteFitSpec>)=>new SiteFit({...base,...spec},atlas.pages,fit.spec.roadbed,fit.file)
  const r=fit.spec.lanes![0]
  assert.throws(()=>wrap({lanes:[r],costs:[]}).mount(s),/conflicting/)
  const after=r.after,change={...r,before:after,after:r.before}
  assert.throws(()=>wrap({lanes:[change],costs:[[toll[0],toll[2],toll[2]^128]]}).mount(s),/conflicting/)
  assert.deepEqual(lane(r.id),after)
  const c=structuredClone(fit.spec.contact.find(row=>row.retract)!)
  // The unmodified beam, including its original ten faces, is the required input.
  const src=fit.physical(c.page)!
  for(let j=0;j<src.length;j+=3)for(const [x,z,,,u,v]of c.retract!){
    if(Math.round(src[j]*100)===u&&Math.round(src[j+2]*100)===v){src[j]=x/100;src[j+2]=z/100;break}
  }
  const mock=Object.create(s) as SurfaceData
  mock.triangles=()=>src
  wrap({contact:[c]}).mount(mock)
  c.retract![0][5]+=18
  assert.throws(()=>wrap({contact:[c]}).mount(mock),/conflicting/)
})

test('junction / keep the group and all surveyed tree identities while opening the service road',()=>{
  const spec=fit.frontages.find(a=>a.spec.id===service.id)!.spec
  const moved=spec.transplants!
  assert.deepEqual(moved.map(r=>r[0]),service.trees)
  assert.deepEqual(spec.hosts,[service.host])
  assert.ok(spec.clumps>100)
  for(const [index,x,,z,u,h,v] of moved){
    const id='ground.tree.'+Math.round(x/10)+'.'+Math.round(z/10)
    const location='ground.tree.'+Math.round(u/10)+'.'+Math.round(v/10)
    assert.notEqual(location,id)
    for(const alias of [id,location]){
      const q=mapGround(def,{schema:1,id:alias})
      assert.ok(q.available&&q.total===1)
      const t=q.items[0]
      assert.equal(t.id,id)
      assert.equal((t.source as {row:number}).row,index)
      assert.deepEqual(t.p?.map(x=>Math.round(100*x)),[u,h,v])
      const tile=s.forest.get(s.cell(u/100,v/100))!
      assert.equal(tile[t.collision!.firstFace!/16],6*index)
    }
  }
  const points=lane(service.way)
  assert.deepEqual(points[0],service.before[0])
  assert.deepEqual(points.at(-1),service.before.at(-1))
  for(const [x,z] of points){
    assert.equal(s.isWet(x,z),false)
    for(const [,,,,u,,v]of moved)assert.ok(Math.hypot(x-u/100,z-v/100)>service.width*.5)
  }
})

test('junction / all materials share source ownership and continuous corners across 0.5, 1 and 2 mm sectors',()=>{
  const parcel=roadParcels.find(p=>p.id===service.id)!
  const edges=new Map<string,Set<number>>()
  let n=0
  for(const row of parcel.chunks){
    const [,x,y,z,q]=row.frame
    const coats=new Map(row.coats!.map(r=>[r[0],r.slice(1)]))
    for(const [face,...data]of row.panels!){
      const slots=coats.get(face)!
      assert.equal(slots.length,(data.length-13)/9)
      for(let i=13,k=0;i<data.length;i+=9,k++){
        const p=data.slice(i,i+9).map((v,j)=>Math.round(2000*([x,y,z][j%3]+v*q)))
        // All generated triangles retain the original winding, none are padding.
        const up=(p[3]-p[0])*(p[8]-p[2])-(p[6]-p[0])*(p[5]-p[2])
        const old=(data[3]-data[0])*(data[8]-data[2])-(data[6]-data[0])*(data[5]-data[2])
        assert.ok(up*old>0)
        if(slots[k]!==1)continue
        n++
        for(let j=0;j<9;j+=3){
          const id=p[j]+'/'+p[j+2]
          if(!edges.has(id))edges.set(id,new Set())
          edges.get(id)!.add(p[j+1])
        }
      }
    }
  }
  assert.ok(n>170)
  for(const [id,h]of edges)assert.equal(h.size,1,id)
  const bad=structuredClone(parcel)
  bad.chunks[0].coats![0][1]=32
  assert.throws(()=>new RoadOverlay(parcel.geometry,bad),/assignments/)
})

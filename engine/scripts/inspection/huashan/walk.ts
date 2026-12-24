// SPDX-License-Identifier: MIT
// node --import tsx scripts/inspection/huashan/walk.ts
// Exercise the installed campus, including paths already present in the
// original navigation file. There is no preview runtime or external server.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {XZ} from '../../../src/content/roads'
import type {Vec} from '../../../src/content/schema'
import {look,plane} from '../../../src/kernel/math'
import {ready} from '../../../src/kernel/physics'
import {World} from '../../../src/kernel/world'
import {driver} from '../../qa/path-driver'
import {parcelWalk,walkSurface} from '../hs48/walkSurface'
import index from '../../../content/authoring/huashan/index.json'

const north:XZ=[-1228.5,-374.82],south:XZ=[-1217.6,-330.62]
const ground=(w:World)=>([x,z]:XZ):Vec=>[x,w.physics.stream!.data.height(x,z),z]
function place(w:World,p:Vec,yaw=0){
  if(w.run({type:'visit',p,yaw}).some(e=>e.type==='command.rejected'))return false
  w.advance(5)
  return true
}

function clear(w:World,key:string,a:Vec,b:Vec,live=true){
  for(const [p,q] of [[a,b],[b,a]]){
    const r=w.space.trace(p,q,'walk')
    if(r.status!=='clear'||live&&r.evidence!=='live')
      throw Error(JSON.stringify({key,p,q,result:r}))
  }
  return 2
}

export function entrances(w:World){
  // Rebuild the centre line from the remaining, physically mounted treads.
  // A single doorway can cross a contact tile seam.
  const s=w.physics.stream!.data,point=ground(w)
  const dorms=['hsporch','hsbank','hslake','hslane','hscourts','hsyard','hsnorth','hssouth']
  const parcels=new Set(index.sites.filter(r=>dorms.includes(r.asset)).flatMap(r=>r.parcels))
  const stairs=new Map<string,Map<number,Map<string,XZ>>>()
  for(const row of new Set([...s.pages.values()].flat())){
    const key=row.kind,m=key.match(/^architecture-entry-\d+-(\d+)$/)
    if(!m||!parcels.has(+m[1]))continue
    const tri=s.triangles(row)
    if(!tri.length)continue
    if(!stairs.has(key))stairs.set(key,new Map())
    const heights=stairs.get(key)!
    for(let i=0;i<tri.length;i+=9){
      const y=Math.round(tri[i+1]*100)/100
      if(!heights.has(y))heights.set(y,new Map())
      for(let j=i;j<i+9;j+=3){
        const x=Math.round(tri[j]*100)/100,z=Math.round(tri[j+2]*100)/100
        heights.get(y)!.set(x+','+z,[x,z])
      }
    }
  }
  const approaches=s.roads!.meta.roads.filter(r=>/^hs\.(link|path|walk)\.d/.test(r[0]))
  let treads=0,links=0,adjacent=0
  for(const [key,levels] of stairs){
    const path:Vec[]=[]
    for(const [y,p]of [...levels].sort(([a],[b])=>a-b)){
      if(path.length&&y-path.at(-1)![1]<.02)continue // one landing, two adjoining panels
      const pts=[...p.values()]
      const avg=(k:number)=>Math.round(pts.reduce((sum,a)=>sum+a[k],0)/pts.length*1e4)/1e4
      path.push([avg(0),y,avg(1)])
    }
    const a=path[0],b=path.at(-1)!
    assert([2.15,1.45,1.1,2.95,4.6].some(range=>{
      const d=range/Math.max(.01,plane(a,b))
      return place(w,point([a[0]+(a[0]-b[0])*d,a[2]+(a[2]-b[2])*d]))
    }),key)
    for(const tread of path){
      const hit=w.physics.support(tread,.28,.34,['player'])
      assert(hit&&Math.abs(hit.y-tread[1])<.035,key+' unsupported at '+tread)
      treads++
    }
    for(let j=1;j<path.length;j++)adjacent+=clear(w,key,path[j-1],path[j])
    for(const [name,,,,line]of approaches){
      const x=point(line.at(-1)!)
      if(plane(a,x)<1.55)links+=clear(w,name,x,a)
    }
  }
  return {entrances:stairs.size,treads,adjacent,links}
}

function roads(w:World){
  const point=ground(w)
  const ids=new Set(index.ways.map(n=>n+'.0'))
  const ways=w.physics.stream!.data.roads!.meta.roads.filter(r=>ids.has(r[0])||r[0].startsWith('hs.'))
  const route=(key:string,a:XZ,b:XZ)=>{
    const q=point(b),r=w.space.route({point:q},'walk',point(a))
    assert(r.reachable&&r.points.length>=2&&plane(r.points.at(-1)!,q)<1.25,key)
    return r.distance
  }
  // The restaurant endpoint is on the deck above the terrain grid.
  const west:Vec=[-1105.9518,2.133,-437.9438],d15:Vec=[-1069.6903,3.64,-455.565]
  for(const [from,to] of [[west,d15],[d15,west]]){
    const r=w.space.route({point:to},'walk',from)
    assert(r.reachable&&r.distance<50,'Xiyuan ↔ 15')
  }
  const scan=(key:string,line:XZ[],live=false)=>{
    // Use the installed contact above the terrain at the bridge and steps.
    const sample=(xz:XZ)=>{
      const at=point(xz)
      if(/^61398624[123]\.0$/.test(key)){
        const deck=w.physics.stream!.data.levels(...xz).find(v=>v.id.startsWith('surface.hsreal-bridge-deck.'))
        if(deck)at[1]=deck.y
      }
      if(parcelWalk(key)||key==='hs.walk.d10-11.court'||key==='hs.link.d10-11.2'){
        return walkSurface(w.physics.stream!.data,...xz)
      }
      if(key==='693294867.0'){
        const steps=w.physics.stream!.data.levels(...xz).filter(v=>v.id.startsWith('surface.hsreal-east-steps.'))
        if(steps.length)at[1]=Math.max(...steps.map(v=>v.y))
      }
      return at
    }
    let total=0
    if(live){
      const start=sample(line[0])
      if(/^61398624[123]\.0$/.test(key))start[1]+=.05
      assert(place(w,start),key+' '+start)
    }
    for(let i=1;i<line.length;i++){
      const a=line[i-1],dx=line[i][0]-a[0],dz=line[i][1]-a[1]
      const n=Math.ceil((live?4:2)*Math.hypot(dx,dz))
      let p=sample(a)
      for(let j=1;j<=n;j++){
        const q=sample([a[0]+dx*j/n,a[1]+dz*j/n])
        const requireContact=live||key==='hs.link.d10-11.2'||key==='693294867.0'||key.startsWith('hs.walk.')||process.argv.includes('--live')
        if(requireContact){
          const stream=w.physics.stream!
          for(const v of [p,q]){
            const tile=stream.data.shape.tile
            if(!stream.active.has('surface.ground.'+Math.floor(v[0]/tile)+'.'+Math.floor(v[2]/tile)))w.physics.refresh(v)
          }
        }
        total+=clear(w,key,p,q,requireContact)
        p=q
      }
    }
    return total
  }
  let surveyed=0,live=0
  for(const [index,[key,,,,line]]of ways.entries()){
    const a=line[0],end=line.at(-1)!
    const b=line.length>2&&plane(point(a),point(end))<4?line[Math.floor(line.length/2)]:end
    // The low endpoint is on 10 cm paving, not on the grid under it.
    if(key==='hs.link.d10-11.2'||parcelWalk(key)){
      const [p,q]=[a,b].map(v=>walkSurface(w.physics.stream!.data,...v))
      for(const [from,to]of [[p,q],[q,p]]){
        const plan=w.space.route({point:to},'walk',from)
        assert(plan.reachable&&plan.points.length>=2&&plane(plan.points.at(-1)!,to)<1.25,key)
      }
    }else{route(key,a,b);route(key,b,a)}
    surveyed+=scan(key,line)
    if(process.argv.includes('--progress')&&index%20===0)console.log(key,surveyed)
  }
  const spans:XZ[][]=[
    [[-1339.84,-230],[-1319.72,-230.76]],
    [[-1091.06,-284.43],[-1078.39,-279.73],[-1074.99,-287.56],[-1064.83,-291.52]],
    [[-1408,-129.92],[-1399,-130.53],[-1385,-130.53]],
    [[-1306.746,-279.596],[-1304.53,-276.7]],
    ...ways.filter(([key])=>/^hs\.path\.(chem-entry|agro-entry|quadrangle.*)$/.test(key)).map(r=>r[4])
  ]
  for(const [i,line]of spans.entries())live+=scan('local.'+i,line,true)
  assert.equal(ways.length,200)
  // Includes both new walks, six realignments and all three lake ways.
  assert.equal(ways.reduce((n,r)=>n+r[4].length-1,0),932)
  assert.equal(surveyed,50342)
  assert.equal(live,1670)
  // Also test both sides of the bridge centre line in loaded tiles.
  const lake=ways.filter(([id])=>/^61398624[123]\.0$/.test(id))
  assert.equal(lake.length,3)
  let deck=0
  for(const [key,,,,line]of lake){
    deck+=scan(key,line,true)
    for(const side of [-.8,-.5,.5,.8]){
      const path:XZ[]=line.map(([x,z])=>[x+.9665*side,z-.2567*side])
      deck+=scan(key,path,true)
    }
  }
  assert.equal(deck,5*2*(25+125+34))
  const bridge=[route('lake',north,south),route('lake',south,north)]
  assert(bridge.every(d=>d>44&&d<48))
  return {roads:ways.length,surveyed,live,deck,bridge}
}

export function walk(w:World,full=false){
  const point=ground(w)
  const courses:[Vec,Vec][]=[
    [[-1309.0312,-4.4294,-273.5378],[-1314.0712,-1.84,-268.6973]],
    [[-1300.1256,-4.2472,-279.664],[-1294.3494,-1.84,-283.0058]],
    [[-1315.0898,.29,7.805],[-1308.85,-.9,7.665]],
    [[-1308.85,-.9,7.665],[-1308.98,-1.95,2.035]],
    [[-1344.1162,.29,-35.4373],[-1344.125,1.25,-31.815]],
    [[-1392.45,-1.72,-130.46],[-1392.40,-.25,-126.57]],
    [[-1167.8816,-.69,-54.5497],[-1175.8594,1.95,-53.9546]],
    ...[-1,0,1].map(side=>[
      [-1129.89+side*.16,-.69,-58.50+side*2.14],[-1121.83+side*.16,2.28,-59.10+side*2.14]
    ] as [Vec,Vec]),[point(north),point(south)],
    // Cross the new paved thresholds in both directions, stopping before
    // the existing doors or steps. Follow the last tread around the corner.
    [[-1041.1,.77,-176.15],[-1040.58,.82,-173.32]],
    [[-879.3,5.55,-370.02],[-878.64,5.40,-366.04]],
    [[-1029.31,.365,-117.06],[-1029.14,.285,-115.4]],
    [[-1366.1,-3.47,65.8],[-1366.12,-3.53,66.46]],
    [[-1366.06,-3.55,66.40],[-1368.55,-3.55,66.44]],
    [[-1368.55,-3.55,66.44],[-1368.5,-3.67,68.06]]
  ]
  let ticks=0,passes=0
  for(const [k,[a,b]]of courses.entries()){
    if(!full&&![6,8,10].includes(k))continue
    for(const [from,to] of [[a,b],[b,a]]){
      const p:Vec=[from[0],from[1]+.018,from[2]],key=k+': '+from+' → '+to
      assert(place(w,p,look(p,to)),key)
      driver(w,'',(cmd,n)=>{
        w.request(cmd,'agent')
        for(let i=0;i<n;i++){
          for(const e of w.step())assert(!['actor.travelled','actor.recovered','command.rejected'].includes(e.type),key)
          assert(w.actor.grounded,key)
          ticks++
        }
      }).walk([from,to])
      assert(plane(to,w.actor.p)<.136&&Math.abs(to[1]-w.actor.p[1])<.055,key)
      passes++
    }
  }
  return {passes,ticks}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'),true)
  try{
    console.log(roads(w))
    const result=entrances(w)
    assert.deepEqual(result,{entrances:46,treads:210,adjacent:328,links:92})
    console.log(result,walk(w,true))
  }finally{w.dispose()}
}

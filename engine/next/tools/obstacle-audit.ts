// SPDX-License-Identifier: MIT
// From engine/: npm run prepare:movement
// OUTPUT=local/v15 node --import tsx next/tools/obstacle-audit.ts [--jump]
// BASELINE=<previous JSON> prints changes at matching lips. A refusal
// is a measurement. A selected route that fails in motion is an error.
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Euler,Quaternion,Vector3} from 'three'
import {createHash} from 'node:crypto'
import R from '@dimforge/rapier3d-compat'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {surfaceFor} from '../../src/content/surface'
import {Ground,off,dist,rot,type Box,type P} from '../src/ground'
import {detect,stepTraverse} from '../src/traversal'
import {Person,Game} from '../src/sim'
const output=process.env.OUTPUT||'local/v15',jump=process.argv.includes('--jump')
const sha=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex')
const fingerprint=(path:string)=>sha(readFileSync(path))
const source=fingerprint('next/src/traversal.ts')
const physics=['ground','parkour','sim'].map(name=>fingerprint('next/src/'+name+'.ts'))
await R.init()
const def=compile(loadSources('campus'),'campus')
const boxes:Box[]=[]
for(const e of def.entities){
 const b=e.body
 if(b?.mode==='fixed'&&b.shape==='box')boxes.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
}
const data=surfaceFor(def)!
const deck=JSON.parse(readFileSync('local/v15/web/apron.json','utf8'))
const trim='local/v15/web/clearance.json'
const g=new Ground(data,boxes,deck,false,JSON.parse(readFileSync(trim,'utf8')))

type Sample={tag:string,id:string,lip:P,yaw:number}
const byTag:Record<string,Sample[]>={}
let seed=7225243
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const seen=new Set<string>()
function add(o:Sample){
 const k=[Math.round(o.lip.x*3),Math.round(o.lip.z*3),Math.round(o.lip.y*3),Math.round(Math.sin(o.yaw)*2),Math.round(Math.cos(o.yaw)*2)].join()
 if(seen.has(k))return
 seen.add(k)
 ;(byTag[o.tag]??=[]).push(o)
}
// Fixed entities and upper edges of the assembled contact mesh. Preserve
// the selection independent of detect() to expose lost as well as new routes.
const entries=[
 ['plazaBench',/^grounds\.bench/],['arenaBench',/^arena\.(main-bench|foyer-seat|sideline)/],['planter',/^grounds\.basin/],
 ['arenaStep',/^grounds\.(east|west)-(step|rail)/],['otherArena',/^(arena|grounds)\./],['street',/^street\./],
 ['terraceSeat',/^garden\.seat/],['bleacher',/^district\.(weststand|liuyi|eastpool)/],['picnic',/^xy\.picnic/],
 ['campusStep',/^(ts[0-9]+\.(patio|step)|dorm[0-9]+\.step)/],['eastBuilding',/^east\./],['otherFixed',/./]
] as const
for(const [id,x,y,z,w,h,d,a] of g.solids){
 if(h>2.9||Math.max(w,d)<.4)continue
 const tag=entries.find(([,r])=>r.test(id))![0]
 const rot=new Quaternion().setFromEuler(Array.isArray(a)?new Euler(...a):new Euler(0,a,0))
 const up=new Vector3(0,1,0).applyQuaternion(rot)
 if(up.y<.88)continue
 for(const side of [-1,1])for(const xFace of [false,true]){
  const width=xFace?d:w
  if(width<.35)continue
  const delta=new Vector3(xFace?side:0,0,xFace?0:side).applyQuaternion(rot)
  const yaw=Math.atan2(-delta.x,-delta.z)
  for(const bias of width>7?[-.32,0,.32]:[0]){
   const a=new Vector3(xFace?side*w/2:bias*w,h/2,xFace?bias*d:side*d/2).applyQuaternion(rot)
   add({id,tag,yaw,lip:{x:x+a.x,y:y+a.y,z:z+a.z}})
  }
 }
}
const pageTypes=[
 ['stoneFence',/^hsreal-(east-rail|barrier|wall|bridge-rail)/],
 ['step',/^(hsreal-(east-)?steps|exteriors-house14-steps|tianhe-steps|districts-huarui-steps)/],
 ['garden',/^garden-(curbs|porch|ridge|flight|terrace|return)/],
 ['hardEdge',/^architecture-(guard|edge)-14921017/],
 ['quay',/^quay$/],['wall',/^wall-walls$/],['built',/^wall-(built|urban|fine|streets|site)/],
 ['grade',/^wall-ground$/],['concrete',/^hsreal-rim/],['otherEdge',/^architecture-guard/]
] as const
const pages=Array.from(new Set(Array.from(data.pages.values()).flat()))
for(const page of pages){
 const group=pageTypes.find(([,r])=>r.test(page.kind))
 if(!group)continue
 const xyz=data.triangles(page)
 for(let i=0;i<xyz.length;i+=9){
  const ax=xyz[i],ay=xyz[i+1],az=xyz[i+2],bx=xyz[i+3],by=xyz[i+4],bz=xyz[i+5],cx=xyz[i+6],cy=xyz[i+7],cz=xyz[i+8]
  const xx=(by-ay)*(cz-az)-(bz-az)*(cy-ay),yy=(bz-az)*(cx-ax)-(bx-ax)*(cz-az),zz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
  const den=Math.hypot(xx,yy,zz)
  if(!den||Math.abs(yy/den)>.6)continue
  const top=Math.max(ay,by,cy),bottom=Math.min(ay,by,cy)
  if(top-bottom<.027||top-bottom>3.4)continue
  for(let j=0;j<3;j++){
   const f=i+3*j,t=i+3*((j+1)%3)
   const width=Math.hypot(xyz[f]-xyz[t],xyz[f+2]-xyz[t+2])
   if(width<.44||top-Math.min(xyz[f+1],xyz[t+1])>Math.min(width*.18,.24))continue
   const lip={x:(xyz[f]+xyz[t])/2,y:(xyz[f+1]+xyz[t+1])/2,z:(xyz[f+2]+xyz[t+2])/2}
   // Try the two exposed sides, independent of source triangle winding.
   for(const sign of [1,-1])add({id:page.key,tag:group[0],yaw:Math.atan2(xx*sign,zz*sign),lip})
  }
 }
}
const cap:Record<string,number>={bleacher:430,wall:1000,grade:600,built:600,concrete:420,stoneFence:500,quay:320}
const candidates:Sample[]=[]
for(const [tag,pool] of Object.entries(byTag)){
 for(let i=pool.length-1;i>0;i--){
  const j=Math.floor(random()*(i+1))
  ;[pool[i],pool[j]]=[pool[j],pool[i]]
 }
 candidates.push(...pool.slice(0,cap[tag]??220))
}

const variants=['front','touch','left52','right52','standing','touchRight52']
const groups:Record<string,Sample[]>={}
for(const o of candidates)(groups[Math.floor(o.lip.x/28)*10000+Math.floor(o.lip.z/28)]??=[]).push(o)
const metric=()=>({count:0,detected:variants.map(()=>0),done:variants.map(()=>0)})
const byType:Record<string,ReturnType<typeof metric>>={},total=metric()
const rows:Record<string,{tag:string,start:number[],touch:number[],yaw:number,rise:number,detected:string,done:string}>={}
const failures:{id:string,view:string,reason:string,end:number[],floorGap:number}[]=[]
const key=(s:Sample)=>[s.id,...[s.lip.x,s.lip.y,s.lip.z,s.yaw].map(v=>v.toFixed(4))].join('/')
const xyz=(p:P)=>[p.x,p.y,p.z].map(v=>+v.toFixed(5))
const down={x:0,y:-1,z:0},tip=new R.Capsule(1.04,.018)
function ground(p:P,above:number,d:number){
 const hit=g.world.castRayAndGetNormal(new R.Ray({...p,y:p.y+above},down),d,true)
 return hit&&hit.normal.y>=.85&&hit.timeOfImpact>.0001?p.y+above-hit.timeOfImpact:-Infinity
}
function supported(p:P,yaw:number){
 return g.safe(p,1.58)&&[[0,0],[.116,.122],[-.116,.122],[.116,-.112],[-.116,-.112]].every(([x,z])=>
   Math.abs(ground({...off(p,yaw,x,z),y:p.y},.125,.25)-p.y)<=.078)
}
// Game.refresh preloads the spawn tiles. Keep their insertion order out of
// this survey so both request modes sample exactly the same colliders.
const game=jump?new Game(new Ground(data,[],[],false),undefined,undefined,false):undefined
if(game){game.g.world.free();game.g=g}
let airborne=0,landed=0
// Test a stable approach 48 cm out and the stop produced by Ground.slide.
// Reject buried/occluded geometry before asking the traversal detector.
function trial(o:Sample){
 const {lip,yaw}=o
 const p={...off(lip,yaw,0,-.48),y:lip.y}
 p.y=ground(p,.046,2.45)
 const rise=lip.y-p.y
 if(rise<.235||rise>2.35||!supported(p,yaw))return
 const direction={x:Math.sin(yaw),y:0,z:Math.cos(yaw)}
 const edge=g.world.castShape({...p,y:p.y+1.266},rot(0),direction,tip,.001,.8,false)
 if(!edge||g.names.get(edge.collider.handle)!==o.id||Math.abs(edge.time_of_impact-.461)>.16)return
 const tight={...p}
 g.slide(tight,.6*direction.x,.6*direction.z,1.57,true)
 const close=ground(tight,.292,.57)
 if(Math.abs(close-p.y)<.22)tight.y=close
 if(dist(tight,lip)>=.45||dist(p,tight)>=.47)return

 const id=key(o),tag=o.tag,stats=byType[tag]??=metric()
 if(id in rows)throw Error('Duplicate sample '+id)
 stats.count++;total.count++
 let detected='',done=''
 const angles=[yaw,yaw,yaw-.9,yaw+.9,yaw,yaw+.9]
 for(const [i,angle] of angles.entries()){
  const moving=i!==4,start=i===1||i===5?tight:p
  const a=new Person(0,start.x,start.z,angle)
  a.y=start.y;a.last=a.point()
  if(moving){a.intent.vx=1.49*Math.sin(angle);a.intent.vz=1.49*Math.cos(angle)}
  const route=jump?detect(g,a,moving,'jump'):detect(g,a,moving)
  if(!route){detected+='-';done+='-';continue}
  const code=route.kind[0]
  detected+=code;stats.detected[i]++;total.detected[i]++
  a.climb=route;a.vault=.001
  let state:string='active'
  for(let j=0;j<=2*route.ticks+16&&a.climb;j++)state=stepTraverse(g,a,false,route.phase==='hang',moving)
  const flight=state==='airborne'
  if(game&&flight){
    airborne++;game.p=a;game.events=[];game.tick=0
    for(let j=0;j<150&&!a.grounded;j++){game.tick++;game.walk(a,a.intent)}
    if(a.grounded&&!game.events.some(e=>e.name==='support.recover'))state='done'
  }
  const gap=ground(a,.125,.25)-a.y
  const along=(a.x-route.from.x)*Math.sin(route.angle)+(a.z-route.from.z)*Math.cos(route.angle)
  if(state==='done'&&!a.climb&&a.grounded&&along>=route.length-.01&&Math.abs(gap)<.078&&g.safe(a,1.58)){
    if(flight)landed++
    done+=flight?'a':code;stats.done[i]++;total.done[i]++
  }else{
    done+='!'
    failures.push({id,view:variants[i],reason:state==='done'?'invalid landing':state,end:xyz(a),floorGap:gap})
  }
 }
 rows[id]={tag,start:xyz(p),touch:xyz(tight),yaw:+yaw.toFixed(6),rise:+rise.toFixed(4),detected,done}
}
try{
 for(const group of Object.values(groups)){
   g.focus(group.map(o=>o.lip))
   for(const o of group)trial(o)
 }
}finally{g.world.free()}

const report={mode:jump?'jump':'normal',variants,codes:{m:'mount',v:'vault',l:'ledge',a:'airborne landing','-':'none','!':'incomplete'},
  source,physics,clearance:fingerprint(trim),atlas:fingerprint('content/campus/atlas.json'),apron:fingerprint('local/v15/web/apron.json'),fixed:sha(JSON.stringify(boxes)),
  boxes:boxes.length,candidates:candidates.length,total,airborne,landed,byType,failures,rows}
const body=JSON.stringify(report,null,1)+'\n'
const file=join(output,'obstacle-audit-'+report.mode+'-'+sha(body).slice(0,12)+'.json')
mkdirSync(output,{recursive:true})
if(!existsSync(file))writeFileSync(file,body,{flag:'wx'})
console.log(file,total,{airborne,landed,incomplete:failures.length})
if(process.env.BASELINE){
 const before=JSON.parse(readFileSync(process.env.BASELINE,'utf8'))
 const old:Record<string,string>={}
 if(before.rows)for(const k of Object.keys(before.rows))old[k]=before.rows[k].detected
 else for(const r of before.records)old[key(r.o)]=r.results.map((v:string)=>v[0]).join('')
 const shared=Object.keys(old).filter(k=>k in rows)
 const changes=(previous:boolean)=>variants.map((_,i)=>shared.filter(k=>
    (old[k][i]!=='-')===previous&&(rows[k].detected[i]!=='-')!==previous).length)
 console.log('matched',shared.length,'gained',changes(false),'lost',changes(true))
}
if(failures.length||!total.count)process.exitCode=1

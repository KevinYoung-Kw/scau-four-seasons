// SPDX-License-Identifier: MIT
// Renderer-free fleet regression, using the same fixed time step as /track/.
// node tools/gamekit/impact_sweep.mjs path/to/track [cases.json] [--standard]
// Writes JSON only to stdout. GLB-specific bindings are not instantiated.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {cars,dt,impacts,registerFleet} from '../../engine/src/physics/track/vehicle.mjs'
import {installTrolley,trolleyIds} from '../../engine/src/physics/track/sled.mjs'
import {incoming} from '../../engine/src/physics/track/mass.mjs'
import {trial,approach} from '../../engine/src/physics/track/trial.mjs'
import {wheelShapes} from '../../engine/src/physics/track/contact.mjs'
import {SectionHistory} from '../../engine/src/physics/track/signal.mjs'
import {useTruss} from '../../engine/src/physics/track/truss.mjs'

const args=process.argv.slice(2)
const [folder,input,...extra]=args.filter(x=>x!=='--standard')
if(!folder||extra.length)throw Error('用法: node tools/gamekit/impact_sweep.mjs 试车场目录 [工况.json] [--standard]')
const json=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const meta=json(join(folder,'models.json'))
const wasm=!!meta.truss&&!args.includes('--standard')
if(wasm)useTruss(new WebAssembly.Module(readFileSync(join(folder,'space.wasm'))))
const plan=input?json(input):null
const extraFleet=plan?.vehicles??[]
if(!Array.isArray(extraFleet))throw Error('vehicles 必须是数组')
const fleet=registerFleet([...(meta.vehicles||[]),...extraFleet])
const ids=['formula',...(meta.su7?['su7']:[]),...fleet.map(p=>p.id)]
installTrolley(cars)
const samples=120
const defaults=()=>ids.flatMap(car=>{
  const p=cars[car]
  const kmh=p.single||p.kind==='cart'?45:p.kind==='heavy'||p.kind==='trike'?64:car==='formula'?110:80
  return [{mode:'offset',overlap:.5},{mode:'full'},{mode:'angle'},{mode:'offset',overlap:.25}]
    .map(row=>({car,kmh,...row}))
})
const entries=input?Array.isArray(plan)?plan:plan?.cases:defaults()
if(!Array.isArray(entries)||!entries.length)throw Error('需要非空工况数组')

function run({car:id,target,mode=trolleyIds.includes(target)?'cross':target?'head':'offset',
  kmh,overlap,massKg,targetMassKg,wet=false,rider=false,gate=false,barrier='rigid'},index){
  const trolley=trolleyIds.includes(target)
  const deformable=barrier==='deformable'
  const lane=impacts.findIndex(row=>row[0]===mode)
  const usesOverlap=target?mode!=='cross':lane===0||lane===2
  const ratio=usesOverlap?overlap??.5:null
  if(!ids.includes(id)||typeof wet!=='boolean'||!Number.isFinite(kmh)||kmh<=0||
    (trolley?mode!=='cross':target!=null?!ids.includes(target)||!['rear','head','cross','opposed'].includes(mode):lane<0)||
    typeof rider!=='boolean'||rider&&!cars[id].rider||typeof gate!=='boolean'||gate&&(target||lane>2)||
    (deformable?target||lane!==0&&lane!==2:barrier!=='rigid')||
    (usesOverlap?!(Number.isFinite(ratio)&&ratio>=.01&&ratio<=1):overlap!=null))
    throw Error('工况 '+(index+1)+' 的车辆、速度、干湿、方向或重叠率无效')
  const {world,car,other}=trial(id,kmh,{lane,overlap:ratio,target,mode,rider,gate,deformable,wet,massKg,targetMassKg})
  const moving=trolley?other:car
  const all=other?[car,other]:[car]
  const history=all.map(()=>new SectionHistory())
  const config={car:id,target:target??null,kmh,mode,overlap:ratio,wet,gate,rider,
    barrier:target?null:barrier,massKg:car.p.mass,targetMassKg:other?.p.mass??null}
  let first=0,before=0,peakLoss=0,rearLift=0,incident,origin,normalNs=0
  for(let step=1;step<=Math.round(8/dt)+samples;step++){
    approach(car)
    const speed=moving.speed
    if(!first){
      incident=incoming(car,other)
      origin=all.map(c=>({x:c.x,s:c.s,yaw:c.yaw}))
    }
    if(world)for(const hit of world.step())normalNs+=hit.impulse
    else car.step()
    for(const c of all){
      if(!Number.isFinite(c.x+c.s+c.y+c.yaw+c.work+c.damage+c.speed+c.peakImpact))
        throw Error('非有限状态 '+id+' @ '+step)
    }
    if(!first){
      if(world?world.contacts.length:car.peakImpact>.2){first=step;before=speed}
      else if(step>=Math.round(8/dt))return {...config,contactStep:null}
      else continue
    }
    all.forEach((c,i)=>history[i].record(c.structure.frame.shell))
    if(car.p.single){
      const rear=wheelShapes(car,true)[1]
      rearLift=Math.max(rearLift,rear.y-rear.radius)
    }
    peakLoss=Math.max(peakLoss,speed-moving.speed)
    if(step-first+1===samples)break
  }
  return {...config,contactStep:first,approachKmh:3.6*before,incident,
    normalImpulseNs:world?normalNs:undefined,
    maxStepSpeedLossFraction:before>0?peakLoss/before:null,
    fixture:car.fixture&&{crushMm:car.fixture.peak*1000,workKJ:car.fixture.work*.001,
      stripsMm:car.fixture.cells.map(c=>c.stroke*1000)},
    rearLiftMm:car.p.single?1000*rearLift:undefined,
    bodies:all.map((c,i)=>({
      car:c.model,speedKmh:c.speed*3.6,massRemainingKg:c.p.mass,
      dxM:c.x-origin[i].x,dsM:c.s-origin[i].s,yawDeg:(c.yaw-origin[i].yaw)*180/Math.PI,
      vxKmh:(Math.cos(c.yaw)*c.u+Math.sin(c.yaw)*c.v)*3.6,
      vsKmh:(Math.cos(c.yaw)*c.v-Math.sin(c.yaw)*c.u)*3.6,
      normalPeakKmh:c.peakImpact*3.6,
      crushMm:c.damage*1000,workKJ:c.work*.001,framePeakMm:c.structure.frame.peak*1000,
      mountMm:Math.max(...c.wheels.map(w=>w.mount))*1000,
      sectionPeakMm:history[i].peaks,proxyFailures:c.failures.length,
      separatedWheels:c.wheels.filter(w=>w.free).map(w=>w.key),
      cargoReleased:c.joints.find(j=>j.spec.material==='cargo')?.failed,
      wingGroups:c.foil?[...c.foil.bonds.islands().values()]:undefined
    }))}
}
const report={solver:wasm?'truss':'standard',stepSeconds:dt,contactSamples:samples,results:entries.map(run)}
const output=JSON.stringify(report,(key,value)=>{
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('非有限读数 '+key)
  return value
},2)
console.log(output)

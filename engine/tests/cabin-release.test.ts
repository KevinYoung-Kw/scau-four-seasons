// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import type {Entity,Pack,Vec} from '../src/content/schema'
import {plane} from '../src/kernel/math'
import {HZ} from '../src/kernel/protocol'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {driver,witness} from '../scripts/qa/cabin-lane'

await ready()
const box=(id:string,p:Vec,size:Vec):Entity=>({id,name:id,p,body:{mode:'fixed',shape:'box',size}})
// A tight parking stop. The front can only roll straight between the
// guides, but the driver can still work the rack with a blocked bumper.
function parkingStop(){
  const data:Pack={schema:1,id:'lane',map:'lane',title:'parking stop',spawn:'lane.start',entities:[
    {id:'lane.start',name:'entry',p:[-1.5,.016,.42],anchor:{target:[0,1.2,0]}},
    {id:driver,name:'car',p:[0,.723,0],body:{shape:'box',mode:'kinematic',size:[1.9,1.4,4.8]},
      ride:{offset:[0,.72,0],wheelbase:3,wheelRadius:.35,maxSpeed:15,summon:true,parking:[],
        frontHub:[0,.35,-1.5],rearHub:[0,.35,1.5],seat:[-.4,.4,0],foot:[-.25,.27,-.51],
        grip:[-.23,.815,-.47],steeringPivot:[-.4,.815,-.47],steeringAxis:[0,0,1],
        cabin:{track:1.65,steps:[[.7,.27,0]],entry:[[-1.5,0,.42],[1.5,0,.42]],
          steeringRatio:12,eye:[-.4,1.2,-.13],headlights:[]}}},
    box('lane.floor',[0,-.25,0],[25,.5,25]),
    box('lane.wall',[0,1,-3],[4,2,.2]),
    box('lane.left',[-1.0506,1.2,-2],[.2,.4,1.8]),
    box('lane.right',[1.0506,1.2,-2],[.2,.4,1.8])
  ]}
  return new World(compile([{data,file:'lane.json'}],'lane'))
}

for(const side of [-1,1])test('parking stop / steer against the bumper and reverse on lock '+side,()=>{
  const w=parkingStop()
  try{
    w.advance(12)
    w.run({type:'use'},'player')
    w.advance(w.actor.transition!.duration+2)
    const v=w.state.vehicles[driver]
    function drive(forward:number,right:number){
      w.request({type:'move',forward,right},'player')
      for(let i=0;i<HZ;i++){
        w.step()
        assert.equal(w.actor.riding,driver)
        assert(!w.actor.transition&&!witness(w).collision)
      }
      if(right)assert(-right*v.steer>.5)
      return witness(w)
    }
    const stop=drive(1,0)
    assert(stop.speed===0&&Math.abs(stop.p[2]+.5)<.003,JSON.stringify(stop))
    drive(1,-side)
    drive(1,side)
    const parked=drive(0,-side),held=drive(0,side)
    assert(Math.abs(held.yaw)<.001&&held.metres-stop.metres<.003)
    assert(plane(parked.p,held.p)<.0001&&parked.yaw===held.yaw)
    const back=drive(-1,side)
    assert(back.speed<-1&&back.p[2]-held.p[2]>.6,JSON.stringify(back))
    assert(Math.abs(back.metres-held.metres-(back.p[2]-held.p[2]))<.002)
  }finally{w.dispose()}
})

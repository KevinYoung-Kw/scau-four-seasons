// SPDX-License-Identifier: MIT
import {launch} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const b=await launch(),p=await b.newPage({viewport:{width:1350,height:784}})
const out=process.env.OUTPUT||'local/v15/on-campus/travel/'
mkdirSync(out,{recursive:true})
const errors=[],hops=[]
p.on('pageerror',e=>errors.push(e.message))
try{
 await p.goto((process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')+'?movement=1&qa')
 await p.mouse.move(-2,-2)
 await p.waitForFunction(()=>!!window.wushan)
 await p.waitForTimeout(1100)
 for(const id of ['district.eastpool.entry','district.weststand.field','arena.point.plaza','east.south']){
   const t=await p.evaluate(id=>{
    const w=window.wushan,s=w.data().state
    w.command({type:'travel',id});return s.tick
   },id)
   await p.waitForFunction(t=>wushan.data().state.tick>t+80,t,{timeout:17000})
   await p.waitForTimeout(290)
   const spot=()=>p.evaluate(()=>{
     const real=wushan.data().state.actor.p,s=wushanNext.game(),q=s.p
     return {p:q.point(),ground:q.grounded,dy:q.y-s.g.floor(q.x,q.z,q.y+.12),recover:s.events.filter(e=>e.name==='support.recover'&&!e.who).length,diff:Math.hypot(q.x-real[0],q.y-real[1],q.z-real[2])}
   })
   const before=await spot()
   await p.keyboard.down('w');await p.waitForTimeout(860);await p.keyboard.up('w')
   await p.waitForTimeout(330)
   const after=await spot()
   await p.screenshot({path:out+id+'.jpg',quality:95})
   hops.push({id,before,after})
   console.log(id,JSON.stringify(hops.at(-1)))
 }
 assert.deepEqual(errors,[])
 assert.ok(hops.every(x=>x.after.diff<.01&&!x.after.recover&&x.before.ground&&Math.abs(x.before.dy)<.03))
}finally{writeFileSync(out+'travel.json',JSON.stringify({hops,errors},null,2));await b.close()}

// SPDX-License-Identifier: MIT
import {launch,open,dir} from '../browser.mjs'
import {writeFileSync,readFileSync,mkdirSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const out=dir+'fleet/'
mkdirSync(out,{recursive:true})
const models=JSON.parse(readFileSync('local/v15/game/fleet/index.json'))
const b=await launch()
try{
 const p=await open(b,'garage')
 await p.setViewportSize({width:864,height:540})
 await p.evaluate(()=>wushanNext.stop(true))
 const test=[]
 for(const m of models){
   if(process.argv.length>2&&!process.argv.includes(m.id))continue
   await p.keyboard.press('j')
   await p.locator('#list button').filter({hasText:m.name}).first().click()
   await p.mouse.move(-2,-2)
   await p.waitForFunction(()=>document.getElementById('fleet').hidden,null,{timeout:8500})
   await p.evaluate(()=>{wushanNext.advance(15)})
   const shot=async tag=>{
     const base64=await p.evaluate(tag=>{
       const w=wushanNext,s=w.game(),c=s.car,m=c.mount
       if(tag==='view'||tag==='mounted'||tag==='step'){
         const angle=c.yaw+1.17
         const pos=w.camera.position
         const r=tag==='step'?2.93:Math.max(3.21,m.length*.94)
         const x=tag==='step'?s.p.x:c.x,z=tag==='step'?s.p.z:c.z
         const h=tag==='step'?s.p.y+.78:c.y+Math.max(.79,m.height*.48)
         w.camera.fov=43;w.camera.updateProjectionMatrix()
         pos.set(x+Math.sin(angle)*r,h+.175*r,z+Math.cos(angle)*r)
         w.camera.lookAt(x,h,z)
         w.renderer.render(w.scene,w.camera)
       }else w.draw(1/60)
       return w.renderer.domElement.toDataURL('image/jpeg',.925).split(',')[1]
     },tag)
     writeFileSync(out+m.id+'-'+tag+'.jpg',Buffer.from(base64,'base64'))
   }
   await shot('view')
   const start=await p.evaluate(()=>wushanNext.game().hint())
   if(!m.seats.length){console.log(m.id,start);continue}
   await p.keyboard.press('e')
   const transfer=await p.evaluate(()=>{
     const w=wushanNext,s=w.game()
     w.advance(1)
     for(let j=0;j<500&&s.trip&&s.trip.progress<.59;j++)w.advance(1)
     return s.trip?.progress
   })
   if(!transfer){console.log(m.id,'FAILED AT ENTRY',start);continue}
   await shot('step')
   await p.evaluate(()=>{const w=wushanNext,s=w.game();for(let j=0;j<500&&s.trip;j++)w.advance(1);w.advance(15)})
   await shot('mounted')
   await p.keyboard.press('v')
   await p.evaluate(()=>{const w=wushanNext;w.advance(1);w.input.yaw=w.game().p.yaw;w.input.pitch=.15})
   await shot('first')
   await p.keyboard.press('v')
   await p.keyboard.down('w')
   await p.evaluate(()=>wushanNext.advance(74))
   await p.keyboard.up('w')
   const state=await p.evaluate(()=>{
     const w=wushanNext,s=w.game(),c=s.car
     return {id:c.mount.id,ride:s.ride,speed:+c.speed.toFixed(2),wheels:c.grounded,hint:s.hint(),distance:769-c.x}
   })
   await p.keyboard.down('Space')
   await p.evaluate(()=>wushanNext.advance(89))
   await p.keyboard.up('Space')
   await p.keyboard.press('e')
   await p.evaluate(()=>wushanNext.advance(450))
   state.exit=await p.evaluate(()=>!wushanNext.game().onBoard)
   test.push(state)
   console.log(m.id,start,state.ride,state.speed,state.hint,state.exit)
 }
 writeFileSync(out+'report.json',JSON.stringify({test,log:p.log},null,2))
 assert.deepEqual(p.log.errors,[])
 assert.ok(test.every(v=>v.ride&&v.speed>1&&v.exit))
 assert.equal(test.length,models.filter(m=>m.seats.length&&(process.argv.length<3||process.argv.includes(m.id))).length)
}finally{await b.close()}

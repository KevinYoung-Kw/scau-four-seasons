// SPDX-License-Identifier: MIT
// Use the game's existing postcard URLs, without visit or debug movement.
import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const out=join(process.env.OUTPUT||'local/v15/approach',new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
console.log(out)
const b=await launch()
const errors=[],runs=[]
try{
 for(const [name,point] of [['step','5620_-4751_270_0_600'],['cross','5570_-4769_0_0_600'],['return','5570_-4742_180_0_600']]){
   const url=new URL(process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')
   url.search='?movement=1&qa';url.hash='#here_'+point
   const p=await b.newPage({viewport:{width:1160,height:760}})
   p.on('pageerror',e=>errors.push(e.message))
   await p.goto(url.href)
   await p.waitForFunction(()=>window.wushan&&window.wushanNext?.game)
   await p.waitForTimeout(780)
   const view=async key=>{
     await p.mouse.move(-3,-3)
     const data=await p.evaluate(()=>{
       const g=wushanNext.game()
       return {at:g.p.point(),yaw:g.p.yaw,hint:g.hint(),events:g.events.map(e=>e.name),grounded:g.p.grounded}
     })
     await p.screenshot({path:join(out,name+'-'+key+'.jpg'),quality:92})
     console.log(name,key,JSON.stringify(data))
     return data
   }
   const start=await view('start')
   await p.keyboard.down('w')
   try{
     await p.waitForFunction(()=>wushanNext.game().p.climb,null,{timeout:3800})
     await p.waitForFunction(()=>wushanNext.game().p.vault>.3)
     await view('stride')
     await p.keyboard.up('w')
     await p.waitForFunction(()=>!wushanNext.game().p.climb,null,{timeout:4000})
   }catch(e){errors.push(name+' '+e.message.slice(0,120))}
   finally{await p.keyboard.up('w')}
   await p.waitForTimeout(620)
   const end=await view('finish')
   runs.push({url:url.href,name,start,end})
   await p.close()
 }
 assert.deepEqual(errors,[])
 assert.ok(runs[0].end.events.includes('mount.done'))
 assert.ok(runs[1].end.events.includes('vault.done'))
 assert.ok(runs[2].end.events.includes('vault.done'))
}finally{
 writeFileSync(join(out,'report.json'),JSON.stringify({errors,runs},null,2))
 await b.close()
}

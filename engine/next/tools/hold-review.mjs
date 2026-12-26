// SPDX-License-Identifier: MIT
// Read the current QA entrypoint without changing its bundle on disk.
import {build} from 'esbuild'
import {strict as assert} from 'node:assert'
import {launch,open} from './browser.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
const dir=(process.env.OUTPUT||'local/v15/hold2')+'/'
const tall=process.argv.includes('ledge'),stand=process.argv.includes('mount')
const kind=tall?'ledge':stand?'mount':'vault'
const drop=tall&&process.argv.includes('drop')
const run=!tall&&!stand&&process.argv.includes('run')
const edge=tall&&process.argv.includes('edge')
const label=drop?'release':edge?'edge':run?'run':kind
const out=dir+'frames/'
mkdirSync(out,{recursive:true})
const code=(await build({entryPoints:['next/src/standalone.ts'],bundle:true,minify:true,format:'esm',target:'es2022',write:false})).outputFiles[0].contents
const browser=await launch()
try{
 const p=await open(browser,'inspect',async page=>{
   await page.route('**/main.js*',r=>r.fulfill({body:Buffer.from(code),contentType:'application/javascript'}))
   await page.route('**/fx/*.wav',r=>r.fulfill({path:'local/v15/web/fx/'+new URL(r.request().url()).pathname.split('/').at(-1),contentType:'audio/wav'}))
   await page.route('**/joints.wasm',r=>r.fulfill({path:'local/v15/rebind/joints.wasm',contentType:'application/wasm'}))
 })
 await p.setViewportSize({width:570,height:660})
 await p.keyboard.press('b')
 await p.evaluate(()=>{const w=window.wushanNext;w.stop(true);w.input.pitch=.15;w.input.yaw=-Math.PI/2})
 await p.keyboard.down('w');await p.keyboard.down('Shift')
 await p.evaluate(([tall,edge])=>{const w=window.wushanNext,a=w.game().p
  for(let j=0;j<210&&a.x>(tall?764.35:761)+(edge?1.43:.91);j++)w.advance(1)
 },[tall,edge])
 if(!run)await p.keyboard.up('Shift')
 await p.evaluate(run=>{
   const w=window.wushanNext;w.input.yaw=Math.PI
   for(let i=0;i<315&&(!run||w.game().p.z>552.72);i++)w.advance(1)
 },run)
 const details=[]
 const capture=async(tag,count,stride,theta=tall?1.33:1.595)=>{
   const data=await p.evaluate(([count,stride,tall,theta])=>{
     const w=window.wushanNext,a=w.game().p
     const results=[]
     for(let i=0;i<count;i++){
       for(let j=0;j<stride;j++)w.advance(1)
       const cam=w.camera,dist=tall?2.83:1.99
       cam.fov=tall?39:59;cam.updateProjectionMatrix()
       const hip=w.actors[0].anchor.getObjectByName('hips').getWorldPosition(cam.position.clone())
       const y=hip.y+.034
       cam.position.set(hip.x+Math.sin(theta)*dist,y+.18,hip.z+Math.cos(theta)*dist)
       cam.lookAt(hip.x,y,hip.z);w.renderer.render(w.scene,cam)
       results.push({phase:a.climb?.phase??'end',t:a.vault,p:a.point(),data:w.renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1]})
     }
     return results
   },[count,stride,tall,theta])
   for(const [i,{data:image,...info}] of data.entries()){
     const file=tag+'-'+String(i).padStart(2,'0')+'.jpg'
     writeFileSync(out+file,Buffer.from(image,'base64'))
     details.push({file,...info})
   }
 }
 if(stand){await p.keyboard.up('w');await p.evaluate(()=>wushanNext.advance(28))}
 await p.keyboard.press('Space')
 const ticks=await p.evaluate(()=>{const w=window.wushanNext;w.advance(1);const a=w.game().p;return {n:a.climb?.ticks,grip:a.climb?.gripTicks??24,kind:a.climb?.kind,p:a.point()}})
 console.log(ticks)
 assert.equal(ticks.kind,kind)
 if(!run)await p.keyboard.up('w')
 if(tall){
   await capture((drop||edge?label+'-':'')+'grab',Math.floor(ticks.grip/3),3,.25)
   await capture((drop||edge?label+'-':'')+'hang',1,drop||edge?167:40,-.31)
   await capture((drop||edge?label+'-':'')+'back',1,22,0)
   await capture((drop||edge?label+'-':'')+'side',1,18,1.45)
   if(drop){
     await p.keyboard.press('c')
     await capture('letgo',24,1,-.56)
   }else if(!process.argv.includes('quick')){
     await p.keyboard.press('Space')
     await capture(edge?'edge-pull':'pull',Math.ceil((ticks.n-ticks.grip+4)/4),4,edge?.20:1.03)
   }
 }else await capture(label,Math.ceil((ticks.n+(run?25:4))/4),4)
 const events=await p.evaluate(()=>wushanNext.snapshot().events.slice(-6))
 writeFileSync(dir+label+'.json',JSON.stringify({details,events,errors:p.log.errors},null,2))
 console.log(details.length,events,p.log.errors)
 assert.deepEqual(p.log.errors,[])
 if(!process.argv.includes('quick'))assert(events.some(e=>e.name===kind+(drop?'.drop':'.done')&&e.who===0))
}finally{await browser.close()}

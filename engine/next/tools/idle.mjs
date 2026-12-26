// SPDX-License-Identifier: MIT
// BASE=http://127.0.0.1:46154/worlds/campus/ node next/tools/idle.mjs [--source] [--check]
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {transform} from 'esbuild'
import {launch} from './browser.mjs'
const browser=await launch()
const base=process.env.BASE||'http://127.0.0.1:46154/worlds/campus/'
const out=(process.env.OUTPUT||'local/v15/idle')+'/'+new Date().toISOString().replaceAll(':','-')
mkdirSync(out,{recursive:true})
try{
 const page=await browser.newPage({viewport:{width:840,height:540}})
 const html=await (await page.request.get(base)).text()
 const module=html.match(/engine\.[a-f0-9]+\.js/)[0],url=base+'?movement=1&qa'
 const local=process.argv.includes('--source')
 if(local){
   // Development bundle only. The server and other clients are untouched.
   const bundle=await (await page.request.get(base+module)).text()
   const a=bundle.indexOf('  function decodeClips(cooked) {'),b=bundle.indexOf('\n  async function fetchMotions(',a)
   assert(a>0&&b>a)
   const text=readFileSync('next/src/performance.ts','utf8').replace(/^import .*$/gm,'').replaceAll('export ','')
   const {code}=await transform(text,{loader:'ts',target:'es2022'})
   const prefix='const T={Quaternion,AnimationClip,QuaternionKeyframeTrack,VectorKeyframeTrack};'
   const patched=bundle.slice(0,a)+' function decodeClips(...args){return (()=>{'+prefix+code+';return decodeClips})()(...args)}'+bundle.slice(b)
   const hash=createHash('sha256').update(patched).digest('base64')
   await page.route(url,r=>r.fulfill({contentType:'text/html',body:html.replace(/integrity="sha256-[^"]+"/,'integrity="sha256-'+hash+'"')}))
   await page.route(base+module,r=>r.fulfill({contentType:'application/javascript',body:patched}))
 }
 page.on('pageerror',e=>console.error(e.message))
 await page.goto(url)
 await page.mouse.move(-5,-5)
 await page.waitForFunction(()=>window.wushanNext?.actors?.length,null,{timeout:30000})
 const result=await page.evaluate(()=>{
   const w=window.wushanNext,s=w.game(),a=s.p,{anchor,skin}=w.actors[0],rig=skin.human.rig
   const joints={hip:rig.hip,head:rig.head,handL:rig.handL,handR:rig.handR,footL:rig.footL,footR:rig.footR,kneeL:rig.kneeL,kneeR:rig.kneeR}
   const keys=Object.keys(joints),names=['hips','head','leftHand','rightHand','leftFoot','rightFoot','leftLowerLeg','rightLowerLeg']
   const model=Object.values(anchor.children).find(o=>o!==skin.human.root)
   for(const [i,k] of keys.entries())joints['driver_'+k]=model.getObjectByName(names[i])
   const points=Object.values(joints),frames=[]
   const tick=(label,move=0,actions=[])=>{
     s.step({move,left:0,yaw:Math.PI,run:false,brake:false,actions})
     w.draw(1/60)
     anchor.updateWorldMatrix(true,true)
     frames.push({label,t:s.tick,a:[a.x,a.y,a.z,a.yaw,a.speed,a.crouch,a.look],mode:a.stride.mode,
       joints:points.map(o=>[...o.matrixWorld.elements.slice(12,15),...o.quaternion.toArray()])})
   }
   const block=(label,ticks,move,action)=>{for(let i=0;i<ticks;i++)tick(label,move,!i&&action?[action]:[])}
   block('idle',380)
   block('walk',75,1)
   block('stop',55)
   block('stopped',188)
   block('lower',45,0,'low')
   block('crouch',158)
   block('rise',55,0,'low')
   block('jump',110,0,'jump')
   block('landed',188)
   return {names:Object.keys(joints),frames,events:s.events.filter(e=>!e.who)}
 })
 const {names,frames}=result
 const mm=(a,b)=>1e3*Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
 const val=x=>+x.toFixed(3)
 const angle=(a,b)=>{
   const u=a.slice(3),v=b.slice(3)
   const dot=u.reduce((s,x,j)=>s+x*v[j],0)/(Math.hypot(...u)*Math.hypot(...v))
   return 360/Math.PI*Math.acos(Math.min(1,Math.abs(dot)))
 }
 const summary={}
 for(const label of new Set(frames.map(f=>f.label))){
   const block=frames.filter(f=>f.label===label)
   const metrics=summary[label]={}
   names.forEach((key,j)=>{
     const p=block.map(f=>f.joints[j])
     const d=p.slice(1).map((q,i)=>mm(q,p[i]))
     const acc=p.slice(2).map((q,i)=>mm(q,[0,1,2].map(n=>2*p[i+1][n]-p[i][n])))
     const peak=Math.max(...d),rms=arr=>Math.sqrt(arr.reduce((n,v)=>n+v*v,0)/arr.length)
     metrics[key]={angle:val(Math.max(...p.slice(1).map((q,i)=>angle(q,p[i])))),peak:val(peak),at:block[d.indexOf(peak)+1].t,rms:val(rms(d)),acc:val(rms(acc)),range:val(Math.max(...p.map(q=>mm(q,p[0]))))}
   })
   console.log(label,names.slice(0,8).map(key=>metrics[key].peak+'/'+metrics[key].acc).join(' '))
 }
 writeFileSync(out+'/frames.json',JSON.stringify(result))
 writeFileSync(out+'/summary.json',JSON.stringify({module,local,units:'mm/tick, mm/tick², angle in degrees/tick at 60 Hz',summary},null,2))
 console.log(out,module,local?'source':'served',result.events.map(e=>e.name))
 if(process.argv.includes('--check')){
   for(const name of ['idle','stopped','crouch','landed']){
     for(const [key,joint] of Object.entries(summary[name])){
       assert(joint.peak<.6&&joint.acc<.05&&joint.angle<.13,name+' jitter at '+key+' '+joint.at)
       if(key.startsWith('foot'))assert(joint.range<.3,name+' foot drift '+key)
     }
   }
   // Read the fitted skin, not just the motion driver. The atelier can
   // write manual sleeve matrices before a handover has been blended.
   for(const key of ['handL','handR']){
     assert(summary.walk[key].peak<83,'hand snapped at start of walk '+key)
     for(const stage of ['stop','rise'])assert(summary[stage][key].peak<40,'hand snapped on '+stage+' '+key)
   }
   assert(summary.idle.head.range>1&&summary.idle.hip.range>3,'Idle unexpectedly frozen')
   assert(frames.some(f=>f.mode==='walk')&&frames.some(f=>f.a[5]>.95),'No walk or crouch')
   for(const action of ['jump','land'])assert(result.events.some(e=>e.name===action),'Missing '+action)
 }
}finally{await browser.close()}

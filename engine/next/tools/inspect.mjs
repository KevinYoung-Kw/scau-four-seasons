// SPDX-License-Identifier: MIT
// Frame review from real render output, event inputs only, QA orbit camera.
import {open,launch,dir} from './browser.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
const b=await launch(),p=await open(b,'inspect')
const out=dir+'frames/'
mkdirSync(out,{recursive:true})
try{
 await p.setViewportSize({width:384,height:430})
 await p.keyboard.press('b')
 await p.evaluate(()=>{
  const w=window.wushanNext
  w.stop(true)
  w.input.pitch=.15;w.input.yaw=-Math.PI/2
 })
 const act=k=>p.keyboard.press(k)
 const row=async(name,count,stride,theta,dist=2.65,h=.87)=>{
   const imgs=await p.evaluate(([count,stride,theta,dist,h])=>{
     const w=window.wushanNext,x=[]
     for(let i=0;i<count;i++){
        const a=w.game().p
        for(let j=0;j<stride;j++)w.advance(1)
        const cam=w.camera,pos=cam.position
        cam.fov=42;cam.updateProjectionMatrix()
        const y=a.y+h
        pos.set(a.x+Math.sin(theta)*dist,y+.27,a.z+Math.cos(theta)*dist)
        cam.lookAt(a.x,y,a.z)
        w.renderer.render(w.scene,cam)
        x.push(w.renderer.domElement.toDataURL('image/jpeg',.96).split(',')[1])
     }
     return x
   },[count,stride,theta,dist,h])
   imgs.forEach((img,i)=>writeFileSync(out+name+'-'+String(i).padStart(2,'0')+'.jpg',Buffer.from(img,'base64')))
 }
 if(process.argv.includes('ledge')||process.argv.includes('vault')){
   const tall=process.argv.includes('ledge')
   await p.keyboard.down('w');await p.keyboard.down('Shift')
   await p.evaluate(n=>wushanNext.advance(n),tall?73:108)
   await p.keyboard.up('Shift')
   await p.evaluate(()=>{wushanNext.input.yaw=Math.PI;wushanNext.advance(190)})
   await act('Space')
   await row(tall?'grab':'vault',tall?6:12,4,tall?1.36:-1.26,3.12,.91)
   await p.keyboard.up('w')
   if(tall){
     await row('hang',1,40,1.36,3.12,.95)
     await act('Space')
     await row('pull',12,4,1.36,3.12,.61)
   }
   console.log(await p.evaluate(()=>wushanNext.snapshot().events.slice(-5)))
 }else if(process.argv.includes('back')){
   await act('f')
   await row('rear',12,7,-.28,3.8,.96)
   await row('inside',2,6,.04,3.8)
   await act('g')
   await row('ride',6,60,.23,4.4)
   console.log(await p.evaluate(()=>{let s=wushanNext.snapshot();return [s.time,s.ride,s.rear,s.seat,s.pilotPhase,s.pilot]}))
 }else{
   await act('h');await row('wave',10,8,-1.76,2.52,.83)
   await p.keyboard.down('w')
   await row('walk',12,5,-.13,2.58,.82)
   await act('c');await row('low',12,5,-.78,2.6,.71)
   await act('c');await p.keyboard.down('Shift')
   await row('sprint',12,4,-.13,2.66,.84)
   await act('Space');await row('air',12,6,-.42,2.76,.81)
   await p.keyboard.up('w');await p.keyboard.up('Shift')
   console.log(await p.evaluate(()=>wushanNext.snapshot().events.slice(-6)))
 }
}finally{await b.close()}

// SPDX-License-Identifier: MIT
// Freeze weather, time and entities. Read one control pair at exactly the
// same point and nine frames 1 mm apart. Count contrast reversals, not just
// changes from camera motion. ratings[2] counts >=3 alternating jumps above
// 30/255. It is a visual diagnostic, not proof of which material is responsible.
import {launch} from '../../chrome.mjs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
const [html,folder,...names]=process.argv.slice(2)
if(!folder)throw Error('flicker.mjs <offline HTML> <report folder> [camera ...]')
mkdirSync(folder,{recursive:true})
const browser=await launch()
try{
 const errors=[]
 const page=await browser.newPage({offline:true,serviceWorkers:'block',locale:'zh-CN',viewport:{width:1344,height:840},deviceScaleFactor:1})
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external: '+r.url())})
 page.on('console',m=>{if(/可选资源未加载|GL_INVALID|feedback loop|THREE.WebGLProgram|WebGL.*(?:error|lost)/i.test(m.text()))errors.push(m.text().slice(0,180))})
 const shots=JSON.parse(readFileSync(new URL('./views.json',import.meta.url),'utf8')).filter(x=>!names.length||names.includes(x[0]))
 if(!shots.length||names.length&&shots.length!==names.length)throw Error('invalid view selection')
 const u=pathToFileURL(resolve(html))
 u.searchParams.set('capture','');u.hash=shots[0][1]
 page.setDefaultTimeout(120000)
 await page.goto(u.href)
 await page.waitForFunction(()=>window.wushan?.renderSteps)
 await page.mouse.move(-30,-28)
 await page.evaluate(async()=>{
   document.activeElement?.blur()
   const w=window.wushan
   w.command({type:'cycle',pace:'paused'});w.renderSteps(3);await w.warm()
 })
 let last=shots[0][1]
 const out={}
 for(const pose of shots){
   const {id,tag,...rest}=await page.evaluate(async({pose:[tag,id,eye,target,fov=56,hour=15.5],travel})=>{
    const w=window.wushan
    w.frameFrom(null)
    if(travel)w.command({type:'travel',id})
    w.command({type:'time',hour})
    w.renderSteps(42)
    w.frameFrom({eye,target,fov})
    for(let i=0;i<5;i++){w.renderSteps(0);await w.warm()}
    const canvas=[...document.querySelectorAll('canvas')].sort((a,b)=>b.width*b.height-a.width*a.height)[0]
    const gl=canvas.getContext('webgl2')
    if(!gl)throw Error('no render context')
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight
    const frames=[], tick=w.renderSteps(0).tick
    const axis=eye.map((x,i)=>target[i]-x),len=Math.hypot(...axis)
    const travelBy=d=>eye.map((x,i)=>x+d*axis[i]/len)
    const gray=new Uint8Array(width*height*4)
    let invalid=false,changed=0
    for(let i=-5;i<=4;i++){
      w.frameFrom({eye:travelBy(Math.max(-4,i)*.001),target,fov})
      const info=w.renderSteps(0)
      if(info.tick!==tick||info.metrics.campus?.errors?.length)invalid=true
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,gray)
      if(gl.getError()!==gl.NO_ERROR)throw Error('read error')
      const lum=new Uint8Array(width*height)
      for(let j=0;j<lum.length;j++)lum[j]=(gray[4*j]*54+gray[4*j+1]*183+gray[4*j+2]*19)>>8
      frames.push(lum)
    }
    const noMove=frames.shift(),first=frames[0],cells={},ratings=[0,0,0,0,0]
    let mean=0
    for(let j=0;j<first.length;j++){
      mean+=first[j]
      if(first[j]!==noMove[j])changed++
      let changes=0,dir=0
      for(let i=1;i<frames.length;i++){
        const v=frames[i][j]-frames[i-1][j]
        if(Math.abs(v)>30&&Math.sign(v)!==dir){changes++;dir=Math.sign(v)}
      }
      if(changes>=3){
        const region=Math.floor(j%width/64)+'-'+Math.floor((height-1-Math.floor(j/width))/64)
        cells[region]=(cells[region]||0)+1
      }
      for(let i=0;i<ratings.length;i++)if(changes>=i+1)ratings[i]++
    }
    return {id,tag,width,height,mean:mean/first.length,stillChanged:changed,tick,invalid,ratings,cells}
   },{pose,travel:last!==pose[1]})
   if(rest.mean<5||rest.invalid||rest.stillChanged!==0)throw Error('bad capture '+tag)
   out[tag]=rest
   console.log(tag,rest.ratings.join(' '),rest.stillChanged)
   last=id
   writeFileSync(folder+'/wobble.json',JSON.stringify({errors,out},null,2))
 }
 if(errors.length)throw Error(errors.join(', ').slice(0,300))
}finally{await browser.close()}

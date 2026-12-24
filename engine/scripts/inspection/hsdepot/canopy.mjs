// SPDX-License-Identifier: MIT
// Look at the canvas itself, not the entire parcel yard. The camera moves
// only a few millimetres, with the same sun and a completely frozen world.
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,enterWorld,settleCapture} from '../../chrome.mjs'
const [file,out,flag]=process.argv.slice(2)
assert(file&&out,'canopy.mjs <html> <new directory> [--measure]')
const bay=JSON.parse(readFileSync('content/vehicles/depot.json','utf8')).units.find(v=>v.key==='canopy')
const cases=[
  ['chase',[.32,3.84,3.3],25,15.25],
  ['sun',[-1.53,4.16,1.67],24,9.5],
  ['top',[.14,4.54,.36],32,14.25],
  ['side',[1.99,3.41,.51],30,12.75],
  ['inside',[0,1.55,.03],52,11.5],
  ['wide',[.8,14.3,-8.6],66,15.25],
]
const u=pathToFileURL(resolve(file))
u.searchParams.set('capture','');u.hash='huashan.grade'
mkdirSync(out)
const b=await launch(),errors=[],views=[]
try{
 const p=await b.newPage({offline:true,locale:'zh-CN',serviceWorkers:'block',viewport:{width:1440,height:900}})
 p.setDefaultTimeout(120000)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(/GL_INVALID|THREE.WebGLProgram|WebGL.*(?:error|lost)/i.test(m.text()))errors.push(m.text().slice(0,165))})
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
 await p.goto(u.href)
 await enterWorld(p,false)
 await p.mouse.move(-40,-40)
 await p.evaluate(()=>{document.activeElement?.blur();wushan.command({type:'cycle',pace:'paused'});wushan.renderSteps(4)})
 await settleCapture(p)
 for(const q of cases){
  const {frames,...stats}=await p.evaluate(async({bay,q:[name,eye,fov,hour]})=>{
    const w=wushan
    w.command({type:'time',hour});w.renderSteps(4)
    const c=Math.cos(bay.yaw),s=Math.sin(bay.yaw),[a,b,d]=bay.p
    const at=([x,y,z])=>[a+x*c+z*s,b+y,d-x*s+z*c]
    const view=delta=>w.frameFrom({eye:at([eye[0]+delta,eye[1]+delta*.25,eye[2]+delta*.5]),target:at([.022,2.064,-.089]),fov})
    view(0)
    for(let j=0;j<7;j++){w.renderSteps(0);await w.warm()}
    const canvas=[...document.querySelectorAll('canvas')].sort((a,b)=>b.width*b.height-a.width*a.height)[0]
    const gl=canvas.getContext('webgl2')
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight
    const sx=name==='wide'?13:Math.floor(width*.152)
    const sy=name==='wide'?9:Math.floor(height*(name==='inside'?.25:.097))
    const rgba=new Uint8Array(sx*sy*16),sample=[],frames=[]
    for(let i=-11;i<=10;i++){
      view(Math.max(-10,i)*.0015)
      const info=w.renderSteps(0,i===0||i===-8||i===8)
      if(info.metrics.campus?.errors?.length)throw Error(name+' missing assets')
      if(info.image)frames.push([i,info.image])
      gl.readPixels(width/2-sx,height/2-sy,2*sx,2*sy,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
      if(gl.getError()!==gl.NO_ERROR)throw Error('readPixels failed')
      const grey=new Uint8Array(4*sx*sy)
      for(let k=0;k<grey.length;k++)grey[k]=(rgba[k*4]*54+rgba[k*4+1]*183+rgba[k*4+2]*19)>>8
      sample.push(grey)
    }
    const control=sample.shift()
    const counts=[0,0,0,0],thresholds=[3,6,12,24]
    let still=0,abs=0
    for(let j=0;j<control.length;j++){
      if(control[j]!==sample[0][j])still++
      for(let i=1;i<sample.length;i++)abs+=Math.abs(sample[i][j]-sample[i-1][j])
      for(let k=0;k<counts.length;k++){
        let previous=0,changes=0
        for(let i=1;i<sample.length;i++){
          const diff=sample[i][j]-sample[i-1][j]
          if(Math.abs(diff)>thresholds[k]&&Math.sign(diff)!==previous){previous=Math.sign(diff);changes++}
        }
        if(changes>=4)counts[k]++
      }
    }
    view(0);w.renderSteps(0)
    const center=w.pick(.5,.5).hits.slice(0,3).map(h=>[h.entity,h.distance,h.face])
    return {name,eye,hour,center,width,height,region:[sx*2,sy*2],pixels:control.length,
       still,thresholds,counts,meanChange:abs/control.length/(sample.length-1),frames}
  },{bay,q})
  for(const [i,image] of frames)writeFileSync(join(out,stats.name+(i?'_'+i:'')+'.jpg'),Buffer.from(image.split(',')[1],'base64'))
  views.push(stats)
  console.log(stats.name,stats.counts,stats.pixels,stats.meanChange,stats.center[0])
  assert.equal(stats.still,0,stats.name+' control')
  assert.equal(stats.center[0]?.[0],bay.id,stats.name+' wrong subject')
 }
 assert.deepEqual(errors,[])
 if(flag!=='--measure')for(const v of views){
   assert(!v.center[1]||Math.abs(v.center[0][1]-v.center[1][1])>.0001,v.name+' coplanar cloth')
   assert(v.counts[1]<v.pixels*.01,v.name+' unstable roof')
 }
}finally{
 writeFileSync(join(out,'roof.json'),JSON.stringify({views,errors},null,2)+'\n')
 await b.close()
}

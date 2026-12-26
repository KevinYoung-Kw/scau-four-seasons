// SPDX-License-Identifier: MIT
// A settled game-camera audit, using the live WebGL depth test. The browser
// is isolated, the development server is already running, no images written.
import {build} from 'esbuild'
import {launch,open} from '../browser.mjs'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const args=process.argv.slice(2)
const opt=name=>args.find(x=>x.startsWith('--'+name+'='))?.split('=')[1]
const preview=opt('preview'),ids=args.filter(x=>!x.startsWith('--'))
const portrait=args.includes('--portrait')
const params={preview,radius:opt('radius'),up:opt('up'),proposal:args.includes('--proposal'),baseline:args.includes('--baseline'),pitch:opt('pitch'),fov:opt('fov'),offset:opt('offset')?.split(',').map(Number),yaw:opt('yaw')}
const models=JSON.parse(readFileSync('local/v15/game/fleet/index.json','utf8'))
  .filter(m=>m.seats.length&&(!ids.length||ids.includes(m.id)))
assert.ok(models.length)
const script=(await build({stdin:{contents:"import {Triangle} from 'three';window.Facet=Triangle",resolveDir:process.cwd()},
  bundle:true,format:'iife',write:false,platform:'browser',target:'es2022'})).outputFiles[0].text
const browser=await launch()
try{
  const p=await open(browser,'sight')
  await p.addScriptTag({content:script})
  await p.setViewportSize(portrait?{width:390,height:844}:{width:864,height:540})
  await p.evaluate(()=>wushanNext.stop(true))
  for(const m of models){
    await p.keyboard.press('j')
    await p.locator('#list button').filter({hasText:m.name}).first().click()
    await p.mouse.move(-2,-2)
    await p.waitForFunction(()=>document.getElementById('fleet').hidden,null,{timeout:11000})
    await p.evaluate(()=>{document.activeElement?.blur();wushanNext.advance(15)})
    await p.keyboard.press('e')
    const row=await p.evaluate(async({id,params})=>{
      const w=wushanNext,{renderer:r,camera,scene,input}=w,s=w.game(),c=s.car,m=c.mount
      if(m.id!==id)throw Error('Unexpected model '+m.id)
      w.advance(1)
      for(let k=0;k<500&&s.trip;k++)w.advance(1)
      w.advance(15)
      if(!s.ride||s.seatIndex!==0)throw Error(m.id+' failed to board driver')
      const vehicle=scene.children.find(o=>o.userData.mount===m.id),driver=w.actors[0].anchor
      const basic=scene.children.find(o=>o.material?.isMeshBasicMaterial).material.constructor
      const vec=()=>camera.position.clone().set(0,0,0)
      const num=n=>+n.toFixed(2)
      const gl=r.getContext(),W=gl.drawingBufferWidth,H=gl.drawingBufferHeight,N=W*H
      const pixels=new Uint8Array(N*4)
      const mask=isolated=>{
        // Exact primary colours classify visible geometry after depth testing.
        const undo=[],paints=[0xff0000,0x00ff00,0x0000ff,0xffff00,0xff00ff].map(color=>
          new basic({color,fog:false,toneMapped:false}))
        const save=(o,k,v)=>{const old=o[k];undo.push(()=>{o[k]=old});o[k]=v}
        if(isolated){
          for(const o of scene.children)if(o!==vehicle&&o!==driver)save(o,'visible',false)
          save(scene,'background',null)
        }
        for(const parent of [vehicle,driver])parent.traverse(o=>{
          if(!o.isMesh)return
          if(o.material.transparent||o.name.startsWith('Contact'))return save(o,'visible',false)
          const code=parent===driver?2:m.steering.meshes.includes(o.name)?1:
            o.name==='halo'?3:o.name.startsWith('Display')?4:0
          save(o,'material',paints[code])
        })
        try{
          r.render(scene,camera)
          gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
          let full=0,body=0,steer=0,actor=0,halo=0,screen=0,central=0,area=0
          let top=H,base=-1,l=W,u=-1
          for(let y=0,k=0;y<H;y++)for(let x=0;x<W;x++,k+=4){
            const mid=Math.abs(x/W-.5)<.12&&y/H>.51&&y/H<.66
            if(mid)area++
            const rgb=pixels[k]*65536+pixels[k+1]*256+pixels[k+2]
            if(rgb===0xff0000)body++
            else if(rgb===0x00ff00)steer++
            else if(rgb===0x0000ff)actor++
            else if(rgb===0xffff00)halo++
            else if(rgb===0xff00ff)screen++
            else continue
            if(mid)central++
            full++
            if(x<l)l=x
            if(x>u)u=x
            if(y<top)top=y
            if(y>base)base=y
          }
          const pct=n=>num(n/N*100)
          return {full,cover:pct(full),steer:pct(steer),actor:pct(actor),halo:pct(halo),
            screen:pct(screen),central:num(100*central/area),edge:Math.min(l,W-1-u,top,H-1-base)}
        }finally{
          undo.reverse().forEach(f=>f())
          paints.forEach(m=>m.dispose())
        }
      }
      const snapshot=()=>r.domElement.toDataURL('image/jpeg',.96).split(',')[1]
      const run=async first=>{
        input.yaw=c.yaw+(first?0:+(params.yaw||0))
        input.pitch=first?.155:Number(params.up??.229)
        input.first=first
        input.lastLook=params.yaw!==undefined||params.up!==undefined?s.time:-10
        input.ui(s,2)
        // Let the real camera settle independently of the prior photo view.
        w.draw(.12)
        await new Promise(requestAnimationFrame)
        w.draw(.12)
        if(!first&&params.radius){
          const origin=vehicle.position.clone()
          origin.y+=1.12+Math.max(0,m.height-1.72)*.48
          const arm=camera.position.clone().sub(origin)
          camera.position.copy(origin).add(arm.setLength(Math.min(Number(params.radius),arm.length())))
        }
        if(first){
          const eye=m.seats[0].eye,hand=m.steering.grips[0]
          const look=Math.atan2(eye[1]-hand[1],hand[2]-eye[2])
          const [pitch,angle]=params.proposal&&look>1.04?[.43,98]:
            params.proposal&&look>.84?[.29,87]:[.155,82]
          const fixed=params.proposal||params.baseline
          const local=params.offset??(params.proposal&&m.kind==='race'?[0,.012,.105]:[0,0,0])
          if(fixed||params.offset)camera.position.copy(vehicle.localToWorld(vec().fromArray(eye).add(vec().fromArray(local))))
          if(fixed||params.pitch)camera.rotation.x=-Number(params.pitch??pitch)-c.pitch
          if(fixed||params.fov){
            camera.fov=Number(params.fov??Math.min(100,angle+(camera.aspect<1?10:0)))
            camera.updateProjectionMatrix()
          }
        }
        r.render(scene,camera)
        const tag=first?'first':'third',pic=params.preview===tag?snapshot():undefined
        const iso=mask(true),real=first?iso:mask(false)
        if(!first)return {pic,cover:iso.cover,occluded:num(Math.max(0,100*(1-real.full/Math.max(1,iso.full)))),
          edge:iso.edge,fov:num(camera.fov),range:num(vehicle.position.distanceTo(camera.position)),
          car:vehicle.position.toArray().map(num),camera:camera.position.toArray().map(num)}
        const eye=vehicle.worldToLocal(camera.position.clone())
        const expected=vec().fromArray(m.seats[0].eye)
        const grip=vehicle.getObjectByName('Grip0').getWorldPosition(vec()).project(camera)
        const facet=new Facet(),near=vec()
        let best=Infinity,hit
        vehicle.traverseVisible(o=>{
          if(!o.isMesh||o.material.transparent||o.name.startsWith('Contact'))return
          const local=o.worldToLocal(camera.position.clone()),g=o.geometry,p=g.attributes.position
          if(!g.boundingBox)g.computeBoundingBox()
          if(g.boundingBox.distanceToPoint(local)>=best)return
          const index=g.index?.array
          for(let k=0;k<(index?.length??p.count);k+=3){
            facet.a.fromBufferAttribute(p,index?index[k]:k)
            facet.b.fromBufferAttribute(p,index?index[k+1]:k+1)
            facet.c.fromBufferAttribute(p,index?index[k+2]:k+2)
            const d=facet.closestPointToPoint(local,near).distanceTo(local)
            if(d<best){best=d;hit=o.name}
          }
        })
        const {cover,steer,actor,halo,screen,central}=iso
        return {pic,fov:num(camera.fov),eyeOffsetMM:num(eye.distanceTo(expected)*1000),
          nearestMM:num(best*1000),hit,cover,steer,actor,halo,screen,central,gripX:num(50*(1+grip.x)),gripY:num(50*(1-grip.y))}
      }
      const third=await run(false),first=await run(true)
      input.first=false
      const pic=first.pic||third.pic
      delete first.pic;delete third.pic
      return {id,first,third,pic}
    },{id:m.id,params})
    if(row.pic){console.log('PREVIEW '+m.id+' '+row.pic);delete row.pic}
    console.log(JSON.stringify(row))
  }
  assert.deepEqual(p.log.errors,[])
}finally{await browser.close()}

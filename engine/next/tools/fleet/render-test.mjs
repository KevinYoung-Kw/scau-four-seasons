// SPDX-License-Identifier: MIT
// Browser regression test over the actual fleet. Serve only explicit in-memory
// Playwright routes. No listening socket, generated files or network access.
import {build} from 'esbuild'
import {readdirSync,readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {launch} from '../../../scripts/chrome.mjs'

const dir='local/v15/rebind/fleet/'
const all=readdirSync(dir).filter(n=>n.endsWith('.glb')).map(n=>n.slice(0,-4)).sort()
const args=process.argv.slice(2),preview=args.find(x=>x.startsWith('--preview='))?.slice(10)
const requested=args.filter(x=>!x.startsWith('--'))
const ids=requested.length?requested:all
assert.ok(ids.length)
for(const id of ids)assert.ok(all.includes(id),'No vehicle '+id)
const script=(await build({stdin:{contents:`
  import * as T from 'three'
  import {loadMount,steeringAngle} from './next/src/fleet/render'
  Object.assign(window,{T,loadMount,steeringAngle})
`,resolveDir:process.cwd()},bundle:true,format:'iife',write:false,platform:'browser',target:'es2022'})).outputFiles[0].text
const browser=await launch()
const viewport={width:800,height:500}
try{
  const page=await browser.newPage({viewport,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><link rel="icon" href="data:,"><style>body{margin:0;cursor:none}</style>'})
    const id=path.slice('/fleet/'.length,-4)
    if(path==='/fleet/'+id+'.glb'&&ids.includes(id)){
      return route.fulfill({contentType:'model/gltf-binary',body:readFileSync(dir+id+'.glb')})
    }
    return route.abort()
  })
  await page.goto('http://fleet.invalid/')
  await page.addScriptTag({content:script})
  const renderer=await page.evaluate(()=>{
    const r=window.draw=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    r.setSize(innerWidth,innerHeight)
    document.body.append(r.domElement)
    const gl=r.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info')
    return info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
  })
  const results=[]
  for(const id of ids){
    const m=JSON.parse(readFileSync(dir+id+'.json','utf8'))
    const report=await page.evaluate(async({m,preview})=>{
      const rig=await loadMount(m),{root,update}=rig
      const assert=(yes,name)=>{if(!yes)throw Error(m.id+' '+name)}
      const part=name=>{
        const n=root.getObjectByName(name)
        assert(n,'missing '+name)
        return n
      }
      const v=(a=[0,0,0])=>new T.Vector3(...a)
      const pos=name=>part(name).getWorldPosition(v())
      const close=(a,b,msg)=>assert(a.distanceTo(b)<.00005,msg+' d='+a.distanceTo(b))
      const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,innerWidth/innerHeight,.025,130)
      scene.background=new T.Color(0xd7e6ec)
      const floor=new T.Mesh(new T.PlaneGeometry(140,140),new T.MeshStandardMaterial({color:0x8f9a9e}))
      floor.rotation.x=-Math.PI/2
      const sun=new T.DirectionalLight(0xfff4dc,2.25)
      sun.position.set(5,10,6)
      scene.add(root,floor,sun,new T.HemisphereLight(0xe3f2ff,0xeee1ce,1.85))
      const size=Math.max(m.length,m.height*1.5,m.width*1.2)
      function view(first=false){
        camera.position.set(.84*size,.58*size,1.23*size)
        camera.lookAt(0,m.height*.44,0)
        if(first&&m.seats.length){
          camera.fov=67
          camera.position.copy(v(m.seats[0].eye))
          camera.lookAt(camera.position.clone().add(v(preview==='cabin'?[-.31,-.53,1]:[0,-.13,1])))
        }else{
          camera.fov=36
          if(preview==='rear'){
            camera.position.z*=-1
            camera.lookAt(0,m.height*.44,0)
          }
        }
        camera.updateProjectionMatrix()
      }
      const f={steer:0,speed:0,first:false,brake:false,lights:false,doors:m.doors.map(()=>0),crank:0,
        wheels:m.wheels.map(()=>({travel:0,rotation:0,angle:0,contact:true}))}
      root.updateMatrixWorld(true)
      // Initial attachment must preserve every source mesh in model space.
      const identity=new T.Matrix4()
      const sources=[],displays=[]
      root.traverse(o=>{
        if(!o.isMesh||o.name.startsWith('Contact'))return
        if(o.userData.instrument){displays.push(o);return}
        sources.push(o)
        assert(o.matrixWorld.elements.every((e,i)=>Math.abs(e-identity.elements[i])<1e-6),'offset '+o.name)
      })
      for(const [i,s] of m.seats.entries()){
        close(pos('Hip'+i),v(s.hip),'hip')
        close(pos('Eye'+i),v(s.eye),'eye')
        close(pos('Exit'+i),v(s.exit),'exit')
        s.feet.forEach((p,j)=>close(pos('Foot'+i+'_'+j),v(p),'foot'))
      }
      if(['sedan','hatch','fastback','wagon','cove'].includes(m.id)){
        assert(displays.length===(m.id==='cove'?2:1),'instrument surface count')
      }
      const needle=sources.find(o=>o.userData.speedNeedle)?.geometry.attributes.position
      if(['sedan','hatch','fastback','wagon'].includes(m.id))assert(needle,'missing speed needle')
      const start=needle?.array.slice()
      const glass=sources.filter(o=>o.material.transparent)
      const lamp=part=>part.name==='Lens'&&m.kind==='tractor'||/^(FrontLamps|headlamp|VehicleHeadlamp|Worklights|Lamp|LowBeam|Stop|StopLamp|VehicleStop|TailLamps|brake|BrakeLight|reverse)$/i.test(part.name)
      const bulbs=sources.filter(lamp)
      const levels=bulbs.map(o=>o.material.emissiveIntensity)
      view()
      draw.render(scene,camera)
      const calls=draw.info.render.calls
      const cameraFrame=()=>{view(true);draw.render(scene,camera)}
      let maxRollingError=0
      for(let step=0;step<=24;step++){
        const t=step/24
        f.doors.fill(t)
        f.crank=t*Math.PI*2
        f.speed=-1-step*.61;f.brake=f.lights=f.first=true;f.steer=t*.53
        f.wheels.forEach((w,i)=>{
          w.angle=m.wheels[i].steer?f.steer:0
          w.rotation=t*2*Math.PI
          w.travel=.14*m.wheels[i].radius*Math.sin(i+step*.4)
          w.contact=step!==6
        })
        update(f);root.updateMatrixWorld(true)
        displays.forEach(o=>assert(o.visible&&o.material.map.version>step+1,'stale display'))
        if(needle)assert(start.some((x,i)=>Math.abs(x-needle.array[i])>.001),'speed needle stationary')
        glass.forEach(o=>assert(o.material.opacity<=.036,'glare '+o.name))
        bulbs.forEach((o,i)=>assert(o.material.emissiveIntensity>levels[i],'inactive '+o.name))
        const wheel=v(m.steering.pivot)
        for(const [i,p] of m.steering.grips.entries()){
          const aim=v(p).sub(wheel).applyAxisAngle(v(m.steering.axis).normalize(),steeringAngle(m,f.steer)).add(wheel)
          close(pos('Grip'+i),aim,'grip')
        }
        m.wheels.forEach((w,i)=>{
          const hub=v(w.hub),vis=part(w.mesh)
          const q=hub.clone().applyMatrix4(vis.matrixWorld)
          close(pos('Axle'+i),q,'axle')
          assert(part('Contact'+i).visible===f.wheels[i].contact,'contact')
          if(!w.casterPivot)close(q,hub.add(v([0,f.wheels[i].travel,0])),'travel')
          if(w.casterPivot){
            const pivot=v(w.casterPivot)
            const expected=hub.sub(pivot).applyAxisAngle(v([0,1,0]),f.wheels[i].angle).add(pivot)
            expected.y+=f.wheels[i].travel
            close(q,expected,'caster')
          }
          // Measure the transformed tyre, not only its named hub.
          const attr=vis.geometry.attributes.position,vertex=v()
          let min=Infinity
          for(let k=0;k<attr.count;k++)min=Math.min(min,vertex.fromBufferAttribute(attr,k).applyMatrix4(vis.matrixWorld).y)
          maxRollingError=Math.max(maxRollingError,Math.abs(min-f.wheels[i].travel))
        })
        for(const [i,d] of m.doors.entries()){
          const hinge=v(d.hinge)
          const out=v(d.handle).sub(hinge).applyAxisAngle(v(d.axis).normalize(),d.angle*t).add(hinge)
          if(d.slide){
            const [dx,dy,dz]=d.slide
            out.add(v([dx*Math.min(1,t/.22),dy*t,dz*Math.max(0,(t-.18)/.82)]))
          }
          close(pos('Handle'+i),out,'handle')
          close(v(d.handle).applyMatrix4(part(d.meshes[0]).matrixWorld),out,'door')
          if(d.step){
            const travel=Math.min(1,Math.max(0,(t-.25)/.55))
            close(pos(d.step.mesh),v(d.step.slide).multiplyScalar(travel),'step extension')
            if(d.sill)close(pos('Sill'+i),v(d.sill).addScaledVector(v(d.step.slide),travel-1),'sill travel')
          }
          if(d.inner)close(pos('Inner'+i),v(d.inner).applyMatrix4(part(d.meshes[0]).matrixWorld),'inner handle')
          if(d.rail)close(pos('Rail'+i),v(d.rail),'handrail')
          if(d.sill&&!d.step)close(pos('Sill'+i),v(d.sill),'fixed sill')
        }
        if(m.pedals){
          for(const [j,name] of ['PedalLeft','PedalRight'].entries()){
            const pedal=part(name),foot=v(m.seats[0].feet[j])
            close(v([0,1,0]).transformDirection(pedal.matrixWorld),v([0,1,0]),'pedal normal')
            close(foot.applyMatrix4(pedal.matrixWorld),pos('Foot0_'+j),'foot on pedal')
          }
        }
      }
      cameraFrame()
      assert(maxRollingError<.008,'rolling gap > 8 mm '+maxRollingError)
      f.first=preview==='first'||preview==='cabin';f.steer=.31;f.crank=.86
      f.speed=f.first?8.89:-1
      f.brake=!f.first
      f.wheels.forEach((w,i)=>{w.rotation=.49;w.angle=m.wheels[i].steer?f.steer:0;w.travel=0})
      f.doors.fill(preview==='open'?1:0)
      update(f);view(f.first)
      displays.forEach(o=>assert(o.visible===f.first,'display visibility'))
      draw.render(scene,camera)
      if(!f.first&&needle)assert(start.every((x,i)=>Math.abs(x-needle.array[i])<1e-6),'needle did not reset')
      assert(draw.getContext().getError()===0,'WebGL error')
      const result={id:m.id,mesh: sources.length,draws:calls,wheels:m.wheels.length,doors:m.doors.length,
        steps:m.doors.filter(d=>d.step).length,seats:m.seats.length,lamps:bulbs.length,displays:displays.length,needles:Number(!!needle),
        pedals:!!m.pedals,maxRollingGapMM:+(1000*maxRollingError).toFixed(2)}
      scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.map?.dispose();o.material.dispose()}})
      draw.renderLists.dispose()
      return result
    },{m,preview})
    results.push(report)
    if(preview){
      await page.mouse.move(-4,-4)
      await page.evaluate(()=>document.activeElement?.blur())
      const shot=await page.screenshot({type:'jpeg',quality:89,animations:'disabled'})
      console.log('PREVIEW '+id+' '+shot.toString('base64'))
    }else console.log(JSON.stringify(report))
  }
  assert.deepEqual(errors,[])
  if(!preview)console.log(JSON.stringify({renderer,models:results.length,errors,
    ...Object.fromEntries(['wheels','doors','seats','steps','lamps','displays','needles'].map(key=>[key,results.reduce((n,r)=>n+r[key],0)]))}))
}finally{await browser.close()}

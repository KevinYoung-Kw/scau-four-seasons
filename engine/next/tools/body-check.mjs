// SPDX-License-Identifier: MIT
// node next/tools/body-check.mjs [--served] from engine/. Only affect a private browser.
// In development, replace campusSkin in the served dev bundle without rewriting dist.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {transform} from 'esbuild'
import {launch} from './browser.mjs'
const dir=process.env.OUTPUT??'local/v15/body-check/'
mkdirSync(dir,{recursive:true})
const browser=await launch()
try{
  const page=await browser.newPage({viewport:{width:620,height:660}})
  const served=process.argv.includes('--served')
  const body=readFileSync('next/src/body.ts','utf8').replace(/^import .*$/gm,'').replaceAll('export function','function')
  const {code}=await transform(body,{loader:'ts',target:'es2022'})
  let patched=false
  const url=process.env.BASE??'http://127.0.0.1:46153/worlds/campus/'
  if(!served){
    const html=await (await page.request.get(url)).text()
    const filename=html.match(/engine\.[a-f0-9]+\.js/)[0]
    const src=await (await page.request.get(url+filename)).text()
    const i=src.indexOf('  function campusSkin('),j=src.indexOf('\n  var ',i)
    assert(i>=0&&j>i,'Use an unminified development build')
    const wrapper='  function campusSkin(...args){return (()=>{'+code+';return campusSkin})()(...args)}'
    const bundle=src.slice(0,i)+wrapper+src.slice(j)
    const integrity=createHash('sha256').update(bundle).digest('base64')
    await page.route(url+'?movement=1&qa',route=>route.fulfill({contentType:'text/html',body:html.replace(/integrity="sha256-[^"]+"/,'integrity="sha256-'+integrity+'"')}))
    await page.route(url+filename,route=>{patched=true;return route.fulfill({contentType:'application/javascript',body:bundle})})
  }
  page.on('pageerror',e=>console.error(e.message))
  await page.goto(url+'?movement=1&qa')
  await page.waitForFunction(()=>!!window.wushanNext&&!!window.wushan)
  assert(patched||served)
  await page.mouse.move(-10,-10)
  await page.waitForTimeout(520)
  const site=JSON.parse(readFileSync('next/src/site.json'))
  const {photos,metrics}=await page.evaluate(({ledge})=>{
    const next=window.wushanNext,s=next.game(),a=s.p,view=next.actors[0]
    const {anchor,skin:{human}}=view,rig=human.rig,mesh=human.root.getObjectByName('player-skin')
    const scene=next.scene.clone(false),camera=next.camera.clone(),renderer=next.renderer
    scene.fog=null
    next.scene.traverse(o=>{if(o.isHemisphereLight||o.isAmbientLight||o.isDirectionalLight){
      const light=o.clone(false);light.castShadow=false;scene.add(light)
    }})
    const photos={},metrics={}
    const val=v=>Math.round(v*1000)/1000
    const pos=mesh.geometry.attributes.position,index=mesh.geometry.index
    const point=()=>anchor.position.clone().set(0,0,0)
    const rest=Array.from({length:pos.count},(_,i)=>point().fromBufferAttribute(pos,i))
    function capture(name){
      const parent=anchor.parent
      scene.add(anchor)
      const before=anchor.quaternion.clone(),from=anchor.position.clone()
      anchor.position.set(0,0,0);anchor.quaternion.identity();anchor.updateMatrixWorld(true)
      mesh.skeleton.update()
      const verts=rest.map((_,i)=>mesh.getVertexPosition(i,point()))
      const spans={neck:[],arm:[],belt:[],elbow:[]}
      for(let i=0;i<index.count;i+=3)for(let j=0;j<3;j++){
        const p=index.getX(i+j),q=index.getX(i+(j+1)%3)
        const length=rest[p].distanceTo(rest[q])
        if(length<.008)continue
        const {x,y}=rest[p],region=y>1.16&&y<1.48?(Math.abs(x)<.126?'neck':'arm'):y>.91&&y<1.16?(Math.abs(x)<.17?'belt':'elbow'):''
        if(region)spans[region].push(verts[p].distanceTo(verts[q])/length)
      }
      const stats={}
      for(const [id,values] of Object.entries(spans)){
        values.sort((a,b)=>a-b);stats[id]=[.05,.95,.99].map(k=>val(values[Math.floor(values.length*k)]))
      }
      const joints={}
      for(const key of ['hip','thorax','neck','head','armL','sleeveL','handL'])joints[key]=rig[key].position.toArray().map(val)
      metrics[name]={...stats,joints}
      const y=rig.hip.position.y*.91655+.09
      for(const [angle,label] of [[.36,'front'],[2.65,'back']]){
        camera.position.set(2.9*Math.sin(angle),y+.08,2.9*Math.cos(angle))
        camera.lookAt(0,y,0)
        camera.fov=38;camera.aspect=620/660;camera.updateProjectionMatrix()
        renderer.render(scene,camera)
        photos[name+'-'+label]=renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1]
      }
      parent.add(anchor);anchor.position.copy(from);anchor.quaternion.copy(before)
    }
    const tick=(action='',move=0)=>{
      s.step({...next.input.input(s),actions:action?[action]:[],move,yaw:a.yaw})
      next.draw(1/60)
    }
    capture('idle');s.interact(false)
    for(let j=0;j<480&&s.trip;j++){
      s.transfer()
      if(s.trip?.progress>=.51&&!metrics.transfer){next.draw(1/60);capture('transfer')}
    }
    if(s.ride){next.draw(1/60);capture('seated');s.interact(false)}
    for(let j=0;j<480&&s.trip;j++)s.transfer()
    for(let j=0;j<45;j++)tick(j===0?'low':'')
    capture('crouch')
    for(let j=0;j<30;j++)tick(j===0?'low':'')
    for(let j=0;j<27;j++)tick(j===0?'wave':'')
    capture('wave')
    // Isolate the hang pose even in builds without the test wall. Local
    // lip and palm positions use the hold phase in traversal and scramble.
    const edge=point().set(0,1.66,.308)
    const grips=[.138,-.138].map(x=>point().set(x,edge.y,edge.z+.063))
    const hold={kind:'ledge',phase:'hang',grips,edge,height:ledge[4],start:-.239,
      end:.349,drop:0,run:false,travel:0,release:0,strideEnd:0}
    view.pose({hold,time:s.time,dt:1/60,grounded:false,travel:0,speed:0,vy:0,turn:0,crouch:0,
      air:0,vault:.32,sit:0,driving:false,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]})
    capture('hang')
    return {photos,metrics}
  },site)
  for(const [name,img] of Object.entries(photos))writeFileSync(dir+name+'.jpg',Buffer.from(img,'base64'))
  writeFileSync(dir+'metrics.json',JSON.stringify(metrics,null,2))
  for(const [name,{joints,...gaps}] of Object.entries(metrics))console.log(name,gaps,joints.armL)
  assert(metrics.hang&&metrics.seated&&metrics.crouch)
}finally{await browser.close()}

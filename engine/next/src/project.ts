// SPDX-License-Identifier: MIT
import {surfaceFor} from '../../src/content/surface'
import type {Vec} from '../../src/content/schema'
import type {World} from '../../src/kernel/world'
import {wave} from '../../src/kernel/math'
import {HZ} from '../../src/kernel/protocol'
import type {View} from '../../src/view/scene'
import type {HUD} from '../../src/ui/hud'
import {face} from '../../src/systems/facing'
import {embed} from './controls'
import type {CampusBody} from './body'
import type {Person} from './sim'
import {createMovement} from './main'
import {h,site} from './court'
import type {Box} from './ground'

export function startAtCourtyard(w:World){
 const [x,z,yaw]=site.start,a=w.actor
 a.p=[x,h,z];a.yaw=wave(yaw+Math.PI);a.facing=face(a.yaw)
 w.physics.place(a.p)
 w.state.lastSafe=w.view
}

async function overlay(canvas:HTMLCanvasElement){
 const {html,css}=await fetch('movement.json').then(r=>r.json())
 const hud=document.createElement('div')
 hud.id='movement-controls'
 hud.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:4'
 document.body.append(hud)
 const ui=hud.attachShadow({mode:'open'})
 ui.innerHTML='<style>'+css+'header{display:none}#start{display:none}#position{top:108px}</style>'+html
 const guide=ui.querySelector('#guide')!
 const tips=guide.querySelectorAll('p')
 tips[1].textContent='空格跳跃。对准低沿可以翻越，高沿抓稳后再按空格撑上去，C 松手。平地按 C 蹲走，H 招手。'
 tips[2].textContent='车旁 E 驾驶，F 坐后排，Z 切换多排车的座位。W 加速，S 刹车或倒车，A D 转向，空格急刹，H 鸣笛，L 开灯。V 切换视角。E 下车，下车时按住方向键可留门，走近按 X 关门。'
 const p=document.createElement('p')
 p.textContent='五山地图 M，随身手机 P，选车 J，换装 T，静音 U。'
 guide.querySelector('p')!.before(p)
 ui.querySelector('#style')!.setAttribute('title','换装 T')
 ui.querySelector('#sound')!.setAttribute('title','声音 U')
 const style=document.createElement('style')
 style.textContent='#hud #play>:not(#place,#radar,#guide){display:none!important} #hud #play #radar{bottom:100px} #hud.touch #play #radar{top:78px;bottom:auto;left:12px} #movement-controls[hidden]{display:none!important}'
 document.head.append(style)
 embed(ui,canvas)
 return hud
}
export async function connect(w:World,view:View,student:CampusBody){
 const layer=await overlay(view.renderer.domElement)
 const boxes:Box[]=[]
 for(const e of w.def.entities){
   const b=e.body
   if(b?.mode==='fixed'&&b.shape==='box')boxes.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
 }
 const runtime=await createMovement({w,scene:view.scene,renderer:view.renderer,data:surfaceFor(w.def)!,boxes,student})
 // Query only existing residents. Their identity, itinerary and renderer
 // stay with World.society and View.neighbours.
 const neighbours=()=>Object.values(w.state.social?.people??{}).map(a=>({
   x:a.p[0],y:a.p[1],z:a.p[2],crouch:0
 } as Person))
 const input=runtime.input
 let carry=0,ui:HUD|undefined
 const blocked=()=>!!(ui?.paused||ui?.editing||ui?.phone.open||ui?.worldMap.open||view.transit?.active)
 input.blocked=blocked
 function write(initial:boolean):Vec{
   const a=w.actor,s=runtime.game(),p=s.p
   const q:Vec=[p.x,p.y,p.z]
   const delta:Vec=[p.x-a.p[0],p.y-a.p[1],p.z-a.p[2]]
   a.p=q;a.yaw=wave(input.yaw+Math.PI);a.pitch=-input.pitch;a.facing=face(p.yaw+Math.PI)
   a.grounded=p.grounded
   a.v=s.ride?[Math.sin(s.car.yaw)*s.car.speed,0,Math.cos(s.car.yaw)*s.car.speed]:[p.vx,p.vy,p.vz]
   if(initial||Math.hypot(...delta)>2)w.physics.place(q)
   else{w.physics.ensure(q);w.physics.follow(q)}
   return delta
 }
 write(true)
 w.movement={vehicle:()=>runtime.game().vehicleId,tick:(travelled)=>{
   if(travelled){
     const a=w.actor
     runtime.restart()
     const s=runtime.game(),p=s.p
     p.place({x:a.p[0],y:a.p[1],z:a.p[2]});p.last=p.point();input.yaw=p.yaw=wave(a.yaw+Math.PI)
     input.first=false;input.pitch=.196;s.refresh()
   }
   carry+=60
   while(carry>=HZ){
     if(!blocked()){runtime.game().residents=neighbours;runtime.step()}
     carry-=HZ
   }
   return write(false)
 }}
 view.movement=(dt)=>{
   runtime.frame(dt)
   view.camera.copy(runtime.camera)
   view.camera.updateProjectionMatrix()
   view.camera.updateMatrixWorld()
   view.landscape?.focus(w.actor.p,0)
 }
 return {
   attach(hud:HUD){ui=hud;hud.sound.enabled=false},
   overlays(){
     const active=blocked()
     if(active){input.held.clear();input.action=[];input.analog=[0,0]}
     if(layer.hidden!==active)layer.hidden=active
   }
 }
}

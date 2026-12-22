// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {Round} from './match'
import {plane,look,wave} from '../../src/kernel/math'
import {availability,times,locationOf,inGarage,people,stages} from './rules'
import type {CampusChart,Target} from './map'
import {autoOpen} from './flight'

export function display(h:ExtraHost,m:Round,chart:CampusChart){
  const {overlay:el,art:{icon},esc}=h
  el.className='wo-hud'
  el.innerHTML='<div class="wo-pain"></div><div class="wo-bearing"></div><div class="wo-off"></div>'+
    '<div class="wo-left"></div><button class="wo-mini" data-bag="map" aria-label="查看地图"></button>'+
    '<div class="wo-life"></div><div class="wo-clip"></div><div class="wo-focus"></div><div class="wo-prompt"></div>'
  const [pain,bearing,off,left,mini,life,clip,focus,prompt]=Array.from(el.children) as HTMLElement[]
  const {world:w}=h
  let painted=-1,lastMap=-1,previousPhase=''
  // Replacing a pressed button before pointerup swallows its click.
  const drawn=new Map<HTMLElement,string>()
  function update(node:HTMLElement,html:string){
    if(drawn.get(node)===html||node.querySelector('button:active'))return
    node.innerHTML=html
    drawn.set(node,html)
  }
  const hint=(key:string,title:string,op:string,sub:string)=>'<button data-bag="'+op+'"><kbd>'+key+'</kbd><span>'+esc(title)+'<small>'+esc(sub)+'</small></span></button>'
  const bar=(value:number,max:number)=>'<div><i style="width:'+value/max*100+'%"></i></div>'
  function paint(destination?:Target){
    const t=m.clock,a=w.actor,pos=m.you.p
    const hurt=t-m.hitTime,tag=t-m.hitMarked
    pain.style.opacity=String(Math.max(m.outOfBounds?.4:0,.85-hurt*1.8))
    if(hurt<1.2&&m.from>0){
      const arc=wave(a.yaw-look(pos,m.bots[m.from-1].p))*180/Math.PI
      bearing.style.transform='translate(-50%,-50%) rotate('+arc+'deg)';bearing.hidden=false
    }else bearing.hidden=true
    const bead=m.phase==='play'&&h.view.bead(39)
    focus.hidden=!a.device||!!a.riding||m.phase!=='play'
    focus.classList.toggle('hit',tag<.26)
    focus.classList.toggle('aim',!!bead)
    focus.style.left=(bead?bead.x:50)+'%';focus.style.top=(bead?bead.y:50)+'%'
    if(t<painted+.085&&m.phase===previousPhase)return
    previousPhase=m.phase
    painted=t
    const dir=((Math.round(-a.yaw*180/Math.PI)%360)+360)%360
    const name=locationOf(w,pos),air=m.waiting||m.airborne
    const live=m.ports.filter(e=>availability(e,m.age,!!m.items.permit)==='open')
    const r=m.ring
    const lines=m.notes.filter(n=>t-n.at<5.1).slice(0,3).map(n=>'<span>'+esc(n.text)+'</span>').join('')
    update(left,'<section>'+icon('users')+'<b>'+m.living+'</b> / '+people.length+'　'+icon('sight')+'<b>'+m.tags+'</b>　'+icon('open')+' '+Math.min(3,m.searched)+' / 3</section>'+
      '<div>'+(air?'高空航线':esc(name))+'　'+dir+'° '+['北','东北','东','东南','南','西南','西','西北'][Math.round(dir/45)%8]+'</div>'+lines)
    if(t>lastMap+.21){
      lastMap=t;mini.innerHTML=chart.draw({round:m,layer:inGarage(pos)?'lower':'near',pin:destination,mini:true})+'<span><kbd>M</kbd>'+
        (air?'查看航线':r.closing?'撤离关闭':live.length?live.length+' 处可撤离':'查看撤离时间')+'</span>'
    }
    if(air){
      off.innerHTML='<b>离地 '+Math.round(m.altitude)+' m</b><span>'+esc(m.drop.label)+'　'+Math.round(plane(pos,m.drop.p))+' m</span>'+
        '<small>'+(m.waiting?'航行中':m.assisted?'正在引导降落　·　W A S D 可接管':'自由滑翔　·　松开方向键寻找空地')+'</small>'
      life.hidden=clip.hidden=true
      update(prompt,m.waiting?hint('空格','跳出机舱','jump',Math.ceil(m.flightTime-m.flightAge)+' 秒后自动跳伞'):
        m.phase==='fall'?hint('空格','展开降落伞','jump','离地 '+autoOpen+' 米自动开伞'):'<div>滑翔中　·　'+(m.assisted?'正在飞向选定落点':'W A S D 控制落点')+'</div>')
      return
    }
    life.hidden=clip.hidden=false
    const inventory=h.inventory.measure(m.items,m.types)
    const cache=m.closestCache()
    const priority=!destination&&cache&&plane(cache.p,pos)<(m.searched===0?140:60)?cache:undefined
    const next=destination??live.sort((x,y)=>plane(pos,x.p)-plane(pos,y.p))[0]
    const shouldMove=m.outOfBounds||!priority&&!destination&&plane(pos,r.next)>r.target
    const target=shouldMove?r.next:priority?.p??next?.p
    const guide=shouldMove?'进圈':priority?'物资':next?.code?next.code+' 点':destination?.vehicle?'车辆':'标记'
    const bearingTarget=destination&&target===destination.p&&plane(pos,target)>18?
      chart.directions(destination,pos).find(p=>plane(pos,p)>9)??target:target
    const compass=target&&bearingTarget?'<span><i style="transform:rotate('+wave(a.yaw-look(pos,bearingTarget))+'rad)">↑</i>'+
      guide+' '+Math.round(plane(pos,target))+' m</span>':''
    off.classList.toggle('storm',m.outOfBounds)
    off.innerHTML='<b>'+(m.outOfBounds?'圈外掉血':r.moving?'正在缩圈':'距缩圈')+'　'+times(r.seconds)+'</b>'+compass+
      '<small>第 '+r.stage+' / '+(stages.length-1)+' 阶段　'+(inGarage(pos)&&r.stage>=3?'尽快离开车库':r.closing?'留到最后即夺冠':'白圈为下一安全区')+'</small>'
    update(life,'<div><button data-bag="heal"><kbd>1</kbd>'+icon('heart')+'</button>'+bar(m.you.hp,100)+'<b>'+Math.ceil(m.you.hp)+'</b></div>'+
      '<div><button data-bag="armor"><kbd>2</kbd>'+icon('guard')+'</button>'+bar(m.you.guard,75)+'<b>'+m.you.guard+'</b></div>'+
      '<button data-bag="pack"><kbd>B</kbd> 背包 '+inventory.slots+'/10　'+icon('coins')+' '+h.art.number(inventory.value)+'</button>')
    const p=m.prompt(),vehicle=m.vehicle
    const readout=vehicle?'<b>'+esc(vehicle.name)+'</b>　<strong>'+vehicle.speedKmh+'</strong> km/h':
      (m.holstered?'<b>已收枪</b>　':a.device?.feed?'<b>换筒中</b>　':!m.armed?'<b>装备中</b>　':'')+
      '<strong>'+m.clip+'</strong> / 8　'+m.reserves+' 筒'
    const actions=vehicle||a.transition?'':'<button data-bag="holster"><kbd>G</kbd>'+(m.holstered?'拔枪':'收枪')+'</button>'+
      '<button data-bag="vehicle"><kbd>F</kbd>'+(p?.ride?'上车':'找车')+'</button>'
    update(clip,readout+'<small>'+(vehicle?'WASD 驾驶　空格 刹车　E 下车':
      m.holstered?'靠近车辆按 E 上车':'右键 瞄准　左键 发射　R 换筒')+'</small><div>'+actions+
      '<button data-bag="pause"><kbd>Esc</kbd>暂停</button></div>')
    const message=m.port?hint('E','撤离中　'+(m.port.seconds-m.left).toFixed(1)+' 秒','use','留在光圈内 · 再按取消')+bar(m.progress,1):
      p?.op==='ready'?'<div>'+esc(p.title)+'　·　'+esc(p.note)+'</div>':
      p?hint('E',p.title,'use',p.note):priority&&m.age<22?'<div>'+esc(priority.name)+'　·　靠近按 E</div>':m.age<12?'<div>M 查看校园地图与撤离点</div>':''
    update(prompt,message)
  }
  return {paint,dispose(){el.replaceChildren();el.className=''}}
}

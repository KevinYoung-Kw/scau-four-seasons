// SPDX-License-Identifier: MIT
import type {Extension,ExtraHost} from '../../src/app/extraApi'
import {Network,type Lanes,type Drop} from './lanes'
import {CampusChart,type Target} from './map'
import {landingAt} from './flight'
import {plane} from '../../src/kernel/math'
import {loadSkyline} from './skyline'
import {inGarage,people} from './rules'
import {Round} from './match'
import {scenario} from './view'
import {display} from './hud'
import {soundEffects} from './audio'
import {panels} from './panels'
import {bag,catalogue,manage,deploy,finish,PersonalStore,type Tally} from './profile'
import {availability,type Cache,type Pace} from './rules'
import './breakout.css'

declare const __OUTING_LANES__:Lanes

type Screen='lobby'|'storage'|'shop'|'brief'|'help'|'play'|'pack'|'map'|'search'|'pause'|'quit'|'report'|'retry'
export function activate(h:ExtraHost):Extension{
  const {world:w,inventory:inv,notice,panel,overlay}=h,types=catalogue(inv)
  const lanes=new Network(__OUTING_LANES__)
  void loadSkyline()
  const chart=new CampusChart(w,lanes,h.view,()=>{if(active&&['map','brief','lobby'].includes(screen))render()})
  const ui=panels(h,types,lanes,chart)
  let drop:Drop=lanes.drops[Math.floor(Math.random()*lanes.drops.length)]
  let account=new PersonalStore(localStorage,inv,types),screen:Screen='lobby',pace:Pace='quick'
  let active=false,m:Round|undefined,report:Tally|undefined,box:Cache|undefined,selected='',inBox=false
  let layer:'campus'|'lower'|'near'='campus',destination:Target|undefined
  let scene:ReturnType<typeof scenario>|undefined,hud:ReturnType<typeof display>|undefined
  function clear(){
    scene?.dispose();scene=undefined
    hud?.dispose();hud=undefined
    w.activityAllows=undefined
    m=undefined;box=undefined;destination=undefined;report=undefined
  }
  function leave(){clear();active=false;h.exit()}
  function render(){
    const p=account.data
    let body=''
    switch(screen){
      case 'lobby':body=ui.lobby(p,pace,drop);break
      case 'shop':case 'storage':body=ui.warehouse(p,screen,selected);break
      case 'brief':case 'map':body=ui.map(m,layer,drop,destination);break
      case 'help':case 'pause':body=ui.guide(screen==='pause');break
      case 'quit':body=ui.quit();break
      case 'pack':case 'search':body=ui.carry(m!,box,selected,inBox);break
      case 'report':body=ui.result(report!,m!);break
      case 'retry':
        body='<div class="bag-window wo-sheet"><h2>暂时无法保存结算</h2><p>请腾出本地空间后重试。若另一窗口已处理对局，请返回校园。</p><div class="bag-choices">'+
          h.art.button('campus','返回校园','door')+h.art.button('retry','重试保存','reset','main')+'</div></div>'
        break
      case 'play':return
    }
    const y=panel.querySelector('.bag-content,.wo-stops')?.scrollTop??0
    panel.innerHTML=body
    const scroll=panel.querySelector('.bag-content,.wo-stops')
    if(scroll&&y)scroll.scrollTop=y
  }
  function show(next:Screen){
    selected=''
    if(next!=='search'){inBox=false;box=undefined}
    if(next==='map'||next==='brief')layer=m&&inGarage(m.you.p)?'lower':'campus'
    screen=next
    panel.replaceChildren()
    h.modal(next!=='play')
    overlay.hidden=next!=='play'
    if(next!=='play')render()
  }
  function settle(){
    if(!m?.result||report)return
    try{
      const f=m.result
      m.signal(f.end==='champion'||f.end==='extract'?'tag':'empty')
      report=account.write(p=>finish(p,f,inv,types))
      show('report')
    }catch(e){show('retry');notice((e as Error).message)}
  }
  function back(){
    if(screen==='lobby'){leave();return}
    if(screen==='report'){clear();show('lobby');return}
    if(screen==='retry'){settle();return}
    if(screen==='play'){show('pause');return}
    show(m?'play':'lobby')
  }
  function start(){
    if(m||screen!=='lobby'||account.data.active)return
    const seed=crypto.getRandomValues(new Uint32Array(1))[0]
    const id=Date.now().toString(36)+'-'+seed.toString(36)
    try{
      h.resetForActivity()
      const items={...account.data.loadout}
      m=new Round(w,lanes,inv,types,id,items,pace,seed,notice,drop)
      m.onSound=soundEffects(h)
      scene=scenario(h,m);hud=display(h,m,chart)
      account.write(p=>deploy(p,id))
      show('play')
      hud.paint()
    }catch(e){clear();show('lobby');notice((e as Error).message)}
  }
  function use(){
    if(!m||screen!=='play')return
    const found=m.interact()
    if(!found)return
    box=found;inBox=true
    show('search')
  }
  function inventoryAction(op:string,id:string){
    if(!m||m.phase!=='play'||(screen!=='search'&&screen!=='pack'))return
    if(op==='own'||op==='stash'){selected=id;inBox=op==='stash'}
    if(op==='consume'&&!m.consume(id))notice('当前无法使用')
    if(op==='discard'&&!m.discard(id))notice('请面向一块空地')
    if(box){
      if(op==='take'&&!inv.moveItems(box.items,m.items,id,1,types,bag))notice('背包空间不足')
      if(op==='leave'&&!inv.moveItems(m.items,box.items,id,1,types,{slots:100,grams:100000}))notice('物资点已满')
      if(op==='gather'){
        const count=inv.collect(box.items,m.items,types,bag)
        if(!Object.keys(box.items).length){show('play');notice('已装入 '+count+' 件物品');return}
        notice('已装入 '+count+' 件，剩余物品超出容量')
      }
      if(!Object.keys(box.items).length)inBox=false
    }
    render()
  }
  function execute(op:string,id=''){
    switch(op){
      case 'campus':if(!m||m.result)leave();return
      case 'back':back();return
      case 'lobby':if(!m||m.result){clear();show('lobby')}return
      case 'storage':case 'shop':case 'brief':case 'help':if(!m)show(op);return
      case 'pace':if(id==='standard'||id==='quick')pace=id;render();return
      case 'buy':case 'sell':case 'equip':case 'return':
        notice(account.write(p=>manage(p,inv,types,op,id)));render();return
      case 'select':selected=id;render();return
      case 'recover':
        account.write(p=>finish(p,{id:p.active!,end:'quit',place:people.length,tags:0,seconds:0,exit:'中断',items:{},searched:0},inv,types))
        render();return
      case 'retry':settle();return
      case 'start':start();return
      case 'lower':case 'ground':case 'near':layer=op==='ground'?'campus':op;render();return
      case 'holster':if(screen==='play')m?.toggleWeapon();return
      case 'vehicle':{
        if(!m||m.phase!=='play'||w.actor.transition||screen!=='map'&&screen!=='play')return
        if(screen==='play'){
          if(w.actor.riding){use();return}
          const nearby=w.rideFocus()
          if(nearby?.ready){m.board(nearby.vehicle.id);return}
          if(nearby){notice('靠车太近或有遮挡，退半步或换到另一侧上车');return}
        }
        const spot=m.nearestVehicle(id?decodeURIComponent(id):undefined)
        if(!spot){notice('这一层没有找到可用车辆');return}
        destination=spot
        if(screen==='map'){
          layer=inGarage(spot.p)?'lower':'near'
          render()
        }
        notice('已标记 '+spot.title+' · '+Math.round(plane(w.actor.p,spot.p))+' 米')
        return
      }
      case 'unpin':destination=undefined;render();return
      case 'drop':
        if(!m){drop=lanes.drops.find(d=>d.key===id)??drop;render()}
        return
      case 'pin':
        if(m){
          const e=m.ports.find(x=>x.code===id)
          if(e&&availability(e,m.age,!!m.items.permit)==='closed'){notice('此撤离点已关闭');return}
          destination=e===destination?undefined:e
        }
        layer=id==='B'?'lower':'campus';render();return
      case 'map':case 'pause':case 'pack':
        if(m&&!m.result&&screen==='play')show(op);return
      case 'jump':if(screen==='play')m?.jump();return
      case 'use':use();return
      case 'armor':case 'heal':if(screen==='play')m?.quickUse(op==='armor');return
      case 'quit':if(screen==='pause')show('quit');return
      case 'abandon':if(m&&screen==='quit'){m.end('quit');settle()}return
      default:inventoryAction(op,id)
    }
  }
  function act(operation:string){
    if(!active)return
    const [op,id]=operation.split(':')
    try{execute(op,id)}catch(e){notice((e as Error).message)}
  }
  function clicked(e:Event){
    const button=(e.target as Element).closest<HTMLElement>('[data-bag]')?.dataset.bag
    if(button){act(button);return}
    const svg=(e.target as Element).closest<SVGSVGElement>('.wo-map')
    if(!svg||!(e instanceof MouseEvent)||!['map','brief','lobby'].includes(screen)||layer==='lower'&&screen==='map')return
    const matrix=svg.getScreenCTM()
    if(!matrix)return
    const {x,y:z}=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
    const [u,v,width,height]=lanes.data.area
    if(x<u||x>u+width||z<v||z>v+height)return
    const site=landingAt(w,lanes,x,z)
    if(!site){notice('附近没有合适的空地，请点选校内道路或地标');return}
    if(m)destination={title:site.label.replace('自选落点','自选标记'),p:site.p}
    else drop=site
    render()
  }
  function blur(){if(active&&screen==='play')show('pause')}
  function hidden(){if(document.hidden)blur()}
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',hidden)
  panel.addEventListener('click',clicked);overlay.addEventListener('click',clicked)
  return {
    key(ev){
      if(!active)return false
      const key=ev.code
      if(screen!=='play'){
        if(!ev.repeat){
          if(key==='Escape'||key==='KeyP'||key==='KeyB'&&m||key==='KeyM'&&screen==='map')back()
          else if(screen==='search'&&key==='KeyF')act('gather')
          else if(screen==='search'&&key==='KeyE')back()
        }
        return true
      }
      const control=key==='KeyG'?'holster':key==='KeyF'?'vehicle':key==='KeyE'?'use':key==='KeyB'||key==='Tab'?'pack':key==='KeyM'?'map':
        ['Escape','KeyP','KeyH'].includes(key)?'pause':
        key==='Space'&&m?.phase!=='play'?'jump':key==='Digit1'?'heal':key==='Digit2'?'armor':''
      if(!control)return false
      if(!ev.repeat)act(control)
      return true
    },
    handle(action){
      if(action==='open'&&!active){
        account=new PersonalStore(localStorage,inv,types)
        active=true;show('lobby');return true
      }
      if(!active)return false
      if(screen!=='play'){if(action==='escape'||action==='phone-back')back();return true}
      if(action==='use'||action==='jump'&&m?.phase!=='play'){act(action);return true}
      if(['escape','help','phone','cancel'].includes(action)){act('pause');return true}
      if(action==='drop'||action==='lift'){act('holster');return true}
      if(action==='map'||action==='minimap'){act('map');return true}
      if(action==='open-bag'||action==='backpack'){act('pack');return true}
      return !['camera','lock','jump','crouch','activate','aim','device-alt','shoot','sound','pace','bell','dismount','right'].includes(action.split(':')[0])
    },
    beforeStep(){if(screen==='play')m?.before()},
    afterStep(events){
      if(!m||screen!=='play')return
      m.after(events)
      if(m.result)settle()
      else if(destination?.vehicle&&w.actor.riding)destination=undefined
      else if(destination?.code&&availability(m.ports.find(e=>e.code===destination?.code)!,m.age,!!m.items.permit)==='closed'){
        destination=undefined;notice('标记的撤离点已关闭')
      }
    },
    draw(dt){if(m&&screen==='play'){scene?.draw(dt);hud?.paint(destination)}},
    status(){return structuredClone({screen,pace,drop,drops:lanes.drops,profile:account.data,match:m?.status(),report,selected,box:box?.uid,destination:destination?.code??destination?.vehicle})},
    dispose(){
      if(active)leave()
      chart.dispose()
      panel.removeEventListener('click',clicked);overlay.removeEventListener('click',clicked)
      window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',hidden)
    }
  }
}

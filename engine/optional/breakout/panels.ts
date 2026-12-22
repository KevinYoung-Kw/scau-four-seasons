// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {Item,Catalog,Stock} from '../../src/systems/inventory'
import type {Round} from './match'
import {times,type Cache,type Pace} from './rules'
import {bag,locker,prep,cost,storeIds,type Profile,type Tally} from './profile'
import {CampusChart,departures,type Target} from './map'
import type {Network,Drop} from './lanes'

const produce=(t:Item)=>{
  if(t.kind==='guard')return '增加 '+t.power+' 点防护，最多 75 点。'
  if(t.power)return '恢复 '+t.power+' 点体力，最多 100 点。'
  if(t.kind==='pass')return '从地下车库 B 点撤离时消耗一张。'
  if(t.kind==='refill')return '用完免费补充筒后，按 R 换筒时自动使用。'
  return '撤离后留作收藏，或在储物柜中售出。'
}
const shopList=Object.fromEntries(storeIds.map(id=>[id,1]))
export function panels(h:ExtraHost,types:Catalog,net:Network,chart:CampusChart){
  const {art:{button,icon,grid,detail,metrics,close,number},esc,inventory:inv}=h
  const wallet=(p:Profile)=>'<div class="wo-wallet">'+icon('coins')+number(p.credits)+'<small>积分</small></div>'
  const gear=(p:Profile)=>'<section class="wo-ready"><h3>出发包</h3>'+metrics(p.loadout,types,prep)+grid(p.loadout,types,'',4,'return')+'</section>'
  const row=(heading:string,value:string)=>'<div><small>'+heading+'</small><b>'+value+'</b></div>'
  const badge=(v:number)=>'<span class="wo-cash">'+icon('coins')+number(v)+'</span>'
  const headline=(label:string,verb:string='back')=>'<header><div><small>五山突围　 /　单人训练</small><h2>'+label+'</h2></div>'+close(verb,'返回')+'</header>'
  const wrap=(title:string,body:string,footer='',cls='')=>'<div class="bag-window wo-sheet '+cls+'">'+headline(title)+body+(footer?'<footer>'+footer+'</footer>':'')+'</div>'
  function lobby(p:Profile,pace:Pace,drop:Drop){
    const title=p.active?'上次对局中断':'全校突围'
    const brief='<div class="wo-guide"><div><b>01　选择落点</b><small>在地图上点选落点，跟随航线自动跳伞，或按空格提前跳出。</small></div>'+
      '<div><b>02　搜索补给</b><small>搜索三处物资并成功带回，额外获得 600 积分。</small></div>'+
      '<div><b>03　撤离或夺冠</b><small>光圈内确认并停留，或在缩圈中留到最后。</small></div></div>'
    return '<div class="wo-lobby"><header><div class="wo-wordmark">'+icon('peak')+'<div><small>WUSHAN　 /　单机训练</small><h2>五山突围</h2></div></div>'+
      wallet(p)+button('campus','回到校园','door')+'</header><div class="wo-columns"><section class="wo-atlas"><div class="wo-chart">'+
      chart.draw({drop,poster:true})+'</div><div class="wo-legend"><span>推荐落点</span><span>本局落点</span><small>3.2 × 1.98 km</small></div>'+
      '<div class="wo-place"><small>选定落点　/　点击地图更改</small><h3>'+esc(drop.label)+'</h3><p>全校 10 个片区　·　12 处撤离点　·　6 轮缩圈</p></div>'+
      '<div class="wo-record">'+row('出发',number(p.runs))+row('成功带回',number(p.escaped))+row('夺冠',number(p.titles))+row('收藏',p.found.length+' / '+types.size)+'</div></section>'+
      '<section class="wo-sheet wo-console"><div class="wo-headline"><div><small>24 人　 /　1 名玩家 · 23 名 AI</small><h2>'+title+'</h2></div>'+button('help','操作','help')+'</div>'+
      (p.active?'<p>若其他窗口仍在对局，请回到原窗口继续。若已关闭原窗口，可放弃上局重新出发。上局出发包将丢失。</p>'+button('recover','确认放弃上局','reset','main'):
      '<nav>'+button('pace:quick','快速局 · 11 分钟','fast',pace==='quick'?'main':'')+button('pace:standard','标准局 · 24 分钟','timer',pace==='standard'?'main':'')+'</nav>'+
      brief+'<div class="wo-actions">'+button('storage','整备与仓库','locker')+button('shop','补给店','shop')+button('brief','选择落点','map')+'</div>'+
      '<div class="wo-launch"><small>'+icon('bag')+'　出发包 '+inv.measure(p.loadout,types).slots+' / 4　·　落地自带发射器及两筒补给</small>'+
      button('start','开始'+(pace==='quick'?'快速局':'标准局'),'plane','main')+'</div>')+
      '<div class="wo-footnote">出局或中途放弃将失去随身物资，校园背包和仓库不受影响。</div></section></div></div>'
  }
  function warehouse(p:Profile,mode:string,selected:string){
    const shop=mode==='shop',items=shop?shopList:p.locker
    const id=items[selected]?selected:Object.keys(items)[0],t=types.get(id)
    const controls=!t?'':shop?button('buy:'+id,'购入一件 · '+number(cost(types,id)),'shop','main',p.credits<cost(types,id)):
      button('equip:'+id,'装入出发包','plus','main',!inv.room(p.loadout,id,types,prep))+button('sell:'+id,'售出一件 · '+number(t.price),'sell')
    return wrap(shop?'补给店':'赛前整备','<div class="wo-line"><nav>'+button('storage','储物柜','locker',shop?'':'main')+button('shop','补给店','shop',shop?'main':'')+'</nav>'+wallet(p)+'</div>'+
      '<div class="bag-content"><section class="bag-bins">'+(shop?'<b>所购物品先放入储物柜</b>':metrics(items,types,locker))+
      grid(items,types,id,shop?0:8)+'</section><section class="bag-side">'+detail(t)+(t?'<p>'+produce(t)+'</p>':'')+
      '<div class="bag-choices">'+controls+'</div>'+gear(p)+'</section></div>',
      icon('bag')+'点击出发包中的物品放回仓库。 <span></span>'+button('back','整备完成','check','main'),'wo-warehouse')
  }
  function carry(m:Round,box:Cache|undefined,selected:string,inBox:boolean){
    const source=box&&inBox?box.items:m.items
    const id=source[selected]?selected:Object.keys(source)[0],t=types.get(id)
    const take=!!box&&inBox
    const tools=t?take?button('take:'+id,'拿取一件','plus','main',!inv.room(m.items,id,types,bag)):
      (t.power?button('consume:'+id,'使用','heart','main',m.you[t.kind==='guard'?'guard':'hp']>=(t.kind==='guard'?75:100)):'')+
        (box?button('leave:'+id,'放回物资点','box'):button('discard:'+id,'放到地上','drop')):''
    const content='<div class="bag-content"><section class="bag-bins">'+
      (box?'<div class="wo-line"><b>附近 · '+inv.measure(box.items,types).count+' 件</b>'+button('gather','全部拾取　F','open','main',!Object.keys(box.items).length)+'</div>'+
        grid(box.items,types,take?id:'',4,'stash'):'')+
      '<div class="wo-line"><b>随身物资</b>'+badge(inv.measure(m.items,m.types).value)+'</div>'+metrics(m.items,types,bag)+grid(m.items,types,take?'':id,10,'own')+'</section>'+
      '<section class="bag-side">'+detail(t)+(t?'<p>'+produce(t)+'</p>'+badge(t.price):'')+'<div class="bag-choices">'+tools+'</div>'+
      '<div class="wo-meta">体力 '+m.you.hp+'/100　防护 '+m.you.guard+'/75<br>搜过 '+m.searched+' 处物资　·　淘汰 '+m.tags+' 人</div></section></div>'
    return wrap(box?esc(box.name):'对局背包',content,icon('timer')+'单机已暂停　·　带回后入库 <span></span>'+button('back','继续对局　Esc','play','main'),'wo-carry')
  }
  function map(m:Round|undefined,layer:'campus'|'lower'|'near',drop:Drop,dest?:Target){
    const legend=!m?'点击校内空地或选择地标，会自动寻找附近可安全落地的位置。':layer==='lower'?'车库从东侧坡道进入，B 点需要车库通行券。':
      '橙点是物资，白圈是下一安全区。切到周边或地库，点蓝方块标记车辆。'
    const controls=button('ground','全校','map',layer==='campus'?'main':'')+
      button('near','周边','point',layer==='near'?'main':'')+(m?button('lower','地库','car',layer==='lower'?'main':''):'')
    const findRide=m?.phase==='play'&&!m.vehicle?'<button class="wo-stop" data-bag="vehicle"><strong>'+icon('car')+'</strong><span><b>找最近的车</b><small>同层停放的车辆　·　F</small></span></button>':''
    const choices=m?findRide+departures(m.ports,m,dest):net.drops.map((d,i)=>
      '<button class="wo-stop'+(d.key===drop.key?' chosen':'')+'" data-bag="drop:'+d.key+'"><strong>'+String(i+1).padStart(2,'0')+
      '</strong><span><b>'+esc(d.label)+'</b><small>'+esc(h.world.space.navigation.outdoor!.roads.district(d.p[0],d.p[2])[1])+'</small></span></button>').join('')
    const title=m?dest?'已标记　'+esc(dest.title):'选择撤离点或点击地图标路':'落点　'+esc(drop.label)
    return wrap(m?'校园地图':'选择落点','<div class="wo-map-grid"><div class="wo-map-panel">'+
      '<div class="wo-switch">'+controls+'</div>'+chart.draw({round:m,drop,layer,pin:dest})+
      '<p>'+legend+'</p></div><section><h3>'+title+'</h3><div class="wo-stops">'+choices+'</div></section></div>',
      (m?dest?button('unpin','取消标记','reset'):'<small>进入绿色光圈按 E 确认撤离</small>':'<small>选择后回到准备区，可再调整出发包</small>')+
      '<span></span>'+button('back',m?'继续对局':'确认落点',m?'play':'point','main'),'wo-routes')
  }
  function result(r:Tally,m:Round){
    const win=r.end==='champion',ok=win||r.end==='extract'
    const title=win?'夺冠归来':ok?'成功撤离':r.end==='out'?'本局出局':'已放弃对局'
    const reason=win?'最后一名在场选手 · 获得联赛金章':ok?esc(r.exit)+' · 物资已存入储物柜':r.end==='out'?'出局原因 · '+esc(r.exit):'主动离场'
    return '<div class="bag-window wo-sheet wo-report"><header><div><small>赛后记录　 /　'+times(r.seconds)+'</small><h2>'+title+'</h2></div>'+icon(win?'trophy':ok?'flag':'reset')+'</header>'+
      '<p>'+reason+'</p><div class="wo-record">'+row(ok&&!win?'离场时在场':'名次',String(r.place))+row('搜索',String(m.searched))+row('淘汰',String(r.tags))+
      row('物资估值',number(r.value))+row('积分','+'+number(r.bonus))+'</div>'+
      (ok?'<b>本次带回'+(r.task?'　·　搜集任务已完成':'')+'</b>'+grid(r.finds,types,'',0,'review')+(r.value?'':'<p>空包归来</p>'):
      '<p>本次携带的物资已遗失。可从储物柜重新整备，或轻装出发。</p>')+
      '<footer>'+button('campus','返回校园','door')+'<span></span>'+button('lobby','返回准备区','reset','main')+'</footer></div>'
  }
  function guide(paused:boolean){
    const keys=[['W A S D','移动或滑翔'],['空格','跳伞、开伞或跳跃'],['E','搜索、撤离或上下车'],['B','对局背包'],['M','地图与撤离点'],['G','收枪或拔枪'],['F','找车、上下车或全部拾取'],['W A S D / 空格','驾驶或刹车'],['右键 / Q','按住瞄准'],['左键 / Enter','发射彩弹'],['R','换补充筒'],['1 / 2','恢复体力或补充防护'],['Shift / N','快跑或下蹲'],['Esc','返回或暂停']]
    return wrap(paused?'对局已暂停':'操作指南','<div class="wo-help">'+keys.map(([k,n])=>'<div><kbd>'+k+'</kbd>'+n+'</div>').join('')+'</div>'+
      '<p>不操作时会自动跳伞、开伞并滑向选定落点。用 WASD 可切换为自由滑翔。按 M 规划路线，第四轮前离开地库。坚持到最后自动带回物资。关闭页面会中断对局。</p>',
      (paused?button('quit','放弃对局','door'):'')+'<span></span>'+button('back',paused?'继续对局':'知道了','play','main'))
  }
  function quit(){
    return wrap('放弃本次对局？','<p>带入和拾取的物资都会遗失，储物柜和日常背包不受影响。</p>',button('abandon','确认放弃','door')+'<span></span>'+button('back','继续对局','play','main'))
  }
  return {lobby,warehouse,carry,map,result,guide,quit}
}

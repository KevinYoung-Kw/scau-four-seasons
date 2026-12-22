// SPDX-License-Identifier: MIT
import type {GameMarket} from '../app/market'
import {compareVersions,sizeText,type AppInfo} from '../app/marketSpec'
import {ico,esc} from './icons'
import {mark,appTile} from './appMarks'
import {row} from './controls'

const action=(key:string,title:string,kind='',disabled=false)=>
  '<button type="button" class="store-button '+kind+'" data-action="market-'+esc(key)+'"'+
    (disabled?' disabled':'')+'>'+esc(title)+'</button>'
const installFile=(m:GameMarket)=>'<div class="store-file">'+
  '<button type="button" data-action="market-file"'+(m.busy||!m.indexReady||m.storageError?' disabled':'')+'>'+
  ico('load')+'从文件安装</button><span>.wspack</span></div>'

export function shortcuts(m:GameMarket,album:boolean){
  const app=m.ready[0]
  return appTile('market','bag','应用市场')+(app?appTile('launch:'+app.id,'game',app.name,'playable'):
    album?appTile('album','camera','相册'):appTile('wallpapers','phone','壁纸'))
}
export function marketAction(m:GameMarket,command:string,id:string,file:HTMLInputElement){
  switch(command){
    case 'discover':
    case 'installed':
      m.tab=command;m.confirm=m.error=m.statusText=''
      m.onChange('state')
      if(command==='discover'&&!m.offers.length)void m.refresh()
      break
    case 'file':file.click();break
    case 'refresh':void m.sync();void m.refresh();break
    case 'cancel':m.cancel();break
    case 'get':void m.get(id);break
    case 'open':void m.launch(id);break
    case 'remove':void m.remove(id);break
    case 'legacy':void m.clearOld();break
    case 'keep':m.confirm='';m.onChange('state');break
  }
}
export function appRows(m?:GameMarket){
  if(!m)return ''
  return row('market','bag','应用市场','浏览、安装和管理可选玩法')+
    m.ready.map(a=>row('launch:'+a.id,'game',a.name,'已安装 · '+a.controls,ico('play'))).join('')
}
function game(m:GameMarket,item:AppInfo){
  const id=item.id,local=m.installed.find(a=>a.id===id)
  const remote=m.offers.find(a=>a.id===id)
  const active=local&&m.allowed(local)&&!m.broken(local)
  const offered=remote&&m.allowed(remote)
  const job=m.job?.id===id?m.job:undefined
  const update=local&&offered&&remote.hash!==local.hash&&(!m.allowed(local)||compareVersions(remote.version,local.version)>=0)
  const confirm=m.confirm===id
  let controls='',message=''
  if(job){
    const text=job.phase==='download'?'正在下载':job.phase==='check'?'正在校验':job.phase==='write'?'正在安装':
       job.phase==='remove'?'正在卸载':'正在启动'
    controls='<div class="store-progress" role="status"><span>'+text+'</span>'+
      (job.phase==='download'?'<b>'+job.percent+'%</b><progress max="100" value="'+job.percent+'"></progress>':'')+'</div>'+
      (job.phase==='download'?action('cancel','取消'):'')
  }else if(confirm){
    message='卸载将释放 '+sizeText(local?.bytes??0)+'，本机会保留你的玩法进度。'
    controls=action('keep','保留')+action('remove:'+id,'确认卸载','danger')
  }else{
    if(local){
      if(active)controls+=action('open:'+id,'打开','primary',m.busy)
      else message=m.broken(local)?'本地文件损坏，请重新安装。':'已安装版本与当前校园不兼容。'
    }
    if(offered&&(!local||update||!active&&local.hash===remote.hash)){
      controls+=action('get:'+id,update?'更新':local?'重新安装':'安装',active?'':'primary',m.busy||!m.indexReady||!!m.storageError)
    }else if(!local)message='请更新基础版后再安装。'
    if(local&&m.tab==='installed')controls+=action('remove:'+id,'卸载','quiet',m.busy)
    if(local&&m.tab==='discover'&&!update&&active)controls+=action('installed','管理','quiet',m.busy)
  }
  const cover=remote?.cover&&m.covers.get(remote.cover)
  const art=cover?'<div class="store-cover"><img src="'+cover+'" alt=""></div>':''
  const badge=local?(active?'已安装':'待修复'):'可选玩法'
  const size=m.tab==='installed'&&local?local.bytes:item.bytes
  return '<article class="store-card" data-app-id="'+esc(id)+'">'+art+
    '<div class="store-sheet"><div class="store-name">'+mark('playable')+'<div><strong>'+esc(item.name)+'</strong>'+
    '<small>'+badge+' · v'+esc(item.version)+' · '+sizeText(size)+'</small></div></div>'+
    (m.tab==='discover'?'<div class="store-features">'+item.features.map(t=>'<span>'+esc(t)+'</span>').join('')+
      '</div><p>'+esc(item.summary)+'</p>':'')+
    '<div class="store-platform">'+ico('keys')+esc(item.controls)+
      (update&&m.tab==='installed'?' · 更新至 v'+esc(remote.version)+'（'+sizeText(remote.bytes)+'）':'')+'</div>'+
    (message?'<p class="store-note">'+esc(message)+'</p>':'')+
    '<div class="store-actions">'+controls+'</div></div></article>'
}

export function marketPage(m?:GameMarket){
  if(!m)return '<p>当前世界不支持应用市场。</p>'
  const discover=m.tab==='discover'
  const rows=discover?m.offers:m.installed
  const tab=(key:string,label:string)=>'<button data-action="market-'+key+'" aria-pressed="'+
    (m.tab===key)+'">'+label+'</button>'
  const info=m.error||m.storageError||m.statusText
  const pending=!m.indexReady||discover&&m.loading
  const blank=pending?'正在读取…':discover?(m.online?'暂时没有可安装的玩法':'离线版支持从文件安装'):
    '还没有安装玩法'
  const offline='打开网页版即可从服务器安装。离线版可以直接选择本机的 .wspack 文件。'
  const legacy=m.hiddenLegacy?'<aside class="store-legacy"><p>检测到旧版手动安装文件。请按当前地图重新安装，原有仓库和进度会自动沿用。</p>'+
    '<div class="store-actions">'+(m.confirm==='legacy'?action('keep','保留'):'')+
    action('legacy',m.confirm==='legacy'?'确认清理':'清理旧安装文件','quiet',m.busy)+'</div></aside>':''
  const summary=pending?'读取中':m.installed.length?m.installed.length+' 个 · '+sizeText(m.installedBytes):'基础版'
  return '<section class="market-app"><nav>'+tab('discover','发现')+tab('installed','已安装 '+m.installed.length)+
    '</nav>'+(info?'<div class="store-flash'+(m.error||m.storageError?' warning':'')+'" role="status">'+esc(info)+'</div>':'')+
    (discover&&m.networkError?'<div class="store-flash warning">'+esc(m.networkError)+'</div>':'')+
    (rows.length?rows.map(a=>game(m,a)).join(''):'<div class="store-empty">'+mark('market')+'<b>'+blank+'</b>'+
      (!pending&&m.online&&!discover?action('discover','去发现玩法'):'')+'</div>')+
    (!m.online?'<p class="store-about">'+offline+'</p>':'')+
    '<div class="store-management"><div class="store-stat"><span>本机玩法</span><b>'+summary+'</b></div>'+
    installFile(m)+'</div>'+legacy+
    '<div class="store-caption"><span>'+(m.online?'按需安装 · 本机保存':'离线模式')+'</span>'+
    (m.online?action('refresh',m.loading?'刷新中':'刷新','link',m.loading||m.busy):'')+'</div></section>'
}

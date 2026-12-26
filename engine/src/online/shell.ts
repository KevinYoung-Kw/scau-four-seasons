// SPDX-License-Identifier: MIT
import {ico} from '../ui/icons'
import {studentButton,studentPage} from './student'
import {btn,pictogram,row} from './labels'

export type Page='student'|'home'|'join'|'public'|'connection'|'dial'|'room'|'share'|'manage'|'leave'
const title=(text:string)=>'<h2>'+text+'</h2>'
const kicker=(text:string)=>'<div class="wl-kicker">'+text+'</div>'
const field=(id:string,label:string,max:number,hint:string)=>'<label for="wl-'+id+'">'+label+'</label>'+
  '<input id="wl-'+id+'" placeholder="'+hint+'" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="'+max+'">'
const pages:Record<Page,string>={
  student:studentPage,
  home:kicker('局域网联机')+'<h1>五山同行</h1>'+
    '<div class="wl-nav">'+row('create','invite','创建好友房','最多 6 人')+
    row('enter','ticket','加入好友房')+row('public','friends','公共大厅')+'</div>',
  join:kicker('好友邀请')+title('加入好友房')+
    '<div class="wl-form"><div id="wl-received"></div><div id="wl-manual">'+field('code','邀请链接或邀请码',768,'粘贴朋友发来的邀请')+'</div>'+
    btn('join','加入房间'+ico('next'),'wl-primary')+
    '<p id="wl-join-tip">和朋友打开同一台房间服务，再用邀请加入。</p></div>',
  public:kicker('局域网联机')+title('公共大厅')+
    '<div id="wl-filters" role="group" aria-label="按活动筛选"></div>'+
    '<div class="wl-meta"><span id="wl-total" role="status"></span>'+btn('refresh',ico('right')+'刷新','wl-text')+'</div>'+
    '<div id="wl-halls"></div><div id="wl-making"></div><p class="wl-caption">公开房对同一服务里的玩家可见。</p>',
  connection:kicker('联机设置')+title('房间服务')+
    '<div id="wl-start" class="wl-form" hidden></div><div id="wl-manual-service" class="wl-form">'+field('address','服务地址',260,'ws:// 或 wss://')+
    '<div class="wl-row">'+btn('reset-address','恢复默认','wl-text')+btn('save-address','使用此地址'+ico('check'),'wl-primary')+'</div>'+
    '<div id="wl-instructions"></div></div>',
  dial:'<div class="wl-pending" role="status">'+ico('radio')+title('正在连接')+
    '<p>等待房间回应…</p>'+btn('stop','取消连接','wl-secondary')+'</div>',
  room:'<div class="wl-party"><div id="wl-room-name"></div>'+
    '<section id="wl-people" aria-label="同伴"><div id="wl-friends"></div>'+
    '<div class="wl-row wl-social">'+btn('share',ico('invite')+'邀请朋友','wl-primary')+
      btn('wave',ico('hand')+'招手','wl-secondary')+'</div></section></div><div class="wl-playlist">'+
    '<div class="wl-kicker" id="wl-now">一起玩</div>'+
    '<div id="wl-choices">'+
     '<div class="wl-venue">'+pictogram('badminton')+'<div><strong>羽毛球</strong><small>综合体育馆 · 四楼</small></div>'+
     '<div class="wl-modes">'+btn('bird','单打')+btn('doubles','双打','','羽毛球双打，缺人由同学补位')+btn('spar','陪练','','和阿澄练习羽毛球')+'</div></div>'+
     '<div class="wl-venue">'+pictogram('football')+'<div><strong>五人制足球</strong><small>六一运动场</small></div>'+
     '<div class="wl-modes">'+btn('pair','同队','','同队踢球')+btn('duel','对阵','','足球对阵')+btn('drill','练习','','单人足球练习')+'</div></div>'+
    '</div><div id="wl-session"></div><div id="wl-errand"></div></div>',
  share:kicker('私人邀请')+title('邀请朋友')+
    '<div id="wl-share-view"><div id="wl-qr" role="img" aria-label="好友房邀请二维码"></div><div class="wl-form">'+
    '<strong id="wl-share-name"></strong><p id="wl-share-help"></p>'+
    btn('copy',ico('copy')+'复制邀请','wl-primary')+
    '<input id="wl-copy" aria-label="长按复制邀请" autocapitalize="off" readonly hidden>'+
    '</div></div>',
  manage:kicker('房主')+title('房间管理')+'<div id="wl-controls"></div>',
  leave:kicker('五山同行')+title('退出房间？')+'<p id="wl-depart"></p><div class="wl-row wl-actions">'+
    btn('stay','留下','wl-primary')+btn('exit-room','确认退出','wl-secondary')+'</div>'
}

function menu(){
 const all=Object.entries(pages).map(([k,v])=>'<div class="wl-page" data-sheet="'+k+'" hidden>'+v+'</div>').join('')
 return '<div id="wl-glass" hidden><section id="wl-panel" role="dialog" aria-modal="true" aria-label="五山同行">'+
   '<div class="wl-illustration" aria-hidden="true"><img id="wl-campus" alt="" decoding="async">'+
    '<div class="wl-glow"></div><img id="wl-duo" alt="" decoding="async"><div class="wl-grain"></div></div>'+
   '<div class="wl-shade"></div>'+
   '<header class="wl-head"><div class="wl-mark"><img id="wl-script" alt="游历五山"><span>游历五山</span></div>'+
    '<span id="wl-state" role="status"></span>'+studentButton+'</header>'+
   '<div id="wl-content">'+all+'</div>'+
   '<footer class="wl-foot"><div id="wl-utilities">'+btn('settings',ico('settings')+'房间服务','wl-text')+btn('leave',ico('leave')+'退出房间','wl-text')+
    '</div><div class="wl-key-guide" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd id="wl-key-ok">Enter</kbd> 确认</span></div>'+
    btn('back','<kbd id="wl-key-back">Esc</kbd>'+ico('back')+'<span>返回</span>','wl-back wl-text')+'</footer>'+
   '<div id="wl-error" role="status" aria-live="polite" hidden></div></section></div>'
}

export function buildDom(){
 const root=document.createElement('div')
 root.id='wushan-link'
 root.innerHTML=
   '<div id="wl-say" hidden role="status" aria-live="polite"></div>'+
   '<div id="wl-match" hidden>'+
     '<div id="wl-score"></div><div id="wl-cue" aria-live="polite"></div><canvas id="wl-pitch" width="228" height="338" hidden></canvas>'+
     '<div id="wl-timing" role="meter" aria-label="射门力度" hidden></div><div id="wl-help"></div>'+
     '<div id="wl-move" class="game-stick"><i></i></div><div id="wl-shots" class="game-actions"></div>'+
     '<div id="wl-exit"></div><div id="wl-result" hidden></div></div>'+menu()
 document.body.appendChild(root)
 return root
}

/** The loading reel is removed before the first player action. Retain only
 * its three source references. The offline version can use the same data
 * URLs without embedding second copies or decoding art during solo play. */
export function keepArt(root:HTMLElement){
  const assets=[
    ['campus','.ws-team .ws-back img'],['duo','.ws-team .ws-hero img'],['script','.ws-title img']
  ].map(([name,query])=>{
    const asset=document.querySelector<HTMLImageElement>('#boot '+query)
    return [name,asset?.dataset.plate||asset?.getAttribute('src')]
  })
  let mounted=false
  return ()=>{
    if(mounted)return
    mounted=true
    for(const [name,url] of assets){
      if(!url)continue
      const img=root.querySelector<HTMLImageElement>('#wl-'+name)!
      img.onload=()=>{img.classList.add('wl-visible')}
      img.src=url
    }
  }
}

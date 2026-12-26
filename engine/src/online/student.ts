// SPDX-License-Identifier: MIT
import {rollIcon} from '../ui/admission/print'
import {ico} from '../ui/icons'
import {btn} from './labels'
import type {CampusLink} from './link'
import {cleanNick,localNick,maxNick,nicknameIssue,storeNick,suggestions,validNick} from './names'
import {badgeIcon,campusPass} from './studentArt'

export const studentButton=btn('student',badgeIcon+'<span>学生证</span><strong id="wl-id-name"></strong>'+
  '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="m4 15-1 6 6-1L21 8l-5-5zM13 6l5 5"/></svg>','wl-badge')
export const studentPage=campusPass+
  '<div class="wl-student-edit"><div class="wl-name-label"><label for="wl-nick">联机昵称</label>'+
    '<span id="wl-count">0 / 10</span></div>'+
    '<input id="wl-nick" autocomplete="off" autocapitalize="off" maxlength="32" enterkeyhint="done" spellcheck="false" placeholder="比如，早八的逃课小橘猫" aria-describedby="wl-nick-help wl-nick-error">'+
    '<p id="wl-nick-help">同房的朋友会看到这个名字。</p>'+
    '<p id="wl-nick-error" role="alert"></p>'+
    '<div id="wl-picks" role="group" aria-label="随机昵称">'+
      btn('roll',rollIcon+'换一批','wl-dice')+
      [0,1,2].map(i=>btn('pick-'+i,'','wl-pick')).join('')+
    '</div><span id="wl-picked" class="wl-sr" role="status"></span>'+
    '<div class="wl-student-actions">'+btn('use-print','用照相馆昵称','wl-secondary')+
    btn('save-nick','保存昵称'+ico('check'),'wl-primary')+'</div></div>'

export class StudentCard{
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.root.querySelector<T>('#wl-'+id)!
  private action=(key:string)=>this.root.querySelector<HTMLButtonElement>('[data-wl="'+key+'"]')!
  private get input(){return this.get<HTMLInputElement>('nick')}
  private picks: string[]=[]
  private personal=''
  constructor(private root:HTMLElement,private link:CampusLink,private admission:{alias?:string}){
    this.input.addEventListener('input',()=>this.preview())
  }
  show(visible:boolean,actual?:string){
    this.action('student').hidden=!visible
    if(!visible)return
    this.link.nickname ||= localNick()
    const name=actual||this.link.nickname
    const label=this.get('id-name')
    if(label.textContent!==name){
      label.textContent=name
      this.action('student').setAttribute('aria-label','学生证，'+name+'，修改昵称')
    }
  }
  open(){
    this.input.value=this.link.nickname
    const value=cleanNick(this.admission.alias??'')
    this.personal=validNick(value)?value:''
    this.action('use-print').hidden=!this.personal
    this.get('nick-help').textContent=this.link.state==='online'&&!this.link.supportsStudent?
      '当前服务尚不支持改名。保存后在新版房间使用。':'同房的朋友会看到这个名字。'
    this.get('picked').textContent=''
    this.shuffle(false)
  }
  private preview(){
    const value=cleanNick(this.input.value)
    const size=Array.from(value).length
    this.get('count').textContent=size+' / '+maxNick
    this.input.removeAttribute('aria-invalid')
    this.get('nick-error').textContent=''
    const valid=validNick(value)
    const text=this.get('print')
    text.textContent=valid?value:'等你取名'
    let seed=0
    for(const c of text.textContent)seed=(seed*31+c.codePointAt(0)!)>>>0
    this.get('pass').dataset.coat=value.includes('橘猫')?'0':String(seed%4)
    text.classList.toggle('wl-long',size>8)
    for(const [i,item] of this.picks.entries())this.action('pick-'+i).setAttribute('aria-pressed',String(item===value))
  }
  private use(name:string){
    this.input.value=name
    this.preview()
    this.get('picked').textContent='当前昵称，'+name
  }
  private shuffle(select:boolean){
    this.picks=suggestions([...this.picks,this.link.nickname,this.personal,cleanNick(this.input.value)])
    this.picks.forEach((name,i)=>{this.action('pick-'+i).textContent=name})
    if(select)this.use(this.picks[0])
    else this.preview()
  }
  private error(text:string){
    this.get('nick-error').textContent=text
    this.input.setAttribute('aria-invalid','true')
    this.input.focus()
  }
  handle(key:string,saved:(note:string)=>void){
    if(key==='roll')this.shuffle(true)
    else if(key==='use-print'&&this.personal)this.use(this.personal)
    else if(/^pick-[012]$/.test(key))this.use(this.picks[Number(key.at(-1))])
    else if(key==='save-nick'){
      const name=cleanNick(this.input.value),issue=nicknameIssue(name)
      if(issue)this.error(issue)
      else if(!this.link.chooseName(name))this.error('暂时没连上房间，稍后再保存。')
      else saved(storeNick(name)?'':'浏览器无法保存。这个昵称本次可用。')
    }else return false
    return true
  }
}

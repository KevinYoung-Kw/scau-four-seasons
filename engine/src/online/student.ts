// SPDX-License-Identifier: MIT
import {rollIcon,signStudent,type StudentSource} from '../ui/admission/print'
import {ico} from '../ui/icons'
import {btn} from './labels'
import type {CampusLink} from './link'
import {cleanNick,maxNick,nicknameIssue,suggestions,validNick} from '../content/studentName'

const badgeIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="15" rx="2"/><path d="M15 10h4m-4 4h3M5.5 16c.6-3.4 5.4-3.4 6 0"/><circle cx="8.5" cy="10.4" r="2"/></svg>'
const campusPass='<div class="wl-pass-wrap"><canvas id="wl-print" class="wl-pass" role="img" aria-label="学生证" hidden></canvas>'+
  '<span id="wl-develop" role="status"></span></div>'

export const studentButton=btn('student',badgeIcon+'<span>学生证</span><strong id="wl-id-name"></strong>'+
  '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="m4 15-1 6 6-1L21 8l-5-5zM13 6l5 5"/></svg>','wl-badge')
export const studentPage=campusPass+
  '<div class="wl-student-edit"><div class="wl-name-label"><label for="wl-nick">角色昵称</label>'+
    '<span id="wl-count">0 / 10</span></div>'+
    '<input id="wl-nick" autocomplete="off" autocapitalize="off" maxlength="32" enterkeyhint="done" spellcheck="false" placeholder="比如，早八的逃课小橘猫" aria-describedby="wl-nick-help wl-nick-error">'+
    '<p id="wl-nick-help">同房的朋友会看到这个名字。</p>'+
    '<p id="wl-nick-error" role="alert"></p>'+
    '<div id="wl-picks" role="group" aria-label="随机昵称">'+
      btn('roll',rollIcon+'换一批','wl-dice')+
      [0,1,2].map(i=>btn('pick-'+i,'','wl-pick')).join('')+
    '</div><span id="wl-picked" class="wl-sr" role="status"></span>'+
    '<div class="wl-student-actions">'+
    btn('save-nick','保存昵称'+ico('check'),'wl-primary')+'</div></div>'

export class StudentCard{
  private get=<T extends HTMLElement=HTMLElement>(id:string)=>this.root.querySelector<T>('#wl-'+id)!
  private action=(key:string)=>this.root.querySelector<HTMLButtonElement>('[data-wl="'+key+'"]')!
  private get input(){return this.get<HTMLInputElement>('nick')}
  private picks: string[]=[]
  private print?:ImageData
  private take=0
  constructor(private root:HTMLElement,private link:CampusLink,private admission:StudentSource){
    this.link.nickname=admission.alias??suggestions([])[0]
    admission.onRename?.(name=>{this.link.chooseName(name)})
    this.input.addEventListener('input',()=>this.preview())
  }
  show(visible:boolean){
    this.action('student').hidden=!visible
    if(!visible)return
    // The roster may still show an old name, or a temporary seat suffix.
    // Neither changes what is printed on the player's student pass.
    const name=this.link.nickname
    const label=this.get('id-name')
    if(label.textContent!==name){
      label.textContent=name
      this.action('student').setAttribute('aria-label','学生证，'+name+'，修改昵称')
    }
  }
  open(){
    this.input.value=this.link.nickname
    this.get('nick-help').textContent=this.link.state==='online'&&!this.link.supportsStudent?
      '当前服务尚不支持改名。保存后在新版房间使用。':'同房的朋友会看到这个名字。'
    this.get('picked').textContent=''
    this.print=undefined
    this.get('print').hidden=true
    this.get('develop').textContent='正在取出学生证…'
    this.shuffle(false)
    const n=++this.take
    const failed=()=>{
      if(n===this.take)this.get('develop').textContent='暂时没取到证件照，重新打开学生证可再试。'
    }
    if(!this.admission.photograph){failed();return}
    void this.admission.photograph().then(print=>{
      if(n!==this.take)return
      this.get<HTMLCanvasElement>('print').width=1
      this.print=print
      this.render()
    }).catch(failed)
  }
  close(){
    this.take++
    this.print=undefined
    const sheet=this.get<HTMLCanvasElement>('print')
    sheet.hidden=true;sheet.width=sheet.height=1
  }
  private render(){
    if(!this.print)return
    const name=cleanNick(this.input.value)
    const sheet=this.get<HTMLCanvasElement>('print')
    signStudent(sheet,this.print,validNick(name)?name:this.link.nickname)
    sheet.hidden=false
    this.get('develop').textContent=''
  }
  private preview(){
    const value=cleanNick(this.input.value)
    const size=Array.from(value).length
    this.get('count').textContent=size+' / '+maxNick
    this.input.removeAttribute('aria-invalid')
    this.get('nick-error').textContent=''
    this.render()
    for(const [i,item] of this.picks.entries())this.action('pick-'+i).setAttribute('aria-pressed',String(item===value))
  }
  private use(name:string){
    this.input.value=name
    this.preview()
    this.get('picked').textContent='当前昵称，'+name
  }
  private shuffle(select:boolean){
    this.picks=suggestions([...this.picks,this.link.nickname,cleanNick(this.input.value)])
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
    else if(/^pick-[012]$/.test(key))this.use(this.picks[Number(key.at(-1))])
    else if(key==='save-nick'){
      const name=cleanNick(this.input.value),issue=nicknameIssue(name)
      if(issue)this.error(issue)
      else{
        const kept=this.admission.rename?.(name)??true
        if(this.link.nickname!==name)this.link.chooseName(name)
        saved(kept?'':'浏览器无法保存。这个昵称本次可用。')
      }
    }else return false
    return true
  }
}

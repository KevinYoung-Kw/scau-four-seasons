// SPDX-License-Identifier: MIT

/** One speaker and one answer list for an in-world conversation. Actions
 * are existing HUD commands. This view has no knowledge of any activity. */
export type Answer={label:string;action:string;key:string;variant?:'join'|'other'|'later';legend?:string;padLegend?:string}
export type ExchangeLine={
  speakerId:string;name:string;text:string;cause:number;answers:Answer[]
  defaultAction?:string;aside?:boolean
}
function set(el:Element,value:string){if(el.textContent!==value)el.textContent=value}

export class Exchange{
  readonly element=document.createElement('section')
  private choices:HTMLButtonElement[]=[]
  private first?:string
  private message:HTMLElement
  private list:HTMLElement
  constructor(root:HTMLElement,private pad=()=>false){
    const el=this.element
    el.hidden=true
    el.className='exchange'
    el.setAttribute('aria-label','交谈')
    el.innerHTML='<div role="status" aria-live="polite" aria-atomic="true"><strong></strong><p></p></div><aside aria-label="回应"></aside>'
    this.message=el.querySelector('div')!
    this.list=el.querySelector('aside')!
    root.prepend(el)
  }
  private add(){
    const b=document.createElement('button')
    b.type='button'
    b.innerHTML='<span></span><kbd aria-hidden="true"></kbd>'
    b.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&!this.element.classList.contains('passing'))this.highlight(b)})
    // A timed invitation can appear underneath a stationary cursor.
    b.addEventListener('pointermove',e=>{
      if(e.pointerType==='mouse'&&(e.movementX||e.movementY)&&this.element.classList.contains('passing'))this.highlight(b)
    })
    b.addEventListener('focus',()=>this.highlight(b))
    this.list.append(b)
    this.choices.push(b)
  }
  private highlight(button?:HTMLButtonElement){
    for(const b of this.choices)b.classList.toggle('chosen',b===button)
  }
  /** Use the currently displayed keys for every kind of NPC. The
   * highlighted choice is shared by mouse, focus and arrows. */
  key(code:string,repeat:boolean,answer:(action:string)=>void){
    if(this.element.hidden||this.list.hidden)return false
    const step=code==='ArrowUp'||code==='ArrowLeft'?-1:code==='ArrowDown'||code==='ArrowRight'?1:0
    if(step){
      if(!repeat)this.navigate(step)
      return true
    }
    const key=code.replace(/^(?:Key|Digit|Numpad)/,'')
    const action=key==='Enter'?this.navigate(0):this.choices.find(
      b=>!b.hidden&&b.getAttribute('aria-keyshortcuts')===key)?.dataset.action
    if(!action)return false
    if(!repeat)answer(action)
    return true
  }
  private navigate(step:number){
    const rows=this.choices.filter(b=>!b.hidden),n=rows.length
    if(!n||this.element.hidden)return
    const i=Math.max(0,rows.findIndex(b=>b.classList.contains('chosen')))
    const b=rows[(i+step+n)%n]
    if(step){this.highlight(b);b.focus({preventScroll:true})}
    return b.dataset.action
  }
  show(line?:ExchangeLine){
    const el=this.element
    if(!line){
      if(!el.hidden){
        el.hidden=true
        this.first=undefined
        for(const b of this.choices){b.hidden=true;b.removeAttribute('data-action')}
      }
      return
    }
    const {name,text,answers,defaultAction}=line
    const page=line.speakerId+'|'+line.cause+'|'+answers.map(a=>a.key+':'+a.action).join('|')
    const changed=this.first!==page
    const speaking=this.message.querySelector('p')!.textContent!==text
    el.hidden=false
    if(el.dataset.speaker!==line.speakerId)el.dataset.speaker=line.speakerId
    el.classList.toggle('small-talk',!!line.aside)
    set(this.message.querySelector('strong')!,name)
    set(this.message.querySelector('p')!,text)
    this.list.hidden=!answers.length
    if(changed){
      const focused=document.activeElement
      if(focused instanceof HTMLButtonElement&&el.contains(focused))focused.blur()
      this.first=page
    }
    while(this.choices.length<answers.length)this.add()
    for(let i=0;i<this.choices.length;i++){
      const b=this.choices[i],a=answers[i]
      b.hidden=!a
      if(!a){b.className='';b.removeAttribute('data-action');b.removeAttribute('aria-keyshortcuts');continue}
      if(changed){
        b.className=a.variant??''
        b.dataset.action=a.action
        b.setAttribute('aria-keyshortcuts',a.key)
      }
      set(b.querySelector('span')!,a.label)
      const legend=line.aside?'→':b.classList.contains('chosen')?'A':a.key==='X'?'B':'↕'
      set(b.querySelector('kbd')!,this.pad()?a.padLegend??legend:a.legend??a.key)
    }
    if(changed){
      const target=this.choices.find(b=>defaultAction!==undefined&&b.dataset.action===defaultAction)
      this.highlight(target)
      if(target&&this.pad())set(target.querySelector('kbd')!,answers[this.choices.indexOf(target)].padLegend??'A')
    }
    if((changed||speaking)&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
      this.message.animate([{opacity:.42,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],
        {duration:158,easing:'ease-out'})
  }
}

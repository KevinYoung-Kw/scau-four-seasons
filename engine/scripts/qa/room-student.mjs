// SPDX-License-Identifier: MIT
// Exercise the real room sheets without reserving a seat or contacting a host.
import {launch} from '../chrome.mjs'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {build} from 'esbuild'
import assert from 'node:assert/strict'

const out=resolve(process.env.QA_OUT||'local/shared-qa/student')
mkdirSync(out,{recursive:true})
const script=await build({stdin:{contents:`
import {buildDom} from './src/online/shell'
import {RoomPanel} from './src/online/panel'
import {MatchHUD} from './src/online/match'
import {CampusLink} from './src/online/link'
import {localStudent,renameStudent} from './src/app/studentProfile'
const root=buildDom(),link=new CampusLink('offline.sample')
// Empty exposure only tests layout. room-portrait.mjs compares the actual
// admission photo and the game pass pixel-for-pixel in a full campus.
if(!localStorage.getItem('wushan.student.1'))localStorage.setItem('wushan.student.1',JSON.stringify({alias:'阿榕'}))
const student=localStudent()
const panel=new RoomPanel(root,link,()=>panel.hide(),{
  get alias(){return student.alias},
  rename:name=>renameStudent(student,name),
  onRename:listener=>{student.onRename=listener},
  photograph:async()=>new ImageData(864,1140)})
root.classList.toggle('touch',matchMedia('(pointer:coarse)').matches)
panel.open()
window.six=(count)=>{
  link.state='online';link.id='p1';link.supportsStudent=true;panel.change('room')
  const labels=['赶车的紫荆桥车神·2','赶车的紫荆桥车神','刚刚下课的树木园长','刚刚下课的树木园长·2','溜走的木棉大队长','上课了的华山小肥啾']
  panel.sync({lobby:{title:'林风亭 · 590',topic:'walk',capacity:count,owner:'p1',locked:false,open:false},
    tick:6,events:[],actors:labels.slice(0,count).map((name,i)=>({
      id:'p'+(i+1),name,p:[1,0,2],speed:0,yaw:0,mode:'foot'
    }))},[0,0,0])
}
window.scoreboard=(phase)=>{
  panel.hide()
  const touch=root.classList.contains('touch')
  const hud=new MatchHUD(root,{reset(){},push(){}},touch)
  const game={sport:'badminton',phase,owner:'p2',players:['p1','p2'],score:[3,2],hits:12,velocity:[0,0,0],hint:'测试'}
  const actors=['刚刚下课的树木园园长','刚刚下课的树木园园长·2'].map((name,team)=>({id:'p'+(team+1),team,name}))
  hud.show(true,false,game)
  hud.draw({actors,game},game,actors[1],false,false)
  hud.update(performance.now())
  const live=phase==='ready'
  const board=document.querySelector(live?'#wl-score':'.wl-final')
  const rect=board.getBoundingClientRect()
  const exit=document.querySelector('#wl-exit').getBoundingClientRect()
  const labels=[...board.querySelectorAll('span')]
  const lines=labels.map(el=>{
    const range=document.createRange()
    range.selectNodeContents(el.firstChild)
    return new Set([...range.getClientRects()].map(r=>Math.floor(r.y))).size
  })
  return {lines,clipped:labels.filter(el=>el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1).length,
    outside:rect.left<0||rect.right>innerWidth||(live&&rect.right>exit.left-3),
    names:labels.map(el=>el.firstChild.textContent)}
}
root.addEventListener('click',e=>{
  const action=e.target.closest('[data-wl]')?.dataset.wl
  if(action)panel.handle(action)
})
addEventListener('keydown',e=>{
  if(!e.isComposing)panel.cursor.keyboard(e,()=>panel.back(),k=>panel.handle(k))
})
`,resolveDir:process.cwd()},bundle:true,write:false})
const style=['src/app/style.css','src/ui/football.css','src/online/rooms.css','src/online/hall.css','src/online/student.css'].map(n=>readFileSync(n,'utf-8')).join('\n')
const doc='<!DOCTYPE html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+style+'</style><body><script>'+script.outputFiles[0].text+'</script>'
const browser=await launch(),errors=[],report=[]
const sizes=[[1440,900],[932,430],[667,375],[568,320],[320,568],[390,844],[520,330],[720,450],[1024,768]]
try{
 for(const [width,height] of sizes){
  const compact=width!==1440&&width!==720&&width!==1024
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:width===720?2:1,isMobile:compact,hasTouch:compact})
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(4500)
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:doc}):r.abort())
  await p.emulateMedia({reducedMotion:'reduce'})
  await p.goto('https://kevinyoung-kw.github.io/scau-wushan/play.html')
  const by=key=>p.locator('[data-wl="'+key+'"]')
  const press=async key=>compact?by(key).tap():by(key).click()
  const nick=p.locator('#wl-nick')
  const picks=p.locator('.wl-pick')
  const sheet=p.locator('[data-sheet=student]')
  const check=async()=>p.evaluate(()=>{
    const el=document.querySelector('#wl-content')
    const shown=[...document.querySelectorAll('#wl-panel :is(button,input,#wl-print,.wl-head,.wl-foot)')].filter(a=>a.getClientRects().length)
    const overflow=shown.filter(a=>{
      const r=a.getBoundingClientRect()
      return r.left<-.5||r.right>innerWidth+.5||a.scrollWidth>a.clientWidth+1
    }).map(a=>a.id||a.dataset.wl||a.className)
    const sheet=document.querySelector('#wl-print')
    if(!sheet.hidden&&(sheet.width!==864||sheet.height!==1140))overflow.push('bad print')
    return {overflow,scroll:el.scrollHeight-el.clientHeight}
  })
  const shot=async name=>{
    await p.mouse.move(-30,-30)
    await p.evaluate(()=>document.activeElement?.blur())
    await p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
    await p.screenshot({path:join(out,width+'-'+name+'.png')})
  }
  assert.equal(await p.evaluate(()=>document.activeElement?.dataset.wl),'create')
  const original=await p.locator('#wl-id-name').textContent()
  assert.equal(original,'阿榕')
  const entry=await check()
  await press('student')
  assert.ok(await sheet.isVisible())
  assert.equal(await nick.inputValue(),original)
  const prior=await picks.allTextContents()
  await press('roll')
  const options=await picks.allTextContents()
  assert.equal(new Set([...options,...prior]).size,6)
  assert.equal(await nick.inputValue(),options[0])
  await press('pick-2')
  assert.equal(await nick.inputValue(),options[2])
  assert.ok((await p.locator('#wl-print').getAttribute('aria-label')).startsWith(options[2]))
  await nick.fill('早八的逃课小橘猫')
  const card=await check()
  await shot('student')
  await nick.fill('𠮷吉十个字也可以用吧')
  const longest=await check()
  assert.equal(await p.locator('[data-wl="use-print"]').count(),0)
  await press('back')
  assert.equal(await p.locator('#wl-id-name').textContent(),original)
  await press('student')
  await nick.fill('<script>')
  await press('save-nick')
  assert.equal(await nick.getAttribute('aria-invalid'),'true')
  assert.ok(await p.locator('#wl-nick-error').isVisible())
  await nick.fill('赶车的紫荆桥车神')
  await nick.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,code:'Enter',isComposing:true})))
  assert.equal(await sheet.isVisible(),true)
  await nick.press('Enter')
  assert.equal(await sheet.isVisible(),false)
  assert.equal(await p.evaluate(()=>document.activeElement?.dataset.wl),'student')
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('wushan.student.1')).alias),'赶车的紫荆桥车神')
  await p.reload()
  assert.equal(await p.locator('#wl-id-name').textContent(),'赶车的紫荆桥车神')
  await press('enter')
  await p.locator('#wl-code').fill('k'.repeat(32))
  await press('student')
  await nick.fill('取消这个')
  await nick.press('Escape')
  assert.equal(await p.locator('#wl-code').inputValue(),'k'.repeat(32))
  assert.equal(await p.locator('#wl-id-name').textContent(),'赶车的紫荆桥车神')
  assert.ok(await p.locator('[data-sheet=join]').isVisible())
  const roster=[]
  for(const n of [4,6]){
    await p.evaluate(n=>window.six(n),n)
    assert.equal(await p.locator('#wl-id-name').textContent(),'赶车的紫荆桥车神')
    assert.equal(await p.locator('.wl-person strong').first().textContent(),'赶车的紫荆桥车神·2')
    await shot('group'+n)
    const checkRows=await p.evaluate(()=>{
      const list=[...document.querySelectorAll('.wl-person strong')]
      const bad=list.filter(el=>{
        const a=el.getBoundingClientRect(),box=el.closest('.wl-person').getBoundingClientRect()
        return a.left<box.left-1||a.right>box.right+1||a.top<box.top-1||a.bottom>box.bottom+1
      })
      return {count:list.length,bad:bad.length,scroll:document.querySelector('#wl-content').scrollHeight-document.querySelector('#wl-content').clientHeight}
    })
    roster.push(checkRows)
  }
  const score=await p.evaluate(()=>window.scoreboard('ready'))
  await shot('score')
  const result=await p.evaluate(()=>window.scoreboard('over'))
  await shot('final')
  report.push({width,height,entry,card,longest,roster,score,result})
  console.log(JSON.stringify(report.at(-1)))
  await p.close()
 }
 writeFileSync(join(out,'result.json'),JSON.stringify({report,errors},null,2))
 assert.deepEqual(errors,[])
 for(const x of report){
   for(const state of [x.entry,x.card,x.longest])assert.deepEqual(state.overflow,[],String(x.width))
   for(const [i,row] of x.roster.entries()){
     assert.equal(row.count,i===0?4:6)
     assert.equal(row.bad,0,'roster names fit at '+x.width)
   }
   for(const board of [x.score,x.result]) {
     assert.deepEqual(board.names,['刚刚下课的树木园园长','刚刚下课的树木园园长·2'])
     assert.deepEqual(board.lines,[1,1],'one line per name at '+x.width)
     assert.equal(board.outside,false,'no overlap at '+x.width)
     assert.equal(board.clipped,0,'full name and seat at '+x.width)
   }
   assert.ok(x.card.scroll<=2,'card should fit at '+x.width)
 }
}finally{await browser.close()}

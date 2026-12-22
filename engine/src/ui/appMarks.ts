// SPDX-License-Identifier: MIT
// The HUD symbols stay monochrome. The launcher and the small physical
// display in the player's hand use the very same 4×4 RGBA source.
import {stampImage} from './stampArt'
import {btn,esc,ico,type Icon} from './icons'
import {repository} from '../../package.json'
declare const __HANDSET_ICONS__:string
let sheet:HTMLImageElement|undefined
export function loadMarks(panel:HTMLElement,ready:()=>void){
  if(typeof __HANDSET_ICONS__==='undefined')return
  if(!sheet){
    sheet=new Image()
    sheet.decoding='async'
    sheet.src=__HANDSET_ICONS__
  }
  panel.style.setProperty('--marks','url("'+sheet.src+'")')
  if(!sheet.complete)sheet.addEventListener('load',ready,{once:true})
}
const cells=['garage','gear','photo','closet','missions','activities','powers','saves',
  'shuttle','album','settings','help','phone','weather','wallpapers','mail']
/*! Official GitHub mark, https://github.com/primer/octicons/blob/main/icons/mark-github-24.svg
MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE. */
const git='M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943'
export const gitMark='<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="'+git+'"/></svg>'
const extraMarks={
  market:'M7 4h10l3 6H4z M5 10v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8M12 13v4m-2-2 2 2 2-2',
  playable:'M12 4a9 9 0 0 1 9 8l-4-1-5 1-5-1-4 1a9 9 0 0 1 9-8Zm-5 7 4 6h2l4-6m-6 6v3h2v-3M8 10q0-4 4-6 4 2 4 6'
}
export function mark(action:string){
  if(action==='market'||action==='playable')return '<i class="app-mark '+action+'" aria-hidden="true">'+
    '<svg viewBox="0 0 24 24"><path d="'+extraMarks[action]+'"/></svg></i>'
  const cell=cells.indexOf(action)
  if(action==='footprints')return '<i class="app-mark stamp" aria-hidden="true">'+stampImage('app')+'</i>'
  if(action==='backpack')return '<i class="app-mark pocket-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6V4a3 3 0 0 1 6 0v2M5 14H3v6h2m14-6h2v6h-2M9 10h6"/><rect x="5" y="5" width="14" height="17" rx="4"/><rect x="8" y="14" width="8" height="5" rx="1.6"/></svg></i>'
  if(action==='github')return '<i class="app-mark code" aria-hidden="true">'+gitMark+'</i>'
  if(cell<0)return ''
  return '<i class="app-mark" aria-hidden="true" style="background-position:'+(cell%4*100/3)+'% '+(Math.floor(cell/4)*100/3)+'%"></i>'
}
export function appTile(action:string,symbol:Icon,title:string,image=action){
  const art=mark(image)
  if(!art)return btn(action,symbol,title,'<span>'+esc(title)+'</span>','app-tile')
  return '<button type="button" class="app-tile" data-action="'+esc(action)+'" data-image="'+esc(image)+'" aria-label="'+esc(title)+'">'+
    art+'<i hidden>'+ico(symbol)+'</i><span>'+esc(title)+'</span></button>'
}
export function drawMark(ctx:CanvasRenderingContext2D,id:string,x:number,y:number,size:number){
  const cell=cells.indexOf(id)
  if(id==='market'||id==='playable'){
    ctx.save();ctx.translate(x-size/2,y-size/2);ctx.scale(size/24,size/24)
    ctx.beginPath();ctx.roundRect(0,0,24,24,6);ctx.fillStyle=id==='market'?'#157aac':'#c9582a';ctx.fill()
    ctx.strokeStyle='white';ctx.lineJoin='round';ctx.lineCap='round';ctx.lineWidth=1.5
    ctx.stroke(new Path2D(extraMarks[id]));ctx.restore()
    return true
  }
  if(id==='backpack'){
    ctx.save();ctx.translate(x-size/2,y-size/2);ctx.scale(size/24,size/24)
    ctx.beginPath();ctx.roundRect(0,0,24,24,6);ctx.fillStyle='#cc612d';ctx.fill()
    ctx.strokeStyle='#fff6dd';ctx.lineWidth=1.5;ctx.beginPath();ctx.roundRect(6,5,12,15,3)
    ctx.moveTo(9,13);ctx.lineTo(15,13);ctx.moveTo(10,4);ctx.lineTo(14,4);ctx.stroke();ctx.restore()
    return true
  }
  if(id==='github'){
    ctx.save();ctx.translate(x-size/2,y-size/2);ctx.scale(size/24,size/24)
    ctx.beginPath();ctx.roundRect(0,0,24,24,5.9);ctx.fillStyle='#151824';ctx.fill()
    ctx.translate(3,3);ctx.scale(.75,.75);ctx.fillStyle='white';ctx.fill(new Path2D(git));ctx.restore()
    return true
  }
  if(!sheet?.naturalWidth||cell<0)return false
  const s=sheet.naturalWidth/4,width=size*1.1
  ctx.drawImage(sheet,(cell%4)*s,Math.floor(cell/4)*s,s,s,x-width/2,y-width/2,width,width)
  return true
}
export function projectPage(){
  const link=(path:string,icon:Icon,text:string,description:string)=>
    '<a target="_blank" rel="noopener noreferrer" href="'+esc(repository.url+path)+'">'+ico(icon)+
    '<span><b>'+text+'</b><small>'+description+'</small></span>'+ico('go')+'</a>'
  return '<section class="project-app"><header>'+mark('github')+'<b>游历五山</b><small>KevinYoung-Kw / scau-four-seasons</small></header>'+
    link('','github','打开开源仓库','查看项目与最新版本')+
    link('/tree/main/'+repository.directory,'axes','五山引擎','运行、调试与扩展')+
    link('/tree/main/game','game','自定义玩法','创建你的第一个玩法包')+
    link('/blob/main/CONTRIBUTING.md','cube','共建指南','建筑、角色与玩法投稿')+
    link('/issues','info','反馈问题','报告故障或提出建议')+'</section>'
}

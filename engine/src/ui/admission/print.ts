// SPDX-License-Identifier: MIT

export type StudentSource={
  readonly alias?:string
  rename?:(name:string)=>boolean
  onRename?:(listener:(name:string)=>void)=>void
  photograph?:()=>Promise<ImageData>
}
// Both the studio and the memento use the logo supplied by the campus shell.
export function signature(){
  return document.querySelector<HTMLImageElement>('#campus-signature')
}
export const rollIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65"><g transform="rotate(14 12 12)"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path stroke-linecap="round" stroke-width="2.7" d="M8.4 8.4h.01m3.59 3.6h.01m3.59 3.6h.01M8.4 15.6h.01m7.19-7.2h.01"/></g></svg>'
const serif='"Songti SC","STSong","Noto Serif CJK SC",serif'
const sans='"PingFang SC","Microsoft Yahei",sans-serif'
export function souvenir(sheet:HTMLCanvasElement,photo:HTMLCanvasElement,folio:string|undefined,alias:string){
  sheet.width=864;sheet.height=1140
  const c=sheet.getContext('2d',{willReadFrequently:true})!
  const green='#104936',gold='#b89954',ivory='#fbf9e9'
  const text=(s:string,x:number,y:number,font:string,color=green,max=758)=>{
    c.font=font;c.textAlign='center';c.fillStyle=color;c.fillText(s,x,y,max)
  }
  const line=(x:number,y:number,w:number,ink=gold,h=2)=>{c.fillStyle=ink;c.fillRect(x,y,w,h)}
  const sea=c.createLinearGradient(0,30,864,940)
  sea.addColorStop(0,'#175443');sea.addColorStop(.36,'#07452f');sea.addColorStop(1,'#083a2d')
  c.fillStyle=sea;c.fillRect(0,0,864,1140)
  c.fillStyle=ivory;c.fillRect(25,25,814,1090)
  c.lineWidth=2;c.strokeStyle=gold;c.strokeRect(42,42,780,1056)
  c.lineWidth=1;c.strokeRect(50,50,764,1040)
  c.save();c.beginPath();c.rect(51,51,762,1038);c.clip()
  c.strokeStyle='#a38c511f'
  for(let i=0;i<31;i++){
    c.beginPath();c.moveTo(0,530+14*i)
    c.bezierCurveTo(260,275+19*i,483,900+9*i,884,581+8*i);c.stroke()
  }
  c.restore()
  const mark=signature()
  if(mark?.naturalWidth){
    const width=503
    c.drawImage(mark,(864-width)/2,79,width,width*94.736/356.833)
  }else text('华 南 农 业 大 学',432,174,'bold 54px '+serif)
  line(102,253,152);line(610,253,152)
  text('五 山 校 区    /    游 历 五 山',432,262,'24px '+sans)
  line(201,298,462);line(201,875,462)
  const bg=c.createLinearGradient(0,300,100,870)
  bg.addColorStop(0,'#91b9bd');bg.addColorStop(.68,'#bed5d1');bg.addColorStop(1,'#dce8db')
  c.fillStyle=bg;c.fillRect(205,303,454,568);c.drawImage(photo,205,303,454,568)
  c.strokeStyle=gold;c.strokeRect(195,293,474,588)
  c.save();c.translate(667,849);c.rotate(-.26)
  const red='#b8482de0';c.strokeStyle=red;c.lineWidth=4
  for(const size of [87,78]){c.beginPath();c.arc(0,0,size,0,Math.PI*2);c.stroke();c.lineWidth=1.8}
  text('W U S H A N',0,-26,'bold 13px Georgia,serif',red)
  text('游历五山',0,14,'bold 29px '+serif,red)
  text('游 戏 纪 念',0,45,'bold 18px '+sans,red)
  c.restore()
  text(folio?'角色编号   '+folio:'五山同行',432,1018,'26px '+sans)
  text('学 生 证     ·     仅 限 游 戏 内 展 示',432,1065,'500 21px '+sans,'#7d683c')
  // Save the finished, nameless sheet once, including the actual exposure.
  // Both screens print the name last. No second resampling or stamp overdraw.
  const paper=c.getImageData(0,0,sheet.width,sheet.height)
  signStudent(sheet,paper,alias)
  return paper
}
export function signStudent(sheet:HTMLCanvasElement,paper:ImageData,alias:string){
  const c=sheet.getContext('2d',{willReadFrequently:true})!
  if(sheet.width!==paper.width||sheet.height!==paper.height){
    sheet.width=paper.width;sheet.height=paper.height
    c.putImageData(paper,0,0)
  }
  // The admission and room canvases inherit different CSS font rendering
  // settings. Type on the same detached strip, restoring the original ink
  // behind it each time, so the same name also gives an identical print.
  const strip=document.createElement('canvas')
  strip.width=704;strip.height=82
  const ink=strip.getContext('2d',{willReadFrequently:true})!
  ink.putImageData(paper,-80,-905)
  ink.font='bold 53px '+serif;ink.textAlign='center';ink.fillStyle='#104936'
  ink.fillText(alias,352,64,495)
  c.putImageData(ink.getImageData(0,0,704,82),80,905)
  sheet.setAttribute('aria-label',alias+'的游历五山学生证，游戏纪念')
}
export function download(sheet:HTMLCanvasElement,id:string){
  sheet.toBlob(blob=>{
    if(!blob)return
    const link=document.createElement('a'),url=URL.createObjectURL(blob)
    link.href=url;link.download='游历五山 · 学生证 '+id+'.png'
    document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  },'image/png')
}

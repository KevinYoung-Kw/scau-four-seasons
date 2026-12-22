// SPDX-License-Identifier: MIT
// Rotate the game viewport as a whole. iPhone WebKit, iframe previews and
// file: builds can all use it without fullscreen, permission or a reload.
export function rotatedSheet(css:string){
  const swaps:Record<string,string>={width:'height',height:'width',landscape:'portrait',portrait:'landscape',
    'inset-top':'inset-right','inset-right':'inset-bottom','inset-bottom':'inset-left','inset-left':'inset-top'}
  return css.replace(/(@media\b[^{]+)|(\d[lds]?v)([wh])\b|safe-area-(inset-(?:top|left|bottom|right))\b/g,
    (_,query,prefix,unit,edge)=>{
      if(query)return query.replace(/\b(width|height|landscape|portrait)\b|\b((?:min-|max-)?aspect-ratio)\s*:\s*(\d+)\s*\/\s*(\d+)/g,
        (_chunk:string,dimension:string,ratio:string,x:string,y:string)=>dimension?swaps[dimension]:
          ratio.replace(/^(min|max)/,(op:string)=>op==='min'?'max':'min')+':'+y+'/'+x)
      return edge?'safe-area-'+swaps[edge]:prefix+(unit==='w'?'h':'w')
    })
}
export function planePoint(x:number,y:number,width:number,rotated:boolean){
  return rotated?{x:y,y:width-x}:{x,y}
}
let turned=false,native=false
/** Shadow DOM authoring tools work in physical screen coordinates. Temporarily
 * suspend the game's CSS rotation without discarding the player's preference. */
export function nativeEditor(active:boolean){
  if(native===active)return
  native=active
  if(forcedWide!==undefined)window.dispatchEvent(new Event('resize'))
}
export const screenWidth=()=>turned?innerHeight:innerWidth
export const screenHeight=()=>turned?innerWidth:innerHeight
export const screenPoint=(e:{clientX:number;clientY:number})=>planePoint(e.clientX,e.clientY,innerWidth,turned)
export const screenDelta=(x:number,y:number)=>planePoint(x,y,0,turned)
export function screenBox(el:Element){
  const r=el.getBoundingClientRect()
  return turned?new DOMRect(r.top,innerWidth-r.right,r.height,r.width):r
}
/** Use one travel radius and one coordinate plane in exploration and on a shared court. */
export function stickVector(stick:HTMLElement,e:PointerEvent,deadZone=0){
  const r=screenBox(stick),radius=Math.max(1,r.width*.34),point=screenPoint(e)
  const x=(point.x-r.left-r.width/2)/radius,y=(point.y-r.top-r.height/2)/radius
  const length=Math.hypot(x,y)
  const scale=length<deadZone?0:1/Math.max(1,length)
  return {x:x*scale,y:y*scale}
}
export function paintStick(stick:HTMLElement,vector:{x:number;y:number}){
  const knob=stick.firstElementChild as HTMLElement
  // The knob occupies 43% of the well. Use fractions of its own width to
  // avoid a second layout read as the viewport rotates.
  const scale=100*.34/.43
  knob.style.transform='translate('+vector.x*scale+'%,'+vector.y*scale+'%)'
}
export function orientationLabel(){return screenWidth()>screenHeight()?'切换竖屏':'切换横屏'}

let source:string|undefined,turnedCss:string|undefined
let forcedWide:boolean|undefined
function naturalWide(){return innerWidth>innerHeight}
export function turnScreen(){
  forcedWide=turned?undefined:!naturalWide()
  window.dispatchEvent(new Event('resize'))
}
export function attachScreen(){
  const panel=document.getElementById('game-layout')!
  const update=()=>{
    // Once the real device reaches the requested orientation, let it
    // follow the sensor normally. Never store an upside-down preference.
    if(forcedWide===naturalWide())forcedWide=undefined
    const next=!native&&forcedWide!==undefined
    if(next===turned)return
    source??=panel.textContent!
    turnedCss??=rotatedSheet(source)
    turned=next
    document.documentElement.classList.toggle('landscape-turn',turned)
    panel.textContent=turned?turnedCss:source
  }
  window.addEventListener('resize',update)
}

// SPDX-License-Identifier: MIT
import {garage} from '../adapters/arenaGarage'
import {personalFleet} from './vehicles'
import type {Vec} from '../content/schema'
import type {Atlas} from './map'

/** Local bearing at a glance. The north-up phone and the heading-up inset
 * share the same geometry and route tracker. A stationary observer can turn
 * without rasterizing the campus again. No world mutations or route search. */
export class Locator{
  private tile=document.createElement('canvas')
  private centre?:Vec
  private resolution=0
  private zoom=0
  private last=0
  private underground=false
  private canvas?:HTMLCanvasElement
  private vehicles:{x:number;y:number;fill:string}[]=[]
  private drawn?:{width:number;height:number;x:number;z:number;theta:number;heading:number;
    riding:boolean;scale:number;path:Atlas['path'];mission:boolean}
  // The north-up map and match radar can paint into this same canvas.
  invalidate=()=>{this.drawn=undefined}
  constructor(private atlas:Atlas){}
  draw(canvas:HTMLCanvasElement,now:number,guide:boolean){
    const w=this.atlas.w,a=w.actor,p=a.p,riding=a.riding?w.state.vehicles[a.riding]:undefined
    const width=canvas.clientWidth,height=canvas.clientHeight
    if(width<10||height<10)return
    if(canvas!==this.canvas){
      this.canvas?.removeEventListener('contextrestored',this.invalidate)
      this.canvas=canvas;canvas.addEventListener('contextrestored',this.invalidate)
      this.invalidate()
    }
    const dpr=Math.min(2,Math.max(1.5,devicePixelRatio))
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
      this.invalidate()
    }
    const speed=riding?Math.abs(riding.speed):0
    const under=!!this.atlas.paper?.underground
    const span=under?riding?76:54:this.atlas.viewport.small?24:riding?98+speed*9.5:86
    const target=width/span
    const d=now-this.last
    this.zoom=this.zoom&&d<300?this.zoom+(target-this.zoom)*(1-Math.exp(-d/230)):target
    this.last=now
    const s=this.zoom
    const margin=Math.hypot(width*.5,height*.65)/s
    const old=this.centre
    if(under!==this.underground||!old||this.tile.width/(2*this.resolution)-Math.hypot(old[0]-p[0],old[2]-p[2])<margin||
      this.resolution<s*dpr*.69||this.resolution>s*dpr*3.7){
      const size=this.tile.height=this.tile.width=Math.min(1024,Math.ceil(Math.hypot(width,height)*dpr*1.94))
      this.centre=[...p];this.underground=under
      this.resolution=s*dpr
      this.atlas.inset(this.tile.getContext('2d')!,size,p[0],p[2],this.resolution)
      this.invalidate()
    }
    const centre=this.centre!,size=this.tile.width*s/this.resolution
    const cx=width*.5,cy=height*.615,theta=a.yaw,c=Math.cos(theta),u=Math.sin(theta)
    const project=([x,,z]:Vec)=>[cx+((x-p[0])*c-(z-p[2])*u)*s,cy+((x-p[0])*u+(z-p[2])*c)*s] as const
    const path=guide?this.atlas.path:undefined,mission=!!this.atlas.mission
    const heading=riding?.yaw??a.facing?.yaw??theta,destination=guide?this.atlas.destination:undefined
    // Sample positions even at rest. Another rider can enter the inset
    // without the player moving. Include the stroke and AA fringe at edges.
    const vehicles=this.vehicles
    let count=0,changed=false
    for(const e of personalFleet(w)){
      if(e.id===a.riding||e.id===destination)continue
      const q=w.position(e.id)
      if(Math.abs(p[1]-q[1])>=3||Math.hypot(p[0]-q[0],p[2]-q[2])*s<=9)continue
      const [x,y]=project(q)
      if(x< -6||x>width+6||y< -6||y>height+6)continue
      const fill=e.view?.asset==='yellow'?'#f9c44a':'#75ccff',old=vehicles[count]
      if(!old||old.x!==x||old.y!==y||old.fill!==fill){
        vehicles[count]={x,y,fill};changed=true
      }
      count++
    }
    if(vehicles.length!==count){vehicles.length=count;changed=true}
    // RouteTracker replaces the polyline when replanning. No rounding or
    // time gate: a subpixel move, a zoom step or a new path paints now.
    const last=this.drawn
    if(!changed&&last&&last.width===width&&last.height===height&&last.x===p[0]&&last.z===p[2]&&
      last.theta===theta&&last.heading===heading&&last.riding===!!riding&&last.scale===s&&
      last.path===path&&last.mission===mission)return
    const pen=canvas.getContext('2d')!
    pen.setTransform(canvas.width/width,0,0,canvas.height/height,0,0)
    pen.save()
    pen.translate(cx,cy);pen.rotate(theta)
    pen.drawImage(this.tile,(centre[0]-p[0])*s-size/2,(centre[2]-p[2])*s-size/2,size,size)
    pen.restore()
    pen.lineJoin='round';pen.lineCap='round'
    if(path?.reachable&&path.points.length>1){
      pen.beginPath()
      for(const pos of path.points)pen.lineTo(...project(pos))
      pen.strokeStyle=mission?'#4c3210ed':'#0f332cce';pen.lineWidth=6.2;pen.stroke()
      pen.strokeStyle=mission?'#ffd160':'#65ffd0';pen.lineWidth=3.1;pen.stroke()
    }
    const marker=(x:number,y:number,r:number,fill:string)=>{
      pen.fillStyle=fill;pen.strokeStyle='#172721';pen.lineWidth=1.8
      pen.beginPath();pen.arc(x,y,r,0,Math.PI*2);pen.stroke();pen.fill()
    }
    // Keep the small inset clear. Numbered vehicles are searchable in the atlas.
    for(const {x,y,fill} of vehicles)marker(x,y,3.5,fill)
    if(path?.parking)marker(...project(path.parking),4.5,'#f4b560')
    if(path?.requested){
      const goal=path.arrival??path.requested
      if(!mission)marker(...project(goal),5,'#fff2b7')
      else{
        // A diamond identifies an assignment even with colour removed.
        const [x,y]=project(goal),dx=x-cx,dy=y-cy
        const f=Math.max(1,Math.abs(dx)/(cx-8),Math.abs(dy)/((dy>0?height-cy:cy)-8))
        pen.save();pen.translate(cx+dx/f,cy+dy/f);pen.rotate(Math.PI/4)
        pen.lineWidth=2;pen.strokeStyle='#33290f';pen.strokeRect(-4,-4,8,8)
        pen.fillStyle='#ffd160';pen.fillRect(-4,-4,8,8)
        pen.fillStyle='#553a19';pen.fillRect(-1.5,-1.5,3,3);pen.restore()
      }
    }
    if(under){
      const [gx,gy]=project([garage.stair,garage.level,garage.landing+garage.steps*garage.tread])
      const dx=gx-cx,dy=gy-cy,k=Math.max(1,Math.abs(dx)/(cx-13),Math.abs(dy)/((dy>0?height-cy:cy)-10))
      if(!riding&&Math.hypot(dx,dy)>14){
        // Leave the north marker visible when facing away from the stairs.
        const px=cx+dx/k,py=cy+dy/k
        const north=Math.min((width/2-10)/Math.abs(u),(c>0?cy-10:height-cy-10)/Math.abs(c))
        const overlaps=Math.hypot(px-cx-north*u,py-cy+north*c)<23
        pen.save();pen.translate(px,overlaps?py+(py<cy?19:-19):py)
        pen.fillStyle='#155b4a';pen.beginPath();pen.roundRect(-12,-8,24,16,4);pen.fill()
        pen.fillStyle='#edffe8';pen.font='bold 10px system-ui';pen.textAlign='center';pen.textBaseline='middle'
        pen.fillText('步梯',0,0);pen.restore()
      }
    }
    // View cone stays forward. Looking over the shoulder leaves the
    // chassis or body arrow pointing in its actual direction of travel.
    pen.save();pen.translate(cx,cy)
    const glow=pen.createRadialGradient(0,0,2,0,0,38)
    glow.addColorStop(0,'#ffffff99');glow.addColorStop(1,'#ffffff00')
    pen.fillStyle=glow;pen.beginPath();pen.moveTo(0,0);pen.arc(0,0,38,-2.18,-.96);pen.fill()
    pen.rotate(theta-heading)
    pen.beginPath();pen.moveTo(0,-9);pen.lineTo(6.4,6.3);pen.lineTo(0,3.7);pen.lineTo(-6.4,6.3);pen.closePath()
    pen.strokeStyle='#122622';pen.lineWidth=2.4;pen.stroke();pen.fillStyle='white';pen.fill();pen.restore()
    const l=Math.min((width/2-10)/Math.abs(u),(c>0?cy-10:height-cy-10)/Math.abs(c))
    const nx=cx+l*u,ny=cy-l*c
    pen.textAlign='center';pen.font='700 10px system-ui'
    pen.fillStyle='#0b1a1bc4';pen.beginPath();pen.arc(nx,ny,8,0,Math.PI*2);pen.fill()
    pen.fillStyle='#f7f9ee';pen.fillText('N',nx,ny+3.5)
    this.drawn={width,height,x:p[0],z:p[2],theta,heading,riding:!!riding,scale:s,path,mission}
  }
}

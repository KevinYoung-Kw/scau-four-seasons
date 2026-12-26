// SPDX-License-Identifier: MIT
import type {Vec,WorldDef} from './schema'
import {surfaceFor} from './surface'

/** Metres. along is a unit vector in XZ, pointing along the road. The lateral
 * taper is inside halfWidth. Beyond that edge a wheel sees ordinary pavement. */
export type SpeedHump={
  id:string;kind:'large'|'small';center:Vec;along:[number,number]
  halfLength:number;halfWidth:number;height:number;taper:number
  existingArt?:boolean
  // Raised table with a straight approach on each end, in metres.
  rampLength?:number
  ground?:(x:number,z:number)=>number
}

export function humpCoordinates(h:SpeedHump,x:number,z:number):[number,number]{
  const [u,v]=h.along,dx=x-h.center[0],dz=z-h.center[2]
  return [u*dx+v*dz,v*dx-u*dz]
}
export function humpBase(h:SpeedHump,x:number,z:number){
  return h.ground?.(x,z)??h.center[1]
}
export function nearHump(humps:readonly SpeedHump[],x:number,z:number,radius:number){
  let best:SpeedHump|undefined,nearest=Infinity
  for(const h of humps){
    const bound=radius+h.halfWidth+h.halfLength
    if(Math.abs(x-h.center[0])>bound||Math.abs(z-h.center[2])>bound)continue
    const [s,t]=humpCoordinates(h,x,z)
    const d=Math.max(0,Math.abs(s)-h.halfLength)**2+Math.max(0,Math.abs(t)-h.halfWidth)**2
    if(d<=radius*radius&&d<nearest){nearest=d;best=h}
  }
  return best
}

function profile(h:SpeedHump,s:number,t:number){
  const x=Math.abs(s),inside=h.halfWidth-Math.abs(t)
  if(x>=h.halfLength||inside<=0)return 0
  const q=h.taper>0?Math.min(1,inside/h.taper):1
  const fade=q*q*q*(10+q*(-15+6*q))
  if(h.rampLength)return fade*h.height*Math.min(1,(h.halfLength-x)/h.rampLength)
  if(h.kind==='small'){
    // East gate moulded rubber: circular segment through both toes and crown.
    const r=(h.halfLength**2+h.height**2)/(2*h.height)
    return fade*(Math.sqrt(Math.max(0,r*r-x*x))-r+h.height)
  }
  // Broad asphalt crown and cosine shoulders from ride69/road/profile67.py.
  const u=x/h.halfLength,c=.534/.88,ramp=Math.max(0,(u-c)/(1-c))
  return fade*h.height*(.5+.5*Math.cos(Math.PI*ramp))*(1-.14*u*u)
}
export function humpHeight(h:SpeedHump,x:number,z:number){
  const [s,t]=humpCoordinates(h,x,z)
  return profile(h,s,t)
}

/** One tessellation for the collider and the paint. Duplicate only the
 * vertices at colour seams. FIX_INTERNAL_EDGES welds them on the Rapier side. */
export function humpMesh(h:SpeedHump){
  const vertices:number[]=[],indices:number[]=[],colors:number[]=[]
  const long=h.kind==='large',steps=long?64:32
  const [u,v]=h.along
  const cuts=new Set([-h.halfWidth,0,h.halfWidth])
  for(let i=1;i<9;i++){
    const t=h.halfWidth-h.taper*i/8
    cuts.add(t);cuts.add(-t)
  }
  const pitch=long?1.26:.526
  for(let j=-Math.ceil(h.halfWidth/pitch);j<=Math.ceil(h.halfWidth/pitch);j++){
    for(const t of [j*pitch,j*pitch-pitch/2])if(Math.abs(t)<h.halfWidth)cuts.add(t)
  }
  const lines=[...cuts].sort((a,b)=>a-b)
  for(let j=1;j<lines.length;j++){
    const a=lines[j-1],b=lines[j],start=vertices.length/3
    const yellow=Math.floor((a+b)/pitch)%2!==0
    const rgb=yellow?[.89,.485,.068]:[.085,.082,.089]
    for(let i=0;i<=steps;i++){
      const s=(2*i/steps-1)*h.halfLength
      for(const t of [a,b]){
        const x=h.center[0]+u*s+v*t,z=h.center[2]+v*s-u*t
        vertices.push(x,humpBase(h,x,z)+profile(h,s,t),z)
        colors.push(...rgb)
      }
      const k=start+i*2
      if(i<steps)indices.push(k,k+2,k+3,k,k+3,k+1)
    }
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices),colors:new Float32Array(colors)}
}

export function speedHumpsFor(def:WorldDef):readonly SpeedHump[]{
  if(def.id!=='campus'||!def.atlas)return []
  const surface=surfaceFor(def)
  if(!surface)return []
  const integrated=!!surface.layers?.viaduct&&!!def.models.zijingspan
  // The GLB already contains the paint and the crown. Sample its local
  // approach sheet, excluding the old ground below and the crown itself.
  const grade=(x:number,z:number)=>integrated?
    surface.levels(x,z).find(hit=>hit.id.startsWith('surface.zijing-approach.'))?.y??surface.height(x,z):
    surface.height(x,z)
  const x=282,z=483.663,angle=Math.atan(.008733)
  const bridge:SpeedHump={id:'surface.hump.zijing-west',kind:'large',
    center:[x,grade(x,z),z],along:[Math.cos(angle),Math.sin(angle)],
    halfLength:.88,height:.060,halfWidth:6.05,taper:1.1,ground:grade,existingArt:integrated}
  // Gate local X, Y and rotation are those of scripts/inspection/gates/fit.py.
  // Keep the two existing visual strips, conform each collision skin to the
  // walkable plaza rather than the lower terrain grid under the gate.
  function gate(localX:number,width:number,height:number):SpeedHump{
    const theta=1.32740562190306*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta)
    const gx=955.423+c*localX-s*6.70,gz=699.962+s*localX+c*6.70
    const ground=(x:number,z:number)=>surface!.levels(x,z).reduce((y,f)=>
      f.id.startsWith('surface.taishan-huijinggate-floor.')?Math.max(y,f.y):y,surface!.height(x,z))
    return {id:'surface.hump.east-gate.'+localX,kind:'small',existingArt:true,
      center:[gx,ground(gx,gz),gz],along:[c,s],halfLength:width/2,halfWidth:.79,
      height,taper:.134,ground}
  }
  const humps=[bridge,gate(7.68,.318,.039),gate(9.205,.327,.043)]
  // The east survey has five sets of yellow lines but just two raised
  // tables. Their transverse limits are inset 2.55 m from either curb.
  if(integrated&&def.models.eastapproach){
    const ground=(x:number,z:number)=>surface.roadHeight(x,z)
    for(const [x,north,south] of [[628,476.85,484.85],[746.8,476.3584,484.85]]){
      const z=(north+south)/2
      humps.push({id:'surface.hump.zijing-east.'+x,kind:'large',existingArt:true,ground,
        center:[x,ground(x,z),z],along:[1,0],halfLength:1.4,halfWidth:(south-north)/2,
        height:.036,rampLength:.45,taper:.10})
    }
  }
  return humps
}

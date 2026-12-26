// SPDX-License-Identifier: MIT
// Optional receiver-only approximation for dense, round street fittings.
// Keep it independent of physics and of the distant solar depth budget.
import * as T from 'three'
import type {SurfaceData} from '../content/surface'

const limit=24
const reachSquared=18
// Round outwards to cover both CPU and shader position rounding.
const reach=Math.sqrt(reachSquared)+.01
type Part={x0:number;x1:number;z0:number;z1:number;y0:number;y1:number;
  a0:number;a1:number;b0:number;b1:number;n:number}
function merge(a:Part,b:Part){
  a.x0=Math.min(a.x0,b.x0);a.x1=Math.max(a.x1,b.x1)
  a.z0=Math.min(a.z0,b.z0);a.z1=Math.max(a.z1,b.z1)
  a.y0=Math.min(a.y0,b.y0);a.y1=Math.max(a.y1,b.y1)
  a.a0=Math.min(a.a0,b.a0);a.a1=Math.max(a.a1,b.a1)
  a.b0=Math.min(a.b0,b.b0);a.b1=Math.max(a.b1,b.b1)
  a.n+=b.n
}

// Kind 19 is the spun stone and planter group in this WSP export. Chunks
// split its contours. Keep support in four horizontal directions to reject
// boxes, strips and incomplete arcs when the fragments come back together.
export function fixtures(p:Int16Array,ink:Uint8Array,x:number,y:number,z:number,step:number){
  let parts:Part[]|undefined
  let prev:Part|undefined
  for(let i=0,a=3;i<p.length;i+=9,a+=12){
    if(ink[a]!==19)continue
    parts??=[]
    for(let j=i;j<i+9;j+=3){
      const u=x+p[j]*step,v=z+p[j+2]*step,h=y+p[j+1]*step
      if(!prev||u<prev.x0-.115||u>prev.x1+.115||v<prev.z0-.115||v>prev.z1+.115){
        prev=parts.find(g=>u>=g.x0-.115&&u<=g.x1+.115&&v>=g.z0-.115&&v<=g.z1+.115)
        if(!prev){
          if(parts.length>=limit*2)return
          prev={x0:u,x1:u,z0:v,z1:v,y0:h,y1:h,a0:u+v,a1:u+v,b0:u-v,b1:u-v,n:0}
          parts.push(prev)
        }
      }
      const g:Part=prev
      g.x0=Math.min(g.x0,u);g.x1=Math.max(g.x1,u)
      g.z0=Math.min(g.z0,v);g.z1=Math.max(g.z1,v)
      g.y0=Math.min(g.y0,h);g.y1=Math.max(g.y1,h)
      g.a0=Math.min(g.a0,u+v);g.a1=Math.max(g.a1,u+v)
      g.b0=Math.min(g.b0,u-v);g.b1=Math.max(g.b1,u-v)
      g.n++
    }
  }
  return parts
}

type Ground=Pick<SurfaceData,'inBounds'|'isWet'|'height'|'omitted'|'shape'|'cols'>
function support(data:Ground,x:number,z:number){
  if(!data.inBounds(x,z)||data.isWet(x,z))return
  const h=data.shape
  const cell=Math.floor((z-h.z)/h.step)*(data.cols-1)+Math.floor((x-h.x)/h.step)
  if(data.omitted(cell))return
  return data.height(x,z)
}

function shape(data:Ground,p:Part){
  if(p.n<120)return
  const d=p.x1-p.x0,w=p.z1-p.z0,h=p.y1-p.y0
  if(h<.2||h>.9||d<.28||d>1.25||Math.abs(w-d)>.044)return
  const x=(p.x0+p.x1)*.5,z=(p.z0+p.z1)*.5,r=(d+w)*.25
  if(Math.abs((p.a1-p.a0)*Math.SQRT1_2-2*r)>.045||
    Math.abs((p.b1-p.b0)*Math.SQRT1_2-2*r)>.045)return
  const y=support(data,x,z)
  if(y===undefined||p.y0-y<-.032||p.y0-y>.12)return
  for(const [u,v] of [[x-r,z],[x+r,z],[x,z-r],[x,z+r]]){
    const q=support(data,u,v)
    if(q===undefined||Math.abs(y-q)>.029)return
  }
  return {x,z,y,centre:(p.y0+p.y1)*.5,r,h:h*.5}
}

export class FixtureShadows{
  readonly uniforms={
    fixtureCount:{value:0},
    fixtureBounds:{value:new T.Vector4()},
    fixtureBase:{value:Array.from({length:limit},()=>new T.Vector4()),needsUpdate:false},
    fixtureRadii:{value:Array.from({length:limit},()=>new T.Vector2()),needsUpdate:false}
  }
  private fragments:Part[][]=[]
  private seen=0
  private dirty=false
  include(parts:Part[]){
    if(this.fragments[this.seen]!==parts){
      this.fragments[this.seen]=parts
      this.dirty=true
    }
    this.seen++
  }
  update(data:Ground){
    const changed=this.dirty||this.fragments.length!==this.seen
    this.fragments.length=this.seen;this.seen=0;this.dirty=false
    if(!changed)return
    const u=this.uniforms
    u.fixtureCount.value=0
    // Only the count is read when no supported contour is in range.
    u.fixtureBase.needsUpdate=u.fixtureRadii.needsUpdate=false
    const joined:Part[]=[]
    for(const group of this.fragments)for(const p of group){
      const part={...p}
      for(let i=joined.length-1;i>=0;i--){
        const q=joined[i]
        if(part.x0>q.x1+.115||part.x1<q.x0-.115||part.z0>q.z1+.115||part.z1<q.z0-.115)continue
        merge(part,q);joined.splice(i,1)
      }
      if(joined.length>=limit*3)return
      joined.push(part)
    }
    // A road can fill the viewport while all its fixtures are off screen.
    // Bound the existing support circles once when the loaded set changes.
    const bounds=u.fixtureBounds.value.set(Infinity,Infinity,-Infinity,-Infinity)
    for(const part of joined){
      const f=shape(data,part)
      if(!f)continue
      const i=u.fixtureCount.value++
      bounds.x=Math.min(bounds.x,f.x-reach);bounds.y=Math.min(bounds.y,f.z-reach)
      bounds.z=Math.max(bounds.z,f.x+reach);bounds.w=Math.max(bounds.w,f.z+reach)
      u.fixtureBase.value[i].set(f.x,f.z,f.y,f.centre)
      u.fixtureRadii.value[i].set(f.r,f.h)
      if(u.fixtureCount.value===limit)break
    }
    if(u.fixtureCount.value)u.fixtureBase.needsUpdate=u.fixtureRadii.needsUpdate=true
    else bounds.set(0,0,0,0)
  }
}

export const fixtureShadows=/*glsl*/`
#ifdef FIXTURE_SHADOWS
uniform int fixtureCount;
uniform vec4 fixtureBounds;
uniform vec4 fixtureBase[${limit}];
uniform vec2 fixtureRadii[${limit}];
// Project an ellipsoid towards the actual sun. Preserve vertical gaps:
// a higher obstacle gives a softer shadow offset further from the base.
vec2 fixtureVisibility(vec3 p,vec3 source){
  if(any(lessThan(p.xz,fixtureBounds.xy))||any(greaterThan(p.xz,fixtureBounds.zw)))return vec2(0.);
  float shade=.0,contact=.0;
  for(int i=0;i<${limit};i++){
    if(i>=fixtureCount)break;
    vec4 anchor=fixtureBase[i];
    vec2 offset=anchor.xy-p.xz;
    float dist2=dot(offset,offset);
    if(abs(anchor.z-p.y)>.067||dist2>${reachSquared}.)continue;
    vec3 scale=fixtureRadii[i].xyx;
    vec3 v=vec3(offset.x,anchor.w-p.y,offset.y)/scale;
    vec3 ray=normalize(source/scale);
    float along=max(0.,dot(v,ray));
    float edge=length(v-ray*along);
    float feather=.115+.028*along;
    float receive=(1.-smoothstep(.019,.067,abs(anchor.z-p.y)))*(1.-smoothstep(9.,${reachSquared}.,dist2));
    shade=max(shade,receive*(1.-smoothstep(1.-feather,1.+feather,edge)));
    float r2=dot(v,v);
    contact=max(contact,receive*clamp(v.y/max(.01,r2*sqrt(r2)),0.,1.));
  }
  return vec2(contact,shade);
}
#endif
`

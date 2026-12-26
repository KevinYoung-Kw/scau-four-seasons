// SPDX-License-Identifier: MIT
import type {Group,Mesh} from 'three'
import type {PoseFrame} from './pose'

const clamp=(x:number,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x))
function smooth(a:number,b:number,x:number){
  const u=clamp((x-a)/(b-a))
  return u*u*(3-2*u)
}

type Channels={weights:number[],smile:number,left:number,right:number,blinkL:number,blinkR:number}

/** Run after the skeletal pose. Own only the five animated C02 channels.
 * Shape keys selected by the player or the NPC wardrobe remain untouched. */
export function makeExpressions(root:Group,id:number):(f:PoseFrame)=>void{
  const channels:Channels[]=[]
  root.traverse(node=>{
    const mesh=node as Mesh
    const d=mesh.morphTargetDictionary,weights=mesh.morphTargetInfluences
    if(!d||!weights)return
    channels.push({weights,smile:d.smile,left:d.lookLeft,right:d.lookRight,
      blinkL:d['blink.L'],blinkR:d['blink.R']})
  })
  if(!channels.length)return ()=>{}

  // The source texture has raised lip corners at zero. A small reverse
  // displacement restores a relaxed mouth on both the full and reduced rigs.
  const neutral=-.79+.042*Math.sin(id*2.37)
  const clockOffset=(id*1.913)%3.83
  let last=-Infinity,slot=-1,blinkAt=2,glanceAt=.4,glanceSize=0
  let gaze=0,head=0,smile=neutral,lid=.05
  return f=>{
    const t=f.time+clockOffset
    const elapsed=t-last
    const reset=elapsed<0||elapsed>.4
    last=t
    const dt=reset?Infinity:elapsed
    const cycle=Math.floor(t/3.83),local=t-cycle*3.83
    // Irregular timing sampled from simulation time, also for distant
    // characters whose display poses are only evaluated every few frames.
    if(cycle!==slot){
      slot=cycle
      const phase=cycle*4.17+id*7.19
      blinkAt=2.19+.94*Math.sin(phase+.55)
      glanceAt=.48+.28*Math.cos(phase*1.54)
      glanceSize=.255*Math.cos(phase*1.9+.28)
    }

    const wave=smooth(0,.24,f.wave)*(1-smooth(.49,1,f.wave))
    const driver=f.driving&&!f.passenger&&!f.rear
    const speed=Math.abs(f.speed)
    const exertion=Math.max(smooth(2.5,5.6,speed),clamp(f.air),
      smooth(0,.2,f.vault)*(1-smooth(.65,1,f.vault)),
      smooth(0,.2,f.kick)*(1-smooth(.55,1,f.kick)))
    const landing=clamp((f.landing??0)/.34)
    const relaxed=(1-smooth(0,1.8,speed))*(1-wave)*(1-exertion)*(driver?0:1)
    const mouth=neutral+.73*wave-.087*exertion+.026*relaxed*Math.sin(t*1.16+id)
    smile+=(mouth-smile)*(1-Math.exp(-(mouth>smile?10:6.7)*dt))

    // Positive yaw faces +X. In the C02 GLBs the iris keys are named
    // from the viewer's perspective: lookRight moves both pupils toward +X.
    const aim=clamp(f.look,-1,1)
    head+=(aim-head)*(1-Math.exp(-9*dt))
    const lead=driver?f.steer*.68:f.driving?0:clamp(f.turn*.042,-.29,.29)
    const since=local-glanceAt
    const aside=glanceSize*smooth(0,.065,since)*(1-smooth(.48,.6,since))*
      relaxed*(1-smooth(.02,.33,Math.abs(aim)))
    const target=clamp(.53*aim+1.12*(aim-head)+lead+aside,-.74,.74)
    gaze+=(target-gaze)*(1-Math.exp(-30*dt))

    // Faster closure than reopening. A short closed interval survives
    // frame skipping without adding an extra lid mesh or moving the iris.
    const u=local-blinkAt
    const blink=smooth(0,.062,u)*(1-smooth(.091,.207,u))
    const ease=.039+.023*relaxed+.089*smooth(.07,.7,smile-neutral)+.044*exertion+.13*landing
    lid+=(ease-lid)*(1-Math.exp(-15*dt))
    const closure=lid+(1-lid)*blink
    for(const c of channels){
      const w=c.weights
      if(c.smile!==undefined)w[c.smile]=smile
      if(c.blinkL!==undefined)w[c.blinkL]=closure
      if(c.blinkR!==undefined)w[c.blinkR]=closure
      if(c.right!==undefined)w[c.right]=Math.max(0,gaze)
      if(c.left!==undefined)w[c.left]=Math.max(0,-gaze)
    }
  }
}

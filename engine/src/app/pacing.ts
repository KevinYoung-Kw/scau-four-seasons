// SPDX-License-Identifier: MIT
import type {View} from '../view/scene'
import type {World} from '../kernel/world'
import {DT} from '../kernel/protocol'

// Preserve short compositor stalls but never drive a vehicle for seconds
// on stale controls. On foot, discard any extra debt inherited on exit.
export function simulationDebt(acc:number,elapsed:number,driving:boolean){
  return driving?Math.min(.3,acc+elapsed):Math.min(DT,acc)+Math.min(.12,elapsed)
}

// Keep the 90 Hz integrator intact. Put a hard limit on a single task
// as well as a wall-clock budget when collision tests get expensive.
export const yieldDriving=(steps:number,ms:number)=>steps>=9||steps>=3&&ms>=13

/** Back pressure for a CPU WebGL device. Never wait on a fence, never
 * enqueue a second expensive image while the last one is incomplete.
 * Simulation, pointer events, clocks and the DOM continue independently. */
export class Pacing{
  private fence:WebGLSync|null=null
  private key=''
  private last=-1
  private settle=0
  private dropped=0
  private idle=0
  private frames:number[]=[]
  private simulation:number[]=[]
  private steps=0
  private previous=-1
  private lastGpu=0
  private peak=0
  private lastScene=0
  constructor(private view:View,private world:World){}
  private sample(list:number[],value:number){
    list.push(value)
    if(list.length>240)list.shift()
  }
  recordSim(ms:number,ticks:number){
    if(ticks){this.steps+=ticks;this.sample(this.simulation,ms/ticks)}
  }
  draw(time:number,dt:number,paused:boolean,fraction=1){
    const v=this.view,w=this.world,gl=v.renderer.getContext() as WebGL2RenderingContext
    if(v.software){
      if(this.fence){
        const status=gl.clientWaitSync(this.fence,0,0)
        if(status===gl.TIMEOUT_EXPIRED&&time-this.last<5000){this.dropped++;return false}
        gl.deleteSync(this.fence);this.fence=null
        this.lastGpu=time-this.last
        this.peak=Math.max(this.peak,this.lastGpu)
      }
      const a=w.actor,street=v.landscape?.metrics
      const key=[...a.p.map(x=>Math.round(x*200)),a.yaw,a.pitch,a.held,a.riding,a.destination,a.seated?.slot,
        a.transition?.index,a.stance?.phase,w.state.badminton||w.state.benchReturn?w.state.tick:0,v.first,v.zoom,v.phone,v.handset,v.handsetTap?.phase,v.player.display.revision,v.debug,v.scale,w.events.seq,w.state.hour,
        innerWidth,innerHeight,street?.loaded,street?.waiting].join(',')
      const changed=this.key!==key
      if(changed){this.key=key;this.settle=time+280}
      const moving=!paused&&(!!w.rhythm.active||v.arcade.framing||w.state.weather.remaining||w.state.weather.rain>.001||v.weather.pending||v.water?.near&&time-this.last>84||
        a.facing?.pivot||a.held||w.rides.some(e=>{
          const bus=w.state.vehicles[e.id]
          return bus.coast||bus.service&&v.bindings.get(e.id)?.mesh.visible
        })||v.holding||w.doors.some(d=>w.state.gates[d.id].dir)||
        w.physics.dynamic.some(id=>w.physics.object(id).isMoving()))
      if(!v.transit?.active&&!v.journey?.pending&&!changed&&!moving&&v.metrics.frame>=3&&time>this.settle&&time-this.last<1800){
        this.idle++;return false
      }
      dt=this.last>0?Math.min((time-this.last)*.001,.118):dt
    }
    const before=performance.now()
    v.frame(dt,paused?1:fraction)
    this.lastScene=performance.now()-before
    if(this.previous>=0&&time>this.previous)this.sample(this.frames,time-this.previous)
    this.previous=time;this.last=time
    if(v.software){
      this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
      gl.flush()
    }
    return true
  }
  get metrics(){
    const info=(values:number[])=>{
      const a=values.slice().sort((a,b)=>a-b)
      return {count:a.length,median:a[a.length>>1]??0,p95:a[Math.floor(.95*a.length)]??0,max:a.at(-1)??0}
    }
    return {intervalMs:info(this.frames),stepMs:info(this.simulation),fixedSteps:this.steps,
      submittedMs:this.lastScene,fenceObservedMs:this.lastGpu,peakFenceObservedMs:this.peak,
      busySkipped:this.dropped,idleSkipped:this.idle}
  }
}

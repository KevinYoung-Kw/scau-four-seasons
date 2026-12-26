// SPDX-License-Identifier: MIT
// Optional oscillator and filtered noise synthesis. No recorded samples,
// network requests or audio context until the user selects sound.
export function sound(offline=null){
  let ctx,output,voices,noise,enabled=false,previous,lastHit,rods=0,pressure=1
  let work=0,tears=0,contacts=0,clock=0,pieces=0,bounces=0,blades=0
  const {abs,max,min,hypot}=Math
  function voice(type,freq,q=1,start=0) {
    const gain=ctx.createGain()
    gain.gain.value=0
    gain.connect(output)
    const source=type==='noise'?ctx.createBufferSource():ctx.createOscillator()
    let pitch
    if(type==='noise'){
      source.buffer=noise
      source.loop=true
      const filter=ctx.createBiquadFilter()
      filter.type='bandpass'
      pitch=filter.frequency
      filter.Q.value=q
      source.connect(filter).connect(gain)
    }else{
      source.type=type
      source.connect(gain)
      pitch=source.frequency
    }
    pitch.value=freq
    if(type==='noise')source.start(start,(freq*.00317)%1.99)
    else source.start(start)
    return {gain:gain.gain,pitch,source}
  }
  function impact(freq,duration,volume,tone=false,delay=0,end=.41,q=.68){
    const t=clock+delay,v=voice(tone?'sine':'noise',freq,q,t)
    v.gain.setValueAtTime(0,t)
    v.gain.linearRampToValueAtTime(volume,t+.0016)
    v.gain.exponentialRampToValueAtTime(.0001,t+duration)
    v.pitch.setValueAtTime(freq,t)
    v.pitch.exponentialRampToValueAtTime(freq*end,t+duration)
    v.source.stop(t+duration)
  }
  // Inharmonic panel modes ring through the initial compression. Carbon
  // instead gives short, dry transients at spar and mount failure.
  function crash(amount,race,f){
    const rate=.5+.5*f
    impact(91*f,.78/rate,amount*.86,true,0,.57)
    impact(241*f,.81/rate,amount*1.24)
    impact(2420*f,.34/rate,amount*.54)
    if(race)return
    for(const [hz,vol,decay] of [[153,.24,1.13],[291,.18,.94],[438,.13,.82],
      [674,.076,.68],[1247,.058,.48],[2120,.043,.36]]){
      impact(hz*f,decay/rate,amount*vol,true,.012/rate,.955)
    }
    for(const [time,frequency,gain] of [[.026,1040,.98],[.063,413,.9],[.098,3220,.42],
      [.136,645,.73],[.212,2150,.29],[.323,378,.24],[.48,965,.14]]){
      impact(frequency*f,.29/rate,gain*amount,false,time/rate,.62,1.55)
    }
  }
  function fracture(e,rate){
    const {material,speed,step}=e
    const level=min(.46,.032+.019*speed),v=step%7
    if(material==='lamp'||material==='lens'){
      impact(1070*rate,.052,level*.44,false,.001,.58,1.22)
      if(e.cover)impact(2530*rate,.03,level*.28,false,.016,.66,1.27)
      return
    }
    const brittle=['glass','mirror','laminate'].includes(material)
    if(brittle){
      impact((2450+117*v)*rate,.114,level,false,.001,.56,1.71)
      if(material==='laminate')return
      for(let i=0;i<min(7,e.fragments||3);i++){
        const tick=.017*i+.006*((i*step+1)%4)+.015
        impact((3611+((i+5)*1907+v*127)%3079)*rate,.09+v*.008,
          level*.21,true,tick/(rate+.12),.96)
      }
    }else if(material==='steel'){
      impact((265+v*23)*rate,.58,level*.74,true,.006,.8)
      impact(1470*rate,.135,level,false,.018)
    }else{
      impact((473+v*34)*rate,.16,level*.7,false,.002,.54)
      impact((1542+v*63)*rate,.071,level*.87,false,.019,.79,1.6)
    }
  }
  function toggle(){
    if(!ctx){
      ctx=offline||new AudioContext()
      const limiter=ctx.createDynamicsCompressor()
      output=ctx.createGain()
      output.gain.value=0
      output.connect(limiter).connect(ctx.destination)
      noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate)
      const values=noise.getChannelData(0)
      let seed=41
      for(let i=0;i<values.length;i++){
        seed=Math.imul(seed,1664525)+1013904223>>>0
        values[i]=seed/2147483648-1
      }
      voices=[voice('triangle',120),voice('sine',240),voice('noise',255),
        voice('noise',1450,2),voice('noise',3200,1.2)]
    }
    enabled=!enabled
    if(enabled&&!offline)ctx.resume()
    if(!enabled)output.gain.setTargetAtTime(0,ctx.currentTime,.015)
    previous=null
    return enabled
  }
  function update(car,pause,slow,at){
    if(!enabled)return
    const t=clock=at??ctx.currentTime, factor=slow?.46:1
    const quiet=pause||(!offline&&document.hidden)
    output.gain.setTargetAtTime(quiet?0:.44,t,.016)
    const hit=car.events.at(-1),broken=car.wheels.filter(w=>w.broken).length
    const tyre=min(...car.wheels.map(w=>w.pressure))
    const race=car.model==='formula'
    const failures=car.wing?.events.length||0
    const flaps=car.wing?.flaps??[]
    const landings=race?[car.wing.drop,car.breaks[-1],car.breaks[1],...flaps].filter(p=>p?.landed).length:0
    const joints=car.failures??car.detached??[]
    const knocks=car.knocks??[]
    const fresh=car!==previous
    if(!fresh&&!quiet){
      if(hit&&hit.step!==lastHit)crash(min(1,hit.speed/25),race,factor)
      const load=min(1,Math.sqrt(max(0,car.work-work)/59000))
      if(load>.09){
        impact((race?1700:680)*factor,.135,.55*load)
        impact((2120+car.steps%13*109)*factor,.097,.31*load,false,.011,.78)
      }
      for(let n=max(pieces,joints.length-6);n<joints.length;n++)fracture(joints[n],factor)
      for(let n=max(bounces,knocks.length-4);n<knocks.length;n++){
        const hit=knocks[n]
        impact((hit.hz+hit.step%89)*factor,.11,min(.23,hit.level),false,.003,.61,1.8)
      }
      if(broken>rods)impact(2700*factor,.24,.51)
      if(failures>tears){
        impact(3620*factor,.18,.6)
        impact(780*factor,.22,.73,false,.016)
      }
      for(let i=blades;i<flaps.length;i++){
        const edge=flaps[i],delay=(i-blades)*.004
        impact((Math.abs(edge.side)===2?2610:2140)*factor,.078,.23,false,delay,.68,2.3)
        impact(840*factor,.092,.12,true,delay+.003,.3)
      }
      if(landings>contacts){
        impact(412*factor,.31,.49)
        impact(1590*factor,.25,.34,false,.057)
      }
    }
    const leak=!fresh&&tyre<pressure
    pieces=joints.length;bounces=knocks.length
    work=car.work
    tears=failures
    blades=flaps.length
    contacts=landings
    lastHit=hit?.step
    rods=broken
    pressure=tyre
    previous=car
    if(quiet)return
    const speed=car.speed
    const spin=abs(car.wheels.at(-1).omega+car.wheels.at(-(car.p?.rearCount||(car.wheels.length===2?1:2))).omega)*.5
    const frequency=race?132+min(spin,176)*3.8:95+spin*15
    const level=(race?.085:.019*min(1,speed/6))*(1+abs(car.throttle))
    const slip=max(...car.wheels.map(w=>w.load>0?hypot(w.angle,w.slip):0))
    const mix=[[frequency,level],[frequency*2.01,level*.22],
      [210+6*speed,min(.26,speed*.008)],[1120+min(800,slip*255),
        min(1,speed/6)*min(.18,max(0,slip-.116)*.5)],[3800,leak?.035:0]]
    for(let i=0;i<voices.length;i++){
      const v=voices[i]
      v.pitch.setTargetAtTime(mix[i][0]*factor,t,.04)
      v.gain.setTargetAtTime(mix[i][1],t,.035)
    }
  }
  if(!offline)document.addEventListener('visibilitychange',()=>{
    if(ctx&&document.hidden)output.gain.setTargetAtTime(0,ctx.currentTime,.015)
  })
  return {toggle,update}
}

// SPDX-License-Identifier: MIT
// Sampled on physics ticks so pausing, seeking and recording at a different
// frame rate reproduce the very same curves. Rigid translation and rotation
// are removed by the accelerating coordinate frame in shell.mjs.
const windowSize=180
const hues=['#ffbd56','#68edc1','#7ebfff']
const names=['车头','座舱','车尾']

export class SectionHistory{
  constructor(){
    this.values=new Float32Array(windowSize*3)
    this.peaks=[0,0,0]
    this.count=0
  }
  record(shell){
    const k=3*(this.count++%windowSize)
    for(let j=0;j<3;j++){
      const start=(2-j)*16
      let q=0
      for(let i=start;i<start+4;i++){
        const n=shell.nodes[i]
        q=Math.max(q,n.dx*n.dx+n.dy*n.dy+n.ds*n.ds)
      }
      const mm=1000*Math.sqrt(q)
      this.values[k+j]=mm
      this.peaks[j]=Math.max(mm,this.peaks[j])
    }
  }
}

export function oscilloscope(canvas){
  const ctx=canvas.getContext('2d')
  const left=9,right=710,top=56,bottom=174
  const font='"Microsoft Yahei", sans-serif'
  let last,tick
  return trace=>{
    canvas.hidden=!trace
    if(!trace||last===trace&&tick===trace.count)return
    last=trace;tick=trace.count
    ctx.clearRect(0,0,canvas.width,canvas.height)
    const scale=Math.max(25,Math.ceil(Math.max(...trace.peaks)/25)*25)
    const x=t=>left+t*(right-left)/(windowSize-1)
    const y=v=>bottom-v*(bottom-top)/scale
    ctx.lineWidth=1
    ctx.strokeStyle='#adc8d954'
    ctx.beginPath()
    for(let j=0;j<=4;j++){
      const a=y(j*scale/4)
      ctx.moveTo(left,a);ctx.lineTo(right,a)
    }
    for(let j=0;j<=5;j++){
      const a=x(j*(windowSize-1)/5)
      ctx.moveTo(a,top);ctx.lineTo(a,bottom)
    }
    ctx.stroke()
    ctx.font='bold 24px '+font
    ctx.fillStyle='#f2f8f8'
    ctx.fillText('位移峰值',7,33)
    ctx.font='23px Arial'
    ctx.fillText('mm',114,33)
    ctx.fillStyle='#c0d2da'
    ctx.fillText('0.5 s',652,33)
    for(let i=0;i<3;i++){
      ctx.lineWidth=3.6
      ctx.strokeStyle=ctx.fillStyle=hues[i]
      ctx.font='bold 25px '+font
      ctx.fillText(names[i],191+i*148,34)
      ctx.font='bold 30px Arial'
      ctx.fillText(Math.round(trace.peaks[i]),252+i*148,35)
      ctx.beginPath()
      for(let j=0;j<windowSize;j++){
        const k=tick-windowSize+j
        const val=k<0?0:trace.values[3*(k%windowSize)+i]
        if(j===0)ctx.moveTo(x(j),y(val))
        else ctx.lineTo(x(j),y(val))
      }
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(right,y(trace.values[3*((tick+windowSize-1)%windowSize)+i]),5,0,Math.PI*2)
      ctx.fill()
    }
  }
}

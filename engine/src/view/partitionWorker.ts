// SPDX-License-Identifier: MIT
import {binTriangles,type Shape} from './triangleBins'

// A build-time bundle. No dynamic imports, network access or model code.
self.onmessage=({data}:MessageEvent<Shape[]>)=>{
  const bins=data.map(input=>{
    const work=binTriangles(input)
    for(;;){
      const step=work.next()
      if(step.done)return step.value
    }
  })
  self.postMessage(bins,{transfer:bins.flatMap(({records,elements})=>[records.buffer,elements.buffer])})
}

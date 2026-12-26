// SPDX-License-Identifier: MIT
// Snapshot the *active* road subdivisions after all parcel owners have
// retired obsolete samples. The raw survey grid alone has no half-metre cuts.
import {divisions} from '../../../src/content/roadRefinement'
import type {SurfaceData} from '../../../src/content/surface'

export function gradeOffsets(s:SurfaceData){
  const grade=s.layers?.roadbed?.grade,rows:number[][]=[]
  if(grade){
    const width=divisions+1,values=new Int16Array(width*width)
    for(let j=0;j<s.rows-1;j++)for(let i=0;i<s.cols-1;i++){
      const k=j*s.cols+i
      let used=false
      for(let z=0;z<=divisions;z++)for(let x=0;x<=divisions;x++){
        const n=grade.offset(k,x/divisions,z/divisions)
        if(n!==0)used=true
        values[z*width+x]=n
      }
      if(used)rows.push([k,...values])
    }
  }
  return {divisions,cols:s.cols,rows:s.rows,patches:rows}
}

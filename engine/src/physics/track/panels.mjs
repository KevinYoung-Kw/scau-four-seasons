// SPDX-License-Identifier: MIT
const {min,max,abs}=Math
const clamp=(x,a,b)=>min(max(x,a),b),sat=x=>clamp(x,0,1)
function blend(l,r,h,j,k,t,y,u,key){
  const lo=l[k][key]*(1-t)+r[k][key]*t,hi=h[k][key]*(1-t)+j[k][key]*t
  const farLo=l[k+1][key]*(1-t)+r[k+1][key]*t,farHi=h[k+1][key]*(1-t)+j[k+1][key]*t
  return (lo*(1-y)+hi*y)*(1-u)+(farLo*(1-y)+farHi*y)*u
}
// A compressed panel can fold out of plane. Its available arch height comes
// from the shortening of that span, so an unloaded elastic span flattens.
export function sample(z,cross,along,y,out) {
  out.cross=out.lift=0
  const u=sat(.5+.5*(cross-(z.center??0))/z.span)*(z.count-1),i=min(z.count-2,Math.floor(u)),t=u-i
  const a=z.rails[i],b=z.rails[i+1]
  const f=max(0,(a.reach+(b.reach-a.reach)*t-along)*2/z.depth)
  if(f>=2){out.q=out.fold=out.strain=0;return}
  const k=f<1?0:1, v=f-k
  const low=a.low+(b.low-a.low)*t
  const height=sat((y-low)/(a.high+(b.high-a.high)*t-low))
  const l=a.grid[0],r=b.grid[0],h=a.grid[1],j=b.grid[1]
  const near=(l[k].q*(1-t)+r[k].q*t)*(1-height)+(h[k].q*(1-t)+j[k].q*t)*height
  const far=(l[k+1].q*(1-t)+r[k+1].q*t)*(1-height)+(h[k+1].q*(1-t)+j[k+1].q*t)*height
  out.q=near+(far-near)*v
  if(z.spatial){
    out.cross=blend(l,r,h,j,k,t,height,v,'cross')
    out.lift=blend(l,r,h,j,k,t,height,v,'lift')
  }
  const shortening=clamp(near-far,0,z.depth*.5)
  const compression=shortening*2/z.depth
  out.strain=compression
  // The ridge is offset toward the weaker end of the span. Keep the
  // ridges continuous over adjoining panel and lamp meshes.
  // A centreline sample has no preferred side. A signed gradient
  // taken only from the right-hand bay lifts mirrored pylons by
  // different amounts, which can select opposite faces of a corner.
  const slope=z.side?1:Math.sign(cross)
  const hinge=clamp(.5+slope*((r[k].q-l[k].q)*.65+.16*cross),.19,.81)
  const tent=min(v/hinge,(1-v)/(1-hinge))
  const edge=abs(2*(cross*3.7-Math.floor(cross*3.7)) - 1)
  const crease=max(0,1-abs(v-.74+.14*edge)*9)
  const fold=tent*(1-.36*compression*edge)-.49*compression*crease
  out.fold=fold*Math.sqrt(shortening*(z.depth-shortening))*.5*height
}

// Material coordinates around the opening, independent of frame rate.
// Store the permanent set in the physics pose. Sampling the live tyre
// only at draw time would let a torn-off wheel pull the arch back out.
const cols=17,rows=11,pitch=.08
export function setArch(wheel,t,front,fit,index){
  const sign=Math.sign(wheel.restX),x=wheel.restX+sign*t.half*.77
  const patch=wheel.archSet??=new Float32Array(cols*rows*4)
  const shape={}
  let changed=false
  // Skip the empty centre of the arch and sections past the returns.
  for(let col=0;col<cols;col++){
    const dz=pitch*(col-8),z=t.restZ+dz
    if(abs(z-t.z)>.62&&front.awake===0)continue
    for(let row=0;row<rows;row++){
      const y=.18+row*pitch,h=y-t.radius
      const edge=Math.sqrt(h*h+dz*dz)-t.radius
      if(edge<-.08||edge>.28)continue
      sample(front,x,-z,y,shape)
      const q=shape.q,px=x+shape.cross,py=y+shape.lift+.84*shape.fold,pz=z+q
      const raised=fit.arch(index,px,py,pz,x,y,z)
      const u=raised?fit.x-px:0,v=raised?fit.y-py:0,r=raised?fit.z-pz:0
      const i=4*(row*cols+col)
      // Buckling of the lip also leaves a crease when its longitudinal
      // support shortens without direct rubber contact.
      const strain=max(0,q-.018)
      const force=Math.sqrt(u*u+v*v+r*r)+.42*strain
      if(force<=.009||force<=patch[i+3]+1e-6)continue
      const yieldRatio=min(.96,1-.009/force)
      const fold=min(.085,.36*strain)*(1-min(1,abs(edge-.064)/.19))
      const inward=min(.145,max(-.17,u*sign*yieldRatio))
      patch[i]=sign*(inward+fold*(edge>.083?-.72:.64))
      patch[i+1]=clamp(v*yieldRatio,-.089,.166)+fold*.52
      patch[i+2]=clamp(r*yieldRatio,-.133,.165)+.84*strain
      patch[i+3]=force
      changed=true
    }
  }
  return changed
}

export function applyArch(t,x,y,z,p,i){
  const set=t.w.archSet
  if(!set)return
  const u=(z-t.restZ)/pitch+8,v=(y-.18)/pitch
  if(u<=0||u>=cols-1||v<=0||v>=rows-1)return
  const side=sat((abs(x)-abs(t.w.restX)+.11)/.19)
  const weight=side*sat(min(u,cols-1-u,v,rows-1-v)*.58)
  if(!weight)return
  const j=Math.floor(u),k=Math.floor(v),a=u-j,b=v-k
  const n=4*(k*cols+j),m=n+cols*4
  for(let l=0;l<4;l++){
    const d=(1-b)*((1-a)*set[n+l]+a*set[n+l+4])+b*((1-a)*set[m+l]+a*set[m+l+4])
    if(l===3)p[i+3]=max(p[i+3],min(1,d*4)*weight)
    else if(l===2)p[i+2]+=weight*(d<0?d:max(0,d-p[i+2]))
    else p[i+l]+=weight*d
  }
}

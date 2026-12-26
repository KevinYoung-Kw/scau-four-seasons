// SPDX-License-Identifier: MIT
// Still air, SI. Flux = projected area times speed (m³/s).
// Integrate quadratic drag analytically at frozen attitude. The impulse
// opposes the local velocity and cannot reverse a lightweight fragment.
// Cd is a broadside estimate. No wind tunnel polar, lift or slipstream.
const halfDensity=.5*1.225
const {abs}=Math

export function resist(v,flux,inverseMass,dt,cd=1.1){
  const f=1/(1+halfDensity*cd*inverseMass*dt*flux)
  v.vx*=f;v.vy*=f;v.vz*=f
}

// Orthogonal projection of a rotating box onto a plane normal to the
// airflow. Use the length, width and thickness of this island, not the
// bounding box of its original owner. r is row-major, local -> world.
export function boxDrag(body,dt){
  const {r,vx,vy,vz,im,shape:{size:[a,b,c]}}=body
  const flux=b*c*abs(vx*r[0]+vy*r[3]+vz*r[6])+
    a*c*abs(vx*r[1]+vy*r[4]+vz*r[7])+
    a*b*abs(vx*r[2]+vy*r[5]+vz*r[8])
  resist(body,flux,im,dt)
}

// A sheet is a station-major grid of top/bottom node pairs. Integrate
// only its mid-surface. The cross product of the diagonals gives twice
// the quad area. Each of the eight corners inherits one eighth, using
// its own velocity so the load also resists free rotation.
export function sheetDrag(nodes,stride,mass,dt){
  for(const n of nodes)n.flux=0
  for(let i=0;i<nodes.length-stride;i+=2){
    if((i+2)%stride===0)continue
    const a=nodes[i],b=nodes[i+1],c=nodes[i+2],d=nodes[i+3]
    const j=i+stride,e=nodes[j],f=nodes[j+1],g=nodes[j+2],h=nodes[j+3]
    const x=g.x-a.x+h.x-b.x,y=g.y-a.y+h.y-b.y,z=g.z-a.z+h.z-b.z
    const u=e.x-c.x+f.x-d.x,v=e.y-c.y+f.y-d.y,w=e.z-c.z+f.z-d.z
    const l=(y*w-z*v)/64,m=(z*u-x*w)/64,n=(x*v-y*u)/64
    for(let k=0;k<4;k++){
      const p=nodes[i+k],q=nodes[j+k]
      p.flux+=abs(l*p.vx+m*p.vy+n*p.vz)
      q.flux+=abs(l*q.vx+m*q.vy+n*q.vz)
    }
  }
  const im=1/mass
  for(const n of nodes)resist(n,n.flux,im,dt)
}

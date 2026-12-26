// SPDX-License-Identifier: MIT
const {abs,min,max,sqrt}=Math
const sat=v=>min(1,max(0,v))

// Both backends sample the same bonnet stamping. Keep its reference
// outline in one place so the two sides of a returned edge line up.
export const su7Front=x=>2.292-.12*x*x-.871*x**6-1.5*x**12
export const su7Back=x=>1.087-.073*x*x
export const coverDepth=s=>.051+.042*sat((s-1.08)/1.21)
export const su7Height=(x,h,r)=>1.002-.102*h-.159*h*h-.023*r*r+.011*Math.cos(x*9)*h*(1-h)

export function lidGrid(nodes,beams,cols,rows,width,minS,maxS){
  return {nodes,beams,cols,work:0,yielded:0,broken:0,
    sample(x,s,out){
      const t=sat(x/(2*width)+.5)*(cols-1),back=minS(x),u=sat((s-back)/(maxS(x)-back))*(rows-1)
      const j=min(cols-2,Math.floor(t)),i=min(rows-2,Math.floor(u))
      const a=i*cols+j,r=t-j,f=u-i
      out.dx=out.dy=out.ds=out.heat=0
      for(let k=0;k<4;k++){
        const n=nodes[a+(k&1)+(k&2?cols:0)]
        const w=(k&1?r:1-r)*(k&2?f:1-f)
        out.dx+=n.dx*w;out.dy+=n.dy*w;out.ds+=n.ds*w;out.heat+=n.heat*w
      }
      return out
    }
  }
}

// The JS solver represents the crash boxes with plastic rails. Sample
// its field on the same grid if no spatial beam backend is available.
export function railLid(zone,fascia){
  const cols=15,rows=11,width=.835,nodes=[],m={}
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
    const r=j/(cols-1)*2-1,x=r*width
    const back=su7Back(x),s=back+(su7Front(x)-back)*i/(rows-1)
    buckle(zone,x,-s,m,fascia)
    nodes.push({x,s,y:su7Height(x,sat((s-1.08)/1.21),r),
      dx:m.x,dy:m.fold,ds:-m.q,heat:m.scar})
  }
  return lidGrid(nodes,[],cols,rows,width,su7Back,su7Front)
}

// Clip a forward material strip to the obstacle in front of the hinge.
// Use a common interval for both sides of the hem. Letting each vertex
// pick the nearest face of a corner can put its neighbours behind it.
function stopAt(plane,x,back,tip){
  const {faces,count,solids}=plane
  const margin=.033,width=.064
  const y=.90,thickness=.22
  function block(edges,from,to,top,bottom){
    let lo=back-.40,hi=tip
    for(let j=from;j<to;j++){
      const {a,b,c,gap}=edges[j]
      const d=gap+a*x+b*y-margin-abs(a)*width-abs(b)*thickness
      if(c>.000001)lo=max(lo,d/c)
      else if(c<-.000001)hi=min(hi,d/c)
      else if(d>=0)return
      if(lo>=hi)return
    }
    const h=plane.y+plane.i*x+plane.j*y
    if(h-max(plane.k*lo,plane.k*hi)>top+thickness||
      h-min(plane.k*lo,plane.k*hi)<bottom-thickness)return
    tip=min(tip,lo)
  }
  for(let j=0;j<count;j++){
    const f=faces[j]
    if(f.c>.18&&abs(f.off+f.i*x+f.j*y-f.k*tip)<f.half+width)
      block(faces,j,j+1,f.wall.top,-Infinity)
  }
  for(let j=count;j<faces.length;j+=4)block(faces,j,j+4,faces[j].wall.top,-Infinity)
  if(solids)for(const q of solids)if(q.edges.length)block(q.edges,0,q.edges.length,q.top,q.bottom)
  return tip
}

// Conservative height of rigid material under the membrane. The
// underside, bright paint and rolled lip must travel together: fitting
// each side independently can reverse a row of facets. Rasterise only
// physical supports near the sheet and spread their contact slope.
function underSheet(cells,tyres){
  if(!cells)return
  const pitch=32,w=61,h=55,z0=.78,k=(w-1)/2
  let data
  const pad=.019
  function raster(x0,x1,s0,s1,sample){
    const left=max(0,Math.floor(x0*pitch+k)),right=min(w-1,Math.ceil(x1*pitch+k))
    const first=max(0,Math.floor((s0-z0)*pitch)),last=min(h-1,Math.ceil((s1-z0)*pitch))
    for(let i=first;i<=last;i++)for(let j=left;j<=right;j++){
      const y=sample((j-k)/pitch,z0+i/pitch)
      if(!(y>.60))continue
      data??=new Float32Array(w*h)
      const index=i*w+j
      data[index]=max(data[index],y+.045)
    }
  }
  for(const cell of cells){
    if(cell.y1<.60||cell.y0>1.08||cell.z0>-.85)continue
    raster(cell.x0,cell.x1,-cell.z1,-cell.z0,(x,s)=>{
      let low=cell.y0,high=cell.y1
      for(const v of cell.planes){
        const d=v.h-v.a*x+v.c*s+pad*(abs(v.a)+abs(v.c))
        if(v.b>.00001)high=min(high,d/v.b)
        else if(v.b<-.00001)low=max(low,d/v.b)
        else if(d<0)return 0
        if(low>high)return 0
      }
      return high
    })
  }
  for(const t of tyres){
    if(t.z>-.35||t.y>1.03||t.y+t.radius<.60)continue
    const {a,b,c}=t,r=t.radius+pad,side=t.half+pad
    const reach=r+side
    raster(t.x-reach,t.x+reach,-t.z-reach,-t.z+reach,(x,s)=>{
      const u=x-t.x,v=-s-t.z,d=u*a+v*c,f=max(1e-9,1-b*b)
      const q=d*d+f*(r*r-u*u-v*v)
      if(q<=0)return 0
      let high=(d*b+sqrt(q))/f,low=(d*b-sqrt(q))/f
      if(abs(b)<.00001){if(abs(d)>side)return 0}
      else{
        const centre=-d/b,span=side/abs(b)
        high=min(high,centre+span);low=max(low,centre-span)
      }
      return high>=low?t.y+high:0
    })
  }
  if(!data)return
  // A bounded slope lets a bracket support a small area of pressed
  // metal without embossing its own polygonal outline into the paint.
  const step=.80/pitch
  for(let row=0;row<data.length;row+=w){
    for(let i=row+1;i<row+w;i++)data[i]=max(data[i],data[i-1]-step)
    for(let i=row+w-2;i>=row;i--)data[i]=max(data[i],data[i+1]-step)
  }
  for(let i=w;i<data.length;i++)data[i]=max(data[i],data[i-w]-step)
  for(let i=data.length-w-1;i>=0;i--)data[i]=max(data[i],data[i+w]-step)
  // Rounded contact at a bracket or sidewall: the stamping spans
  // the gap between ribs. Smooth the *support*, leaving its highest
  // sample intact, so that its outline doesn't emboss the skin.
  for(let pass=0;pass<2;pass++){
    const scratch=data.slice()
    for(let i=w;i<data.length-w;i++)if(i%w&&i%w!==w-1){
      const h=.25*(scratch[i-w]+scratch[i+w]+scratch[i-1]+scratch[i+1])
      data[i]=max(scratch[i],h)
    }
  }
  return (x,s)=>{
    const a=max(0,min(w-1,x*pitch+k)),b=max(0,min(h-1,(s-z0)*pitch))
    const j=min(w-2,Math.floor(a)),i=min(h-2,Math.floor(b)),n=i*w+j
    const u=a-j,v=b-i
    return (1-v)*((1-u)*data[n]+u*data[n+1])+v*((1-u)*data[n+w]+u*data[n+w+1])
  }
}

// Support the folded rear edge on the raked glass. The laminate
// moves with its mounts and its bonded shards stay close to that plane.
// Convert the surface into the rotating cowl frame before taking height.
function screenStop(screen){
  if(!screen)return
  const {x,y,z,r,center}=screen
  const a=r[1]-.55*r[2],b=r[4]-.55*r[5],c=r[7]-.55*r[8]
  if(b<.25)return
  const movement=max(abs(y-center[1]),abs(z-center[2]))
  const edge=19+174*(1-sat(movement/.025))**2
  const roof=1.577-center[1]+.55*center[2]
  return (px,pz)=>{
    const u=px-x,v=pz-z
    const dx=r[0]*u+r[6]*v+center[0]
    const h=(roof-.09*dx*dx-u*a-v*c)/b
    const gap=1.113-.323*dx*dx+center[2]+r[2]*u+r[5]*h+r[8]*v
    if(gap<-.2)return -Infinity
    return y+h-edge*min(0,gap)**2
  }
}

// A triangulated outer sheet must keep the order of material stations
// when the underlying beams buckle. Fit the two end rows first, share
// shortening across the stamping, and put the lost length into a fold.
// Use one map for the paint, hem, emblem and underside.
export function foldGuide(lid,plane,cells,tyres,screen){
  const pane=screenStop(screen)
  const bed=underSheet(cells,tyres)
  const {nodes,cols}=lid,last=nodes.length-cols
  const width=nodes[cols-1].x,count=2*(cols-1),step=width*2/count
  const rows=[]
  for(let j=0;j<=count;j++){
    const x=j*step-width,i=j>>1,t=(j&1)*.5
    const a=nodes[i],b=nodes[min(i+1,cols-1)],p=nodes[last+i],q=nodes[min(last+i+1,nodes.length-1)]
    const back=a.s+t*(b.s-a.s),front=p.s+t*(q.s-p.s)
    const dx=a.dx+t*(b.dx-a.dx),ds=a.ds+t*(b.ds-a.ds)
    const anchor=back+ds,span=front-back
    const end=front+p.ds+t*(q.ds-p.ds)
    const travel=stopAt(plane,x+dx,anchor,front+ds)
    const tip=max(0,front+ds-min(travel,end))
    rows.push({back,span,tip,dx,ds,dy:a.dy+t*(b.dy-a.dy),lift:p.dy+t*(q.dy-p.dy)})
  }
  // Fit the peak shortening to a transverse support spanning several
  // ribs. The front free edge and the returned lip share a derivative,
  // including at the transition to a deeply crushed material strip.
  for(let j=1;j<=count;j++)rows[j].tip=max(rows[j].tip,rows[j-1].tip-step*1.17)
  for(let j=count-1;j>=0;j--)rows[j].tip=max(rows[j].tip,rows[j+1].tip-step*1.17)
  for(let pass=0;pass<5;pass++){
    const a=rows.map(v=>v.tip)
    for(let j=1;j<count;j++)rows[j].tip=.25*(a[j-1]+2*a[j]+a[j+1])
  }
  for(const r of rows){
    const f=r.tip/r.span
    const u=f-.677
    r.shift=r.span*(u>.135?u:max(0,u+.135)**2/.54)
  }
  for(let pass=0;pass<8;pass++){
    const s=rows.map(v=>v.shift)
    for(let j=1;j<count;j++)rows[j].shift=.25*(s[j-1]+2*s[j]+s[j+1])
  }
  for(const r of rows){
    r.crush=max(0,r.tip-r.shift)
    r.arc=sqrt(r.crush*(2*r.span-r.crush))*sat(r.crush*28)
  }
  return (x,z,out)=>{
    // Quadratic B-spline basis. A linear join between strips creates
    // a slope discontinuity that can turn the narrow hem inside out.
    const t=sat((x+width)/(2*width))*count,j=Math.round(t)
    const a=rows[max(0,j-1)],b=rows[j],c=rows[min(count,j+1)]
    const u=.5*(j+.5-t)**2,w=.5*(t-j+.5)**2,v=1-u-w
    const back=u*a.back+v*b.back+w*c.back,span=u*a.span+v*b.span+w*c.span
    const f=sat((-z-back)/span)
    const d=u*a.crush+v*b.crush+w*c.crush,lift=u*a.lift+v*b.lift+w*c.lift
    const peak=.58+.084*abs(x)+.24*lift
    const dist=f-peak
    const spread=sqrt(dist*dist+.002)-.04472136
    const ramp=sat(1-spread/(dist<0?peak-.043:.957-peak))
    const crown=ramp*(.53+.47*ramp)
    const arch=(u*a.arc+v*b.arc+w*c.arc)*crown
    const raw=lid.sample(x,-z,out)
    out.x=a.dx*u+b.dx*v+c.dx*w
    const slip=u*a.shift+v*b.shift+w*c.shift
    out.q=(-z-back)*d/span-u*a.ds-v*b.ds-w*c.ds+slip
    out.fold=.58*((a.dy*u+b.dy*v+c.dy*w)*(1-f)+lift*f)+.42*raw.dy+.215*arch+.56*slip*(1-f)
    out.give=0
    if(bed||pane){
      // Reference the lower face of the stamping, independently of
      // vertex height. Flattening several overlapping hem layers to
      // the same obstacle height would make them intersect each other.
      const h=sat((-z-1.08)/1.21)
      const lower=.987-.092*h-.184*h*h-.023*(x/width)**2
      const X=x+out.x,Z=z+out.q
      const glass=pane&&Z> -1.29?pane(X,Z):-Infinity
      const seat=bed?bed(X,-Z)-lower:0
      const shield=glass+.052+.047*h-lower
      const d=max(seat,shield)+max(0,.112-abs(seat-shield))**2/.448-out.fold
      if(d>-.04)out.fold+=d>.04?d:(d+.04)**2/.16
      // Compress the hollow section before a trapped piece can push
      // through the radiator cover. Keep a gap to the bonded liner.
      if(bed)out.give=max(0,coverDepth(-z)-.045+min(0,seat-out.fold))
    }
    out.scar=raw.heat
  }
}

// One longitudinal strip per lateral coordinate. Shortening comes from the
// top rail row. Keep the hinge at the cowl, allow the latch to peel under
// large permanent strain and distribute the slack over diagonal folds.
export function buckle(zone,x,z,out,fascia){
  if(fascia?.lid){
    const n=fascia.lid.sample(x,-z,out)
    out.x=n.dx
    out.fold=n.dy
    out.q=-n.ds
    out.scar=n.heat
    return
  }
  const index=sat(.5+.5*x/zone.span)*(zone.count-1),i=min(zone.count-2,Math.floor(index)),t=index-i
  const a=zone.rails[i],b=zone.rails[i+1]
  const u=sat((-z-1.022)/1.277)
  const stroke=max(0,a.grid[1][0].q*(1-t)+b.grid[1][0].q*t)
  const crush=a.plastic*(1-t)+b.plastic*t
  const d=min(.84,stroke*.884)*sat((stroke-.008)*18)
  const slack=sqrt(max(0,d*(2.622-d)))
  const [l,r]=fascia.sides
  const w=sat(.5+.65*x),lift=l.lid.x*(1-w)+r.lid.x*w
  const severity=sat((crush-.06)*2.64)
  // Two diagonal yield lines meet at the weaker of the two latch pads.
  // Keep both hinge pins fixed as the folded length is taken up.
  const shear=(r.crease-l.crease)*.084
  const cornerGap=l.rim.x*(1-w)+r.rim.x*w
  const twist=l.twist.x*(1-w)+r.twist.x*w
  const crest=.449+.122*abs(x+.092)+shear*x-.062*abs(x-.39)
  const crown=max(0,min(u/crest,(1-u)/(1-crest)))
  const ridge=abs(u-crest)
  const valley=abs(u-.725+.082*x+.071*abs(x+.24))
  const crease=max(0,1-ridge*38)
  const pinch=max(0,1-valley*9)
  const corner=max(0,1-abs(abs(x+.087)+.54*u-.87)*14)
  const ripple=abs(u-.875-.073*abs(x)+.042*x)
  const hem=max(0,1-ripple*24)
  const stress=severity*min(1,6*u)
  const sharp=stress*(.012*crease-.116*pinch-.058*corner*crown+.046*hem)
  const sideFlute=abs(u-.266-.35*abs(x-.21))
  out.x=u*sat(abs(x)*1.6)*Math.sign(x)*(.48*cornerGap-.081*twist)
  out.q=d*(.94*u+.06*u*u)+.024*stress*pinch+.064*twist*u
  out.fold=slack*(.231*crown+.82*sharp+.039*stress*max(0,1-sideFlute*12))+.57*lift*u
  out.scar=severity*max(crease,.85*pinch,.49*corner,.73*hem,.64*sat((u-.86)*7))
}
const band=(a,lo,hi,r)=>sat((a-lo)/r)*sat((hi-a)/r)

// Deform paint, trim and lighting with a common field. The force comes
// from local rail shortening and the break state of the relevant mounts.
export function frontDetail(fascia,x,y,z,out,i){
  const side=Math.sign(x),a=abs(x),s=-z
  const m=fascia.sides[+(x>0)]
  if(s<1.26||y>1.04)return
  const lamp=band(y,.48,.904,.111)*band(a,.378,1.005,.14)*band(s,1.637,2.49,.216)
  const edge=sat((s-1.67)/.55)
  const arch=band(s,1.29,2.33,.34)*band(y,.31,1.00,.22)*sat((a-.69)*4)
  const chin=sat((.578-y)/.27)*sat((s-1.684)/.405)
  const kink=max(0,1-abs(y-.576+.24*(s-2.02)+.11*(a-.7))*15)
  const gap=max(0,1-abs(a-.722-.28*(y-.5)-.38*(s-2.08))*11)
  const shear=max(0,1-abs(a+.268*s-1.32)*16)
  const apron=max(0,1-abs(a-.42+.47*(y-.23))*7)
  const bow=1.4*(.74-a)
  const dent=m.lens*lamp
  const wrinkle=arch*m.crease
  const nodes=fascia.member.nodes
  const t=sat(.5+.5*x/.977)*8,index=min(7,Math.floor(t))
  const dx=nodes[index].dx+(nodes[index+1].dx-nodes[index].dx)*(t-index)
  const twist=m.twist.x,rack=m.rim.x
  // The stiff return of the wing pulls in behind the lamp. The softer
  // bumper wraps under the carrier and its hem follows the beam further.
  const lip=sat((s-1.51)/.67)*sat((1.035-y)*3.4)
  const lipLine=max(0,1-abs(y-.41+.40*(s-2.3)-.7*(a-.8))*9)
  const roll=(s-1.788)*twist
  const through=lamp*(.73+1.02*(.72-y))
  out[i]+=lip*dx+side*(through*(.62*rack-.44*roll)+
    arch*(.51*rack+.13*twist*shear)+chin*sat((a-.32)*2.1)*(.53*rack-.126*twist))
  out[i+1]+=twist*(-.13*lamp*gap+.103*arch*kink-.12*chin*lipLine)
  out[i+2]+=through*(.157*twist+.35*abs(rack))+
    chin*(.121*twist+.05*lipLine*m.crease)*sat((a-.395)*2.8)
  out[i]+=side*(dent*(.032-.085*kink)+wrinkle*(.056*shear-.038*kink)-chin*.042*apron*m.shell)
  out[i+1]+=lamp*m.bracket.x*(1+bow)+dent*(.062*gap-.035*kink)+
    wrinkle*(.041*kink-.055*shear)+chin*(m.lip.x*(.58+.5*edge)+m.shell*(.067*apron-.037*gap))
  out[i+2]+=dent*(.032+.089*kink+.054*gap)+wrinkle*.044*shear+
    chin*(m.shell*(.055+.057*apron-.061*gap)+m.lip.x*.48)
  out[i+3]=max(out[i+3],dent*.8+wrinkle*shear*.35,m.shell*chin*.74)
}

// Longitudinal crushing of the composite nose delaminates the thin outer
// skin. The carbon stays attached behind the crush front.
export function carbonDetail(zone,x,y,z,out,i){
  if(z> -1.725||abs(x)>.285)return
  const s=-z,u=sat((s-1.78)/.91)
  const side=x<0?3:5
  const r=zone.rails
  const severity=sat((r[4].plastic*.73+r[side].plastic*.27-.158)*2.2)
  const nose=sat((.295-abs(x)-.125*u)*17)*sat((s-1.79)*4.2)
  const k=severity*nose
  if(!k)return
  const slope=abs(x-.056)*.72+.52*y
  const ridge=max(0,1-abs(s-2.54+slope)*12)
  const kink=max(0,1-abs(s-2.73+.72*slope)*21)
  const tip=sat((s-2.614)*9)
  out[i]+=Math.sign(x)*k*(.037*ridge-.028*kink+.014*tip)
  out[i+1]+=k*(.049*ridge-.036*kink+.038*tip)*sat((y-.112)*7)
  out[i+2]+=k*(.042*ridge+.071*tip)
  out[i+3]=max(out[i+3],k*max(.81*ridge,kink,.54+tip*.46))
}

// SPDX-License-Identifier: MIT
// A measured correction, never an absolute replacement of the game bed.
// Contact, roots and streamed soil all sample the same triangle diagonal.
import type {StreetPost} from './streetFixtures'
import {checkCourtBeds,type CourtBeds} from './courtBeds'
import type {Vec} from './schema'
import type {RoadRefinement,StreetRevision} from './roadRefinement'
import type {FileRef,SurfaceData,ContactRow,Page} from './surface'

export type ReliefSpan={page:string;chunk:number;fragment:number;faces:number[]
  way:string;channel:string;key:string;count:number;seams:Vec[]}
export type Stitch=[face:number,original:number[],triangles:number[],paving?:boolean]
export type FanBlock=[page:string,chunk:number,fragment:number,original:number,before:number,extra:number,edits:number[],seams:Stitch[]]
/** A signed Blender primitive. XZ, existing Y and replacement Y are integer
 * millimetres in local space. No mesh search or terrain sampling per frame. */
export type GradedPart={asset:string;part:string;sha256:string;vertices:number;asphalt?:number[]
  bank?:[turfFaces:number];retired?:[coveredPrefix:number,sourceFaces:number]
  /** Foot of an isolated rigid post and its translation, in contact centimetres. */
  lamp?:[post:number,x:number,y:number,z:number,dx:number,dy:number,dz:number]
  /** Existing knot in mm, exact target in µm to share a neighbour's float32 edge. */
  weld?:[index:number,x:number,y:number,z:number,umX:number,umY:number,umZ:number][]
  rows:[index:number,x:number,y:number,z:number,newY:number][]}
export type StreetTree={tree:number;asset:string;sha256:string;before:Vec;target:[number,number]}
export type ReliefSpec={
  graded?:GradedPart[]
  street?:StreetRevision
  terraces?:CourtBeds
  posts?:StreetPost[]
  transplants?:StreetTree[]
  reservedRows?:number[]
  restoreBank?:number[]
  fans?:FanBlock[]
  span?:ReliefSpan
  verges?:[page:string,chunk:number,kind:string,count:number][]
  schema:1; frame:[number,number,number,number,number]
  navigation:string;source:string;runs:number;nodes:number;bytes:number
  parents:[path:string,digest:string][]
}
export const walkDeck='relief-walk-deck'
export const shoreKind=(k:string)=>k==='relief-shore'||k==='relief-kerb'
export const shoreId=(id:string)=>id.startsWith('surface.relief-shore.')||id.startsWith('surface.relief-kerb.')
// On the lake landing the new tapered apron covers both the original
// fill and parts of the first tread. Neither is a second usable floor.
export const shallowKerb=(id:string,over:string,rise:number)=>
  (id.startsWith('surface.land.')||id.startsWith('surface.hsreal-east-steps.')||id.startsWith('surface.floor.'))&&
  over.startsWith('surface.relief-kerb.')&&rise>0&&rise<.24
export const vergeKind=(k:string)=>k==='relief-apron'||k==='relief-bank'||shoreKind(k)
export const vergeId=(id:string)=>id.startsWith('surface.relief-apron.')||id.startsWith('surface.relief-bank.')||shoreId(id)

type Run={start:number;n:number;at:number}
export class Relief{
  private readonly fans=new Map<string,Map<number,FanBlock>>()
  private readonly totals=new Map<string,number>()
  private runs:Run[]=[]
  private delta?:Int16Array
  private raw:DataView
  private prior=new Map<number,number>()
  private street?:RoadRefinement
  private courts?:{coarse:Map<number,number>;fine:RoadRefinement}
  private stride=0
  private patches=new Set<number>()
  constructor(readonly spec:ReliefSpec,readonly file:FileRef,data:Uint8Array,navigation:string|undefined,
      parents:FileRef[]){
    if(!spec||spec.schema!==1||!Array.isArray(spec.frame)||spec.frame.length!==5||
       !spec.frame.every(Number.isSafeInteger)||typeof spec.source!=='string'||!/^[0-9a-f]{64}$/.test(spec.source)||
       !navigation||spec.navigation!==navigation||!Number.isSafeInteger(spec.nodes)||!Number.isSafeInteger(spec.runs)||
       spec.runs<1||spec.nodes<spec.runs||spec.runs>100000||spec.nodes>2000000||
       spec.bytes!==data.length||data.length!==spec.runs*6+spec.nodes*4)
      throw Error('Bad relief manifest')
    // The WSP and contact digests can survive a district replacement.
    // Bind the actual ordered layer stack as well, including bridge decks.
    if(!Array.isArray(spec.parents)||spec.parents.length!==parents.length||
       !spec.parents.every((v,i)=>Array.isArray(v)&&v.length===2&&
          v[0]===parents[i].path&&v[1]===parents[i].sha256))throw Error('Rebake relief for changed sources')
    const graded=spec.graded??[]
    if(!Array.isArray(graded)||graded.length>64)throw Error('Invalid graded parts')
    const names=new Set<string>()
    for(const part of graded){
      if(!part||typeof part.asset!=='string'||!part.asset||typeof part.part!=='string'||!part.part||
        typeof part.sha256!=='string'||!/^[0-9a-f]{64}$/.test(part.sha256)||names.has(part.asset+'\\n'+part.part)||
        !Number.isSafeInteger(part.vertices)||part.vertices<1||!Array.isArray(part.rows)||
        (!part.rows.length&&part.retired===undefined&&part.lamp===undefined)||
        part.rows.length>Math.min(part.vertices,8192))throw Error('Invalid graded part')
      if(part.lamp!==undefined){
        if(!Array.isArray(part.lamp)||part.lamp.length!==7||!part.lamp.every(Number.isSafeInteger)||
          part.part!==part.asset+'-lamp-0'||part.vertices%360||part.rows.length||part.retired||part.weld||
          part.bank||part.asphalt||!spec.street||!Array.isArray(spec.posts))throw Error('Invalid graded lamp')
        const [post,x,y,z,dx,dy,dz]=part.lamp
        const target=spec.posts.find(m=>m?.asset===part.asset&&m.post===post&&m.sha256===part.sha256)
        // The contact box starts 8 cm above the buried foot of the mesh.
        if(post<0||post>=part.vertices/360||(!dx&&!dz)||Math.hypot(dx,dz)>200||Math.abs(dy)>20||
          !Array.isArray(target?.base)||target.base[0]!==x+dx||target.base[1]!==y+dy+8||
          target.base[2]!==z+dz)throw Error('Unbound graded lamp')
      }
      names.add(part.asset+'\\n'+part.part)
      if(part.bank!==undefined&&(!Array.isArray(part.bank)||part.bank.length!==1||
          !Number.isSafeInteger(part.bank[0])||part.bank[0]<1||part.bank[0]>8192||part.asphalt||part.retired||
          !spec.street||!part.rows.length))throw Error('Invalid graded embankment')
      if(part.retired!==undefined){
        const r=part.retired
        if(!Array.isArray(r)||r.length!==2||!r.every(Number.isSafeInteger)||r[0]<1||
           r[0]>256||r[0]>=r[1]||part.rows.length||part.asphalt||!spec.street)
          throw Error('Invalid covered road faces')
      }
      const paint=part.asphalt??[]
      if(!Array.isArray(paint)||paint.length>Math.min(8192,part.vertices)||paint.some((k,i)=>
        !Number.isSafeInteger(k)||k<0||k>=part.vertices||i>0&&k<=paint[i-1]))throw Error('Invalid graded finish')
      let prev=-1
      for(const row of part.rows){
        if(!Array.isArray(row)||row.length!==5||!row.every(Number.isSafeInteger)||row[0]<=prev||
          row[0]>=part.vertices||row[4]===row[2]||row[4]-row[2]>(part.bank?5300:2000)||row[2]-row[4]>2000)
          throw Error('Invalid graded vertex')
        prev=row[0]
      }
      if(part.weld!==undefined){
        if(!part.bank||!Array.isArray(part.weld)||!part.weld.length||part.weld.length>512)
          throw Error('Invalid bank seam')
        const occupied=new Set(part.rows.map(r=>r[0]))
        prev=-1
        for(const r of part.weld){
          if(!Array.isArray(r)||r.length!==7||!r.every(Number.isSafeInteger)||r[0]<=prev||
             r[0]>=part.vertices||occupied.has(r[0])||
             Math.hypot(r[4]-r[1]*1000,r[6]-r[3]*1000)>700000||Math.abs(r[5]-r[2]*1000)>800000)
            throw Error('Unbound bank seam')
          prev=r[0]
        }
      }
    }
    const [x,z,cols,rows,step]=spec.frame
    if(step!==2||cols<2||rows<2||cols*rows>12000000||Math.max(Math.abs(x),Math.abs(z))>1e6)
      throw Error('Bad relief frame')
    const raw=this.raw=new DataView(data.buffer,data.byteOffset,data.byteLength)
    let next=0,at=0
    for(let i=0;i<spec.runs;i++){
      if(at+6>raw.byteLength)throw Error('Truncated relief')
      const start=raw.getUint32(at,true),n=raw.getUint16(at+4,true)
      at+=6
      if(!n||start<next||start+n>cols*rows||start%cols+n>cols||at+4*n>data.length)
        throw Error('Overlapping or out of range relief')
      this.runs.push({start,n,at})
      next=start+n
      at+=4*n
    }
    if(at!==data.length)throw Error('Incomplete relief')
  }

  reserve(page:string){return this.totals.get(page)??0}
  fan(page:string,chunk:number){return this.fans.get(page)?.get(chunk)}
  checkSpan(pages:Page[]|undefined,rows:ContactRow[]){
    const fans=this.spec.fans
    if(fans!==undefined){
      if(!pages||!Array.isArray(fans)||fans.length>12000)throw Error('Invalid relief fan table')
      const pageCount=new Map(pages.filter(p=>p[0]===0||p[0]===1).map(p=>[p[11],p[3]]))
      const fineBand=new Set(pages.filter(p=>p[0]===1).map(p=>p[11]))
      let total=0
      for(const record of fans){
        if(!Array.isArray(record)||record.length!==8)throw Error('Invalid relief fan block')
        const [key,index,fragment,n,before,extra,faces,seams]=record
        const count=pageCount.get(key)
        if(!count||![index,fragment,n,before,extra].every(Number.isSafeInteger)||index<0||index>=count||
           fragment<0||n<1||fragment+n>count||before<n||before>count*4||extra<0||extra>before*8+128||
           !Array.isArray(faces)||!Array.isArray(seams)||faces.length+seams.length<1||faces.length+seams.length>before||(total+=extra)>300000)
          throw Error('Invalid relief fan range')
        // Tiny trim islands can be in the second WSP size band. Only
        // retire covered faces there. No fan, material swap or new geometry.
        const trim=fineBand.has(key)
        if(trim&&(faces.length||extra||before!==n))throw Error('Invalid band trim')
        let previous=-1,added=0
        for(const v of faces){
          const i=Math.floor(v/8)
          if(!Number.isSafeInteger(v)||i<=previous||i>=before)throw Error('Invalid relief face')
          previous=i
          added+=2+2*((v&1)+((v>>1)&1)+((v>>2)&1))
        }
        const reserved=new Set(faces.map(v=>Math.floor(v/8)))
        for(const edit of seams){
          if(!Array.isArray(edit)||edit.length!==3&&(edit.length!==4||edit[3]!==true))throw Error('Invalid terrain seam')
          const [id,old,patch]=edit
          if(!Number.isSafeInteger(id)||id<0||id>=before||reserved.has(id)||
             !Array.isArray(old)||!Array.isArray(patch)||old.length!==9||patch.length>9*127||
             patch.length>0&&patch.length%18!==9||[...old,...patch].some(v=>!Number.isSafeInteger(v)||Math.abs(v)>32767))
            throw Error('Invalid seam revision')
          if(trim&&(patch.length||edit.length!==3))throw Error('Invalid band replacement')
          reserved.add(id)
          if(patch.length)added+=patch.length/9-1
        }
        if(added!==extra)throw Error('Mismatched relief fan budget')
        if(!this.fans.has(key))this.fans.set(key,new Map())
        const blocks=this.fans.get(key)!
        if(blocks.has(index))throw Error('Duplicate relief fan block')
        blocks.set(index,record)
        this.totals.set(key,this.reserve(key)+added)
      }
    }
    const banks=rows.filter(r=>vergeKind(r[2])),sources=this.spec.verges??[]
    if(!Array.isArray(sources)||sources.length!==banks.length||sources.length>128)throw Error('Invalid verge contacts')
    for(const [i,r] of banks.entries()){
      const source=sources[i]
      if(!Array.isArray(source)||source.length!==4||typeof source[0]!=='string'||
        !Number.isSafeInteger(source[1])||!this.fan(source[0],source[1])?.[7].length||
        source[2]!==r[2]||r[3]!==source[3]||r[3]>512||shoreKind(r[2])&&!this.spec.graded?.length||
        r[0]!==Math.floor(r[4]/32)||r[1]!==Math.floor(r[5]/32)||
        r[6]>r[0]*32+32||r[7]>r[1]*32+32)throw Error('Unbound relief verge')
    }
    rows=rows.filter(r=>!vergeKind(r[2]))
    const s=this.spec.span
    if(s===undefined&&!rows.length)return
    const [row]=rows,host=pages?.find(p=>p[11]===s?.page&&p[0]===0)
    if(!s||!host||rows.length!==1||s.key!=='surface.'+walkDeck+'.'+row[0]+'.'+row[1]||
        typeof s.way!=='string'||!/^\d+\.\d+$/.test(s.way)||typeof s.channel!=='string'||!/^river_\d+$/.test(s.channel)||
        ![s.chunk,s.fragment,s.count].every(Number.isSafeInteger)||s.chunk<0||s.fragment<0||
        s.count<2||s.count>128||s.count%2||!Array.isArray(s.faces)||s.count+s.faces.length!==row[3]||
        s.faces.some(i=>!Number.isSafeInteger(i)||i<0||s.fragment+i>=host[3])||
        !Array.isArray(s.seams)||s.seams.length!==4||!s.seams.every(p=>Array.isArray(p)&&p.length===3&&
          p.every(Number.isFinite)&&p[0]>=row[4]&&p[0]<=row[6]&&p[2]>=row[5]&&p[2]<=row[7]))
      throw Error('Invalid relief span')
  }

  /** Recheck the actual centre of every edit, including local road revisions.
   * Validate the entire amendment before changing either table. */
  mount(s:SurfaceData){
    const {x,z,step}=s.shape,cols=s.cols,{frame}=this.spec
    if(frame[0]!==x||frame[1]!==z||frame[2]!==cols||frame[3]!==s.rows||frame[4]!==step)
      throw Error('Relief/ground origin mismatch')
    const grid=s.grid,raw=this.raw,d=new Int16Array(grid.length)
    for(const {start,n,at} of this.runs){
      for(let i=0;i<n;i++){
        const k=start+i,old=raw.getInt16(at+2*i,true),diff=raw.getInt16(at+2*(i+n),true)
        if(!diff||Math.abs(diff)>300||grid[k]!==old||old+diff>32767||old+diff< -32768||
          (s.wet[k>>3]&(1<<(k&7)))!==0)throw Error('Unsupported relief node '+k)
        const r=Math.floor(k/cols),c=k%cols
        if(!c||!r||r>=s.rows-1||c>=cols-1||s.omitted(k-r)||s.omitted(k-r-1)||
          s.omitted(k-r-cols)||s.omitted(k-r-cols+1))throw Error('Relief intersects an opening')
        d[k]=diff
        this.patches.add(Math.floor((x+c*step)/32)*65536+Math.floor((z+r*step)/32))
      }
    }
    for(const {start,n} of this.runs)for(let k=start;k<start+n;k++)
      for(let j=-cols;j<=cols;j+=cols)for(let v=k+j-1;v<=k+j+1;v++)
        if(Math.abs(d[k]-d[v])>15)throw Error('Abrupt relief gradient')
    // A road survey can end partway across a bank. Restore only dry
    // vertices that demonstrably came from that survey. No replacement
    // heights are supplied by the terrain author. Do not blend them
    // with the historical contour displacement or move the art twice.
    const bank=this.spec.restoreBank??[],prior=new Map<number,number>()
    if(!Array.isArray(bank)||bank.length>4096)throw Error('Invalid bank source')
    if(bank.length){
      const road=s.layers?.roadbed?.spec.grid
      if(!road)throw Error('Missing bank source')
      let pos=0
      for(const k of bank){
        if(!Number.isSafeInteger(k)||k<=cols||k>=grid.length-cols||!(k%cols)||k%cols===cols-1)
          throw Error('Invalid bank vertex')
        while(pos<road.length&&road[pos][0]<k)pos++
        const record=road[pos++]
        const r=Math.floor(k/cols),cell=k-r
        if(!record||record[0]!==k||record[2]!==grid[k]||record[1]>=grid[k]||grid[k]-record[1]>400||
           (s.wet[k>>3]&(1<<(k&7)))||s.omitted(cell)||s.omitted(cell-1)||s.omitted(cell-cols)||s.omitted(cell-cols+1))
          throw Error('Changed bank or unsupported vertex')
        for(let j=-cols;j<=cols;j+=cols)for(let v=k+j-1;v<=k+j+1;v++)
          if(d[v])throw Error('Overlapping bank and relief')
        prior.set(k,record[1]-grid[k])
      }
    }
    // A signed Blender course and entrance meet a fixed landing. The
    // underlying coarse grid and its fine road residuals are one edit.
    const {street,terraces}=this.spec,road=s.layers?.roadbed
    if(terraces!==undefined){
      if(!street)throw Error('Court beds require the road survey')
      checkCourtBeds(s,terraces)
    }
    let revision:ReturnType<RoadRefinement['revised']>|undefined
    if(street!==undefined){
      if(!street||!road?.grade||typeof street.part!=='string'||!street.part||
         !this.spec.graded?.some(p=>p.asset===street.asset&&p.sha256===street.sha256)||
         !Array.isArray(street.coarse)||!street.coarse.length||street.coarse.length>2048)
        throw Error('Street needs an installed source')
      const reserved=new Set(s.layers?.cuts?.sites.flatMap(site=>[
        ...site.grid.map(([k])=>k),...(site.survey?.grid?.map(([k])=>k)??[])]))
      const apply=(rows:StreetRevision['coarse'])=>{
        let last=-1
        for(const row of rows){
          if(!Array.isArray(row)||row.length!==3||!row.every(Number.isSafeInteger))
            throw Error('Invalid street record')
          const [k,old,next]=row,r=Math.floor(k/cols),cell=k-r
          if(k<=last||k<=cols||k>=grid.length-cols||!(k%cols)||k%cols===cols-1||
             old!==grid[k]||old===next||Math.abs(next-old)>200||next< -32768||next>32767||
             prior.has(k)||d[k]||reserved.has(k)||(s.wet[k>>3]&(1<<(k&7)))||
             s.omitted(cell)||s.omitted(cell-1)||s.omitted(cell-cols)||s.omitted(cell-cols+1))
            throw Error('Invalid street vertex '+k)
          last=k
          prior.set(k,next-old)
        }
      }
      apply(street.coarse)
      revision=road.grade.revised(s,street.fine)
      this.street=revision.change
      if(terraces){
        if(street.coarse.length+terraces.coarse.length>2048||street.fine.length+terraces.fine.length>8192)
          throw Error('Combined ground revision exceeds budget')
        apply(terraces.coarse)
        revision=revision.grade.revised(s,terraces.fine)
        this.courts={coarse:new Map(terraces.coarse.map(([k,old,value])=>[k,value-old])),fine:revision.change}
      }
    }
    // Visual turf can predate a retained bank by an entire storey. Keep
    // normal grading limits everywhere else. A larger lift is allowed
    // only up to the existing dry ground, never a new collision surface.
    // Clipped cells use surveyed land triangles bound by the parent digests.
    for(const part of this.spec.graded??[])if(part.bank){
      for(const [,u,h,v,top] of part.rows){
        if(top-h<=2000)continue
        const a=u*.001,b=v*.001,k=Math.floor((a-x)/step)+Math.floor((b-z)/step)*(cols-1)
        if(!s.inBounds(a,b,step)||s.isWet(a,b)||
           Math.abs(top*.001-s.height(a,b))>(s.omitted(k)?1.5:.04))
          throw Error('Unbound bank crest')
      }
    }
    this.prior=prior
    this.stride=cols
    this.delta=d
    const t=s.trees,roots:number[]=[],protectedRows=this.spec.reservedRows??[]
    if(!Array.isArray(protectedRows)||protectedRows.length>t.length/6||
       protectedRows.some((k,i)=>!Number.isInteger(k)||k<0||k>=t.length/6||
         (i>0&&k<=protectedRows[i-1])||this.at(t[k*6],t[k*6+2])!==0))
      throw Error('Invalid or displaced relief reservation')
    const trees=this.spec.transplants??[],moved=new Set<number>()
    if(!Array.isArray(trees)||trees.length>256)throw Error('Invalid street planting')
    for(const m of trees){
      if(!m||!this.spec.graded?.some(p=>p.asset===m.asset&&p.sha256===m.sha256)||
         !Array.isArray(m.before)||m.before.length!==3||!Array.isArray(m.target)||m.target.length!==2||
         ![m.tree,...m.before,...m.target].every(Number.isSafeInteger)||m.tree<0||m.tree>=t.length/6||m.tree>=s.shape.trees||
         moved.has(m.tree)||protectedRows.includes(m.tree)||
         m.before.some((cm,j)=>Math.abs(t[6*m.tree+j]*100-cm)>.011)||
         Math.hypot(m.before[0]-m.target[0],m.before[2]-m.target[1])>250)
        throw Error('Stale street planting')
      const [a,b]=m.target.map(v=>v*.01),k=Math.floor((a-x)/step)+Math.floor((b-z)/step)*(cols-1)
      if(!s.inBounds(a,b,step)||s.omitted(k)||s.isWet(a,b)||
         Math.abs(m.before[1]*.01-s.height(m.before[0]*.01,m.before[2]*.01))>.04)
        throw Error('Unsupported street planting')
      moved.add(m.tree)
    }
    for(let i=0;i<t.length;i+=6){
      const dy=this.at(t[i],t[i+2])
      if(!dy)continue
      if(i>=s.shape.trees*6)throw Error('Displaced site planting')
      if(Math.abs(t[i+1]-s.height(t[i],t[i+2]))>.04)throw Error('Unresolved tree support')
      roots.push(i+1,dy)
    }
    for(const {start,n} of this.runs)for(let k=start;k<start+n;k++)grid[k]+=d[k]
    for(const [k,dy] of prior)grid[k]+=dy
    if(revision)road!.grade=revision.grade
    for(let k=0;k<roots.length;k+=2)t[roots[k]]+=roots[k+1]
    for(const {tree,target} of trees){
      const i=tree*6
      t[i]=target[0]*.01;t[i+2]=target[1]*.01
      t[i+1]=s.height(t[i],t[i+2])
    }
  }

  at(x:number,z:number,mode:'all'|'banks'|'survey'|'terraces'='all'){
    const d=this.delta,c=this.stride
    if(!d)return 0
    const [ox,oz,,rows,step]=this.spec.frame
    const px=(x-ox)/step,pz=(z-oz)/step
    if(px<0||pz<0||px>=c-1||pz>=rows-1)return 0
    const i=px|0,j=pz|0,u=px-i,v=pz-j,k=j*c+i
    const t=Math.max(0,u+v-1)
    const turn=mode==='banks'||mode==='terraces'?0:d[k]+(d[k+1]-d[k])*u+(d[k+c]-d[k])*v+t*(d[k]-d[k+1]-d[k+c]+d[k+c+1])
    if(mode==='survey'||!this.prior.size)return turn*.01
    const prior=mode==='terraces'?this.courts?.coarse:this.prior
    if(!prior)return 0
    const a=prior.get(k)??0,b=prior.get(k+1)??0,e=prior.get(k+c)??0,f=prior.get(k+c+1)??0
    const road=mode==='terraces'?0:this.street?.offset(k,u,v)??0
    return (turn+a+(b-a)*u+(e-a)*v+t*(a-b-e+f)+road+(this.courts?.fine.offset(k,u,v)??0))*.01
  }

  touches(x:number,z:number,right:number,far:number){
    for(let i=Math.floor((x-2)/32);i<=Math.floor((right+2)/32);i++)
      for(let j=Math.floor((z-2)/32);j<=Math.floor((far+2)/32);j++)
        if(this.patches.has(i*65536+j))return true
    return false
  }

  /** Run before the optional interior fan fit. In particular this moves all
   * copies of a shared terrain corner, even across page and material seams.
   * Code 8 is the cultivated soil. Code 9 is the horizon and must not move. */
  render(s:SurfaceData,p:Int16Array,ink:Uint8Array,x:number,y:number,z:number,q:number){
    for(let k=0,j=3;k<p.length;k+=9,j+=12){
      if(ink[j]!==4&&ink[j]!==7&&ink[j]!==8)continue
      for(let i=k;i<k+9;i+=3){
        const u=x+q*p[i],v=z+q*p[i+2],dy=this.at(u,v,'survey')
        if(!dy)continue
        // Honour the final grade even for an open fan or a material seam.
        // Historical terrain is not a licence to snap an elevated planter.
        const ground=s.height(u,v)-.005
        const old=y+q*p[i+1]+dy
        const next=Math.round(((Math.abs(ground-old)<.62?ground:old)-y)/q)
        if(next< -32768||next>32767)throw Error('Relief outside page frame')
        p[i+1]=next
      }
    }
  }
}

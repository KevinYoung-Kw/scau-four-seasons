// SPDX-License-Identifier: MIT
// Temporary material-space projection for the display mesh. No state is
// advanced here. There is one scratch instance, separate from each car's
// persistent node/beam memory, so growth never invalidates chassis views.
#include <stdint.h>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif
extern "C" unsigned char __heap_base;
API(scratch) uint32_t scratch(){return (uint32_t)&__heap_base;}

namespace membrane {
using std::max;
using std::min;
struct Point { float x,y,z; };
struct Plane { Point normal; float gap; };
struct Wheel { Point centre,axis; float half,radius,bed; };
struct Edge { float i,j,limit2; };
struct Pair { int i,j; float limit2; };
using Index = uint32_t;
static_assert(sizeof(Point)==12 && sizeof(Edge)==12 && sizeof(Pair)==12);
static_assert(sizeof(Wheel)==36 && sizeof(Plane)==16);
inline Point delta(Point a,Point b){ return {a.x-b.x,a.y-b.y,a.z-b.z}; }
inline float dot(Point a,Point b){ return a.x*b.x+a.y*b.y+a.z*b.z; }
inline Point add(Point a,Point b,float d){ return {a.x+b.x*d,a.y+b.y*d,a.z+b.z*d}; }
inline float deficit(const Plane &s,Point p){ return max(0.f,s.gap-dot(s.normal,p)); }

// A sweep consists of fixed fitting planes. Bin their inclusive bounds
// once per solve. Prefix/suffix masks conservatively cull whole sets of
// cells, while ctz keeps the original projection order for every facet.
struct PatchIndex {
    static constexpr int limit=256,bins=64;
    struct Mask {
        uint64_t low[3][bins],high[3][bins];
    };
    Mask groups[limit/64];
    const Index *cell[limit];
    int count;
    static int bin(float x){
        return int(max(0.f,min(63.f,x*12.f+32.f)));
    }
    void bind(const Index *data,int n,int triangles){
        count=0;
        if(n<12||n>limit||triangles<1152)return;
        count=(n+63)/64;
        for(int g=0;g<count;g++){
            auto &m=groups[g];
            for(int k=0;k<3;k++)for(int i=0;i<bins;i++)m.low[k][i]=m.high[k][i]=0;
        }
        for(int i=0;i<n;i++){
            cell[i]=data;
            auto &m=groups[i/64];
            const auto bit=uint64_t(1)<<(i&63);
            const float *box=reinterpret_cast<const float*>(data+1);
            for(int k=0;k<3;k++){
                m.low[k][bin(box[k])]|=bit;
                m.high[k][bin(box[k+3])]|=bit;
            }
            data+=7+4*data[0];
        }
        for(int g=0;g<count;g++){
            auto &m=groups[g];
            for(int k=0;k<3;k++)for(int i=1;i<bins;i++){
                m.low[k][i]|=m.low[k][i-1];
                m.high[k][bins-1-i]|=m.high[k][bins-i];
            }
        }
    }
};

struct Surface {
    Point *p,*normal;
    const Index *ring;
    const Edge *edges;
    const Index *tri;
    int n,m,count;
    uint8_t *band,*stamp;
    Pair *active;
    int pass=0;
    // During a forward pass every new stretch seed marks its endpoints.
    // Propagation in either direction immediately marks neighbours too.
    // Unmoved, seed-free runs can be skipped on the next pass. Including
    // a whole 64-vertex page can only add work. Keep edge traversal order.
    static constexpr int block=64;
    uint8_t *areas;
    const Index *runs,*meshRuns;
    bool idle(const Index *table,int id,int level) const {
        const Index *r=table+id;
        for(Index k=r[0];k<r[1];k++)if(areas[table[k]]>=level)return false;
        return true;
    }
    // 288 indices cover exactly two fitting runs or three obstacle runs.
    // If a page is live the fine per-vertex test still decides what moves.
    bool remote(int first) const {
        return pass&&meshRuns&&idle(meshRuns,first/288,pass);
    }
    void mark(int a){areas[a>>6]=pass+1;}

    // A patch cleared against fixed projection shapes remains clear
    // until one of its vertices moves. Retain the original face order
    // and repeat any run touched in this pass or the preceding pass.
    bool dirty(int start,int end) const {
        if(!pass)return true;
        for(int i=start;i<end;i++)if(stamp[tri[i]]>=pass)return true;
        return false;
    }
    void shift(Index i,Point dir,float d,bool pin=true){
        if(d<=1e-7f)return;
        Index j=i;
        do {
            stamp[j]=pass+1;
            mark(j);
            p[j]=add(p[j],dir,d);
            // A sliding fitting is not a permanent anchor. Carrying the
            // normal into the next stretch sweep traps a fold in a seam.
            normal[j]=pin?dir:Point{0,0,0};
            j=ring[j];
        } while(j!=i);
    }
    // Unilateral length constraint. A loaded tip is still free to slide
    // along its separating plane. Alternate the traversal order.
    __attribute__((always_inline)) float pull(const Pair &e){
        Point &a=p[e.i],&b=p[e.j];
        const Point d=delta(a,b);
        const float dd=dot(d,d);
        if(dd<=e.limit2+1e-9f)return 0;
        const Point u=normal[e.i],v=normal[e.j];
        const float x=max(0.f,dot(u,d)),y=min(0.f,dot(v,d));
        const float stretch=1-__builtin_sqrtf(e.limit2/dd);
        // Keep each single-end correction below the entire gap, even
        // with two incompatible normals at a sharp corner.
        stamp[e.i]=stamp[e.j]=pass+1;
        if(x==0&&y==0){
            const float w=.625f*stretch;
            a=add(a,d,-w);
            b=add(b,d,w);
        }else{
            const float w=1.25f*stretch/max(1.55f,2-(x*x+y*y)/dd);
            a=add(a,add(d,u,-x),-w);
            b=add(b,add(d,v,-y),w);
        }
        return stretch*stretch*dd;
    }
    // The packed layout keeps both endpoint IDs as integers from binding
    // through the last constraint pass. The legacy exports still accept
    // the original all-float triples without changing their input buffers.
    template<bool packed> Pair edge(int i) const {
        if constexpr(packed)return reinterpret_cast<const Pair*>(edges)[i];
        const auto &e=edges[i];
        return {int(e.i),int(e.j),e.limit2};
    }
    template<bool packed> float relax(int iterations){
        if(!iterations)return 0;
        for(int i=0;i<n;i++)band[i]=0;
        int hot=0;
        // Discover stretched edges and their neighbours. Rebuild this
        // list after contacts, not after every sweep of the same network.
        for(int base=0;base<m;base+=block){
            if(pass&&runs&&idle(runs,base/block,pass))continue;
            const int end=min(m,base+block);
            for(int i=base;i<end;i++){
                const auto e=edge<packed>(i);
                const int a=e.i,b=e.j;
                const auto d=delta(p[a],p[b]);
                const float len=dot(d,d);
                int near=max(band[a],band[b]);
                if(len>e.limit2+1e-7f){
                    const float gap=__builtin_sqrtf(len)-__builtin_sqrtf(e.limit2);
                    near=max(near,gap>.005f?5:gap>.0013f?3:0);
                    hot+=near>0;
                }
                if(near>1){
                    mark(a);mark(b);
                    band[a]=max(int(band[a]),near-1);
                    band[b]=max(int(band[b]),near-1);
                }
            }
        }
        if(!hot)return 0;
        int total=0;
        for(int base=(m-1)/block*block;base>=0;base-=block){
            if(runs&&idle(runs,base/block,pass+1))continue;
            for(int i=min(m,base+block)-1;i>=base;i--){
                const auto e=edge<packed>(i);
                const int a=e.i,b=e.j,near=max(band[a],band[b]);
                if(!near)continue;
                active[total++]={a,b,e.limit2};
                if(near>1){mark(a);mark(b);}
                band[a]=max(int(band[a]),near-1);
                band[b]=max(int(band[b]),near-1);
            }
        }
        float peak=0;
        for(int j=0;j<iterations;j++){
            peak=0;
            if(j&1)for(int i=0;i<total;i++)peak=max(peak,pull(active[i]));
            else for(int i=total-1;i>=0;i--)peak=max(peak,pull(active[i]));
            if(peak<4e-8f)break;
        }
        // The JS binder writes each weld ring in increasing vertex
        // order. Its first vertex is the representative. Copy outward
        // even at the last ring of the band, where the flag may be 0.
        for(int i=0;i<n;i++){
            if(stamp[i]==pass+1)mark(i);
            if(ring[i]<=Index(i))continue;
            const Index j=ring[i];
            if(pass==0||stamp[i]==pass+1)stamp[j]=pass+1;
            p[j]=p[i];
        }
        return peak;
    }
    // Point is three contiguous floats. A vector load also reads the next
    // x coordinate (the first contact normal after the last position).
    // The fourth lane has no effect on any bound or comparison.
    void bounds(int begin,int end,Point &lo,Point &hi) const {
#ifdef __wasm_simd128__
        auto a=wasm_v128_load(p+tri[begin]),b=a;
        for(int i=begin+1;i<end;i++){
            const auto v=wasm_v128_load(p+tri[i]);
            a=wasm_f32x4_pmin(a,v);
            b=wasm_f32x4_pmax(b,v);
        }
        __builtin_memcpy(&lo,&a,sizeof(Point));
        __builtin_memcpy(&hi,&b,sizeof(Point));
#else
        lo=hi=p[tri[begin]];
        for(int i=begin+1;i<end;i++){
            const Point v=p[tri[i]];
            lo={min(lo.x,v.x),min(lo.y,v.y),min(lo.z,v.z)};
            hi={max(hi.x,v.x),max(hi.y,v.y),max(hi.z,v.z)};
        }
#endif
    }
    // Require one separating plane for the entire facet. Three vertices
    // independently outside a convex obstacle are not sufficient.
    // A core is behind its cover. Under pinch loading it can retreat
    // inward along its supports, never forward through the loose cover.
    int backing=0;
    bool project(Index a,Index b,Index c,const Plane *faces,int k,int &guess,bool pin=true){
        const bool roof=backing==2||(backing==3&&min(p[a].y,min(p[b].y,p[c].y))>.52f);
        const bool lower=backing==5||(backing==4&&max(p[a].y,max(p[b].y,p[c].y))<.54f);
        const float end=p[a].z+p[b].z+p[c].z;
        const float inner=end<0?1.f:end>0?-1.f:0.f;
        const float axis=pin?0.f:roof?2.f:lower?inner:backing>=3?0.f:float(backing);
        float cost=1e30f;
        int best=-1,j=guess;
        for(int i=0;i<k;i++){
            const auto &s=faces[j];
            const float u=deficit(s,p[a]),v=deficit(s,p[b]),w=deficit(s,p[c]);
            const float d=u*u+v*v+w*w;
            if(d<1e-12f){guess=j;return false;}
            const float h=axis==2?s.normal.y:s.normal.z*axis;
            if(!axis){if(d<cost){cost=d;best=j;}}
            else if(h>.15f&&d<cost*h*h){cost=d/(h*h);best=j;}
            if(++j==k)j=0;
        }
        if(best<0)return false;
        guess=best;
        const auto &s=faces[best];
        const Point n=axis==2?Point{0,1/s.normal.y,0}:axis?Point{0,0,1/s.normal.z}:s.normal;
        const float cap=axis==2?.042f*s.normal.y:axis?.059f*axis*s.normal.z:1e20f;
        shift(a,n,min(cap,deficit(s,p[a])),pin);
        shift(b,n,min(cap,deficit(s,p[b])),pin);
        shift(c,n,min(cap,deficit(s,p[c])),pin);
        return true;
    }
    PatchIndex *index=nullptr;
    bool patch(const Index *data,int begin,int end,Point lo,Point hi){
        bool changed=false;
        const int sides=*data++;
        const Point low=*reinterpret_cast<const Point*>(data);
        const Point high=*reinterpret_cast<const Point*>(data+3);
        const auto *faces=reinterpret_cast<const Plane*>(data+6);
#ifdef __wasm_simd128__
        const auto low4=wasm_v128_load(data),high4=wasm_v128_load(data+3);
#endif
        if(lo.x>high.x||lo.y>high.y||lo.z>high.z||
           hi.x<low.x||hi.y<low.y||hi.z<low.z)return false;
        int guess=0;
        for(int j=begin;j<end;j+=3){
            const Index a=tri[j],b=tri[j+1],c=tri[j+2];
#ifdef __wasm_simd128__
            const auto x=wasm_v128_load(p+a),y=wasm_v128_load(p+b),z=wasm_v128_load(p+c);
            const auto mi=wasm_f32x4_pmin(x,wasm_f32x4_pmin(y,z));
            const auto ma=wasm_f32x4_pmax(x,wasm_f32x4_pmax(y,z));
            const auto out=wasm_v128_or(wasm_f32x4_gt(mi,high4),wasm_f32x4_lt(ma,low4));
            if(wasm_i32x4_bitmask(out)&7)continue;
#else
            const Point x=p[a],y=p[b],z=p[c];
            if(min(x.x,min(y.x,z.x))>high.x||max(x.x,max(y.x,z.x))<low.x||
               min(x.z,min(y.z,z.z))>high.z||max(x.z,max(y.z,z.z))<low.z||
               min(x.y,min(y.y,z.y))>high.y||max(x.y,max(y.y,z.y))<low.y)continue;
#endif
            changed|=project(a,b,c,faces,sides,guess,false);
        }
        return changed;
    }
    // Project flexible panels off moving, rigid fittings. A convex cell
    // owns its support planes in body coordinates. Consecutive mesh
    // triangles are usually neighbours, so cull a block before testing
    // the per-triangle support. Scratch stays bounded even on large GLBs.
    bool fittings(const Index *list,int cells,bool refresh){
        if(!cells)return false;
        bool changed=false;
        for(int begin=0;begin<count;begin+=144){
            const int end=min(count,begin+144);
            if(!refresh&&(remote(begin)||!dirty(begin,end)))continue;
            Point lo,hi;
            bounds(begin,end,lo,hi);
            if(!index->count){
                const Index *data=list;
                for(int k=0;k<cells;k++){
                    changed|=patch(data,begin,end,lo,hi);
                    data+=7+4*data[0];
                }
                continue;
            }
            const int l=PatchIndex::bin(lo.x),b=PatchIndex::bin(lo.y),a=PatchIndex::bin(lo.z);
            const int r=PatchIndex::bin(hi.x),t=PatchIndex::bin(hi.y),z=PatchIndex::bin(hi.z);
            for(int g=0;g<index->count;g++){
                const auto &m=index->groups[g];
                auto bits=m.low[0][r]&m.low[1][t]&m.low[2][z]&
                          m.high[0][l]&m.high[1][b]&m.high[2][a];
                while(bits){
                    const Index *p=index->cell[64*g+__builtin_ctzll(bits)];
                    bits&=bits-1;
                    changed|=patch(p,begin,end,lo,hi);
                }
            }
        }
        return changed;
    }
    static bool outside(const Plane *p,int sides,Point lo,Point hi){
        for(int j=0;j<sides;j++){
            const Point n=p[j].normal;
            const Point a={n.x<0?hi.x:lo.x,n.y<0?hi.y:lo.y,n.z<0?hi.z:lo.z};
            if(dot(n,a)>p[j].gap+.0005f)return true;
        }
        return false;
    }
    bool obstacles(const Index *data,int solids){
        if(!solids)return false;
        bool changed=false;
        // The ribbed barrier has many adjacent, narrow pads. Reject a
        // whole run of faces against the supporting planes of each pad.
        for(int begin=0;begin<count;begin+=96){
            const int end=min(count,begin+96);
            if(remote(begin)||!dirty(begin,end))continue;
            Point lo,hi;
            bounds(begin,end,lo,hi);
            const Index *q=data;
            for(int k=0;k<solids;k++){
                const int sides=*q++;
                const auto *faces=reinterpret_cast<const Plane*>(q);
                q+=4*sides;
                if(outside(faces,sides,lo,hi))continue;
                int guess=0;
                for(int j=begin;j<end;j+=3){
                    const auto a=tri[j],b=tri[j+1],c=tri[j+2];
                    const auto &f=faces[guess];
                    if(dot(f.normal,p[a])>=f.gap&&dot(f.normal,p[b])>=f.gap&&dot(f.normal,p[c])>=f.gap)continue;
                    if(project(a,b,c,faces,sides,guess)){
                        changed=true;
                        for(int m=j;m<j+3;m++){
                            const Point v=p[tri[m]];
                            lo={min(lo.x,v.x),min(lo.y,v.y),min(lo.z,v.z)};
                            hi={max(hi.x,v.x),max(hi.y,v.y),max(hi.z,v.z)};
                        }
                    }
                }
            }
        }
        return changed;
    }
    // At the base of the tyre the ground and tread must both remain
    // supporting planes. Projecting on them alternately can trap one
    // vertex under the road or push an edge back into the wheel.
    inline bool treadMove(const Plane &s,const Plane &floor,Point x,Point &move){
        const float d=deficit(s,x);
        if(d<=1e-7f){move={};return true;}
        const auto n=s.normal,g=floor.normal;
        move=add({0,0,0},n,d);
        const float k=dot(n,g);
        if(k>=0)return true;
        const float rise=min(0.f,floor.gap-dot(x,g))-k*d;
        if(rise<=0)return true;
        if(k<=-.999f)return false;
        move=add(move,add(g,n,-k),rise/(1-k*k));
        return true;
    }
    bool tread(Index a,Index b,Index c,const Plane *faces,int k,const Plane &floor){
        float cost=1e30f;
        Point da{},db{},dc{};
        for(int i=0;i<k;i++){
            Point u,v,w;
            if(!treadMove(faces[i],floor,p[a],u)||!treadMove(faces[i],floor,p[b],v)||
               !treadMove(faces[i],floor,p[c],w))continue;
            const float d=dot(u,u)+dot(v,v)+dot(w,w);
            if(d<1e-12f)return false;
            if(d<cost){cost=d;da=u;db=v;dc=w;}
        }
        const auto push=[&](Index i,Point d){
            const float length=__builtin_sqrtf(dot(d,d));
            if(length>1e-7f)shift(i,add({0,0,0},d,1/length),length);
        };
        push(a,da);push(b,db);push(c,dc);
        return true;
    }
    bool clearTyres(const Index *data,int wheels,const Plane &floor){
        bool changed=false;
        for(int k=0;k<wheels;k++){
            const auto &w=*reinterpret_cast<const Wheel*>(data);
            const Point e=w.axis;
            const float h=dot(w.centre,e);
            const Plane side[2]={{e,w.half+h},{{-e.x,-e.y,-e.z},w.half-h}};
            const int size=data[9];
            data+=10;
            for(int j=0;j<size;j+=3){
                const auto a=data[j],b=data[j+1],c=data[j+2];
                if(stamp[a]<pass&&stamp[b]<pass&&stamp[c]<pass)continue;
                const float u=dot(e,p[a])-h,v=dot(e,p[b])-h,t=dot(e,p[c])-h;
                if(min(u,min(v,t))>=w.half-1e-5f||max(u,max(v,t))<=1e-5f-w.half)continue;
                if(max(p[a].y,max(p[b].y,p[c].y))<=w.bed+1e-5f)continue;
                const auto sum=add(add(p[a],p[b],1),p[c],1);
                const auto d=add(add(sum,w.centre,-3),e,-(u+v+t));
                const float r=dot(d,d);
                const Point radial=add({0,0,0},d,1/__builtin_sqrtf(max(1e-12f,r)));
                const float gap=w.radius+dot(radial,w.centre);
                if(min(dot(p[a],radial),min(dot(p[b],radial),dot(p[c],radial)))>=gap-1e-5f)continue;
                const Plane fs[]={side[0],side[1],{radial,gap},{{0,-1,0},-w.bed}};
                if(w.bed>=-100.f){
                    int i=0;
                    changed|=project(a,b,c,fs,r<1e-12f?2:4,i);
                    continue;
                }
                // If a facet straddles both sidewalls, neighbouring
                // triangles can flip the same point back and forth.
                // Carry it round the tread on one common tangent.
                const bool across=r>.000036f&&min(u,min(v,t))<-.45f*w.half&&
                    max(u,max(v,t))>.45f*w.half&&dot(radial,floor.normal)>-.998f;
                changed|=across?tread(a,b,c,fs+2,1,floor):
                    tread(a,b,c,fs,r<1e-12f?2:3,floor);
            }
            data+=size;
        }
        return changed;
    }
};
}

// In 32-bit words: positions and contact normals (3n each), weld rings,
// edge triples, triangle indices, ground, tyre lists, convex half-spaces,
// followed by n activity flags and 3m words of solver scratch.
static int limitStrain(int n,int m,int count,int wheels,int blocks,int tyreWords,
                             int blockWords,int iterations,int passes,int cells,int cellWords,int backing,bool indexed,bool packed=false){
    auto *p=reinterpret_cast<membrane::Point*>(scratch());
    auto *ring=reinterpret_cast<uint32_t*>(p+2*n);
    const auto *edges=reinterpret_cast<membrane::Edge*>(ring+n);
    auto *tri=ring+n+3*m;
    const auto &floor=*reinterpret_cast<const membrane::Plane*>(tri+count);
    auto *tyres=tri+count+4,*boxes=tyres+tyreWords;
    auto *patches=boxes+blockWords;
    auto *flags=reinterpret_cast<int*>(patches+cellWords);
    auto *band=reinterpret_cast<uint8_t*>(flags);
    auto *stamp=band+n;
    for(int i=0;i<n;i++)stamp[i]=0;
    membrane::Surface s={p,p+n,ring,edges,tri,n,m,count,band,stamp,
                         reinterpret_cast<membrane::Pair*>(flags+n)};
    // band, stamp and page flags all fit in the existing n scratch words.
    s.areas=stamp+n;
    for(int i=0;i<(n+63)/64;i++)s.areas[i]=0;
    s.runs=indexed&&m>0?reinterpret_cast<const uint32_t*>(flags+n+3*m):nullptr;
    s.meshRuns=s.runs&&count?s.runs+s.runs[(m+63)/64]:nullptr;
    membrane::PatchIndex index;
    index.bind(patches,cells,count);
    s.index=&index;
    s.backing=backing;
    // Finish simultaneous pinch contacts without reintroducing tension
    // between them. A strut or tyre can feed a facet back into a
    // fitting after the last stretch constraint.
    for(int j=0;j<passes+(cells?3:0);j++){
        s.pass=j;
        if(j==passes)s.backing=0;
        const float err=j<passes?(packed?s.relax<true>(iterations):s.relax<false>(iterations)):0;
        bool changed=s.fittings(patches,cells,j==passes&&backing);
        changed|=s.clearTyres(tyres,wheels,floor);
        for(int i=0;i<n;i++){
            if(stamp[i]<j)continue;
            const float d=membrane::deficit(floor,p[i]);
            if(d>1e-6f){s.shift(i,floor.normal,d);changed=true;}
        }
        changed|=s.obstacles(boxes,blocks);
        if(!changed&&err<1e-7f)break;
    }
    for(int i=0;i<n;i++){
        if(!__builtin_isfinite(membrane::dot(p[i],p[i])))return 0;
    }
    return 1;
}

// The optional edge and triangle page tables follow the 3m scratch words.
// Old clients keep their original buffer layout and visit every edge.
API(surfacePairs) int surfacePairs(int n,int m,int count,int wheels,int blocks,int tyreWords,
                                  int blockWords,int iterations,int passes,int cells,int cellWords,int backing,int pages){
    return limitStrain(n,m,count,wheels,blocks,tyreWords,blockWords,iterations,passes,cells,cellWords,backing,pages!=0,true);
}
API(surfaceRuns) int surfaceRuns(int n,int m,int count,int wheels,int blocks,int tyreWords,
                                int blockWords,int iterations,int passes,int cells,int cellWords,int backing){
    return limitStrain(n,m,count,wheels,blocks,tyreWords,blockWords,iterations,passes,cells,cellWords,backing,true);
}
API(surfaceContacts) int surfaceContacts(int n,int m,int count,int wheels,int blocks,int tyreWords,
                                        int blockWords,int iterations,int passes,int cells,int cellWords,int backing){
    return limitStrain(n,m,count,wheels,blocks,tyreWords,blockWords,iterations,passes,cells,cellWords,backing,false);
}

// Keep the original layout for callers without visual fittings.
API(surface) int originalSurface(int n,int m,int count,int wheels,int blocks,
                                 int tyreWords,int blockWords,int iterations,int passes){
    return limitStrain(n,m,count,wheels,blocks,tyreWords,blockWords,iterations,passes,0,0,0,false);
}


// Same constraint order and double precision as foil.mjs. Operate on
// a whole span at once, leaving fracture, attachment and contact in
// the node solver. Each bound span owns its rest lengths.
namespace laminate {
struct Vertex {
    double x,y,z,weight,inverse,bx,by,bz;
};
struct Link {
    double a,b,length,rest,k,hard,peak,strain;
};
static_assert(sizeof(Vertex)==64 && sizeof(Link)==64);
}
API(foilSweep) void foilSweep(uint32_t start,int n,int count,int pass,int gather){
    using namespace laminate;
    auto *v=reinterpret_cast<Vertex*>(start);
    auto *links=reinterpret_cast<Link*>(v+n);
    for(int i=0;i<count;i++){
        Link &e=links[(pass&1)?count-1-i:i];
        Vertex &a=v[int(e.a)],&b=v[int(e.b)];
        const double x=b.x-a.x,y=b.y-a.y,z=b.z-a.z;
        const double len=__builtin_sqrt(x*x+y*y+z*z);
        const double weight=a.weight+b.weight;
        if(len<1e-7||!weight)continue;
        const double dl=len-e.rest;
        if(!pass&&!e.hard){
            const double crush=std::max(0.,-dl-.034*e.length);
            e.rest=std::max(e.rest-.18*crush,e.length*.964);
            e.peak=std::max(e.peak,__builtin_fabs(e.rest-e.length));
        }
        e.strain=dl/e.length;
        const double f=(len-e.rest)*e.k/(len*weight);
        const double u=f*a.weight,w=f*b.weight;
        if(gather){
            a.bx+=u*x;a.by+=u*y;a.bz+=u*z;
            b.bx-=w*x;b.by-=w*y;b.bz-=w*z;
        }else{
            a.x+=u*x;a.y+=u*y;a.z+=u*z;
            b.x-=w*x;b.y-=w*y;b.z-=w*z;
        }
    }
    if(gather)for(int i=0;i<n;i++){
        auto &p=v[i];
        p.x+=p.bx*p.inverse;p.y+=p.by*p.inverse;p.z+=p.bz*p.inverse;
        p.bx=p.by=p.bz=0;
    }
}

// Solve the per-span co-rotating constraint while the node positions are
// still in the span workspace. Keep the operation order of Cluster.match
// (including the normalisation). Cross-span islands are matched separately.
namespace laminate {
struct Rest { double x,y,z; };
struct Attitude { double i,j,k,r; };
static_assert(sizeof(Rest)==24 && sizeof(Attitude)==32);

inline double match(Vertex *v,int count,const Rest *rest,Attitude &q,double strength){
    double x=0,y=0,z=0,rx=0,ry=0,rz=0,m=0;
    for(int s=0;s<count;s++){
        const double w=1/v[s].weight;
        x+=w*v[s].x; y+=w*v[s].y; z+=w*v[s].z;
        rx+=w*rest[s].x; ry+=w*rest[s].y; rz+=w*rest[s].z;
        m+=w;
    }
    x/=m; y/=m; z/=m;
    rx/=m; ry/=m; rz/=m;
    double i=q.i,j=q.j,k=q.k,r=q.r;
    double a=1-2*(j*j+k*k),b=2*(i*j-k*r),c=2*(i*k+j*r);
    double d=2*(i*j+k*r),e=1-2*(i*i+k*k),f=2*(j*k-i*r);
    double g=2*(i*k-j*r),h=2*(j*k+i*r),l=1-2*(i*i+j*j);
    double tx=0,ty=0,tz=0,xx=0,yy=0,zz=0,xy=0,yz=0,xz=0;
    for(int t=0;t<count;t++){
        const double u=rest[t].x-rx,s=rest[t].y-ry,w=rest[t].z-rz;
        const double A=a*u+b*s+c*w,B=d*u+e*s+f*w,C=g*u+h*s+l*w;
        const auto &n=v[t];
        const double inv=1/n.weight;
        tx+=inv*(B*(n.z-z)-C*(n.y-y));
        ty+=inv*(C*(n.x-x)-A*(n.z-z));
        tz+=inv*(A*(n.y-y)-B*(n.x-x));
        xx+=inv*(B*B+C*C); yy+=inv*(C*C+A*A); zz+=inv*(A*A+B*B);
        xy-=inv*A*B; yz-=inv*B*C; xz-=inv*A*C;
    }
    const double X=yy*zz-yz*yz,Y=xz*yz-xy*zz,Z=xy*yz-xz*yy;
    const double P=xx*zz-xz*xz,Q=xy*xz-xx*yz,T=xx*yy-xy*xy;
    const double inv=.5/std::max(1e-12,xx*X+xy*Y+xz*Z);
    const double A=(X*tx+Y*ty+Z*tz)*inv,B=(Y*tx+P*ty+Q*tz)*inv,C=(Z*tx+Q*ty+T*tz)*inv;
    const double u=i+A*r+B*k-C*j,w=j+B*r+C*i-A*k,s=k+C*r+A*j-B*i,t=r-A*i-B*j-C*k;
    const double scale=1/__builtin_sqrt(u*u+w*w+s*s+t*t);
    q.i=i=u*scale; q.j=j=w*scale; q.k=k=s*scale; q.r=r=t*scale;
    a=1-2*(j*j+k*k); b=2*(i*j-k*r); c=2*(i*k+j*r);
    d=2*(i*j+k*r); e=1-2*(i*i+k*k); f=2*(j*k-i*r);
    g=2*(i*k-j*r); h=2*(j*k+i*r); l=1-2*(i*i+j*j);
    double error=0;
    for(int t=0;t<count;t++){
        const double u=rest[t].x-rx,s=rest[t].y-ry,w=rest[t].z-rz;
        auto &n=v[t];
        const double dx=x+a*u+b*s+c*w-n.x,dy=y+d*u+e*s+f*w-n.y,dz=z+g*u+h*s+l*w-n.z;
        error=std::max(error,dx*dx+dy*dy+dz*dz);
        n.x+=strength*dx; n.y+=strength*dy; n.z+=strength*dz;
    }
    return error;
}
}
API(foilShape) double foilShape(uint32_t start,int n,int count,int pass,int gather,double strength){
    using namespace laminate;
    foilSweep(start,n,count,pass,gather);
    auto *v=reinterpret_cast<Vertex*>(start);
    auto *links=reinterpret_cast<Link*>(v+n);
    auto *rest=reinterpret_cast<Rest*>(links+count);
    return match(v,n,rest,*reinterpret_cast<Attitude*>(rest+n),strength);
}
// The deformed positions and triangle indices are already contiguous in
// scratch. Reuse the spent contact-normal array for area-weighted shading.
// Match JS precision: compute the cross product in double and round each
// accumulation once on its way into the Float32 normal attribute.
API(panelNormals) void panelNormals(int n,int m,int count){
    auto *p=reinterpret_cast<membrane::Point*>(scratch());
    auto *out=p+n;
    auto *tri=reinterpret_cast<const uint32_t*>(out+n)+n+3*m;
    for(int i=0;i<n;i++)out[i]={0,0,0};
    for(int i=0;i<count;i+=3){
        const auto j=tri[i],k=tri[i+1],l=tri[i+2];
        const auto a=p[j],b=p[k],c=p[l];
        const double x=double(b.x)-a.x,y=double(b.y)-a.y,z=double(b.z)-a.z;
        const double u=double(c.x)-a.x,v=double(c.y)-a.y,w=double(c.z)-a.z;
        const double nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
        auto add=[&](membrane::Point &d){d.x+=nx;d.y+=ny;d.z+=nz;};
        add(out[j]);add(out[k]);add(out[l]);
    }
    for(int i=0;i<n;i++){
        const double x=out[i].x,y=out[i].y,z=out[i].z;
        const double length=x*x+y*y+z*z;
        const double k=1/__builtin_sqrt(length>1e-30?length:1e-30);
        out[i]={float(x*k),float(y*k),float(z*k)};
    }
}

// Isolated rigid-fragment workspace. The on-axis support grid is built
// in envelope.mjs in original vertex order. Re-evaluate every support
// at the current orientation and keep the exact double-precision ties.
namespace fragment {
struct V {double x,y,z;};
struct Plane {V n;double h;};
struct Hull {
    const V *points;
    const uint32_t *start,*ids;
    uint32_t side;
    Plane planes[26];
};
inline double dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
struct Pose {
    V p,row[3];
    const Hull *shape;
    uint32_t spare;
    Plane axes[26];
    double bounds[6];
    V world(V v) const {return {dot(row[0],v),dot(row[1],v),dot(row[2],v)};}
    double support(V n,V *point=nullptr) const {
        const double u=row[0].x*n.x+row[1].x*n.y+row[2].x*n.z;
        const double v=row[0].y*n.x+row[1].y*n.y+row[2].y*n.z;
        const double w=row[0].z*n.x+row[1].z*n.y+row[2].z*n.z;
        const double x=__builtin_fabs(u),y=__builtin_fabs(v),z=__builtin_fabs(w);
        double a,b,c;
        int face;
        if(x>=y&&x>=z){face=u<0?1:0;a=v;b=w;c=x;}
        else if(y>=z){face=v<0?3:2;a=u;b=w;c=y;}
        else{face=w<0?5:4;a=u;b=v;c=z;}
        if(!(c>0)){
            if(point)*point=world(shape->points[0]);
            return 0;
        }
        const int width=shape->side;
        const double k=.5*width/c;
        const int i=std::min(width-1,int(a*k+.5*width));
        const int j=std::min(width-1,int(b*k+.5*width));
        const int cell=(face*width+j)*width+i;
        const uint32_t *s=shape->start+cell;
        const auto *p=reinterpret_cast<const double*>(shape->points);
        const auto *ids=shape->ids;
        auto at=ids[s[0]];
        double best=u*p[at]+v*p[at+1]+w*p[at+2];
        for(auto t=s[0]+1;t<s[1];t++){
            const auto q=ids[t];
            const double d=u*p[q]+v*p[q+1]+w*p[q+2];
            if(d<best){at=q;best=d;}
        }
        if(point)*point=world({p[at],p[at+1],p[at+2]});
        return best;
    }
    double depth(const Pose &b,int id,double *cache,double margin) const {
        const auto &f=b.axes[id];
        const double d=-f.n.x*b.p.x-f.n.y*b.p.y-f.n.z*b.p.z-f.h;
        const double low=support(f.n);
        if(cache)*cache=low;
        return dot(p,f.n)+(d-margin)+low;
    }
};
static_assert(sizeof(Hull)==848 && sizeof(Pose)==984);
struct Contact {
    V n;
    double depth;
    V point;
    double extents[52];
};
}
API(fragmentPose) void fragmentPose(fragment::Pose *a,const fragment::Hull *mesh){
    using namespace fragment;
    a->shape=mesh;
    for(int i=0;i<26;i++){
        const auto &f=mesh->planes[i];
        a->axes[i]={a->world(f.n),f.h};
    }
    const V dirs[]={{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
    for(int i=0;i<6;i++)a->bounds[i]=a->support(dirs[i]);
}
// An index identifies a separating face only. If it no longer clears
// the other cloud we test both complete face sets in the original order.
API(fragmentPair) int fragmentPair(const fragment::Pose *a,const fragment::Pose *b,
                                  int separator,fragment::Contact *out,double margin){
    using namespace fragment;
    if(separator>0&&a->depth(*b,separator-1,nullptr,margin)>=0)return separator;
    if(separator<0&&b->depth(*a,-separator-1,nullptr,margin)>=0)return separator;
    double best=-__builtin_huge_val();
    V n{};
    for(int side=0;side<2;side++){
        const auto &u=side?*b:*a,&v=side?*a:*b;
        for(int i=0;i<26;i++){
            const double d=u.depth(v,i,&out->extents[26*side+i],margin);
            if(d>=0)return side?-i-1:i+1;
            if(d<=best)continue;
            best=d;
            const auto e=v.axes[i].n;
            n=side?V{-e.x,-e.y,-e.z}:e;
        }
    }
    V x,y;
    a->support(n,&x);
    b->support({-n.x,-n.y,-n.z},&y);
    out->n=n;out->depth=-best;
    out->point={(a->p.x+b->p.x+x.x+y.x)*.5,(a->p.y+b->p.y+x.y+y.y)*.5,(a->p.z+b->p.z+x.z+y.z)*.5};
    return 0;
}


// Swept chips and loose fixtures share the same material axes. The
// fragment pose is immutable until the next fixed step. A separating
// slide can change the two centres and velocity but not the orientation.
namespace fragment {
struct Chip {
    double depth;
    V row[3];
    double x[32],y[32],z[32];
};
static_assert(sizeof(Chip)==848);
}
API(fragmentClip) int fragmentClip(const fragment::Pose *part,fragment::Chip *chip,int count,
             double x,double y,double z,double dx,double dy,double dz,
             double u,double t,double w,double radius,double pad,double floor){
    using namespace fragment;
    if(count<=0||count>32)return 0;
    const auto *r=chip->row;
    double upper[13],enter=-1,exit=1,best=__builtin_huge_val(),depth=0,travel=0;
    int side=0,incoming=0;
    for(int j=0;j<26;j++){
        const auto &f=part->axes[j];
        const V n=f.n;
        const double delta=u*n.x+t*n.y+w*n.z;
        const double bound=n.x*dx+n.y*dy+n.z*dz-f.h-pad;
        const double center=x*n.x+y*n.y+z*n.z;
        const double g=center+(-center-2*radius);
        double gap;
        if(j>=13)gap=g-upper[25-j];
        else{
            const double a=r[0].x*n.x+r[1].x*n.y+r[2].x*n.z;
            const double b=r[0].y*n.x+r[1].y*n.y+r[2].y*n.z;
            const double c=r[0].z*n.x+r[1].z*n.y+r[2].z*n.z;
            double lo=__builtin_huge_val(),hi=-lo;
            int k=0;
#ifdef __wasm_simd128__
            // Two original support points, identical multiply/add order.
            // Keep the scalar tail: triangles can have an odd vertex count.
            const auto ax=wasm_f64x2_splat(a),by=wasm_f64x2_splat(b),cz=wasm_f64x2_splat(c);
            auto l=wasm_f64x2_splat(lo),h=wasm_f64x2_splat(hi);
            for(;k+1<count;k+=2){
                const auto vx=wasm_f64x2_mul(ax,wasm_v128_load(chip->x+k));
                const auto vy=wasm_f64x2_mul(by,wasm_v128_load(chip->y+k));
                const auto vz=wasm_f64x2_mul(cz,wasm_v128_load(chip->z+k));
                const auto v=wasm_f64x2_add(wasm_f64x2_add(vx,vy),vz);
                l=wasm_f64x2_pmin(l,v);h=wasm_f64x2_pmax(h,v);
            }
            lo=std::min(wasm_f64x2_extract_lane(l,0),wasm_f64x2_extract_lane(l,1));
            hi=std::max(wasm_f64x2_extract_lane(h,0),wasm_f64x2_extract_lane(h,1));
#endif
            for(;k<count;k++){
                const double v=a*chip->x[k]+b*chip->y[k]+c*chip->z[k];
                lo=std::min(lo,v);hi=std::max(hi,v);
            }
            upper[j]=hi;gap=g+lo;
        }
        const double d=-gap-2*radius-bound;
        if(d<=0){
            if(delta>=d)return 0;
            exit=std::min(exit,1-d/delta);
        }else{
            if(delta>=d){
                const double time=1-d/delta;
                if(time>enter){enter=time;incoming=j+1;travel=d;}
            }
            const double cost=d+std::max(0.,floor-y-n.y*d)*6;
            if(cost<best){best=cost;side=j+1;depth=d;}
        }
        if(exit<enter)return 0;
    }
    chip->depth=incoming?travel:depth;
    return incoming?-incoming:side;
}

// SPDX-License-Identifier: GPL-3.0-only
// WebAssembly host for Rigs of Rods Web's unmodified normal beam kernel.
// One instance per vehicle. Local axes are right, up and forward. SI units.
// No render callbacks, dynamic heap, imports, clock or global random state.
#include "beam.hpp"

namespace {
using namespace rorweb;
constexpr int capacity = 640, maxBeams = 4096;
// beamForce's 0.1 minimum length is intended for a large truck. Change
// length units at the constitutive law only, including k and the work term.
constexpr float units = 16.f;
struct IO {
    Vec3 shift, speed, applied;
    float travel, approach, impulse;
};
struct Point {
    Vec3 p0, inward;
    float mass, tether, damping, range, guide;
    int parent, group;
    int mounts[8];
    float weight[8];
    int count;
};
struct Member {
    float damping, yield, travel, fracture, hardening;
    int group;
};
struct Reading {
    float set, stress, peak, broken;
};
static_assert(sizeof(IO) == 12 * sizeof(float));
static_assert(sizeof(Reading) == 4 * sizeof(float));
Node pts[capacity];
Point cfg[capacity];
IO io[capacity];
Beam ties[maxBeams];
Member spec[maxBeams];
Reading readings[maxBeams];
float totals[8];
int count, members, inner, innerMembers;
int packStart=capacity,packEnd=0;
int sheetStart=capacity, sheetMembers=maxBeams;
int axial[maxBeams],axials;
float sprung;
const Vec3 zero{};
float clip(float x,float lo,float hi) { return std::max(lo,std::min(hi,x)); }

void solve(int i) {
    Beam &beam = ties[i];
    if (beam.broken) return;
    Node &a = pts[beam.a], &b = pts[beam.b];
    Member &m = spec[i];
    Reading &read = readings[i];
    const Vec3 r = a.p-b.p;
    const float length = r.length();
    if (length < 1e-6f) return;
    const float rest = beam.rest;
    const float shortfall = (rest-length) / units;
    const float plastic = (beam.initialRest-rest)/units;
    if (m.travel > 0) {
        // Compaction when the two faces approach the inner bulkhead.
        const float q=clip(plastic/m.travel,0,1);
        const float f=std::max(0.f,2.15f*q-1.15f);
        beam.compressionYield=m.yield*(1+1.34f*q+m.hardening*f*f);
    }
    // Use RoR for the rate independent force, permanent length, fracture
    // and hardening. Apply viscous damping separately so a large rate at
    // *zero* displacement cannot reverse the plastic offset on unloading.
    const bool canBreak=m.fracture>0;
    Vec3 force=beamForce(beam,a,b,canBreak);
    if (canBreak && std::abs(length-beam.initialRest)>units*m.fracture)
        beam.broken=true;
    if (beam.broken) {
        read.broken=1; read.stress=0;
        return;
    }
    if (m.travel>0) {
        beam.rest=std::max(beam.rest,beam.initialRest-units*m.travel);
        // A packed member still resists shortening when no more rest
        // length can be consumed. Keep the full elastic force at the stop.
        const float packed=std::max(0.f,shortfall*units*beam.k-beam.compressionYield);
        if (plastic>=m.travel-.00001f && packed>0)
            force+=r*(.5f*packed/length);
    }
    const float yield=beam.stress>0?beam.compressionYield:-beam.tensionYield;
    read.stress=beam.stress/std::max(1.f,yield);
    if (beam.rest!=rest) {
        const float change=(rest-beam.rest)/units;
        totals[m.group]+=std::abs(change)*std::min(std::abs(beam.stress),yield);
        read.set=(beam.initialRest-beam.rest)/units;
        read.peak=std::max(read.peak,std::abs(read.set));
    }
    if(m.travel>0){
        // End caps squeeze the folded walls of a crash box. The contact
        // normal stays axial even after a strut has buckled sideways.
        const Vec3 axis=cfg[beam.a].inward;
        const float closure=(beam.initialRest+r.dot(axis))/units;
        const float pack=clip((closure/m.travel-.51f)/.49f,0,1.5f);
        if(pack>0) {
            const float speed=(a.v-b.v).dot(axis)/units;
            const float oblique=clip(1+r.dot(axis)/length,0,1);
            const float bearing=m.yield*pack*pack*(1.05f+oblique*m.hardening);
            const float damper=std::max(0.f,speed)*m.damping*pack;
            force-=axis*(bearing+damper);
        }
    }
    const float rate=(a.v-b.v).dot(r)/(units*length);
    force-=r*(m.damping*rate/length);
    a.force+=force; b.force-=force;
}

void limit(Vec3 &d,Vec3 &v,float radius) {
    const float d2=d.dot(d);
    if(d2<=radius*radius) return;
    v-=d*(std::max(0.f,d.dot(v))/d2);
    d=d*(radius/std::sqrt(d2));
}

// Inelastic contact between the ends of a collapsed member. A joint
// can still hinge and shear, but the two layers cannot trade places.
void cap(int i) {
    const Member &m=spec[i];
    if(m.travel<=0)return;
    const Beam &b=ties[i];
    const Vec3 axis=cfg[b.a].inward;
    IO &a=io[b.a],&e=io[b.b];
    const float gap=m.travel-(a.shift-e.shift).dot(axis);
    if(gap>=0)return;
    const float invA=pts[b.a].inverseMass,invB=pts[b.b].inverseMass;
    const float wa=invA/(invA+invB),wb=1-wa;
    const float closing=std::max(0.f,(a.speed-e.speed).dot(axis));
    a.shift+=axis*(wa*gap);
    e.shift-=axis*(wb*gap);
    a.speed-=axis*(wa*closing);
    e.speed+=axis*(wb*closing);
}
// Plastic bending moments on consecutive links. The offset of a node
// from the chord of its neighbours is invariant to whole-sheet translation.
// Share the moment equally between the supports to conserve linear momentum.
struct Rib {
    int a,b,c;
    float k,d,yield;
    Vec3 bend;
};
Rib ribs[1024];
int ribCount;
void curve(Rib &r) {
    IO &a=io[r.a], &b=io[r.b], &c=io[r.c];
    const Vec3 mid=(a.shift+c.shift)*.5f-b.shift;
    const Vec3 speed=(a.speed+c.speed)*.5f-b.speed;
    const Vec3 delta=mid-r.bend;
    const float bend=delta.length();
    const float limit=r.yield+.32f*r.bend.length();
    if(bend>limit) {
        const float dp=(bend-limit)*.62f;
        r.bend+=delta*(dp/bend);
        totals[6]+=dp*limit*r.k;
    }
    const Vec3 f=(mid-r.bend)*r.k+speed*r.d;
    pts[r.b].force+=f;
    pts[r.a].force-=f*.5f;
    pts[r.c].force-=f*.5f;
}

// Tension control for the panel. Long links are bending springs, not
// length constraints. Short links can form a hinge without stretching
// a sharp crease into a long ribbon.
// Accumulate these Jacobi corrections before committing them. An
// in-place left-to-right pass at the latch produces a yaw bias even in
// a perfectly centred full-overlap crash.
Vec3 bendStep[capacity], speedStep[capacity];
void sheetEdge(int i) {
    const Beam &b=ties[i];
    const float rest=b.initialRest/units;
    if(b.k*units<20000 || b.broken)return;
    IO &a=io[b.a], &c=io[b.b];
    const Vec3 r=(cfg[b.a].p0-cfg[b.b].p0)*(1.f/units)+a.shift-c.shift;
    const float len=r.length();
    const float gap=len-clip(len,.82f*rest,1.102f*rest);
    if(gap==0 || len<1.e-5f)return;
    const Vec3 axis=r*(1.f/len);
    const float speed=(a.speed-c.speed).dot(axis);
    const float dv=speed*gap>0?.185f*speed:0.f;
    const Vec3 dx=axis*(.21f*gap);
    bendStep[b.a]-=dx;bendStep[b.b]+=dx;
    speedStep[b.a]-=axis*dv;speedStep[b.b]+=axis*dv;
}

void sheetMount(int i) {
    const Point &p=cfg[i];
    IO &point=io[i];
    Vec3 end{},velocity{};
    for(int j=0;j<p.count;j++){
        const IO &rail=io[p.mounts[j]];
        end+=rail.shift*p.weight[j];velocity+=rail.speed*p.weight[j];
    }
    const float strip=p.guide;
    const bool hem=strip>.99f;
    // The upper latch is set behind the plastic face. Only the stroke
    // remaining after the carrier clearance has closed can shorten the lid.
    const float clearance=.071f*strip;
    const float stroke=std::max(0.f,-end.z-clearance);
    const float load=clip(stroke/.053f,0,1);
    end.z=-stroke*(.53f+.47f*load);
    end.x*=load;
    end.y*=load;
    velocity=velocity*load;
    const float opening=clip((stroke-.072f)*.42f,0,.155f);
    end.y+=opening;
    const Vec3 loadForce=(end-point.shift)*p.tether+(velocity-point.speed)*p.damping;
    pts[i].force+=loadForce;
    pts[i].force-=point.speed*3.78f;
    if(hem) for(int j=0;j<p.count;j++)
        pts[p.mounts[j]].force-=loadForce*p.weight[j];
    // A finite bed of carrier, latch and strut towers underneath.
    point.travel=std::max(-.042f,std::min(.117f,end.y-.018f-strip*.026f));
}

// Front contact closes the gap to the pack. The rear brackets carry
// the restoring force into the inner crush rails. Application and
// reaction share a single set of interpolation weights.
void coolerMount(int i){
    const Point &p=cfg[i];
    IO &own=io[i];
    Vec3 base{}, velocity{};
    float face=0, rate=0;
    for(int j=0;j<p.count;j+=2){
        const IO &first=io[p.mounts[j]],&last=io[p.mounts[j+1]];
        // The front bumper channel sits between the two rail stations.
        // Its reaction goes back to the same stations in the same ratio.
        const float w=p.weight[j+1],near=p.weight[j],far=w-near;
        base+=last.shift*w;velocity+=last.speed*w;
        face+=first.shift.z*near+last.shift.z*far;
        rate+=first.speed.z*near+last.speed.z*far;
    }
    const Vec3 load=(base-own.shift)*p.tether+(velocity-own.speed)*p.damping;
    const float overlap=own.shift.z-face-p.guide;
    float push=0;
    if(p.guide>0 && overlap>0){
        const float k=p.mass*649000.f;
        const float loss=p.mass*889.f*(own.speed.z-rate);
        push=std::max(0.f,k*overlap+loss);
    }
    pts[i].force+=load;
    pts[i].force.z-=push;
    for(int j=0;j<p.count;j+=2){
        pts[p.mounts[j]].force.z+=push*p.weight[j];
        pts[p.mounts[j+1]].force.z+=push*(p.weight[j+1]-p.weight[j]);
        pts[p.mounts[j+1]].force-=load*p.weight[j+1];
    }
}

// Front and back rows cannot exchange places when fully compacted.
void coolerStop(int i){
    if(cfg[i].guide>=0)return;
    IO &front=io[i-1], &rear=io[i];
    const float contact=rear.shift.z+cfg[i].guide*.81f-front.shift.z;
    if(contact<=0)return;
    front.shift.z+=.5f*contact;rear.shift.z-=.5f*contact;
    const float velocity=std::max(0.f,rear.speed.z-front.speed.z)*.5f;
    front.speed.z+=velocity;rear.speed.z-=velocity;
}

void integrate(float h,bool frameOnly=false) {
    const int active=frameOnly?inner:count, last=frameOnly?innerMembers:members;
    for(int i=0;i<active;i++) pts[i].force=io[i].applied;
    for(int i=0;i<last;i++) solve(i);
    if(!frameOnly)for(int i=packStart;i<packEnd;i++)coolerMount(i);
    for(int i=sheetStart;i<active;i++)sheetMount(i);
    if(!frameOnly)for(int i=0;i<ribCount;i++)curve(ribs[i]);
    // Each crush member terminates on a weighted section of the inner
    // frame. Send the end reactions to *those* attachment points.
    for(int i=inner;i<active;i++) {
        Point &p=cfg[i];
        if(p.mass>0) continue;
        for(int j=0;j<p.count;j++) pts[p.mounts[j]].force+=pts[i].force*p.weight[j];
    }
    Vec3 accel{};
    for(int i=0;i<inner;i++) accel+=pts[i].force;
    accel=accel*(1.f/sprung);
    for(int i=0;i<inner;i++) {
        const Point &p=cfg[i];
        if(p.parent<0) continue;
        const IO &other=io[p.parent];
        const Vec3 f=(io[i].shift-other.shift)*p.tether+(io[i].speed-other.speed)*p.damping;
        pts[i].force-=f;
        pts[p.parent].force+=f;
    }
    for(int i=0;i<active;i++) {
        Point &p=cfg[i];
        if(p.mass<=0) continue;
        Node &n=pts[i];
        IO &out=io[i];
        Vec3 &v=out.speed,&d=out.shift;
        if(i<inner){
            // Remove rigid acceleration, already integrated by the vehicle.
            n.force-=accel*p.mass;
            if(p.parent<0) n.force-=d*p.tether+v*p.damping;
            v+=n.force*(h*n.inverseMass);
            d+=v*h;
            limit(d,v,p.range);
        } else if(i>=sheetStart || p.group==7){
            v+=n.force*(h*n.inverseMass);
            d+=v*h;
            limit(d,v,p.range);
        } else {
            const Vec3 axis=p.inward;
            const float previous=d.dot(axis);
            const Vec3 drift=d-axis*previous;
            const Vec3 shear=v-axis*v.dot(axis);
            n.force-=drift*p.tether+shear*p.damping;
            v+=n.force*(h*n.inverseMass);
            const float incoming=v.dot(axis);
            float rate=incoming;
            if(previous+h*incoming<out.travel) {
                rate=std::max(incoming,std::min((std::min(out.travel,p.range)-previous)/h,
                            std::max(0.f,out.approach)+2.f));
                out.impulse+=(rate-incoming)*p.mass;
            }
            const float q=clip(previous+h*rate,-.11f*p.range,p.range);
            if((q>=p.range && rate>0) || (q<=-.11f*p.range && rate<0)) rate=0;
            Vec3 transverseSpeed=v-axis*incoming;
            Vec3 transverse=drift+transverseSpeed*h;
            limit(transverse,transverseSpeed,p.guide);
            d=transverse+axis*q;
            v=transverseSpeed+axis*rate;
        }
        n.p=p.p0+d*units;
        n.v=v*units;
    }
    if(frameOnly)return;
    for(int pass=0;pass<4;pass++)
        for(int i=axials-1;i>=0;i--) cap(axial[i]);
    for(int i=packStart;i<packEnd;i++)coolerStop(i);
    if(sheetStart<count)for(int pass=0;pass<5;pass++) {
        for(int j=sheetMembers;j<members;j++)sheetEdge(j);
        for(int j=sheetStart;j<count;j++) {
            io[j].shift+=bendStep[j];io[j].speed+=speedStep[j];
            bendStep[j]=speedStep[j]=zero;
        }
    }
    for(int i=sheetStart;i<count;i++){
        IO &a=io[i];
        if(a.shift.y<a.travel){
            a.shift.y=a.travel;
            a.speed.y=std::max(0.f,a.speed.y);
        }
        // Constraint work must be reflected in the next velocity as well.
        const Vec3 reduced=(a.shift-pts[i].previous)*(1.f/h);
        if(reduced.dot(reduced)<a.speed.dot(a.speed))
            a.speed=a.speed*.22f+reduced*.78f;
    }
}
} // namespace
#define API(name) extern "C" __attribute__((export_name(#name)))

API(point) int point(float x,float y,float z,float mass,int group,int axis,float sign,
                     float range,float tether,float damping,float guide,int parent) {
    if(count>=capacity || parent>=count || mass<0 || (group<2 && mass==0)) return -1;
    const int i=count++;
    if(group==7){packStart=std::min(packStart,i);packEnd=count;}
    if(group==6)sheetStart=std::min(sheetStart,i);
    Point &p=cfg[i];
    p.p0=Vec3{x,y,z}*units;
    p.inward=axis==1?Vec3{sign,0,0}:axis==3?Vec3{0,0,sign}:zero;
    p.mass=mass;p.range=range;p.tether=tether;p.damping=damping;p.guide=guide;
    p.group=group;p.parent=parent;
    if(group<2){inner++;sprung+=mass;}
    pts[i].p=p.p0;
    pts[i].inverseMass=mass>0?1/mass:0;
    io[i].travel=-1e3f;
    return i;
}
API(rib) int rib(int a,int b,int c,float k,float d,float yieldAt) {
    if(a<sheetStart||a>=count||b<sheetStart||b>=count||c<sheetStart||c>=count||ribCount>=1024)return -1;
    ribs[ribCount++]={a,b,c,k,d,yieldAt,{}};
    return 0;
}
API(mount) int mount(int node,int j,float weight) {
    if(node<0||node>=count||j<0||j>=count||cfg[node].count>=8) return -1;
    Point &p=cfg[node];
    p.mounts[p.count]=j;
    p.weight[p.count++]=weight;
    return 0;
}
API(member) int member(int a,int b,float k,float c,float yieldAt,float stroke,
                       float fracture,float hard,float strength,float plastic,int group) {
    if(members>=maxBeams||a<0||b<0||a>=count||b>=count||a==b||group<0||group>=8) return -1;
    if(group<2)innerMembers++;
    if(group==6)sheetMembers=std::min(sheetMembers,members);
    if(stroke>0)axial[axials++]=members;
    Beam &beam=ties[members];
    beam.a=a;beam.b=b;
    beam.rest=beam.initialRest=(pts[a].p-pts[b].p).length();
    if(beam.rest<.1001f||k<=0||c<0||yieldAt<=0) return -1;
    beam.k=k/units;beam.d=0;
    beam.compressionYield=k*yieldAt;
    beam.tensionYield=-beam.compressionYield*(stroke>0?2.15f:1.f);
    beam.plastic=plastic;beam.strength=strength;
    spec[members]={c,beam.compressionYield,stroke,fracture,hard,group};
    return members++;
}
// Undamaged, parked crush boxes do not carry suspension load. During
// free driving integrate the actual cabin and strut towers, without
// visiting unloaded crush cells or the bonnet.
API(advanceCore) void advanceCore(float h) {integrate(h,true);}
// Pair impulses are injected in the same substep as wall impulses.
API(advance) void advance(float h) {
    for(int i=inner;i<count;i++){
        if(cfg[i].mass<=0)continue;
        if(i>=sheetStart)pts[i].previous=io[i].shift;
        pts[i].p=cfg[i].p0+io[i].shift*units;
        pts[i].v=io[i].speed*units;
        io[i].impulse=0;
    }
    integrate(h);
}
API(data) IO *data(){return io;}
API(states) Reading *states(){return readings;}
API(work) float *work(){return totals;}
API(abi) int abi(){return 1;}

#include "strain.hpp"

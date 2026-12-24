# SPDX-License-Identifier: GPL-3.0-only
"""米制构件收集器。局部 +X 向门面右侧，+Y 向站内。"""
from contextlib import contextmanager
from math import sin, cos, tau, sqrt

parts = {}
palette = {}
letters = []
lamps = []
pose = (0., 0., 0., 1., 0.)
zone = "主站"


@contextmanager
def area(name):
    global zone
    old, zone = zone, name
    try:
        yield
    finally:
        zone = old


def point(p):
    x, y, z, c, s = pose
    a, b, h = p
    return x+c*a-s*b, y+s*a+c*b, z+h


@contextmanager
def frame(x, y, z, angle=0):
    global pose
    prev = pose
    c, s = cos(angle), sin(angle)
    pose = (*point((x,y,z)), c*prev[3]-s*prev[4], s*prev[3]+c*prev[4])
    try:
        yield
    finally:
        pose = prev


def material(name, hexcolor, rough=.6, metal=0, noise=0, glow=0):
    palette[name] = (hexcolor, rough, metal, noise, glow)
    return name


def mesh(name, verts, faces, color, smooth=False):
    vs, fs, mids, mats, soft = parts.setdefault((zone,name), ([],[],[],{},[]))
    n = len(vs)
    vs.extend(map(point, verts))
    mid = mats.setdefault(color, len(mats))
    for face in faces:
        fs.append(tuple(i+n for i in face))
        mids.append(mid)
        soft.append(smooth)


CUBE = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]


def box(name, center_xyz, size_xyz, color, yaw=0):
    u,v,w = center_xyz
    a,b,h = (d/2 for d in size_xyz)
    c,s = cos(yaw),sin(yaw)
    mesh(name, [(u+x*c-y*s,v+y*c+x*s,w+z) for z in (-h,h)
                for x,y in ((-a,-b),(a,-b),(a,b),(-a,b))], CUBE, color)


def cross(u,v):
    a,b,c=u
    x,y,z=v
    return b*z-c*y,c*x-a*z,a*y-b*x


def unit(u):
    n = sqrt(sum(i*i for i in u))
    return tuple(i/n for i in u)


def rod(name, a_xyz, b_xyz, radius, color, sides=8):
    axis = unit([b-a for a,b in zip(a_xyz,b_xyz)])
    x = unit(cross(axis, (0,0,1) if abs(axis[2]) < .9 else (0,1,0)))
    y = cross(axis,x)
    verts=[]
    for center in (a_xyz,b_xyz):
        for i in range(sides):
            t=tau*i/sides
            verts.append(tuple(c+radius*(a*cos(t)+b*sin(t)) for c,a,b in zip(center,x,y)))
    fs = [tuple(range(sides-1,-1,-1)),tuple(range(sides,2*sides))]
    for i in range(sides):
        j=(i+1)%sides
        fs.append((i,j,j+sides,i+sides))
    mesh(name,verts,fs,color)


def text(name, words, center_xyz, height, color, yaw=0, width=None):
    from math import atan2
    letters.append((zone,name,words,point(center_xyz),height,color,yaw+atan2(pose[4],pose[3]),width))


def ring(name, center, radius, thickness, color, start=0., span=tau, n=128):
    """Continuous raised badge without breaks at tube ends."""
    u,v,w=center
    closed=abs(span-tau)<.000001
    pts=[]
    faces=[]
    m=12
    for i in range(n if closed else n+1):
        a=start+span*i/n
        for j in range(m):
            r=radius+thickness*cos(tau*j/m)
            pts.append((u+r*cos(a),v-thickness*sin(tau*j/m),w+r*sin(a)))
    for i in range(n):
        k=(i+1)%n if closed else i+1
        for j in range(m):
            s=(j+1)%m
            faces.append((i*m+j,k*m+j,k*m+s,i*m+s))
    if not closed:
        faces.extend([tuple(reversed(range(m))),tuple(range(n*m,(n+1)*m))])
    mesh(name,pts,faces,color,True)


def light(p, watts, radius=.17):
    lamps.append((zone,point(p),watts,radius))

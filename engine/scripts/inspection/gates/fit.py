# SPDX-License-Identifier: MIT
"""Geometry in the contributor's local XY plane, Z up. No global grade edits."""
from collections import defaultdict
from math import cos, sin, radians, pi

import numpy as np

from geometry import GLB, read
from access import pose, category, lane

EAST = (955.423,699.962,-1.3274056219030599)
WEST = (-1258.885,-664.865,-150.35673204252282)
DRIVE = 1.68
RACK_SHIFT = -1.0  # Keep all four feet on the paving west of the original tree pit.
E = -7.715        # 13 cm plinth bottom at -7.585, instead of pitching the curved booth
W = -1.855        # low end of the wall
ROWS = [(7.34,8.50),(7.24,15.65),(7.05,23.8),(7.22,30)]
TITLE = dict(Rack=('东门外卖架','furniture'),Doors=('值班室门','entry'),Booth=('东门值班室','wall'),Facade=('弧面瓷砖','wall'),Canopies=('门禁雨棚','roof'),
            Office=('室内陈设','furniture'),Parapet=('值班室屋面','roof'),Windows=('曲面窗','window'),
            Drive=('双向道闸','entry'),Pedestrian=('人行闸机与护栏','entry'),StainlessGate=('伸缩门','entry'),
            Screen=('砖砌花窗','wall'),Piers=('红砖门柱','column'),School=('华南农业大学','sign'),
            Gate=('西门','sign'),Emblem=('校徽','sign'),Monument=('西门校名碑','wall'),
            RiceCut=('稻穗纹镂空','rail'),Bamboo=('竹园','plant'),Fence=('西门铁栏','rail'),
            WestBed=('西门花池','plant'),TreeBed=('行道树池','plant'))
FOUNDATION = dict(name='基脚 · 灰花岗岩',pbrMetallicRoughness=dict(baseColorFactor=[.19,.18,.16,1],metallicFactor=0))


def wall(y):
    # Same continuous datum for rails, piers, planting wells and perforated panels.
    return W+.065*(np.asarray(y)-1.4)


def rect(x,y,X,Y):
    return [(x,y),(X,y),(X,Y),(x,Y)]


def prism(ring,base,top):
    xy = np.array(ring)
    n = len(ring)
    bottom = np.column_stack((xy,np.broadcast_to(base,n)))
    upper = np.column_stack((xy,np.broadcast_to(top,n)))
    b = np.roll(bottom,-1,axis=0)
    c = np.roll(upper,-1,axis=0)
    sides = np.concatenate([np.stack([bottom,b,c],1),np.stack([bottom,c,upper],1)])
    fan = np.array([(0,k,k+1) for k in range(1,n-1)])
    return sides,upper[fan],bottom[fan[:,::-1]]


def gate_height(group,x,y):
    if group=='Drive':
        return -7.61-.042*y
    if group=='StainlessGate':
        return -7.55-.042*y
    if group=='Rack':
        return -7.74-.029*(x-4)+.046*8.13
    if group in ('Canopies','Pedestrian'):
        # Match the meter-scale pitch of the plaza without tilting the booth.
        side = np.maximum(x-4,0)
        return np.where(x<0,-7.66,-7.74-.029*side)-.046*y
    if group in ('Screen','Piers','TreeBed','RiceCut','Fence'):
        return wall(y)
    if group in ('School','Emblem','Monument','Bamboo'):
        return -1.545
    if group in ('Gate','WestBed'):
        return W
    return E


class Frame:
    def __init__(self,plot,archive):
        x,z,angle = plot
        c,s = cos(radians(angle)),sin(radians(angle))
        self.origin = np.array([x,0,z])
        self.rotation = np.array([[c,0,-s],[-s,0,-c],[0,1,0]])
        self.archive = archive
        self.faces = defaultdict(list)
        self.stones = []

    def world(self,local):
        return local@self.rotation+self.origin

    def core(self,source,reader=read,east_faces=136444):
        filename = ('East' if self.origin[0]>0 else 'West')+'-Gate-Core.glb'
        model = GLB(reader(source/filename))
        total = 0
        slots = {}
        if filename.startswith('East'):
            self.archive.page['access'],slots=pose(model)
        for name,transform,primitives in model.nodes():
            group = name.split('.')[1] if name.startswith(('E01.','W01.')) else name.split('.')[0]
            part,group=group,category(group)
            title,role = TITLE[group]
            for prim in primitives:
                xyz,n,ix,mat = model.mesh(transform,prim)
                x,y,h = xyz.T
                lane(part,x,DRIVE)
                if self.archive.revision=='57' and part in ('CycleAccess','ExitSign'):
                    # The blue notice has its separate lettering, folding
                    # feet and frame. Move the full unit, not the gate.
                    board = (x>8.84)&(x<9.31)&(y< -7.49)
                    if np.any(np.ptp(board[ix].astype(int),axis=1)):
                        raise ValueError('Split notice geometry')
                    x[board] += RACK_SHIFT
                if group=='Rack':
                    if self.archive.revision=='57':
                        x += RACK_SHIFT
                    h += gate_height(group,10.55+(RACK_SHIFT if self.archive.revision=='57' else 0.),y)
                else:
                    h += gate_height(group,x,y)
                if group in ('Piers','Screen','TreeBed','RiceCut','Fence'):
                    n[:,1] -= .065*n[:,2]
                if group in ('Canopies','Pedestrian','Drive','StainlessGate'):
                    n[:,1] += (.046 if group in ('Canopies','Pedestrian') else .042)*n[:,2]
                self.archive.add(filename,title+' · '+name,role,name,self.world(xyz),n@self.rotation,ix,mat)
                if name in slots:
                    self.archive.page['objects'][-1]['joint']=slots[name]
                # Retain the actual slender openings in the zigzag screen.
                if name.startswith(('W01.Screen.Jambs.','W01.Screen.Mortar.','W01.Screen.Pilaster.')):
                    self.faces['shell'].append(xyz[ix])
                total += len(ix)
        assert total==(east_faces if self.origin[0]>0 else 202936)

    def obstacle(self,points,lo,hi,support=None):
        sides,top,base = prism(points,lo,hi)
        self.faces['shell'].extend([sides,base])
        self.faces[support or 'shell'].append(top)

    def base(self,outline,level,depth=.9):
        sides,top,_ = prism(outline,np.asarray(level)-depth,level)
        self.stones.extend([sides,top])

    def finish(self):
        xyz = np.concatenate(self.stones)
        n = np.cross(xyz[:,1]-xyz[:,0],xyz[:,2]-xyz[:,0])
        p = self.world(xyz.reshape(-1,3))
        self.archive.add('fit.py','地形接缝石座','floor','Plinths',p,np.repeat(n@self.rotation,3,axis=0),
                         np.arange(len(p)).reshape(-1,3),FOUNDATION)
        return {k:self.world(np.concatenate(v)) for k,v in self.faces.items()}


def east(frame):
    # Plan of the curved office. The occupied booth is closed. No open doorway
    # or extra entrance is fabricated. Include the overhanging roof separately.
    def plan(radius):
        return [(10.26+radius*cos(t),-1.17+radius*sin(t))for t in np.linspace(-pi,0,29)]+[
            (10.26+radius,3.65+radius-2.52),(10.26-radius,3.65+radius-2.52)]
    frame.base(plan(2.534),E+.131)
    frame.obstacle(plan(2.534),E-.77,E+3.21)
    # Across the former booth cutout, the two closed service doors are
    # 32–55 cm above the existing graded plaza. Land the thresholds locally.
    for side,x,y,count in [(-1,7.74,2.746,2),(1,12.78,1.24,3)]:
        for i in range(count):
            a,b = sorted([x+side*.31*i,x+side*.31*(i+1)])
            outline = rect(a,y-.62,b,y+.62)
            height = E+.178-.156*i
            frame.base(outline,height,.64)
            frame.obstacle(outline,height-.64,height,'floor')
    frame.obstacle(plan(3.025),E+3.21,E+3.597,'roof')
    for x,X,y,Y,posts in [(4.637,7.939,-2.15,1.51,(4.74,7.574)),(9.382,11.073,-7.635,-4.031,(9.478,10.977))]:
        outline = rect(x,y,X,Y)
        level = gate_height('Canopies',*np.array(outline).T)
        frame.obstacle(outline,level+2.88,level+3.08,'roof')
        for a in posts:
            for b in (y+.087,Y-.087):
                h = gate_height('Pedestrian',a,b)
                frame.obstacle(rect(a-.073,b-.073,a+.073,b+.073),h-.14,h+2.99)
                frame.base(rect(a-.087,b-.087,a+.087,b+.087),h+.131,.38)
    for x in (5.,6.16,7.27):
        outline = rect(x-.148,-1.226,x+.148,.195)
        h = gate_height('Pedestrian',*np.array(outline).T)
        frame.base(outline,h+.133,.33)
        frame.obstacle(outline,h-.12,h+1.14)
        for y in (-1.03,-.02):
            frame.obstacle(rect(x-.11,y-.062,x+.11,y+.062),h.min()+1.14,h.min()+1.59)
    # Open acrylic panels are edge-on, along the length of the reader.
    for x in (5.174,5.986,6.334,7.096):
        h=gate_height('Pedestrian',x,-.516)
        frame.obstacle(rect(x-.032,-.996,x+.032,-.037),h+.34,h+.996)
    rails = [rect(4.714,1.604,4.78,5.55),rect(-4.776,.691,-4.71,5.55),rect(9.65,-7.72,12.09,-7.65)]
    if frame.archive.revision=='57':
        rails.extend([rect(4.715,.27,4.78,1.257),rect(11.15,-5.88,12.22,-5.81),
                      rect(10.19,-4.19,10.25,-3.72)])
    else:
        rails.append(rect(9.678,-5.88,11.88,-5.81))
    for outline in rails:
        h = gate_height('Pedestrian',*np.array(outline).T)
        frame.obstacle(outline,h+.32,h+1.12)
        for a,b in (outline[0],outline[2]):
            frame.base(rect(a-.048,b-.048,a+.048,b+.048),gate_height('Pedestrian',a,b)+.132,.36)
    if frame.archive.revision=='57':
        # Two yellow machines share the centre line. Their open arms lift
        # around local X. Do not carry over the old transverse cabinets.
        for sign in (-1,1):
            x = 10.22+sign*.271
            h = gate_height('Pedestrian',x,-5.84)
            frame.base(rect(x-.165,-5.99,x+.165,-5.69),h+.132,.35)
            frame.obstacle(rect(x-.154,-5.978,x+.154,-5.702),h-.1,h+1.265)
            shaft = 10.22+sign*.055
            frame.obstacle(rect(shaft-.045,-5.94,shaft+.045,-5.74),h+.966,h+2.72)
        for x in (9.478,10.977):
            h=gate_height('Pedestrian',x,-5.84)
            frame.obstacle(rect(x-.082,-5.93,x+.082,-5.75),h+.12,h+1.61)
        # The new sign is on the rack end.
        x=9.09+RACK_SHIFT
        h=gate_height('Pedestrian',x,-7.97)
        frame.obstacle(rect(x-.019,-8.36,x+.019,-7.58),h+.13,h+1.55)
    for y in (() if frame.archive.revision=='57' else (-4.28,-5.84,-7.40)):
        outline=rect(9.585,y-.107,10.861,y+.107)
        h=gate_height('Pedestrian',*np.array(outline).T)
        frame.obstacle(outline,h-.10,h+1.14)
        frame.base(outline,h+.132,.35)
    shift = RACK_SHIFT if frame.archive.revision=='57' else 0.
    rack=rect(9.364+shift,-8.36,11.726+shift,-7.805)
    h=gate_height('Rack',10.55+shift,-8.13)
    frame.base(rack,h+.13,.45)
    frame.obstacle(rack,h-.1,h+1.76)
    for x,y in ((-4.26,-.37),(4.26,.83)):
        h=gate_height('Drive',x,y)
        frame.obstacle(rect(x-.09,y-.09,x+.09,y+.09),h-.08,h+1.21)
    frame.obstacle(rect(-4.43,-1.87,-3.34,-1.06),-7.65,-6.01)
    frame.obstacle(rect(DRIVE-.32,-.69,DRIVE+.32,1.17),-7.72,-7.46,'floor')
    for x,y in [(-.085,-.128),(.085,.589)]:
        frame.obstacle(rect(DRIVE+x-.19,y-.19,DRIVE+x+.19,y+.19),-7.5,-6.34)
    # Each raised arm follows the reviewed 88.5 degree pivot. A single
    # box around the whole sweep would close the lane even in the open pose.
    for sign,y in [(-1,-.359),(1,.832)]:
        x = DRIVE+sign*.116
        c,s = cos(radians(88.5)),sin(radians(88.5))
        z = gate_height('Drive',x,y)+1.066
        beam = [(x+sign*(d*c-.057*a*s),z+d*s+.057*a*c)for d,a in [(0,-1),(0,1),(4.22,1),(4.22,-1)]]
        for part in prism(beam,y-.048,y+.048):
            frame.faces['shell'].append(part[:,:,[0,2,1]])


def west(frame):
    for outline,lo,hi in [(rect(-7.7,-1.04,-5.5,.89),-1.455,4.715),(rect(-11.54,.11,-7.32,1.22),-1.445,.995)]:
        frame.base(outline,lo+.002)
        frame.obstacle(outline,lo-.65,hi,'roof')
    bed = [(6.77,.05),(8.32,-.99),(13.68,-.69),(13.98,1.34),(13.45,2.82),(10.06,2.38),(7.01,1.66)]
    frame.base(bed,W+.115)
    frame.obstacle(bed,W-.4,W+.66,'floor')
    frame.obstacle(rect(7.05,.83,10.26,.94),W+.5,W+1.4)
    for x,y in [(11.54,1.23),(8.12,1.36),*ROWS,(-10.6,11.2)]:
        rad = .24 if y<4 else .38 if y<20 else .21
        outline = [(x+rad*cos(k*pi/4),y+rad*sin(k*pi/4))for k in range(8)]
        frame.obstacle(outline,wall(y)-.3,wall(y)+3.3)
    for i,(x,y) in enumerate(ROWS):
        depth = 1.26 if i else .762
        outline = [(x+u,y+v) for u,v in [(-.65,-depth+.28),(-.41,-depth),(.63,-depth+.12),
                   (.652,depth-.14),(-.53,depth),(-.65,depth-.12)]]
        h = wall(np.array(outline)[:,1])
        frame.base(outline,h+.117)
        frame.obstacle(outline,h-.14,h+.49,'floor')
    panels = [(8.155,4.155),(8.155,3.53),(9.07,3.53),(9.89,4.232),(12.50,4.232),
              (13.19,3.562),(15.86,3.562),(16.55,4.232),(19.25,4.232),(20.12,3.545)]
    for a,b in zip(panels,panels[1:]):
        d = np.subtract(b,a)
        normal = np.array([-d[1],d[0]])/np.linalg.norm(d)
        outline = np.array([a,b,b+.35*normal,a+.35*normal])
        h = wall(outline[:,1])
        frame.base(outline,h+.09)
        frame.obstacle(outline,h-.6,h+1.218)
        frame.obstacle(outline,h+3.035,h+3.185,'roof')
    outline = rect(8.09,4.36,8.7,36.24)
    h = wall(np.array(outline)[:,1])
    frame.base(outline,h+.12)
    frame.obstacle(outline,h-.3,h+.82)
    outline = rect(8.368,4.36,8.432,36.24)
    frame.obstacle(outline,h+.82,h+2.73,'roof')
    for y in np.linspace(4.4,36.2,11):
        outline = rect(8.07,y-.33,8.73,y+.33)
        h = wall(np.array(outline)[:,1])
        frame.base(outline,h+.081)
        frame.obstacle(outline,h-.3,h+3.48,'roof')

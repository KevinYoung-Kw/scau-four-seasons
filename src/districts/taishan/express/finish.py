# SPDX-License-Identifier: GPL-3.0-only
"""人眼高度的小构造、亚毫米表面和路口细节。"""
from math import pi, sin, cos, tau
from random import Random
from kit import area, frame, mesh, rod, box, material
from hall import ZINC, IRON, DARK, CHALK


def counters():
    # Bolted reader, optical lens, two rubber feet under each front upright.
    with frame(6.841,.39,0):
        for x in (-.276,.276):
            for y in (-.428,.181):
                rod('扫描台/脚套',(x,y,0),(x,y,.04),.024,DARK,16)
                rod('扫描台/垫脚',(x,y,.031),(x,y,.043),.025,ZINC,16)
        for r,y,c in ((.017,-.111,ZINC),(.014,-.114,'#0B1929'),(.008,-.115,'#355378')):
            rod('扫描台/相机窗',(0,-.109,1.763),(0,y,1.763),r,c,24)
        for x in [-.164,.164]:
            for z in [.864,1.21,1.774]:
                rod('扫描台/螺帽',(x,-.065,z),(x,-.07,z),.006,ZINC,10)
        box('扫描台/唤醒灯',(0,-.094,1.044),(.081,.009,.006),'#72E4A3')
        for i in range(12):
            box('扫描台/散热',(-.112+i*.02,-.066,.89),(.009,.005,.02),DARK)
        # Braided power feed bends behind the table.
        path=[(.16,.121,.817),(.214,.088,.599),(.234,.061,.344),
              (.268,.099,.229),(.308,.175,.143),(.45,.188,.049)]
        for a,b in zip(path,path[1:]):
            rod('扫描台/电源护管',a,b,.008,DARK)
    for x in (7.43,17.68):
        n=17 if x<10 else 11
        w=8.07/n if x<10 else 5.39/n
        for i in range(n):
            for z in (.28,1.772):
                for dx in (-.034,.034):
                    t=x+(i+(.0 if dx>0 else 1.))*w+dx
                    rod('沿街柜/螺钉',(t,.127,z),(t,.122,z),.007,ZINC,8)
            for row in range(4):
                box('沿街柜/散热压槽',(x+(i+.5)*w,.122,.34+.019*row),(.22,.009,.009),'#758F9D')
        box('沿街柜/滴水折沿',(x+w*n/2,.139,2.117),(w*n,.081,.033),ZINC)


def awning():
    with frame(31,6,0,-pi/2):
        for x in (0,4,8,10,14,18):
            for z in (2.222,2.799):
                rod('侧棚/管箍',(x,0,z-.029),(x,0,z+.029),.041,IRON,16)
                rod('侧棚/抱箍螺丝',(x,-.037,z),(x,-.056,z),.013,ZINC,6)
            for i in (-1,1):
                for j in (-1,1):
                    rod('侧棚/锚固',(x+.05*i,.05*j,.021),(x+.05*i,.05*j,.041),.01,ZINC,6)
        for j in range(22):
            box('侧棚/踏口防滑槽',(15.30,-1.251+j*.054,-.0097),(4.53,.006,.0009),'#898A83')


def grass():
    rng=Random(2680)
    # The close foreground needs thin, curved blades instead of a solid green carpet.
    for i in range(21500):
        x,y=rng.uniform(-5.12,23.529),rng.uniform(-12.44,-7.291)
        a=rng.uniform(0,tau)
        h=rng.uniform(.019,.076)
        t=h*rng.uniform(.34,1.65)
        b=.006*rng.uniform(.45,1.45)
        u,v=cos(a),sin(a)
        pts=[]
        for s,w,z in ((0,1.,-.005),(.27,.78,.64*h)):
            for side in (-1,1):
                pts.append((x+u*t*s-side*b*w*v,y+v*t*s+side*b*w*u,z))
        pts.append((x+u*t,y+v*t,h))
        mesh('草地/弧叶',pts,[(0,2,3,1),(2,4,3)],rng.choice(
            ('#577D21','#86A83C','#7D963C','#A9B94F','#667F27')))


def expansion():
    # Restraint joints and chipped joints around the forecourt. No decal sheets.
    seam=material('水泥接缝','#6D6A60',.85,0,.79)
    rng=Random(4423)
    for x in (2.9,5.8,8.7,11.6,14.5,17.4,20.3,23.2,26.1):
        y=rng.uniform(.26,4.7)
        angle=rng.uniform(-1.4,1.4)
        for j in range(14):
            t=.9-j/18
            a=angle+rng.uniform(-.92,.92)
            dx=.059*cos(a)
            dy=.059*sin(a)
            rod('地坪/细裂纹',(x,y,-.00028),(x+dx,y+dy,-.00028),.00146*t,seam,5)
            x+=dx
            y+=dy
    for x in (1.39,7.76,14.11,21.93,26.34):
        for i in range(108):
            u=x+rng.uniform(-.94,.94)
            v=rng.uniform(-1.988,-.891)
            r=rng.uniform(.0009,.0045)
            mesh('路面/骨料',[(u-r,v,-.1297),(u+.7*r,v-.8*r,-.1297),(u+r,v+r,-.1297)],
                 [(0,1,2)],rng.choice(('#928C80','#807B71','#D4CEBE')))


def detail(bare=False):
    with area("03 大件区与出库"):
        counters()
    with area("04 蓝篷与寄件台"):
        awning()
    with area("05 街道参照"):
        expansion()
    if not bare:
        with area("06 林带参照"):
            grass()

# SPDX-License-Identifier: GPL-3.0-only
"""East entrance footway, turning, traffic control and central palm lawn."""
from math import pi, tau, sin, cos
from grounds import rect, pole, paving, grate, lamp, bollard, curb
from east_parking import THROAT


def margin(g):
    # Gaps in the kerb and marking at the car-park driveway and the side street.
    for s, spans in [(-1, [(-10,THROAT[0]),(THROAT[1],26.24),(37.54,58.65)]),
                     (1,[(-10,58.65)])]:
        for a,b in spans:
            curb(g,4.5*s,a,b)
            rect(g,"paint_ochre",s*4.1,a,s*4.22,b,.004,.005,"RoadLines")
    for s,ys in [(-1, (-5,9.4,23.64,42.5,54)),(1,(-6.4,8.9,21.7,32,49))]:
        for y in ys:
            grate(g,4.09*s,y)
    for j in range(14):
        a = -9.5 + j*4.85
        rect(g,"paint_ochre",-.055,a,.055,min(a+2.28,58.57),.005,.006,"RoadLines")
    # Drivable connection, centre pad to travel lane. Flush at the gutter.
    for a,b in [THROAT,(30.24,37.54)]:
        end = -9.6 if a==THROAT[0] else -85
        g.mesh("Driveway","asphalt",[(end,a,.005),(end,b,.005),(-4.5,b,0),(-4.5,a,0)],[(3,2,1,0)])
        for y in (a+.03,b-.03):
            rect(g,"road_tar",end,y,-4.51,y+.011,.0056,.004,"DriveSeams")
    paving(g,-8.32,-9.98,-4.59,THROAT[0],"path")
    paving(g,-8.32,THROAT[1],-4.59,26.24,"path")
    paving(g,-9.6,37.54,-4.59,58.65,"path")
    for x in (-5.05,-7.68):
        for y in (14.21,22.52):
            bollard(g,x,y,.53)
    # Curved kerb, concentric flagstones and tactile strip at 00:30.
    def pt(r,a):
        return (-8.5+r*cos(a),26.24+r*sin(a))
    for i in range(26):
        a,b = i*pi/52,(i+1)*pi/52
        for r,t,z,mat in [(3.914,4.092,.137,"granite"),(4.28,4.4,.011,"paint_ochre")]:
            g.poly("Corner",mat,[pt(r,a),pt(t,a),pt(t,b-.0008),pt(r,b-.0008)],-.024,z)
        g.poly("Corner","asphalt",[pt(4,a),pt(4.02/cos(min(a,pi/2-a)),a),
            pt(4.02/cos(min(b,pi/2-b)),b),pt(4,b)],-.065,.001)
        for k,(r,t) in enumerate([(0.001,.9),(.9,1.8),(1.8,2.15),(2.15,2.56),(2.56,3.28),(3.28,3.913)]):
            g.poly("CornerSlabs","paver_yellow" if k==2 else "paver_gray",
                   [pt(r,a),pt(t-.004,a),pt(t-.004,b-.001),pt(r,b-.001)],-.04,.13)
        for r in (1.86,1.94,2.02,2.1):
            g.beam("CornerTactile","paver_yellow",(*pt(r,a+.003),.131),
                   (*pt(r,b-.003),.131),.026,.008)
    # Fill the square at the back of the arc without covering the tree verge.
    rect(g,"paver_gray",-9.60,26.24,-8.50,30.24,.13,.156,"CornerSlabs")
    rect(g,"paver_gray",-8.50,26.04,-8.32,26.24,.13,.156,"CornerSlabs")
    for r,z,m in [(.345,.132,"road_tar"),(.317,.135,"metal"),(.295,.137,"lamp_base")]:
        pole(g,m,-6.14,28.23,z-.004,z,r,"CornerCover",56)
    for i in range(-5,6):
        for j in range(-5,6):
            if i*i+j*j<28:
                g.box("CornerCover","metal",(-6.14+i*.052,28.23+j*.052,.138),
                      (.036,.019,.004),(.67 if i%2 else -.67))
    for i in range(16):
        x=-8.51-i*2.85
        rect(g,"granite",x-2.842,30.14,x,30.24,.134,.154,"SideKerb")
        rect(g,"paint_ochre",x-2.85,30.57,x,30.685,.01,.007,"SideStripe")
    for i in range(6):
        x = -11.45-7.65*i
        grate(g,x,30.88)
        pole(g,"e_blue_edge",x,29.62,.119,5.85,.061,"BlueLights",16)
        g.beam("BlueLights","lamp_silver",(x,29.62,5.61),(x,31,6.18),.066,.084)
        g.box("BlueLights","glow_lamp",(x,30.95,6.134),(.22,.63,.063))


def plaza(g):
    from east_flowers import build, planter
    build(g)
    lockers(g)
    for i in range(3):
        planter(g,0,2.39+i*1.28,0)
    # Concrete planter trapezoids and portable hollow divider visible at 00:45.
    for i in range(2):
        col = "paint_red" if i else "frost"
        y = 5.69+i*1.14
        for z1,z2,w1,w2 in [(0,.19,.41,.41),(.19,.42,.41,.22),(.42,.84,.22,.17)]:
            loops = [(u*w,y+v*1.08,z) for z,w in [(z1,w1),(z2,w2)]
                     for u,v in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]]
            g.mesh("Separator",col,loops,[(0,3,2,1),(4,5,6,7)]+[(k,(k+1)%4,4+(k+1)%4,k+4) for k in range(4)])
        for x in (-.103,.103):
            for j in (-1,0,1):
                g.box("Separator","e_rubber",(x,y+j*.28,.54),(.009,.135,.078))
    # Reflective low posts lining the red verge. A broken post leans in the video.
    for i in range(23):
        y = 10.81+1.82*i
        pole(g,"stainless",4.76,y,.13,.59,.046,"SteelPosts",20)
        g.box("SteelPosts","paint_ochre",(4.76,y+.046,.394),(.03,.005,.32))
    for x,y in [(-6.91,8.61),(-6.94,24.2),(5.19,18.85)]:
        lamp(g,x,y)
    for x,y in [(-4.91,-5.22), (4.96,1.38)]:
        pole(g,"e_white_steel",x,y,.13,4.99,.055,"Monitor",20)
        pole(g,"e_alu",x,y,.13,.4,.105,"Monitor",20)
        g.box("Monitor","e_white_steel",(x,y,4.19),(.063,1.15,.061))
        for dy in (-.46,.46):
            g.box("Monitor","e_white_steel",(x,y+dy,4.31),(.176,.292,.146))
            g.box("Monitor","e_sash",(x,y+dy+(.149 if dy>0 else -.149),4.31),(.149,.017,.109))
    # Yellow Keep Clear net, clipped to the painted rectangle.
    xa,xb,ya,yb = 7.69,14.72,4.95,10.99
    def stroke(a,b):
        g.beam("BoxJunction","paint_ochre",(*a,.132),(*b,.132),.104,.002)
    for x in (xa,xb):
        stroke((x,ya),(x,yb))
    for y in (ya,yb):
        stroke((xa,y),(xb,y))
    for i in range(-3,5):
        a = xa+i*1.68
        lo,hi = max(xa,a),min(xb,a+yb-ya)
        if hi > lo:
            stroke((lo,ya+lo-a),(hi,ya+hi-a))
            stroke((lo,yb-lo+a),(hi,yb-hi+a))
    # Sunshade at the bicycle waiting area.
    cloth = g.material("shade_green","#046559",.69)
    pipe = g.material("shade_rib","#bfccc3",.35,.58)
    for cx in (14.71,18.03):
        cy = 3.13
        for u in (-1.52,1.52):
            for v in (-1.52,1.52):
                pole(g,pipe,cx+u,cy+v,.13,2.33,.026,"Tent")
                g.rod("Tent",pipe,(cx+u,cy+v,2.31),(cx,cy,3.19),.022,10)
        corners = [(cx+u,cy+v,2.38) for u,v in ((-1.62,-1.62),(1.62,-1.62),(1.62,1.62),(-1.62,1.62))]
        for i,a in enumerate(corners):
            b=corners[(i+1)%4]
            g.mesh("Tent",cloth,[a,b,(cx,cy,3.28),(*a[:2],2.19),(*b[:2],2.19)],[(0,1,2),(0,3,4,1)])
            g.rod("Tent",pipe,(*a[:2],2.363),(*b[:2],2.363),.011,9)
    # Opposite the palms, a low tile perimeter and a globe cap in the tree line.
    for i in range(12):
        x=-5.49-3.99*i
        rect(g,"concrete",x-.225,-9.84,x+.225,-9.39,2.28,2.3,"WallPiers")
        if i<11:
            rect(g,"warmgrey",x-3.77,-9.75,x-.23,-9.48,1.81,1.83,"OuterWall")
    # Screen behind the motorcycle holding area, kept clear of the cross lane.
    screen=g.material("hoarding","#126747",.66,.19)
    for j in range(150):
        x=12.3+j*.108
        g.box("GreenFence",screen,(x,-8.96,1.06),(.112,.026,1.87))
        g.box("GreenFence",screen,(x,-8.932,1.06),(.019,.033,1.86))
    x = -5.49
    g.box("WallPiers","e_white_steel",(x,-9.62,2.31),(.54,.52,.073))
    for i in range(12):
        a,b=pi*(i/12-.5),pi*((i+1)/12-.5)
        g.rod("Globe","glow_e_opal",(x,-9.62,2.47+.145*sin(a)),
                  (x,-9.62,2.47+.145*sin(b)),.145*cos((a+b)/2),20)


def islands(g):
    for x,y,a,b,h in [(23.84,32.03,7.7,10.9,.299),(26.33,5.4,2.58,2.63,.326)]:
        def loop(d,j):
            return (x+(a-d)*cos(j*tau/96),y+(b-d)*sin(j*tau/96))
        g.poly("Island","grass",[loop(.14,j) for j in range(96)],.116,h)
        for j in range(96):
            g.poly("Coping","granite",[loop(0,j),loop(0,j+.99),loop(.153,j+.99),loop(.153,j)],.117,h+.061)
    for i in range(3):
        g.box("StoneFins","facade_warm",(25.31+i*.78,5.08+i*.44,2.23+i*.186),
              (.38,1.19,4.14+i*.36),-.29)

def lockers(g):
    """Covered outdoor collection lockers at 01:10. Numbers of doors inferred."""
    shell=g.material("e_locker", "#e2dfcf",.45,.26)
    lip=g.material("e_locker_edge","#aeaea4",.39,.48)
    shade=g.material("e_locker_shade","#8e9a98",.53,.36)
    part="PickupBank"
    def box(m,x,y,z,l,w,h):
        g.box(part,m,(x,y,z),(l,w,h))
    for i in range(3):
        y=-7.56+2.68*i
        box(lip,17.64,y,1.165,.58,2.652,2.07)
        box("e_sash",17.616,y,.216,.61,2.657,.13)
        for j in range(6):
            cy=y+(j-2.5)*.437
            for k in range(7):
                z=.41+.27*k
                box(shell,17.333,cy,z,.042,.428,.261)
                box("e_sash",17.306,cy,z+.009,.014,.25,.136)
                box("glass_e_screen",17.295,cy,z+.012,.009,.223,.108)
                box("e_alu",17.304,cy-.164,z,.012,.018,.099)
                box("e_white_steel",17.296,cy+.147,z+.075,.014,.082,.042)
        box("glow_e_opal",17.181,y,2.262,.126,2.48,.036)
        box("e_steel",17.18,y,2.303,.157,2.61,.05)
        for dx in (0,.84,1.68):
            box("e_steel",17.92-dx,y,2.456-dx*.052,.069,2.68,.066)
        for k in range(26):
            cy=y+(k-12.5)*.103
            g.beam(part,shade,(15.79,cy,2.38),(18.17,cy,2.508),.103,.023)
            g.rod(part,lip,(15.79,cy,2.398),(18.17,cy,2.526),.011,7)
    for j in range(4):
        y=-8.9+2.68*j
        for x in (16.11,18.08):
            box("e_steel",x,y,1.245,.072,.069,2.23)
            box("e_alu",x,y,.164,.178,.131,.068)
        g.beam(part,"e_steel",(15.79,y,2.331),(18.17,y,2.459),.071,.072)
        g.beam(part,"e_steel",(16.11,y,1.98),(16.52,y,2.37),.05)

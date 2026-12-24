# SPDX-License-Identifier: GPL-3.0-only
"""蓝篷货区、顺丰服务台、末端敞棚以及周边参照。"""
from math import sin, cos, pi, tau
from kit import area, frame, rod, mesh, material, text, box
from hall import ZINC, IRON, CHALK, DARK, ENAMEL, PLASTER, SIGN, bulb, extinguisher
from stock import rack

from canvas import curtain, pavement, roof
import ladder

TURF = material('拼缝人造草', '#526D35', .95, 0, .93)
PAVE = material('路面拉毛混凝土', '#B5B1A9', .87, 0, .84)


def shade():
    for i in range(10):
        x=i*2.
        rod("支架/挑梁",(x,-.25,2.84),(x,3.25,3.256),.029,ZINC)
        rod("支架/挑梁",(x,3.25,3.256),(x,6.45,2.84),.029,ZINC)
        if i==9:
            break
        for y0,y1,h0,h1 in [(-.25,3.25,2.86,3.285),(3.25,6.45,3.285,2.86)]:
            roof(x,y0,y1,h0,h1)
        bulb(x+1.,1.15,2.92,.16,62)
        if i%2==0:
            bulb(x+1.,4.51,3.01,.17,75)
    for y,h in [(-.2,2.83),(3.25,3.23),(6.39,2.82)]:
        rod("支架/长梁",(0,y,h),(18,y,h),.032,IRON)
    for x in (0,4,8,10,14,18):
        rod("支架/沿街柱",(x,0,0),(x,0,2.871),.036,ZINC,14)
        rod("支架/斜撑",(x,0,2.21),(x,.67,2.934),.021,ZINC)
        box("支架/脚板",(x,0,.012),(.145,.142,.021),IRON)
    curtain(0,6.32,18)
    for x in (0,8.17,13.96,17.969):
        curtain(x,.08,6.23,pi/2,grey=x>17)
    # 01:06 入口的橙衬与 01:40 木梯后的通蓝落地帘分开定形。
    for x,w in [(0,.44),(6.75,1.25),(12.20,1.80)]:
        curtain(x,0,w,front=True,hem=x<12)


def service():
    pavement(PAVE)
    for i in range(7):
        box("侧棚/拼草皮",(1.013+2*i,3.127,-.005),(1.993,6.268,.01),TURF)
    shade()
    for i,x in enumerate((.71,2.69,4.76,6.675,7.65)):
        for j in range(2):
            rack(x,1.48+j*1.99,pi/2,1.93,.57,2.067,5+(i%2))
    for x in (1.16,3.08,5.02,6.92):
        rack(x,5.88,0,1.86,.58,1.86,5)
    for x in (8.59,13.433,14.418,17.48):
        for y in (1.596,3.764):
            if x in (13.433,17.48) and y<2:
                continue
            rack(x,y,pi/2,2.08,.61,2.05,4)
    for x in (9.65,12.259,15.028,16.908):
        rack(x,5.83,0,2.494 if x<14 else 1.82,.66,1.92,5)
    box("寄件台/封板",(11.07,.47,.522),(2.34,.065,1.036),IRON)
    box("寄件台/台板",(11.07,.815,1.044),(2.376,.822,.068),ZINC)
    for x in (9.949,12.191):
        box("寄件台/侧板",(x,.846,.51),(.075,.741,1.02),IRON)
    from carriers import sf, jd
    sf()
    jd()
    # Last concrete-floored bay, with a fixed workbench and fire equipment.
    for x in (16.742,17.681):
        for y in (.488,1.308):
            box("末端/台脚",(x,y,.445),(.04,.04,.89),IRON)
    box("末端/工作台",(17.213,.897,.907),(1.04,.926,.048),ENAMEL)
    extinguisher(17.214,.593)
    ladder.build()


def ramp(x,y,length,depth,angle=0):
    with frame(x,y,0,angle):
        a=length*.5
        z=-.004
        mesh("出入/斜坡",[(-a,0,-.131),(a,0,-.131),(a,0,z),(-a,0,z),
              (-a,-depth,-.129),(a,-depth,-.129)],
             [(0,3,2,1),(0,4,3),(1,2,5),(4,5,2,3),(1,5,4,0)],PAVE)
        for i in range(1,10):
            box("出入/防滑槽",(0,-depth*i/10,z-.0125*i),
                (length-.04,.012,.003),"#857F75")


def roadside():
    with frame(1.12,-7.962,0,-.2):
        rod("路牌/灯杆",(0,0,0),(0,0,2.86),.053,ZINC,16)
        rod("路牌/蓝漆",(0,0,1.91),(0,0,2.475),.054,"#2065A7",16)
        box("路牌/边框",(0,-.073,2.529),(1.489,.058,.599),ZINC)
        box("路牌/蓝底",(0,-.109,2.613),(1.47,.023,.409),"#256297")
        text("路牌/中文","华 农 泰 山 一 路",(0,-.125,2.699),.123,CHALK,width=1.272)
        text("路牌/拼音","HUANONG  TAISHAN  1  LU",(0,-.125,2.483),.078,CHALK,width=1.286)
        for s,word in [(-1,"华农泰山二路"),(1,"华农紫荆路")]:
            box("路牌/指示底",(s*.387,-.107,2.322),(.691,.024,.164),CHALK)
            text("路牌/指示",word,(s*.342,-.124,2.337),.057,DARK,width=.41)
            rod("路牌/方向底",(s*.652,-.127,2.321),(s*.652,-.133,2.321),.059,"#376398",20)
            box("路牌/方向",(s*.644,-.135,2.32),(.059,.004,.016),CHALK)
            mesh('路牌/方向',[(s*x,-.14,z) for x,z in ((.66,2.29),(.693,2.32),(.66,2.35))],
                 [(0,1,2)] if s==1 else [(0,2,1)],CHALK)
    ramp(4.00,-.755,1.23,.82)
    ramp(16.51,-.755,1.41,1.01)
    ramp(23.683,-.755,1.02,.86)
    ramp(29.734,2.03,1.82,1.15,-pi/2)
    ramp(29.734,-4.798,1.27,.95,-pi/2)
    ramp(29.734,-9.21,1.68,1.15,-pi/2)
    green=material("草地","#769344",.95,0,.78)
    box("坡地/草地",(9.2,-14.56,-.106),(29,14.7,.212),green)
    for i in range(29):
        box("路边/道牙",(i-4.8,-7.19,-.067),(.993,.14,.14),PLASTER)
    for x in (-5.225,23.624):
        box("路边/侧缘",(x,-14.648,-.067),(.15,14.78,.14),PLASTER)
    # Soft verges and the approach road remain on a separate presentation layer.
    box("路边/水泥路",(12,-8.583,-.232),(66,31.163,.204),PAVE)
    box("路边/林地",(43.7,-3.369,-.212),(11.8,20.7,.184),"#615B3D")
    for i in range(12):
        x=-5+3*i
        box("路边/分缝",(x,-3.955,-.129),( .009,6.292,.003),"#635F55")
    for i in range(31):
        box("路边/排水箅子",(24.784+i*.197,-4.65,-.126),(.195,.316,.007),DARK)
        for j in range(5):
            box("路边/箅子筋",(24.69+i*.197+j*.0394,-4.65,-.116),(.012,.314,.015),IRON)
    for r,h,c in ((.390,-.118,IRON),(.352,-.115,DARK),(.337,-.11,ZINC)):
        rod("路边/窨井盖",(26.31,-3.442,-.13),(26.31,-3.442,h),r,c,48)
    for j in range(13):
        dy=(j-6)*.046
        box("路边/井盖纹",(26.31,-3.442+dy,-.104),(1.96*(.105-dy*dy)**.5,.009,.012),IRON)
    mesh("坡地/林下",[(-23,7,-.12),(53,7,-.12),(53,29,7.58),(-23,29,7.58)],[(0,1,2,3)],"#4E5F38")


def build():
    with area("04 蓝篷与寄件台"), frame(31,6,0,-pi/2):
        service()
    with area("05 街道参照"):
        roadside()

# SPDX-License-Identifier: GPL-3.0-only
"""华农泰山区快递服务中心，主厅。左前角墙线为局部原点。"""
from math import pi, sin, cos, tau
from kit import ring, area, box, frame, light, material, mesh, rod, text
from lockers import bank
from stock import rack

ZINC = material("檐口铝合金", "#9CA6A7", .36, .68, .28)
IRON = material("立柱热镀锌", "#555E61", .46, .54, .32)
ENAMEL = material("烤白压型板", "#E0E0D9", .42, .32, .14)
PLASTER = material("夹芯板", "#C5C5BB", .67, .12, .4)
WALK = material("原浆抹平水泥", "#A39D93", .88, 0, .59)
CHALK = "#FAF9F1"
DARK = "#29343B"
SIGN = material("红底固定门楣", "#C4453B", .54, .09, .16)
LED = material("乳白灯罩", "#FFF4DE", .26, 0, 0, 6.5)
BLACK = "#171F26"
BLUE = "#1C5697"


def bulb(x,y,z,drop=.22,watts=40):
    rod("吊灯/灯线",(x,y,z),(x,y,z-drop),.006,DARK)
    rod("吊灯/插座",(x,y,z-drop),(x,y,z-drop-.06),.028,"#B64633",12)
    rod("吊灯/灯泡",(x,y,z-drop-.06),(x,y,z-drop-.16),.055,LED,16)
    light((x,y,z-drop-.23),watts)


def fan(x,y,z):
    rod("风扇/吊轴",(x,y,z+.22),(x,y,z),.018,CHALK)
    for i, (r,h) in enumerate(((.076,.05),(.129,.032),(.114,.03),(.085,.03))):
        rod("风扇/电机",(x,y,z),(x,y,z-h),r,ENAMEL if i!=2 else IRON,24)
        z-=h
    for i in range(3):
        with frame(x,y,z+.055, i*tau/3+x):
            box("风扇/轴套",(.118,0,0),(.15,.06,.02),IRON)
            mesh("风扇/叶片",[(u,v,.145*v+.014*u+t) for t in [0,.008]
                 for u,v in [(.15,-.044),(.568,-.068),(.607,-.04),(.607,.053),(.15,.047)]],
                 [(4,3,2,1,0),(5,6,7,8,9)]+[(j,(j+1)%5,5+(j+1)%5,5+j) for j in range(5)],"#D5D1BB")


def extinguisher(x,y):
    red=material("消防红釉", "#CB2923", .32,.16,.15)
    for lo,hi,r,c in [(0,.033,.083,DARK),(.033,.427,.079,red),(.427,.45,.067,red),
                      (.45,.471,.046,red),(.471,.52,.025,ZINC),(.21,.223,.08,"#EBCA5E")]:
        rod("消防/钢瓶",(x,y,lo),(x,y,hi),r,c,20)
    rod("消防/手柄",(x-.03,y,.519),(x+.118,y,.515),.012,red)
    rod("消防/提把",(x,y,.514),(x+.114,y,.552),.01,red)
    rod("消防/软管",(x-.024,y,.51),(x-.094,y,.45),.009,BLACK)
    rod("消防/软管",(x-.094,y,.45),(x-.068,y-.073,.15),.01,BLACK)


def entrance_sign():
    import brand
    for i in range(4):
        with frame(.07+i*7.2,-.095,2.884,0):
            box("门头/封边",(3.60,0,0),(7.198,.126,.58),ZINC)
            box("门头/红底",(3.60,-.068,0),(7.187,.015,.536),SIGN)
            box("门头/白底",(3.09,-.078,0),(2.396,.010,.535),CHALK)
            brand.crest(.946,-.082,0,1.55,CHALK)
            with frame(2.29,-.092,0):
                ring("门头/校园通环",(0,0,0),.19,.019,BLUE,0,pi,64)
                ring("门头/校园通环",(0,0,0),.19,.019,SIGN,pi,pi,64)
                box("门头/校园通标",(0,0,-.033),(.052,.022,.186),BLUE)
                box("门头/校园通标",(0,0,.062),(.225,.022,.046),BLUE)
                rod("门头/校园通标",(0,0,.119),(0,-.02,.119),.028,SIGN,18)
            text("门头/校园通","校 园 通",(3.375,-.09,0),.348,"#212633",width=1.375)
            text("门头/站名","泰山区快递服务中心",(5.58,-.083,-.055),.174,CHALK,width=2.15)
            for j in range(3):
                rod("门头/斜线",(6.78+j*.096,-.084,-.131),(6.84+j*.096,-.084,.117),.014,CHALK)
    # Camera below the left end of the eave, mounted on the column.
    rod("监控/支臂",(.14,.02,2.56),(.14,-.39,2.56),.027,ZINC)
    rod("监控/外壳",(.14,-.36,2.63),(.28,-.47,2.49),.069,ENAMEL,16)
    rod("监控/镜头",(.28,-.47,2.49),(.29,-.479,2.48),.056,BLACK,16)


def shell():
    box("地坪/基座",(14.5,2.82,-.105),(29.22,6.96,.18),WALK)
    for i in range(10):
        box("地坪/分缝",(1.45+2.9*i,2.835,-.011),(2.897,6.87,.022),WALK)
    for i in range(29):
        box("地坪/路缘",(i+.5,-.68,-.084),(.996,.15,.158),ZINC if i==0 else PLASTER)
    # The side and back walls are folded sheets with rebated vertical joints.
    for i in range(29):
        box("后墙/夹芯板",(i+.5,6.16,1.46),(.998,.086,2.92),PLASTER)
        box("后墙/压边",(i+.01,6.115,1.46),(.02,.022,2.92),ENAMEL)
    for x in (.04,28.96):
        for i in range(6):
            box("山墙/压板",(x,.53+i*1.016,1.47),(.081,1.014,2.94),PLASTER)
            box("山墙/接缝",(x,.022+i*1.016,1.47),(.107,.022,2.94),ZINC)
        for i in range(28):
            y=i*.214+.12
            top=3.23-y*.041
            box("山墙/封口",(x,y,(2.94+top)/2),(.08,.214,top-2.94),PLASTER)
    for j in range(5):
        x=.098+7.2*j
        for y in (.04,6.045):
            box("柱/钢管",(x,y,1.55-y*.02),(.09,.103,3.10-y*.04),IRON)
            box("柱/底板",(x,y,.009),(.18,.20,.018),IRON)
            for s in (-1,1):
                for t in (-1,1):
                    a,b=x+.07*s,y+.077*t
                    rod("柱/地脚螺栓",(a,b,.016),(a,b,.039),.012,ZINC,6)
    for i in range(11):
        x=.095+i*2.88
        rod("屋架/斜梁",(x,-.89,3.18),(x,6.43,2.88),.074,ZINC,4)
        if i%2==0:
            rod("屋架/拉杆",(x,.04,2.54),(x,.77,3.11),.027,IRON)
    for i in range(10):
        y=-.88+i*.808
        box("屋架/檩条",(14.46,y,3.214-y*.041),(29.62,.061,.064),ENAMEL)
    for i in range(35):
        y=-.99+i*.219
        z=3.266-y*.041
        box("顶棚/屋面",(14.46,y,z),(29.68,.219,.046),PLASTER)
        box("顶棚/压筋",(14.46,y-.105,z+.02),(29.68,.042,.053),ZINC)
    for x in (-.38,29.3):
        rod("顶棚/包边",(x,-1.115,3.305),(x,6.56,2.99),.064,ENAMEL,4)
    for z,h,c in [(3.31,.105,ENAMEL),(3.25,.023,ZINC)]:
        box("檐口/槽边",(14.46,-1.109,z),(29.72,.074,h),c)
    box("檐口/过梁",(14.46,.018,2.607),(28.85,.16,.089),IRON)
    for i in range(9):
        x=1.55+3.18*i
        fan(x,4.51,2.82)
        fan(x,1.61,2.91)
        for y in (1.64,4.52):
            bulb(x+1.24,y,3.19-y*.041,.23,30)
        for y in (-.59,3.54,5.41):
            z=3.13-y*.041
            box("灯管/基座",(x,y,z),(1.18,.063,.048),ZINC)
            rod("灯管/灯管",(x-.54,y,z-.033),(x+.54,y,z-.033),.016,LED)
    for y in (1.64,4.52):
        rod("明线/线槽",(.062,y,3.16-y*.041),(28.94,y,3.16-y*.041),.013,ENAMEL)
    entrance_sign()


def kiosk(x,y):
    # Free-standing reader and scanning ledge. No printed codes or slips.
    with frame(x,y,0):
        box("取件机/背板",(0,.198,1.026),(.63,.1,2.05),ENAMEL)
        box("取件机/机身",(0,.055,1.39),(.37,.24,1.17),PLASTER)
        box("取件机/黑玻璃",(0,-.078,1.477),(.309,.029,.704),BLACK)
        screen=material("屏幕蓝光","#689DC4",.24,.23,0,.4)
        box("取件机/屏幕",(0,-.095,1.465),(.266,.008,.414),screen)
        for i in range(4):
            box("取件机/屏显",(0,-.101,1.58-.054*i),(.216,.005,.025),BLUE if i==0 else "#BDDAE3")
        rod("取件机/镜头",(0,-.091,1.763),(0,-.109,1.763),.023,IRON,16)
        box("取件机/读码窗",(0,-.074,.997),(.24,.035,.069),DARK)
        box("取件机/檐帽",(0,-.106,1.961),(.422,.466,.067),IRON)
        for u in (-.279,.279):
            for v in (-.427,.18):
                rod("取件机/钢脚",(u,v,.003),(u,v,.798),.018,ZINC)
        box("取件机/台板",(0,-.123,.79),(.61,.681,.047),ZINC)
        box("取件机/台垫",(0,-.123,.818),(.566,.637,.01),DARK)
        box("取件机/台板",(0,-.123,.195),(.602,.651,.032),ZINC)


def fitout():
    with area("02 自提长廊"):
        bank(6,5.794,8.25,number='7')
        bank(14.09,5.794,7.89,seed=6)
        bank(23.204,5.794,10.29,kind='yellow',seed=18)
        bank(11.22,3.207,9.28,pi,seed=19)
        bank(26.80,3.207,3.01,pi,seed=2)
        for j in range(4):
            rack(17.98+j*1.554,3.196,pi,1.52,.58,2.18,5,'gray')
        for j in range(3):
            x=7.66+j*5.47
            # Keep the centre crossing clear between the front and rear aisles.
            for i in range(2 if j==1 else 3):
                rack(x+i*1.55,2.615,0,1.523,.525,2.06,4,'gray')
    with area("03 大件区与出库"):
        rack(.52,1.62,pi/2,2.55,.69,2.21,4)
        for x in (2.282,2.948,4.96):
            rack(x,1.605,pi/2,2.46,.616,2.14,5 if x>4 else 4)
        rack(.908,5.77,0,1.68,.57,2.147,5)
        rack(5.958,3.139,0,1.14,.612,2.109,4,'gray')
        for y in (2.992,3.2):
            extinguisher(5.179,y)
        # Avoid crowding the gap from the street through to the back corridor.
        kiosk(6.841,.39)
        for start,w in ((7.43,8.07),(17.68,5.39)):
            n=round(w/.47)
            box("临街柜/柜体",(start+w/2,.452,1.057),(w,.587,2.114),PLASTER)
            for j in range(n):
                u=start+w*(j+.5)/n
                box("临街柜/背板",(u,.143,1.068),(w/n-.012,.032,2.077),"#A9C2D1")
                box("临街柜/顶部",(u,.122,1.967),(w/n-.013,.014,.274),SIGN)
                box("临街柜/脚线",(u,.12,.138),(w/n-.013,.018,.187),BLUE)
                box("临街柜/分框",(u-w/n*.5,.115,1.064),(.014,.043,2.096),ENAMEL)
        for i in range(3):
            rack(25.091+1.48*i,2.578,0,1.436,.538,2.01,6)
        rack(28.46,1.09,pi/2,1.759,.56,2.12,5)
        for i in range(2):
            rack(27.85-i*.68,1.052,pi/2,1.68,.609,2.13,5)
        box("服务台/台面",(25.37,.49,.915),(1.93,.805,.057),PLASTER)
        box("服务台/封板",(25.37,.185,.478),(1.89,.055,.86),"#B4AA91")
        for x in (24.492,26.244):
            box("服务台/侧板",(x,.506,.446),(.077,.708,.89),ENAMEL)
        box("服务台/底板",(25.37,.5,.093),(1.7,.658,.07),ENAMEL)


def build():
    with area("01 校园通主厅"):
        shell()
    fitout()

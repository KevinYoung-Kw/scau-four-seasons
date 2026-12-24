# SPDX-License-Identifier: GPL-3.0-only
"""实拍 01:33 立柱挂牌、01:42 林下红牌。标识权利分别归原权利人。"""
from math import cos, sin, pi, tau
from kit import ring, box, frame, mesh, rod, text, material
from hall import CHALK, IRON, ZINC


def sf():
    with frame(12.311,-.136,2.17):
        brown=material("顺丰深褐底","#3F3435",.61,0,.12)
        for z in (-.202,.202):
            box("顺丰/固定夹",(-.28,.071,z),(.59,.044,.042),IRON)
            rod("顺丰/抱箍",(-.311,.136,z-.021),(-.311,.136,z+.021),.049,ZINC,16)
        box("顺丰/牌座",(0,0,0),(1.46,.033,.74),brown)
        ring("顺丰/标圈",(-.529,-.022,.081),.107,.0115,CHALK)
        text("顺丰/字","SF",(-.529,-.021,.076),.109,CHALK,width=.159)
        text("顺丰/字","EXPRESS",(-.527,-.021,-.091),.064,CHALK,width=.317)
        text("顺丰/字","顺 丰 速 运",(-.527,-.021,-.177),.052,CHALK,width=.311)
        box("顺丰/分隔",(-.329,-.023,.004),(.009,.009,.399),CHALK)
        text("顺丰/字","华南农业大学",(.05,-.021,.105),.089,CHALK,width=.573)
        text("顺丰/字","顺 丰 授 权 合 作 点",(.178,-.021,-.098),.091,CHALK,width=.892)


def jd():
    # Local X follows the tent front. The small verge lies past the concrete.
    box("京东/树池",(20.012,2.56,-.081),(3.81,6.60,.096),"#644C36")
    box("京东/收边",(20.019,-.76,-.068),(3.80,.05,.12),"#857C69")
    red=material("京东快递红","#D3293D",.43,.02,.19)
    with frame(19.623,.184,.2865,.09):
        box("京东/红牌",(0,0,0),(1.98,.036,.639),red)
        for x in (-.773,.774):
            box("京东/背衬",(x,.038,-.01),(.033,.046,.626),ZINC)
        text("京东/快递","京东快递",(.303,-.022,-.056),.149,CHALK,width=.711)
        text("京东/英文","Express",(.106,-.022,.118),.071,CHALK,width=.316)
        # White JDL monogram follows the squared dot and connected D and L.
        def bar(x,z,w,h):
            box("京东/JDL",(x,-.023,z),(w,.005,h),CHALK)
        bar(-.573,.118,.061,.064)
        bar(-.573,-.014,.061,.158)
        bar(-.473,.105,.123,.063)
        bar(-.483,-.047,.063,.155)
        bar(-.453,-.114,.119,.064)
        bar(-.253,-.004,.063,.28)
        bar(-.197,-.113,.10,.062)
        def arc(cx,cz,r,angle,total):
            verts=[]
            for k in range(25):
                theta=angle+total*k/24
                for radius in (r-.031,r+.031):
                    verts.append((cx+radius*cos(theta),-.027,cz+radius*sin(theta)))
            mesh("京东/JDL",verts,[(i,i+1,i+3,i+2) for i in range(0,48,2)],CHALK)
        arc(-.414,-.0045,.1095,-pi/2,pi)
        arc(-.648,-.093,.075,-pi/2,pi/2)

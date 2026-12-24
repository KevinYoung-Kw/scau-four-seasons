# SPDX-License-Identifier: GPL-3.0-only
"""主棚吊轴、灯座和檐口构造。"""
from math import cos, sin, tau
from kit import box, rod
from hall import ZINC, IRON, ENAMEL, DARK


def detail():
    for i in range(9):
        x=1.55+3.18*i
        for y,h in ((1.61,2.91),(4.51,2.82)):
            top=3.245-y*.041
            rod('吊轴/上座',(x,y,h+.192),(x,y,top),.038,ZINC,16)
            rod('吊轴/法兰',(x,y,top-.052),(x,y,top-.035),.088,ENAMEL,24)
            for j in range(12):
                a=tau*j/12
                u,v=x+.115*cos(a),y+.115*sin(a)
                rod("电机/槽",(u,v,h-.091),(u,v,h-.084),.006,DARK)
            # A short flex lead between the junction block and the downrod.
            rod('电机/走线',(x-.105,y,top-.045),(x-.08,y,h+.149),.006,DARK)
            rod('电机/走线',(x-.08,y,h+.149),(x,y,h+.135),.006,DARK)
            box('电机/接线盒',(x-.126,y,top-.025),(.09,.091,.053),ENAMEL)
        for y in (-.59,3.54,5.41):
            z=3.13-y*.041
            for s in (-1,1):
                box('灯座/卡扣',(x+.554*s,y,z-.03),(.03,.05,.061),ENAMEL)
                u=x+.457*s
                rod('灯座/吊栓',(u,y,z+.02),(u,y,z+.121),.008,ZINC)
                box('灯座/端片',(u,y,z+.101),(.069,.058,.019),IRON)
    for j in range(11):
        x=.095+j*2.88
        for z in (3.277,3.345):
            rod('挑檐/固定螺钉',(x,-1.142,z),(x,-1.16,z),.008,IRON,6)
        box('挑檐/接缝',(x,-1.146,3.31),(.009,.004,.099),ZINC)
        for y in (.039,6.05):
            z=3.164-y*.041
            box('屋架/垫片',(x,y,z-.064),(.19,.135,.012),ZINC)
            for sign in (-1,1):
                rod('屋架/螺帽',(x+sign*.078,y,z-.071),(x+sign*.078,y,z-.089),.013,IRON,6)
    for j in range(4):
        start=j*7.2+.07
        for i in range(10):
            x=start+.12+i*.774
            for z in (2.649,3.116):
                rod('门楣/铆点',(x,-.084,z),(x,-.092,z),.0056,ZINC,10)

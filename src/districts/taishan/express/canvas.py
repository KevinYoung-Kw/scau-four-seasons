# SPDX-License-Identifier: GPL-3.0-only
"""泰山侧棚。帘的受力、折边、孔圈和系绳共用一张米制放样图。"""
from math import cos, sin, atan2, exp, pi, tau, hypot, ceil, floor
from random import Random

from kit import frame, mesh, ring, rod, material
from hall import ZINC, IRON

OCEAN = material('篷布/蓝面', '#155CA5', .37)
SKIRT = material('篷布/橙裙', '#D74B25', .38)
CLEAR = material('篷布/灰面', '#B8B9AD', .54)
SHADE = material('篷布/遮光网', '#242A30', .75)
EDGE = material('压边/蓝', '#155395', .34)
TRIM = material('压边/橙', '#C34824', .36)
ROPE = material('扎绳/旧尼龙', '#D6D1BF', .66, 0, .26)
BRASS = material('篷布扣眼', '#A89D7B', .36, .74, .19)
UV = {}


def surface(name, v, f, mat, uv):
    """展开尺寸按米记录。布料变形后纹理仍紧贴原来的经纬方向。"""
    mesh(name, v, f, mat, True)
    assert len(v) == len(uv)
    UV.setdefault(name, []).extend(uv)


def roof(x, y0, y1, h0, h1):
    v, f, uv = [], [], []
    nx, ny = 20, 24
    for j in range(ny+1):
        t = j/ny
        y = y0 + t*(y1-y0)
        for k in range(nx+1):
            q = k/nx
            sag = sin(pi*q)*(.065 + .019*sin(2.1*y+x) + .008*sin(10*q+7*t+x))
            ripple = .011*sin(31*q+3*sin(4*t)+x)*sin(pi*q)*(.25+.75*abs(2*t-1)**3)
            v.append((x+2*q, y, h0+t*(h1-h0)-sag+ripple))
            uv.append((x+2*q, y))
            if j*k:
                a = len(v)-1
                f.append((a-nx-2,a-nx-1,a,a-1))
    surface('蓝篷/遮阳布', v, f, SHADE, uv)


def _line(name, points, radius, mat, n=7):
    length = 0.
    for a, b in zip(points, points[1:]):
        rod(name, a, b, radius, mat, n)
        # 热合筋与压边共用带法线纹理的材料。按实际弧长展开圆杆两圈，
        # 避免导出到网页后整个杆件都取纹理原点的一个像素。
        if name == '蓝篷/热合筋':
            end = length + hypot(*(right-left for left, right in zip(a, b)))
            UV.setdefault(name, []).extend((s, tau*radius*j/n) for s in (length, end) for j in range(n))
            length = end


def _axis(values, step):
    marks = sorted(set(values))
    axis = [marks[0]]
    for a,b in zip(marks,marks[1:]):
        count = ceil((b-a)/step)
        axis.extend(a+(b-a)*j/count for j in range(1,count))
        axis.append(b)
    return axis


EYES = (.135,.599,1.136,1.656,2.189,2.694)
TOP = 2.797


def _panel(width, phase, front, hem, grey, depth):
    # 帘面离钢管约 36 mm。沿布边每个连接点拉紧，其间下垂。
    left = .041 if front else .01
    w = width-2*left
    def drape(u, z, layer=0):
        t, h = u/w, z/TOP
        mid = sin(pi*t)
        distance = min(u, w-u)
        edge = min(1.,distance/.067)
        reach = .22+.78*edge
        f = phase+sin(.9*z+.73*u+phase)
        # 竖向折线是原先收纳的折痕。高度方向的余量在底部聚集。
        v = u+.025*sin(z*2+phase+u*3)+.013*z
        large = .013*sin(11*v+f)+.011*sin(18*v+f*.6)+.006*sin(32*v-2.5*z+phase)
        ridge = .018*exp(-11*(1-cos(15.5*v+.8*sin(1.6*z+phase))))
        diagonal = .008*sin(22*z-16*u+f)*exp(-1.9*z)
        dr = (.022+(.017 if front else 0))*sin(pi*t)*sin(pi*h)
        # 从系孔向内放射的两道拉力棱，根部陡，远端逐渐展开。
        d = z-min(EYES,key=lambda e:abs(e-z))
        tension = 0.
        if distance < .58:
            for k in (-.66,.44):
                a = (d-k*distance)/(.016+.107*distance)
                tension += .023*(1-2*a*a)*exp(-a*a-5.4*distance)
        # 横向折印有底部回卷，非金属板。外层蓝边覆盖橙色衬布。
        p = (z+.009*sin(8*u+phase)+.012*u+.08*phase) % .462
        crease = .004*exp(-((p-.229)/.016)**2)
        # 尖锐的斜向记忆折线。靠下摆处积着更松、方向交错的褶。
        k = z+.61*u+.102*sin(4*u+phase+z)+phase
        cross = .008*exp(-((k%.53-.24)/.022)**2)*(.6+.4*cos(8*z+phase))
        a = z-.67*u+.11*cos(3.45*u-1.8*z+phase)
        cross -= .013*exp(-((a%.67-.29)/.027)**2)*(.6+.4*sin(5*u+phase))
        y = -.041 + mid*cross + reach*(large+ridge+diagonal-crease) - dr + edge*tension
        if layer < 0:
            y += .014 + .01*mid*sin(6*u-4*z)
        if layer > 0:
            y -= .026*exp(-max(0,z-.41)*8)
        hem_z = -.034*mid + .011*sin(6*u+phase)
        zz = z - .017*mid*(.25+.75*h) + .012*sin(11*u+phase)*exp(-4*z)
        if hem:
            zz += hem_z*exp(-((z-.36)/.32)**2)
        if z<.085:
            zz += .014*exp(-21*z)
        xx = left+u+.0045*(1-2*t)*(1-cos(12.2*d))*exp(-3*distance)
        if depth is not None:
            # 灰帘和侧隔帘的上缘挂在坡顶下的管架上。
            zz += h*max(0.,.400-.127*abs(depth+u-3.25))
        return xx,y,zz

    def sheet(low, high, mat, layer):
        # 保留焊边和孔口处的精密网格，大面按观察距离分级。
        xs = [0.,.037,w-.037,w]
        zs = [low,low+.028,high-.03,high]
        holes = {}
        if front:
            for side in (.020,w-.020):
                for z in EYES:
                    if low < z < high:
                        xs.extend([side-.007,side+.007])
                        zs.extend([z-.007,z+.007])
                        holes[side-.007,z-.007] = side,z
        xs = _axis(xs,.010 if front else .048)
        zs = _axis(zs,.013 if front else .065)
        # 眼扣的内孔直接留空。翻边焊带与面层共边，不叠放共面多边形。
        pts, uv, f, weld = [],[],[],[]
        nx = len(xs)
        for j,z in enumerate(zs):
            for i,u in enumerate(xs):
                x,y,h = drape(u,z,layer)
                rim = min(u,w-u,z-low,high-z)
                pts.append((x,y-.0019*exp(-rim/.008),h))
                uv.append((u+.071*phase,z-.123*phase))
                if i*j:
                    if (xs[i-1],zs[j-1]) in holes:
                        continue
                    a = j*nx+i
                    edge = (u<=.037 or xs[i-1]>=w-.037 or z<=low+.028 or zs[j-1]>=high-.03)
                    (weld if edge else f).append((a-nx-1,a-nx,a,a-1))
        name = '蓝篷/编织围布'
        # 所有面共用顶点，按区域分配布面和压边材质。
        from kit import parts, zone
        surface(name,pts,f+weld,mat,uv)
        _,_,indices,colors,_ = parts[zone,name]
        border = TRIM if mat == SKIRT else (CLEAR if grey else EDGE)
        indices[-len(weld):] = [colors.setdefault(border,len(colors))]*len(weld)
        if not front:
            return
        # 卷边里的窄绳和高频焊线，沿同一条悬垂曲线走。
        for z in [low,low+.025,high-.023]:
            path = []
            for u in xs:
                x,y,h = drape(u,z,layer)
                path.append((x,y-.002,h))
            _line('蓝篷/热合筋',path,.003 if z==low else .0014,border)
        for (u,z) in holes.values():
            x,y,h = drape(u,z,layer)
            ring('蓝篷/金属孔圈',(x,y-.001,h),.0102,.00395,BRASS,n=20)
            sign = -1 if u<w/2 else 1
            end = 0. if sign<0 else width
            # 绳从孔中穿过，绕钢管一周后在门面内侧打结。
            path = [(x,y+.014,h+.003),(x,y-.011,h),(end,y-.013,h-.007)]
            for k in range(10):
                a = -pi/2+sign*(pi+.85)*k/9
                path.append((end+.040*cos(a),.040*sin(a),h-.007+.012*k/9))
            path.extend([(x,y+.014,h+.003),(x+sign*.014,y+.021,h-.03)])
            _line('蓝篷/穿孔绑绳',path,.0026,ROPE)
    if hem:
        sheet(0.,.465,SKIRT,-1)
        sheet(.374,TOP,OCEAN,1)
    else:
        sheet(0.,TOP,CLEAR if grey else OCEAN,0)


def curtain(x,y,w,angle=0,front=False,hem=False,grey=False):
    spans = 1 if front else max(1,round(w/2.05))
    with frame(x,y,.006,angle):
        for i in range(spans):
            phase = .83*x+.36*y+1.736*i
            with frame(i*w/spans,0,0):
                _panel(w/spans,phase,front,hem,grey,y+i*w/spans if angle else None)
        for i in range(spans+1):
            u = w*i/spans
            if front and round(x+u,3) in (0.,8.,14.):
                continue
            # 侧帘末端共用后排的横梁。立管收在梁下，避免截穿下垂的遮阳网。
            if angle and i==spans:
                continue
            if angle:
                top = 2.795+max(0.,.375-.127*abs(y+u-3.25))
                offset = 0.
            elif front:
                top,offset = 2.822,0.
            else:
                top,offset = 2.816,.069
            rod('蓝篷/脚管',(u,offset,-.014),(u,offset,top),.026,ZINC,16)
        if front:
            rod('蓝篷/横管',(0,0,2.824),(w,0,2.824),.022,ZINC,14)
            for k in range(ceil(w/.41)):
                u = w*(k+.5)/ceil(w/.41)
                _line('蓝篷/吊环',[(u,-.055,2.738),(u,-.042,2.85),(u,.024,2.85),
                                  (u,.027,2.786),(u,-.025,2.74)],.003,ROPE)

def pavement(pave):
    """01:41 树干穿过水泥路肩，周围留出不规则土坑。按四个角分割外轮廓。"""
    cx, cy = 14.13,-.50
    rand = Random(165).uniform
    x0,x1,y0,y1 = -.10,18.10,-1.2665,6.4525
    angles = sorted([tau*i/52 for i in range(52)]+
                    [atan2(y-cy,x-cx)%tau for x in (x0,x1) for y in (y0,y1)])
    v,f,bed = [],[],[(cx,cy,-.027)]
    for a in angles:
        dx,dy = cos(a),sin(a)
        radius = rand(.286,.353)
        # 与一组边平行时只取另一组边的交点。零分量不能代成正数，
        # 否则沿 +X 的射线会把负向交点放大到 10^15 米。
        end = min((bound-origin)/delta
                  for origin, delta, bound in ((cx, dx, x1 if dx>0 else x0),
                                                (cy, dy, y1 if dy>0 else y0))
                  if abs(delta)>1e-12)
        assert radius < end < 20, (a, end)
        for r,z in [(radius,-.158),(radius,-.01),(end,-.01),(end,-.158)]:
            v.append((cx+dx*r,cy+dy*r,z))
        bed.append((cx+dx*radius*1.06,cy+dy*radius*1.06,rand(-.029,-.018)))
    # z 平面上表面的法向朝上。
    for i in range(len(angles)):
        a,b = 4*i,4*((i+1)%len(angles))
        for j in range(4):
            k = (j+1)%4
            f.append((a+j,a+k,b+k,b+j))
    mesh('侧棚/水泥地',v,f,pave)
    mesh('侧棚/树穴土层',bed,[(0,i+1,1+(i+1)%len(angles)) for i in range(len(angles))],
         material('树穴土','#63513B',.94,0,.72))
    for j in range(85):
        a,r = rand(0,tau),rand(.212,.34)
        x,y = cx+cos(a)*r,cy+sin(a)*r
        size = rand(.007,.026)
        rod('侧棚/树穴碎石',(x,y,-.031),(x+.003,y+.004,rand(-.021,-.006)),
            size,('#897963','#706552','#A59680','#564836')[j%4],5)

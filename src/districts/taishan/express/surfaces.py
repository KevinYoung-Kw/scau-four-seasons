# SPDX-License-Identifier: GPL-3.0-only
"""本地生成可平铺的 PE 篷布压纹。Blender 与 GLB 共用法线与粗糙度。"""
from pathlib import Path
from tempfile import TemporaryDirectory
from math import sin,cos,tau
import struct
import zlib
import bpy
import numpy as np

import canvas

TILE = .768
TEX = {}


def _pack(name, array, srgb=False):
    """按原始字节打包非色彩数据，避免不同主机的显示变换影响法线。"""
    def chunk(kind, data):
        return (struct.pack('>I',len(data))+kind+data+
                struct.pack('>I',zlib.crc32(kind+data)))
    array = np.uint8(np.clip(array*255+.5,0,255))
    h,w = array.shape[:2]
    buf = b''.join(b'\x00'+row.tobytes() for row in array[::-1])
    raw = (b'\x89PNG\r\n\x1a\n'+
           chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+
           chunk(b'IDAT',zlib.compress(buf,4))+chunk(b'IEND',b''))
    with TemporaryDirectory() as folder:
        p = Path(folder)/name
        p.write_bytes(raw)
        image = bpy.data.images.load(str(p))
        image.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
        image.pack()
        image.filepath_raw = '//'+name
    return image


def _weave():
    # 2 mm 宽扁丝，上下交错。热压后的包膜保留织纹和不规则的折白。
    n = 1536
    rand = np.random.default_rng(5604)
    y,x = np.indices((n,n),np.float32)
    def field(k):
        data = rand.normal(0,1,(k,k)).astype(np.float32)
        p = np.arange(n,dtype=np.float32)*k/n
        i = p.astype(np.int32)
        a = np.float32(p-i)
        a = a*a*(3-2*a)
        b = data[:,i]*(1-a)+data[:,(i+1)%k]*a
        return b[i]*(1-a[:,None])+b[(i+1)%k]*a[:,None]
    s = (x+.24*field(28))*(tau/8)
    t = (y+.24*field(28))*(tau/8)
    warp = np.sin(s)*np.sin(t)
    plain = (.5+.5*warp)*np.sin(s)**2 + (.5-.5*warp)*np.sin(t)**2
    height = .000052*plain + .000017*warp
    height += .000006*field(514)+.000033*field(155)+.00022*field(48)+.00069*field(15)
    # 薄膜反复折叠后的长短纹路，折线中段较深，两端消退。
    u = rand.uniform
    for j in range(680):
        length = int(u(34,227) if j<100 else u(11,71))
        width = u(2,9) if j<100 else u(1.7,4)
        a = u(-1.55,1.55) if j%3 else u(-.14,.14)+j%2*tau/4
        sy,sx = np.mgrid[-length:length,-length:length].astype(np.float32)
        axis = (sx*cos(a)+sy*sin(a))/length
        cross = (sy*cos(a)-sx*sin(a))/width
        d = cross+u(-1.6,1.6)*axis**2+.26*np.sin(8*axis)
        delta = (.000119*width*rand.choice([-1,1])*(1-d*d)*np.exp(-.66*d*d)*
                 np.maximum(0,1-axis**2)**2)
        i,k = rand.integers(0,n,2)
        height[np.ix_((np.arange(-length,length)+i)%n,
                      (np.arange(-length,length)+k)%n)] += delta
    def slope(axis):
        return (np.roll(height,1,axis)-np.roll(height,-1,axis))*(.5*n/TILE)
    dx,dy = slope(1),slope(0)
    mag = 1/np.sqrt(1+dx*dx+dy*dy)
    normal = np.stack((dx*mag,dy*mag,mag),axis=2)
    tex = .331+.023*field(6)+.017*field(55)+.02*field(176)+.044*(.5-plain)
    rough = np.clip(tex-.069*(1-mag),.208,.52)
    TEX['n'] = _pack('TS-sheet-N.png',normal*.5+.5)
    TEX['r'] = _pack('TS-sheet-ORM.png',np.stack((np.ones_like(rough),rough,np.zeros_like(rough)),axis=2))


def unwrap(data,name):
    uv = np.array(canvas.UV[name],dtype=np.float32)/TILE
    assert len(uv)==len(data.vertices)
    indices = np.empty(len(data.loops),dtype=np.int32)
    data.loops.foreach_get('vertex_index',indices)
    data.uv_layers.new(name='Canvas').data.foreach_set('uv',uv[indices].ravel())


def fabric(m,key):
    if not TEX:
        _weave()
    n,link = m.node_tree.nodes,m.node_tree.links.new
    p = n.get('Principled BSDF')
    uv = n.new('ShaderNodeTexCoord')
    uv.location = (-1060,0)
    def sample(tex,y):
        image = n.new('ShaderNodeTexImage')
        image.image = TEX[tex]
        image.location = (-815,y)
        link(uv.outputs['UV'],image.inputs[0])
        return image.outputs['Color']
    nm = n.new('ShaderNodeNormalMap')
    nm.location = (-407,-241)
    nm.inputs['Strength'].default_value = .53 if key in (canvas.SHADE,canvas.CLEAR) else 1.08
    link(sample('n',-216),nm.inputs['Color'])
    link(nm.outputs[0],p.inputs['Normal'])
    if key in (canvas.SHADE,canvas.CLEAR):
        p.inputs['Sheen Weight'].default_value = .18
    else:
        sep = n.new('ShaderNodeSeparateColor')
        sep.location = (-405,242)
        link(sample('r',245),sep.inputs['Color'])
        link(sep.outputs[1],p.inputs['Roughness'])
        p.inputs['Coat Weight'].default_value = .18
        p.inputs['Coat Roughness'].default_value = .26
        link(nm.outputs[0],p.inputs['Coat Normal'])


def wood(m,key):
    """沿立柱斜率或横档长边拉伸的双尺度纤维。"""
    n,link = m.node_tree.nodes,m.node_tree.links.new
    p = n.get('Principled BSDF')
    coord = n.new('ShaderNodeTexCoord')
    coord.location = (-1380,0)
    orient = n.new('ShaderNodeMapping')
    orient.location = (-1170,0)
    if key=='木梯纵木':
        orient.inputs['Rotation'].default_value[1] = -.073
        orient.inputs['Scale'].default_value = (1,1,.049)
    else:
        orient.inputs['Scale'].default_value = (1,.053,1)
    link(coord.outputs['Object'],orient.inputs[0])
    for i,sc in enumerate([64,413]):
        noise = n.new('ShaderNodeTexNoise')
        noise.location = (-894,228-482*i)
        noise.inputs['Scale'].default_value = sc
        noise.inputs['Detail'].default_value = 3.8
        noise.inputs['Distortion'].default_value = .21
        link(orient.outputs[0],noise.inputs['Vector'])
        if not i:
            ramp = n.new('ShaderNodeValToRGB')
            ramp.location = (-578,245)
            for el,x,v in zip(ramp.color_ramp.elements,[.33,.648],[.52,1.19]):
                el.position = x
                el.color = tuple(min(1,c*v) for c in m.diffuse_color[:3])+(1,)
            link(noise.outputs[0],ramp.inputs[0])
            link(ramp.outputs[0],p.inputs['Base Color'])
        else:
            bump = n.new('ShaderNodeBump')
            bump.location = (-430,-185)
            bump.inputs['Distance'].default_value = .00052
            bump.inputs['Strength'].default_value = .37
            link(noise.outputs[0],bump.inputs['Height'])
            link(bump.outputs[0],p.inputs['Normal'])


def _scales():
    """按周向和高度生成细碎纵裂，周期接缝跨过树干背面。"""
    n = 1024
    rng = np.random.default_rng(450)
    v,u = np.indices((n,n),np.float32)/n
    def noise(nx,ny):
        r = rng.normal(0,1,(ny,nx)).astype(np.float32)
        x,y = u*nx,v*ny
        i,j = x.astype(np.int32),y.astype(np.int32)
        a,b = x-i,y-j
        a,b = a*a*(3-2*a),b*b*(3-2*b)
        k,t = (i+1)%nx,(j+1)%ny
        return ((1-b)*(r[j,i]*(1-a)+r[j,k]*a)+
                b*(r[t,i]*(1-a)+r[t,k]*a)).astype(np.float32)

    def ridges(x,y,nx,ny):
        x,y = x*nx,y*ny
        i,j = np.floor(x).astype(np.int32),np.floor(y).astype(np.int32)
        jitter = rng.random((ny,nx,2),dtype=np.float32)*.72+.14
        first,second = np.full_like(x,9),np.full_like(x,9)
        for a in range(-1,2):
            for b in range(-1,2):
                off = jitter[(j+b)%ny,(i+a)%nx]
                d = (i+a+off[:,:,0]-x)**2+(j+b+off[:,:,1]-y)**2
                second = np.minimum(second,np.maximum(first,d))
                first = np.minimum(first,d)
        return np.float32(np.sqrt(second)-np.sqrt(first))

    grit = noise(305,232)
    x = u+.006*noise(9,6)+.0028*noise(35,23)+.0014*noise(94,56)+.00048*grit
    y = v+.005*noise(23,13)+.003*noise(61,36)+.0017*grit
    h = ridges(x,y,29,8)
    cut = np.exp(-10*h)
    fine = np.exp(-7*ridges(x,y,62,19))
    grain = noise(110,36)
    ridge = np.sqrt(np.maximum(h,0))
    height = .0053*ridge-.0019*cut-.0012*fine+.00058*grain+.00023*grit
    dx,dy = [(np.roll(height,1,k)-np.roll(height,-1,k))*n/2 for k in (1,0)]
    mag = 1/np.sqrt(1+dx*dx+dy*dy)
    normal = np.stack((dx*mag,dy*mag,mag),axis=2)
    TEX['barkN'] = _pack('TS-bark-N.png',normal*.5+.5)
    lichen = np.clip(noise(24,28)+.41*grit-1,0,1)
    tone = (.86+.39*ridge-.43*cut-.14*fine+.12*grain+.06*grit+
            .12*noise(12,8)+.05*noise(66,70))
    albedo = tone[:,:,None]*np.array([.41,.35,.277]) + lichen[:,:,None]*[.168,.18,.136]
    TEX['barkC'] = _pack('TS-bark-C.png',albedo,True)


def bark_maps(m):
    if 'barkN' not in TEX:
        _scales()
    n,link = m.node_tree.nodes,m.node_tree.links.new
    p = n.get('Principled BSDF')
    m.name = '树皮/近景纵裂'
    for key,y in [('barkC',650),('barkN',-1150)]:
        image = n.new('ShaderNodeTexImage')
        image.image = TEX[key]
        image.location = (-1500,y)
        if key=='barkC':
            link(image.outputs[0],p.inputs['Base Color'])
        else:
            nm = n.new('ShaderNodeNormalMap')
            nm.location = (-1160,y)
            nm.inputs['Strength'].default_value = .84
            link(image.outputs[0],nm.inputs['Color'])
            # 在校园植物库双层凹凸之下，增加沿树干展开的法线。
            first = next(b for b in n if b.type=='BUMP' and not b.inputs['Normal'].is_linked)
            link(nm.outputs[0],first.inputs['Normal'])
    return m

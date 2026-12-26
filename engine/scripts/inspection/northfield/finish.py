# SPDX-License-Identifier: MIT
"""Small tiling equivalents of the author's procedural finishes, in world metres."""
import io

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def finish(name):
    key = name.split(' · ')[-1]
    if key in {'泰山跑道灰蓝', '灰蓝跑道缓冲带', '泰山场红', '泰山场蓝', '蓝色弹性铺地'}:
        return 'track'
    if key in {'树带自然泥土落叶', '西侧枯叶疏草地'}:
        return 'soil'
    if key in {'校园围墙暗红砖墙', '门区旧联锁红砖'}:
        return 'brick'
    if key == '深绿黑链式铁丝网':
        return 'wire'
    if key == '篮板透明':
        return 'glass'
    if key == '灯板':
        return 'lamp'
    if key == '记分牌浅褐LED屏面':
        return 'screen'
    if any(k in key for k in ('钢', '金属', '栅栏', '百叶', '排水格栅', '横档')):
        return 'metal'
    if any(k in key for k in ('水泥', '混凝土', '腰线', '线漆', '文字条')):
        return 'mineral'
    return 'enamel'


# roughness, metalness, uv tile size (metres)
PALETTE = {
    'metal': (.48, .52, None), 'enamel': (.48, .08, None),
    'mineral': (.85, 0, None), 'lamp': (.27, .05, None), 'glass': (.2, .02, None),
    'track': (.87, 0, 1.10), 'brick': (.88, 0, 1.0), 'wire': (.47, .35, .272),
    'soil': (.94, 0, 2.40), 'screen': (.47, .12, .32),
}


def albedo(kind):
    """A deterministic tint tile. Retain the original linear vertex colours."""
    n = 128 if kind in ('wire', 'screen') else 256
    rng = np.random.default_rng(13059)
    y, x = np.indices((n, n))
    noise = rng.standard_normal((n, n))
    broad = gaussian_filter(noise, 8, mode='wrap')
    if kind == 'wire':
        # Source UVs use metres; 68 mm pitch, 5.5 mm wire, fractional edge coverage.
        d = np.minimum(abs((x+y+16) % 32-16), abs((x-y+16) % 32-16))
        a = np.clip(.5+(.0055/.068*16*2**.5)-d, 0., 1.)
        tile = np.full((n, n, 4), 255, dtype=np.uint8)
        tile[:, :, 3] = np.rint(255*a).astype('u1')
    else:
        if kind == 'track':
            g = 235 + 12*noise + 61*broad
        elif kind == 'soil':
            g = 226 + 13*noise + 58*gaussian_filter(noise, 2, mode='wrap') + 270*broad
        elif kind == 'brick':
            row = y//32
            u = (x+row*32) % n
            shade = rng.integers(-14, 14, (8, 4))
            g = 235 + 6*noise + shade[row, u//64]
            g[(y % 32 < 2) | (u % 64 < 2)] *= .70
        else:
            g = np.where((x % 8 < 1) | (y % 8 < 1), 174., 253.)
        tile = np.clip(g, 0, 255).astype('u1')
    dst = io.BytesIO()
    Image.fromarray(tile).save(dst, 'PNG', compress_level=8)
    return dst.getvalue()


def material(kind, gl):
    rough, metal, size = PALETTE[kind]
    pbr = dict(metallicFactor=metal, roughnessFactor=rough)
    mat = dict(name='northfield_'+kind, doubleSided=True, pbrMetallicRoughness=pbr)
    if size:
        tile = albedo(kind)
        n = len(gl.doc['images'])
        gl.doc['images'].append(dict(name=kind, bufferView=gl.view(tile), mimeType='image/png'))
        gl.doc['textures'].append(dict(source=n, sampler=0))
        pbr['baseColorTexture'] = dict(index=n)
    if kind in ('glass', 'wire'):
        mat['alphaMode'] = 'BLEND'
    if kind == 'glass':
        pbr['baseColorFactor'] = [1., 1., 1., .205]
    if kind == 'lamp':
        mat['emissiveFactor'] = [.48, .44, .34]
    return mat


def texcoords(kind, vertices, normal, source):
    size = PALETTE[kind][2]
    if size is None:
        return
    if kind == 'wire':
        return np.asarray(source, dtype=float)/size
    u = vertices[:, :, 0] - 618
    v = vertices[:, :, 2] - 265
    if kind in ('brick', 'screen'):
        side = np.abs(normal[:, 1]) < .7
        end = side & (np.abs(normal[:, 0]) > .8)
        u[end] = v[end]
        v[side] = vertices[side, :, 1]
        if kind == 'brick':
            v[side] *= 1.56
    return np.stack((u, v), axis=2)/size

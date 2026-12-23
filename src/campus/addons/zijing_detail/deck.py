# SPDX-License-Identifier: MIT
"""Local survey variant of build_zijing. Retain the load-bearing geometry."""
import json
from math import ceil
from pathlib import Path
from random import Random

from mesh import EAST, WEST, Mesh, original, source

LANE = 1.72
FASCIA = 7.78
KIT = Path(__file__).resolve().parents[4] / 'engine/src/content/landscape-kit.json'


def palette(g):
    # Use the same nominal dimensions and pigments as the shared campus finishes.
    finishes = json.loads(KIT.read_text(encoding='utf8'))['finishes']
    kit = {m['id']:m for m in finishes}
    for name, code in [('Walk.Edge','path.edge'),('Walk.Clay','path.clay'),('Walk.Stone','path.stone')]:
        g.mat(name, kit[code]['tone'], .83)
    g.mat('Walk.Mortar','8b8681',.89)
    g.mat('Deck.Slab','b5ad99',.83)
    g.mat('Deck.Wing','a9a596',.81)
    g.mat('Deck.Shadow','575952',.85)
    g.mat('Deck.Asphalt','777679',.86)
    g.mat('Deck.Cycle','7f7d7d',.85)
    g.mat('Deck.Joint','393835',.92)
    g.mat('Deck.Steel','8b8981',.44,.54)
    g.mat('Paint.White','e7e5d9',.77)
    g.mat('Paint.Amber','efc45c',.73)
    g.mat('Bed.Limestone','a59b89',.87)
    g.mat('Bed.Loam','514535',.98)
    g.mat('Bed.Fascia','817968',.81)
    g.mat('Bed.Moss','767e38',.93)
    g.mat('Bed.Sage','9b9c46',.95)
    g.mat('Balustrade.Post','d4d0c5',.78)
    g.mat('Balustrade.Relief','aaa599',.83)
    g.mat('Balustrade.Cap','c6c0b4',.78)
    g.mat('Sign.Blue','1b5791',.44,.15)
    g.mat('Sign.White','eff4e9',.5)
    g.mat('Sign.Back','787f81',.54,.46)
    return kit


def structure(g):
    for name, _, points, faces in original():
        # In the old asset the painted edge REPLACES a strip of asphalt.
        # Rebuild the wearing course as one continuous skin, including that strip.
        if '/pier-' in name:
            key = 'Pier.'+name.replace('/','.')
            g.mat(key,'b5ad99',.85)
            g.add(key,points,faces)
        elif name.endswith('/slab'):
            g.add('Deck.Slab',points,faces)
    p = g.p
    # Keep the longitudinal sampling identical to the old slab.
    xs = [307,308,309,310]+[WEST+(EAST-WEST)*i/(2*source.BAYS)
                           for i in range(2*source.BAYS+1)]+[556.5,557.5,558.25,559]
    for x, X in zip(xs,xs[1:]):
        for s,side in [(1,'north'),(-1,'south')]:
            def seam(t):
                return source.center(t,side)-source.median(t)+3.32*s
            a, b = seam(x), seam(X)
            lanes = [0,.35*s,3.53*s,5.65*s]
            for left, right in zip(lanes,lanes[1:]):
                g.ribbon('Deck.Asphalt' if abs(left)<3.53 else 'Deck.Cycle',x,X,left,right,step=.23 if x<310 or X>556 else 2)
            # The wing carries only the outer promenade. It does not stretch the piers.
            edge = FASCIA*s
            g.ribbon('Deck.Wing',x,X,5.65*s,edge,step=.23 if x<310 or X>556 else 2)
            g.quad('Deck.Wing',p(x,edge),p(X,edge),p(X,edge,-.33),p(x,edge,-.33))
            g.quad('Deck.Wing',p(x,edge,-.33),p(X,edge,-.33),p(X,b,-.61),p(x,a,-.61))
            g.beam('Deck.Shadow',p(x,edge,-.268),p(X,edge,-.268),.032,.051)
            for t,k in [(x,a),(X,b)]:
                if t in (307,559):
                    c = s*max(6.4,abs(k))
                    bottom = -.61+.28*(c-k)/(edge-k)
                    if c!=k:
                        g.quad('Deck.Wing',p(t,k),p(t,c),p(t,c,bottom),p(t,k,-.61))
                    g.quad('Deck.Wing',p(t,c),p(t,edge),p(t,edge,-.33),p(t,c,bottom))


def streetscape(g,kit):
    p = g.p
    rng = Random(2047)
    for sign in (-1,1):
        def pt(x,d,h):
            return p(x,sign*d,h)
        def strip(mat,a,b,d,w,h,t):
            def point(x):
                # Lower the full promenade over the last 2.6 m at each end.
                ramp = 1-min(1,(x-307)/2.6,(559-x)/2.6)
                return pt(x,d,h-.143*ramp if mat.startswith('Walk.') else h)
            g.beam(mat,point(a),point(b),w,t)
        for i in range(82):
            a = 311.1+i*(555.5-311.1)/82
            b = 311.1+(i+1)*(555.5-311.1)/82
            strip('Bed.Fascia',a+.009,b-.009,5.649,.019,.097,.046)
            strip('Bed.Fascia',a+.009,b-.009,5.649,.014,.349,.017)
            g.box('Bed.Fascia',pt(a,5.649,.185),(.015,.016,.365))
        # Match the shared stone and clay pitches, with real mortar joints.
        for x in range(307,559):
            strip('Walk.Mortar',x,x+1,6.967,1.595,.070,.144)
            strip('Bed.Limestone',x,x+1,5.91,.52,.168,.336)
            strip('Bed.Loam',x,x+1,5.91,.436,.356,.048)
            for d in [5.674,6.146]:
                strip('Bed.Limestone',x,x+1,d,.048,.369,.066)
        pitch,w = kit['path.edge']['pitch']
        for i in range(ceil(252/pitch)):
            a = 307+pitch*i
            strip('Walk.Edge',a+.003,min(a+pitch,559)-.003,6.278,w,.131,.046)
        pitch,w = kit['path.stone']['pitch']
        for j in range(3):
            for i in range(ceil(252/pitch)+1):
                a = 307+pitch*(i-.5*(j%2))
                l,r = max(a,307)+.003,min(a+pitch,559)-.003
                if r > l:
                    strip('Walk.Clay' if j==1 and i%4!=0 else 'Walk.Stone',l,r,
                          6.395+(j+.5)*w,w-.006,.13,.035)
        # Recessed concrete rail panels with dark round insets at the caps.
        n = 103
        for i in range(n+1):
            a = WEST+(EAST-WEST)*i/n
            d = 7.66
            g.box('Balustrade.Post',pt(a,d,.811),(.222,.22,1.35))
            g.box('Balustrade.Cap',pt(a,d,1.489),(.257,.268,.06))
            g.box('Balustrade.Cap',pt(a,d,.252),(.265,.24,.206))
            for u in (-1,1):
                g.rod('Deck.Shadow',pt(a,d+u*.107,1.361),pt(a,d+u*.114,1.361),.059,12)
            if i==n:
                break
            b=WEST+(EAST-WEST)*(i+1)/n
            for mat,z,w,t in [('Post',.68,.098,.956),('Cap',1.192,.171,.086),
                              ('Relief',1.085,.124,.05),('Relief',.316,.127,.06)]:
                strip('Balustrade.'+mat,a+.104,b-.104,d,w,z,t)
            for u in (.22,b-a-.22):
                g.box('Balustrade.Relief',pt(a+u,d,.704),(.052,.114,.718))
        # Lichen and grass clumps over the long planting trough.
        for i in range(2400):
            a = rng.uniform(309,557)
            d = rng.uniform(5.72,6.10)
            for j in range(3):
                x = a+rng.uniform(-.026,.026)
                h = rng.uniform(.415,.561)
                g.tri('Bed.Moss' if i%3 else 'Bed.Sage',pt(x-.023,d,.379),
                      pt(x+.022,d,.379),pt(x+rng.uniform(-.074,.074),d+rng.uniform(-.072,.072),h))


def paint(g):
    p = g.p
    for s in (-1,1):
        # The double yellow is continuous across the crown. The edge paint
        # is broken at the concrete feet, not a continuous kerb.
        g.ribbon('Paint.Amber',311.15,555.48,.081*s,.196*s,.009,.51)
        for i in range(82):
            a = 311.1+i*(555.5-311.1)/82
            g.ribbon('Paint.White',a+.27,a+2.73,3.216*s,3.312*s,.009,.54)
        for x in [371.2,491.0]:
            g.ribbon('Paint.White',x-1.47,x+1.47,s*LANE-.095,s*LANE+.095,.012,.52)
            # Split the arrowhead at the waist. Point west on the north side.
            def mark(t,u):
                return p(x-s*t,s*LANE+u,.013)
            g.tri('Paint.White',mark(2.49,0),mark(1.08,.528),mark(1.43,0))
            g.tri('Paint.White',mark(2.49,0),mark(1.43,0),mark(1.08,-.528))
    for x in [316.0,396.3,474.0,550.0]:
        for d,D in [(-5.65,-.35),(-.35,0),(0,.35),(.35,5.65)]:
            g.ribbon('Deck.Joint',x-.054,x+.054,d,D,.014)
            for s in (-1,1):
                g.ribbon('Deck.Steel',x+s*.073-.019,x+s*.073+.019,d,D,.015)
    g.ribbon('Paint.Amber',555.48,559,3.43,3.56,.013,.3)
    for i in range(5):
        x = 555.53+i*.72
        g.ribbon('Paint.White',x,x+.397,-.32,-.107,.011,.25)


def signs(g):
    # Blue lane signs visible only at the east approach (49.9 s).
    for d,width in [(4.58,1.62),(7.07,1.23)]:
        x = 555.53
        q = lambda dx,dy,h:g.p(x+dx,d+dy,h)
        g.box('Sign.Back',q(0,0,3.018),(.076,width+.03,.579))
        g.box('Sign.White',q(.041,0,3.018),(.014,width,.553))
        g.box('Sign.Blue',q(.05,0,3.018),(.01,width-.032,.521))
        for u in (-1,1):
            off = u*width*.333
            g.box('Sign.Back',q(-.068,off,2.962),(.077,.048,.586))
            for h in [2.79,3.24]:
                g.rod('Sign.Back',q(.055,off,h),q(.064,off,h),.011)
        off = width/2-.141
        g.box('Sign.White',q(.058,off,3.054),(.005,.03,.195))
        g.tri('Sign.White',q(.063,off-.079,2.996),q(.063,off,2.895),q(.063,off+.079,2.996))


def build():
    import trellis
    import approach
    g = Mesh()
    kit = palette(g)
    structure(g)
    streetscape(g,kit)
    paint(g)
    signs(g)
    trellis.build(g)
    approach.paved(g)
    return g

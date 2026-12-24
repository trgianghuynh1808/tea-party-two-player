"""Action poses: every action re-uses the same mannequin and clothes, only the joints move.
POSES: key -> function(female) -> Pose, FRAME: canvas of one person (w, h, ox, oy), PAIRS: how two people overlap."""
import math
from body import *
from engine import *
LEFT = 'left'
def place(p, G):
    p.body = p.body.then(G); p.head = p.head.then(G); return p
def world(t, *pts):
    """Joint positions given on the ground plane -> coordinates of the (turned) body t."""
    out = []
    for x, y in pts: x, y = x-t.x, y-t.y; out.append((x*t.c+y*t.s, -x*t.s+y*t.c))
    return out
def sw_(fem): return 6 if fem else 6.8

def hold(view, f, fem):
    """Both hands in front of the chest, carrying a cup or a tool."""
    p = walk(view, f, fem); w = sw_(fem)
    if view == LEFT: p.arms = {'N': [(.6, -28), (-2, -22.2), (-9, -21.6)], 'F': [(0, -28), (-3.4, -23), (-10.4, -22.8)]}
    else:
        for s, k in ((-1, 'L'), (1, 'R')): p.arms[k] = [(s*w, -28.2), (s*(w+2.6), -22.4), (s*3.6, -20.4)]
        if view == 'up': p.zarm = {'L': -12, 'R': -12}
    return p
def sit(view, fem):
    p = walk(view, 1, fem); p.skirt = .55
    if p.view == LEFT:
        p.legs = {'N': [(1, -15), (-6.4, -14.4), (-7, -6.8)], 'F': [(0, -15.4), (-7.6, -15), (-8.4, -7.4)]}
        p.arms['N'] = [(.6, -28), (-.6, -22.4), (-5.4, -18.4)]
    else:
        for s, k in ((-1, 'L'), (1, 'R')):
            p.legs[k] = [(s*3.8, -15), (s*4.6, -12.6), (s*4.4, -6.6)]
            if view == 'down': a = p.arms[k][0]; p.arms[k] = [a, (s*8.8, -22.6), (s*4.8, -18)]
    return p
def dance(f, fem):
    """0 hands up, 1 hip left, 2 side kick, 3 jump, 4 hip right, 5 turn around."""
    p = walk('up' if f == 5 else 'down', 1, fem); w = sw_(fem)
    def arm(s, *q): p.arms['L' if s < 0 else 'R'] = [(s*w, -28.4)]+[(s*(w+x), y) for x, y in q]
    def leg(s, *q): p.legs['L' if s < 0 else 'R'] = [(s*3.7, -15)]+[(s*x, y) for x, y in q]
    def lean(b, hx_, hr, dy=0, sway=0): p.body = T(0, dy, b); p.head = T(hx_, -47+dy, hr); p.sway = sway
    if f == 0:
        lean(-2, -1.6, -4, 0, -.6); p.zarm = {'L': 40, 'R': 40}; arm(-1, (7.6, -31), (13.4, -39)); arm(1, (8, -31), (14.6, -40)); leg(1, (5.4, -10), (5.6, -4.4))
    elif f in (1, 4):
        d = 1 if f == 1 else -1
        lean(d*5, d*4, d*7, 1, d*1.4); p.zarm['R' if d > 0 else 'L'] = 40; arm(d, (8.6, -29), (16.4, -36)); arm(-d, (6.4, -23.4), (.6, -18.6)); leg(-d, (5, -9), (7.6, -3.6)); leg(d, (3.4, -9), (2.4, -3.6))
    elif f == 2:
        lean(-6, -4.4, -6, 0, -1); p.zarm = {'L': 40, 'R': 40}; arm(-1, (8, -26), (15, -29.6)); arm(1, (8, -28.6), (15, -25)); leg(1, (8.4, -12), (13.4, -8.4)); leg(-1, (2.6, -9), (1.2, -3)); p.foot['R'] = -24
    elif f == 3:
        lean(0, 0, 0, -7); p.zarm = {'L': 40, 'R': 40}; arm(-1, (9.4, -29), (15.4, -36.4)); arm(1, (9.4, -29), (15.4, -36.4))
        for s in (-1, 1): leg(s, (7.4, -11.6), (5.6, -5.4))
        p.skirt = .9
    else:
        lean(3, 2.4, 5, 0, 1.4); p.zarm = {'R': 30.9}; arm(-1, (7, -24.6), (13, -20.6)); arm(1, (8.6, -29.6), (15, -36.4)); leg(-1, (5.4, -9.4), (6.6, -4.6))
    return p
def fish(view, f, fem):
    """0 holds the rod, 1 jerks it up. Hand on the rod: HANDS."""
    p = walk(view, 1, fem); w = sw_(fem)
    if view == LEFT:
        if f: p.arms = {'N': [(.6, -28), (-7, -24.4), (-14, -27.4)], 'F': [(0, -28), (-7.6, -26), (-15.4, -29.4)]}
        else: p.arms = {'N': [(.6, -28), (-3, -22.4), (-9.4, -23.4)], 'F': [(0, -28), (-5, -23.4), (-12, -25)]}
        if f:
            p.body = T(0, 0, 6); p.head = T(5, -46.6, 5)
            p.legs = {'N': [(.4, -15), (-1.4, -9), (3, -2.8)], 'F': [(-.6, -15), (-5, -9.6), (-6.4, -3.4)]}
    else:
        s = 1 if view == 'down' else -1
        a, b = ('L', 'R') if s > 0 else ('R', 'L')
        if f: p.arms = {a: [(-s*w, -28.2), (-s*(w+1), -24.4), (s*4.4, -26.6)], b: [(s*w, -28.2), (s*(w+5), -23), (s*(w+7.4), -30)]}
        else: p.arms = {a: [(-s*w, -28.2), (-s*(w+1.4), -22.4), (s*2.6, -19.4)], b: [(s*w, -28.2), (s*(w+3.6), -23), (s*(w+.6), -20.6)]}
        if f: p.body = T(0, 0, -s*3); p.head = T(-s*2.4, -47, -s*3); p.legs[b] = [(s*3.7, -15), (s*5.4, -9), (s*6.4, -3)]
        if view == 'up':  # both hands beside the body, so that the grip shows from behind
            p.zarm = {a: -12, b: -12}
            if f: p.arms = {a: [(-s*w, -28.2), (-s*(w+2.6), -22.6), (s*(w+7), -27.4)], b: [(s*w, -28.2), (s*(w+6), -24.4), (s*(w+9), -32)]}
            else: p.arms = {a: [(-s*w, -28.2), (-s*(w+2.6), -22.6), (s*(w+5.4), -22.4)], b: [(s*w, -28.2), (s*(w+5.4), -22.6), (s*(w+7.6), -27)]}
    return p
def lie(fem, f=0, cry=False):
    p = walk('down', 1, fem); w = 6.2 if fem else 7; p.face = 'cry' if cry else 'sleep'; p.noback = True
    if cry:
        q = 1 if f else -1
        for s, k in ((-1, 'L'), (1, 'R')):
            a = s*q > 0
            p.arms[k] = [(s*w, -28.4), (s*(w+5.4), -26-(4 if a else 0)), (s*(w+(8 if a else 9.6)), -(36 if a else 20))]
            p.legs[k] = [(s*3.7, -15), (s*(6.4 if a else 4), -10), (s*(5 if a else 8), -(6.6 if a else 3))]
        p.head = T(q*1.5, -47, q*5); p.sway = q
    return place(p, T(-34, -11, 90))
def bob(f): return 0 if f == 1 else 1
def carry_top(f, fem):
    p = walk(LEFT, f, fem); p.noback = True
    p.arms = {'N': [(.6, -28), (3, -22.6), (4.6, -19)], 'F': [(.6, -28), (3, -22), (5, -19.6)]}; p.head = T(-7, -45+bob(f)); return p
def carry_back(f, fem):
    p = walk(LEFT, 1, fem); p.skirt = .6
    p.arms = {'N': [(0, -28), (-5.4, -26.4), (-10.8, -25.6)], 'F': [(0, -28), (-5, -26), (-10, -25)]}; p.zarm = {'N': 80}
    p.legs = {'N': [(0, -15), (-6.4, -14), (-7.4, -7)], 'F': [(0, -15), (-6, -14), (-7, -8)]}; p.zleg = {'N': 76}
    place(p, T(10.6, -13+bob(f), -4)); p.head = T(13, -61+bob(f)); return p
def cradle_top(f, fem):
    """Princess carry, seen from the front: one arm under the knees (behind them), the other forearm round the back."""
    p = walk('down', f, fem); w = sw_(fem)+.4; b = bob(f); p.zarm = {'R': 210}; p.body = T(0, b, -4)
    p.arms = {'L': [(-w, -28), (-w-5.6, -20.6), (-6, -14.6)], 'R': [(18, -20), (13, -14.6), (5.4, -14.8)]}
    p.head = T(-9, -49+b, 4); return p
def cradle_held(f, fem):
    """Lies on the back across the arms of the other one: head by the shoulder on the right looking up at them, one arm
    round their neck, knees over the arm on the left and the feet hanging down."""
    p = walk(LEFT, 1, fem); p.skirt = .75; p.noback = True; b = bob(f); G = T(-16, -15.6+b, 70)
    p.legs = {'N': [(0, -15)]+world(G, (-12.5, -25+b), (-19, -16.5+b)), 'F': [(0, -15)]+world(G, (-10.5, -27+b), (-15, -17.5+b))}; p.foot = {'N': -55, 'F': -55}
    p.arms = {'N': [(.6, -28)]+world(G, (5, -20+b), (-1, -24+b)), 'F': [(0, -28)]+world(G, (6, -31+b), (0, -34+b))}
    p.body = G; p.head = T(21, -39+b, 32); return p
def facing(kiss, fem):
    p = walk(LEFT, 1, fem); p.face = 'sleep'; lean = 5 if kiss else 3
    if kiss: p.arms = {'N': [(.6, -28), (-5, -24), (-11, -25)], 'F': [(0, -28), (-5, -23), (-10, -23)]}
    else: p.arms = {'N': [(.6, -28), (-6, -25.4), (-12.4, -24)], 'F': [(0, -28), (-6, -24), (-12, -22)]}
    p.body = T(0, 0, -lean*.6); p.head = T(-lean*.55, -47, -lean); return p

from functools import partial as _p
POSES = {f'walk_{v}_{f}': _p(walk, v, f) for v in ('down', 'left', 'up') for f in range(3)}
POSES |= {f'hold_{v}_{f}': _p(hold, v, f) for v in ('down', 'left', 'up') for f in range(3)}
POSES |= {f'sit_{v}': _p(sit, v) for v in ('down', 'left', 'up')}
POSES |= {f'dance_{f}': _p(dance, f) for f in range(6)}
POSES |= {'sleep_0': lie, 'cry_0': lambda fem: lie(fem, 0, True), 'cry_1': lambda fem: lie(fem, 1, True)}
POSES |= {f'fish_{v}_{f}': _p(fish, v, f) for v in ('down', 'left', 'up') for f in range(2)}
POSES |= {f'{k}_{f}': _p(fn, f) for k, fn in (('carry_top', carry_top), ('carry_back', carry_back), ('cradle_top', cradle_top), ('cradle_held', cradle_held)) for f in range(3)}
POSES |= {'hug': _p(facing, False), 'kiss': _p(facing, True)}

FRAME = {k: (72, 88, 36, 84) for k in POSES}  # w, h, ox, oy
for k in POSES:
    if k.startswith('dance'): FRAME[k] = (96, 100, 48, 92)
    if k.startswith('fish'): FRAME[k] = (88, 92, 44, 88)
    if k in ('sleep_0', 'cry_0', 'cry_1'): FRAME[k] = (112, 64, 56, 44)
    if k.startswith('carry'): FRAME[k] = (88, 116, 40, 112)
    if k.startswith('cradle'): FRAME[k] = (104, 110, 52, 96)
    if k in ('hug', 'kiss'): FRAME[k] = (88, 92, 44, 88)

def _pass(who, pose, ox, oy, group=0, mirror=False, zoff=0, zhead=0, zmin=None, zmax=None):
    return {('fx' if who.startswith('fx') else 'who'): who, 'pose': pose, 'ox': ox, 'oy': oy, 'mirror': mirror, 'zoff': zoff, 'zhead': zhead, 'group': group, 'zmin': zmin, 'zmax': zmax}
def _face(pose, gap, *extra):  # both look at each other; the near arm of b comes back over a
    l, r = 48-gap//2, 48+gap//2
    return {'w': 96, 'h': 92, 'frames': 1, 'passes': [_pass('b', pose, l, 88, 0, True), _pass('a', pose, r, 88, 1), _pass('b', pose, l, 88, 2, True, zmin=10, zmax=11), *extra]}
PAIRS = {
 'carry': {'w': 88, 'h': 116, 'frames': 3, 'passes': [_pass('a', 'carry_top_{f}', 40, 112), _pass('b', 'carry_back_{f}', 40, 112, zoff=-60, zhead=120)]},
 'cradle': {'w': 104, 'h': 110, 'frames': 3, 'passes': [_pass('a', 'cradle_top_{f}', 52, 96), _pass('b', 'cradle_held_{f}', 52, 96, zoff=100)]},
 'hug': _face('hug', 20), 'kiss': _face('kiss', 32, _pass('fx_tim', 'kiss', 48, 88, 3))}

def hearts(c):
    """fx_tim: the hearts above a kiss, origin between the two."""
    for x, y, r in ((0, -74, 1), (9, -80, .7), (-8, -81, .6)):
        c.shape(0, [(x, y+4*r, 1), (x-4.4*r, y-.6*r), (x-3*r, y-3.6*r), (x, y-1.6*r, 1), (x+3*r, y-3.6*r), (x+4.4*r, y-.6*r)], '#ff5d86', sh=(1, 1))
def hands(key):
    """Middle of the hands from the origin of the person, for the thing being held."""
    p = POSES[key](True); q = [p.body(A[-1]) for A in p.arms.values()]; return [fl(sum(x for x, _ in q)/2), fl(sum(y for _, y in q)/2)]

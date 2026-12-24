"""Poses, the mannequin (2 builds) and the face."""
import math
from engine import *

SKINS = {'sang': '#ffe0c8', 'hong': '#fbd0b4', 'ngam': '#e8b088', 'nau': '#b87a54'}
def skin(c):
    if isinstance(c, Ramp): return c
    c = SKINS.get(c, c)
    return R(c, out=shift(c, .42, .18, '#5a2030', .35), sh=shift(c, .90, .09, '#e07a70', .10))

class Pose:
    def __init__(s, view, **k):
        s.view = view; s.head = T(); s.body = T(); s.face = 'open'; s.skirt = 1.0; s.sway = 0; s.arms = {}; s.legs = {}; s.foot = {}; s.zarm = {}; s.zleg = {}
        s.name = ''; s.__dict__.update(k)

def walk(view, f, female=True):
    """view: down/left/up, f: 0 step, 1 stand, 2 step."""
    sw = 6.6 if female else 7.4
    d = {0: -1, 1: 0, 2: 1}[f]; bob = 0 if d == 0 else 1
    p = Pose(view); p.name = f'{view}{f}'
    p.body = T(0, bob); p.head = T(0, -47+bob); p.sway = d
    if view in ('down', 'up'):
        for s, k in ((-1, 'L'), (1, 'R')):
            q = d*s
            p.arms[k] = [(s*(sw-.6), -28.2), (s*(sw+1.9), -23), (s*(sw+2.6-(.6 if q > 0 else 0)), -17.6-(1.6 if q > 0 else 0))]
            up = 3.4 if q < 0 else 0
            p.legs[k] = [(s*3.7, -15), (s*3.8, -9-up*.4), (s*3.8, -2.6-up-bob)]
            p.foot[k] = 0
    else:
        for k, q in (('N', d), ('F', -d)):
            p.arms[k] = [(.6, -28), (.8-q*3.0, -22.6), (-.4-q*5.6, -18+abs(q)*.6)]
            p.legs[k] = [(.4-q*.6, -15), (-.4-q*2.6, -9), (.6-q*5.2+(1.4 if q < 0 else 0), -2.6-bob-(1.5 if q < 0 else 0))]
            p.foot[k] = -26 if q < 0 else (0 if q == 0 else 8)
        if d == 0:
            p.legs['F'] = [(-.9, -15), (-1.2, -9), (-.8, -2.6)]
    return p

def torso_pts(view, fem, grow=0, bottom=-14, hip=0):
    g = grow
    if view == 'left':
        w = 4.9 if fem else 5.4
        return [(-2.6, -33.2), (-w-g+.8, -29.5), (-w-g, -25), (-w-g+.4, -20), (-w-g-hip, bottom, 1), (w+g+hip, bottom, 1), (w+g-.6, -20), (w+g+.2, -26), (w+g-.8, -30.5), (2.8, -33.2)]
    sw, ww, hw = (6.6, 5.9, 7.0) if fem else (7.5, 7.0, 7.2)
    r = [(3.2, -33.2), (sw-.8+g, -31), (sw+g, -28), (sw-.4+g, -24.5), (ww+g, -20.5), (hw+g+hip, bottom, 1)]
    return r+[(-x, y, *q) for x, y, *q in r[::-1]]

EYE_F = ["K.KKK.", "KKDDDK", ".KWDDK", ".KDDMK", ".KMMLK", ".KMLLK", "..KKK."]
EYE_M = [".KKKK.", "KKDDDK", ".KWDDK", ".KDMMK", ".KMLLK", "..KKK."]
EYE_SF = ["KKK.", "KDDK", "WDDK", "DDMK", "MMLK", "MLL.", ".KK."]
EYE_SM = ["KKK.", "KDDK", "WDDK", "DMM.", "MLL.", ".KK."]

def mannequin(c, p, look):
    """Bare head, arms, legs and feet; the torso is only ever drawn together with the default clothes."""
    sk = skin(look['skin']); fem = look['female']; B = p.body; v = p.view
    c.slot = 'than'
    far = lambda k: k == 'F'
    for k, L in p.legs.items():
        z = p.zleg.get(k, -8 if far(k) else 0)
        rp = R(sk[2], out=sk[0], sh=sk[1]) if far(k) else sk
        c.shape(z, limb(L, [6.4, 5.8, 5.2]), rp, sh=(1, 0), hl=0, tf=B)
        foot(c, z-.1, p, k, rp, 5.6, 3.4, 0)
    for k, A in p.arms.items():
        z = p.zarm.get(k, -12 if far(k) else 10)
        rp = R(sk[2], out=sk[0], sh=sk[1]) if far(k) else sk
        c.shape(z, limb(A, [4.8, 4.4, 4.0])+limb([A[2]], [4.8]), rp, sh=(1, 1), hl=0, tf=B)
    c.shape(6, [(-2.8, -34, 1), (2.8, -34, 1), (3.2, -30, 1), (-3.2, -30, 1)], R(sk[2], out=sk[0]), sh=None, hl=0, tf=B)
    H = p.head
    if v == 'left':
        c.shape(20, [(1, -16.5), (-9, -13.5), (-13.6, -6), (-14, 2), (-15.6, 6.6), (-13.8, 8.6), (-12.6, 12), (-7.5, 15), (0, 15), (8, 12), (14, 4), (15, -5), (10, -13.5)], sk, sh=(1, 2), hl=0, tf=H)
        head_skin(c, sk)
        c.shape(20.5, [(2.2, 2), (5.6, 1.6), (6.4, 5), (4.4, 8.6), (2.2, 7)], sk, sh=(1, 1), hl=0, tf=H, details=[('px', [(4, 4), (4, 5), (3, 6)], 2)])
    else:
        ears = [limb([(s*15, 5)], [6.0])[0] for s in (-1, 1)]
        c.shape(19.9, ears, sk, sh=(1, 1), hl=0, tf=H)
        c.shape(20, [(0, -16.5), (9, -14), (14.2, -6), (15, 2), (13.6, 8.5), (8.6, 13.6), (0, 15.6), (-8.6, 13.6), (-13.6, 8.5), (-15, 2), (-14.2, -6), (-9, -14)], sk, sh=(1, 2), hl=0, tf=H)
        head_skin(c, sk)
    face(c, p, look, sk)

def head_skin(c, sk):
    img = np.zeros((c.h, c.w, 4), np.uint8); c.items[-1][3](img, None)
    c.headskin = (img[..., :3] == np.array(sk[3], np.uint8)).all(-1) & (img[..., 3] > 0)

LIP = lambda sk: shift(sk[3], .62, .25, '#c03040', .35)
BLUSH = lambda sk: shift(sk[3], 1, .08, '#ff7a86', .42)
def iris(c): return [shift(c, .62, .05), hx(c), shift(c, 1.25, -.08, '#ffffff', .22)]

def foot(c, z, p, k, ramp, L, h, toe, details=(), sh=(1, 1), grow=0, pattern=None):
    """Foot / shoe body at the end of leg k; returns nothing. L length (side) or width (front)."""
    ax, ay = p.legs[k][-1]; a = p.foot.get(k, 0); g = grow
    if p.view == 'left' or p.foot.get('side'):
        t = T(ax, ay, a).then(p.body)
        pts = [(2.8+g, -1.6-g), (3.0+g, 1.6), (2.4+g, 2.6, 1), (-L-.6-g-toe, 2.6, 1), (-L-1-g-toe, .8), (-L*.55, -1.0-g*.6), (-2.4-g, -2.2-g)]
    else:
        s = 1 if k == 'R' else -1
        t = T(ax+s*.2, ay, a).then(p.body); w = L/2+g+.2
        pts = [(-w+.8, -1.8-g), (-w, .8), (-w+.4, 2.6, 1), (w-.4, 2.6, 1), (w, .8), (w-.8, -1.8-g)]
    c.shape(z, pts, ramp, sh=sh, hl=0, tf=t, details=details, pattern=pattern)
    return t

def face(c, p, look, sk):
    v = p.view
    if v == 'up': return
    H = p.head; fem = look['female']; K = '#2c1a24'; D, M, Li = look.get('iris') or iris(look.get('eye', '#7a4a2c'))
    pal = {'K': K, 'D': D, 'M': M, 'L': Li, 'W': '#ffffff'}
    lip = look.get('lip') or LIP(sk); bl = look.get('blush') or BLUSH(sk)
    brow = look.get('brow', '#4a3028')
    c.slot = 'mat'
    e = p.face
    st = abs(H.rot) < 8
    if v == 'left':
        if e == 'open' and st:
            x, y = H((-13, 1)); c.stamp(21, EYE_SF if fem else EYE_SM, pal, x, y if fem else y+1)
            c.stroke(21, [(-12.4, -2), (-9, -2.4)], brow, tf=H)
        elif e == 'open' and abs(H.rot) < 45:  # tilted head: see Canvas.stamp
            x, y = H((0, 0)); c.stamp(21, EYE_SF if fem else EYE_SM, pal, x-13, y+1 if fem else y+2); c.stroke(21, [(-12.4, -2), (-9, -2.4)], brow, tf=H)
        else: c.stroke(21, [(-13, 4.5), (-11, 6), (-8.6, 4.5)] if e != 'cry' else [(-13, 5), (-9, 5)], K, tf=H)
        c.slot = 'than'
        c.stroke(21, [(-9.5, 9.6), (-7.5, 9.6)], bl, w=2, tf=H)
        if e == 'cry': c.shape(21, limb([(-10.6, 11.4)], [3.4]), R('#a03040'), sh=None, hl=0, outline=False, tf=H)
        else: c.stroke(21, [(-12.6, 11.4), (-10.8, 11.4)], lip, tf=H)
        return
    if e == 'open' and st:
        for s in (-1, 1):
            rows = EYE_F if fem else EYE_M
            x, y = H((-10 if s < 0 else 4, 0 if fem else 1))
            q = rows if s < 0 else [r[::-1].replace('W', '#') for r in rows]
            if s > 0:  # keep the highlight on the same (light) side in both eyes
                q = [r.replace('KDD#K', 'KWDDK') for r in q]
            c.stamp(21, q, pal, x, y)
            c.stroke(21, [(s*9.4, -2.6), (s*7, -3.4), (s*5, -3)], brow, tf=H)
    else:
        for s in (-1, 1):
            if e == 'cry': c.stroke(21, [(s*9.6, 2), (s*5, 4.4), (s*9.6, 6.6)], K, tf=H, smooth=False)
            else: c.stroke(21, [(s*10, 3.6), (s*7.4, 5.8), (s*4.6, 3.8)], K, tf=H)
    c.slot = 'than'
    for s in (-1, 1): c.stroke(21, [(s*10.6-(.5 if s > 0 else 0), 8.6), (s*8.4-(.5 if s > 0 else 0), 8.6)], bl, w=2, tf=H)
    if e == 'cry': c.shape(21, [(-2.8, 9), (2.8, 9), (2.2, 12.6), (-2.2, 12.6)], R('#a03040'), sh=None, hl=0, tf=H)
    else: c.stroke(21, [(-2, 10.2), (-.6, 11), (.6, 11), (1.6, 10.2)], lip, tf=H, smooth=False)

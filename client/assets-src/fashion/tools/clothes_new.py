"""More clothes, shoes, hats and accessories (round 4). Same conventions as clothes.py: fn(c, p, look, **options)."""
import math
from engine import *
from body import foot
from clothes import (FX, dk, fem, FAR, zl, stripes, dots, plaid, flowers, both, hem, sleeves, torso, pants, skirt, bow, collar, front, neckline, ao_thun)

def star(x, y, r, inner=.45, a0=0):
    return [q for i in range(5) for q in ((x+r*math.sin(a0+i*1.2566), y-r*math.cos(a0+i*1.2566), 1), (x+r*inner*math.sin(a0+i*1.2566+.6283), y-r*inner*math.cos(a0+i*1.2566+.6283), 1))]
def ring(cx, cy, rx, ry, n=24): return [(cx+rx*math.cos(i*2*math.pi/n), cy+ry*math.sin(i*2*math.pi/n)) for i in range(n+1)]
def tube(pts, w):
    """Limb without round ends: straps, rings and cuffs keep their exact height."""
    P = limb(pts, w if isinstance(w, list) else [w]*len(pts)); return P[1:len(pts)-1]+P[len(pts):]
def scatter(cells, dx, dy, stagger=0):
    """Repeat small motifs: cells = [(cell x, cell y, colour)] inside a dx * dy tile."""
    cells = [(x, y, hx(col)) for x, y, col in cells]
    def f(img, m, ramp, c):
        ys, xs = np.where(m)
        for y, x in zip(ys, xs):
            Y = y-int(c.oy)+200*dy; r = Y//dy; X = (x-int(c.ox)+200*dx+(r % 2)*stagger) % dx
            for a, b, col in cells:
                if X == a and Y % dy == b: img[y, x, :3] = col
    return f
def loop_collar(c, p, col, z=18, w=7.4, y=-32.6, h=5, tf=None):
    """Ring of cloth round the neck, visible below the chin."""
    if p.view == 'left': pts = [(-w*.82, y), (w*.7, y-.8), (w*.86, y+h*.6), (w*.4, y+h), (-w*.5, y+h), (-w*.9, y+h*.7)]
    else: pts = [(-w, y-.4), (0, y+1), (w, y-.4), (w-.4, y+h*.6), (0, y+h), (-w+.4, y+h*.6)]
    c.shape(z, pts, col, sh=(1, 1), tf=p.body)

# ---------------------------------------------------------------- tops
def ao_polo(c, p, L, col='#2f9a78', tr='#ffffff'):
    ao_thun(c, p, L, col, trim=tr); B = p.body
    w = 12
    torso(c, p, L, col, z=7.02, bottom=-15.4, pattern=lambda img, m, ramp, cc: band(img, m, cc, p, -23.2, 2, tr))
    collar(c, p, tr, z=8, drop=3.6, w=5.8)
    if front(p):
        c.shape(8.2, [(-1.2, -29.4, 1), (1.4, -29.4, 1), (1.4, -24.4, 1), (-1.2, -24.4, 1)], R(tr), sh=None, hl=0, outline=False, tf=B)
        c.stroke(8.3, [(0, -27.6), (0, -27.6)], '#2a5a4a', tf=B); c.stroke(8.3, [(0, -25.4), (0, -25.4)], '#2a5a4a', tf=B)
def band(img, m, c, p, y, h, col):
    """Horizontal band across a torso piece that turns with the body."""
    q = m & c.mask([[p.body(a) for a in ((-14, y), (14, y), (14, y+h), (-14, y+h))]])
    rp = R(col); dark = q & ~sft(m, -2, 0); img[q, :3] = rp[3]; img[dark, :3] = rp[2]
def ao_bomber(c, p, L, col='#2f3c66', tay='#f3ead8', bo='#ffc24a'):
    """Varsity bomber: navy body, cream sleeves, striped ribbed hem and cuffs, letter patch."""
    B = p.body; det = []
    if front(p): det = [('line', [(0, -31), (0, -13)], '#dfe6f4'), ('px', [(2.5+x, -25.5+y) for y, r in enumerate(('110', '101', '110', '101', '110')) for x, q in enumerate(r) if q == '1'], bo)]
    torso(c, p, L, col, z=9, grow=1.7, bottom=-13.4, det=det, pattern=lambda img, m, ramp, cc: (band(img, m, cc, p, -16.4, 3, shift(col, .8)), band(img, m, cc, p, -15.4, 1, bo)))
    sleeves(c, p, tay, .88, 2.9, cuff=bo)
    loop_collar(c, p, bo, z=18, w=6.6, y=-32.4, h=3.8)
    if p.view == 'left': pass
    elif p.view == 'up': c.shape(9.4, star(0, -23.4, 5.2), bo, sh=None, hl=0, outline=False, tf=B)
def ao_co_lo(c, p, L, col='#a8324e'):
    """Slim turtleneck: tight sleeves, tucked in, and a tall collar folded over in two rolls."""
    B = p.body; hi = R(shift(col, 1.24, -.1), out=R(col)[0])
    torso(c, p, L, col, grow=.5, bottom=-15.8, det=[('line', [(s*3, -25), (s*2.6, -16)], 2) for s in (-1, 1)] if p.view != 'left' else [])
    sleeves(c, p, col, .92, 1.2, cuff=shift(col, 1.24, -.1))
    w = 5.4 if p.view != 'left' else 4.8; x = 0 if p.view != 'left' else -.6
    c.shape(18, [(x-w-.8, -30, 1), (x+w+.8, -30, 1), (x+w+1, -27.4), (x+w-.6, -25.8, 1), (x-w+.6, -25.8, 1), (x-w-1, -27.4)], hi, sh=(1, 1), hl=0, tf=B, details=[('line', [(x+i, -29.4), (x+i, -26)], 2) for i in (-4, -2, 0, 2, 4)])
    c.shape(18.1, [(x-w, -34, 1), (x+w, -34, 1), (x+w+.2, -30.4), (x+w-.4, -29.4, 1), (x-w+.4, -29.4, 1), (x-w-.2, -30.4)], hi, sh=(1, 1), hl=0, tf=B)
def ao_co_do(c, p, L):
    """Red flag T-shirt with the big yellow star."""
    ao_thun(c, p, L, '#e02a24')
    if p.view != 'left': c.shape(8, star(0, -22.8, 5.8, .42), '#ffdc28', sh=None, hl=0, outline=False, tf=p.body)
    else: c.shape(8, [(-6.4, -26), (-3.4, -23.6), (-4.6, -20), (-6.6, -20)], '#ffdc28', sh=None, hl=0, outline=False, tf=p.body)
def ao_blazer(c, p, L, col='#d9c3a0', trong='#3a3648', but='#6a4a34'):
    """Long loose blazer with big lapels over a dark top."""
    B = p.body; torso(c, p, L, trong, z=7, bottom=-15.4); lap = R('#f0e2c8', out='#6a4a40')
    if front(p):
        w = 9 if fem(L) else 9.6
        for s in (-1, 1):
            c.shape(9, [(s*3, -33), (s*(w-1), -31.4), (s*w, -25), (s*(w-.2), -11.6, 1), (s*(-.2 if s < 0 else .8), -11.6, 1), (s*(-.2 if s < 0 else .8), -18.4), (s*3.4, -27)], col, tf=B, sh=(1, 1), hl=0)
            c.shape(12.2, [(s*3, -33.4, 1), (s*6, -32), (s*6.6, -27.4, 1), (s*4.8, -26.6, 1), (s*5.4, -25.2, 1), (s*.9, -18.6, 1), (s*2.8, -26.6)], lap, tf=B, sh=(1, 1), hl=0)
            c.stroke(9.2, [(s*4, -16), (s*7, -16)], R(col)[1], tf=B)
        c.stroke(9.3, [(-1.6, -17.4), (-1.6, -17.4)], but, tf=B, w=2); c.stroke(9.3, [(-1.6, -14.2), (-1.6, -14.2)], but, tf=B, w=2)
    else:
        det = [('poly', [(-9, -34, 1), (-3.4, -33, 1), (-4.8, -20, 1), (-9, -20, 1)], trong), ('line', [(1, -16), (4.6, -16)], 1), ('line', [(-3.4, -32), (-4.8, -20)], 1)] if p.view == 'left' else [('line', [(0, -22), (0, -11)], 1)]
        torso(c, p, L, col, z=9, grow=1.5, bottom=-11.6, det=det, sh=(1, 1))
        if p.view == 'up': collar(c, p, lap, z=9.4, drop=3, w=5.6)
    sleeves(c, p, col, .88, 2.6, cuff=shift(col, .9))

# ---------------------------------------------------------------- bottoms
def quan_tui_hop(c, p, L, col='#7f8a56'):
    """Cargo trousers: baggy legs, box pockets with flaps on the outer thighs, cuffed ankles."""
    pants(c, p, L, col, .95, 2.8, waist='#4a4034', pattern=hem(shift(col, .74), 1)); B = p.body
    for k, G in p.legs.items():
        if p.view == 'left' and k == 'F': continue
        P = along(G, .34, .68); o = 0 if p.view == 'left' else (2.2 if k == 'R' else -2.2)
        P = [(x+o, y) for x, y in P]; f = R(shift(col, 1.1, -.04), out=R(col)[0])
        z = zl(p, k)+3.4
        c.shape(z, tube([P[0], P[-1]], 4.6), f, sh=(1, 1), hl=0, tf=B)
        c.shape(z+.01, tube([P[0], along([P[0], P[-1]], 0, .34)[-1]], 5), R(col)[2], sh=None, hl=0, tf=B, outline=False)
        c.stroke(z+.02, [along([P[0], P[-1]], 0, .3)[-1]]*2, '#e8d8a0', tf=B)
def quan_lua(c, p, L, col='#8c4a86'):
    """Loose shiny silk trousers with a flowing hem."""
    B = p.body; hi = shift(col, 1.42, -.2); md = shift(col, 1.2, -.1)
    pants(c, p, L, col, .97, 2.0, flare=3.2)
    for k, G in p.legs.items():
        if p.view == 'left' and k == 'F': continue
        z = zl(p, k)+3.3; o = -1.4 if p.view != 'left' else -1.2
        P = [(x+o*(1+.4*i), y+.6) for i, (x, y) in enumerate(along(G, .12, .82))]
        c.stroke(z, P, md, w=2, tf=B); c.stroke(z+.01, along(P, .1, .62), hi, tf=B)
        c.stroke(z, [(x+3.6, y) for x, y in along(G, .55, .9)], md, tf=B)
    c.stroke(3.35, [(-5, -18), (-1, -17.4)], hi, tf=B)
def vay_chu_a(c, p, L, col='#c06a34', but='#ffe6a8'):
    """Buttoned A-line corduroy skirt."""
    s = p.sway*.9
    skirt(c, p, L, col, 10.4, 5, z=7.3, belt='#5a3424', pattern=both(stripes(shift(col, .92), 4, 1, 1, True), hem(shift(col, .86), 1)), det=[('line', [(-1.8, -18), (-2.2+s*.6, -9)], 1)] if front(p) else [])
    if front(p):
        for i in range(3): y = -16.4+i*2.9*p.skirt; c.stroke(7.5, [(.2+s*.2*i, y)]*2, but, w=2, tf=p.body)

# ---------------------------------------------------------------- whole outfits
def ao_tu_than(c, p, L, col='#8a5030', yem='#e23a4c', vay='#2f2838', that='#7cc24a', that2='#ff9ac0'):
    """Northern four-panel dress: open brown gown over a red bodice and black skirt, green and pink sashes."""
    B = p.body; s = p.sway
    skirt(c, p, L, vay, 16, 3.6, z=5.8)
    if front(p):
        w = 6.8 if fem(L) else 7.6
        for k in (-1, 1): c.shape(6.2, [(k*3.4, -20, 1), (k*w, -20, 1), (k*(w+1.6), -12), (k*(w+3)+s*.6, -5, 1), (k*5+s*.6, -4.2, 1), (k*4.4, -12)], col, tf=B, sh=(1, 1))
        torso(c, p, L, yem, z=7, grow=.4, bottom=-18.6, det=[('line', [(-3, -31.4), (0, -29.4), (3, -31.4)], '#fff0d8'), ('px', [(0, -26), (-1, -25), (1, -25), (0, -24)], '#ffd45e')])
        for k in (-1, 1): c.shape(7.2, [(k*3, -33.4), (k*(w-.4), -31), (k*(w+.6), -26), (k*(w-.2), -18.4, 1), (k*3, -18.4, 1), (k*4, -26)], col, tf=B, sh=(1, 1), hl=0)
    elif p.view == 'left':
        c.shape(6.2, [(-3.4, -20, 1), (5.4, -20, 1), (7.4, -12), (9-s, -4.6, 1), (-1.6-s, -4.4, 1), (-2.4, -12)], col, tf=B, sh=(1, 1))
        torso(c, p, L, col, z=7, grow=.8, bottom=-18.6, det=[('poly', [(-9, -34, 1), (-3.6, -33, 1), (-3.8, -18, 1), (-9, -18, 1)], yem)])
    else:
        w = 6.8 if fem(L) else 7.6
        c.shape(6.2, [(-w, -20, 1), (w, -20, 1), (w+1.8, -12), (w+3+s*.6, -5, 1), (s*.6, -3.8), (-w-3+s*.6, -5, 1), (-w-1.8, -12)], col, tf=B, details=[('line', [(0, -19), (s*.6, -4)], 1)])
        torso(c, p, L, col, z=7, grow=.8, bottom=-18.6, det=[('line', [(0, -32), (0, -19)], 1)])
    sleeves(c, p, col, .88, 1.6, flare=.6)
    skirt(c, p, L, that, 2.4, .2, z=8, top=-20.4)
    if front(p):
        c.shape(8.3, [(-1.4, -19, 1), (1, -19, 1), (.6+s, -8, 1), (-3.2+s, -8.6, 1)], that, tf=B, sh=(1, 1), hl=0)
        c.shape(8.2, [(0, -19, 1), (2.4, -19, 1), (4.2+s, -9.6, 1), (1+s, -9, 1)], that2, tf=B, sh=(1, 1), hl=0)
        c.shape(8.4, limb([(0, -19)], [3.4]), that, tf=B, sh=(1, 1), hl=0)
    elif p.view == 'left': c.shape(8.2, [(-5.6, -19, 1), (-3.6, -19, 1), (-3.6-s, -9, 1), (-6.6-s, -9.4, 1)], that2, tf=B, sh=(1, 1), hl=0)
def ao_dai_cach_tan(c, p, L, col='#3fb0a6', tr='#ffd98a', sen='#ff8fb4'):
    """Modern ao dai: knee-length flared tunic, half sleeves, gold piping, big lotus, slim white trousers."""
    B = p.body; s = p.sway
    pants(c, p, L, '#fff8ee', .95, 1.2)
    skirt(c, p, L, col, 11.4, 3.4, z=6, pattern=hem(tr, 1), det=[('line', [(0, -9), (3, -12), (7, -14)], 4)] if front(p) else [])
    torso(c, p, L, col, z=7, bottom=-18.2, det=[('line', [(1, -31), (4.4, -28.4), (6, -25)], tr)] if front(p) else [])
    sleeves(c, p, col, .56, 1.9, flare=1.2, cuff=tr)
    c.shape(18, [(-3.8, -33.6, 1), (3.8, -33.6, 1), (4.4, -29.4, 1), (-4.4, -29.4, 1)] if p.view != 'left' else [(-4.6, -33, 1), (3.6, -33.6, 1), (3.8, -29.6, 1), (-4.8, -29.4, 1)], col, sh=(1, 1), hl=0, tf=B, pattern=hem(tr, 1))
    if p.view != 'up':
        x, y = (-2.4, -14) if front(p) else (-2.6, -14)
        for a, r in ((-72, 5.2), (72, 5.2), (-36, 6), (36, 6), (0, 6.2)):
            t = T(x, y+1.6, a).then(B); c.shape(7.6+abs(60-abs(a))*.001, [(0, 0, 1), (1.7, -r*.5), (0, -r, 1), (-1.7, -r*.5)], R(sen if a else '#ffd2e2', out='#c2487c'), sh=None, hl=0, tf=t)
def ao_ngu(c, p, L, col='#9db4ee', tr='#ffffff'):
    """Button-up pyjamas printed with moons and stars."""
    B = p.body
    f = scatter([(1, 1, '#ffe88a'), (2, 0, '#ffe88a'), (2, 1, '#ffe88a'), (3, 1, '#ffe88a'), (2, 2, '#ffe88a'), (6, 4, '#ffffff')], 9, 7, 4)
    pants(c, p, L, col, .95, 2.4, flare=.6, pattern=both(f, hem(tr, 1)))
    torso(c, p, L, col, z=7, grow=1.5, bottom=-13, pattern=both(f, hem(tr, 1)), det=[('line', [(0, -30), (0, -13)], tr), ('px', [(-1, -25), (-1, -21), (-1, -17)], '#5a6ab8')] if front(p) else [])
    sleeves(c, p, col, .84, 2.6, cuff=tr, pattern=f); collar(c, p, tr, drop=3.6, w=6)
def dam_da_hoi(c, p, L, col='#157a62', kim='#ffe28a'):
    """Floor-length sparkling evening gown: fitted hip, flared train, satin wrap on the shoulders."""
    B = p.body; s = p.sway; k = p.skirt
    f = scatter([(1, 1, kim), (4, 3, '#8af0cc'), (6, 0, '#d8fff0')], 8, 5, 3); y = lambda v: -20+(v+20)*(.72+.28*k)
    if p.view == 'left': pts = [(-5.2, -20.4, 1), (5.2, -20.4, 1), (7, -14), (6.6, y(-9)), (13+s*.4, y(-1.4), 1), (2, y(-.8)), (-8.4-abs(s), y(-1.6), 1), (-6, y(-9)), (-6.2, -14)]
    else:
        w = 6.4 if fem(L) else 7.2; pts = [(-w, -20.4, 1), (w, -20.4, 1), (w+1.2, -14.6), (w+.4, y(-9)), (w+6+s*.6, y(-1.4), 1), (s*.6, y(-.2)), (-w-6+s*.6, y(-1.4), 1), (-w-.4, y(-9)), (-w-1.2, -14.6)]
    c.shape(6, pts, col, tf=B, pattern=f, details=[('line', [(-3, -10), (-6+s*.6, -2)], 1), ('line', [(3, -10), (6+s*.6, -2)], 1), ('line', [(0, -9), (s*.6, -1)], 1)] if p.view != 'left' else [('line', [(0, -10), (5, -2)], 1), ('line', [(-2, -9), (-3, -2)], 1)])
    torso(c, p, L, col, z=7, bottom=-18.6, det=neckline(p, 1), pattern=f); sleeves(c, p, col, .5, 1.6, cuff=kim)
    skirt(c, p, L, kim, 1.8, .2, z=8, top=-20.6)
    if front(p):
        c.shape(8.6, [(-7.6, -31, 1), (-3.4, -33, 1), (7.4, -22), (5.6, -19.4, 1), (-1, -25)], '#2fb08e', tf=B, sh=(1, 1)); c.shape(8.7, limb([(5.6, -20.4)], [3.4]), kim, tf=B, sh=(1, 1), hl=0)
    elif p.view == 'up': bow(c, 12.5, 0, -19, '#2fb08e', B, 1.15)
def phi_hanh_gia(c, p, L, col='#f4f4fa', cam='#ff8a3a', xam='#9aa4ba'):
    """Space suit: puffy white limbs, orange joint rings, chest console, metal neck ring, life-support pack."""
    B = p.body; v = p.view
    pants(c, p, L, col, .9, 3.0)
    for k, G in p.legs.items():
        z = zl(p, k); f = dk if FAR(k) else R
        c.shape(z+3.05, tube(along(G, .5, .6), 9.4), f(cam), sh=(1, 0), hl=0, outline=False, tf=B, clip=c.mask([[B(q) for q in y] for y in limb(along(G, .3, .7), [9]*4)]))
        foot(c, z+4.1, p, k, f(xam), 6.6, 4, .4, grow=.7)
        c.shape(z+4.05, tube(along(G, .74, .92), 9.4), f(xam), sh=(1, 0), hl=0, tf=B)
    torso(c, p, L, col, z=7, grow=1.9, bottom=-12.6, sh=(1, 1)); skirt(c, p, L, xam, 1.8, .4, z=8, top=-17.4)
    sleeves(c, p, col, .84, 3.4)
    for k, A in p.arms.items():
        z = p.zarm.get(k, -12 if FAR(k) else 10); f = dk if FAR(k) else R
        c.shape(z+.25, tube(along(A, .44, .6), 8.4), f(cam), sh=(1, 1), hl=0, outline=False, tf=B, clip=c.mask([[B(q) for q in y] for y in limb(along(A, 0, .84), [8.2]*4)]))
        c.shape(z+.3, limb([A[2]], [5.8]), f(xam), sh=(1, 1), hl=0, tf=B)
    if v == 'left':
        if not getattr(p, 'noback', False): c.shape(9.3, [(4.6, -31), (10.4, -31), (11.6, -28), (11.6, -18), (4.6, -17.6)], xam, sh=(1, 1), tf=B, details=[('line', [(5, -24), (11, -24)], 1), ('px', [(9, -27)], '#ff5050')])
        c.shape(18, [(-6, -33), (5, -33.6), (6.6, -30.4), (3, -28.4), (-4, -28.4), (-6.8, -30)], R(xam), sh=(1, 1), tf=B)
    else:
        c.shape(18, [(-8, -33), (0, -31.6), (8, -33), (7.6, -30), (0, -27.8), (-7.6, -30)], R(xam), sh=(1, 1), tf=B)
        if front(p):
            c.shape(8.4, [(-4.4, -26.6, 1), (4.4, -26.6, 1), (4.4, -20.4, 1), (-4.4, -20.4, 1)], '#5a6484', sh=None, hl=0, tf=B, details=[('px', [(-3, -25), (-3, -23)], '#ff5050'), ('px', [(-1, -25), (-1, -23)], '#ffd23e'), ('line', [(1, -25), (3, -25)], '#7ae0ff'), ('line', [(1, -23), (3, -23)], '#7ae0ff')])
            c.stroke(8.5, [(-7, -29.4), (-6, -29.4)], '#e23a3a', w=2, tf=B)
        elif not getattr(p, 'noback', False):
            c.shape(12.6, [(-6, -30, 1), (6, -30, 1), (6.8, -27), (6.8, -17.6, 1), (-6.8, -17.6, 1), (-6.8, -27)], xam, sh=(1, 1), tf=B, details=[('line', [(0, -29), (0, -18)], 1), ('line', [(-5, -26), (-2, -26)], cam), ('line', [(2, -26), (5, -26)], cam), ('px', [(-4, -21), (4, -21)], '#ff5050')])

# ---------------------------------------------------------------- shoes
def _shoe(p, k): ax, ay = p.legs[k][-1]; return T(ax, ay, p.foot.get(k, 0)).then(p.body), (p.view == 'left' or p.foot.get('side')), (dk if FAR(k) else R)
def guoc_moc(c, p, L, go='#c98a4a', quai='#d8344a'):
    """Wooden clogs with a wide red strap."""
    for k in p.legs:
        z = zl(p, k); t, side, f = _shoe(p, k)
        if side:
            c.shape(z+.5, [(3.8, .2, 1), (-1, 1), (-7, .8, 1), (-7.4, 2), (-6.4, 3.4, 1), (-3, 3.4, 1), (-1.6, 2.8), (.4, 2.8), (1, 3.4, 1), (3.6, 3.4, 1)], f(go), sh=None, hl=1, tf=t)
            c.shape(z+.6, [(-1.8, -1.2, 1), (-4.4, -.4), (-5.4, 1.2, 1), (-1.4, 1.2, 1)], f(quai), sh=(1, 0), hl=0, tf=t)
        else:
            s = 1 if k == 'R' else -1
            c.shape(z+.5, [(-3.8+s*.2, .8, 1), (3.8+s*.2, .8, 1), (3.6+s*.2, 3.4, 1), (-3.6+s*.2, 3.4, 1)], f(go), sh=None, hl=1, tf=t)
            if p.view == 'down': c.shape(z+.6, [(-3.4+s*.2, -1.4), (3.4+s*.2, -1.4), (3.6+s*.2, .8, 1), (-3.6+s*.2, .8, 1)], f(quai), sh=(1, 0), hl=0, tf=t, details=[('px', [(0, -1)], '#ffd45e')])
            else: c.stroke(z+.6, [(-3+s*.2, 0), (3+s*.2, 0)], f(go)[4], tf=t)
def sandal(c, p, L, col='#8a5230', de='#e8c898'):
    """Strappy sandals: crossed straps, ankle strap and a pale sole."""
    for k in p.legs:
        z = zl(p, k); t, side, f = _shoe(p, k); r = f(col); G = p.legs[k]
        P = along(G, .72, .82); c.shape(z+.55, tube(P, 6.6), r, sh=None, hl=0, outline=False, tf=p.body)
        if side:
            c.shape(z+.5, [(3.4, 1.6, 1), (-6.8, 1.6, 1), (-6.8, 3, 1), (3.4, 3, 1)], f(de), sh=None, hl=0, tf=t)
            c.stroke(z+.6, [(-1.4, -1.4), (-3.4, 1.4)], r[3], w=2, tf=t); c.stroke(z+.6, [(-4.8, .2), (-5.2, 1.4)], r[3], w=2, tf=t); c.stroke(z+.6, [(2, -2), (2.4, 1)], r[3], tf=t)
        else:
            c.shape(z+.5, [(-3.6, 1.8, 1), (3.6, 1.8, 1), (3.6, 3, 1), (-3.6, 3, 1)], f(de), sh=None, hl=0, tf=t)
            if p.view == 'down': c.stroke(z+.6, [(-2.8, -1.4), (2.6, 1.2)], r[3], tf=t); c.stroke(z+.6, [(2.6, -1.4), (-2.8, 1.2)], r[3], tf=t); c.stroke(z+.65, [(0, 0), (0, 0)], '#ffd45e', tf=t)
            else: c.stroke(z+.6, [(0, -2), (0, 1.2)], r[3], w=2, tf=t)
def cao_got(c, p, L, col='#f0386a', got='#ffd05a'):
    """Glossy high heels standing on a tall gold heel: the shoe hides the whole foot, the arch is open below it."""
    for k in p.legs:
        z = zl(p, k); t, side, f = _shoe(p, k); r = f(col); G = p.legs[k]
        P = along(G, .60, .70); c.shape(z+.55, tube(P, 6.6), r, sh=None, hl=0, outline=False, tf=p.body)
        if side:
            e = 3 if p.foot.get(k, 0) or p.body.rot else 5.6  # a turned foot already reaches lower
            c.shape(z+4.05, [(1.6, .6, 1), (4.4, .6, 1), (3.9, e, 1), (2.3, e, 1)], f(got), sh=(1, 0), hl=0, tf=t)
            c.shape(z+4.1, [(3.8, -3, 1), (4.4, 0), (3.6, 2.4), (-.6, 3), (-4, e, 1), (-9.6, e, 1), (-9, e-1.6), (-6.4, 1.6), (-3.4, -.6), (-1, 0), (1.4, -1.4)], r, sh=(1, 1), hl=1, tf=t)
        elif p.view == 'down':
            c.shape(z+4.1, [(-3.3, -1.4, 1), (-1.8, .6), (0, 1), (1.8, .6), (3.3, -1.4, 1), (3.5, 1.6), (1.7, 5.4, 1), (-1.7, 5.4, 1), (-3.5, 1.6)], r, sh=(1, 1), hl=1, tf=t, details=[('px', [(-1, 2.4), (-1, 3.4)], '#ffd0e0')])
        else:
            c.shape(z+4.05, [(-1.1, 1, 1), (1.1, 1, 1), (1, 5.6, 1), (-1, 5.6, 1)], f(got), sh=(1, 0), hl=0, tf=t); c.shape(z+4.1, [(-3.1, -2), (3.1, -2), (3.4, .8), (1.8, 2.8), (-1.8, 2.8), (-3.4, .8)], r, sh=(1, 1), hl=1, tf=t)
# ---------------------------------------------------------------- hats
def khan_van(c, p, L, col='#e6b23c', vien='#c23a48'):
    """Wound velvet turban worn with the ao dai."""
    H = p.head; v = p.view
    if v == 'left': pts = [(-15.8, -5.6), (-16.4, -13), (-9, -21.6), (1, -23.8), (11, -21.4), (18, -13.4), (18.4, -4, 1), (13, -8.4), (3, -12.2), (-6, -11), (-12, -6.6)]; d = [[(-14, -9), (-6, -16), (4, -17.6), (17, -8)], [(-15, -13), (-6, -20), (5, -21), (17, -12)]]
    elif v == 'down': pts = [(-18.4, -2.4, 1), (-18.6, -10), (-13.4, -19), (0, -24.6), (13.4, -19), (18.6, -10), (18.4, -2.4, 1), (13.6, -8), (7, -12), (0, -13.4), (-7, -12), (-13.6, -8)]; d = [[(-18, -6), (-9, -15), (0, -17.4), (9, -15), (18, -6)], [(-17, -11), (-9, -18.6), (0, -21), (9, -18.6), (17, -11)]]
    else: pts = [(-18.6, -3, 1), (-18.6, -10), (-13.4, -19), (0, -24), (13.4, -19), (18.6, -10), (18.6, -3, 1), (10, -6), (0, -7), (-10, -6)]; d = [[(-18, -7), (-9, -11.4), (0, -12.4), (9, -11.4), (18, -7)], [(-17, -11), (-9, -17), (0, -18.4), (9, -17), (17, -11)]]
    c.shape(32, pts, col, tf=H, details=[('line', d[0], 1), ('line', [(x, y+1) for x, y in d[0]], 4), ('line', d[1], 2)])
    if v == 'down': c.shape(32.2, [(0, -20.6, 1), (2.6, -17.6, 1), (0, -14.4, 1), (-2.6, -17.6, 1)], vien, sh=(1, 1), tf=H)
def mu_tai_beo(c, p, L, col='#6f8a4e'):
    """Vietnamese floppy bucket hat."""
    H = p.head; v = p.view; x = 1 if v == 'left' else 0
    if v == 'left': brim = [(-14, -10.4), (0, -12), (14, -10.6), (21.4, -4.4), (19.6, -1.8), (10, -4.6), (-2, -5.8), (-13, -5.4), (-21.4, -3), (-23, -5.6)]
    elif v == 'down': brim = [(-13, -10.4), (0, -12), (13, -10.4), (21.6, -4), (21, -.6), (16.4, -2), (9, -5.4), (0, -6.6), (-9, -5.4), (-16.4, -2), (-21, -.6), (-21.6, -4)]
    else: brim = [(-13, -10.4), (0, -11.6), (13, -10.4), (21.6, -4), (21, -.6), (12, -2.6), (0, -3.2), (-12, -2.6), (-21, -.6), (-21.6, -4)]
    c.shape(32, brim, col, tf=H, sh=(1, 1), details=[('line', [(-19, -4), (-10, -8), (0, -9), (10, -8), (19, -4)], 2)])
    c.shape(32.1, [(-16.6+x, -9, 1), (-16+x, -16), (-11.4+x, -21.6), (-5+x, -22.6), (x, -23), (5+x, -22.6), (11.4+x, -21.6), (16+x, -16), (16.6+x, -9, 1), (x, -11)], col, tf=H, details=[('line', [(-17+x, -13), (x, -14.6), (17+x, -13)], 1), ('line', [(-9+x, -20), (x, -21), (9+x, -20)], 2), ('px', [(-7+x, -17), (7+x, -17)], 1)])
    if v == 'down':
        for s in (-1, 1): c.stroke(23.7, [(s*14.8, -2), (s*13.4, 9), (s*3, 16)], '#c9b98a', tf=H)
        c.shape(23.8, limb([(0, 16.6)], [2.6]), '#8a5a34', sh=None, hl=0, tf=H)
def mu_bao_hiem(c, p, L, col='#22b0b8', soc='#ffffff', kinh='#4a4a60'):
    """Motorbike half helmet: glossy shell, racing stripe, short peak, chin strap."""
    H = p.head; v = p.view
    if v == 'left': pts = [(-16.4, -6.4, 1), (-16.2, -14), (-9.4, -22.6), (1, -25), (12, -22.6), (19, -14), (19.4, -1.4, 1), (12, -1.8), (6, -5.6), (-4, -7)]; d = [('poly', [(-16, -13), (-7, -19), (8, -20), (20, -13), (20, -9.6), (8, -15.6), (-6, -14.8), (-17, -9.6)], soc), ('line', [(-8, -21), (-1, -22.8)], '#d8ffff')]
    elif v == 'down': pts = [(-18.8, -2, 1), (-18.6, -12), (-12, -21.6), (0, -25), (12, -21.6), (18.6, -12), (18.8, -2, 1), (13, -6.4), (0, -8), (-13, -6.4)]; d = [('poly', [(-3.4, -26, 1), (3.4, -26, 1), (3.8, -7, 1), (-3.8, -7, 1)], soc), ('line', [(-14, -13), (-11, -18), (-7, -21)], '#d8ffff')]
    else: pts = [(-18.8, -1, 1), (-18.6, -12), (-12, -21.6), (0, -25), (12, -21.6), (18.6, -12), (18.8, -1, 1), (10, 1), (0, 1.6), (-10, 1)]; d = [('poly', [(-3.4, -26, 1), (3.4, -26, 1), (3.8, 3, 1), (-3.8, 3, 1)], soc), ('line', [(-14, -13), (-11, -18), (-7, -21)], '#d8ffff')]
    c.shape(32, pts, col, tf=H, details=d, pattern=hem(kinh, 1), sh=(2, 2))
    if v == 'down': c.shape(32.2, [(-13, -9.6), (0, -11.4), (13, -9.6), (14.6, -5.2), (0, -6.4), (-14.6, -5.2)], kinh, tf=H, sh=(1, 1))
    elif v == 'left': c.shape(32.2, [(-9, -9.6, 1), (-17, -9), (-22.6, -5.6, 1), (-14, -5), (-8, -6, 1)], kinh, tf=H, sh=(1, 1))
    if v == 'down':
        for s in (-1, 1): c.stroke(23.7, [(s*15.2, -2), (s*13.6, 9), (s*5, 15.6)], '#38384a', w=2, tf=H)
        c.stroke(23.7, [(-5, 15.8), (5, 15.8)], '#38384a', w=2, tf=H); c.shape(23.8, limb([(5, 15.6)], [3]), '#ff8a3a', sh=None, hl=0, tf=H)
    elif v == 'left': c.stroke(24.7, [(3, -4), (0, 8), (-6, 14.6)], '#38384a', w=2, tf=H); c.shape(24.8, limb([(-2, 11)], [3]), '#ff8a3a', sh=None, hl=0, tf=H)
def mu_tot_nghiep(c, p, L, col='#343a5c', tua='#ffcf3e'):
    """Graduation cap with a golden tassel."""
    H = p.head; v = p.view
    c.shape(32, [(-15.6, -8, 1), (-15.4, -18, 1), (15.4, -18, 1), (15.6, -8, 1), (0, -10.4 if v != 'up' else -6.4)], shift(col, .82), tf=H, sh=(2, 1))
    c.shape(32.1, [(0, -28.6, 1), (22, -21.4, 1), (0, -13.6, 1), (-22, -21.4, 1)], R(col, li='#6a76b0'), tf=H, sh=(1, 2), hl=1)
    s = {'down': 1, 'left': -1, 'up': -1}[v]
    c.stroke(32.3, [(0, -21.4), (s*9, -20.4), (s*16.6, -18.6), (s*17, -10)], tua, tf=H, smooth=False)
    c.shape(32.4, [(s*17-1.2, -11, 1), (s*17+1.2, -11, 1), (s*17+2.2+p.sway*.6, -4, 1), (s*17-2.2+p.sway*.6, -4, 1)], tua, tf=H, sh=(1, 1), hl=0)
    c.shape(32.3, limb([(0, -21.4)], [2.4]), tua, tf=H, sh=None, hl=0, outline=False)
def hao_quang(c, p, L, col='#ffdc4a'):
    """Floating halo."""
    H = p.head; x = 1 if p.view == 'left' else 0
    q = ring(x, -28.4, 10.4 if p.view != 'left' else 9, 3.6); r = R(col, out='#c07818', li='#fffbd0')
    c.shape(33, limb(q, [2.6]*len(q), False), r, tf=H, sh=(1, 1), hl=1)
    for dx, dy in ((-14, -31), (14, -26)): c.stroke(33.1, [(x+dx, dy)]*2, '#fff3a8', tf=H)

# ---------------------------------------------------------------- glasses
def kinh_sao(c, p, L, col='#d8861e', tr='#ffd63a'):
    if p.view == 'up': return
    H = p.head; pal = {'#': col, 'O': tr, 'o': '#ffffff'}; X, Y = H((0, 0))
    if p.view == 'left':
        c.stamp(22, ["..#...", "..#O#.", "##oOO#", "#OOOO#", ".#OOO#", ".#OO#.", "#O##O#", "##..##"], pal, X-14.4, Y-1)
        c.stroke(22, [(-8, 3.4), (3, 3.4)], col, tf=H, smooth=False); return
    rows = ["....#....", "...#O#...", "####O####", "#OoOOOOO#", ".#OOOOO#.", "..#OOO#..", ".#OO#OO#.", ".#O#.#O#.", ".##...##."]
    for x in (-12, 2): c.stamp(22, rows, pal, X+x+(.5 if x > 0 else 0), Y-1)
    c.stroke(22, [(-3, 2.4), (2.6, 2.4)], col, tf=H, smooth=False)
    for s in (-1, 1): c.stroke(22, [(s*11.6, 2), (s*14.4, 1.6)], col, tf=H, smooth=False)
def kinh_gong_vang(c, p, L, col='#f0b428'):
    """Gold frames with a double top bar and a glint on the lens."""
    if p.view == 'up': return
    H = p.head; X, Y = H((0, 0)); pal = {'#': col, 'd': '#b87818', 'o': '#ffffff'}
    if p.view == 'left':
        c.stamp(22, ["######", "#dddd#", "#...o#", "#..o.#", "#....#", ".#..#.", "..##.."], pal, X-14.6, Y)
        c.stroke(22, [(-8.6, 2.4), (3, 2.4)], col, tf=H, smooth=False)
        return
    for x in (-11, 3): c.stamp(22, ["########", "#dddddd#", "#.....o#", "#....o.#", "#......#", "#......#", ".#....#.", "..####.."], pal, X+x, Y)
    c.stroke(22, [(-3, 2.4), (2.6, 2.4)], col, tf=H, smooth=False)
    for s in (-1, 1):
        c.stroke(22, [(s*11.4, 1.6), (s*14.4, 1.4)], col, tf=H, smooth=False)

# ---------------------------------------------------------------- neck
def khan_ran(c, p, L, a='#ffffff', b='#30303e'):
    """Southern checkered scarf: short loop, two long fringed ends in front."""
    B = p.body; s = p.sway; v = p.view; w = 7.4 if v != 'left' else 6.8
    def chk(img, m, ramp, cc):
        H, W = m.shape; gy = ((np.arange(H)[:, None]-int(cc.oy)) // 2) % 2 == 0; gx = ((np.arange(W)[None, :]-int(cc.ox)) // 2) % 2 == 0
        img[m & gy & gx, :3] = hx(b); img[m & (gy ^ gx), :3] = hx('#a8a8b8')
    tua = both(chk, hem('#ffffff', 1))
    if v == 'down':
        for k in (-1, 1): c.shape(18.9, [(k*2, -30, 1), (k*6.4, -30.4, 1), (k*6.6+s*.6, -(16 if k < 0 else 18.6), 1), (k*2.2+s*.6, -(16 if k < 0 else 18.6), 1)], a, tf=B, sh=None, hl=0, pattern=tua)
    elif v == 'left': c.shape(18.9, [(-6.4, -30, 1), (-2, -30, 1), (-2.4-s, -17, 1), (-7-s, -17, 1)], a, tf=B, sh=None, hl=0, pattern=tua)
    else: c.shape(18.9, [(-5, -30, 1), (5, -30, 1), (0, -23.6, 1)], a, tf=B, sh=None, hl=0, pattern=chk)
    c.shape(19, [(-w, -33), (0, -31.6), (w, -33), (w+.2, -29.4), (0, -27), (-w-.2, -29.4)], a, tf=B, sh=None, hl=0, pattern=chk)
def ca_vat(c, p, L, col='#2f58b8', soc='#ffd45e'):
    """Striped necktie with a crisp white collar."""
    B = p.body; v = p.view
    def st(img, m, ramp, cc):
        H, W = m.shape; g = (np.arange(H)[:, None]-int(cc.oy)-np.arange(W)[None, :]+int(cc.ox)) % 5 == 0; img[m & g, :3] = hx(soc)
    if v == 'up': c.shape(12.6, [(-5, -32), (0, -33), (5, -32), (4.6, -29.6, 1), (-4.6, -29.6, 1)], '#ffffff', sh=(1, 1), hl=0, tf=B); return
    if v == 'left':
        c.shape(12.6, [(-6, -29.4, 1), (-3.4, -29.4, 1), (-3.6, -20, 1), (-5.2, -17, 1), (-7, -20, 1)], col, tf=B, sh=(1, 0), hl=0, pattern=st)
        c.shape(12.7, [(-5.4, -32), (3.4, -33), (3.6, -30), (-3, -28, 1), (-6, -29)], '#ffffff', sh=(1, 1), hl=0, tf=B); return
    c.shape(12.6, [(-1.2, -28.4, 1), (1.4, -28.4, 1), (2.8, -19.4, 1), (0, -15.6, 1), (-2.8, -19.4, 1)], col, tf=B, sh=(1, 0), hl=0, pattern=st)
    for s in (-1, 1): c.shape(12.7, [(s*.4, -30.6, 1), (s*3.6, -33), (s*5.8, -31), (s*3.8, -27.2, 1)], '#ffffff', sh=None, hl=0, tf=B)
    c.shape(12.8, [(-2, -30.4, 1), (2, -30.4, 1), (1.2, -27.2, 1), (-1.2, -27.2, 1)], col, tf=B, sh=(1, 1), hl=0)
def chuoi_ngoc(c, p, L, col='#ffd3e0'):
    """Long strand of round pearls: touching beads share one outline, a bigger one hangs in the middle."""
    B = p.body; v = p.view; r = R(col, out='#a04c78', sh='#f0a4c0')
    path = {'down': [(-6, -31.4), (-6, -27), (-4, -22.8), (0, -20.8), (4, -22.8), (6, -27), (6, -31.4)], 'left': [(-6, -30), (-6.4, -25.6), (-4, -22), (-.4, -24.4), (2.4, -31)], 'up': [(-6, -32), (-3, -30), (0, -29.4), (3, -30), (6, -32)]}[v]
    n = {'down': 9, 'left': 5, 'up': 5}[v]; P = [along(spline(path, False), 0, i/(n-1))[-1] for i in range(n)]; mid = {'down': 4, 'left': 2, 'up': -1}[v]
    c.shape(12.6, [limb([q], [4.2 if i == mid else 2.7])[0] for i, q in enumerate(P)], r, sh=None, hl=0, tf=B, details=[('px', [(x+.8, y+.8) for x, y in P], r[2]), ('px', [(x-.6, y-.6) for x, y in P], '#ffffff')])
# ---------------------------------------------------------------- back
def _wings(c, p, fn):
    """fn(k, X) draws one wing with X mapping wing coordinates to the body; the side view shows one narrowed wing."""
    v = p.view; s = p.sway*.8; z = -30 if v == 'down' else (31.4 if v == 'up' else 24.6); B = p.body
    def X(k):
        def f(x, y, *q): return (k*x*1.3 if v != 'left' else x*.94+3, (y+24)*1.18-25+s*(x/18), *q)
        return f
    for k in ((1,) if v == 'left' else (-1, 1)): fn(z, k, X(k), B)
def canh_rong(c, p, L, col='#c8404a', mang='#ffb050'):
    def one(z, k, X, B):
        c.shape(z, [X(2, -25), X(8, -32), X(13, -36), X(22, -31), X(22.4, -23, 1), X(18.4, -24), X(17.4, -17.6, 1), X(13, -20.6), X(10.4, -15, 1), X(7, -19.4), X(2.4, -20, 1)], mang, tf=B, sh=(1, 1), hl=0)
        for q in ([X(12, -35), X(17.6, -30), X(22, -23.6)], [X(11.4, -34), X(14.6, -27), X(17.2, -18.6)], [X(10.6, -33), X(10.8, -25), X(10.4, -16)]): c.stroke(z+.02, q, R(col)[1], w=1, tf=B)
        a = [X(2, -23), X(6, -30), X(12, -36), X(18, -34), X(22.6, -29.4)]; c.shape(z+.04, limb(a, [4.4, 4, 3.6, 2.8, 1.6]), col, tf=B, sh=(1, 1))
        c.shape(z+.06, [X(10.6, -36.6, 1), X(12.6, -41, 1), X(14, -36, 1)], '#fff0d0', tf=B, sh=None, hl=0)
    _wings(c, p, one)
def canh_tien(c, p, L, col='#d9f7e8', hong='#ffc4e4'):
    def one(z, k, X, B):
        for j, (pts, vein, cl) in enumerate((([X(2, -23), X(9, -23.6), X(16, -18.4), X(17.4, -12.6), X(12, -13.6), X(6, -18)], [X(3, -22.4), X(10, -20), X(16, -14)], hong),
                                             ([X(2, -25), X(5, -34), X(13, -41), X(20, -42), X(21.4, -37), X(16, -29), X(8, -24)], [X(3, -25.6), X(10, -33), X(20, -40.6)], col))):
            r = R(cl, out=shift(cl, .62, .22, '#6a58c0', .25), li='#ffffff'); t = z+.02*j
            c.shape(t, pts, r, tf=B, sh=(1, 1)); c.stroke(t+.005, vein, r[0], tf=B)
            if j:
                c.stroke(t+.005, [X(9, -32), X(11, -36.6)], r[1], tf=B); c.stroke(t+.005, [X(12, -35), X(17, -34.4)], r[1], tf=B); c.shape(t+.006, limb([X(17.6, -38)], [2.6]), '#ffffff', sh=None, hl=0, outline=False, tf=B)
    _wings(c, p, one)
def ao_choang_do(c, p, L, col='#d42a3c', trong='#8e1c34', kim='#ffd04a'):
    """Hero cape."""
    B = p.body; v = p.view; s = p.sway
    if v == 'down':
        c.shape(-25, [(-7, -32), (7, -32), (12, -24), (14+s, -12), (15.4+s*1.4, -3.4, 1), (8+s, -4.6), (s, -3), (-8+s, -4.6), (-15.4+s*1.4, -3.4, 1), (-14+s, -12), (-12, -24)], trong, tf=B, sh=(1, 1), details=[('line', [(k*x, -20), (k*(x+2)+s, -5)], 1) for k in (-1, 1) for x in (10, )])
        c.shape(17.8, [(-8.6, -32), (0, -29.4), (8.6, -32), (9, -28.4), (4, -26.6), (0, -25.8), (-4, -26.6), (-9, -28.4)], col, tf=B, sh=(1, 1)); c.shape(17.9, limb([(0, -27.4)], [3.6]), kim, tf=B, sh=(1, 1), hl=0)
    elif v == 'left':
        c.shape(13, [(-1, -32.4), (5, -33), (8, -28), (10.4-s*.4, -18), (14.4-s*1.6, -3.6, 1), (9-s*1.4, -4.6), (4-s, -3.4, 1), (3.4, -16), (1.4, -26)], col, tf=B, sh=(2, 1), details=[('line', [(5, -27), (7, -14), (9-s, -5)], 2)])
        c.shape(17.8, [(-6, -31.6), (4, -33), (8, -31.4), (7, -27.6), (0, -27), (-5.6, -28)], col, tf=B, sh=(1, 1)); c.shape(17.9, limb([(-4.6, -28.6)], [3]), kim, tf=B, sh=(1, 1), hl=0)
    else:
        c.shape(13, [(-7.6, -33), (7.6, -33), (11.4, -26), (13.4+s*.6, -14), (15.4+s*1.4, -3.4, 1), (8+s, -4.8), (s, -3), (-8+s, -4.8), (-15.4+s*1.4, -3.4, 1), (-13.4+s*.6, -14), (-11.4, -26)], col, tf=B, sh=(2, 1), details=[('line', [(-4, -28), (-6+s*.4, -16), (-7+s, -5)], 2), ('line', [(4, -28), (6+s*.4, -16), (7+s, -5)], 2), ('line', [(0, -27), (s, -4)], 2), ('line', [(-7, -26), (-10+s*.6, -10)], 4)])
        c.shape(13.1, [(-8, -33.4), (0, -32), (8, -33.4), (8.4, -29.6), (0, -27.6), (-8.4, -29.6)], shift(col, .92), tf=B, sh=(1, 1))
def dan_guitar(c, p, L, go='#e09a4a', can='#5a3524'):
    """Acoustic guitar slung across the back."""
    B = p.body; v = p.view
    body = [(-4.4, -8), (0, -9), (4.4, -8), (5.4, -4.4), (4.4, -1.4), (6.6, 2), (6.8, 6), (4, 9), (0, 9.8), (-4, 9), (-6.8, 6), (-6.6, 2), (-4.4, -1.4), (-5.4, -4.4)]
    def guitar(z, t, face=True, neck=-25):
        c.shape(z, [(-1.5, -7, 1), (1.5, -7, 1), (1.3, neck, 1), (-1.3, neck, 1)], can, tf=t, sh=(1, 0), hl=0, details=[('px', [(0, y) for y in range(int(neck)+2, -8, 3)], '#d8b890')])
        c.shape(z+.01, [(-2, neck, 1), (2, neck, 1), (2.6, neck-6, 1), (-2.6, neck-6, 1)], can, tf=t, sh=(1, 1)); 
        for s in (-1, 1): c.stroke(z+.02, [(s*3.4, neck-1.6)]*2, '#ffe9b0', tf=t); c.stroke(z+.02, [(s*3.6, neck-4.4)]*2, '#ffe9b0', tf=t)
        c.shape(z+.03, body, go, tf=t, sh=(1, 1))
        if face: c.shape(z+.04, limb([(0, -1)], [4.4]), '#4a2a20', tf=t, sh=None, hl=0, outline=False); c.stroke(z+.05, [(-2, 5.4), (2, 5.4)], can, w=2, tf=t, smooth=False); c.stroke(z+.06, [(0, -7), (0, 5)], '#fff0d0', tf=t, smooth=False)
    if v == 'down':
        guitar(-25, T(-10.4, -12.4, 62).then(B), False, -33)  # neck out over the shoulder side, below the hair
        c.stroke(12.2, [(6, -31), (0, -25), (-7, -18.4)], '#3a2a30', w=3, tf=B); c.stroke(12.3, [(6, -31), (0, -25), (-7, -18.4)], '#d8485a', w=1, tf=B)
    elif v == 'up':
        guitar(31.2, T(3, -17, -30).then(B), True, -25)
    else:
        t = T(9.4, -19, 14).then(B); n = T(9.4, -19, 14, .62).then(B); guitar(24.6, n, False, -20)
        c.stroke(9.6, [(4, -31), (-2, -27), (-3.4, -21), (3, -17)], '#d8485a', w=2, tf=B)

# ---------------------------------------------------------------- tails
def duoi_tho(c, p, L, col='#ffffff'):
    B = p.body; v = p.view; s = p.sway*.4
    x, y, z = {'down': (10.6, -12.4, -30), 'up': (0, -14.4, 12.6), 'left': (8.4, -14.4, 12.6)}[v]
    c.shape(z, [q for i in range(6) for q in limb([(x+s+2.5*math.cos(i*1.0472), y+2.5*math.sin(i*1.0472))], [4.2])], R(col, out='#9a86a4', sh='#e6d6e6'), tf=B, sh=(2, 2), hl=0, details=[('px', [(x-1, y), (x+1, y+1), (x, y-2)], 2)])
def duoi_cao(c, p, L, col='#f08a3c', chop='#fff4e2'):
    """Big fluffy fox tail with a white tip."""
    v = p.view; s = p.sway*1.4; z = -30 if v == 'down' else 12.6
    pts, tip = {'down': ([(3, -14), (10, -7), (17+s, -8.4), (21+s, -16), (20.6+s, -24), (16.6+s, -30, 1), (14.4+s, -22), (11, -17), (6, -17)], [(24+s, -21), (19+s, -22, 1), (17.6+s, -19, 1), (15.6+s, -22.6, 1), (10+s, -21), (14+s, -34), (24+s, -31)]),
                'left': ([(3, -15), (8, -8), (15, -7+s), (20.6, -13+s), (21, -22+s), (17.4, -29+s, 1), (15, -21+s), (11.6, -16), (6, -17.6)], [(25, -19+s), (19.6, -20+s, 1), (18, -17+s, 1), (16, -20.6+s, 1), (10, -19+s), (14, -33+s), (25, -30+s)]),
                'up': ([(1, -15.4), (-6, -7.4), (-14+s, -6), (-20+s, -13), (-20.4+s, -22), (-16.6+s, -29, 1), (-14+s, -21), (-9, -15), (-3, -18.6)], [(-24+s, -19), (-19+s, -20, 1), (-17.4+s, -17, 1), (-15.4+s, -20.6, 1), (-10+s, -19), (-14+s, -33), (-24+s, -30)])}[v]
    c.shape(z, pts, col, tf=p.body, sh=(2, 2), details=[('poly', tip, chop)])
def duoi_rong(c, p, L, col='#c8404a', gai='#ffc24a', bung='#ffb050'):
    """Thick spiked dragon tail."""
    v = p.view; s = p.sway*1.4; z = -30 if v == 'down' else 12.6
    q = {'down': [(3, -14), (9, -6.6), (17+s*.5, -6.4), (21+s, -14), (19.6+s, -21)], 'left': [(3, -15), (9, -7), (16.6, -6.6+s*.5), (21, -13+s), (20, -20.6+s)], 'up': [(0, -15.6), (-7, -7), (-15+s*.5, -6.4), (-20+s, -13), (-19+s, -20.6)]}[v]
    P = spline(q, False, 5); n = len(P); w = [7.4-5.0*i/(n-1) for i in range(n)]; f = -1 if v == 'up' else 1
    for i in (5, 9, 13, 16):
        (x0, y0), (x1, y1) = P[i-1], P[i+1]; d = math.hypot(x1-x0, y1-y0) or 1; nx, ny = -f*(y1-y0)/d, f*(x1-x0)/d; o = w[i]/2; x, y = P[i]; tx, ty = (x1-x0)/d, (y1-y0)/d
        c.shape(z-.02, [(x-tx*2+nx*(o-1), y-ty*2+ny*(o-1), 1), (x+nx*(o+3.2), y+ny*(o+3.2), 1), (x+tx*2+nx*(o-1), y+ty*2+ny*(o-1), 1)], gai, tf=p.body, sh=None, hl=0)
    c.shape(z, limb(P, w), col, tf=p.body, sh=(1, 1))
    x, y = P[-1]; c.shape(z+.02, [(x-3.4, y+1.4, 1), (x-1.4*f, y-6, 1), (x+3.4, y+1.4, 1), (x, y+.2)], gai, tf=p.body, sh=(1, 1), hl=0)

# ---------------------------------------------------------------- Christmas
DO, TRANG, XANH = '#dc2f3a', '#ffffff', '#2f8a4e'
def fur(c, z, pts, w, tf, n=6, col=TRANG):
    """Fluffy white trim: a row of overlapping tufts along pts."""
    P = spline(pts, False) if len(pts) > 2 else list(pts)
    q = [along(P, i/(n-1), i/(n-1))[0] for i in range(n)]
    c.shape(z, [b for i, a in enumerate(q) for b in limb([a], [w+(.7 if i % 2 else 0)])]+tube(P, w*.8), R(col, out='#8c86a8', sh='#dfe2f0'), sh=(1, 1), hl=0, tf=tf)
def waist_w(p, L): return (5.2 if fem(L) else 5.7) if p.view == 'left' else (6.8 if fem(L) else 7.6)
def fur_ring(c, z, G, t, w, tf, far=False):
    """Fur cuff across a sleeve, leg or boot at fraction t of the limb."""
    (x0, y0), (x1, y1) = along(G, max(t-.05, 0), min(t+.05, 1))[::len(along(G, max(t-.05, 0), min(t+.05, 1)))-1]
    d = math.hypot(x1-x0, y1-y0) or 1; nx, ny = -(y1-y0)/d*w/2, (x1-x0)/d*w/2; x, y = (x0+x1)/2, (y0+y1)/2
    fur(c, z, [(x-nx, y-ny), (x+nx, y+ny)], 2.8, tf, 4, '#d8d8ea' if far else TRANG)
def non_noel(c, p, L, col=DO):
    """Santa hat: floppy tip with a pompom, fluffy band."""
    H = p.head; v = p.view; t = H if v != 'up' else FX(H)
    c.shape(32, [(-16.4, -9, 1), (-15, -17), (-8, -24.6), (2, -29), (12, -28), (19, -21.6), (22.6, -13, 1), (18.6, -11.4, 1), (16.6, -9, 1), (0, -10)], col, tf=t, details=[('line', [(6, -24), (12, -22), (17, -15)], 1), ('line', [(2, -26), (8, -24.6)], 2), ('line', [(-9, -20), (-3, -24.6)], 4)])
    band = [(-17, -8), (-9, -10.4), (0, -11.4), (9, -10.4), (17, -8)] if v != 'up' else [(-17, -8.4), (-9, -8), (0, -7.8), (9, -8), (17, -8.4)]
    fur(c, 32.1, band, 5.6, H, 11)
    c.shape(32.2, [b for i in range(6) for b in limb([(21+1.8*math.cos(i*1.0472), -9.4+1.8*math.sin(i*1.0472))], [4.4])], R(TRANG, out='#8c86a8', sh='#dfe2f0'), sh=(2, 1), hl=0, tf=t)
def sung_tuan_loc(c, p, L, col='#a8703e'):
    """Antler headband with a holly sprig."""
    H = p.head; v = p.view
    a = [(-15.6, -11), (-9, -17.6), (0, -19.8), (9, -17.6), (15.6, -11)] if v != 'left' else [(1, -19.8), (2, -12), (2, -5)]
    c.stroke(31.4, a, DO, w=2, tf=H)
    for k in ((-1, 1) if v != 'left' else (1,)):
        x = 7.4 if v != 'left' else 1; X = lambda q: [(k*(x+a), b) for a, b in q]
        c.shape(31.5, limb(X([(0, -17), (2, -23), (7, -28), (7.4, -33)]), [3.4, 3.2, 2.8, 2])+limb(X([(1.6, -22.4), (-2.4, -27), (-2, -30.6)]), [2.8, 2.4, 2])+limb(X([(5, -26.4), (11, -27.4), (12.6, -30.4)]), [2.6, 2.2, 1.8]), col, sh=(1, 1), tf=H)
    x = {'down': 0, 'left': 1, 'up': 0}[v]
    if v != 'up':
        for k in (-1, 1): c.shape(33, [(x, -18, 1), (x+k*3, -21), (x+k*7, -19.4, 1), (x+k*3.4, -16.4)], XANH, sh=(1, 1), hl=0, tf=H)
        c.shape(33.1, limb([(x, -18.6)], [3.8]), DO, sh=(1, 1), hl=0, tf=H)
def tai_che(c, p, L, col=TRANG, day='#58b8c8'):
    """Fluffy winter earmuffs on a thin band."""
    H = p.head; v = p.view; r = R(col, out='#7e7aa6', sh='#d4def0')
    if v == 'left': arc = [(1, -21), (2.6, -12), (3, -2)]; cs = [(3.4, 4.4)]
    else: arc = [(-17.8, 0), (-16, -12.6), (-8.6, -19.8), (0, -21.4), (8.6, -19.8), (16, -12.6), (17.8, 0)]; cs = [(-17.6, 4.4), (17.6, 4.4)]
    c.stroke(31, arc, R(day)[0], w=3, tf=H); c.stroke(31.05, arc, day, w=1, tf=H)
    for x, y in cs:
        c.shape(31.1, [b for i in range(8) for b in limb([(x+3.4*math.cos(i*math.pi/4), y+3.6*math.sin(i*math.pi/4))], [4.6])]+limb([(x, y)], [7]), r, sh=(2, 2), hl=0, tf=H, details=[('px', [(x-2, y-1), (x+1, y+2), (x+1, y-3), (x-1, y+3)], 2)])
def ao_len_noel(c, p, L, col=XANH):
    """Christmas jumper: fir green, red ribbing, white fair-isle band and a little tree."""
    B = p.body; wv = p.view
    def knit(img, m, ramp, cc):
        band(img, m, cc, p, -18.4, 6, DO); band(img, m, cc, p, -26, 1, TRANG); band(img, m, cc, p, -19.6, 1, TRANG)
    det = [('px', [(x+.5, -27.5+(1 if i % 2 else 0)) for i, x in enumerate(range(-9, 9))], TRANG)]
    if wv != 'left': det += [('px', [(.5, -24.5)], '#ffd84a'), ('px', [(.5, -23.5), (-.5, -22.5), (.5, -22.5), (1.5, -22.5), (-1.5, -21.5), (-.5, -21.5), (.5, -21.5), (1.5, -21.5), (2.5, -21.5)], TRANG), ('px', [(-3.5, -23.5), (4.5, -23.5)], '#ff8a94')]
    torso(c, p, L, col, grow=1.4, bottom=-14.4, det=det, pattern=knit)
    sleeves(c, p, col, .88, 2.5, cuff=DO)
    loop_collar(c, p, DO, z=18, w=6.4, y=-32.4, h=4)
def _belt(c, p, L, z, y=-19.4, col='#33303e'):
    B = p.body; w = waist_w(p, L)+1.4
    c.shape(z, [(-w, y, 1), (w, y, 1), (w, y+2.8, 1), (-w, y+2.8, 1)], col, sh=None, hl=0, tf=B)
    if front(p): c.shape(z+.1, [(-2, y-.6, 1), (2.4, y-.6, 1), (2.4, y+3.2, 1), (-2, y+3.2, 1)], '#ffd04a', sh=None, hl=0, tf=B, details=[('poly', [(-.8, y+.7, 1), (1.2, y+.7, 1), (1.2, y+2, 1), (-.8, y+2, 1)], '#33303e')])
def bo_ong_gia_noel(c, p, L, col=DO):
    """Santa suit: red coat with fur front, hem, collar and cuffs, wide belt, red trousers."""
    B = p.body; w = waist_w(p, L)
    pants(c, p, L, col, .95, 2.6)
    for k, G in p.legs.items(): fur_ring(c, zl(p, k)+3.3, G, .84, 7.4, B, FAR(k))
    torso(c, p, L, col, z=7, grow=1.7, bottom=-13)
    if front(p): fur(c, 7.6, [(0, -30), (0, -14)], 3, B, 7)
    fur(c, 7.8, [(-w-1.2, -13), (0, -12.6), (w+1.2, -13)], 3.2, B, 8)
    _belt(c, p, L, 8.2); sleeves(c, p, col, .82, 2.9)
    for k, A in p.arms.items(): fur_ring(c, p.zarm.get(k, -12 if FAR(k) else 10)+.3, A, .82, 6, B, FAR(k))
    cw = 7.4 if p.view != 'left' else 6; fur(c, 18, [(-cw, -31.4), (0, -29.4), (cw, -31.4)], 4.4, B, 7)
def vay_ba_noel(c, p, L, col=DO):
    """Mrs Claus dress: flared red skirt and capelet with fur edges, green bow."""
    B = p.body; s = p.sway*.9; y = -19.6+11*p.skirt
    skirt(c, p, L, col, 11, 6, z=6, pleats=5)
    if p.view == 'left': l, r = -10.2-abs(p.sway)*.9, 10.2+abs(p.sway)*.9
    else: w = 12.4 if fem(L) else 13.2; l, r = -w+s*.6, w+s*.6
    fur(c, 6.3, [(l, y-.6), ((l+r)/2, y+.8), (r, y-.6)], 3.4, B, 11)
    torso(c, p, L, col, z=7, bottom=-18.4); sleeves(c, p, col, .84, 1.8)
    for k, A in p.arms.items(): fur_ring(c, p.zarm.get(k, -12 if FAR(k) else 10)+.3, A, .84, 5, B, FAR(k))
    _belt(c, p, L, 8, -20.4)
    w = 8.6 if p.view != 'left' else 6.8
    c.shape(12, [(-w+2.4, -33), (w-2.4, -33), (w+.4, -28), (0, -25.8), (-w-.4, -28)], col, tf=B, sh=(1, 1)); fur(c, 12.1, [(-w-.4, -27.4), (0, -25.2), (w+.4, -27.4)], 2.8, B, 9)
    if front(p): bow(c, 18.2, 0, -29, XANH, B, .9)
def bo_tuan_loc(c, p, L, col='#9c5f38', be='#f7e2c0', mong='#4a3230'):
    """Reindeer onesie: dappled back, cream belly, dark hooves, short tail, red collar with a bell."""
    B = p.body; v = p.view
    dom = lambda *q: [('px', [a for x, y in q for a in ((x, y), (x+1, y), (x, y+1), (x+1, y+1))], '#fff2dc')]
    pants(c, p, L, col, .93, 3)
    det = [('poly', [(-4.4, -26), (4.4, -26), (5, -18), (0, -13), (-5, -18)], be)] if front(p) else dom((-4, -26), (2, -24), (-2, -20), (4, -19)) if v == 'up' else [('poly', [(-9, -30, 1), (-3.8, -28), (-3.4, -18), (-5, -12, 1), (-9, -12, 1)], be)]+dom((3, -25), (3, -18))
    torso(c, p, L, col, grow=2, bottom=-12, det=det); sleeves(c, p, col, .84, 2.6)
    for k, A in p.arms.items():
        r = (dk if FAR(k) else R)(mong); c.shape(p.zarm.get(k, -12 if FAR(k) else 10)+.3, limb([A[2]], [5.4]), r, sh=(1, 1), hl=0, tf=B)
    for k in p.legs: foot(c, zl(p, k)+4, p, k, (dk if FAR(k) else R)(mong), 6.2, 3.6, .2, grow=.5)
    if v != 'down':
        x = 0 if v == 'up' else 8.4; c.shape(12.5, [(x-2.4, -17), (x+2.4, -17), (x+3, -13), (x, -10.4, 1), (x-3, -13)], col, tf=B, sh=(1, 1)); c.shape(12.55, [(x-1.4, -14), (x+1.4, -14), (x, -11, 1)], be, tf=B, sh=None, hl=0, outline=False)
    w = 7.4 if v != 'left' else 6.4
    c.shape(18, [(-w, -32.6), (0, -31), (w, -32.6), (w, -29.8), (0, -27.6), (-w, -29.8)], DO, tf=B, sh=(1, 1), hl=0)
    if v != 'up': x = 0 if v == 'down' else -4.6; c.shape(18.1, limb([(x, -26.6)], [5]), '#ffd04a', tf=B, sh=(1, 1), details=[('px', [(x, -26), (x, -25)], '#7a4a1e')])
def khan_noel(c, p, L, col=XANH):
    """Fir-green knitted scarf with snowflakes and big white pompoms on the ends."""
    B = p.body; v = p.view; s = p.sway; w = 8 if v != 'left' else 7
    f = scatter([(1, 0, TRANG), (0, 1, TRANG), (1, 1, '#ffd0d4'), (2, 1, TRANG), (1, 2, TRANG)], 5, 4, 2)
    pom = R(TRANG, out='#8c86a8', sh='#dfe2f0')
    ends = {'down': [(-4, -17), (4, -20)], 'up': [(-3.6, -21), (3.6, -18.6)], 'left': [(5.6, -19)]}[v]
    for x, y in ends:
        X = x+(s*.6 if v != 'left' else -s*1.2); c.shape(18.9, [(x-2.2, -30, 1), (x+2.2, -30, 1), (X+2.4, y, 1), (X-2.4, y, 1)], col, tf=B, sh=(1, 0), hl=0, pattern=both(f, hem(DO, 2)))
        c.shape(18.95, [b for i in range(5) for b in limb([(X+1.3*math.cos(i*1.2566), y+1.6+1.3*math.sin(i*1.2566))], [3])], pom, tf=B, sh=(1, 1), hl=0)
    c.shape(19, [(-w, -33.4), (0, -32), (w, -33.4), (w+.6, -29), (0, -26.4), (-w-.6, -29)], col, tf=B, sh=(1, 1), pattern=f)
def bot_long(c, p, L, col='#d89a62', de='#6a4432'):
    """Snow boots with a thick fluffy cuff and pompom laces."""
    for k, G in p.legs.items():
        z = zl(p, k); f = dk if FAR(k) else R; P = along(G, .56, .95)
        c.shape(z+4, tube(P, 7.6), f(col), sh=(1, 0), tf=p.body)
        def sole(img, m, ramp, cc, d=f(de)): b = m & ~sft(m, 0, -1); img[b, :3] = d[3]
        t = foot(c, z+4.1, p, k, f(col), 6.6, 3.8, .3, grow=.6, pattern=sole)
        fur_ring(c, z+4.3, G, .5, 7, p.body, FAR(k))
        if p.view != 'up':
            x = -2.6 if p.view == 'left' else 0; c.shape(z+4.35, limb([(x, -.8)], [2.6]), f(TRANG), sh=None, hl=0, tf=t)

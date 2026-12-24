"""Clothes, shoes, hats and accessories. Every piece follows the pose (sleeves follow arms, trousers follow legs), so
it works in every direction, walk frame and action. fn(c, p, look, **options)."""
import math
from engine import *
from body import torso_pts, foot

class FX:
    def __init__(s, t): s.t = t; s.rot = t.rot
    def __call__(s, p): return s.t((-p[0], *p[1:]))
def dk(r): r = R(r); return R(r[2], out=r[0], sh=r[1])
def fem(L): return L['female']
FAR = lambda k: k == 'F'
def zl(p, k): return p.zleg.get(k, -8 if FAR(k) else 0)

# ---------------------------------------------------------------- patterns (recolour inside a mask)
def stripes(col, step=4, w=2, off=0, vert=False):
    rp = R(col)
    def f(img, m, ramp, c):
        H, W = m.shape; g = (np.arange(W)[None, :]-int(c.ox) if vert != bool(getattr(c, 'turn', 0)) else np.arange(H)[:, None]-int(c.oy))
        q = m & (((g+off) % step) < w); s = (img[..., :3] == ramp[2]).all(-1) | (img[..., :3] == ramp[1]).all(-1)
        img[q & ~s, :3] = rp[3]; img[q & s, :3] = rp[2]
    return f
def dots(col, dx=5, dy=4):
    col = hx(col)
    def f(img, m, ramp, c):
        ys, xs = np.where(m)
        for y, x in zip(ys, xs):
            r = (y-int(c.oy)) // dy
            if (y-int(c.oy)) % dy == 0 and (x-int(c.ox)+(r % 2)*(dx//2+1)) % dx == 0: img[y, x, :3] = col
    return f
def plaid(col, col2=None):
    a, b = hx(col), hx(col2 or col)
    def f(img, m, ramp, c):
        H, W = m.shape; gy = (np.arange(H)[:, None]-int(c.oy)) % 5 == 0; gx = (np.arange(W)[None, :]-int(c.ox)) % 5 == 2
        img[m & (gy ^ gx), :3] = a; img[m & gy & gx, :3] = b
    return f
def flowers(col, cen='#ffe07a', dx=7, dy=6):
    a, b = hx(col), hx(cen)
    def f(img, m, ramp, c):
        ys, xs = np.where(m); H, W = m.shape
        for y, x in zip(ys, xs):
            r = (y-int(c.oy)) // dy
            if (y-int(c.oy)) % dy == 2 and (x-int(c.ox)+(r % 2)*3) % dx == 1:
                for u, v in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if 0 <= y+v < H and 0 <= x+u < W and m[y+v, x+u]: img[y+v, x+u, :3] = a
                img[y, x, :3] = b
    return f
def hem(col, w=2):
    """Bottom band of the piece."""
    rp = R(col)
    def f(img, m, ramp, c):
        b = m & ~below(m, w, c); img[b, :3] = rp[3]; img[b & ~sft(m, -1, 0), :3] = rp[2]
    return f
def both(*fs):
    def f(*a):
        for g in fs:
            if g: g(*a)
    return f

# ---------------------------------------------------------------- building blocks
def sleeves(c, p, col, t=.86, grow=1.6, flare=0, cuff=None, pattern=None, z=.2, puff=False, t0=0.0, sh=(1, 1)):
    for k, A in p.arms.items():
        rp = dk(col) if FAR(k) else R(col); zz = p.zarm.get(k, -12 if FAR(k) else 10)+z
        P = along(A, t0, t); n = len(P)
        w = [4.8+grow+(flare*i/(n-1) if n > 1 else 0) for i in range(n)]
        if puff: w = [7.4]*n
        m = c.shape(zz, limb(P, w, end=puff), rp, sh=sh, tf=p.body, pattern=pattern)
        if cuff: c.shape(zz+.02, limb(along(A, max(t-.16, 0), t), [w[-1]+2]*2, False), dk(cuff) if FAR(k) else cuff, sh=(1, 1), hl=0, outline=False, tf=p.body, clip=m & ~c.mask([[p.body(q) for q in y] for y in limb(along(A, 0, max(t-.18, .01)), [w[-1]+2]*2)]) if t > .3 else m)

def torso(c, p, L, col, z=7, grow=.7, bottom=-14, hip=0, det=(), pattern=None, sh=(2, 1)):
    c.shape(z, torso_pts(p.view, fem(L), grow, bottom, hip), col, tf=p.body, details=list(det), pattern=pattern, sh=sh)

def pants(c, p, L, col, t=.93, grow=1.4, flare=0, cuff=None, pattern=None, waist=None, z=3):
    B = p.body
    for k, G in p.legs.items():
        rp = dk(col) if FAR(k) else R(col); zz = zl(p, k)+z
        P = along(G, 0, t); n = len(P); w = [6.4+grow-.6*i/(n-1)+flare*i/(n-1) for i in range(n)]
        m = c.shape(zz, limb(P, w, end=False), rp, sh=(1, 0), tf=B, pattern=pattern, hl=0)
        if cuff: c.shape(zz+.02, limb(along(G, t-.14, t), [w[-1]+2]*2, False), dk(cuff) if FAR(k) else cuff, sh=(1, 0), hl=0, tf=B, outline=False, clip=m & ~c.mask([[B(q) for q in y] for y in limb(along(G, 0, t-.2), [w[-1]+2], False)]))  # only the hem, also on a bent knee
    if p.view == 'left':
        w = 5.0 if fem(L) else 5.4
        pts = [(-w-.4, -19.5), (w+.4, -19.5), (w+.8, -14), (w-.4, -11.6), (-w+.4, -11.6), (-w-.8, -14)]
    else:
        w = 6.4 if fem(L) else 7.2
        pts = [(-w, -19.5), (w, -19.5), (w+.8, -14), (w+.6, -11.4, 1), (.6, -11.4, 1), (0, -12.4), (-.6, -11.4, 1), (-w-.6, -11.4, 1), (-w-.8, -14)]
    c.shape(z+.1, pts, col, sh=(2, 0), tf=B, pattern=pattern, hl=0, details=([('line', [(0, -18), (0, -12)], 2)] if p.view != 'left' else []))
    if waist: c.shape(z+.2, [(x, max(y, -19.5) if i < 2 else -17.4) for i, (x, y) in enumerate([(-w, -19.5), (w, -19.5), (w+.3, -17), (-w-.3, -17)])], waist, sh=None, hl=0, outline=False, tf=B)

def skirt(c, p, L, col, length=9.4, flare=4.5, z=7.3, outline=True, top=-19.6, pattern=None, pleats=0, scallop=False, det=(), wav=0, hl=0, belt=None, sh=(2, 2)):
    B = p.body; s = p.sway*.9; y1 = top+length*p.skirt
    if p.view == 'left':
        w = 5.4 if fem(L) else 5.8; f = flare*.8; stride = abs(p.sway)*length*.08
        l, r, tw = (-w-f-stride, y1), (w+f+stride, y1), w-.2
    else:
        w = 6.6 if fem(L) else 7.4; f = flare; l, r, tw = (-w-f+s*.6, y1), (w+f+s*.6, y1), w-.4
    n = scallop or 0
    bot = []
    if n:
        for i in range(n+1):
            x = r[0]+(l[0]-r[0])*i/n; bot.append((x, y1-1, 1))
            if i < n: bot.append((r[0]+(l[0]-r[0])*(i+.5)/n, y1+1.6))
    else: bot = [(r[0], y1-1, 1), (r[0]*.5, y1+.6), (0, y1+1), (l[0]*.5, y1+.6), (l[0], y1-1, 1)]
    pts = [(-tw, top, 1), (tw, top, 1), (tw+f*.45, top+(y1-top)*.4)]+bot+[(-tw-f*.45, top+(y1-top)*.4)]
    d = list(det)
    if pleats:
        for i in range(1, pleats):
            q = i/pleats; d.append(('line', [(-tw+2*tw*q, top+1.5), (l[0]+(r[0]-l[0])*q, y1+.6)], 2))
    c.shape(z, pts, col, sh=sh, hl=hl, tf=B, details=d, pattern=pattern, outline=outline)
    if belt: c.shape(z+.3, [(-tw-.2, top-.6, 1), (tw+.2, top-.6, 1), (tw+.6, top+1.6, 1), (-tw-.6, top+1.6, 1)], belt, sh=None, hl=0, tf=B)

def bow(c, z, x, y, col, tf, s=1.0, tails=True):
    if tails: c.shape(z, [(x-.6, y, 1), (x+.6, y, 1), (x+2.6*s, y+4.6*s, 1), (x+.4*s, y+3*s), (x-.4*s, y+3*s), (x-2.6*s, y+4.6*s, 1)], col, sh=(1, 1), hl=0, tf=tf)
    c.shape(z+.01, [(x, y-1*s, 1), (x+4.6*s, y-3*s), (x+4.8*s, y+2.2*s), (x, y+1*s, 1), (x-4.8*s, y+2.2*s), (x-4.6*s, y-3*s)], col, sh=(1, 1), tf=tf)
    c.shape(z+.02, limb([(x, y)], [2.4*s]), R(R(col)[1]), sh=None, hl=0, tf=tf, outline=False)

def collar(c, p, col, z=8, drop=4.4, w=6.6):
    if p.view == 'down':
        for s in (-1, 1): c.shape(z, [(0, -31.4, 1), (s*3.4, -33.6), (s*w, -31), (s*(w-1.4), -31.4+drop), (s*2.6, -31.6+drop, 1)], col, sh=(1, 1), hl=0, tf=p.body)
    elif p.view == 'left': c.shape(z, [(-4.6, -32), (4.4, -33), (5.4, -31+drop*.6), (0, -31.4+drop), (-5.6, -30+drop*.6)], col, sh=(1, 1), hl=0, tf=p.body)
    else: c.shape(z, [(-w, -32), (0, -33.6), (w, -32), (w-.6, -31+drop, 1), (-w+.6, -31+drop, 1)], col, sh=(1, 1), hl=0, tf=p.body)

def front(p): return p.view == 'down'
def neckline(p, col=2, v=False):
    if p.view != 'down': return []
    return [('line', [(-3, -31.6), (0, -28.6 if v else -30), (3, -31.6)], col)]

# ---------------------------------------------------------------- tops
def ba_lo(c, p, L, col='#f6f2ea'): torso(c, p, L, col, grow=.4, bottom=-16.6, det=neckline(p))
def ao_thun(c, p, L, col='#ffffff', pat=None, print_=None, trim=None):
    torso(c, p, L, col, bottom=-15.4, det=neckline(p), pattern=pat); sleeves(c, p, col, .46, pattern=pat, cuff=trim)
    if front(p) and print_ == 'tim': c.shape(8, [(0, -23, 1), (2.6, -26), (4, -24), (0, -19.8, 1), (-4, -24), (-2.6, -26)], '#ff5d78', sh=(1, 1), hl=0, outline=False, tf=p.body)
    if front(p) and print_ == 'sao': c.shape(8, [q for i in range(5) for q in ((5.4*math.sin(i*1.2566), -22.6-5.4*math.cos(i*1.2566), 1), (2.4*math.sin(i*1.2566+.628), -22.6-2.4*math.cos(i*1.2566+.628), 1))], '#ffd24a', sh=None, hl=0, outline=False, tf=p.body)
def ao_len(c, p, L, col='#e88a6a', pat=None):
    torso(c, p, L, col, grow=1.3, bottom=-14.6, det=neckline(p), pattern=both(pat, hem(shift(col, .88), 2)))
    sleeves(c, p, col, .86, 2.4, cuff=shift(col, .88), pattern=pat)
def hoodie(c, p, L, col='#7aa7d8', tim=None):
    B = p.body; rib = tim or shift(col, .86); torso(c, p, L, col, grow=1.4, bottom=-14.2, pattern=hem(rib, 2)); sleeves(c, p, col, .86, 2.6, cuff=rib)
    if front(p):
        if tim: c.shape(7.5, [(0, -21.4, 1), (2.8, -23.6), (5, -21.4), (0, -15.8, 1), (-5, -21.4), (-2.8, -23.6)], R(tim, out=R(col)[1]), sh=(1, 1), hl=0, tf=B)
        else: c.shape(7.5, [(-4, -21.6, 1), (4, -21.6, 1), (5.4, -16.6, 1), (-5.4, -16.6, 1)], R(R(col)[2], out=R(col)[1]), sh=None, hl=0, tf=B)
        c.shape(18, [(-8, -33), (0, -29), (8, -33), (6.6, -29), (0, -26.6), (-6.6, -29)], col, sh=(1, 1), tf=B)
        c.stroke(18.5, [(-2, -27), (-2.2, -23)], '#ffffff', tf=B); c.stroke(18.5, [(1.6, -27), (1.8, -23)], '#ffffff', tf=B)
    elif p.view == 'left': c.shape(18, [(-5, -32), (3, -33), (9.4, -32), (9, -27), (4, -25.4), (-2, -28)], col, sh=(1, 1), tf=B)
    else: c.shape(19, [(-8, -33), (8, -33), (7.4, -27), (0, -23), (-7.4, -27)], col, tf=B, details=[('line', [(-4, -31), (0, -27.6), (4, -31)], 2)])
def so_mi(c, p, L, col='#ffffff', tie=None, sleeve=.86, pat=None, vest=None):
    torso(c, p, L, col, bottom=-15.4, pattern=pat, det=[('line', [(0, -30), (0, -15)], 2), ('px', [(1, -26), (1, -22), (1, -18)], 1)] if front(p) else [])
    sleeves(c, p, col, sleeve, 1.7, cuff=shift(col, .94), pattern=pat)
    if vest: torso(c, p, L, vest, z=7.4, grow=.8, bottom=-14.6, pattern=None, det=[('poly', [(-3.4, -34), (3.4, -34), (0, -24, 1)], R(col)[3]), ('px', [(0, -21), (0, -18)], '#ffe07a')] if front(p) else [])
    collar(c, p, col, drop=3.2, w=5.4)
    if tie == 'no' and front(p): bow(c, 9, 0, -28.2, '#c83a4a', p.body, .75, False)
    if tie == 'cavat' and front(p): c.shape(9, [(-1.2, -29.6), (1.2, -29.6), (2, -21), (0, -18.4, 1), (-2, -21)], '#3a5a9a', sh=(1, 0), hl=0, tf=p.body)
def thuy_thu(c, p, L, col='#ffffff', navy='#34508c', red='#d83a4a'):
    torso(c, p, L, col, bottom=-16); sleeves(c, p, col, .5, 2.2, cuff=navy); collar(c, p, navy, drop=5.4, w=7.6)
    if front(p): bow(c, 9, 0, -26.6, red, p.body, .9)
def khoac(c, p, L, col='#c8915a', inner='#fff4e0', trim=None, bottom=-13.4, but=True, kieu=None):
    """Open jacket. kieu: jean (collar, chest pockets), long (fleece collar and cuffs), len (knitted cardigan)."""
    torso(c, p, L, inner, z=7, bottom=-15.4); 
    pat = hem(trim, 2) if trim else None
    if kieu == 'len': pat = both(stripes(shift(col, .93), 3, 1, 0, True), pat)
    if front(p):
        for s in (-1, 1):
            w = 8.6 if fem(L) else 9.2
            c.shape(9, [(s*2.6, -33), (s*(w-1), -31), (s*w, -25), (s*(w-.4), bottom, 1), (s*2.4, bottom, 1), (s*2.2, -24)], col, tf=p.body, sh=(1, 1), pattern=pat)
        if but: c.stroke(9.2, [(-3.6, -22), (-3.6, -21)], '#ffe9b0', tf=p.body); c.stroke(9.2, [(-3.6, -18), (-3.6, -17)], '#ffe9b0', tf=p.body)
    else:
        det = [('poly', [(-9, -34, 1), (-3.8, -33, 1), (-4.2, bottom, 1), (-9, bottom, 1)], R(inner)[3])] if p.view == 'left' else [('line', [(0, -30), (0, bottom)], 2)]
        torso(c, p, L, col, z=9, grow=1.2, bottom=bottom, det=det, pattern=pat)
    sleeves(c, p, col, .86, 2.4, cuff=inner if kieu == 'long' else trim); B = p.body; lt = shift(col, 1.18, -.12)
    if kieu == 'jean':
        collar(c, p, lt, z=12.4, drop=3.6, w=6.4)
        if front(p):
            for s in (-1, 1): c.shape(9.3, [(s*3.4, -25, 1), (s*7.4, -25, 1), (s*7.4, -22.6, 1), (s*5.4, -21.2, 1), (s*3.4, -22.6, 1)], R(lt, out=R(col)[1]), sh=None, hl=0, tf=B); c.stroke(9.4, [(s*5.4, -22.6)]*2, '#ffd45e', tf=B)
        elif p.view == 'up': c.stroke(9.4, [(-6, -25), (6, -25)], R(col)[1], tf=B)
    if kieu == 'long':
        if p.view == 'left': pts = [(-6, -32), (4, -33.6), (8, -31.6), (7, -27.4), (0, -26.4), (-6, -28)]
        else: pts = [(-8.4, -32), (0, -31), (8.4, -32), (8.4, -28), (5, -25.4), (0, -27.4 if front(p) else -26), (-5, -25.4), (-8.4, -28)]
        c.shape(18, pts, R(inner, out=R(col)[0], sh='#e2cba6'), sh=(2, 1), hl=0, tf=B, details=[('px', [(-5, -29), (-2, -28), (2, -29), (5, -28), (0, -30)], '#e2cba6')])
    if kieu == 'len' and front(p):
        for s in (-1, 1): c.shape(9.3, [(s*3.6, -18, 1), (s*7.6, -18, 1), (s*7.4, -14.6, 1), (s*3.6, -14.6, 1)], R(lt, out=R(col)[1]), sh=None, hl=0, tf=B)
        for y in (-25, -21.6, -18.2): c.stroke(9.4, [(-2.8, y)]*2, '#ffe07a', w=2, tf=B)
def bong_so(c, p, L, col='#ffd9e4'):
    torso(c, p, L, col, bottom=-16, pattern=None, det=neckline(p)); sleeves(c, p, col, .42, puff=True)
    if front(p): bow(c, 8.4, 0, -29, '#ff8aa8', p.body, .7, False)
def tre_vai(c, p, L, col='#ffe28a'):
    torso(c, p, L, col, bottom=-16.4)
    B = p.body; w = 8.4 if p.view != 'left' else 6.6
    n = 5; pts = [(-w, -30, 1), (-w*.5, -31.6), (0, -31), (w*.5, -31.6), (w, -30, 1)]
    for i in range(n+1):
        x = w+.8-(2*w+1.6)*i/n; pts.append((x, -26.4, 1)); 
        if i < n: pts.append((x-(2*w+1.6)/n/2, -25))
    c.shape(12, pts, R(R(col)[4], out=R(col)[0]), sh=(1, 1), hl=0, tf=B)

# ---------------------------------------------------------------- bottoms
def quan(c, p, L, col='#4a70a8', soc=None, **k):
    pants(c, p, L, col, **k)
    for q, G in p.legs.items():  # side stripe
        if soc and (p.view != 'left' or q == 'N'): x = 0 if p.view == 'left' else 2.6 if q == 'R' else -2.6; c.stroke(zl(p, q)+3.4, [(a+x, b) for a, b in along(G, .1, .74)], soc, tf=p.body, smooth=False)
def vay(c, p, L, col='#f2a0b8', **k): skirt(c, p, L, col, **k)
def vay_tang(c, p, L, col='#ffc6d8', col2='#ff9cba'):
    skirt(c, p, L, col, 11.4, 6.2, scallop=6, sh=None); skirt(c, p, L, col2, 8, 4.6, z=7.32, scallop=5, outline=False, sh=(1, 1)); skirt(c, p, L, col, 4.6, 3, z=7.34, scallop=4, outline=False, sh=(1, 1))
def quan_yem_bag(c, p, L, col='#5a82b8'): pants(c, p, L, col, .93, 2.2)

# ---------------------------------------------------------------- whole outfits
def dam_cong_chua(c, p, L, col='#ff9fc4', lt='#fff0f6', gold='#ffd45e', pat=None):
    skirt(c, p, L, lt, 15.2, 8.4, z=6, scallop=7); skirt(c, p, L, col, 12.2, 7.4, z=6.2, scallop=5, pattern=pat, det=[('line', [(-3, -17), (-6.4, -8)], 2), ('line', [(3, -17), (6.4, -8)], 2)] )
    torso(c, p, L, col, z=7, bottom=-18.4, det=[('line', [(0, -28), (0, -19)], 4)] if front(p) else [])
    sleeves(c, p, lt, .4, puff=True); skirt(c, p, L, gold, 1.6, .2, z=7.4)
    if front(p): c.shape(8, limb([(0, -27.4)], [3]), '#7ad0ff', sh=(1, 1), hl=0, tf=p.body)
    if p.view == 'up': bow(c, 12.5, 0, -18.6, gold, p.body, 1.2)
def hau_gai(c, p, L, col='#3a3a52', ap='#ffffff'):
    skirt(c, p, L, ap, 11, 6.4, z=5.8, scallop=6); skirt(c, p, L, col, 9.4, 5.8, z=6)
    torso(c, p, L, col, bottom=-18.4); sleeves(c, p, col, .42, puff=True, cuff=ap)
    B = p.body
    if front(p):
        c.shape(8, [(-4.6, -28, 1), (4.6, -28, 1), (4.2, -19, 1), (-4.2, -19, 1)], ap, sh=(1, 0), hl=0, tf=B)
        c.shape(8.1, [(-5, -19, 1), (5, -19, 1), (7.4, -12.4), (0, -10.6), (-7.4, -12.4)], ap, sh=(1, 1), hl=0, tf=B, details=[('line', [(-3, -13), (3, -13)], 2)])
        collar(c, p, ap, drop=2.8, w=5); bow(c, 9, 0, -29, '#c83a4a', B, .7, False)
    elif p.view == 'left': c.shape(8.1, [(-5.8, -28, 1), (-3.4, -28, 1), (-3, -19, 1), (-2.6, -12), (-9.6, -12), (-6, -19, 1)], ap, sh=(1, 0), hl=0, tf=B)
    else: skirt(c, p, L, ap, 1.8, .2, z=7.4); bow(c, 12.5, 0, -18, ap, B, 1.25)
def dam_xoe(c, p, L, col='#7cc6e8', pat=None, col2='#ffffff', length=11, belt=None, bong=None):
    skirt(c, p, L, col, length, 5.6, z=6, pattern=pat, pleats=5 if not pat else 0); torso(c, p, L, col, bottom=-18.4, pattern=pat, det=neckline(p))
    sleeves(c, p, col, .4, 1.8, pattern=pat); skirt(c, p, L, belt or col2, 1.6, .2, z=7.4)
    if col2: collar(c, p, col2, drop=2.8, w=5.4)
    if bong and p.view != 'up':  # big flower at the waist
        x = 3.6 if front(p) else -3
        c.shape(8.4, [limb([(x+2.5*math.cos(i*1.0472), -18.6+2.5*math.sin(i*1.0472))], [2.8])[0] for i in range(6)], bong, sh=None, hl=0, tf=p.body); c.shape(8.5, limb([(x, -18.6)], [3.2]), '#7a4a2a', sh=None, hl=0, outline=False, tf=p.body)
def ao_dai(c, p, L, col='#ffffff', q='#fff6ea', hoa='#f08aa0', pat=True):
    pants(c, p, L, q, .93, 1.8, flare=1.4)
    B = p.body; f = flowers(hoa) if pat else None; s = p.sway
    if p.view == 'left':
        c.shape(6, [(-5.6, -20, 1), (5.6, -20, 1), (6.4-s, -10), (8-s*2, -3.4, 1), (2.6-s*2, -3, 1), (.6, -14, 1), (-1-s, -3.2, 1), (-7-s, -3.6, 1), (-6, -12)], col, sh=(1, 1), tf=B, pattern=f)
    else:
        w = 6.6 if fem(L) else 7.4
        c.shape(6, [(-w, -20, 1), (w, -20, 1), (w+.6, -14), (w-.8+s*.7, -3.2, 1), (s*.7, -2.6), (-w+.8+s*.7, -3.2, 1), (-w-.6, -14)], col, sh=(2, 1), tf=B, pattern=f)
    torso(c, p, L, col, bottom=-17.6, det=[('line', [(1, -31), (4, -28.6), (6, -26)], 2)] if front(p) else [], pattern=f)
    sleeves(c, p, col, .86, 1.4)
    c.shape(8, [(-3.4, -34, 1), (3.4, -34, 1), (3.8, -31, 1), (-3.8, -31, 1)], col, sh=(1, 1), hl=0, tf=B)
def yem_jean(c, p, L, col='#5a86c0', ao='#ffe08a', pat=None):
    ao_thun(c, p, L, ao, pat); pants(c, p, L, col, .94, 2.0, cuff=shift(col, 1.2, -.12)); B = p.body
    torso(c, p, L, col, z=7.4, grow=1.0, bottom=-13.4, det=[]) if False else None
    if p.view == 'left':
        c.shape(8, [(-5.8, -26, 1), (-3, -26.4), (0, -22), (5, -21), (6.2, -13.6, 1), (-6.4, -13.6, 1)], col, sh=(1, 1), tf=B); c.stroke(8.1, [(-4, -26), (-1, -31), (3, -29), (4.4, -22)], R(col)[3], w=2, tf=B)
    else:
        w = 6.6 if fem(L) else 7.4
        c.shape(8, [(-4.6, -26.4, 1), (4.6, -26.4, 1), (4.8, -22), (w+.4, -19.6), (w+.8, -13.4, 1), (-w-.8, -13.4, 1), (-w-.4, -19.6), (-4.8, -22)], col, sh=(1, 1), tf=B, details=[('line', [(0, -15), (0, -13)], 2)])
        for s in (-1, 1):
            c.stroke(8.1, [(s*3.8, -26), (s*4.8, -31.6)], R(col)[3], w=2, tf=B)
            if front(p): c.stroke(8.2, [(s*3.8, -25.6), (s*3.8, -24.8)], '#ffe07a', tf=B)
        if front(p): c.shape(8.1, [(-2.8, -22.6, 1), (2.8, -22.6, 1), (2.4, -18.4), (-2.4, -18.4)], R(R(col)[4], out=R(col)[1]), sh=None, hl=0, tf=B)
def vest_den(c, p, L, col='#3b3f55', tie='#c83a4a', gile=None, hoa=None):
    pants(c, p, L, col, .93, 1.6); so_mi(c, p, L, '#ffffff', None, vest=gile); khoac(c, p, L, col, '#ffffff', None, -13)
    if front(p): bow(c, 9.4, 0, -28.4, tie, p.body, .75, False)
    if front(p) and hoa: c.shape(9.5, limb([(5, -24.6)], [3.6]), hoa, sh=(1, 1), tf=p.body); c.stroke(9.6, [(5, -22), (5, -21)], '#5a9a50', tf=p.body)
def gau_bong(c, p, L, col='#c89064', be='#f6deba', tai=False):
    """Bear onesie: body, feet, tail and a hood behind/around the head (hood is part of the outfit)."""
    B = p.body; H = p.head
    pants(c, p, L, col, .93, 3); torso(c, p, L, col, grow=2, bottom=-12, det=[('poly', [(-4.6, -26), (4.6, -26), (5.4, -18), (0, -13), (-5.4, -18)], be)] if front(p) else [])
    sleeves(c, p, col, .9, 2.6)
    for k in p.legs: foot(c, zl(p, k)+4, p, k, dk(col) if FAR(k) else R(col), 6.4, 4, .4, grow=.6)
    if p.view != 'down': c.shape(12.5, limb([(0 if p.view == 'up' else 8.6, -15)], [5.4]), col, tf=B)
    c.shape(18, [(-8.6, -33), (0, -30.4), (8.6, -33), (7.4, -28.6), (0, -26.4), (-7.4, -28.6)] if p.view != 'left' else [(-6, -33), (4, -34), (9, -33), (8, -28), (0, -27), (-5.6, -29.4)], col, tf=B, sh=(1, 1))
    if tai:  # long ears hanging from the hood
        for s in ((1,) if p.view == 'left' else (-1, 1)):
            x = 8.6 if p.view == 'left' else s*(6.6 if front(p) else 4.4); q = lambda w, a, b: [(x-w*.7, a), (x+w*.7, a), (x+w, b-3), (x, b), (x-w, b-3)]
            c.shape(18.2, q(2.3, -30, -18.6), col, tf=B, sh=(1, 0), details=[('poly', q(1, -28, -20), be)] if front(p) else [])
def kimono(c, p, L, col='#e8606e', obi='#5a3a78', hoa='#ffe2ec'):
    B = p.body; f = flowers(hoa, '#ffd45e'); s = p.sway
    w = 6 if p.view == 'left' else (7 if fem(L) else 7.8)
    c.shape(6, [(-w, -20, 1), (w, -20, 1), (w+1, -12), (w+1.2+abs(s)*.8, -3.4, 1), (0, -2.8), (-w-1.2-abs(s)*.8, -3.4, 1), (-w-1, -12)], col, tf=B, pattern=f, details=[('line', [(1, -17), (-1, -3)], 1)] if front(p) else [])
    torso(c, p, L, col, z=7, grow=1, bottom=-18.4, pattern=f, det=[('poly', [(-3, -34), (3, -34), (0, -27.4, 1)], '#ffffff'), ('line', [(-3, -32), (2, -25)], 1), ('line', [(3, -32), (0, -28)], 1)] if front(p) else [])
    skirt(c, p, L, obi, 5, .5, z=8, top=-22.6)
    c.stroke(8.2, [(-w, -20), (w, -20)], '#ffd45e', tf=B)
    if p.view == 'up': bow(c, 12.5, 0, -21, obi, B, 1.4, False)
    if p.view == 'left': c.shape(9, [(5, -24, 1), (9.4, -24.6), (9.6, -17.6), (5, -18, 1)], obi, tf=B, sh=(1, 1))
    sleeves(c, p, col, .86, 2.2, flare=4.4, pattern=f)
def tap_de(c, p, L, col='#9a6240', ao='#fff6e8', q='#4a5a78'):
    """Barista: shirt, trousers, apron with a boba cup."""
    pants(c, p, L, q); so_mi(c, p, L, ao, None, .5); B = p.body
    if front(p):
        c.shape(8.6, [(-4.6, -27, 1), (4.6, -27, 1), (5.4, -21), (7.4, -19), (7.4, -9.4), (-7.4, -9.4), (-7.4, -19), (-5.4, -21)], col, tf=B, sh=(2, 1))
        c.shape(8.8, [(-2.4, -18.6, 1), (2.4, -18.6, 1), (1.7, -12.6, 1), (-1.7, -12.6, 1)], '#f8dcc0', sh=None, hl=0, outline=False, tf=B)
        c.stroke(8.9, [(1, -21.4), (.4, -19)], '#ff7a9a', tf=B); c.stroke(8.9, [(-1.4, -13.6), (1, -13.6)], '#5a3420', tf=B); c.stroke(8.9, [(-1, -15), (.6, -15)], '#5a3420', tf=B)
        for s in (-1, 1): c.stroke(8.7, [(s*4, -27), (s*4, -31)], R(col)[1], tf=B)
    elif p.view == 'left':
        c.shape(8.6, [(-6.6, -27, 1), (-2.6, -26, 1), (-1.6, -21), (1.6, -19), (1.2, -9.6), (-8, -9.6), (-6.8, -19)], col, tf=B, sh=(1, 1)); c.stroke(8.7, [(1, -18), (5, -18)], R(col)[1], tf=B)
    else: c.stroke(8.7, [(-7, -18), (7, -18)], R(col)[1], w=2, tf=B); bow(c, 12.5, 0, -17.4, col, B, .9)
def phu_thuy(c, p, L, col='#5a4590', trim='#ffcf5a'):
    B = p.body; s = p.sway
    skirt(c, p, L, col, 16, 5.4, z=6, pattern=hem(trim, 1)); torso(c, p, L, col, grow=1, bottom=-18, det=[]); sleeves(c, p, col, .86, 2.2, flare=3.4, cuff=trim)
    skirt(c, p, L, '#3a2a58', 1.8, .3, z=7.6)
    if front(p): c.stroke(7.8, [(0, -18.6), (0, -17.8)], trim, w=2, tf=B)
    w = 9.4 if p.view != 'left' else 7.4
    c.shape(12, [(-w+3, -33), (w-3, -33), (w, -27.6), (0, -25.4), (-w, -27.6)], R(shift(col, .82)), tf=B, sh=(1, 1))
    if front(p): c.shape(12.4, limb([(0, -28)], [3]), trim, sh=(1, 1), hl=0, tf=B)
def the_thao(c, p, L, col='#e84a5a', tr='#ffffff'):
    pants(c, p, L, col, .93, 1.7); khoac(c, p, L, col, tr, tr, -14.4, but=False)
    for k, G in p.legs.items():
        x = 2.4 if k in ('R', 'N') else -2.4
        if p.view != 'left' or k == 'N': c.stroke(zl(p, k)+3.4, [(q[0]+(x if p.view != 'left' else 0), q[1]) for q in G], tr, tf=p.body, smooth=False)
def ao_mua(c, p, L, col='#ffd23e'):
    B = p.body; skirt(c, p, L, col, 10.4, 4.4, z=8.4, top=-20); torso(c, p, L, col, z=8.6, grow=1.4, bottom=-18.4, det=[('px', [(1, -28), (1, -24), (1, -20)], '#b8781e')] if front(p) else [])
    sleeves(c, p, col, .86, 2.6)
    c.shape(18, [(-8.6, -33), (0, -29.6), (8.6, -33), (7.4, -28.4), (0, -26), (-7.4, -28.4)] if p.view != 'left' else [(-6, -33), (4, -34), (10, -33), (9, -27), (0, -26.4), (-5.6, -29.4)], col, tf=B, sh=(1, 1))
def ba_ba(c, p, L, col='#8a5a9a', q='#2e2a3a'):
    pants(c, p, L, q, .93, 2.0, flare=1); torso(c, p, L, col, grow=.9, bottom=-13, det=[('line', [(0, -30), (0, -13)], 2), ('px', [(1, -27), (1, -23), (1, -19), (1, -15)], '#ffe9b0'), ('line', [(-3, -31.6), (0, -28.6), (3, -31.6)], 1)] if front(p) else [])
    sleeves(c, p, col, .86, 1.8, flare=.8)

# ---------------------------------------------------------------- shoes
def giay(c, p, L, col='#ffffff', de='#e6e0da', kieu='sneaker', vo=None, day=None):
    for k in p.legs:
        z = zl(p, k); f = dk if FAR(k) else R
        G = p.legs[k]
        if vo: c.shape(z+1, limb(along(G, .52 if vo[1] == 'ngan' else .12, 1), [6.2, 5.8] if len(along(G, .52 if vo[1] == 'ngan' else .12, 1)) == 2 else [6.4, 6.2, 5.8]), f(vo[0]), sh=(1, 0), hl=0, tf=p.body)
        if kieu in ('boot', 'ung'):
            P = along(G, .42, .95); c.shape(z+4, limb(P, [7.4+(1 if kieu == 'ung' else 0)]*len(P), False), f(col), sh=(1, 0), tf=p.body)
            if day: c.shape(z+4.05, limb(along(G, .46, .58), [8]*len(along(G, .46, .58)), False), f(day), sh=(1, 0), hl=0, tf=p.body)
        def sole(img, m, ramp, cc, d=f(de)): 
            b = m & ~below(m, 1, cc); img[b, :3] = d[3]
        det = []
        if p.view == 'left' or p.foot.get('side'):
            if day and kieu == 'sneaker': det = [('px', [(-2, -.6), (-3, .4)], day)]
        elif p.view == 'down':
            if day and kieu in ('sneaker',): det = [('px', [(-1, -1), (0, -1), (-1, .6), (0, .6)], day)]
        t = foot(c, z+4.1, p, k, f(col), 6.2, 3.6, .2, grow=.5, pattern=sole, details=det)
        if kieu == 'bupbe': 
            g = (-1, -2) if p.view == 'left' else (0, -1.6)
            if p.view != 'up': c.stroke(z+4.2, [(g[0]-2.4, -1.4), (g[0]+2.6, -1.4)], f(col)[4], tf=t)
        if kieu == 'tho' and p.view != 'up':
            x = -4.4 if p.view == 'left' else 0
            c.shape(z+4.2, limb([(x-1.2, -2.4)], [1.8])+limb([(x+1.4, -2.4)], [1.8]), f(col), sh=None, hl=0, tf=t); c.stroke(z+4.3, [(x-1.4, .6), (x-1.4, .6)], '#5a3a3a', tf=t); c.stroke(z+4.3, [(x+1, .6), (x+1, .6)], '#5a3a3a', tf=t)
def dep(c, p, L, col='#58c0a0'):
    for k in p.legs:
        z = zl(p, k); f = dk if FAR(k) else R
        ax, ay = p.legs[k][-1]; t = T(ax, ay, p.foot.get(k, 0)).then(p.body)
        if p.view == 'left' or p.foot.get('side'):
            c.shape(z+.5, [(3.2, 1.8, 1), (-6.6, 1.8, 1), (-6.8, 3, 1), (3.2, 3, 1)], f(col), sh=None, hl=0, tf=t, outline=True); c.shape(z+.6, [(-2, -1, 1), (-4.6, .4), (-5, 2, 1), (-1.4, 2, 1)], f(col), sh=None, tf=t)
        else:
            c.shape(z+.5, [(-3.6, 1.8, 1), (3.6, 1.8, 1), (3.6, 3, 1), (-3.6, 3, 1)], f(col), sh=None, hl=0, tf=t)
            if p.view == 'down': c.shape(z+.6, [(-3.2, -.6), (3.2, -.6), (3.4, 1.4, 1), (-3.4, 1.4, 1)], f(col), sh=None, tf=t)

# ---------------------------------------------------------------- hats (head-local)
def non_la(c, p, L, col='#f0dca0'):
    H = p.head; d = [('line', [(-17, -7), (0, -10 if p.view != 'up' else -9), (17, -7)], 2), ('line', [(-10, -14), (0, -16), (10, -14)], 2), ('line', [(-1, -26), (-8, -9)], 4), ('line', [(1, -26), (8, -9)], 2)]
    c.shape(32, [(0, -27.4), (2, -26.4), (12, -14.6), (22.4, -5.6, 1), (12, -3.2), (0, -2.6), (-12, -3.2), (-22.4, -5.6, 1), (-12, -14.6), (-2, -26.4)], col, sh=(2, 1), tf=H, details=d)
    if p.view == 'down':
        for s in (-1, 1): c.stroke(23.6, [(s*14.6, -4), (s*13.6, 9), (s*6, 15.4)], '#f07a98', tf=H)
        c.stroke(23.6, [(-6, 15.6), (6, 15.6)], '#f07a98', tf=H)
    elif p.view == 'left': c.stroke(24.6, [(2, -4), (0, 8), (-6, 15)], '#f07a98', tf=H)
def beret(c, p, L, col='#c8404e'):
    H = p.head; x = 1.5 if p.view != 'up' else -1.5
    c.shape(32, [(-15, -11), (-16.4, -16.6), (-8+x, -22.6), (4+x, -23.6), (15+x, -19.4), (17.4, -12.6), (12, -10.4), (0, -12), (-11, -10)], col, tf=H, details=[('line', [(-10, -17), (-4, -20), (2, -20.6)], 4)])
    c.shape(31.9, limb([(x, -23), (x+1, -25.4)], [2, 2]), col, sh=None, hl=0, tf=H)
def luoi_trai(c, p, L, col='#3f78c8', vi='#ffffff'):
    H = p.head
    dome = [(-17.4, -7.6, 1), (-16.8, -13), (-10, -20.4), (0, -22.4), (10, -20.4), (16.8, -13), (17.4, -7.6, 1), (0, -9.4)]
    if p.view == 'left':
        c.shape(32, [(-15.4, -7.6, 1), (-15.6, -13), (-9, -20.4), (1, -22.4), (11, -20), (17.6, -12), (18, -6.6, 1), (2, -8)], col, tf=H, details=[('line', [(1, -21), (2, -9)], 2), ('poly', [(-14, -9), (-14, -14), (-9.6, -17), (-7, -13), (-8, -9)], vi)])
        c.shape(32.1, [(-12, -9.4, 1), (-20, -7.8), (-24, -5, 1), (-14, -5.6), (-7, -7.4, 1)], col, tf=H, sh=(1, 1))
    elif p.view == 'down':
        c.shape(32, dome, col, tf=H, details=[('poly', [(-7, -9), (-6.4, -16), (0, -18.6), (6.4, -16), (7, -9)], vi)])
        c.shape(32.1, [(-12.6, -9.4), (0, -11.4), (12.6, -9.4), (14, -5.4), (8, -4.4), (0, -5.4), (-8, -4.4), (-14, -5.4)], col, tf=H, sh=(1, 1))
    else: c.shape(32, dome[:-1]+[(8, -6), (0, -5), (-8, -6)], col, tf=H, details=[('line', [(0, -21), (0, -6)], 2), ('line', [(-5, -9), (0, -10.4), (5, -9)], 1)])
def len_bong(c, p, L, col='#7ab8e8', li='#ffffff'):
    H = p.head
    c.shape(32, [(-17.4, -7), (-16.8, -14), (-10, -21.4), (0, -23.6), (10, -21.4), (16.8, -14), (17.4, -7)], col, tf=H, details=[('line', [(-10, -20), (-11, -9)], 2), ('line', [(-4, -22), (-4.6, -9)], 2), ('line', [(3, -22), (3.6, -9)], 2), ('line', [(9, -20), (10.4, -9)], 2)])
    c.shape(32.1, [(-18, -10.6), (0, -12.2), (18, -10.6), (18, -5.8), (0, -7), (-18, -5.8)], li, tf=H, sh=(1, 1), pattern=stripes(shift(li, .9), 3, 1, 0, True)); c.shape(32.2, limb([(0, -25)], [7.6]), li, tf=H)
def rom(c, p, L, col='#f2cf7a', ru='#e0566a'):
    H = p.head
    c.shape(32, [(-24, -8), (-14, -11.6), (0, -12.8), (14, -11.6), (24, -8), (22, -4.4), (12, -5.6), (0, -6.2), (-12, -5.6), (-22, -4.4)], col, tf=H, sh=(1, 1), pattern=stripes(shift(col, .93), 3, 1, 0, True))
    c.shape(32.1, [(-13.6, -9.6, 1), (-13, -17), (-7, -22.4), (0, -23), (7, -22.4), (13, -17), (13.6, -9.6, 1), (0, -11)], col, tf=H, details=[('line', [(-9, -18), (0, -20), (9, -18)], 2)])
    c.shape(32.2, [(-13.8, -13, 1), (0, -14.6), (13.8, -13, 1), (13.8, -9.6, 1), (0, -11), (-13.8, -9.6, 1)], ru, tf=H, sh=(1, 1), hl=0)
    if p.view != 'up': bow(c, 32.4, 9 if p.view == 'down' else 5, -11.6, ru, H, .8)
def phu_thuy_mu(c, p, L, col='#5a4590', ru='#ffcf5a'):
    H = p.head; m = -1 if p.view == 'up' else 1
    c.shape(32, [(-23, -7.6), (-12, -12), (0, -13), (12, -12), (23, -7.6), (12, -5.4), (0, -6), (-12, -5.4)], col, tf=H, sh=(1, 1))
    c.shape(32.1, [(-13, -10.4, 1), (-9, -18), (-4, -27), (4, -32), (11, -29.6, 1), (6, -26), (8, -19), (13, -10.4, 1), (0, -11.8)], col, tf=(H if m > 0 else FX(H)), details=[('line', [(-1*m, -26), (4*m, -25)], 2)])
    c.shape(32.2, [(-12.6, -14.6, 1), (0, -16.2), (12, -14.6, 1), (13, -10.4, 1), (0, -11.8), (-13, -10.4, 1)], ru, tf=H, sh=(1, 1), hl=0)
def vuong_mien(c, p, L, col='#ffcf4a', da='#ff5d86'):
    H = p.head
    c.shape(32, [(-9, -16.6, 1), (-10.4, -25, 1), (-5, -20.6, 1), (0, -27.4, 1), (5, -20.6, 1), (10.4, -25, 1), (9, -16.6, 1), (0, -15.4)], col, tf=H, sh=(1, 1))
    if p.view != 'up': c.shape(32.1, limb([(0, -18.6)], [3]), da, tf=H, sh=(1, 1), hl=0, outline=False); c.stroke(32.1, [(-6, -18), (-6, -18)], '#6ad0ff', tf=H); c.stroke(32.1, [(5.6, -18), (5.6, -18)], '#6ad0ff', tf=H)
def bep(c, p, L, col='#ffffff'):
    H = p.head
    c.shape(32, [(-11, -14), (-16, -19), (-13, -26), (-6, -26), (0, -30), (6, -26), (13, -26), (16, -19), (11, -14)], col, tf=H, details=[('line', [(-5, -20), (-5.6, -15)], 2), ('line', [(4, -21), (5, -15)], 2)])
    c.shape(32.1, [(-12.6, -16.4), (0, -17.8), (12.6, -16.4), (13, -11), (0, -12.6), (-13, -11)], col, tf=H, sh=(1, 1))

# ---------------------------------------------------------------- glasses
def kinh(c, p, L, col='#3a2f48', kieu='tron', tr=None):
    if p.view == 'up': return
    H = p.head; x0 = []
    X, Y = H((0, 0)); 
    if p.view == 'left':
        shapes = {'tron': [".###.", "#...#", "#...#", "#...#", "#...#", ".###."], 'vuong': ["#####", "#...#", "#...#", "#...#", "#####"], 'ram': ["#####", "#oOO#", "#OOO#", "#OOO#", ".###."], 'tim': ["#.#..", "#o#O#", "#OOO#", ".#O#.", "..#.."]}
        c.stamp(22, shapes[kieu], {'#': col, 'o': '#ffffff', 'O': tr or '#40384e'}, X-14.2, Y+(1 if kieu in ('ram', 'vuong', 'tim') else 0.6)); c.stroke(22, [(-9, 3.4), (3, 3.4)], col, tf=H, smooth=False); return
    shapes = {'tron': ["..####..", ".#....#.", "#......#", "#......#", "#......#", "#......#", ".#....#.", "..####.."],
              'vuong': ["########", "#......#", "#......#", "#......#", "#......#", "#......#", ".######."],
              'ram': ["########", "#oOOOOO#", "#OoOOOO#", "#OOOOOO#", "#OOOOOO#", ".######."],
              'tim': [".##..##.", "#oO##OO#", "#OOOOOO#", "#OOOOOO#", ".#OOOO#.", "..#OO#..", "...##..."]}[kieu]
    pal = {'#': col, 'o': '#ffffff', 'O': tr or '#40384e'}
    c.stamp(22, shapes, pal, X-11, Y); c.stamp(22, shapes, pal, X+3, Y)
    c.stroke(22, [(-3, 2.4), (2.6, 2.4)], col, tf=H, smooth=False)
    for s in (-1, 1): c.stroke(22, [(s*11.4, 2.4), (s*14.4, 2)], col, tf=H, smooth=False)

# ---------------------------------------------------------------- accessories
def tai(c, p, L, kieu='meo', col='#3a3448', trong='#ff9fb8'):
    H = p.head; v = p.view
    for s in ((-1, 1) if v != 'left' else (0,)):
        x = s*10.4 if v != 'left' else 1
        if kieu == 'meo':
            pts = [(x-5.6, -15.4, 1), (x+s*2.4-1, -27, 1), (x+5.6, -14.6 if s >= 0 else -16.4, 1), (x, -13.6)]
            if s == -1: pts = [(x+5.6, -16.4, 1), (x-2.4, -27, 1), (x-5.6, -13.4, 1), (x, -14)]
            if s == 1: pts = [(x-5.6, -16.4, 1), (x+2.4, -27, 1), (x+5.6, -13.4, 1), (x, -14)]
            inn = [(x-2.6, -16.4, 1), (x+s*1.8, -23, 1), (x+2.8, -15.6, 1)]
        elif kieu == 'tho':
            y = -30; pts = [(x-3.8, -15), (x-4.6+s*1.4, -26), (x-1.4+s*2.4, -34.4), (x+2+s*2.4, -34.4), (x+4.6+s*1.4, -26), (x+3.8, -15)]
            pts = [(a*.86, b) for a, b in pts] if v != 'left' else pts
            inn = [(x*.86-1.4, -17), (x*.86-1.6+s*1.2, -26), (x*.86+s*2, -31), (x*.86+1.8+s*1.2, -26), (x*.86+1.4, -17)]
        else:
            pts = [(x-5, -14), (x-5.6, -20), (x, -24.6), (x+5.6, -20), (x+5, -14)]; inn = [(x-2.6, -15), (x-2.6, -19), (x, -21), (x+2.6, -19), (x+2.6, -15)]
        c.shape(31.5, pts, col, tf=H, sh=(1, 1)); 
        if v != 'up': c.shape(31.6, inn, trong, tf=H, sh=(1, 1), hl=0, outline=False)
    if kieu != 'gau':
        a = [(-15.6, -11), (-9, -17.6), (0, -19.8), (9, -17.6), (15.6, -11)] if v != 'left' else [(1, -19.8), (2, -12), (2, -5)]
        c.stroke(31.4, a, R(col)[2], tf=H)
def no_toc(c, p, L, col='#ff6a8a'):
    if p.view == 'down': bow(c, 33, 11, -14, col, p.head, 1.35, False)
    elif p.view == 'up': bow(c, 33, -11, -14, col, p.head, 1.35, False)
    else: bow(c, 33, 3, -14.6, col, p.head, 1.35, False)
def hoa_toc(c, p, L, col='#ffffff', nhi='#ffcf4a'):
    x = {'down': -12, 'up': 12, 'left': 2}[p.view]; y = -7
    c.shape(33, [q for i in range(5) for q in limb([(x+3*math.sin(i*1.2566), y-3*math.cos(i*1.2566))], [3.8])], col, tf=p.head, sh=(1, 1), hl=0); c.shape(33.1, limb([(x, y)], [2.6]), nhi, sh=None, hl=0, outline=False, tf=p.head)
def tai_nghe(c, p, L, col='#ff7a9a', dem='#fff0f4'):
    H = p.head; v = p.view
    if v == 'left':
        c.shape(31, limb([(1, -21), (2.6, -12), (3.4, -2)], [2.4]), col, sh=(1, 1), tf=H); c.shape(31.1, limb([(3.6, 3.6)], [10.4]), col, tf=H); c.shape(31.2, limb([(3.6, 3.6)], [5]), dem, sh=(1, 1), hl=0, outline=False, tf=H)
    else:
        arc = [(-18.4, 0), (-16.4, -13), (-8.6, -20.6), (0, -22), (8.6, -20.6), (16.4, -13), (18.4, 0)]
        c.shape(31, limb(spline(arc, False), [2.4]), col, sh=(1, 1), tf=H)
        for s in (-1, 1): c.shape(31.1, [(s*15.4, -2), (s*20, -2), (s*21, 4), (s*20, 9.6), (s*15.4, 9.6)], col, tf=H, sh=(1, 1))
def khan(c, p, L, col='#d84a4a', soc=None):
    B = p.body; w = 7.6 if p.view != 'left' else 6.8; pt = stripes(soc, 4, 2, 0, True) if soc else None; s = p.sway
    if p.view == 'left': c.shape(18.9, [(3, -31, 1), (7, -31, 1), (9-s, -22), (9.4-s*2, -17, 1), (5-s*2, -17, 1), (4, -24)], col, tf=B, sh=(1, 1))
    else:
        x = 3 if p.view == 'down' else -3
        c.shape(18.9, [(x-2.2, -30, 1), (x+2.2, -30, 1), (x+2.8, -19.6, 1), (x-2, -19.6, 1)], col, tf=B, sh=(1, 1), pattern=hem(soc or R(col)[2], 2))
    c.shape(19, [(-w, -33), (0, -31.6), (w, -33), (w+.4, -29.4), (0, -27), (-w-.4, -29.4)], col, tf=B, sh=(1, 1), pattern=pt)
def vong_co(c, p, L, col='#ffd45e', da='#6ac8ff'):
    if p.view == 'up': return  # hidden behind the head
    q = [(-4, -31.4), (-2.6, -28.6), (0, -27.4), (2.6, -28.6), (4, -31.4)] if p.view == 'down' else [(-5.4, -29.6), (-2, -29), (2.4, -31)]
    c.stroke(12.6, q, col, tf=p.body); c.shape(12.7, limb([(0, -26.4) if p.view == 'down' else (-5.4, -27)], [3.9]), da, sh=(1, 1), hl=1, tf=p.body)
def canh(c, p, L, kieu='thien', col='#ffffff'):
    B = p.body; v = p.view; s = p.sway*.8; z = -30 if v == 'down' else (31.4 if v == 'up' else 24.6)
    def one(k):
        X = lambda x, y, *q: (k*x*1.32, (y+24)*1.18-25+s*(x/18), *q)
        if kieu == 'thien':
            pts = [X(2, -27), X(9, -35), X(18, -37.6), X(22.6, -33, 1), X(20.6, -30), X(21, -26, 1), X(17.6, -24.6), X(17, -20.6, 1), X(12, -20.4), X(10, -17.6, 1), X(2, -21)]
            det = [('line', [X(19.6, -31), X(12, -29), X(6, -26)], 2), ('line', [X(18, -25.6), X(11, -25), X(5, -23.6)], 2)]
        elif kieu == 'doi':
            pts = [X(2, -27), X(9, -34, 1), X(12, -33), X(23, -35, 1), X(22, -28), X(21, -20, 1), X(17, -23.6), X(13, -19, 1), X(9, -22.6), X(4, -19.4, 1)]
            det = [('line', [X(10, -32), X(20.6, -22)], 1), ('line', [X(9, -32), X(12.6, -21)], 1)]
        else:
            pts = [X(2, -26), X(8, -36), X(17, -38), X(21, -32), X(16, -25.6), X(11, -24.4, 1), X(16, -22), X(16, -15.6), X(10, -14.6), X(2, -22)]
            det = [('poly', [X(9, -32), X(16, -35), X(17.4, -31), X(12, -27.6)], 4), ('poly', [X(8, -21), X(13, -20), X(12.6, -17), X(9.4, -17)], 4), ('line', [X(3, -25), X(14, -32)], 1)]
        c.shape(z, pts, col, tf=B, sh=(1, 1), details=det)
    if v == 'left':
        o = p.body; k = .72
        class Q:
            rot = 0
            def __call__(self, q): return o((q[0]*k+3, q[1], *q[2:]))
        BB = B; B = Q(); one(1)
    else: one(-1); one(1)
def ba_lo_deo(c, p, L, col='#f0a040', kieu='thuong'):
    B = p.body; v = p.view
    if v == 'down':
        c.shape(-25, [(-9.4, -28), (9.4, -28), (9.8, -17), (-9.8, -17)], col, tf=B)
        for s in (-1, 1): c.stroke(9.6, [(s*4.4, -31.4), (s*4.2, -26), (s*5, -20)], R(col)[0], w=4, tf=B); c.stroke(9.7, [(s*4.4, -31.4), (s*4.2, -26), (s*5, -20)], R(col)[3], w=2, tf=B)
    elif v == 'left': c.shape(24.6, [(4.4, -30), (10, -30.4), (12.6, -25), (12.4, -17), (4.4, -16.6)], col, tf=B, details=[('line', [(8, -21), (12, -21)], 2)]); c.stroke(9.6, [(4, -30), (-2.4, -29), (-2, -22), (4, -19)], R(col)[2], w=2, tf=B, smooth=True)
    else:
        c.shape(31.2, [(-8, -30), (0, -31.6), (8, -30), (9, -18), (7, -15.6), (-7, -15.6), (-9, -18)], col, tf=B)
        c.shape(31.25, [(-5, -22.4, 1), (5, -22.4, 1), (4.8, -17.4), (-4.8, -17.4)], R(R(col)[4], out=R(col)[1]), tf=B, sh=(1, 1), hl=0)
        if kieu == 'meo':
            for s in (-1, 1): c.shape(31.1, [(s*1.8, -30, 1), (s*6.8, -37, 1), (s*8.6, -28.6, 1)], col, tf=B, sh=(1, 1), details=[('poly', [(s*4.4, -31, 1), (s*6.6, -34.6, 1), (s*7.2, -30.6, 1)], '#ffb0c8')]); c.stroke(31.3, [(s*3.4, -27.4), (s*3.4, -26)], '#2a1c30', w=2, tf=B); c.stroke(31.3, [(s*1, -24.4), (0, -25)], '#2a1c30', tf=B, smooth=False); c.stroke(31.3, [(s*6, -25.6), (s*8, -26)], '#ffffff', tf=B, smooth=False)
def duoi(c, p, L, col='#3a3448'):
    v = p.view; s = p.sway*2; z = -30 if v == 'down' else 12.6
    pts = {'down': [(4, -14), (12, -11), (15+s, -17), (14+s, -23)], 'up': [(0, -15), (-8, -11), (-14+s, -16), (-13+s, -23)], 'left': [(4, -15), (10, -11), (15, -15+s), (15, -22+s)]}[v]
    q = spline(pts, False, 5); c.shape(z, limb(q, [3.4]*len(q)), col, tf=p.body, sh=(1, 1), hl=0)

# ---------------------------------------------------------------- uniforms of the staff (not for sale)
def dp_phuc_vu(c, p, L, col='#3f8f78', ao='#fffaf0', q='#54506a'):
    """Tea shop waiter: cream shirt with rolled sleeves, green bib apron with a pocket and a leaf badge, bow tie."""
    pants(c, p, L, q); so_mi(c, p, L, ao, None, .5); B = p.body
    if front(p):
        c.shape(8.6, [(-4.8, -27.4, 1), (4.8, -27.4, 1), (5.6, -21), (7.8, -19), (8, -8.6), (-8, -8.6), (-7.8, -19), (-5.6, -21)], col, tf=B, sh=(2, 1), pattern=hem(shift(col, 1.3, -.15), 1))
        c.shape(8.8, [(-4.4, -16.4, 1), (4.4, -16.4, 1), (4, -11.4), (-4, -11.4)], R(R(col)[4], out=R(col)[1]), sh=None, hl=0, tf=B)
        c.shape(8.8, [(2, -23.6, 1), (4.4, -25), (4.2, -22.4), (2.2, -21.8)], '#ffe07a', sh=None, hl=0, outline=False, tf=B)
        for s in (-1, 1): c.stroke(8.7, [(s*4.2, -27.4), (s*4.4, -31)], R(col)[1], tf=B)
        bow(c, 9, 0, -28.6, '#e0566a', B, .7, False)
    elif p.view == 'left':
        c.shape(8.6, [(-6.8, -27.4, 1), (-2.6, -26, 1), (-1.4, -21), (2, -19), (1.6, -8.8), (-8.4, -8.8), (-7, -19)], col, tf=B, sh=(1, 1), pattern=hem(shift(col, 1.3, -.15), 1)); c.stroke(8.7, [(1, -18), (5, -18)], R(col)[1], tf=B)
    else: c.stroke(8.7, [(-7, -18), (7, -18)], R(col)[1], w=2, tf=B); c.stroke(8.7, [(-4.4, -31), (4, -20)], R(col)[2], tf=B); c.stroke(8.7, [(4.4, -31), (-4, -20)], R(col)[2], tf=B); bow(c, 12.5, 0, -17.4, col, B, .9)
def dp_dau_bep(c, p, L, col='#fbf8f4', q='#6a7088', khan_='#d8424c'):
    """Chef: double-breasted white jacket, red neckerchief, checked trousers and a waist apron."""
    pants(c, p, L, q, .93, 1.6, pattern=plaid(shift(q, .8), shift(q, .66))); B = p.body
    torso(c, p, L, col, grow=1.2, bottom=-13.6, det=[('line', [(-3.4, -30), (-3, -14)], 2)] if front(p) else []); sleeves(c, p, col, .86, 2.2, cuff='#dfe3ee')
    if front(p):
        for y in (-25.6, -22.4, -19.2): c.stroke(8, [(-1.6, y), (-1.6, y)], '#8a90a4', tf=B); c.stroke(8, [(2.6, y), (2.6, y)], '#8a90a4', tf=B)
        c.shape(8.6, [(-7.6, -17.6, 1), (7.6, -17.6, 1), (8.4, -8.4), (-8.4, -8.4)], '#ffffff', sh=(1, 1), hl=0, tf=B)
        c.shape(9, [(-5, -32), (0, -30.6), (5, -32), (4.4, -28.8), (1.4, -28.4), (2.6, -25, 1), (0, -26.4), (-2.6, -25, 1), (-1.4, -28.4), (-4.4, -28.8)], khan_, sh=(1, 1), tf=B)
    elif p.view == 'left':
        c.shape(8.6, [(-7.2, -17.6, 1), (3, -17.6, 1), (2.6, -8.6), (-8.6, -8.6)], '#ffffff', sh=(1, 1), hl=0, tf=B); c.shape(9, [(-5.4, -32), (4.6, -33), (5, -29.4), (-1, -27.6), (-5.8, -28.6)], khan_, sh=(1, 1), hl=0, tf=B)
    else: c.stroke(8.7, [(-7.6, -17), (7.6, -17)], '#cfd4e2', w=2, tf=B); bow(c, 12.5, 0, -16.6, '#ffffff', B, .8); c.shape(12, [(-5, -33), (5, -33), (4.4, -29.4), (0, -26.4, 1), (-4.4, -29.4)], khan_, sh=(1, 1), hl=0, tf=B)

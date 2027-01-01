"""Clothes for Tet, sold only during the event (contract section 7). Same conventions as clothes.py."""
import math
from engine import *
from body import foot
from clothes import FX, dk, fem, FAR, zl, flowers, both, hem, sleeves, torso, pants, skirt, bow, front
from clothes_new import tube, scatter, band, fur, fur_ring, waist_w, _shoe

DO, VANG, KIM, MAI, DAO = '#cf2433', '#f2b632', '#ffd65a', '#ffd83a', '#ff9ec0'

# ---------------------------------------------------------------- building blocks
def gam(col):
    """Brocade: a quiet woven lattice in the colour of the cloth."""
    return scatter([(0, 0, shift(col, 1.16, -.08)), (1, 1, shift(col, 1.16, -.08)), (3, 2, shift(col, .88, .04))], 6, 4, 3)
def tho(x, y, col=KIM):
    """Round longevity medallion, 7 px."""
    rows = ('..###..', '.#...#.', '#.###.#', '#..#..#', '#.###.#', '.#...#.', '..###..')
    return ('px', [(x-3+i+.5, y-3+j+.5) for j, r in enumerate(rows) for i, q in enumerate(r) if q == '#'], col)
def bong(x, y, col=MAI, nhi='#d8401e'):
    """Small embroidered blossom, 3 px."""
    return [('px', [(x+a+.5, y+b+.5) for a, b in ((0, -1), (-1, 0), (1, 0), (0, 1))], col), ('px', [(x+.5, y+.5)], nhi)]
def bong_to(x, y, col=MAI, nhi='#d8401e'):
    """Embroidered blossom with five petals, 5 px."""
    rows = ('..#..', '##.##', '##.##', '.#.#.', '.#.#.'); d = R(col)[2]
    return [('px', [(x+a+.5, y+b+.5) for a, b in ((0, -2), (-1, -1), (0, -1), (1, -1), (-2, -1), (2, -1), (-2, 0), (-1, 0), (1, 0), (2, 0), (-1, 1), (0, 1), (1, 1), (-1, 2), (1, 2))], col),
            ('px', [(x+.5, y+.5)], nhi), ('px', [(x+.5, y+1.5)], d)]
def hoa(c, z, x, y, tf, col=MAI, nhi='#e0581e', r=2.2, w=3.2, out=None):
    """Real blossom: five round petals."""
    c.shape(z, [q for i in range(5) for q in limb([(x+r*math.sin(i*1.2566), y-r*math.cos(i*1.2566))], [w])], R(col, out=out) if out else col, tf=tf, sh=(1, 1), hl=0)
    c.shape(z+.01, limb([(x, y)], [w*.62]), nhi, sh=None, hl=0, outline=False, tf=tf)
def dai(P, w):
    """Only the straight parts of a limb: a wide disc at a bent elbow would spill over the sleeve."""
    return limb(P, [w]*len(P))[len(P):]
def lien(c, p, L, col, pattern=None, z=7.05):
    """Hides the seam between bodice and panels: these robes are cut in one piece."""
    w = (4.4 if fem(L) else 4.9) if p.view == 'left' else (5.6 if fem(L) else 6.6)
    c.shape(z, [(-w, -19.4, 1), (w, -19.4, 1), (w, -16.4, 1), (-w, -16.4, 1)], col, sh=None, hl=0, outline=False, tf=p.body, pattern=pattern)
def tay(c, p, col, t=.9, w0=6.2, w1=8, bands=(), pattern=None, z=.2):
    """Sleeve that widens towards the hand, with coloured bands (from, to, colour) in fractions of the arm."""
    for k, A in p.arms.items():
        f = dk if FAR(k) else R; zz = p.zarm.get(k, -12 if FAR(k) else 10)+z; P = along(A, 0, t); n = len(P)
        m = c.shape(zz, limb(P, [w0+(w1-w0)*i/(n-1) for i in range(n)], False), f(col), sh=(1, 1), tf=p.body, pattern=pattern)
        for i, (a, b, cl) in enumerate(bands):
            c.shape(zz+.02+.001*i, dai(along(A, a, b), w1+4), f(cl), sh=(1, 1), hl=0, outline=False, tf=p.body, clip=m)
def co_dung(c, p, col, vien=None, z=18, h=4.2, w=4):
    """Stand-up collar."""
    x = 0 if p.view != 'left' else -.6
    c.shape(z, [(x-w, -29.4-h, 1), (x+w, -29.4-h, 1), (x+w+.5, -29.4, 1), (x-w-.5, -29.4, 1)], col, sh=(1, 1), hl=0, tf=p.body, pattern=hem(vien, 1) if vien else None)
def ta(c, p, L, col, pattern=None, det=(), y=-3.2, w=0, z=6):
    """The long panels of an ao dai, slit at both sides; `w` widens them."""
    B = p.body; s = p.sway; y = -20+(y+20)*(.45+.55*p.skirt)
    if p.view == 'left':
        c.shape(z, [(-5.6, -20, 1), (5.6, -20, 1), (6.6-s+w, -10), (8-s*2+w, y, 1), (1.6-s*2, y+.3, 1), (.6, -15, 1), (-.4-s, y+.3, 1), (-7-s-w, y, 1), (-6.2, -12)], col, sh=(1, 1), tf=B, pattern=pattern, details=list(det))
    else:
        v = (6.6 if fem(L) else 7.4)
        c.shape(z, [(-v, -20, 1), (v, -20, 1), (v+.6+w*.6, -14), (v-.4+s*.7+w, y, 1), (s*.7, y+.6), (-v+.4+s*.7-w, y, 1), (-v-.6-w*.6, -14)], col, sh=(2, 1), tf=B, pattern=pattern, details=list(det))
def nut(c, p, col=KIM):
    """Slanted front closing of an ao dai with knotted buttons."""
    return [('line', [(1, -31), (4.4, -28.4), (6, -25)], 1), ('px', [(3, -28.5), (5, -26.5)], col)] if front(p) else []

# ---------------------------------------------------------------- whole outfits
def ao_dai_gam(c, p, L, col=VANG, q='#c8283a', vien='#c8283a', chu='#d8403a'):
    """Brocade ao dai: piped hem and cuffs, stand-up collar, a longevity medallion on the chest and on the skirt."""
    s = p.sway; f = gam(col); v = p.view
    pants(c, p, L, q, .93, 1.8, flare=1.4)
    ta(c, p, L, col, both(f, hem(vien, 2)), [tho(s*.4, -11.4, chu)] if v != 'left' else [tho(-3.6-s, -10.6, chu)])
    torso(c, p, L, col, bottom=-17.6, det=nut(c, p, chu)+([tho(-.5, -23, chu)] if v != 'left' else []), pattern=f); lien(c, p, L, col, f)
    tay(c, p, col, .88, 6.2, 7, [(.76, 1, vien)], f); co_dung(c, p, col, vien)
def ao_dai_canh_hoa(c, p, L, col='#1f8a62', q='#fff4dc', vien=KIM, hoa_=MAI, nhi='#d8401e', canh='#6a4226'):
    """Plain silk ao dai with a blossoming branch embroidered from the hem up to the shoulder."""
    s = p.sway*.7; v = p.view
    pants(c, p, L, q, .93, 1.8, flare=1.4)
    if v == 'left': d = [('line', [(-6-s, -4), (-4.6-s*.5, -10), (-5, -16)], canh), *bong_to(-4-s, -7, hoa_, nhi), *bong(-4, -12.6, hoa_, nhi), *bong(4-s, -6, hoa_, nhi)]
    elif v == 'down': d = [('line', [(5+s, -3.6), (2+s, -8), (-2+s*.6, -12), (-3, -18)], canh), ('line', [(2+s, -8), (5+s*.6, -12)], canh), *bong_to(1+s, -7, hoa_, nhi), *bong_to(-3+s*.6, -12.6, hoa_, nhi), *bong(4+s*.6, -12.6, hoa_, nhi), *bong(-4+s, -5.6, hoa_, nhi)]
    else: d = [('line', [(-5+s, -3.6), (-2+s, -8), (2+s*.6, -12)], canh), *bong_to(-2+s, -7, hoa_, nhi), *bong(3+s*.6, -12, hoa_, nhi), *bong(4+s, -5.6, hoa_, nhi)]
    ta(c, p, L, col, hem(vien, 1), d)
    torso(c, p, L, col, bottom=-17.6, det=nut(c, p)+([('line', [(-3, -18), (-4.4, -23)], canh), *bong_to(-2.6, -22.6, hoa_, nhi)] if v == 'down' else []))
    lien(c, p, L, col); c.stroke(7.06, [(-3, -20), (-3+s*.3, -16)], canh, tf=p.body, smooth=False) if v == 'down' else None
    tay(c, p, col, .88, 6.2, 7, [(.79, 1, vien)]); co_dung(c, p, col, vien)
def ao_tac(c, p, L, col='#b81f30', q='#fff2dc', lot='#fff2dc', kim=KIM, khuy=KIM):
    """Ao tac: the festive five-panel robe with very wide sleeves, for both men and women."""
    s = p.sway; f = gam(col); v = p.view
    pants(c, p, L, q, .94, 2.2)
    ta(c, p, L, col, both(f, hem(kim, 1)), [tho(s*.4, -10.6, kim)] if v != 'left' else [tho(-3.8-s, -10.4, kim)], y=-4.6, w=1.4)
    torso(c, p, L, col, grow=1.1, bottom=-17.4, pattern=f, det=([('line', [(0, -30), (4.4, -28.4), (6.6, -24)], 1), ('px', [(2.5, -28.5), (5.5, -26.5), (6.5, -22.5)], khuy)] if v == 'down' else [])+([tho(-.5, -22.8, kim)] if v != 'left' else [])); lien(c, p, L, col, f)
    tay(c, p, col, .94, 6.4, 12, [(.74, .82, kim), (.9, 1, lot)], f); co_dung(c, p, lot, None, h=4, w=3.8)
def ao_nhat_binh(c, p, L, col='#d8402e', co_='#2f6ea8', q='#fff2dc', kim=KIM):
    """Nhat Binh: court robe of the Nguyen dynasty, wide straight collar panel and five-coloured cuffs."""
    B = p.body; s = p.sway; v = p.view; f = scatter([(0, 0, kim), (4, 3, shift(col, 1.2, -.1))], 8, 6, 4)
    pants(c, p, L, q, .94, 2); ta(c, p, L, col, both(f, hem(kim, 1)), y=-4.4, w=1.6)
    torso(c, p, L, col, grow=1.1, bottom=-17.6, pattern=f); lien(c, p, L, col, f)
    tay(c, p, col, .94, 6.4, 11.4, [(.58, .66, '#2f9a78'), (.66, .74, KIM), (.74, .82, '#3a78c0'), (.82, .9, '#fff2dc'), (.9, 1, '#e86a9a')])
    r = R(co_)
    if v == 'down':
        for k in (-1, 1):
            c.shape(8, [(k*.4, -32, 1), (k*5, -32.6, 1), (k*5.2, -19, 1), (k*.4, -19, 1)], r, tf=B, sh=(1, 1), hl=0, pattern=hem(kim, 1), details=[('px', [(k*2.5, -28.5), (k*2.5, -26.5), (k*1.5, -27.5), (k*3.5, -27.5), (k*2.5, -23.5), (k*2.5, -21.5), (k*1.5, -22.5), (k*3.5, -22.5)], '#ffe9b0'), ('px', [(k*2.5, -27.5), (k*2.5, -22.5)], '#ff7a6a')])
        for k in (-1, 1): c.shape(8.2, [(k*.2, -20, 1), (k*2, -20, 1), (k*2.6+s*.8, -8.6, 1), (k*.4+s*.8, -8.6, 1)], kim if k < 0 else '#ffb04a', tf=B, sh=(1, 0), hl=0)
    elif v == 'left': c.shape(8, [(-6.6, -31, 1), (-2.6, -32.4, 1), (-2.4, -19, 1), (-6.8, -19, 1)], r, tf=B, sh=(1, 1), hl=0, pattern=hem(kim, 1), details=[('px', [(-5.5, -26.5), (-3.5, -26.5), (-4.5, -27.5), (-4.5, -25.5), (-5.5, -21.5), (-3.5, -21.5), (-4.5, -22.5)], '#ffe9b0')])
    else: c.shape(8, [(-5.6, -33, 1), (5.6, -33, 1), (5.2, -28, 1), (-5.2, -28, 1)], r, tf=B, sh=(1, 1), hl=0, pattern=hem(kim, 1))
    co_dung(c, p, '#fff2dc', None, h=3.6, w=3.4)
def ba_ba_hoa(c, p, L, col='#f7c6d4', q='#3a2c4a', hoa_='#e8487a', vien='#e8487a'):
    """Silk ba ba shirt with piped edges, two pockets and a spray of blossoms."""
    B = p.body; v = p.view
    pants(c, p, L, q, .95, 2.2, flare=2)
    d = [('line', [(0, -30), (0, -13)], vien), ('px', [(1, -27), (1, -23.4), (1, -19.8), (1, -16.2)], '#fff6d8'), ('line', [(-3, -31.6), (0, -28.6), (3, -31.6)], vien), *bong_to(-3.6, -21.6, hoa_, '#ffe27a'), *bong(4, -24, hoa_, '#ffe27a'), *bong_to(4, -16.4, hoa_, '#ffe27a')] if front(p) else [*bong_to(-2, -22.6, hoa_, '#ffe27a'), *bong_to(2.6, -16.4, hoa_, '#ffe27a'), *bong(-3, -16, hoa_, '#ffe27a')]
    torso(c, p, L, col, grow=1, bottom=-12.6, det=d, pattern=hem(vien, 1)); tay(c, p, col, .88, 6.2, 8, [(.8, 1, vien)])
def bo_lan(c, p, L, col='#e0342c', long='#ffffff', vay='#ffb62e'):
    """Lion dancer: scaled red suit with fluffy cream trims and a golden sash."""
    B = p.body; w = waist_w(p, L); v = p.view
    vp = scatter([(0, 0, vay), (1, 1, vay), (2, 1, vay), (3, 0, vay)], 4, 4, 2)
    pants(c, p, L, col, .9, 3, pattern=vp)
    for k, G in p.legs.items(): fur_ring(c, zl(p, k)+3.3, G, .84, 7.6, B, FAR(k))
    torso(c, p, L, col, grow=1.7, bottom=-13, pattern=vp if v != 'down' else None, det=[('poly', [(-4, -30, 1), (4, -30, 1), (4.6, -20, 1), (-4.6, -20, 1)], '#ffe9b8')]+[('line', [(-4, y), (4, y)], '#f0b860') for y in (-27, -24.4)] if v == 'down' else [])
    fur(c, 7.8, [(-w-1.2, -13), (0, -12.4), (w+1.2, -13)], 2.6, B, 8, long)
    skirt(c, p, L, vay, 2.6, .4, z=8, top=-20.4); tay(c, p, col, .8, 7.4, 8, (), vp)
    for k, A in p.arms.items(): fur_ring(c, p.zarm.get(k, -12 if FAR(k) else 10)+.3, A, .82, 6.4, B, FAR(k))
    if v == 'down': bow(c, 8.4, 0, -19, DO, B, .8)
    cw = 7.4 if v != 'left' else 6; fur(c, 18, [(-cw, -31.4), (0, -29.4), (cw, -31.4)], 4.2, B, 7, long)
def ao_than_tai(c, p, L, col='#d3222e', kim='#ffc93a', xanh='#1f7a66'):
    """God of Fortune robe: red and gold, green facing, jade belt and a big gold ingot on the chest."""
    B = p.body; s = p.sway; v = p.view
    f = scatter([(0, 1, kim), (1, 0, kim), (2, 1, kim), (1, 2, kim)], 7, 6, 3)
    skirt(c, p, L, col, 16, 3.4, z=6, pattern=both(f, hem(kim, 2)))
    if front(p): c.shape(6.3, [(-2.6, -19, 1), (2.6, -19, 1), (3.4+s*.6, -5.4, 1), (-3.4+s*.6, -5.4, 1)], xanh, tf=B, sh=(1, 0), hl=0, pattern=hem(kim, 1), details=[*bong(s*.4, -12, kim, '#fff6d8')])
    torso(c, p, L, col, grow=1.1, bottom=-18.2, det=[])
    tay(c, p, col, .94, 6.6, 11, [(.72, .8, kim), (.8, 1, xanh)])
    skirt(c, p, L, kim, 2.4, .5, z=8, top=-20.6)
    if v == 'down':
        c.shape(8.5, [(-4.6, -27.4, 1), (-2.4, -25.6), (0, -27.6), (2.4, -25.6), (4.6, -27.4, 1), (3.4, -22.4, 1), (-3.4, -22.4, 1)], kim, tf=B, sh=(1, 1), details=[('px', [(-1, -26), (0, -26)], '#fff8d8')])
        c.shape(8.6, limb([(0, -19.2)], [3.6]), '#3ab88c', tf=B, sh=(1, 1), hl=0)
    co_dung(c, p, '#fff2dc', kim, h=3.8, w=4)

# ---------------------------------------------------------------- shoes
def hai(c, p, L, col='#c8243a', vien=KIM, tat='#fff8ee'):
    """Embroidered slippers with a turned-up toe, gold rim and white socks."""
    for k, G in p.legs.items():
        z = zl(p, k); t, side, f = _shoe(p, k); P = along(G, .6, .9)
        c.shape(z+1, limb(P, [6]*len(P), False), f(tat), sh=(1, 0), hl=0, tf=p.body)
        if side:
            c.shape(z+4.1, [(3, -2.2, 1), (3.4, .4), (3, 2.6, 1), (-5.4, 2.6, 1), (-7.6, 1.4), (-8.4, -1.4, 1), (-6.4, -.6), (-3.6, -.8), (-.6, .4), (1.4, -1)], f(col), sh=(1, 1), hl=0, tf=t, pattern=hem(f(vien)[3], 1), details=[('px', [(-4.5, .5), (-5.5, .5)], f(vien)[3])])
            c.shape(z+4.2, limb([(-8.2, -1.8)], [2]), f(vien), sh=None, hl=0, tf=t)
        elif p.view == 'down':
            c.shape(z+4.1, [(-3.4, -1.8, 1), (-1.6, .2), (1.6, .2), (3.4, -1.8, 1), (3.7, 1), (3.2, 3, 1), (-3.2, 3, 1), (-3.7, 1)], f(col), sh=(1, 1), hl=0, tf=t, pattern=hem(f(vien)[3], 1), details=[('px', [(-1, 1), (1, 1), (0, 0), (0, 2)], f(vien)[3])])
        else: c.shape(z+4.1, [(-3.2, -2.2), (3.2, -2.2), (3.6, 1), (3.2, 3, 1), (-3.2, 3, 1), (-3.6, 1)], f(col), sh=(1, 1), hl=0, tf=t, pattern=hem(f(vien)[3], 1))

def guoc_son(c, p, L, go='#8c1c2c', quai='#ffcf4a', hoa_='#ff8fb4'):
    """Lacquered clogs with a golden strap and a blossom."""
    for k in p.legs:
        z = zl(p, k); t, side, f = _shoe(p, k)
        if side:
            c.shape(z+.5, [(3.8, .2, 1), (-1, 1), (-7, .8, 1), (-7.4, 2), (-6.4, 3.4, 1), (-3, 3.4, 1), (-1.6, 2.8), (.4, 2.8), (1, 3.4, 1), (3.6, 3.4, 1)], f(go), sh=None, hl=1, tf=t)
            c.shape(z+.6, [(-1.8, -1.2, 1), (-4.4, -.4), (-5.4, 1.2, 1), (-1.4, 1.2, 1)], f(quai), sh=(1, 0), hl=0, tf=t); c.shape(z+.7, limb([(-3.4, -.8)], [2.4]), f(hoa_), sh=None, hl=0, outline=False, tf=t)
        else:
            s = 1 if k == 'R' else -1
            c.shape(z+.5, [(-3.8+s*.2, .8, 1), (3.8+s*.2, .8, 1), (3.6+s*.2, 3.4, 1), (-3.6+s*.2, 3.4, 1)], f(go), sh=None, hl=1, tf=t)
            if p.view == 'down': c.shape(z+.6, [(-3.4+s*.2, -1.4), (3.4+s*.2, -1.4), (3.6+s*.2, .8, 1), (-3.6+s*.2, .8, 1)], f(quai), sh=(1, 0), hl=0, tf=t, details=[('px', [(0, -1.4), (-1, -.4), (1, -.4), (0, .6)], f(hoa_)[3]), ('px', [(0, -.4)], '#ffffff')])
            else: c.stroke(z+.6, [(-3+s*.2, 0), (3+s*.2, 0)], f(go)[4], tf=t)

# ---------------------------------------------------------------- hats
def khan_dong(c, p, L, col='#b81f30', kim=KIM):
    """Khan dong: firm pleated turban, folds crossing over the forehead."""
    H = p.head; v = p.view
    if v == 'left': pts = [(-16, -6, 1), (-17, -14), (-14.6, -20.4), (-4, -22.4), (8, -21.8), (17, -17), (18.6, -9), (17.6, -3, 1), (8, -7), (-4, -9.6)]; fo = [[(-17, -9.6), (-4, -12.8), (18, -6.6)], [(-17, -13), (-4, -16), (18, -10)], [(-15, -17), (-4, -19.2), (17, -13.6)]]
    elif v == 'down': pts = [(-18, -4, 1), (-19, -11), (-16.4, -18.6), (-8, -22.4), (0, -22.8), (8, -22.4), (16.4, -18.6), (19, -11), (18, -4, 1), (9, -9), (0, -10.6), (-9, -9)]; fo = [[(-18, -7), (-8, -11.4), (0, -16.4)], [(-18, -11), (-8, -15), (0, -20)], [(-17, -15), (-8, -18.8), (-2, -22)], [(18, -7), (8, -11.4), (0, -16.4)], [(18, -11), (8, -15), (0, -20)], [(17, -15), (8, -18.8), (2, -22)]]
    else: pts = [(-18, -3, 1), (-19, -11), (-16.4, -18.6), (-8, -22.4), (0, -22.8), (8, -22.4), (16.4, -18.6), (19, -11), (18, -3, 1), (9, -5), (0, -5.6), (-9, -5)]; fo = [[(-18, -7), (0, -9.6), (18, -7)], [(-18, -11), (0, -13.6), (18, -11)], [(-17, -15), (0, -17.6), (17, -15)]]
    r = R(col); c.shape(32, pts, r, tf=H, sh=(2, 1), details=[('line', [(x, y+1) for x, y in q], 4) for q in fo]+[('line', q, 1) for q in fo], pattern=hem(kim, 1))
def man(c, p, L, col='#c8243a', kim=KIM, hoa_=MAI, nhi='#e0581e'):
    """Man: the great wound halo of brides and Tet portraits, gold rim, blossoms on one side."""
    H = p.head; v = p.view
    if v == 'left':
        pts = [(-9, -14.4), (-7, -22), (0, -28.4), (9, -30), (18, -24), (22, -13), (20, -2, 1), (14, -6), (4, -10.6)]; fo = [[(-7.6, -18), (3, -21), (14, -16), (20, -4)], [(-5, -23), (5, -25.6), (16, -20), (21, -8)], [(-1, -27), (8, -28), (18, -21), (21.4, -12)]]
    else:
        e = (-12.6 if v == 'down' else -5); pts = [(-18.6, -1, 1), (-24.6, -10), (-22, -21.6), (-12, -29), (0, -31), (12, -29), (22, -21.6), (24.6, -10), (18.6, -1, 1), (13.6, -7 if v == 'down' else -4), (0, e), (-13.6, -7 if v == 'down' else -4)]
        fo = [[(k*-x, -y*.0+yy) for x, yy in q] for k in (1,) for q in (((-20, -5), (-16, -14), (-8, -19), (0, -20.4), (8, -19), (16, -14), (20, -5)), ((-22, -7), (-18.6, -17), (-9, -23), (0, -24.4), (9, -23), (18.6, -17), (22, -7)), ((-23.6, -9), (-20.6, -19.6), (-10.6, -26.6), (0, -28), (10.6, -26.6), (20.6, -19.6), (23.6, -9))) for y in (0,)]
    r = R(col); c.shape(32, pts, r, tf=H, sh=(2, 1), details=[('line', [(x, y+1) for x, y in q], 4) for q in fo[:2]]+[('line', q, 1) for q in fo[:2]]+[('line', fo[2], kim)])
    if v != 'up':
        xs = [(11, -20.6, 1), (17, -14.6, .8), (5, -23.6, .75)] if v == 'down' else [(3, -22.6, 1), (10, -19, .8)]
        for i, (x, y, k) in enumerate(xs[::-1]): hoa(c, 32.2+.03*i, x, y, H, hoa_, nhi, 2.3*k, 3.3*k, '#8a4a12')
def non_quai_thao(c, p, L, col='#f0d79a', tua='#e0405a'):
    """Non quai thao: the flat festival hat with long silk fringes."""
    H = p.head; v = p.view; s = p.sway
    c.shape(32, [(-25.4, -15.6, 1), (-25.4, -9.4, 1), (-12, -6.6), (0, -6), (12, -6.6), (25.4, -9.4, 1), (25.4, -15.6, 1), (0, -13)], shift(col, .9), tf=H, sh=(1, 0), hl=0, details=[('line', [(-25, -12), (-12, -9.4), (0, -8.8), (12, -9.4), (25, -12)], 2)])
    c.shape(32.1, [(-25.6, -15.6), (-18, -19.4), (0, -21.4), (18, -19.4), (25.6, -15.6), (18, -12.4), (0, -11), (-18, -12.4)], col, tf=H, sh=(1, 1), details=[('line', [(-20, -15.6), (0, -18.6), (20, -15.6)], 2), ('line', [(-20, -15.6), (0, -13.4), (20, -15.6)], 2), ('line', [(-9, -16), (0, -17), (9, -16)], 2), ('line', [(-9, -16), (0, -15), (9, -16)], 2)])
    for k in ((-1, 1) if v != 'left' else (1,)):
        x = k*20 if v != 'left' else 6
        c.stroke(31.8, [(x, -9), (x, -1)], tua, w=2, tf=H); c.shape(31.9, limb([(x, -.6)], [3.6]), KIM, tf=H, sh=(1, 1), hl=0)
        c.shape(31.85, [(x-1.4, .6, 1), (x+1.4, .6, 1), (x+2.6+s*.6, 15, 1), (x-2.6+s*.6, 15, 1)], tua, tf=H, sh=(1, 0), hl=0, details=[('line', [(x, 2), (x+s*.6, 15)], 1)])
def non_la_mai(c, p, L, col='#f7e8bc', hoa_=MAI, nhi='#e0581e', quai='#d8344a'):
    """Conical leaf hat painted with a blossoming branch, red silk strap."""
    H = p.head; v = p.view; m = H if v != 'up' else FX(H)
    c.shape(32, [(0, -27.4), (2, -26.4), (12, -14.6), (22.4, -5.6, 1), (12, -3.2), (0, -2.6), (-12, -3.2), (-22.4, -5.6, 1), (-12, -14.6), (-2, -26.4)], col, sh=(2, 1), tf=H, details=[('line', [(-17, -7), (0, -10 if v != 'up' else -9), (17, -7)], 2), ('line', [(-10, -14), (0, -16), (10, -14)], 2), ('line', [(-1, -26), (-8, -9)], 4)])
    c.stroke(32.1, [(-14, -5.6), (-8, -10), (-1, -11), (5, -15.6)], '#7a4a2c', tf=m); c.stroke(32.1, [(-1, -11), (6, -9)], '#7a4a2c', tf=m)
    for i, (x, y, k) in enumerate(((7, -8.6, .8), (5, -16, .7), (-11, -8.4, .75), (-2.6, -11.4, 1))): hoa(c, 32.2+.03*i, x, y, m, hoa_, nhi, 2.2*k, 3.2*k, '#a0601c')
    if v == 'down':
        for s in (-1, 1): c.stroke(23.6, [(s*14.6, -4), (s*13.6, 9), (s*6, 15.4)], quai, tf=H)
        c.stroke(23.6, [(-6, 15.6), (6, 15.6)], quai, tf=H)
    elif v == 'left': c.stroke(24.6, [(2, -4), (0, 8), (-6, 15)], quai, tf=H)
def dau_lan(c, p, L, col='#e0342c', long='#ffffff', kim='#ffb62e'):
    """Lion dance hat: big friendly eyes, golden horn, pompoms, fluffy brim."""
    H = p.head; v = p.view; fr = R(long, out='#9a7a86', sh='#f0d8b8')
    for k in ((-1, 1) if v != 'left' else (1,)):
        x = k*16 if v != 'left' else 7
        c.shape(31.8, [(x-4, -17), (x+k*1.4-4, -25), (x+k*3, -29, 1), (x+k*2+4, -23), (x+4, -15)], col, tf=H, sh=(1, 1), details=[('poly', [(x-1.6, -18), (x+k*2, -25.4, 1), (x+2.4, -17.4)], '#ffc4a0')] if v != 'up' else [])
    c.shape(32, [(-18, -7, 1), (-18.2, -15), (-11, -23), (0, -25.4), (11, -23), (18.2, -15), (18, -7, 1), (0, -9 if v != 'up' else -6)], col, tf=H, details=[('line', [(-14, -13), (-8, -20), (0, -22), (8, -20), (14, -13)], kim)] if v == 'up' else [])
    X = {'down': 0, 'left': -5, 'up': 0}[v]
    c.shape(32.3, [(X-2.6, -22, 1), (X-2, -27), (X, -32.6, 1), (X+2, -27), (X+2.6, -22, 1)], kim, tf=H, sh=(1, 1))
    if v != 'up':
        for k in ((-1, 1) if v == 'down' else (1,)):
            x = k*7.4 if v == 'down' else -6.4
            c.shape(32.2, limb([(x, -16.6)], [9.6]), kim, tf=H, sh=(1, 1), hl=0); c.shape(32.22, limb([(x, -16.4)], [6.6]), '#ffffff', tf=H, sh=None, hl=0); c.shape(32.24, limb([(x+(0 if v == 'down' else -1), -15.8)], [3.6]), '#2c1a24', tf=H, sh=None, hl=0, outline=False, details=[('px', [(x-1, -16.8)], '#ffffff')])
        if v == 'down': c.shape(32.26, limb([(0, -13.4)], [4.4]), '#ff8a9a', tf=H, sh=(1, 1), hl=1)
    b = [(-17.4, -7), (-9, -9.4), (0, -10.2), (9, -9.4), (17.4, -7)] if v != 'up' else [(-17.4, -7), (-9, -6), (0, -5.6), (9, -6), (17.4, -7)]
    fur(c, 32.1, b, 4.8, H, 11, long)
def mu_canh_chuon(c, p, L, col='#2c2840', kim=KIM, da='#e0344a'):
    """Mandarin cap with two stiff dragonfly wings and gold trims."""
    H = p.head; v = p.view
    if v != 'left':
        for k in (-1, 1): c.shape(31.8, [(k*14, -12, 1), (k*20, -14.6), (k*26, -13.6), (k*27, -10.6), (k*24, -8.2), (k*19, -8.4), (k*14, -9, 1)], R(col, li='#6a629a'), tf=H, sh=(1, 1), details=[('line', [(k*15, -10.6), (k*25.4, -11)], kim)])
    else: c.shape(32.4, [(3, -12.6, 1), (11, -14.6), (20, -13), (20.6, -10), (16, -7.8), (9, -8), (3, -9, 1)], R(col, li='#6a629a'), tf=H, sh=(1, 1), details=[('line', [(4, -10.6), (19, -11)], kim)])
    x = 2 if v == 'left' else 0
    c.shape(31.9, [(x-9, -18, 1), (x-9.6, -26), (x-5, -30), (x+5, -30), (x+9.6, -26), (x+9, -18, 1)], R(col, li='#6a629a'), tf=H, details=[('line', [(x-9, -27), (x, -28.6), (x+9, -27)], kim)])
    c.shape(32, [(-17, -7, 1), (-17, -15), (-11, -21), (0, -22.6), (11, -21), (17, -15), (17.4, -7, 1), (0, -9 if v != 'up' else -5.6)], R(col, li='#6a629a'), tf=H, pattern=hem(kim, 2), details=[('line', [(-16, -15), (-8, -19), (0, -20), (8, -19), (16, -15)], kim)] if v != 'up' else [])
    if v != 'up': X = 0 if v == 'down' else -7; c.shape(32.2, [(X, -18.6, 1), (X+3, -15, 1), (X, -11.4, 1), (X-3, -15, 1)], da, tf=H, sh=(1, 1))
def cai_hoa(c, p, L, col=MAI, nhi='#e0581e', la='#4a9a4e', out='#9a5a14'):
    """Spray of blossoms and buds pinned beside the ear."""
    H = p.head; v = p.view; k = {'down': -1, 'left': 1, 'up': 1}[v]; x = {'down': -12.6, 'left': 4, 'up': 12.6}[v]; y = -8
    c.stroke(32.8, [(x-k*6, y-7), (x, y-2), (x+k*3, y+7)], '#7a4a2c', w=2, tf=H)
    for a, b in ((-k*8, -7.6), (k*4.4, 7.4)): c.shape(32.85, limb([(x+a, y+b)], [3]), col, tf=H, sh=(1, 1), hl=0)
    for a, b in ((k*5.4, 0), (-k*5, 2.4)): c.shape(32.82, [(x+a*.3, y+b, 1), (x+a, y+b-2), (x+a*1.6, y+b, 1), (x+a, y+b+1.6)], la, tf=H, sh=(1, 1), hl=0)
    hoa(c, 33, x-k*3.6, y-4.4, H, col, nhi, 2.1, 3, out); hoa(c, 33.1, x+k*1.4, y+1.6, H, col, nhi, 2.9, 4, out)

# ---------------------------------------------------------------- neck
def li_xi(c, p, L, col='#e0242f', kim=KIM):
    """Lucky money envelope on a golden cord."""
    B = p.body; v = p.view; s = p.sway
    if v == 'up': c.stroke(12.6, [(-5, -32), (-2.6, -29.6), (2.6, -29.6), (5, -32)], kim, w=2, tf=B); return
    X = 0 if v == 'down' else -5.6
    c.stroke(12.6, [(-5, -31.6), (-3, -27.4), (0, -26)] if v == 'down' else [(2, -31.4), (-3, -28.6), (X, -26)], kim, tf=B)
    if v == 'down': c.stroke(12.6, [(5, -31.6), (3, -27.4), (0, -26)], kim, tf=B)
    w = 3.6 if v == 'down' else 2.4; k = 2.4 if v == 'down' else 1.4
    c.shape(12.7, [(X-w, -26.6, 1), (X+w, -26.6, 1), (X+w, -16.8, 1), (X-w, -16.8, 1)], col, tf=B, sh=(1, 1), hl=0, pattern=hem(kim, 1), details=[('line', [(X-w, -26), (X, -23), (X+w, -26)], kim), ('px', [(X+a, -20.4+b) for a, b in ((0, -1), (-1, 0), (0, 0), (1, 0), (0, 1))], kim), ('px', [(X, -20.4)], col)])
    c.shape(12.6, [(X-1, -16.4, 1), (X+1, -16.4, 1), (X+k*.8+s*.5, -12, 1), (X-k*.8+s*.5, -12, 1)], kim, tf=B, sh=(1, 0), hl=0)
def kieng(c, p, L, col='#ffcf3e'):
    """Kieng: the solid gold neck ring worn over an ao dai, with a small chased lock."""
    B = p.body; v = p.view; r = R(col, out='#8a5210')
    q = {'down': [(-6, -32), (-4.8, -29), (0, -27.4), (4.8, -29), (6, -32)], 'left': [(-5.6, -31), (-5, -28.4), (-1, -28.2), (4, -31.4)], 'up': [(-6, -32), (-3, -30), (0, -29.6), (3, -30), (6, -32)]}[v]
    c.shape(18.5, limb(spline(q, False), [1.5]), r, tf=B, sh=None, hl=1)
    if v != 'up': x = 0 if v == 'down' else -4.6; c.shape(18.6, limb([(x, -25)], [3.2]), R('#e0344a', out='#8a5210'), tf=B, sh=(1, 1), hl=1)

def khan_lua(c, p, L, col='#ff9cba', vien='#fff4f8', hoa_='#ffffff'):
    """Long silk scarf printed with blossoms, both ends floating."""
    B = p.body; v = p.view; s = p.sway; w = 7.4 if v != 'left' else 6.6; f = flowers(hoa_, '#e0487a', 6, 6)
    if v == 'down':
        for k, y in ((-1, -12.6), (1, -15.6)): c.shape(18.9, [(k*1.6, -30, 1), (k*6.2, -30.4, 1), (k*7+s*.8, y, 1), (k*2+s*.8, y+.6, 1)], col, tf=B, sh=(1, 1), hl=0, pattern=both(f, hem(vien, 1)))
    elif v == 'left': c.shape(18.9, [(-6.2, -30, 1), (-1.8, -30, 1), (-2-s, -13.4, 1), (-7.2-s, -13.4, 1)], col, tf=B, sh=(1, 1), hl=0, pattern=both(f, hem(vien, 1)))
    else: c.shape(18.9, [(-5, -30, 1), (5, -30, 1), (3, -25.4), (0, -23.6, 1), (-3, -25.4)], col, tf=B, sh=(1, 1), hl=0, pattern=f)
    c.shape(19, [(-w, -33), (0, -31.6), (w, -33), (w+.2, -29.4), (0, -27), (-w-.2, -29.4)], col, tf=B, sh=(1, 1), details=[('line', [(-w, -31), (0, -29.4), (w, -31)], 2)])

# ---------------------------------------------------------------- back
def canh_cay(c, p, L, col=DAO, nhi='#e0487a', go='#7a4a34', out='#a83a68', nu='#ff7aa8'):
    """A blossoming branch carried on the back."""
    B = p.body; v = p.view; s = p.sway*.6; z = {'down': -30, 'left': 24.6, 'up': 31.4}[v]
    X = (lambda x, y: (x+s*(-y-16)/30, y)) if v == 'down' else (lambda x, y: (-x+s*(-y-16)/30, y)) if v == 'up' else (lambda x, y: ((x*.42 if x > 0 else -x*.1)+7, y))
    br = [([(-8, -14), (2, -26), (14, -38), (24, -50), (26, -62)], [3.4, 3.2, 2.8, 2.2, 1.6]), ([(14, -38), (24, -40), (30, -46)], [2.6, 2, 1.6]), ([(2, -26), (-12, -36), (-24, -42), (-27, -52)], [2.8, 2.4, 2, 1.6]), ([(20, -45), (19, -56), (15, -66)], [2.2, 1.8, 1.4])]
    for q, w in br: c.shape(z, limb([X(*a) for a in q], w), go, tf=B, sh=(1, 0), hl=0)
    bl = [(27, -62, .9), (30, -47, .9), (23, -51, 1.1), (21.4, -39, 1), (15.6, -66, .9), (-27, -52.6, .9), (-23.6, -42.4, 1.1), (-15, -35.6, .85), (16, -56, .8)]
    for i, (x, y, k) in enumerate(bl): hoa(c, z+.1+.03*i, *X(x, y), B, col, nhi, 2.4*k, 3.4*k, out)
    for x, y in ((28, -55), (-28, -46), (19.6, -61), (27, -42)): c.shape(z+.05, limb([X(x, y)], [2.6]), nu, tf=B, sh=None, hl=0)
def ba_lo_banh_chung(c, p, L, col='#3f9a4a', lat='#f4e6b4'):
    """Banh chung backpack: square green leaf parcel tied with bamboo strings."""
    B = p.body; v = p.view
    if v == 'down':
        c.shape(-25, [(-11, -30, 1), (11, -30, 1), (11, -14.6, 1), (-11, -14.6, 1)], col, tf=B, sh=(1, 1))
        for s in (-1, 1): c.stroke(9.6, [(s*4.4, -31.4), (s*4.2, -26), (s*5, -20)], R(lat)[0], w=4, tf=B); c.stroke(9.7, [(s*4.4, -31.4), (s*4.2, -26), (s*5, -20)], lat, w=2, tf=B)
    elif v == 'left':
        c.shape(24.6, [(4.4, -31, 1), (12.6, -31, 1), (12.6, -15, 1), (4.4, -15, 1)], col, tf=B, sh=(1, 1), details=[('line', [(4, -26), (13, -26)], lat), ('line', [(4, -20), (13, -20)], lat)]); c.stroke(9.6, [(4, -30), (-2.4, -29), (-2, -22), (4, -19)], R(lat)[2], w=2, tf=B)
    else:
        q = 9.4; c.shape(31.2, [(-q, -33, 1), (q, -33, 1), (q, -14.4, 1), (-q, -14.4, 1)], col, tf=B, sh=(2, 2), details=[('line', [(-q, -31), (q, -16)], 2), ('line', [(-q, -25), (4, -14.4)], 2), ('line', [(-2, -33), (q, -23)], 4)]+[('line', [(x, -34), (x, -14)], lat) for x in (-3.5, 3.5)]+[('line', [(-10, y), (10, y)], lat) for y in (-27, -20.6)])
        c.shape(31.3, [(-3.4, -27, 1), (3.4, -27, 1), (3.4, -20.6, 1), (-3.4, -20.6, 1)], DO, tf=B, sh=(1, 1), hl=0, details=[*bong(-.5, -24.4, KIM, '#fff2c8')])
def long_den(c, p, L, col='#e0242f', kim=KIM, go='#8a5a34'):
    """Silk lantern swinging from a bamboo pole behind the shoulder."""
    B = p.body; v = p.view; s = p.sway*1.6; z = {'down': -30, 'left': 24.6, 'up': 31.4}[v]; k = {'down': 1, 'left': 1, 'up': -1}[v]
    a, b = ((-6, -14), (26, -64)) if v != 'left' else ((2, -14), (20, -62))
    c.shape(z, limb([(k*a[0], a[1]), (k*b[0], b[1])], [2.4, 2]), go, tf=B, sh=(1, 0), hl=0)
    x, y = k*b[0]+s, b[1]+12; r = 7.4 if v != 'left' else 6.8
    c.stroke(z+.1, [(k*b[0], b[1]), (x, y-6)], '#5a3a24', tf=B, smooth=False)
    c.shape(z+.2, [(x-4.6, y-6), (x+4.6, y-6), (x+r, y), (x+4.6, y+6), (x-4.6, y+6), (x-r, y)], col, tf=B, sh=(2, 1), details=[('line', [(x-2.4, y-6), (x-3.6, y), (x-2.4, y+6)], 1), ('line', [(x+2.4, y-6), (x+3.6, y), (x+2.4, y+6)], 1), ('line', [(x, y-6), (x, y+6)], 4)])
    for d in (-6.6, 6.6): c.shape(z+.3, [(x-3.4, y+d-1, 1), (x+3.4, y+d-1, 1), (x+3.4, y+d+1, 1), (x-3.4, y+d+1, 1)], kim, tf=B, sh=(1, 0), hl=0)
    c.shape(z+.25, [(x-1, y+7, 1), (x+1, y+7, 1), (x+1.8+s*.4, y+15, 1), (x-1.8+s*.4, y+15, 1)], kim, tf=B, sh=(1, 0), hl=0)

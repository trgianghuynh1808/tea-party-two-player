"""Vector -> crisp pixel-art renderer for the chibi paper doll. Every shape is a closed spline in "sprite pixels"
(origin = between the feet, y up is negative); it is rasterised without anti-aliasing, cel-shaded from its own
colour ramp and gets a 1 px dark outline of its own hue."""
import colorsys, math
import numpy as np
from PIL import Image, ImageDraw

SS = 8

def fl(v): return int(math.floor(v+1e-6))  # same pixel whatever the rounding noise of the transforms

def hx(c):
    if isinstance(c, str):
        c = c.lstrip('#'); return tuple(int(c[i:i+2], 16) for i in (0, 2, 4))
    return tuple(c)

def shift(c, dv, ds=0, toward=None, k=0.0):
    r, g, b = [x/255 for x in hx(c)]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    v = min(1, max(0, v*dv)); s = min(1, max(0, s+ds))
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    c = np.array([r, g, b])*255
    if toward is not None: c = c*(1-k)+np.array(hx(toward))*k
    return tuple(int(round(x)) for x in c)

class Ramp:
    """0 outline, 1 deep shadow, 2 shadow, 3 base, 4 light"""
    def __init__(s, base, out=None, sh=None, li=None):
        s.base = hx(base)
        lum = sum(s.base)/765
        s.c = [hx(out) if out else shift(base, .30 if lum > .3 else .42, .05, '#2a1838', .45),
               shift(base, .66, .08, '#4a3070', .18),
               hx(sh) if sh else shift(base, .83, .06, '#6a50a0', .12),
               s.base,
               hx(li) if li else shift(base, 1.12, -.06, '#fff6e0', .22)]
    def __getitem__(s, i): return s.c[i]

_cache = {}
def R(c, **k):
    if isinstance(c, Ramp): return c
    key = (c, tuple(sorted(k.items())))
    if key not in _cache: _cache[key] = Ramp(c, **k)
    return _cache[key]

def spline(pts, closed=True, n=6):
    """Catmull-Rom through pts; a point with a third value (truthy) is a sharp corner."""
    P = [(p[0], p[1]) for p in pts]; C = [len(p) > 2 and bool(p[2]) for p in pts]
    N = len(P); out = []
    rng = range(N) if closed else range(N-1)
    for i in rng:
        p1, p2 = P[i], P[(i+1) % N]
        p0 = p1 if C[i] or (not closed and i == 0) else P[(i-1) % N]
        p3 = p2 if C[(i+1) % N] or (not closed and i == N-2) else P[(i+2) % N]
        for k in range(n):
            t = k/n; t2 = t*t; t3 = t2*t
            out.append(tuple(.5*(2*p1[a]+(p2[a]-p0[a])*t+(2*p0[a]-5*p1[a]+4*p2[a]-p3[a])*t2+(3*p1[a]-p0[a]-3*p2[a]+p3[a])*t3) for a in (0, 1)))
    if not closed: out.append(P[-1])
    return out

def limb(pts, widths, end=True):
    """Tapered tube polygon list (union of quads and discs) along pts."""
    widths = list(widths)+[widths[-1]]*(len(pts)-len(widths)); polys = []
    for (x, y), w in zip(pts, widths):
        polys.append([(x+w/2*math.cos(a*math.pi/8), y+w/2*math.sin(a*math.pi/8)) for a in range(16)])
    for i in range(len(pts)-1):
        (x1, y1), (x2, y2) = pts[i], pts[i+1]
        d = math.hypot(x2-x1, y2-y1) or 1
        nx, ny = -(y2-y1)/d, (x2-x1)/d
        a, b = widths[i]/2, widths[i+1]/2
        polys.append([(x1+nx*a, y1+ny*a), (x2+nx*b, y2+ny*b), (x2-nx*b, y2-ny*b), (x1-nx*a, y1-ny*a)])
    if not end: del polys[len(pts)-1]
    return polys

def along(pts, t0, t1):
    """Part of a polyline between fractions t0..t1 of its length."""
    seg = [math.dist(pts[i], pts[i+1]) for i in range(len(pts)-1)]; L = sum(seg)
    def at(t):
        d = t*L
        for i, s in enumerate(seg):
            if d <= s or i == len(seg)-1:
                k = d/s if s else 0
                return (pts[i][0]+(pts[i+1][0]-pts[i][0])*k, pts[i][1]+(pts[i+1][1]-pts[i][1])*k)
            d -= s
    out = [at(t0)]; d = 0
    for i, s in enumerate(seg[:-1]):
        d += s
        if t0*L < d < t1*L: out.append(pts[i+1])
    return out+[at(t1)]

class T:
    """2D transform: rotate (deg) about the origin, then move."""
    def __init__(s, x=0, y=0, rot=0, sx=1, sy=1):
        a = math.radians(rot); s.x, s.y, s.rot, s.sx, s.sy = x, y, rot, sx, sy
        s.c, s.s = math.cos(a), math.sin(a)
    def __call__(s, p):
        x, y = p[0]*s.sx, p[1]*s.sy
        q = (x*s.c-y*s.s+s.x, x*s.s+y*s.c+s.y)
        return q+tuple(p[2:])
    def then(s, o):
        class C:
            rot = s.rot+o.rot
            def __call__(self, p): return o(s(p))
        return C()

class Canvas:
    def __init__(s, w=72, h=88, ox=None, oy=None):
        s.w, s.h = w, h
        s.ox = int(w//2 if ox is None else ox); s.oy = int(h-4 if oy is None else oy)
        s.items = []; s.n = 0
    def mask(s, polys):
        """Pixels at least half covered. Works on the bounding box only, in integer sub-pixels, so the result does not
        depend on the size of the canvas or on where its origin is."""
        out = np.zeros((s.h, s.w), bool); q = [[(fl(x*SS), fl(y*SS)) for x, y in p] for p in polys]
        xs = [x for p in q for x, _ in p]; ys = [y for p in q for _, y in p]
        if not xs: return out
        x0, x1, y0, y1 = min(xs)//SS-1, max(xs)//SS+2, min(ys)//SS-1, max(ys)//SS+2
        im = Image.new('1', ((x1-x0)*SS, (y1-y0)*SS)); d = ImageDraw.Draw(im)
        for p in q: d.polygon([(x-x0*SS, y-y0*SS) for x, y in p], fill=1)
        a = np.asarray(im).reshape(y1-y0, SS, x1-x0, SS).sum((1, 3)) >= SS*SS*.5
        X, Y = x0+s.ox, y0+s.oy; l, t = max(0, -X), max(0, -Y); r, b = min(x1-x0, s.w-X), min(y1-y0, s.h-Y)
        if r > l and b > t: out[Y+t:Y+b, X+l:X+r] = a[t:b, l:r]
        return out
    def add(s, z, fn, slot=None):
        s.items.append((z+getattr(s, 'zoff', 0)+(getattr(s, 'zhead', 0) if z >= 18 else 0), s.n, slot if slot is not None else getattr(s, 'slot', ''), fn)); s.n += 1
    def shape(s, z, polys, ramp, sh=(2, 2), hl=1, outline=True, details=(), tf=None, pattern=None, clip=None):
        """polys: one spline polygon (points) or a list of raw polygons. details: (kind, pts, colour[, width])."""
        ramp = R(ramp)
        if polys and isinstance(polys[0], tuple): polys = [spline(polys)]
        t = tf or (lambda p: p)
        polys = [[t(p) for p in q] for q in polys]
        m = s.mask(polys)
        if clip is not None: m = m & clip
        hc = getattr(s, 'hairclip', None)
        if hc is not None and str(getattr(s, 'slot', '')).startswith('toc_'): m = m & hc
        turn = getattr(s, 'turn', 0)  # two people on one canvas may lie differently
        def draw(img, a):
            put(img, a, m, ramp, sh, hl, outline); s.turn = turn
            if pattern: pattern(img, m, ramp, s)
            for d in details:
                k, pts, col = d[:3]
                col = ramp[col] if isinstance(col, int) else hx(col)
                if k == 'poly': dm = s.mask([[t(p) for p in spline(pts)]])
                elif k == 'line': dm = s.line([t(p) for p in spline(pts, False)], d[3] if len(d) > 3 else 1)
                elif k == 'px':
                    dm = np.zeros_like(m)
                    for p in pts:
                        x, y = t(p); xi, yi = fl(x)+s.ox, fl(y)+s.oy
                        if 0 <= xi < s.w and 0 <= yi < s.h: dm[yi, xi] = 1
                img[dm & m, :3] = col
        s.add(z, draw)
        return m
    def line(s, pts, w=1):
        im = Image.new('1', (s.w, s.h)); d = ImageDraw.Draw(im)
        q = [(fl(x)+s.ox, fl(y)+s.oy) for x, y in pts]
        d.line(q, fill=1, width=int(w)); return np.asarray(im)
    def cast(s, z, polys, to, tf=None):
        """Soft contact shadow of the hair: paints the plain skin pixels of the bare head (`s.headskin`, set by the
        mannequin). It never looks at the picture below, so it can ship inside the hair layer."""
        t = tf or (lambda p: p)
        if isinstance(polys[0], tuple): polys = [spline(polys)]
        m = s.mask([[t(p) for p in q] for q in polys]) & s.headskin
        def draw(img, a): img[m] = (*to, 255)
        s.add(z, draw)
    def stroke(s, z, pts, col, w=1, tf=None, smooth=True):
        t = tf or (lambda p: p)
        m = s.line([t(p) for p in (spline(pts, False) if smooth else pts)], w)
        def draw(img, a): img[m, :3] = hx(col); img[m, 3] = 255
        s.add(z, draw)
    def stamp(s, z, rows, pal, x, y, flip=False):
        """Pixel stamp with its top-left at sprite position x, y."""
        H = getattr(s, 'head', None)
        if H and abs(H.rot) > 45:  # lying: turn the stamp a quarter around the head
            g = np.array([list(r[::-1] if flip else r) for r in rows]); flip = False; hx0, hy0 = H((0, 0))
            cx, cy = H((x-hx0+g.shape[1]/2, y-hy0+g.shape[0]/2)); g = np.rot90(g, -1 if H.rot > 0 else 1)
            rows = [''.join(r) for r in g]; x, y = cx-g.shape[1]/2, cy-g.shape[0]/2
        elif H and abs(H.rot) > 8:  # tilted: upright stamp whose middle follows the head
            w, h = len(rows[0]), len(rows); hx0, hy0 = H((0, 0)); x, y = H((x-hx0+w/2, y-hy0+h/2)); x, y = x-w/2, y-h/2
        X, Y = fl(x)+s.ox, fl(y)+s.oy
        def draw(img, a):
            for j, r in enumerate(rows):
                for i, ch in enumerate(r[::-1] if flip else r):
                    if ch in pal and 0 <= Y+j < s.h and 0 <= X+i < s.w:
                        img[Y+j, X+i] = (*hx(pal[ch]), 255)
        s.add(z, draw)
    def render(s, only=None, zmin=-1e9, zmax=1e9):
        img = np.zeros((s.h, s.w, 4), np.uint8)
        for z, n, slot, fn in sorted(s.items, key=lambda q: (q[0], q[1])):
            if (only is None or slot in only) and zmin <= z < zmax: fn(img, None)
        return Image.fromarray(img)

def below(m, w, c):
    """m moved w pixels towards the head: `m & ~below(m, w, c)` = the lowest w pixels, also when the body is lying."""
    t = getattr(c, 'turn', 0)
    return sft(m, w, 0) if t > 0 else sft(m, -w, 0) if t < 0 else sft(m, 0, -w)

def sft(m, dx, dy):
    o = np.zeros_like(m); H, W = m.shape
    o[max(0, dy):H+min(0, dy), max(0, dx):W+min(0, dx)] = m[max(0, -dy):H+min(0, -dy), max(0, -dx):W+min(0, -dx)]
    return o

def put(img, a, m, ramp, sh, hl, outline):
    if outline:
        o = (sft(m, 1, 0) | sft(m, -1, 0) | sft(m, 0, 1) | sft(m, 0, -1)) & ~m
        img[o] = (*ramp[0], 255)
    img[m] = (*ramp[3], 255)
    if sh:
        d = m & ~sft(m, -sh[0], -sh[1]); img[d, :3] = ramp[2]
        if max(sh) > 2: d = m & ~sft(m, -1, -1); img[d, :3] = ramp[1]
    if hl:
        d = m & ~sft(m, hl, hl) & sft(m, -1, -1); img[d, :3] = ramp[4]

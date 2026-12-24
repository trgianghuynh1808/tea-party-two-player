"""Draws every item in every pose and both builds, cut into pieces per drawing level, and packs them into one PNG + JSON
per item. Skin, hair and eyes are drawn with marker colours that the game swaps for the chosen palette."""
import hashlib, io, json, os
from multiprocessing import Pool
from catalog import *
import engine
from poses import *

# ---------------------------------------------------------------- palettes
def skin_table(c): r = skin(c); return [*r.c, LIP(r), BLUSH(r)]
def hair_table(c): r = R(c); u = R(r[2]); return [*r.c, u[0], u[1], u[2], u[4], hx(shift(c, .75))]  # u: ramp of the shaved under-hair
TABLES = {'skin': {k: skin_table(k) for k in SKINS}, 'hair': {k: hair_table(v) for k, v in HAIR_COLS.items()}, 'eye': {k: iris(v) for k, v in EYE_COLS.items()}}
MARK = {'skin': lambda i: (255, 0, 16+i*16), 'hair': lambda i: (0, 255, 16+i*16), 'eye': lambda i: (0, 16+i*16, 255)}
MARKS = {k: [MARK[k](i) for i in range(len(next(iter(t.values()))))] for k, t in TABLES.items()}
hexs = lambda cs: ['#%02x%02x%02x' % tuple(c) for c in cs]
class Fixed(Ramp):
    def __init__(s, c): s.c = list(c); s.base = c[3]
def marked_look(fem):
    """A look whose skin, hair and eyes come out in marker colours."""
    k, h = MARKS['skin'], MARKS['hair']; key = '#%02x%02x%02x' % h[3]
    for c in (key, h[3]): engine._cache[(c, ())] = Fixed(h[:5])
    engine._cache[(h[2], ())] = Fixed([h[5], h[6], h[7], h[2], h[8]])
    engine._cache[(h[2], (('out', h[0]),))] = Fixed([h[0], h[6], h[7], h[2], h[8]])
    return {'female': fem, 'skin': Fixed(k[:5]), 'lip': k[5], 'blush': k[6], 'hair': key, 'brow': h[9], 'iris': MARKS['eye'], 'hairstyle': None, 'items': []}

# ---------------------------------------------------------------- pieces
BUILDS = {'f': True, 'm': False}; W, OX, OY = 224, 112, 150  # big enough that nothing is ever cut here
def jobs():
    yield 'than', ''
    for i in I:
        yield i, ''
        if I[i][0] == 'toc': yield i, '-flat'; yield i, '-deep'
    yield 'fx_tim', ''
def pieces(id, variant, fem):
    """{pose: [(z, dx, dy, rgba)]}"""
    out = {}; L = marked_look(fem)
    for key, fn in POSES.items():
        if id == 'fx_tim' and key != 'kiss': continue
        p = fn(fem); c = Canvas(W, W, OX, OY)
        if id == 'fx_tim': hearts(c); its = c.items
        else:
            setup(c, p, L, id == 'than' or I[id][0] == 'toc'); n = len(c.items)  # only hair looks at the head (cast)
            if id == 'than': its = c.items
            else:
                if variant: c.hairclip = flat_clip(c, p.head, variant[1:])
                wear_on(c, p, L, id); its = c.items[n:]
        levels = {}
        for q in its: levels.setdefault(round(q[0], 4), []).append(q)
        for z in sorted(levels):
            c.items = levels[z]; a = np.asarray(c.render()); al = a[..., 3] > 0
            if not al.any(): continue
            ys, xs = np.where(al.any(1))[0], np.where(al.any(0))[0]; y0, y1, x0, x1 = ys[0], ys[-1]+1, xs[0], xs[-1]+1
            assert y0 > 0 and x0 > 0 and y1 < W and x1 < W, ('outside the drawing board', id, key)
            out.setdefault(key, []).append((z, int(x0-OX), int(y0-OY), a[y0:y1, x0:x1].copy()))
    return out

def pack(P):
    """-> (png bytes, json bytes). Equal pictures share a cell; shelves sorted by height; always the same result."""
    cells = {}
    for ps in P.values():
        for *_, a in ps: cells.setdefault((a.shape, a.tobytes()), a)
    order = sorted(cells, key=lambda k: (-k[0][0], -k[0][1], k[1])); area = sum((k[0][0]+1)*(k[0][1]+1) for k in order)
    width = max([64]+[k[0][1] for k in order]+[int(math.ceil(math.sqrt(area)/16))*16]); x = y = shelf = 0; at = {}
    for k in order:
        h, w = k[0][:2]
        if x+w > width: x, y, shelf = 0, y+shelf+1, 0
        at[k] = (x, y); x += w+1; shelf = max(shelf, h)
    img = np.zeros((max(1, y+shelf), width, 4), np.uint8)
    for k, (x, y) in at.items(): a = cells[k]; img[y:y+a.shape[0], x:x+a.shape[1]] = a
    img[img[..., 3] == 0] = 0
    cols, idx = np.unique(img.reshape(-1, 4), axis=0, return_inverse=True); b = io.BytesIO()
    if len(cols) <= 256:  # exact palette: same RGBA pixels, about half the bytes
        im = Image.fromarray(idx.reshape(img.shape[:2]).astype(np.uint8)); im.putpalette(cols[:, :3].tobytes()); im.save(b, 'PNG', optimize=True, transparency=bytes(cols[:, 3].tolist()))
    else: Image.fromarray(img).save(b, 'PNG', optimize=True)
    num = lambda z: int(z) if z == int(z) else z
    frames = {key: [[num(z), *at[(a.shape, a.tobytes())], a.shape[1], a.shape[0], dx, dy] for z, dx, dy, a in ps] for key, ps in P.items()}
    return b.getvalue(), json.dumps({'frames': frames}, separators=(',', ':')).encode()
def work(job): return [pack(pieces(*job, fem)) for fem in BUILDS.values()]

def export(out, procs=1, only=None):
    """Writes everything to `out`, replacing what was there. `only`: ids to redraw (while designing), the rest stays."""
    todo = [j for j in jobs() if not only or j[0] in only]; files = {}; items = {}
    with Pool(procs) as pool: done = dict(zip(todo, pool.imap(work, todo)))
    os.makedirs(out+'/items', exist_ok=True)
    for id, var in jobs():
        if (id, var) not in done:
            if not os.path.exists(f'{out}/items/{id}-f{var}.png'): continue
            read = lambda b: tuple(open(f'{out}/items/{id}-{b}{var}.{e}', 'rb').read() for e in ('png', 'json'))
            f = read('f'); done[(id, var)] = [f, read('m') if os.path.exists(f'{out}/items/{id}-m{var}.png') else f]
        f, m = done[(id, var)]; names = {'f': f'items/{id}-f{var}', 'm': f'items/{id}-m{var}' if m != f else f'items/{id}-f{var}'}
        for n, (png, js) in ((names['f'], f), (names['m'], m)): files[n+'.png'] = png; files[n+'.json'] = js
        e = items.setdefault(id, {'slot': {'than': 'than', 'fx_tim': 'fx'}.get(id) or I[id][0]})
        e[var[1:] or 'files'] = names
        if id in FLAT: e['flatHair'] = FLAT[id]
        if id in NPC: e['npc'] = True
    h = hashlib.sha256()
    for n in sorted(files): h.update(n.encode()); h.update(files[n])
    poses = {}
    for k, (w, hh, ox, oy) in FRAME.items():
        poses[k] = {'w': w, 'h': hh, 'ox': ox, 'oy': oy}
        if k.startswith(('hold', 'fish')): poses[k]['hand'] = hands(k)
    man = {'items': items, 'colors': {'placeholders': {k: hexs(v) for k, v in MARKS.items()}, 'tables': {k: {n: hexs(c) for n, c in t.items()} for k, t in TABLES.items()}}, 'poses': poses, 'pairs': PAIRS}
    h.update(json.dumps(man, sort_keys=True).encode()); man = {'version': h.hexdigest()[:12], **man}
    files['manifest.json'] = json.dumps(man, separators=(',', ':'), ensure_ascii=False).encode()
    for f in os.listdir(out+'/items'):
        if 'items/'+f not in files: os.remove(out+'/items/'+f)
    for n, b in files.items(): open(f'{out}/{n}', 'wb').write(b)
    return files

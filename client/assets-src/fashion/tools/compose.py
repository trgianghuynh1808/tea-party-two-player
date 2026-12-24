"""Puts exported layers together exactly as the game does (../CONTRACT.md, part 3). Reads only the exported files."""
import json
import numpy as np
from PIL import Image
ORDER = ['than', 'toc', 'ao', 'quan', 'bo', 'giay', 'mu', 'kinh', 'co', 'lung', 'duoi']
rgb = lambda h: tuple(int(h[i:i+2], 16) for i in (1, 3, 5))

class Wardrobe:
    def __init__(s, root):
        s.root = root; s.m = json.load(open(root+'/manifest.json')); s.cache = {}; s.tint = {}
    def file(s, name):
        if name not in s.cache: s.cache[name] = (np.asarray(Image.open(f'{s.root}/{name}.png').convert('RGBA')), json.load(open(f'{s.root}/{name}.json'))['frames'])
        return s.cache[name]
    def coloured(s, name, cols):
        """cols: {'skin': id, 'hair': id, 'eye': id}"""
        k = (name, *cols.values())
        if k not in s.tint:
            a = s.file(name)[0]; o = a.copy(); c = s.m['colors']
            for g, id in cols.items():
                for frm, to in zip(c['placeholders'][g], c['tables'][g][id]): o[(a[..., :3] == rgb(frm)).all(-1) & (a[..., 3] > 0), :3] = rgb(to)
            if len(s.tint) > 400: s.tint.clear()
            s.tint[k] = o
        return s.tint[k]
    def layers(s, look, pose):
        """look: {'female', 'colors', 'items': [ids, hairstyle included]} -> [(z, order, n, dx, dy, picture)]"""
        M = s.m['items']; b = 'f' if look['female'] else 'm'; press = next((M[i]['flatHair'] for i in look['items'] if M[i].get('flatHair')), 'files'); out = []
        for id in ['than']+list(look['items']):
            e = M[id]; name = (e[press] if e['slot'] == 'toc' else e['files'])[b]; img = s.coloured(name, look['colors'])
            for n, (z, x, y, w, h, dx, dy) in enumerate(s.file(name)[1].get(pose, [])): out.append((z, ORDER.index(e['slot']), n, dx, dy, img[y:y+h, x:x+w]))
        return out
    @staticmethod
    def paint(W, H, ox, oy, pieces):
        o = np.zeros((H, W, 4), np.uint8)
        for z, _, _, dx, dy, a in sorted(pieces, key=lambda q: q[:3]):
            X, Y = ox+dx, oy+dy; h, w = a.shape[:2]; t, l, b, r = max(0, -Y), max(0, -X), min(h, H-Y), min(w, W-X)
            if b <= t or r <= l: continue
            q = a[t:b, l:r]; m = q[..., 3] > 0; o[Y+t:Y+b, X+l:X+r][m] = q[m]
        return o
    def one(s, look, pose):
        right = '_right' in pose; P = pose.replace('_right', '_left'); f = s.m['poses'][P]
        o = s.paint(f['w'], f['h'], f['ox'], f['oy'], s.layers(look, P)); return o[:, ::-1] if right else o
    def pair(s, name, a, b, f=1):
        P = s.m['pairs'][name]; out = np.zeros((P['h'], P['w'], 4), np.uint8); f %= P['frames']
        for g in sorted({q['group'] for q in P['passes']}):
            todo = []
            for i, q in enumerate(q for q in P['passes'] if q['group'] == g):
                pose = q['pose'].replace('{f}', str(f))
                if 'fx' in q: n = s.m['items'][q['fx']]['files']['f']; ls = [(z, 0, k, dx, dy, s.file(n)[0][y:y+h, x:x+w]) for k, (z, x, y, w, h, dx, dy) in enumerate(s.file(n)[1][pose])]
                else: ls = s.layers(a if q['who'] == 'a' else b, pose)
                for z, o, n, dx, dy, im in ls:
                    if (q['zmin'] is not None and z < q['zmin']) or (q['zmax'] is not None and z >= q['zmax']): continue
                    if q['mirror']: dx, im = -dx-im.shape[1], im[:, ::-1]
                    todo.append((z+q['zoff']+(q['zhead'] if z >= 18 else 0), i*100+o, n, q['ox']+dx, q['oy']+dy, im))
            layer = s.paint(P['w'], P['h'], 0, 0, todo); m = layer[..., 3] > 0; out[m] = layer[m]
        return out

"""Automatic check of the exported wardrobe: same bytes when drawn again, nothing missing, cut or empty, the body always
covered, and layers put together = drawn directly, pixel by pixel."""
import os, random, re, tempfile
from collections import Counter
import export
from catalog import *
from compose import Wardrobe
from poses import *
HERE = os.path.dirname(os.path.abspath(__file__))
LYING = ('sleep', 'cry', 'carry_top', 'cradle_held')
HAIRS = {True: ('toc_bui_cao', 'nau', 'nau', 'sang'), False: ('toc_ngan_roi', 'hat_de', 'xanh_duong', 'hong')}

def exported(fem, hair, hc, ec, skin_, items):
    """The same look for the composer and for draw()."""
    L = dict(female=fem, hairstyle=hair, hair=HAIR_COLS[hc], eye=EYE_COLS[ec], skin=skin_, items=list(items))
    return {'female': fem, 'colors': {'skin': skin_, 'hair': hc, 'eye': ec}, 'items': full(L)}, L
def contract_ids():
    t = open(HERE+'/../CONTRACT.md', encoding='utf8').read(); ids = {}
    two = t[t.index('## 2.'):t.index('## 3.')]; six = t[t.index('## 6.'):] if '## 6.' in t else ''
    slot = None
    for l in two.splitlines():
        m = re.match(r'- (\w+)\b', l); slot = m.group(1) if m else slot
        if not slot: continue
        for i in re.findall(r'`([a-z_]+)`', re.sub(r'\([^()]*\)|Đầu bếp dùng.*|như trong.*', '', l)): ids[i] = slot
    for i, s in re.findall(r'`([a-z_]+)`[^;(]*\((\w+)', six[:six.find('\n- ')] if '\n- ' in six else six): ids[i] = s
    return ids
def direct_pair(name, a, b, f):
    """Two people drawn directly in one go, each item list moved by the offsets of its pass."""
    P = PAIRS[name]; w, h = P['w'], P['h']; out = Image.new('RGBA', (w, h))
    for g in sorted({q['group'] for q in P['passes']}):
        c = Canvas(w, h, 0, 0); m = False
        for q in P['passes']:
            if q['group'] != g: continue
            m = q['mirror']; c.ox = w-q['ox'] if m else q['ox']; c.oy = q['oy']; n = len(c.items); key = q['pose'].format(f=f)
            if 'fx' in q: hearts(c)
            else: l = a if q['who'] == 'a' else b; draw(l, POSES[key](l['female']), c)
            c.items[n:] = [(z+q['zoff']+(q['zhead'] if z >= 18 else 0), i, s, fn) for z, i, s, fn in c.items[n:] if (q['zmin'] is None or z >= q['zmin']) and (q['zmax'] is None or z < q['zmax'])]
        im = c.render(); out.alpha_composite(im.transpose(Image.FLIP_LEFT_RIGHT) if m else im)
    return np.asarray(out)

def main(out, procs):
    bad = []; err = lambda *a: bad.append(' '.join(map(str, a)))
    # 1. same bytes
    with tempfile.TemporaryDirectory() as t:
        new = export.export(t, procs)
    old = {os.path.relpath(os.path.join(d, f), out): open(os.path.join(d, f), 'rb').read() for d, _, fs in os.walk(out) for f in fs}
    for n in sorted(set(new) | set(old)):
        if new.get(n) != old.get(n): err('KHAC KHI DUNG LAI', n)
    print('1. dung lai:', len(new), 'file, khac', len(bad))
    # 2. ids
    W_ = Wardrobe(out); M = W_.m; want = contract_ids(); slotof = {'macdinh': None, 'npc': 'bo'}
    for i, s in want.items():
        if i not in I: err('THIEU MON', i)
        elif slotof.get(s, s) not in (None, I[i][0]): err('SAI O', i, I[i][0], '!=', s)
    for i in I:
        if i not in want: err('NGOAI HOP DONG', i)
    free = {'ba_lo_trang', 'ao_thun_tron', 'quan_dui'}; print('2. mon:', len(I), '| ban duoc (khong tinh do mac dinh, npc):', len(I)-len(free)-len(NPC), Counter(v[0] for v in I.values()))
    # 3. every item x build x pose
    marks = {tuple(c) for g in export.MARKS.values() for c in g}; n = 0
    for id, e in M['items'].items():
        for var in ('files', 'flat', 'deep'):
            for b, name in e.get(var, {}).items():
                img, fr = W_.file(name); a = img[..., 3]
                if not np.isin(a, (0, 255)).all(): err('ALPHA', name)
                cols = {tuple(c) for c in np.unique(img[a > 0][:, :3], axis=0).tolist()}
                odd = {c for c in cols if (c[0] == 255 and c[1] == 0 or c[1] == 255 and c[0] == 0 or c[2] == 255 and c[0] == 0) and c not in marks}
                if odd: err('MAU GIONG MAU DANH DAU', name, odd)
                for key, f in M['poses'].items():
                    ps = fr.get(key, []); n += 1; slot = e['slot']
                    empty_ok = ((slot == 'kinh' or id == 'vong_co') and ('_up_' in key+'_' or key == 'dance_5')) or (slot in BACK and key.startswith(LYING)) or (slot == 'fx' and key != 'kiss')
                    if not ps and not empty_ok: err('RONG', name, key)
                    if ps and slot in BACK and key.startswith(LYING): err('DO LUNG KHI NAM', name, key)
                    for z, x, y, w, h, dx, dy in ps:
                        if f['ox']+dx < 0 or f['oy']+dy < 0 or f['ox']+dx+w > f['w'] or f['oy']+dy+h > f['h']: err('CAT MEP', name, key, (f['ox']+dx, f['oy']+dy, f['ox']+dx+w, f['oy']+dy+h), (f['w'], f['h']))
                for pn, P in M['pairs'].items():
                    for q in P['passes']:
                        if ('fx' in q) != (slot == 'fx'): continue
                        for k in range(P['frames']):
                            for z, x, y, w, h, dx, dy in fr.get(q['pose'].replace('{f}', str(k)), []):
                                X = q['ox']+(-dx-w if q['mirror'] else dx); Y = q['oy']+dy
                                if X < 0 or Y < 0 or X+w > P['w'] or Y+h > P['h']: err('CAT MEP DOI', name, pn, k, (X, Y, X+w, Y+h))
    print('3. khung:', n, 'loi den day', len(bad))
    # 4. visible when worn, and the body is covered in every pose
    n = 0
    for id, (slot, *_r) in I.items():
        for fem in (True, False):
            hair, hc, ec, sk = HAIRS[fem]; top = 'ba_lo_trang' if fem else 'ao_thun_tron'
            sets = [[id]]+([[id, 'xep_ly'], [id, 'jean']] if slot == 'ao' else [[id, 'so_mi'], [id, 'tre_vai']] if slot == 'quan' else [])
            for si, items in enumerate(sets):
                on, _ = exported(fem, id if slot == 'toc' else hair, hc, ec, sk, [] if slot == 'toc' else items); off, _ = exported(fem, hair, hc, ec, sk, [])
                if slot == 'toc': off = dict(off, items=off['items'][1:])
                for key, fn in POSES.items():
                    a = W_.one(on, key); n += 1; f = FRAME[key]
                    p = fn(fem); c = Canvas(*f); body = c.mask([[p.body(q) for q in spline(torso_pts(p.view, fem, -1.4, -14))]])
                    hole = int((body & (a[..., 3] == 0)).sum())
                    if hole: err('HO THAN', items, fem, key, hole)
                    if si or id in ('quan_dui', top): continue
                    d = int((a != W_.one(off, key)).any(-1).sum())
                    if id == 'vong_co' and key.startswith('carry_back'): continue  # tucked under the chin
                    if d < 6 and W_.file(M['items'][id]['files']['f' if fem else 'm'])[1].get(key): err('KHONG THAY', id, fem, key, d)
    print('4. mac thu:', n, 'loi den day', len(bad))
    # 5. composed = drawn
    rnd = random.Random(7); by = {s: [i for i in I if I[i][0] == s] for s in SLOTS[1:]}; n = 0
    def any_look():
        items = [rnd.choice(by['bo'])] if rnd.random() < .45 else [rnd.choice(by['ao']), rnd.choice(by['quan'])]
        items += [rnd.choice(by[s]) for s, k in (('giay', .8), ('mu', .7), ('kinh', .4), ('co', .4), ('lung', .5), ('duoi', .4)) if rnd.random() < k]
        return exported(rnd.random() < .5, rnd.choice(by['toc']), rnd.choice(list(HAIR_COLS)), rnd.choice(list(EYE_COLS)), rnd.choice(list(SKINS)), items)
    looks = [any_look() for _ in range(60)]
    for t, (e, L) in enumerate(looks):
        for key, fn in POSES.items():
            d = int((W_.one(e, key) != np.asarray(draw(L, fn(L['female']), Canvas(*FRAME[key])))).any(-1).sum()); n += 1
            if d: err('GHEP KHAC VE', key, L['hairstyle'], L['items'], d)
        e2, L2 = looks[(t+1) % len(looks)]
        for pn, P in PAIRS.items():
            f = t % P['frames']; d = int((W_.pair(pn, e, e2, f) != direct_pair(pn, L, L2, f)).any(-1).sum()); n += 1
            if d: err('GHEP DOI KHAC VE', pn, f, L['hairstyle'], L['items'], L2['hairstyle'], L2['items'], d)
    print('5. ghep lop so voi ve thang:', n, 'hinh')
    # sizes
    per = {id: sum(len(new[x+e_]) for x in {v for k in ('files', 'flat', 'deep') for v in e.get(k, {}).values()} for e_ in ('.png', '.json')) for id, e in M['items'].items()}
    big = sorted(per, key=per.get)[-5:][::-1]
    print('dung luong: tong %.0f KB, trung binh moi mon %.1f KB (ca hai dang), lon nhat %s' % (sum(map(len, new.values()))/1024, sum(per.values())/len(per)/1024, ', '.join('%s %.1f' % (i, per[i]/1024) for i in big)))
    kinds = Counter(b.split(' ')[0]+' '+b.split(' ')[1] for b in bad)
    for b in bad: print('  LOI', b)
    print('KET QUA:', 'DAT 100%' if not bad else f'{len(bad)} LOI {dict(kinds)}'); return 1 if bad else 0

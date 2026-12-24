"""Review pictures, put together from the exported files only."""
import os, re
from PIL import Image, ImageDraw, ImageFont
from check import exported
from catalog import *
from compose import Wardrobe
BG, BG2 = (122, 168, 96), (106, 150, 82)
def F(s, b=False):
    try: return ImageFont.truetype('DejaVuSans%s.ttf' % ('-Bold' if b else ''), s)
    except OSError: return ImageFont.load_default(s)
SLOT_NAMES = {'ao': 'ÁO', 'quan': 'QUẦN, VÁY', 'bo': 'NGUYÊN BỘ', 'giay': 'GIÀY', 'mu': 'MŨ, ĐỒ CÀI TÓC', 'kinh': 'KÍNH', 'co': 'KHĂN, VÒNG CỔ', 'lung': 'ĐEO LƯNG', 'duoi': 'ĐUÔI', 'toc': 'TÓC'}
def look(fem, *items, hair=None, hc=None, ec=None, skin_=None):
    return exported(fem, hair or ('toc_bob' if fem else 'toc_ngan_roi'), hc or ('nau' if fem else 'hat_de'), ec or ('nau' if fem else 'xanh_duong'), skin_ or ('sang' if fem else 'hong'), items)[0]
def up(a, z):
    im = Image.fromarray(np.ascontiguousarray(a)); return im.resize((im.width*z, im.height*z), 0)
BASE = {'ao': ['short_jean', 'sneaker'], 'quan': ['ao_thun_tron', 'sneaker'], 'bo': [], 'giay': ['ao_thun_tron', 'short_jean'], 'mu': ['ao_soc', 'jean', 'sneaker'], 'kinh': ['ao_soc', 'jean', 'sneaker'],
        'co': ['ao_thun_tron', 'jean', 'sneaker'], 'lung': ['ao_soc', 'jean', 'sneaker'], 'duoi': ['ao_soc', 'short_jean', 'sneaker'], 'toc': ['ao_soc', 'jean', 'sneaker']}
WHO = {'Mai': (True, 'sang', 'toc_dai_thang', 'nau', 'nau'), 'Linh': (True, 'ngam', 'toc_bob', 'den', 'xanh_la'), 'Khoa': (False, 'hong', 'toc_ngan_roi', 'hat_de', 'xanh_duong'), 'Tuấn': (False, 'nau', 'toc_re_ngoi', 'den', 'vang')}
def person(name, *items, hair=None, hc=None):
    fem, sk, h, c, ec = WHO[name]; return look(fem, *items, hair=hair or h, hc=hc or c, ec=ec, skin_=sk)
def page(path, title, rows, cw=120, head=26, cols=None):
    """rows: [(caption, [pictures])]; every picture is doubled, centred in its cell and stands on the bottom of its row."""
    cols = cols or max(len(r) for _, r in rows); rh = [max(a.shape[0] for a in r)*2+head for _, r in rows]
    S = Image.new('RGB', (cols*cw+16, 44+sum(rh)), BG); d = ImageDraw.Draw(S); d.text((14, 10), title, font=F(20, True), fill='white'); y = 42
    for (t, r), h in zip(rows, rh):
        d.rounded_rectangle((4, y+1, S.width-4, y+h-3), 8, fill=BG2); d.text((14, y+4), t, font=F(15, True), fill='white')
        for j, a in enumerate(r): im = up(a, 2); S.paste(im, (8+j*cw+(cw-im.width)//2, y+h-4-im.height), im)
        y += h
    S.save(path)
def all_items(W, out):
    """Every item on all four characters, from all four sides."""
    for f in os.listdir(out):
        if re.match(r'fashion-(tat-ca-mon|mon)-', f): os.remove(f'{out}/{f}')
    cols = list(HAIR_COLS)
    for s, title in SLOT_NAMES.items():
        ids = [i for i in I if I[i][0] == s]; pages = -(-len(ids)//8)
        for pg in range(pages):
            rows = [(f'{I[i][1]}  ({i})', [W.one(person(w, *BASE[s], *([] if s == 'toc' else [i]), hair=i if s == 'toc' else None, hc=cols[(n+k) % 10] if s == 'toc' else None), f'walk_{v}_1') for k, w in enumerate(WHO) for v in ('down', 'left', 'right', 'up')]) for n, i in enumerate(ids[pg*8:(pg+1)*8])]
            page(f'{out}/fashion-mon-{s}-{pg+1}.png', f'{title} {pg+1}/{pages}: Mai, Linh, Khoa, Tuấn, mỗi người bốn hướng', rows)
def crossings(W, out):
    """Combinations that go wrong easily: hats on every hairstyle, skirts on a chair, things on the back when carried."""
    by = lambda *ss: [i for i in I if I[i][0] in ss and i not in NPC]; hairs = by('toc'); hats = by('mu'); n = 9
    for k, v in enumerate(('down', 'left', 'up')):
        for pg in range(-(-len(hats)//n)):
            page(f'{out}/fashion-cheo-mu-toc-{v}-{pg+1}.png', f'Mũ x tóc, nhìn {("trước", "nghiêng", "sau")[k]} {pg+1}', [(I[m][1], [W.one(person('Mai' if q % 2 else 'Tuấn', 'ao_soc', 'jean', m, hair=h, hc='hat_de'), f'walk_{v}_1') for q, h in enumerate(hairs)]) for m in hats[pg*n:(pg+1)*n]], cw=112)
    low = [i for i in by('quan', 'bo')]
    for pg in range(-(-len(low)//8)):
        page(f'{out}/fashion-cheo-ngoi-{pg+1}.png', f'Quần, váy, nguyên bộ khi ngồi {pg+1}', [(I[i][1], [W.one(person(w, *(['ao_thun_tron'] if I[i][0] == 'quan' else []), i, 'sneaker'), f'sit_{v}') for w in WHO for v in ('down', 'left', 'right', 'up')]) for i in low[pg*8:(pg+1)*8]])
    back = by('lung', 'duoi'); partner = person('Khoa', 'hoodie_xanh', 'jean', 'sneaker'); fem = person('Linh', 'thuy_thu', 'xep_ly', 'tat_cao', hair='toc_hai_chum')
    rows = []
    for i in back:
        a, b = person('Mai', 'ao_soc', 'jean', i), person('Tuấn', 'so_mi', 'kaki', i)
        rows.append((f'{I[i][1]}: cõng, được cõng, bế, được bế, ôm, hôn, ngồi, múa', [W.pair('carry', a, partner), W.pair('carry', partner, a), W.pair('carry', b, fem), W.pair('carry', fem, b), W.pair('cradle', a, partner), W.pair('cradle', partner, a), W.pair('hug', a, partner), W.pair('hug', fem, b), W.pair('kiss', a, partner), W.pair('kiss', fem, b), W.one(a, 'sit_left'), W.one(a, 'sit_up'), W.one(a, 'dance_2'), W.one(b, 'dance_5')]))
    for pg in range(-(-len(rows)//5)): page(f'{out}/fashion-cheo-lung-{pg+1}.png', f'Đồ đeo lưng và đuôi trong động tác đôi {pg+1}', rows[pg*5:(pg+1)*5], cw=200)
    skirts = [i for i in low if i not in ('jean', 'kaki', 'tay_den', 'jogger')]; rows = []
    for i in skirts:
        t = ['ao_thun_tron'] if I[i][0] == 'quan' else []; a, b = person('Mai', *t, i, 'sneaker'), person('Tuấn', *t, i, 'giay_tay')
        rows.append((f'{I[i][1]}: cõng, được cõng, bế, được bế, ôm, hôn, ngủ, ăn vạ', [W.pair('carry', a, partner), W.pair('carry', partner, a), W.pair('carry', fem, b), W.pair('cradle', a, partner), W.pair('cradle', partner, a), W.pair('cradle', fem, b), W.pair('hug', a, b), W.pair('kiss', a, b), W.one(a, 'sleep_0'), W.one(b, 'sleep_0'), W.one(a, 'cry_0'), W.one(b, 'cry_1')]))
    for pg in range(-(-len(rows)//6)): page(f'{out}/fashion-cheo-vay-{pg+1}.png', f'Váy và nguyên bộ trong động tác {pg+1}', rows[pg*6:(pg+1)*6], cw=212)
def actions(W, out):
    A = [look(True, 'cong_chua', 'tat_cao', 'vuong_mien', 'canh_buom', hair='toc_dai_thang'), look(False, 'hoodie_xanh', 'kaki', 'sneaker_do', 'ba_lo'),
         look(True, 'ao_dai_trang', 'bup_be', 'non_la', hair='toc_dai_thang', hc='den', ec='xanh_la', skin_='ngam'), look(False, 'vest', 'giay_tay', 'kinh_tron', hair='toc_re_ngoi', hc='den', ec='vang', skin_='nau'),
         look(True, 'thuy_thu', 'xep_ly', 'tat_cao', 'tai_meo', 'duoi_meo', hair='toc_hai_chum', hc='hong', ec='hong'), look(False, 'dp_dau_bep', 'giay_tay', 'mu_bep'), look(True, 'dp_phuc_vu', 'sneaker', hair='toc_duoi_ngua')]
    one = lambda who, *ks: [W.one(A[w], k) for w in who for k in ks]; two = lambda k, *ps: [W.pair(k, A[a], A[b], f) for a, b, f in ps]
    rows = [('Đi, đứng', one((4, 6), 'walk_down_0', 'walk_down_1', 'walk_left_0', 'walk_left_2', 'walk_right_0', 'walk_up_0')), ('Cầm đồ', one((1, 5, 6), 'hold_down_1', 'hold_left_0', 'hold_right_2', 'hold_up_1')),
            ('Ngồi', one((0, 3, 4), 'sit_down', 'sit_left', 'sit_right', 'sit_up')), ('Múa (nữ)', one((4,), *[f'dance_{f}' for f in range(6)])+one((0,), 'dance_0', 'dance_3')), ('Múa (nam)', one((3,), *[f'dance_{f}' for f in range(6)])+one((1,), 'dance_2', 'dance_5')),
            ('Ngủ, ăn vạ', one((0, 1), 'sleep_0', 'cry_0', 'cry_1')), ('Câu cá', one((1, 4), 'fish_down_0', 'fish_down_1', 'fish_left_0', 'fish_left_1', 'fish_up_1')),
            ('Cõng', two('carry', (3, 0, 0), (3, 0, 1), (4, 1, 2), (1, 2, 1), (5, 6, 0), (0, 3, 1))), ('Bế', two('cradle', (1, 0, 1), (3, 4, 0), (3, 2, 1), (0, 1, 2), (4, 3, 1), (5, 6, 1), (1, 3, 1))),
            ('Ôm', two('hug', (3, 0, 0), (1, 4, 0), (2, 3, 0), (5, 6, 0), (0, 4, 0))), ('Hôn', two('kiss', (3, 0, 0), (1, 4, 0), (2, 3, 0), (5, 6, 0), (0, 4, 0)))]
    hs = [max(np.where(a[..., 3].any(1))[0][-1]+1-np.where(a[..., 3].any(1))[0][0] for a in r)*2+22 for _, r in rows]
    S = Image.new('RGB', (1830, 60+sum(hs)), BG); d = ImageDraw.Draw(S); y = 52; d.text((14, 12), 'ĐỘNG TÁC - ghép từ các tấm lớp đã xuất, phóng 2 lần', font=F(22, True), fill='white')
    for (t, r), h in zip(rows, hs):
        d.rounded_rectangle((8, y, S.width-8, y+h-6), 8, fill=BG2); d.text((18, y+h//2-12), t, font=F(17, True), fill='white'); x = 160
        for a in r:
            b = np.where(a[..., 3].any(1))[0][-1]+1; xs = np.where(a[..., 3].any(0))[0]; im = up(a[:b, xs[0]:xs[-1]+1], 2); S.paste(im, (x, y+h-14-im.height), im); x += im.width+20
        y += h
    S.save(out+'/fashion-dong-tac.png')
def main(src, out):
    os.makedirs(out, exist_ok=True); W = Wardrobe(src); all_items(W, out); crossings(W, out); actions(W, out); print('saved in', out)

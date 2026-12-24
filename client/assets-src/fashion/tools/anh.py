"""Review pictures, put together from the exported files only."""
import os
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
def all_items(W, out):
    ids = [i for s in SLOT_NAMES for i in I if I[i][0] == s]; C, Rw, cw, ch = 4, 7, 492, 222; pages = -(-len(ids)//(C*Rw)); cols = list(HAIR_COLS)
    for f in os.listdir(out):
        if f.startswith('fashion-tat-ca-mon'): os.remove(f'{out}/{f}')
    for pg in range(pages):
        part = ids[pg*C*Rw:(pg+1)*C*Rw]; S = Image.new('RGB', (C*cw+16, 56-(-len(part)//C)*ch), BG); d = ImageDraw.Draw(S)
        d.text((14, 12), f'TẤT CẢ {len(ids)} MÓN ĐANG MẶC - trang {pg+1}/{pages} (nữ trước, nữ nghiêng, nam trước, nam sau; phóng 2 lần)', font=F(20, True), fill='white')
        for n, i in enumerate(part):
            x, y = 8+n % C*cw, 50+n//C*ch; s = I[i][0]; d.rounded_rectangle((x+2, y+2, x+cw-4, y+ch-4), 8, fill=BG2); q = ids.index(i)
            for j, (fem, v) in enumerate(((True, 'walk_down_1'), (True, 'walk_left_0'), (False, 'walk_down_1'), (False, 'walk_up_1'))):
                h = i if s == 'toc' else 'toc_bui_cao' if fem and s in ('ao', 'bo', 'co') else None
                im = up(W.one(look(fem, *BASE[s], *([] if s == 'toc' else [i]), hair=h, hc=cols[q % 10] if s == 'toc' else None), v), 2); S.paste(im, (x-8+j*116, y+24), im)
            d.text((x+10, y+6), I[i][1], font=F(13, True), fill='white'); d.text((x+cw-12, y+8), SLOT_NAMES[s], font=F(9), fill='#fffbd0', anchor='ra')
        S.save(f'{out}/fashion-tat-ca-mon-{pg+1}.png')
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
    os.makedirs(out, exist_ok=True); W = Wardrobe(src); all_items(W, out); actions(W, out); print('saved in', out)

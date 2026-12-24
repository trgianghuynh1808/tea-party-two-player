"""Shop catalogue: id -> (slot, Vietnamese name, function, options), see ../CONTRACT.md for the ids and slots.
add(slot, id, name, fn, flatHair=False, npc=False, **options): flatHair = a hat that needs pressed-down hair:
'flat' (True) for hats that hug the head, 'deep' for a brim or cone that hides everything above it."""
from functools import partial
import clothes as K, hair as HA
from engine import *
from body import *

# drawing order of pieces with the same z
SLOTS = ['than', 'toc', 'ao', 'quan', 'bo', 'giay', 'mu', 'kinh', 'co', 'lung', 'duoi']
I = {}; FLAT = {}; NPC = set()
def add(slot, id, name, fn, flatHair=False, npc=False, **k):
    assert slot in SLOTS[1:] and id not in I, (slot, id)
    I[id] = (slot, name, fn, k); FLAT.update({id: 'flat' if flatHair is True else flatHair} if flatHair else {}); NPC.update([id] if npc else [])
A = partial(add, 'ao'); Q = V = partial(add, 'quan'); B = partial(add, 'bo'); G = partial(add, 'giay'); M = partial(add, 'mu'); MF = partial(add, 'mu', flatHair=True)
N = partial(add, 'kinh'); C = partial(add, 'co'); P = partial(add, 'lung'); D = partial(add, 'duoi')
A('ba_lo_trang', 'Áo ba lỗ', K.ba_lo); A('ao_thun_tron', 'Áo thun trơn', K.ao_thun, col='#f6f2ea')
Q('quan_dui', 'Quần đùi', K.quan, col='#9aa8c0', t=.42, grow=1.8)
A('ao_tim', 'Áo thun trái tim', K.ao_thun, col='#fff4f4', print_='tim', trim='#ff9cb0'); A('ao_sao', 'Áo thun ngôi sao', K.ao_thun, col='#5a78c8', print_='sao')
A('ao_soc', 'Áo sọc thuỷ thủ', K.ao_thun, col='#ffffff', pat=K.stripes('#4a68a8', 4, 2)); A('ao_cham', 'Áo chấm bi', K.ao_thun, col='#8f7fd0', pat=K.dots('#ffffff'))
A('ao_len_cam', 'Áo len ấm', K.ao_len); A('ao_len_soc', 'Áo len sọc', K.ao_len, col='#f6e6c8', pat=K.stripes('#7ab09a', 6, 2, 1))
A('hoodie_xanh', 'Áo hoodie xanh', K.hoodie); A('hoodie_hong', 'Áo hoodie hồng', K.hoodie, col='#ffb0c4', tim='#fff4f8')
A('so_mi', 'Sơ mi nơ đỏ', K.so_mi, tie='no'); A('so_mi_caro', 'Sơ mi ca-rô', K.so_mi, col='#d85a50', pat=K.plaid('#8a2e34', '#5a1e2a'), sleeve=.94); A('gi_le', 'Sơ mi gi-lê', K.so_mi, vest='#7a5a48', tie=None)
A('thuy_thu', 'Áo thuỷ thủ', K.thuy_thu); A('khoac_nau', 'Áo khoác nâu', K.khoac, kieu='long'); A('khoac_jean', 'Áo khoác jean', K.khoac, col='#6a94c8', inner='#ffffff', trim='#4f78ac', kieu='jean'); A('cardigan', 'Áo cardigan', K.khoac, col='#b8a0e0', inner='#fff6f0', trim='#8a70bc', kieu='len')
A('bong_so', 'Áo tay bồng', K.bong_so); A('tre_vai', 'Áo bèo vai', K.tre_vai)
Q('jean', 'Quần jean', K.quan, ); Q('kaki', 'Quần kaki', K.quan, col='#c8a878'); Q('tay_den', 'Quần tây đen', K.quan, col='#3e4058', waist='#8a5a3a'); Q('ong_rong', 'Quần ống rộng', K.quan, col='#f0e4d0', flare=2.6, grow=1.8)
Q('jogger', 'Quần jogger', K.quan, col='#8a8ea0', grow=2, t=.9, cuff='#6a6e80', soc='#ffffff'); Q('short_jean', 'Quần short jean', K.quan, col='#6a94cc', t=.44, grow=2, cuff='#cfe0f4'); Q('short_caro', 'Quần short ca-rô', K.quan, col='#e8c890', t=.5, grow=2, pattern=K.plaid('#b07a48', '#8a5a30'))
V('xep_ly', 'Chân váy xếp ly', K.vay, col='#4a5a98', pleats=6); V('caro_do', 'Chân váy ca-rô', K.vay, col='#d85a62', pattern=K.plaid('#8a2c40', '#ffe0d0')); V('tang', 'Váy tầng bèo', K.vay_tang)
V('jean_vay', 'Chân váy jean', K.vay, col='#6a92c4', length=8.6, flare=2.4, pattern=K.hem('#b8d0ec', 1)); V('hoa_dai', 'Váy dài hoa', K.vay, col='#8ac8a8', length=14, flare=4.6, pattern=K.flowers('#ffffff')); V('tutu', 'Váy tutu', K.vay, col='#d8b8f4', length=9.4, flare=7.4, scallop=7, pleats=7)
B('cong_chua', 'Đầm công chúa', K.dam_cong_chua); B('cong_chua_xanh', 'Đầm tuyết xanh', K.dam_cong_chua, col='#8accf0', lt='#f0faff', gold='#e8f4ff', pat=K.flowers('#ffffff', '#ffffff', 8, 6)); B('hau_gai', 'Đồ hầu gái', K.hau_gai); B('dam_xoe', 'Đầm xoè', K.dam_xoe); B('dam_dau', 'Đầm dâu tây', K.dam_xoe, col='#ff8a98', pat=K.dots('#fff6d8', 5, 4), belt='#7ac070')
B('dam_huong_duong', 'Đầm hướng dương', K.dam_xoe, col='#ffe48a', pat=K.flowers('#ffb84a', '#a8703a', 9, 7), belt='#8ab868', bong='#ff9a2a'); B('ao_dai_trang', 'Áo dài trắng hoa', K.ao_dai); B('ao_dai_do', 'Áo dài đỏ', K.ao_dai, col='#d83c48', q='#fff0dc', hoa='#ffd45e'); B('ba_ba', 'Áo bà ba', K.ba_ba)
B('yem_jean', 'Quần yếm jean', K.yem_jean); B('yem_hong', 'Yếm hồng áo sọc', K.yem_jean, col='#f0a0b4', ao='#ffffff', pat=K.stripes('#e0607a', 4, 1)); B('vest', 'Vest thắt nơ', K.vest_den); B('vest_trang', 'Vest trắng', K.vest_den, col='#eee8f4', tie='#5a78c8', gile='#8fb0e0', hoa='#e8485c'); B('gau', 'Đồ liền gấu nâu', K.gau_bong); B('tho_hong', 'Đồ liền thỏ hồng', K.gau_bong, col='#ffb8cc', be='#fff2f6', tai=True)
B('kimono', 'Kimono hoa', K.kimono); B('barista', 'Tạp dề trà sữa', K.tap_de); B('phu_thuy', 'Áo choàng phù thuỷ', K.phu_thuy); B('the_thao', 'Đồ thể thao', K.the_thao); B('ao_mua', 'Áo mưa vàng', K.ao_mua)
G('sneaker', 'Giày thể thao trắng', K.giay, day='#ff8aa0'); G('sneaker_do', 'Giày thể thao đỏ', K.giay, col='#e04a50', de='#ffffff', day='#ffffff'); G('bup_be', 'Giày búp bê', K.giay, col='#f28cb0', de='#b8507c', kieu='bupbe', vo=('#ffffff', 'ngan')); G('tat_cao', 'Giày đen tất cao', K.giay, col='#3a3444', de='#241f2c', kieu='bupbe', vo=('#f4f0f8', 'cao'))
G('boot', 'Bốt nâu', K.giay, col='#9a6238', de='#5a3620', kieu='boot', day='#e8c890'); G('ung', 'Ủng đi mưa', K.giay, col='#ffcf3a', de='#c8901e', kieu='ung'); G('giay_tay', 'Giày da nâu', K.giay, col='#6a4230', de='#3a221a', kieu='da'); G('dep_tho', 'Dép bông tai thỏ', K.giay, col='#ffc8d8', de='#ffffff', kieu='tho'); G('dep', 'Dép lê', K.dep)
MF('non_la', 'Nón lá', K.non_la, flatHair='deep'); MF('beret', 'Mũ nồi đỏ', K.beret); MF('luoi_trai', 'Mũ lưỡi trai', K.luoi_trai); MF('mu_len', 'Mũ len quả bông', K.len_bong); MF('mu_rom', 'Mũ rơm nơ', K.rom, flatHair='deep'); MF('mu_phu_thuy', 'Mũ phù thuỷ', K.phu_thuy_mu, flatHair='deep'); M('vuong_mien', 'Vương miện', K.vuong_mien); MF('mu_bep', 'Mũ đầu bếp', K.bep)
N('kinh_tron', 'Kính tròn', K.kinh); N('kinh_vuong', 'Kính vuông', K.kinh, col='#b04848', kieu='vuong'); N('kinh_ram', 'Kính râm', K.kinh, kieu='ram'); N('kinh_tim', 'Kính trái tim', K.kinh, kieu='tim', col='#d83a68', tr='#ff8ab0')
M('tai_meo', 'Tai mèo', K.tai); M('tai_tho', 'Tai thỏ', K.tai, kieu='tho', col='#fff6f8'); M('tai_gau', 'Tai gấu', K.tai, kieu='gau', col='#b87a4c', trong='#f6deba'); M('no_toc', 'Nơ cài tóc', K.no_toc); M('hoa_toc', 'Hoa cài tóc', K.hoa_toc); M('tai_nghe', 'Tai nghe', K.tai_nghe)
C('khan', 'Khăn quàng đỏ', K.khan, soc='#ffffff'); C('vong_co', 'Vòng cổ', K.vong_co); P('canh_thien', 'Cánh thiên thần', K.canh); P('canh_doi', 'Cánh dơi', K.canh, kieu='doi', col='#6a4a88'); P('canh_buom', 'Cánh bướm', K.canh, kieu='buom', col='#8ad0f4'); P('ba_lo', 'Ba lô', K.ba_lo_deo); P('ba_lo_meo', 'Ba lô mèo', K.ba_lo_deo, col='#8a7ac0', kieu='meo'); D('duoi_meo', 'Đuôi mèo', K.duoi)
B('dp_phuc_vu', 'Tạp dề nhân viên', K.dp_phuc_vu, npc=True); B('dp_dau_bep', 'Đồ đầu bếp', K.dp_dau_bep, npc=True)
for k, (n, f) in HA.HAIR.items(): add('toc', 'toc_'+k, n, f)
HAIR_COLS = {'den': '#35303e', 'nau': '#6b4226', 'hat_de': '#a8643a', 'vang': '#e4b860', 'hong': '#f08aa8', 'do': '#c8502e', 'tim': '#8a5ab0', 'xanh': '#4a88c8', 'bac_ha': '#6ac0a0', 'bach_kim': '#e8e0ec'}
EYE_COLS = {'nau': '#8a5230', 'xanh_la': '#3f9a68', 'xanh_duong': '#4078c8', 'tim': '#8a58c0', 'do': '#c8404e', 'vang': '#c89028', 'hong': '#e0689a', 'xam': '#7a8494'}
# the four starting characters
DEFAULT = [
 dict(name='Mai', female=True, skin='sang', hair=HAIR_COLS['nau'], eye=EYE_COLS['nau'], hairstyle='toc_dai_thang', items=['ba_lo_trang', 'quan_dui']),
 dict(name='Linh', female=True, skin='ngam', hair=HAIR_COLS['den'], eye=EYE_COLS['xanh_la'], hairstyle='toc_bob', items=['ba_lo_trang', 'quan_dui']),
 dict(name='Khoa', female=False, skin='hong', hair=HAIR_COLS['hat_de'], eye=EYE_COLS['xanh_duong'], hairstyle='toc_ngan_roi', items=['ao_thun_tron', 'quan_dui']),
 dict(name='Tuấn', female=False, skin='nau', hair=HAIR_COLS['den'], eye=EYE_COLS['vang'], hairstyle='toc_re_ngoi', items=['ao_thun_tron', 'quan_dui'])]


try: import catalog_new  # newer pieces register themselves through add()
except ModuleNotFoundError as e:
    if e.name != 'catalog_new': raise

BACK = ('lung', 'duoi')  # nothing on the back while lying or being held (Pose.noback)
def full(look):
    """Drawing list [hairstyle, clothes...] in slot order; a missing top or bottom is filled with the default one."""
    items = list(look['items']); have = {I[i][0] for i in items}
    if 'bo' not in have: items += [d for s, d in (('ao', 'ba_lo_trang' if look['female'] else 'ao_thun_tron'), ('quan', 'quan_dui')) if s not in have]
    return [look['hairstyle']]+sorted(items, key=lambda i: SLOTS.index(I[i][0]))
def setup(c, pose, look, bare=True):
    """Bare character on the canvas; the clothes go on with wear_on()."""
    c.head = pose.head; r = pose.body.rot; c.turn = 0 if abs(r) < 45 else (1 if r > 0 else -1); c.hairclip = None
    if bare: mannequin(c, pose, look)
def flat_clip(c, H, kind='flat'):
    """A hat flattens spikes and buns under it. Pigtails start in a slope beside the hat, not in a square corner.
    'deep': only what is below the brim is left, or hair would show on both sides of a cone."""
    if kind == 'deep': return c.mask([[H(q) for q in ((-60, 22), (-27, -.6), (-20, -6), (20, -6), (27, -.6), (60, 22), (60, 70), (-60, 70))]])
    dome = spline([(-18.6, 6), (-18, -8), (-10.5, -17.6), (0, -19.6), (10.5, -17.6), (18, -8), (18.6, 6), (0, 10)])
    return c.mask([[H(q) for q in dome], [H(q) for q in ((-60, 18), (-27, -3.6), (-19, -9), (19, -9), (27, -3.6), (60, 18), (60, 70), (-60, 70))]])
def wear_on(c, pose, look, i):
    s, n, f, k = I[i]
    if s in BACK and getattr(pose, 'noback', False): return
    c.slot = i; f(c, pose, look, **k)
def draw(look, pose, c=None, only=None, **kw):
    """Direct drawing, the reference the exported layers are checked against."""
    c = c or Canvas(); L = {'brow': shift(look['hair'], .75), **look}; todo = full(L)
    setup(c, pose, L)
    for i in todo:
        if i in FLAT: c.hairclip = flat_clip(c, pose.head, FLAT[i])
    for i in todo: wear_on(c, pose, L, i)
    return c.render(only, **kw)
def wear(look, *items, **k): return {**look, 'items': list(items), **k}

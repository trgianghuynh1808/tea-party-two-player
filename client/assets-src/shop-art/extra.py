"""Pieces the first three scripts don't have: whole rooms, the paved lots, dishes, cooking badges, ingredient icons.

Run by build_shop_art.py, after the others: python3 extra.py <this folder> <output folder>
"""
import sys; sys.path.insert(0,sys.argv[1]); O=sys.argv[2]+'/'; ICONS=sys.argv[1]+'/../../public/assets/'
from px import *
def save(c,n): (c.im if isinstance(c,C) else c).save(O+n+'.png')
def load(n): return Image.open(O+n+'.png').convert('RGBA')
def tiled(im,w,h_):
    o=Image.new('RGBA',(w,h_))
    for y in range(0,h_,im.height):
        for x in range(0,w,im.width): o.paste(im,(x,y))
    return o
# ------------------------------------------------ rooms: floor, wall and sign in one picture each
def under_wall(im):
    """soft shadow where the wall meets the floor (12 px under y 120)"""
    s=Image.new('RGBA',(im.width,12))
    for y in range(12): s.paste((0x3d,0x2c,0x29,round(255*.28*(1-(y+.5)/12))),(0,y,im.width,y+1))
    im.alpha_composite(s,(0,120))
def shop_room():
    im=load('floor-wood'); im.paste(tiled(load('floor-tile'),960,95),(0,120))
    im.alpha_composite(Image.new('RGBA',(960,4),(0x8d,0x5a,0x3b,153)),(0,211))
    im.paste(load('wall-shop'),(0,0)); under_wall(im); return im
def rest_room():
    im=tiled(load('floor-tile'),1000,620); im.paste(load('floor-wood').crop((0,0,580,290)),(280,230))
    im.paste(load('wall-rest'),(0,0)); under_wall(im); im.alpha_composite(load('sign-rest-in'),(370,16)); return im
save(shop_room(),'room-shop'); save(rest_room(),'room-rest')
# ------------------------------------------------ paved lots and the street's path
def lot(w,h_,tex,edge,light):
    c=C(w,h_); c.im.paste(tiled(load(tex),w,h_)); c.d=ImageDraw.Draw(c.im)
    for x,y,a,b in((0,0,w,2),(0,h_-2,w,2),(0,0,2,h_),(w-2,0,2,h_)): c.r(x,y,a,b,edge)
    c.r(2,2,w-4,1,light)
    for x in(0,w-1):
        for y in(0,h_-1): c.im.putpixel((x,y),(0,0,0,0))
    return c
save(lot(508,140,'paving',h('857c6e'),h('e4ddd0')),'lot-shop'); save(lot(600,150,'paving',h('857c6e'),h('e4ddd0')),'lot-rest')
def street():
    c=C(350,56); c.im.paste(tiled(load('path'),350,56)); c.d=ImageDraw.Draw(c.im)
    c.r(0,0,350,2,h('a9855c')); c.r(0,54,350,2,h('a9855c')); c.r(0,2,350,1,h('dec294')); return c
save(street(),'path-street')
# ------------------------------------------------ player's house: front wall's top edge in the room, timber frame shown until a house's picture is in
def house_front():
    c=C(600,15); c.r(0,0,600,15,WOOD[1]); c.r(0,0,600,1,OUT); c.r(0,1,600,2,WOOD[4]); c.r(0,3,600,1,WOOD[2]); c.r(0,13,600,2,WOOD[0]); r=random.Random(9)
    for x in range(0,600,60):
        c.r(x,1,1,14,WOOD[0]); c.r(x+1,3,1,10,WOOD[2])
        for _ in range(3): c.r(x+r.randrange(4,40),r.randrange(5,12),r.randrange(6,16),1,WOOD[r.choice((0,2))])
    return c
save(house_front(),'house-front')
def beam(c,x,y,w,h_):
    c.r(x,y,w,h_,OUT)
    if h_>w: c.r(x+1,y,w-2,h_,WOOD[3]); c.r(x+1,y,1,h_,WOOD[5]); c.r(x+w-2,y,1,h_,WOOD[1])
    else: c.r(x,y+1,w,h_-2,WOOD[3]); c.r(x,y+1,w,1,WOOD[5]); c.r(x,y+h_-2,w,1,WOOD[1])
def frame_wall():
    c=C(40,40); c.r(0,0,40,40,CREAM[1])
    for x in range(0,40,4): c.r(x,0,1,40,mix(CREAM[1],CREAM[0],.5))
    c.l([(6,36),(34,8)],OUT,6); c.l([(6,36),(34,8)],WOOD[2],4); c.l([(6,35),(34,7)],WOOD[4],1)
    beam(c,0,0,40,6); beam(c,0,0,6,40); beam(c,34,0,6,40)
    for x in(2,37): c.r(x,2,1,2,WOOD[0])
    return c
def frame_roof():
    c=C(40,34)
    for j,y in enumerate(range(0,30,10)):
        c.r(0,y,40,10,GOLD[2] if j%2 else mix(GOLD[2],GOLD[3],.5)); c.r(0,y,40,1,GOLD[4]); c.r(0,y+9,40,1,GOLD[0])
        for x in range((j%2)*5,40,10): c.r(x,y+2,1,7,GOLD[1]); c.r(x+4,y+3,1,4,GOLD[3])
    c.r(0,0,40,1,OUT); beam(c,0,28,40,6); return c
def frame_door():
    c=C(40,64); c.rr(0,0,40,64,OUT,2); c.r(1,1,38,63,WOOD[2]); c.r(1,1,38,2,WOOD[4]); c.r(1,1,2,63,WOOD[4]); c.r(6,7,28,57,OUT); c.r(7,8,26,56,WOOD[3])
    for x in(7,14,21,28): c.r(x,8,1,56,WOOD[1]); c.r(x+1,8,1,56,WOOD[4])
    for y in(16,46): c.r(7,y,26,5,WOOD[2]); c.r(7,y,26,1,WOOD[4]); c.r(7,y+4,26,1,WOOD[0])
    c.r(28,33,3,4,GOLD[3]); c.r(28,36,3,1,GOLD[0]); return c
save(frame_wall(),'house-frame-wall'); save(frame_roof(),'house-frame-roof'); save(frame_door(),'house-frame-door')
# ------------------------------------------------ dishes and burnt food (half size here, doubled in the atlas)
W_=h('ffffff'); P1=h('eef3f6'); P2=h('d3dde5'); P3=h('aebdc9'); LINE=h('56697c')
def plate():
    def f(o): o.e(0,1,31,11,P3); o.e(0,0,31,10,P1); o.e(1,0,28,8,W_); o.e(5,2,21,6,BLUE[2]); o.e(6,2,19,5,P2); o.e(7,3,18,4,P1); o.r(4,2,3,1,W_)
    return obj(31,11,f,LINE)
def bowl():
    def f(o):
        for y in range(4,15): t=[0,0,0,1,1,2,3,4,5,6,8][y-4]; o.r(t,y,26-2*t,1,P1); o.r(26-t-5,y,5,1,P2); o.r(t+2,y,2,1,W_)
        o.r(1,8,24,2,BLUE[2]); o.r(1,8,3,2,BLUE[3]); o.r(8,15,10,2,P3); o.r(8,15,10,1,P2)
        o.e(0,0,26,7,P3); o.e(0,0,26,6,W_); o.e(2,1,22,5,P2); o.e(3,2,20,4,P1)
    return obj(26,17,f,LINE)
def glass():
    def f(o):
        for y in range(20): t=y//7; o.r(t,y,13-2*t,1,GLASS[2]); o.r(13-t-2,y,2,1,GLASS[1])
        o.r(0,0,13,1,W_); o.r(1,1,11,1,GLASS[1]); o.r(2,3,2,13,W_); o.r(5,3,1,7,W_); o.r(2,18,9,2,GLASS[1]); o.r(3,18,4,1,W_)
    return obj(13,20,f,h('5f8ea3'))
def burnt():
    K=ramp('15100f 2b2220 453833 6b5850')
    def f(o):
        o.e(0,4,22,12,K[1]); o.e(2,1,12,9,K[1]); o.e(11,3,9,8,K[1]); o.e(3,2,8,5,K[2]); o.e(12,4,6,4,K[2]); o.r(4,3,3,1,K[3]); o.r(13,5,2,1,K[3])
        for x,y in((5,9),(15,11),(10,12),(18,8)): o.r(x,y,2,1,h('d9763a')); o.x(h('ffb04a'),(x,y))
        o.r(3,13,16,2,K[0])
    return obj(22,16,f,K[0])
for n,f in(('plate',plate),('bowl',bowl),('glass',glass),('burnt',burnt)): save(f(),'dish-'+n)
# ------------------------------------------------ last cooking step of an ingredient, and other small marks (16 px)
def badge(f): c=C(16,16); f(c); return c
def b_chop():
    def f(o): o.p([(0,0),(9,0),(9,6),(3,6)],STEEL[4]); o.r(1,0,8,1,W_); o.r(3,5,6,1,STEEL[2]); o.r(9,1,5,3,WOOD[1]); o.r(9,1,5,1,WOOD[3])
    return obj(14,7,f)
def b_fry():
    def f(o): o.e(0,0,10,10,STEEL[0]); o.e(1,1,8,8,h('59626e')); o.e(2,2,6,6,h('fffdf4')); o.r(4,4,2,2,GOLD[3]); o.l([(9,9),(13,13)],WOOD[2],2)
    return obj(14,14,f)
def b_boil():
    def f(o): o.r(1,4,12,8,STEEL[3]); o.r(2,5,2,6,STEEL[5]); o.r(10,5,3,7,STEEL[2]); o.r(0,3,14,2,STEEL[4]); o.r(0,6,1,2,STEEL[1]); o.r(13,6,1,2,STEEL[1]); o.r(4,1,2,1,W_); o.r(8,0,2,2,W_)
    return obj(14,12,f)
def b_grill():
    def f(o): o.p([(6,0),(11,7),(10,12),(2,12),(1,7),(4,6)],h('e2622f')); o.p([(6,5),(9,9),(8,12),(4,12),(3,9)],h('ffc355')); o.r(5,10,2,2,h('fff0a8'))
    return obj(12,13,f)
def b_bake():
    def f(o): o.e(0,1,14,9,h('c07a35')); o.r(0,6,14,4,h('c07a35')); o.e(1,1,11,6,h('e2a55c')); o.r(1,9,12,1,h('9a5a24')); [o.l([(x,3),(x+1,6)],h('f7d9a0')) for x in(3,6,9)]
    return obj(14,10,f)
def b_deepfry():
    def f(o):
        for i,x in enumerate((1,3,5,7,9)): o.r(x,(i*2)%3,2,8,GOLD[3]); o.r(x,(i*2)%3,1,8,GOLD[4])
        o.p([(0,6),(11,6),(10,13),(1,13)],RED[2]); o.r(1,7,2,5,RED[3]); o.r(4,9,4,2,CREAM[3])
    return obj(12,14,f)
def b_blend():
    def f(o): o.r(1,0,9,2,STEEL[0]); o.r(1,2,9,7,GLASS[2]); o.r(2,4,7,5,h('f08aa0')); o.r(2,3,1,5,W_); o.r(10,3,1,4,GLASS[1]); o.r(1,9,9,4,RED[2]); o.r(1,9,9,1,RED[4]); o.r(4,10,3,2,CREAM[3])
    return obj(11,13,f)
def b_brew():
    def f(o): o.r(0,4,10,7,W_); o.r(8,5,2,6,P2); o.r(1,4,8,2,WOOD[0]); o.r(10,5,3,1,P2); o.r(12,6,1,3,P2); o.r(10,8,3,1,P2); o.r(1,11,8,1,P3); o.r(3,1,1,2,P2); o.r(6,0,1,3,P2)
    return obj(13,12,f)
def smoke():
    def f(o): o.e(0,5,8,7,h('b9b3b0')); o.e(4,2,9,9,h('d3cecb')); o.e(1,0,6,6,h('e6e2df')); o.e(6,3,4,3,h('f3f0ee'))
    return obj(13,12,f,h('6f6663'))
def drop():
    def f(o): o.p([(4,0),(5,0),(9,7),(8,11),(1,11),(0,7)],h('3f8fd0')); o.e(0,4,10,9,h('3f8fd0')); o.e(1,5,6,6,h('6fb7ea')); o.r(2,6,2,3,h('d9f1ff'))
    return obj(10,13,f,h('1f5582'))
for n,f in(('chop',b_chop),('fry',b_fry),('boil',b_boil),('grill',b_grill),('bake',b_bake),('deepfry',b_deepfry),('blend',b_blend),('brew',b_brew),('smoke',smoke),('drop',drop)):
    a=f(); c=C(16,16); c.put(a,(16-a.w)//2,(16-a.h)//2); save(c,'mark-'+n)
# ------------------------------------------------ ingredient icons: on the stations' plaques and in the staff's bubble
SRC=dict(black_tea='items/icons/tea_leaves',green_tea='items/icons/tea_leaves',pearl='items/icons/coffee_beans',cheese_foam='items/icons/whipped_cream',passion='items/icons/passion_seeds',milk='items/icons/milk_carton',cup_shelf='cups/empty')
for n in('black_tea','green_tea','pearl','cheese_foam','passion','milk','orange','watermelon','lemon','cup_shelf'):
    im=Image.open(ICONS+SRC[n]+'.png').convert('RGBA') if n in SRC else load('icon-'+n)
    im=im.crop(im.getbbox())
    def fit(w,h_): k=min(w/im.width,h_/im.height); return im.resize((max(1,round(im.width*k)),max(1,round(im.height*k))),Image.LANCZOS)
    st=load('tea-'+n); i=fit(34,27); st.alpha_composite(i,(48-i.width//2,55-i.height//2)); save(st,'station-'+n)
    if n not in('cup_shelf','green_tea'): save(fit(84,72),'ingredient-'+n)

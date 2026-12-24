"""Stations of the tea shop and the restaurant, tables, bin, doormats, fruit icons.

Run by build_shop_art.py (all scripts share its arguments): python3 art.py <this folder> <output folder>
"""
import sys; sys.path.insert(0,sys.argv[1]); O=sys.argv[2]+'/'
from px import *
def save(c,n): (c.im if isinstance(c,C) else c).save(O+n+'.png')
# ------------------------------------------------ counters
def counter(W,H=76,T=16,top=None,front=None,kind='panel',seed=1):
    """Front view + a slice of the top. Top y T..T+20, face to H."""
    top=top or [WOOD[3],WOOD[4],WOOD[5],WOOD[6]]; front=front or WOOD[:5]
    rnd=random.Random(seed); c=C(W,H); F=T+20
    c.rr(0,T,W,H-T,OUT,2)
    # top board
    c.rr(1,T+1,W-2,17,top[2],1); c.r(2,T+1,W-4,1,top[3]); c.r(1,T+15,W-2,2,top[1])
    for _ in range(W//9):
        x=rnd.randrange(4,W-16); y=T+rnd.randrange(3,14); c.r(x,y,rnd.randrange(5,13),1,mix(top[1],top[2],.45))
    # lip
    c.r(1,F-2,W-2,1,top[3]); c.r(1,F-1,W-2,3,top[1]); c.r(1,F+2,W-2,1,OUT)
    # face
    c.r(2,F+3,W-4,H-F-5,front[2]); c.r(2,F+3,W-4,2,front[0])
    c.r(2,F+3,4,H-F-5,front[3]); c.r(5,F+3,1,H-F-5,front[1]); c.r(W-6,F+3,4,H-F-5,front[3]); c.r(W-6,F+3,1,H-F-5,front[1])
    c.r(2,H-6,W-4,4,front[1]); c.r(2,H-6,W-4,1,front[3]); 
    c.r(2,F+3,W-4,1,front[0])
    return c
def plaque(c,x,y,w,h_):
    """cream recessed sign: the ingredient icon goes on it"""
    c.rr(x,y,w,h_,WOOD[0],1); c.rr(x+1,y+1,w-2,h_-2,CREAM[2],1); c.r(x+2,y+1,w-4,1,CREAM[0]); c.r(x+1,y+2,1,h_-4,CREAM[1]); c.r(x+3,y+h_-2,w-6,1,CREAM[3])
def door(c,x,y,w,h_,f,knob,side):
    c.r(x,y,w,h_,f[0]); c.r(x+1,y+1,w-2,h_-2,f[3]); c.r(x+3,y+3,w-6,h_-6,f[1]); c.r(x+4,y+4,w-7,h_-7,f[2]); c.r(x+1,y+1,w-2,1,f[4])
    kx=x+w-4 if side else x+2; c.r(kx,y+h_//2-2,2,4,knob[3]); c.x(knob[1],(kx+1,y+h_//2+1))
def teacounter(seed):
    c=counter(96,seed=seed)
    for x in (10,16,78,84): c.r(x,41,1,29,WOOD[1])
    plaque(c,25,39,46,32); return c
# ------------------------------------------------ tea equipment
def lighten(c,t): return mix(c,(255,255,255,255),t)
def darken(c,t): return mix(c,(50,25,30,255),t)
def urn(col):
    def f(o):
        # stand
        o.r(5,28,30,2,STEEL[1]); o.r(4,30,32,2,STEEL[0]); o.r(5,28,30,1,STEEL[3])
        # glass body
        o.rr(6,6,28,22,GLASS[1],2); o.rr(8,10,24,17,col,2); o.r(8,10,24,2,lighten(col,.35)); o.r(27,12,4,13,darken(col,.18)); o.r(10,25,20,1,darken(col,.25))
        o.r(10,8,2,16,GLASS[3]); o.r(13,8,1,9,GLASS[2])
        # leaves floating
        for x,y in((17,16),(22,21),(19,23),(25,15)): o.r(x,y,2,1,darken(col,.35))
        # lid
        o.rr(5,3,30,4,WOOD[3],1); o.r(6,3,28,1,WOOD[5]); o.r(6,6,28,1,WOOD[1]); o.r(18,0,4,3,GOLD[2]); o.r(18,0,2,1,GOLD[4])
        # tap
        o.r(34,20,5,3,GOLD[2]); o.r(34,20,5,1,GOLD[4]); o.r(37,23,2,3,GOLD[1]); o.r(36,17,1,3,GOLD[1]); o.r(35,16,3,1,RED[2])
    return obj(40,32,f)
def cup(liq=None,w=11,hh=13):
    def f(o):
        for i in range(hh):
            t=i*2//hh; o.r(t,i,w-2*t,1,GLASS[2])
            if liq and i>3: o.r(t+1,i,w-2*t-2,1,liq)
        o.r(0,0,w,1,GLASS[3]); o.r(2,2,1,hh-4,GLASS[3]); o.r(w-3,3,1,hh-5,GLASS[1] if not liq else darken(liq,.15))
    return obj(w,hh,f)
def jar(col,seeds=None,ice=False):
    def f(o):
        o.r(5,0,16,4,WOOD[3]); o.r(5,0,16,1,WOOD[5]); o.r(5,3,16,1,WOOD[1])
        o.rr(2,4,22,26,GLASS[1],3); o.rr(3,9,20,20,col,2); o.r(4,9,18,2,lighten(col,.4)); o.r(19,12,3,14,darken(col,.15)); o.r(5,27,16,1,darken(col,.2))
        o.r(5,6,2,19,GLASS[3]); o.r(8,6,1,9,GLASS[2])
        for x,y in (seeds or []): o.r(x,y,2,1,h('4a2c22'))
        if ice:
            for x,y in((10,10),(15,12)): o.r(x,y,5,4,lighten(col,.6)); o.r(x,y,5,1,h('ffffff'))
        # label
        o.r(9,17,9,7,CREAM[3]); o.r(9,23,9,1,CREAM[1]); o.r(11,19,5,3,darken(col,.1))
    return obj(26,31,f)
def fruit_round(col,s=15):
    def f(o):
        o.e(0,2,s,s-2,col); o.e(1,2,s-4,s-5,lighten(col,.2)); o.r(3,4,3,2,lighten(col,.55)); o.r(s//2,0,1,3,WOOD[1]); o.r(s//2+1,1,4,2,GREEN[3]); o.x(GREEN[1],(s//2+3,2))
    return obj(s,s,f)
def slice_(rind,pith,flesh,s=15,seeds=False):
    def f(o):
        o.e(0,0,s,s,rind); o.e(1,1,s-2,s-2,pith); o.e(2,2,s-4,s-4,flesh)
        m=s//2
        if seeds:
            for a in((m-3,m-1),(m+2,m-2),(m,m+3),(m+3,m+2),(m-2,m+2)): o.r(*a,1,2,h('3a2420'))
        else:
            o.r(m,2,1,s-4,pith); o.r(2,m,s-4,1,pith)
            for i in range(3,s-3): o.x(pith,(i,i),(i,s-1-i))
    return obj(s,s,f)
def melon():
    def f(o):
        for y in range(13):
            w=13-y; o.r(13-w,y,2*w,1,h('ee5e6b') if y>2 else (h('4b9160') if y<2 else h('f6e9c8')))
        o.r(1,0,24,1,h('2f6e44'))
        for x,y in((7,4),(12,5),(17,4),(10,8),(14,8)): o.r(x,y,1,2,OUT)
    c=obj(26,13,f); c.im=c.im.transpose(Image.FLIP_TOP_BOTTOM); return c
def tea(seed,items):
    c=teacounter(seed)
    for o,x,y in items:
        w=o.w; c.put(shadow(w,6,60),x,y+o.h-5); c.put(o,x,y)
    return c
def pot():
    def f(o):
        o.rr(3,9,30,19,h('6b4438'),4); o.r(6,11,3,13,h('9a6a54')); o.r(27,11,3,14,h('4d2f29')); o.r(8,26,20,1,h('4d2f29'))
        o.r(0,13,3,5,h('4d2f29')); o.r(33,13,3,5,h('4d2f29'))
        o.rr(2,5,32,5,h('7d5244'),2); o.r(4,5,28,1,h('a97a63')); 
        o.e(5,1,26,8,h('2c1b1a'))
        for x,y in((8,3),(13,2),(18,3),(23,2),(26,4),(11,5),(16,5),(21,5)): o.r(x,y,3,3,h('48302b')); o.x(h('a98b7e'),(x,y))
        o.r(24,-1,2,6,WOOD[4]); 
    return obj(36,29,f)
def pearlbowl():
    def f(o):
        for i in range(9): o.r(i//2,6+i,24-2*(i//2),1,CREAM[3] if i<6 else CREAM[1])
        o.r(0,6,24,1,h('ffffff')); o.r(3,10,18,2,BLUE[2])
        for x,y in((2,3),(6,1),(10,0),(14,1),(18,3),(5,4),(9,3),(13,4),(16,4)): o.r(x,y,4,3,h('3a2420')); o.x(h('b59a8c'),(x+1,y))
    return obj(24,15,f)
def foam():
    def f(o):
        k=GOLD[4]; m=h('f3d98c'); hh=h('fffbe6')
        for y,w in((0,4),(1,6),(2,8),(3,10),(4,16),(5,20),(6,20),(7,18),(8,28),(9,32),(10,32),(11,30)): o.r(20-w//2,y,w,1,k); o.r(20+w//2-max(2,w//4),y,max(2,w//4),1,m)
        for y,w in((3,10),(7,18)): o.r(20-w//2+1,y,w-2,1,m)
        o.r(17,1,2,2,hh); o.r(12,5,5,1,hh); o.r(7,9,7,2,hh)
        for i in range(18): t=[0,0,0,1,1,1,2,2,3,3,4,4,5,6,7,8,9,10][i]; o.r(2+t,12+i,36-2*t,1,TEAL[3] if i<15 else TEAL[1]); o.r(2+t+2,12+i,3,1,TEAL[4]); o.r(36-t-4,12+i,5,1,TEAL[2])
        o.r(1,11,38,2,TEAL[4])
    return obj(40,30,f)
def whisk():
    def f(o):
        o.r(3,0,3,10,WOOD[4]); o.r(3,0,1,10,WOOD[6]); 
        for x in(0,2,4,6,8): o.l([(4,10),(x,15),(x,19),(4,23)],STEEL[3])
        o.r(0,15,9,1,STEEL[4])
    return obj(9,24,f)
def pitcher():
    def f(o):
        o.r(24,9,6,2,BLUE[1]); o.r(28,10,2,10,BLUE[1]); o.r(24,19,6,2,BLUE[0])
        for i in range(27): t=max(0,3-i//3) if i<9 else 0; o.r(2+t,3+i,22-2*t,1,h('f6fbff'))
        o.r(20,8,4,22,BLUE[3]); o.r(4,10,2,16,h('ffffff')); o.r(2,28,22,2,BLUE[2]); o.r(2,3,0,0,BLUE[1])
        o.r(4,2,18,2,BLUE[1]); o.p([(0,0),(8,2),(5,6)],BLUE[1]); o.r(7,2,14,1,h('ffffff'))
        for x,y in((9,14),(16,17),(10,22)): o.r(x-1,y,3,1,BLUE[2]); o.r(x,y-1,1,3,BLUE[2])
    return obj(30,30,f)
def bottle():
    def f(o):
        o.r(4,0,6,3,RED[2]); o.r(4,0,6,1,RED[4]); o.r(4,3,6,5,GLASS[2]); o.rr(1,8,12,19,h('fbfcf8'),2); o.r(1,9,12,1,GLASS[2]); o.r(10,10,3,15,BLUE[3]); o.r(3,10,1,13,h('ffffff')); o.r(3,15,8,6,BLUE[2]); o.r(4,16,6,1,h('ffffff')); o.r(4,18,4,1,h('ffffff'))
    return obj(14,27,f)
def halfpassion():
    def f(o):
        o.e(0,0,15,13,h('7a3b63')); o.e(1,1,13,10,h('f3e2c0')); o.e(2,2,11,8,h('f2b632'))
        for x,y in((4,4),(7,3),(9,5),(6,6),(10,7),(4,7)): o.r(x,y,1,2,h('3a2420'))
    return obj(15,13,f)
def rack():
    def f(o):
        o.r(0,0,3,33,WOOD[2]); o.r(0,0,1,33,WOOD[4]); o.r(57,0,3,33,WOOD[2]); o.r(57,0,1,33,WOOD[4])
        o.r(3,3,54,27,WOOD[0]); o.r(3,3,54,2,h('452a20'))
        for y in(16,30): o.r(0,y,60,3,WOOD[3]); o.r(0,y,60,1,WOOD[5]); o.r(3,y+3,54,1,h('3f261d')) if y<30 else None
        o.r(-1,0,62,3,WOOD[4]); o.r(0,0,60,1,WOOD[6])
        for j,y in enumerate((5,19)):
            for i in range(5):
                x=5+i*10; col=(TEAL,RED,GOLD,GREEN,BLUE)[(i+j*2)%5]
                for k in range(11): t=k//5; o.r(x+t,y+k,9-2*t,1,CREAM[4]); o.r(x+8-t,y+k,1,1,CREAM[1])
                o.r(x+1,y+4,7,3,col[2]); o.r(x,y,9,1,h('ffffff')); o.r(x,y+1,9,1,CREAM[2])
    return obj(60,33,f)
TEAS={}
TEAS['cup_shelf']=tea(1,[(rack(),17,-1+0)]) if False else None
c=teacounter(1); r=rack(); c.put(r,17,0); TEAS['cup_shelf']=c
BT=h('a9542f'); GT=h('8fbf5a')
TEAS['black_tea']=tea(2,[(urn(BT),18,1),(cup(BT),66,18)])
TEAS['green_tea']=tea(3,[(urn(GT),18,1),(cup(GT),66,18)])
TEAS['pearl']=tea(4,[(pot(),12,2),(pearlbowl(),57,16)])
TEAS['cheese_foam']=tea(5,[(foam(),20,1),(whisk(),70,7)])
TEAS['passion']=tea(6,[(jar(h('f0b43a'),[(6,13),(13,14),(17,16),(6,19),(19,21),(7,24),(15,26),(12,11)]),22,0),(halfpassion(),54,18),(fruit_round(h('8d4a73'),14),68,16)])
TEAS['milk']=tea(7,[(pitcher(),18,1),(bottle(),59,4)])
TEAS['orange']=tea(8,[(jar(h('f79a34'),ice=True),22,0),(fruit_round(h('f28a24'),16),52,15),(slice_(h('e07a1c'),h('ffe7bd'),h('ffb04a')),68,18)])
TEAS['watermelon']=tea(9,[(jar(h('ee6478'),ice=True),22,0),(melon(),54,19)])
TEAS['lemon']=tea(10,[(jar(h('f3dc62'),ice=True),22,0),(fruit_round(h('f0cf3a'),16),52,15),(slice_(h('d9b52a'),h('fff8d8'),h('f8e47a')),68,18)])
for k,v in TEAS.items(): save(v,'tea-'+k)
# ------------------------------------------------ icons for the 3 emoji (drawn at 34 px tall, 17x2)
def big(c,k=4): return c.im.resize((c.w*k,c.h*k),0)
save(big(fruit_round(h('f28a24'),16)),'icon-orange'); save(big(melon()),'icon-watermelon'); 
def lemon():
    def f(o):
        o.e(2,3,18,13,h('f0cf3a')); o.r(0,8,3,3,h('d9b52a')); o.r(19,8,3,3,h('d9b52a')); o.e(4,4,12,7,h('f8e27a')); o.r(6,5,4,2,h('fffbd6')); o.r(13,13,4,1,h('c99f22')); o.r(11,0,1,3,WOOD[1]); o.r(12,1,5,2,GREEN[3])
    return obj(22,17,f)
save(big(lemon()),'icon-lemon')
# ------------------------------------------------ kitchen 84x76
SF=[STEEL[0],STEEL[1],STEEL[3],STEEL[4],STEEL[5]]
def range_(top='dark',oven=True):
    c=C(84,76); T=16
    c.rr(0,T,84,60,OUT,2)
    a,b,k=(h('2d3139'),h('3b414b'),h('555e6b')) if top=='dark' else (STEEL[3],STEEL[4],STEEL[5])
    c.rr(1,T+1,82,18,b,1); c.r(2,T+1,80,1,k); c.r(1,T+17,82,1,a)
    c.r(1,T+19,82,9,STEEL[3]); c.r(1,T+19,82,1,STEEL[5]); c.r(1,T+27,82,1,STEEL[1])
    for x in(10,22,58,70): c.r(x,T+21,5,5,OUT); c.r(x+1,T+21,3,4,RED[2]); c.x(RED[4],(x+1,T+21)); 
    c.r(34,T+21,16,5,h('26323a')); c.r(36,T+23,3,1,h('8fe0a8')); c.r(41,T+23,3,1,h('8fe0a8')); c.r(46,T+23,2,1,h('8fe0a8'))
    c.r(2,T+28,80,30,STEEL[2]); c.r(2,T+28,3,30,STEEL[4]); c.r(79,T+28,3,30,STEEL[1])
    c.r(8,T+31,68,22,STEEL[0]); c.r(9,T+32,66,20,STEEL[3]); c.r(9,T+32,66,1,STEEL[5]); c.r(14,T+35,56,2,STEEL[5]); c.r(14,T+37,56,1,STEEL[1])
    c.r(16,T+40,52,10,h('2a1f22')); c.r(17,T+41,50,8,h('6b3a2a') if oven else h('3a3f49')); 
    if oven: c.r(17,T+46,50,3,h('d9763a')); c.r(22,T+47,40,1,h('ffcf6a')); c.r(19,T+41,3,6,h('a3624a'))
    c.r(2,T+55,80,3,STEEL[1])
    return c
def burner(c,x,y,on=True):
    c.e(x,y,34,12,h('1c1f25')); c.e(x+2,y+1,30,10,h('4b5360')); c.e(x+5,y+3,24,7,h('e2622f') if on else h('2d3139')); c.e(x+10,y+4,14,4,h('ffc355') if on else h('3b414b'))
def pan():
    def f(o):
        o.e(0,3,36,14,h('2b2f37')); o.e(1,2,34,12,h('59626e')); o.e(3,4,30,9,h('343943')); o.e(6,5,16,4,h('4a525e'))
        o.e(11,4,14,8,h('fffdf4')); o.e(15,5,6,4,GOLD[3]); o.x(GOLD[4],(16,5))
        o.r(35,7,16,4,WOOD[1]); o.r(35,7,16,1,WOOD[3]); o.r(48,7,3,4,WOOD[0])
    return obj(52,18,f)
def stockpot():
    def f(o):
        o.r(0,13,4,5,STEEL[1]); o.r(40,13,4,5,STEEL[1]); o.rr(4,7,36,23,STEEL[3],2); o.r(8,9,4,19,STEEL[5]); o.r(33,9,5,20,STEEL[2]); o.r(6,28,32,1,STEEL[1]); o.r(4,14,36,1,STEEL[2])
        o.e(3,2,38,10,STEEL[2]); o.e(5,3,34,8,h('e9a24b')); o.e(9,4,22,5,h('f6c777')); 
        for x,y,q in((13,5,GREEN[3]),(22,7,RED[2]),(28,5,CREAM[4]),(18,8,GREEN[2])): o.r(x,y,4,2,q)
        o.l([(30,6),(38,0)],WOOD[4],2)
    return obj(44,30,f)
def steam(c,xs):
    for x,y in xs: c.rr(x,y,5,3,(255,255,255,170),1); c.rr(x+3,y-3,4,3,(255,255,255,120),1)
K={}
c=range_(); burner(c,20,20); c.put(pan(),14,16); K['fry']=c
c=range_(); burner(c,25,21); c.put(stockpot(),19,0); K['boil']=c
c=range_('dark'); c.r(6,18,72,15,OUT); c.r(7,19,70,13,h('8a2f1f')); 
for i in range(0,70,6): c.r(7+i,19+(i//6)%3*3,5,3,h('f08a35')); c.r(9+i,24+(i//6)%2*3,3,2,h('ffd15e'))
for x in range(9,77,6): c.r(x,19,2,13,h('4a525e')); c.r(x,19,1,13,h('808d9b'))
def steak():
    def f(o): o.rr(0,0,20,9,h('8a4a30'),2); o.rr(1,0,17,6,h('b3683f'),2); o.r(4,1,2,6,h('5f2e20')); o.r(9,1,2,7,h('5f2e20')); o.r(14,1,2,6,h('5f2e20'))
    return obj(20,9,f)
c.put(steak(),14,18); c.put(steak(),46,20); K['grill']=c
c=range_('light'); 
def oven_top():
    def f(o): o.rr(0,5,44,8,TERRA[2],2); o.r(1,5,42,1,TERRA[4]); o.r(0,12,44,1,TERRA[0]); [ (o.e(3+i*10,0,9,9,h('dc9a4c')),o.r(5+i*10,1,4,2,h('f7d08a'))) for i in range(4)]
    return obj(44,13,f)
c.put(oven_top(),19,15); K['bake']=c
c=range_('light',False); c.r(8,17,68,17,OUT); c.r(9,18,66,15,STEEL[1]); c.r(11,20,62,12,h('c98a24')); c.r(12,21,60,10,h('efb93f'))
for x,y in((14,23),(30,28),(44,22),(66,27),(57,24),(22,26)): c.r(x,y,3,2,h('fff0a8'))
def basket():
    def f(o):
        o.r(0,8,30,10,STEEL[1])
        for x in range(0,30,3): o.r(x,8,1,10,STEEL[4])
        o.r(0,8,30,1,STEEL[5]); o.r(0,13,30,1,STEEL[3])
        for i,x in enumerate(range(2,28,3)): o.r(x,2+(i*5)%4,2,9,GOLD[3]); o.r(x,2+(i*5)%4,1,9,GOLD[4])
        o.l([(29,10),(40,2)],STEEL[2],2); o.r(39,0,7,3,h('2d3139'))
    return obj(46,18,f)
c.put(basket(),24,9); K['deepfry']=c
def wcounter(seed,light=False):
    f=ramp('5a3626 774a31 966141 b27d52 cc9a6a') if not light else ramp('8f6b4b b38c65 d2b088 e6cba4 f6e5c8')
    t=[WOOD[3],WOOD[4],WOOD[5],WOOD[6]] if not light else [STEEL[2],STEEL[3],STEEL[5],h('ffffff')]
    c=counter(84,seed=seed,top=t,front=f); door(c,8,41,33,28,f,GOLD,True); door(c,43,41,33,28,f,GOLD,False); return c
c=wcounter(11); c.r(1,17,82,17,WOOD[2]); c.r(2,17,80,1,WOOD[4]); c.r(1,31,82,3,WOOD[1]); c.r(1,33,82,1,WOOD[4])
def board():
    def f(o): o.rr(0,0,50,14,WOOD[4],2); o.rr(0,0,50,12,WOOD[6],2); o.r(4,3,20,1,WOOD[5]); o.r(20,8,22,1,WOOD[5]); o.r(44,5,3,3,WOOD[3])
    return obj(50,14,f)
c.put(board(),6,17)
def veg():
    def f(o):
        o.e(0,0,11,9,RED[2]); o.e(1,1,6,4,RED[4]); o.r(4,0,4,1,GREEN[2])
        for i in range(3): o.e(11+i*5,3,7,7,RED[1]); o.e(12+i*5,4,5,5,RED[3]); o.x(GOLD[4],(14+i*5,5),(13+i*5,7))
    return obj(28,10,f)
c.put(veg(),10,18)
def knife():
    def f(o): o.p([(0,3),(4,0),(20,0),(20,5),(2,5)],STEEL[4]); o.r(2,4,18,1,STEEL[2]); o.r(20,1,10,4,h('4a2c22')); o.r(21,1,8,1,WOOD[3])
    return obj(30,6,f)
c.put(knife(),48,23); K['chop']=c
def blender():
    def f(o):
        o.r(4,0,20,3,h('2d3139')); o.r(4,0,20,1,STEEL[2]); 
        for i in range(17): t=i//5; o.r(2+t,3+i,24-2*t,1,GLASS[1]); o.r(3+t,3+i,22-2*t,1,h('f08aa0') if i>4 else GLASS[2])
        o.r(6,5,2,11,h('ffd3da')); o.r(26,5,4,2,GLASS[1]); o.r(28,6,2,8,GLASS[1]); o.r(25,13,4,2,GLASS[1]); o.r(9,8,14,1,h('ffc0cb'))
        o.rr(3,20,22,11,RED[2],2); o.r(5,20,18,1,RED[4]); o.r(3,29,22,2,RED[0]); o.r(11,23,6,5,CREAM[3]); o.r(13,24,2,3,h('2d3139'))
    return obj(30,31,f)
def halfs(): return slice_(h('d94a55'),h('ffd9d0'),h('f2737c'),11)
c=wcounter(12,True); c.put(shadow(30,6,60),22,31); c.put(blender(),20,1); 
def berry():
    def f(o): o.p([(0,3),(11,3),(6,11),(5,11)],RED[2]); o.r(1,2,10,3,RED[2]); o.r(2,3,3,2,RED[4]); o.r(2,0,7,2,GREEN[3]); [o.x(GOLD[4],p) for p in((7,5),(4,7),(7,8))]
    return obj(12,12,f)
c.put(berry(),55,20); c.put(berry(),66,17); K['blend']=c
def espresso():
    def f(o):
        o.rr(0,0,56,32,RED[1],3); o.r(3,1,50,1,RED[4]); o.r(1,3,2,26,RED[3]); o.r(52,3,3,27,RED[0]); o.r(5,4,46,7,STEEL[4]); o.r(5,4,46,1,h('ffffff')); o.r(5,10,46,1,STEEL[2])
        for x,q in((8,RED[2]),(13,GREEN[3]),(18,GOLD[3])): o.r(x,6,3,3,q)
        o.e(38,4,8,7,h('ffffff')); o.l([(41,7),(43,5)],RED[1])
        o.r(6,12,44,14,h('2a2024')); o.r(4,26,48,5,STEEL[2]); o.r(4,26,48,1,STEEL[5])
        for x in range(8,50,4): o.r(x,28,2,1,STEEL[0])
        for x in(13,33): o.r(x,12,11,3,STEEL[3]); o.r(x+3,15,5,2,STEEL[1]); o.r(x+2,19,8,7,CREAM[4]); o.r(x+2,19,8,1,h('6b4438')); o.r(x+10,21,2,3,CREAM[2])
        o.r(8,-1,40,1,STEEL[3])
    return obj(56,32,f)
c=wcounter(13,True); c.put(espresso(),13,0); K['brew']=c
c=wcounter(14)
def shelfback():
    def f(o): o.r(0,0,72,18,WOOD[1]); o.r(0,0,72,3,WOOD[4]); o.r(0,0,72,1,WOOD[6]); o.r(0,3,3,15,WOOD[3]); o.r(69,3,3,15,WOOD[3]); o.r(3,3,66,1,WOOD[0]); [o.r(x,4,1,13,WOOD[0]) for x in(20,36,52)]
    return obj(72,18,f)
c.put(shelfback(),5,0); c.r(3,18,78,2,WOOD[6]) ; K['shelf']=c
def crate():
    c=C(58,52); c.rr(0,3,58,49,OUT,1); c.r(1,4,56,14,h('452a20')); c.r(1,4,56,3,WOOD[4]); c.r(1,4,56,1,WOOD[6]); c.r(1,4,4,14,WOOD[4]); c.r(53,4,4,14,WOOD[3]); 
    for i,y in enumerate((18,29,40)):
        c.r(1,y,56,10,WOOD[3]); c.r(1,y,56,1,WOOD[5]); c.r(1,y+9,56,1,WOOD[1]); c.r(1,y+10,56,1,OUT)
        c.r(12+i*9,y+4,12,1,WOOD[2]); c.r(34-i*7,y+6,9,1,WOOD[2])
    for x in(1,50): c.r(x,18,7,33,WOOD[4]); c.r(x,18,1,33,WOOD[6]); c.r(x+6,18,1,33,WOOD[1]); [c.r(x+3,y,2,2,STEEL[1]) for y in(22,33,44)]
    return c
save(crate(),'kitchen-crate')
for k,v in K.items(): save(v,'kitchen-'+k)
# ------------------------------------------------ bin 45x56
def bin_():
    def f(o):
        o.rr(3,12,37,41,TEAL[1],2); o.r(6,14,5,36,TEAL[3]); o.r(11,14,3,36,TEAL[2]); o.r(34,14,5,37,TEAL[0]); 
        for x in(18,24,30): o.r(x,18,2,28,TEAL[0]); o.r(x+2,18,1,28,TEAL[2])
        o.rr(0,6,43,7,STEEL[3],2); o.r(2,6,39,1,STEEL[5]); o.r(1,11,41,2,STEEL[1]); o.rr(5,1,33,6,STEEL[4],2); o.r(8,1,24,1,h('ffffff')); o.r(17,0,9,2,STEEL[1])
        o.r(5,50,33,3,TEAL[0]); o.r(15,53,13,2,STEEL[1])
    c=C(45,57); c.put(shadow(45,9,70),0,48); c.put(obj(43,54,f),0,0); return c
save(bin_(),'trash')
# ------------------------------------------------ long stall (front view)
def stall(W,H):
    c=C(W,H); c.put(shadow(W-6,16,75),3,H-16)
    top=int(H*.20); face=int(H*.62); 
    for x in(9,W//2-4,W-17):
        c.r(x-1,face-2,10,H-face-2,OUT); c.r(x,face,8,H-face-5,WOOD[2]); c.r(x,face,3,H-face-5,WOOD[4]); c.r(x+7,face,1,H-face-5,WOOD[0])
    def cloth(o):
        w,hh=o.w,o.h; dep=face-top
        def col(x,y,s): 
            a=((x//6)%2)+((y//s)%2); return (BLUE[4],BLUE[3],BLUE[2])[a]
        tp=int(dep*.58)
        for y in range(tp):
            for x in range(w): o.x(col(x,y,4),(x,y))
        for y in range(tp,hh):
            for x in range(w):
                # scalloped hem
                drop=hh-1-(2 if (x%14) in(0,1,12,13) else 0)
                if y<=drop:
                    q=col(x,y-tp,6); q=mix(q,BLUE[0],.18+(.14 if (x%28)>21 else 0)); o.x(q,(x,y))
        o.r(0,tp,w,1,BLUE[1]); o.r(1,0,w-2,1,h('ffffff')); o.r(0,tp-1,w,1,BLUE[4])
        for x in range(w):
            if (x%14) not in(0,1,12,13): o.x(BLUE[4],(x,hh-1))
    c.put(obj(W-4,face-top+9,cloth,h('2c3a5e')),1,top-1)
    return c
def bag(): 
    def f(o): o.r(0,4,16,17,h('c99a63')); o.r(0,4,16,2,h('e7c08c')); o.r(12,6,4,15,h('a87a48')); o.l([(4,4),(4,0),(11,0),(11,4)],h('8a5f36')); o.e(4,10,8,8,CREAM[3]); o.rr(5,11,6,6,RED[2],1); o.r(7,12,2,3,RED[4])
    return obj(16,21,f)
def bell():
    def f(o): o.r(5,0,3,2,GOLD[1]); o.rr(1,2,11,6,GOLD[2],3); o.r(4,3,3,2,GOLD[4]); o.r(0,8,13,2,h('4a2c22'))
    return obj(13,10,f)
for n,W_,H_ in(('stall-180',180,95),('stall-150',150,80)):
    c=stall(W_,H_); c.put(bag(),10,int(H_*.2)-14); c.put(bag(),W_-28,int(H_*.2)-14); c.put(bell(),W_-44,int(H_*.2)-1); save(c,n)
# ------------------------------------------------ table (round) 58x58
def table():
    c=C(58,58); c.put(shadow(52,14,75),3,43)
    for x in(12,27,41): c.r(x-1,38,7,17,OUT); c.r(x,38,5,16,WOOD[2]); c.r(x,38,2,16,WOOD[4])
    def f(o):
        for y in range(38):
            for x in range(54):
                inside=((x-26.5)/27)**2+((y-12)/12.5)**2<=1
                a=((x//5)%2)+((y//4)%2); q=(BLUE[4],BLUE[3],BLUE[2])[a]
                if inside: o.x(q,(x,y))
                elif y>12:
                    edge=12+12.5*math.sqrt(max(0,1-((x-26.5)/27)**2)); hem=edge+14+(1.5*math.cos(x*0.9))
                    if y<=hem:
                        a=((x//5)%2)+((int(y-edge)//5)%2); q=(BLUE[4],BLUE[3],BLUE[2])[a]; o.x(mix(q,BLUE[0],.2+(.14 if x%12>8 else 0)),(x,y))
        for x in range(54):
            edge=int(12+12.5*math.sqrt(max(0,1-((x-26.5)/27)**2))); o.x(BLUE[1],(x,min(37,edge+1)))
    c.put(obj(54,42,f,h('2c3a5e')),1,1); return c
save(table(),'table')
# ------------------------------------------------ mats
def mat(w,hh,k):
    c=C(w,hh); c.rr(0,0,w,hh,k[0],1); c.r(1,1,w-2,hh-2,k[2]); 
    for x in range(3,w-3):
        for y in range(3,hh-3):
            if (x+y)%4==0: c.x(k[1],(x,y))
    c.r(3,3,w-6,1,k[4]); c.r(3,hh-4,w-6,1,k[4]); c.r(3,3,1,hh-6,k[4]); c.r(w-4,3,1,hh-6,k[4])
    return c
save(mat(80,20,RED),'mat-in')
for n,k in(('shop',RED),('rest',TEAL),('pond',BLUE),('farm',GREEN)): save(mat(52,24,k),'mat-'+n)

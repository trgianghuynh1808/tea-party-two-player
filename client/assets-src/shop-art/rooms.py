"""Floors, walls, sign boards, grass, paving, dirt path and the five floors players build with.

Run by build_shop_art.py (all scripts share its arguments): python3 rooms.py <this folder> <output folder>
"""
import sys; sys.path.insert(0,sys.argv[1]); O=sys.argv[2]+'/'; R=sys.argv[1]+'/../../../'
from px import *
def save(c,n): (c.im if isinstance(c,C) else c).save(O+n+'.png')
rnd=random.Random(5)
# checker tile 80x80 (two 40px tiles a side), bevel + speckle
def tile(c,x,y,s,k):
    c.r(x,y,s,s,k[0]); c.rr(x+1,y+1,s-2,s-2,k[2],1); c.r(x+2,y+1,s-4,1,k[3]); c.r(x+1,y+2,1,s-4,k[3]); c.r(x+2,y+s-2,s-4,1,k[1]); c.r(x+s-2,y+2,1,s-4,k[1])
    for _ in range(s//5): c.r(x+rnd.randrange(4,s-6),y+rnd.randrange(4,s-6),rnd.choice((1,2,3)),1,rnd.choice((k[1],k[3],mix(k[1],k[2],.5))))
CR=ramp('d3bb99 e6d2b3 f3e5cb fcf4e2'); TC=ramp('b0745f c78873 d79d86 e6b7a2')
c=C(80,80); tile(c,0,0,40,TC); tile(c,40,40,40,TC); tile(c,40,0,40,CR); tile(c,0,40,40,CR); save(c,'floor-tile')
# wood planks 960x600: rows 24 px
def planks(w,hh,base,ph=24,seed=3):
    r=random.Random(seed); c=C(w,hh)
    tones=[mix(base[2],base[3],t) for t in(.0,.3,.55,.8)]
    for j,y in enumerate(range(0,hh,ph)):
        x=-r.randrange(20,150)
        while x<w:
            L=r.choice((112,136,160,184,208)); t=r.choice(tones); dk=mix(t,base[1],.45); lt=mix(t,base[4],.55)
            c.r(x,y,L,ph,t); c.r(x,y,L,1,lt); c.r(x,y+ph-1,L,1,mix(base[1],base[0],.35)); c.r(x+L-1,y,1,ph,mix(base[1],base[0],.35)); c.r(x,y+1,1,ph-2,lt)
            for _ in range(L//26):
                gx=x+r.randrange(4,L-24); gy=y+r.randrange(4,ph-4); n=r.randrange(8,24); c.r(gx,gy,n,1,mix(t,dk,.55)); 
                if r.random()<.4: c.r(gx+3,gy+1,max(2,n-9),1,mix(t,dk,.35))
            if ph>18 and r.random()<.22:
                kx=x+r.randrange(12,L-14); ky=y+r.randrange(7,ph-9); c.rr(kx,ky,6,4,dk,1); c.r(kx+2,ky+1,2,2,mix(dk,base[0],.5))
            for px_ in(x+3,x+L-5): c.r(px_,y+4,1,1,dk); c.r(px_,y+ph-6,1,1,dk)
            x+=L
    return c
FL=ramp('9c7350 bf9870 dfbd95 ebcfa9 f7e3c4')
save(planks(960,600,FL),'floor-wood')
# walls. bottom 12 px = skirting, strip 120 tall
def wall(w,paper,wains,motif,trim,seed):
    r=random.Random(seed); c=C(w,120); pb=108
    c.r(0,0,w,pb,paper[1])
    for x in range(0,w,32): c.r(x,0,16,pb,paper[2]); c.r(x,0,1,pb,paper[0]); c.r(x+16,0,1,pb,paper[0])
    for i,x in enumerate(range(16,w,32)):
        for y in range(14+(i%2)*12,64,24): motif(c,x-8 if False else x+8,y)
    c.r(0,0,w,7,trim[2]); c.r(0,0,w,2,trim[4]); c.r(0,6,w,2,trim[0]); 
    for x in range(0,w,8): c.r(x,3,4,2,trim[3])
    wains(c,w,66,pb)
    c.r(0,pb,w,12,trim[1]); c.r(0,pb,w,2,trim[4]); c.r(0,pb+2,w,1,trim[3]); c.r(0,119,w,1,trim[0]); c.r(0,pb+8,w,1,trim[0])
    return c
def leaf(col,col2):
    def f(c,x,y): c.r(x-1,y,3,1,col); c.r(x-2,y+1,2,2,col); c.r(x+1,y+1,2,2,col); c.r(x,y+1,1,4,col2)
    return f
def panels(k):
    def f(c,w,t,b):
        c.r(0,t,w,b-t,k[2]); c.r(0,t,w,4,k[3]); c.r(0,t,w,1,k[4]); c.r(0,t+4,w,1,k[0])
        for x in range(0,w,40):
            c.r(x+4,t+9,32,b-t-13,k[1]); c.r(x+5,t+10,31,b-t-14,k[2]); c.r(x+5,t+10,30,1,k[0]); c.r(x+5,t+b-t-5,30,1,k[4]); c.r(x+35,t+10,1,b-t-14,k[4]); c.r(x+7,t+12,26,b-t-19,mix(k[2],k[3],.5)); c.r(x,t+5,1,b-t-5,k[1])
    return f
save(wall(960,ramp('ecd5b3 f3e2c5 f8ead0'),panels(ramp('b08a66 c9a37c e2c39c eed5b2 fbeed6')),leaf(h('dfc7a0'),h('d6bb91')),WOOD,1),'wall-shop')
def tiles(k):
    def f(c,w,t,b):
        t=48; c.r(0,t,w,b-t,k[0]); 
        for j,y in enumerate(range(t+4,b,10)):
            for x in range(-(j%2)*10,w,20):
                hh=min(9,b-y); c.r(x+1,y,19,hh,k[2]); c.r(x+1,y,19,1,k[3]); 
                if hh==9: c.r(x+1,y+8,19,1,k[1])
                if (x*7+j*13)%11==0: c.r(x+1,y,19,hh,k[1])
        c.r(0,t,w,4,GREEN[2]); c.r(0,t,w,1,GREEN[4]); c.r(0,t+4,w,1,GREEN[0])
    return f
save(wall(1000,ramp('b3c99f c3d7b0 d0e1bf'),tiles(ramp('d2cbbd e4dfd3 f3f0e6 fdfcf6')),leaf(h('b3cb9d'),h('a5bf8e')),ramp('3f2a20 5a3b2a 6f8f58 8bab6e b2cb92'),2),'wall-rest')
# sign board w x h
def sign(w,hh):
    def f(o):
        o.rr(0,0,w-2,hh-2,WOOD[3],3); o.rr(1,1,w-4,2,WOOD[5],1); o.rr(4,4,w-10,hh-10,WOOD[0],2); o.rr(5,5,w-12,hh-12,h('4a2d22'),2)
        for y in range(10,hh-10,7): o.r(8,y,w-18,1,h('553528'))
        for x,y in((3,3),(w-7,3),(3,hh-7),(w-7,hh-7)): o.r(x,y,2,2,GOLD[3]); o.x(GOLD[1],(x+1,y+1))
    return obj(w-2,hh-2,f)
for n,a in(('rest-in',(260,44)),('shop',(184,44)),('rest',(244,48)),('pond',(244,46)),('farm',(188,44))): save(sign(*a),'sign-'+n)
# ------- grass 96x96: LPC Revised tufts (already used by the garden)
g=Image.open(R+'client/assets-src/farm-country/lpcr-terrain/Terrain/Grass-Dirt (Spring).png').convert('RGBA'); base=g.getpixel((48,48)); print('grass',base)
im=Image.new('RGBA',(384,384),base); r=random.Random(12)
cells=[(x,y) for x in range(12) for y in range(12)]; r.shuffle(cells)
for x,y in cells[:30]: im.alpha_composite(g.crop((lambda q:(q[0],q[1],q[0]+32,q[1]+32))(r.choice(((0,160),(32,160),(64,160),(0,192),(32,192))))),(x*32,y*32))

tg=(0x84,0xba,0x5a); q=im.load()
for y in range(384):
    for x in range(384): p=q[x,y]; q[x,y]=tuple(max(0,min(255,tg[i]+round((p[i]-base[i])*.7))) for i in range(3))+(255,)
save(im,'grass')
# dirt path + stone paving tiles (texture for the lots)
D=ramp('a9855c bd9a6d cfae80 dec294')
c=C(96,96); c.r(0,0,96,96,D[2]); r=random.Random(4)
for _ in range(80): c.r(r.randrange(96),r.randrange(96),r.choice((1,2,3)),r.choice((1,1,2)),r.choice((D[1],D[3],mix(D[1],D[2],.5))))
for _ in range(9): x,y=r.randrange(90),r.randrange(90); c.rr(x,y,5,3,D[0],1); c.r(x+1,y,3,1,D[3])
save(c,'path')
S=ramp('a39a8b bdb4a4 d2cabb e4ddd0')
c=C(96,96); c.r(0,0,96,96,S[0]); r=random.Random(8)
for j in range(6):
    x=-(j%2)*12
    while x<96:
        t=r.choice((S[2],S[2],mix(S[1],S[2],.5),mix(S[2],S[3],.35))); c.rr(x+1,j*16+1,23,15,t,1); c.r(x+2,j*16+1,21,1,S[3]); c.r(x+2,j*16+15,21,1,S[1])
        for _ in range(2): c.r(x+r.randrange(3,19),j*16+r.randrange(4,13),2,1,S[1])
        x+=24
# seamless in x: the shifted rows wrap (96 = 4*24)
for j in (1,3,5): c.im.paste(c.im.crop((0,j*16,12,j*16+16)),(84+12,j*16)) if False else None
save(c,'paving')
# ------- 5 build floors, 40x40
f=planks(40,40,ramp('7a4f33 a06e48 bf8b5f cfa074 e4bd92'),10,21); save(f,'bf-floor_wood')
c=C(40,40); c.r(0,0,40,40,S[0]); 
for x,y,w,hh in((0,0,19,12),(20,0,20,12),(0,13,11,13),(12,13,17,13),(30,13,10,13),(0,27,22,13),(23,27,17,13)): t=S[2] if (x+y)%3 else mix(S[1],S[2],.5); c.rr(x,y,w,hh-1,t,1); c.r(x+1,y,w-2,1,S[3]); c.r(x+1,y+hh-2,w-2,1,S[1]); c.r(x+5,y+5,2,1,S[1])
save(c,'bf-floor_stone')
def chk(a,b):
    c=C(40,40)
    for i in(0,1):
        for j in(0,1): tile(c,i*20,j*20,20,a if (i+j)%2 else b)
    return c
save(chk(CR,ramp('b48a5e caa172 dcb98b ead0a8')),'bf-floor_tile'); save(chk(ramp('e0b3b3 efcccc f9e0de fff1ee'),ramp('c98a8f dba1a5 ebb8ba f6d0cf')),'bf-floor_pink')
c=C(40,40); c.r(0,0,40,40,D[2]); r=random.Random(3)
for _ in range(26): c.r(r.randrange(38),r.randrange(39),r.choice((1,2,3)),1,r.choice((D[1],D[3])))
for x,y in((6,9),(27,5),(17,26),(32,31)): c.rr(x,y,5,3,D[0],1); c.r(x+1,y,3,1,D[3])
save(c,'bf-path_dirt')

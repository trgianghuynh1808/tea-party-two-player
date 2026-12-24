"""The tea shop, the restaurant and the two gates seen from the street, the little pond and the vegetable bed.

Run by build_shop_art.py (all scripts share its arguments): python3 front.py <this folder> <output folder>
"""
import sys; sys.path.insert(0,sys.argv[1]); O=sys.argv[2]+'/'
from px import *
def save(c,n): (c.im if isinstance(c,C) else c).save(O+n+'.png')
def roof(c,x,y,w,hh,k,seed):
    r=random.Random(seed)
    c.r(x,y,w,hh,k[0]); row=0
    for yy in range(y+7,y+hh-4,11):
        for xx in range(x-(row%2)*8,x+w,16):
            t=r.choice((k[2],k[2],k[2],mix(k[1],k[2],.5),mix(k[2],k[3],.45)))
            a=max(xx,x); b=min(xx+15,x+w); n=b-a
            if n<=0: continue
            c.r(a,yy,n,10,t); c.r(a,yy,n,1,k[3]); c.r(a,yy+8,n,2,k[1])
            if a==xx: c.r(a,yy+9,2,1,k[0]); c.r(a,yy,1,8,mix(k[2],k[3],.5))
            if b==xx+15: c.r(b-2,yy+9,2,1,k[0])
        row+=1
    c.r(x,y,w,8,k[2]); c.r(x,y,w,2,k[4]); c.r(x,y+6,w,2,k[0])
    for xx in range(x,x+w,20): c.r(xx,y+2,1,4,k[1])
    c.r(x,y+hh-5,w,5,WOOD[3]); c.r(x,y+hh-5,w,1,WOOD[5]); c.r(x,y+hh-1,w,1,WOOD[0])
    for e in(x,x+w-1): c.r(e,y,1,hh,OUT)
    c.r(x,y,w,1,OUT); c.r(x,y+hh-1,w,1,OUT)
def awning(c,x,y,w,a,b,sw=20,hh=24):
    n=round(w/sw)
    for i in range(n):
        k=a if i%2==0 else b; xx=x+i*sw
        c.r(xx,y,sw,hh,k[3] if k is a else k[3]); c.r(xx,y,sw,3,k[2]); c.r(xx,y+3,3,hh-3,k[4]); c.r(xx+sw-3,y+3,3,hh-3,k[2])
        # rounded flap
        for j in range(8): t=[0,0,1,1,2,3,5,7][j]; c.r(xx+t,y+hh+j,sw-2*t,1,k[2]); 
        c.r(xx,y+hh,sw,1,k[1])
        for j in range(8): t=[0,0,1,1,2,3,5,7][j]; c.x(OUT,(xx+t,y+hh+j),(xx+sw-1-t,y+hh+j))
        c.r(xx+7,y+hh+8,sw-14,1,OUT)
    c.r(x-1,y,1,hh+1,OUT); c.r(x+n*sw,y,1,hh+1,OUT); c.r(x-1,y-1,n*sw+2,1,OUT)
    # soft shadow under the awning
    for j in range(5): c.d
def shade(c,x,y,w,hh,a):
    s=Image.new('RGBA',(w,hh),(50,25,30,a)); c.im.alpha_composite(s,(x,y))
def flowers(c,x,y,w,seed,cols):
    r=random.Random(seed)
    c.r(x-1,y-1,w+2,12,OUT); c.r(x,y,w,10,WOOD[2]); c.r(x,y,w,2,WOOD[4]); c.r(x,y+8,w,2,WOOD[1])
    for xx in range(x+12,x+w-4,16): c.r(xx,y+2,1,6,WOOD[1])
    for xx in range(x,x+w-3,3): hgt=r.randrange(4,9); c.r(xx,y-hgt,3,hgt,r.choice(GREEN[:4])); c.x(GREEN[4],(xx,y-hgt))
    for i,xx in enumerate(range(x+3,x+w-5,8)):
        yy=y-r.randrange(5,11); k=cols[i%len(cols)]; c.r(xx,yy-1,3,5,k[1]); c.r(xx-1,yy,5,3,k[2]); c.r(xx,yy-1,2,1,k[3]); c.x(GOLD[3],(xx+1,yy+1))
def window(c,x,y,w,hh,warm=False,shut=None):
    if shut:
        for sx in(x-19,x+w+3):
            c.r(sx,y,16,hh,OUT); c.r(sx+1,y+1,14,hh-2,shut[2]); c.r(sx+1,y+1,14,1,shut[4]); c.r(sx+1,y+1,1,hh-2,shut[3])
            for yy in range(y+5,y+hh-5,4): c.r(sx+4,yy,8,1,shut[0]); c.r(sx+4,yy+1,8,1,shut[3])
    c.r(x-2,y-2,w+4,hh+4,OUT); c.r(x-1,y-1,w+2,hh+2,CREAM[3]); c.r(x-1,y-1,w+2,1,CREAM[4]); c.r(x-1,y+hh-1,w+2,2,CREAM[1]); 
    a,b,e=(h('ffd98a'),h('ffe9b4'),h('f0b45e')) if warm else (h('8fc4dc'),h('b9e0ec'),h('6fa9c6'))
    c.r(x+3,y+3,w-6,hh-6,OUT); c.r(x+4,y+4,w-8,hh-8,a); c.r(x+4,y+hh-18,w-8,14,e)
    for i in range(hh-10): 
        xx=x+int(w*.32)-i//2
        for k,ln in((0,7),(11,3)):
            for q in range(ln):
                if x+4<=xx+k+q<x+w-4: c.x(b,(xx+k+q,y+5+i))
    if warm:   # hanging lamps and a table inside
        for lx in(x+w//4,x+3*w//4): c.r(lx,y+4,1,9,WOOD[1]); c.r(lx-4,y+13,9,4,RED[2]); c.r(lx-3,y+17,7,2,h('fff7d6'))
    # curtains
    for i in range(min(18,w//5)): 
        t=max(3,(hh-12)-i*2); k=(RED[3] if not warm else TEAL[3],CREAM[4])[(i//3)%2]; c.r(x+4+i,y+4,1,t if i<10 else 6,k); c.r(x+w-5-i,y+4,1,t if i<10 else 6,k)
    c.r(x+w//2-2,y+2,4,hh-4,CREAM[3]); c.r(x+w//2+1,y+3,1,hh-6,CREAM[1]); c.r(x+3,y+hh//2-1,w-6,3,CREAM[3]); c.r(x+3,y+hh//2+1,w-6,1,CREAM[1])
def doorway(c,cx,b,w,hh,k,double=False):
    x=cx-w//2; y=b-hh
    c.rr(x-7,y-7,w+14,hh+7,OUT,2); c.rr(x-6,y-6,w+12,hh+6,WOOD[3],2); c.r(x-5,y-6,w+10,1,WOOD[6]); c.r(x-6,y-4,2,hh+4,WOOD[5]); c.r(x+w+4,y-4,2,hh+4,WOOD[1])
    c.r(x-1,y-1,w+2,hh+1,OUT); c.r(x,y,w,hh,h('ffdc93')); c.r(x,y,w,hh//3,h('f2b964')); c.r(x,b-16,w,16,WOOD[4]); [c.r(x,b-16+i,w,1,WOOD[3]) for i in(4,10)]
    c.r(x+w//2-1,y,1,10,WOOD[1]); c.r(x+w//2-5,y+10,9,5,RED[2]); c.r(x+w//2-4,y+15,7,2,h('fffbe0'))
    lw=18
    for sx,fl in((x,0),(x+w-lw,1)) if double else ((x,0),):
        c.r(sx,y,lw,hh,k[2]); c.r(sx+(lw-1 if not fl else 0),y,1,hh,OUT); c.r(sx+(0 if not fl else lw-1),y,1,hh,k[4]); c.r(sx+3,y+7,lw-7,hh//2-12,OUT); c.r(sx+4,y+8,lw-9,hh//2-14,h('b9e0ec')); c.r(sx+4,y+8,3,hh//2-14,h('e6f6fa'))
        c.r(sx+3,y+hh//2+4,lw-7,hh//2-14,k[0]); c.r(sx+4,y+hh//2+5,lw-9,hh//2-16,k[3]); c.r(sx+(lw-4 if not fl else 2),y+hh//2-3,2,5,GOLD[3])
def lantern(c,x,y):
    def f(o): o.r(5,0,2,3,h('2d3139')); o.rr(1,3,10,3,h('3b414b'),1); o.r(2,6,8,9,h('ffd56e')); o.r(4,7,3,7,h('fff6cf')); o.r(2,6,1,9,h('3b414b')); o.r(9,6,1,9,h('3b414b')); o.rr(1,15,10,2,h('3b414b'),0)
    c.put(obj(12,18,f),x,y)
def signb(n): return Image.open(O+f'sign-{n}.png').convert('RGBA')
def shop():
    ov=14; w=400; H=260; rb=90; c=C(w+2*ov,H); x=ov
    c.r(x,rb,w,H-rb,OUT); c.r(x+1,rb,w-2,H-rb-1,CREAM[3])
    r=random.Random(2)
    for i,yy in enumerate(range(rb,H-26,9)): c.r(x+1,yy+8,w-2,1,CREAM[1]); c.r(x+1,yy,w-2,1,CREAM[4]); [c.r(x+r.randrange(4,w-20),yy+r.randrange(3,7),r.randrange(6,14),1,mix(CREAM[2],CREAM[3],.4)) for _ in range(7)]
    # brick footing
    for j,yy in enumerate(range(H-24,H-1,8)):
        for xx in range(x+1-(j%2)*9,x+w,18): a=max(xx,x+1); b=min(xx+17,x+w-1); c.r(a,yy,b-a,7,TERRA[2] if (xx+j)%5 else TERRA[3]); c.r(a,yy,b-a,1,TERRA[4])
    c.r(x,H-26,w,2,WOOD[4]); c.r(x,H-24,w,1,OUT)
    for px_ in(x+1,x+w-13): c.r(px_,rb,12,H-rb-1,WOOD[3]); c.r(px_,rb,2,H-rb-1,WOOD[5]); c.r(px_+10,rb,2,H-rb-1,WOOD[1]); c.r(px_-1 if px_>50 else px_+12,rb,1,H-rb,OUT)
    shade(c,x+1,rb,w-2,40,45)
    for cx in(x+84,x+w-84): window(c,cx-38,142,76,56,False,TEAL); flowers(c,cx-42,206,84,cx,(RED,GOLD,[CREAM[1]]+CREAM[1:]))
    doorway(c,x+w//2,H,52,94,TEAL); 
    for lx in(-46,34): lantern(c,x+w//2+lx,158)
    roof(c,0,0,w+2*ov,rb,TERRA,3); awning(c,4,rb,420,RED,[CREAM[0],CREAM[1],CREAM[2],CREAM[3],CREAM[4]])
    s=signb('shop'); c.put(s,(c.w-s.width)//2,20); return c
def rest():
    ov=16; w=560; H=280; rb=96; c=C(w+2*ov,H); x=ov; r=random.Random(9)
    c.r(x,rb,w,H-rb,OUT); 
    B=ramp('7d3b30 a4523f bd6750 cf7f64 e09c80')
    c.r(x+1,rb,w-2,H-rb-1,B[0])
    for j,yy in enumerate(range(rb,H-16,8)):
        for xx in range(x+1-(j%2)*9,x+w,18):
            a=max(xx,x+1); b=min(xx+17,x+w-1); t=r.choice((B[2],B[2],mix(B[1],B[2],.5),mix(B[2],B[3],.5)))
            if b>a: c.r(a,yy,b-a,7,t); c.r(a,yy,b-a,1,mix(t,B[4],.5)); c.r(a,yy+6,b-a,1,mix(t,B[0],.4))
    c.r(x+1,H-16,w-2,15,STEEL[2]); c.r(x+1,H-16,w-2,2,STEEL[4]); [c.r(xx,H-14,1,13,STEEL[0]) for xx in range(x+20,x+w,28)]
    for px_ in(x+1,x+w-15): c.r(px_,rb,14,H-rb-1,CREAM[2]); c.r(px_,rb,2,H-rb-1,CREAM[4]); c.r(px_+12,rb,2,H-rb-1,CREAM[0]); c.r(px_-1 if px_>50 else px_+14,rb,1,H-rb,OUT)
    shade(c,x+1,rb,w-2,40,45)
    for cx in(x+124,x+w-124): window(c,cx-70,146,140,70,True); flowers(c,cx-74,226,148,cx,(RED,GOLD,RED))
    doorway(c,x+w//2,H,68,100,TEAL,True)
    for lx in(-60,48): lantern(c,x+w//2+lx,170)
    roof(c,0,0,w+2*ov,rb,ramp('2e3946 435162 596a7c 74869a 9fb0c0'),5); awning(c,6,rb,580,TEAL,CREAM)
    s=signb('rest'); c.put(s,(c.w-s.width)//2,20); return c
def gate(W_,H_,inset,pw,sgn,sy,extra):
    """open wooden arch: two log posts, plank beam with a small roof, sign"""
    c=C(W_,H_)
    for px_ in(inset,W_-inset-pw):
        c.r(px_-1,30,pw+2,H_-30,OUT); c.r(px_,30,pw,H_-31,WOOD[2]); c.r(px_,30,4,H_-31,WOOD[4]); c.r(px_+4,30,3,H_-31,WOOD[3]); c.r(px_+pw-5,30,5,H_-31,WOOD[1])
        r=random.Random(px_)
        for _ in range(22): c.r(px_+r.randrange(5,pw-7),r.randrange(50,H_-20),1,r.randrange(5,14),WOOD[1])
        for yy in(96,H_-46): c.r(px_-2,yy,pw+4,7,OUT); c.r(px_-1,yy+1,pw+2,5,h('d8b06a')); c.r(px_-1,yy+3,pw+2,1,h('9c7434'))
        # stone foot
        for i,(sx,sw,sh) in enumerate(((-9,16,13),(pw-8,17,12),(3,pw-6,16))): 
            def f(o,sw=sw,sh=sh): o.rr(0,0,sw,sh,STEEL[2],3); o.rr(1,0,sw-4,sh-5,STEEL[3],3); o.r(3,1,sw//2,1,STEEL[4]); o.r(2,sh-2,sw-4,2,STEEL[1])
            c.put(obj(sw,sh,f),px_+sx,H_-sh-2)
        # brace
        s=1 if px_<W_//2 else -1; bx=px_+pw if s==1 else px_-1
        for i in range(26): c.r(bx+s*i-3,66-i,7,8,OUT)
        for i in range(26): c.r(bx+s*i-2,67-i,5,5,WOOD[3]); c.r(bx+s*i-2,67-i,5,1,WOOD[5])
    # beam
    bx=inset-14; bw=W_-2*bx
    c.r(bx-1,16,bw+2,22,OUT); c.r(bx,17,bw,20,WOOD[3]); c.r(bx,17,bw,2,WOOD[5]); c.r(bx,33,bw,4,WOOD[1])
    r=random.Random(1); [c.r(bx+r.randrange(6,bw-30),r.randrange(21,32),r.randrange(8,26),1,WOOD[2]) for _ in range(bw//14)]
    roof(c,bx-10,0,bw+20,20,ramp('6b4a24 94692f bd8c43 dcb267 f0d594') ,7)
    s=signb(sgn); c.put(s,(W_-s.width)//2,sy)
    extra(c); return c
def pond_x(c):
    # life ring and net on the posts
    def ring(o): o.e(0,0,26,26,CREAM[4]); [o.d.pieslice((0,0,25,25),a,a+45,fill=RED[2]) for a in(0,90,180,270)]; o.e(8,8,10,10,(0,0,0,0)); o.d.ellipse((8,8,17,17),fill=(0,0,0,0))
    c.put(obj(26,26,ring),33,130)
    def rod(o): o.l([(2,150),(16,0)],WOOD[4],2); o.l([(16,0),(22,40)],STEEL[4]); o.r(20,40,4,5,RED[2]); o.r(1,118,7,6,STEEL[2]); o.r(1,136,5,14,WOOD[1])
    c.put(obj(26,152,rod),c.w-54,120)
def farm_x(c):
    for x,k in((26,1),(c.w-60,2)):
        def pot_(o): o.r(4,18,24,16,TERRA[2]); o.r(2,15,28,5,TERRA[3]); o.r(2,15,28,1,TERRA[4]); o.r(24,20,4,14,TERRA[1]); [o.e(a,b,12,11,g) for a,b,g in((0,5,GREEN[1]),(18,5,GREEN[1]),(9,2,GREEN[2]),(4,0,GREEN[3]),(15,1,GREEN[2]))]; [o.r(a,b,3,3,q) for a,b,q in((5,6,RED[2]),(14,5,GOLD[3]),(22,7,RED[2]),(11,11,RED[3]),(18,1,GOLD[3]))]
        c.put(obj(32,34,pot_),x-9 if k==1 else x+10,c.h-38)
save(shop(),'front-shop'); save(rest(),'front-rest'); save(gate(520,280,34,26,'pond',33,pond_x),'front-pond'); save(gate(260,280,26,22,'farm',33,farm_x),'front-farm')
# veg bed 220x44 (cabbage + carrot rows)
def bed():
    c=C(220,48); c.rr(0,2,220,44,OUT,2); c.rr(1,3,218,42,WOOD[3],2); c.r(2,3,216,1,WOOD[5]); c.r(2,42,216,3,WOOD[1]); c.r(7,9,206,31,OUT); c.r(8,10,204,29,h('6e4630'))
    for yy in range(12,38,6): c.r(8,yy,204,2,h('8a5b3e')); c.r(8,yy+3,204,1,h('54341f'))
    def cab(o): o.e(0,2,22,17,GREEN[2]); o.e(3,1,16,14,GREEN[3]); o.e(6,3,10,9,GREEN[4]); o.l([(11,4),(11,12)],h('e2f2c4')); o.l([(4,10),(9,13)],GREEN[4])
    def car(o): o.r(5,9,7,4,h('ee8a35')); o.r(5,9,4,1,h('ffc07a')); [o.l([(8,9),(a,b)],GREEN[g],2) for a,b,g in((1,2,1),(5,0,2),(9,0,3),(14,3,2))]
    for i in range(8):
        x=12+i*25; c.put(obj(22,19,cab),x,13) if i%2==0 else c.put(obj(16,14,car),x+3,16)
    return c
save(bed(),'veg-bed')
def pond():
    w,hh=312,80; c=C(w,hh); WA=ramp('2f6f94 3f8fb5 5cb0cf 8fd3e3 d6f3f6'); r=random.Random(6)
    c.e(0,4,w,74,h('6f9f49')); c.e(3,6,w-6,69,h('8a6a45')); c.e(5,7,w-10,64,OUT); c.e(6,8,w-12,62,WA[0]); c.e(9,13,w-18,56,WA[1]); c.e(20,20,w-46,42,WA[2]); c.e(44,27,w-110,24,mix(WA[2],WA[3],.35))
    for x,y,n in((60,30,26),(180,24,30),(120,44,38),(230,42,22),(90,56,20),(200,58,28)): c.r(x,y,n,1,WA[4]); c.r(x+5,y+1,n-12,1,WA[3])
    def pad(o): o.e(0,0,18,9,GREEN[2]); o.e(1,0,15,7,GREEN[3]); o.p([(9,4),(17,1),(17,5)],WA[1])
    for x,y in((40,42),(246,30),(222,52)): c.put(obj(18,9,pad,GREEN[0]),x,y)
    def lily(o): o.r(2,2,7,4,h('f7c9d6')); o.r(4,0,3,6,h('fdeaf0')); o.r(0,3,11,2,h('f0a3ba')); o.r(5,3,1,1,GOLD[3])
    c.put(obj(11,7,lily),47,37); c.put(obj(11,7,lily),251,25)
    for i in range(26):
        a=i/26*2*math.pi+.1; x=w/2+math.cos(a)*(w/2-9); y=41+math.sin(a)*31; s=r.choice((9,11,13)); 
        def st(o,s=s): o.rr(0,0,s,s*2//3,STEEL[2],2); o.rr(0,0,s-2,s*2//3-2,STEEL[3],2); o.r(2,1,s//2,1,STEEL[5])
        if r.random()<.78: c.put(obj(s,s*2//3,st),max(0,min(w-s-2,int(x-s/2))),max(0,min(hh-s,int(y-s/3))))
    return c
save(pond(),'pond-front')

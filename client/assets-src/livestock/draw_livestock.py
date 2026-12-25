"""Draws the six farm animals (4 ages: non, choai, lon, gia) from scratch with the brushes of ../pets/draw_pets.py.

frames(species, age, state) -> {name: 80x64 RGBA}, feet on y = 60, centre x = 40, soft shadow inside the frame like the pets.
States: bo/de "full" (big udder), cuu "shorn", heo "w1"/"w3" (thin / fat; no state = middle weight). Every animal faces
right in the side views; the game mirrors them. zz_spot() says where the "z z" of a sleeping animal goes: they are a
frame of their own, because a mirrored z reads wrong.
Run by build_livestock.py.
"""
import math, os, sys
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','pets'))
from PIL import Image, ImageDraw
import draw_pets as dp
from draw_pets import C, ramp, hx, eye, mix, EYE, PK
W,H,G,X=80,64,60,40
def canvas(w=W,h=H): dp.W,dp.H=w,h
canvas()
CREAM=ramp('ffffff fff7ec ecdccf cbb3aa 7d5e5c')
PINK=ramp('ffd9d6 fbb4b4 e88d93 c66a77 7a3a48')
RED=ramp('ff8f80 ec4f48 c4363f 94283a 5c1a2a')
BEAK=ramp('ffe08a ffbe3d ec932a bf6a20 7a4018')
HOOF=ramp('8d6a60 6f4f4a 573c3b 432e30 33211f')
HORN=ramp('fff3d0 ecd6a0 cdae77 a08355 5f4a33')
GOLD=ramp('fff0a0 f7c948 d99a2b a86f1e 6a4314')
STEP={0:(0,0,0,0),1:(3,-3,-3,3),2:(0,0,0,0),3:(-3,3,3,-3)}

def eyes(c,x,y,dx,v,closed=False,h=3,cheek=True):
    """x = right one of the two middle columns. side = 3/4 view: the far eye comes closer."""
    x,y=int(round(x)),int(round(y));l,r=x-dx-2,x+dx-(2 if v=='side' else 0)
    if closed:
        for q in(l,r):
            for i,j in((-1,1),(0,2),(1,2),(2,1)): c.D(q+i,y+j-1,EYE)
    else: eye(c,l,y,False,h);eye(c,r,y,False,h,True)
    if OLD in('Hen','Duck'): specs_bird(c,l,r,y,closed)
    elif OLD: specs(c,l,r,y)
    if cheek:
        for q in((l-3,) if v=='side' else (l-3,r+3)): c.D(q,y+h,PK);c.D(q+1,y+h,PK)
def mouth(c,x,y,col='8a4a4c'):
    for i,j in((-2,0),(-1,1),(0,1),(1,0)): mix(c,int(x)+i,int(y)+j,col,.8)
def rect(c,x0,y0,x1,y1,r,**k): c.P([(x0,y0),(x1,y0),(x1,y1),(x0,y1)],r,**k)

AGES=('non','choai','lon','gia')
def lerp(a,b,k): return tuple(lerp(x,y,k) for x,y in zip(a,b)) if isinstance(a,tuple) else a+(b-a)*k
def age(s,stage,state):
    s.stage,s.state=stage,state;s.baby=stage=='non';s.teen=stage=='choai';s.old=stage=='gia';s.young=s.baby or s.teen
    s.K=lambda v:v if s.baby else (1+v)/2 if s.teen else 1
def specs(c,l,r,y):
    """Old age: round gold glasses and grey brows. Same mark for all six species, readable at 1:1."""
    for q in(l-2,r-1):
        for i in range(5):
            for j in range(6):
                if (i in(0,4))!=(j in(0,5)): c.D(q+i,y-2+j,'a8742e' if j>1 else 'd9a648')
        for i in range(-1,4): c.D(q+1+i,y-4-(0<=i<=2),'d8d3d6' if i%2 else 'f6f3f4')
    for x in range(l+3,r-1): c.D(x,y,'d9a648')
def specs_bird(c,l,r,y,closed):
    """Hen and duck: small heads, so pale lenses with a small pupil and a rim that stands out from the feathers."""
    rim,top=('8a4b14','b8732a') if OLD=='Hen' else ('ffc83c','ffe28a')
    for n,q in enumerate((l-2,r-1)):
        for i in range(5):
            for j in range(6):
                if i in(0,4) and j in(0,5): continue
                if i in(0,4) or j in(0,5): c.D(q+i,y-2+j,rim if j>1 else top)
                elif not closed: c.D(q+i,y-2+j,EYE if i in((2,3) if n==0 else (1,2)) and j in(2,3) else 'f2faff')
                elif c.rgb.get((q+i,y-2+j))!=hx(EYE): c.D(q+i,y-2+j,'f2faff')
    for x in range(l+3,r-1): c.D(x,y,rim)
OLD=False
class Beast:
    ol='4a2f30'; fur=CREAM; legr=None; hoof=HOOF
    stride=.8
    # b: body cx,rx,ry; lh/lw: leg height, half width; lx: hind / front leg; h: head cx, height above ground, rx, ry
    def __init__(s,stage='lon',state=None):
        age(s,stage,state);s.__dict__.update(s.B if s.baby else s.A)
        if s.teen: s.__dict__.update({k:lerp(s.B[k],s.A[k],.5) if k not in('dx','ey') else s.B[k] for k in s.A})
        if s.old: x,y,rx,ry=s.h;s.h=(x+.6,y-2,rx,ry);s.stride=.5   # head hangs a little, short steps
    def body(s,c,x,y,rx,ry,v): c.E(x,y,rx,ry,s.fur,p=2.5,name='body')
    def headshape(s,c,x,y,rx,ry,v): c.E(x,y,rx,ry,s.fur,p=2.3,name='head')
    def ears(s,c,v,x,y): pass
    def face(s,c,v,x,y,closed): pass
    def top(s,c,v,x,y): pass
    def tail(s,c,v,ph,x,y): pass
    def marks(s,c,v,x,y): pass
    def udder(s,c,v,x,y): pass
    def paw(s,c,x,foot,far=False):
        r=s.legr or s.fur;r=[r[2],r[2],r[3],r[3],r[4]] if far else r;t=G-s.lh-3
        c.E(x,(foot+t)/2,s.lw,(foot-t)/2,r,p=4,line=0 if far else 1,name='leg')
        if s.hoof: rect(c,x-s.lw-.4,foot-2.1,x+s.lw+.4,foot+1,s.hoof,only=('leg',),flat=2 if far else 1)
    def side(s,ph=0,closed=False,eat=False):
        c=C();st=[round(v*s.stride*(.8 if s.baby else 1)) for v in STEP[ph]] if not eat else (0,)*4;bob=-1 if ph%2 and not eat else 0
        bx,rx,ry=s.b;by=G-s.lh-ry+2.4+bob;lb,lf=s.lx
        lift=lambda d:G-(1 if d>0 else 0)
        s.paw(c,lf+3.6+st[1],lift(st[1]),True);s.paw(c,lb+3.6+st[3],lift(st[3]),True)
        s.tail(c,'side',ph,bx-rx,by-ry*.35)
        s.body(c,bx,by,rx,ry,'side');s.marks(c,'side',bx,by);s.udder(c,'side',bx,by+ry)
        s.paw(c,lb+st[2],lift(st[2]));s.paw(c,lf+st[0],lift(st[0]))
        x,yy,hrx,hry=s.h;y=G-yy+bob
        if eat: x+=2.5;y=G-hry-2.6-(ph%2)
        s.ears(c,'side',x,y);s.headshape(c,x,y,hrx,hry,'side');s.face(c,'side',x,y,closed);s.top(c,'side',x,y)
        return c
    def front(s,ph=0,closed=False):
        c=C();bob=-1 if ph%2 else 0;_,_,ry=s.b;by=G-s.lh-ry+2.4+bob;_,yy,hrx,hry=s.h;hrx+=.6
        s.tail(c,'front',ph,X,by)
        s.body(c,X,by,s.fb,ry,'front');s.marks(c,'front',X,by);s.udder(c,'front',X,by+ry)
        for i,x in((1,X-s.fl),(3,X+s.fl)): s.paw(c,x,G-(2 if ph==i else 0))
        y=G-yy+1+bob
        s.ears(c,'front',X,y);s.headshape(c,X,y,hrx,hry,'front');s.face(c,'front',X,y,closed);s.top(c,'front',X,y)
        return c
    def back(s,ph=0):
        c=C();bob=-1 if ph%2 else 0;_,_,ry=s.b;by=G-s.lh-ry+2.4+bob;_,yy,hrx,hry=s.h;hrx+=.6;y=G-yy+1+bob
        s.ears(c,'back',X,y);s.headshape(c,X,y,hrx,hry,'back');s.top(c,'back',X,y)
        for i,x in((1,X-s.fl-.5),(3,X+s.fl+.5)): s.paw(c,x,G-(2 if ph==i else 0))
        s.udder(c,'back',X,by+ry)
        s.body(c,X,by,s.fb+1,ry+.6,'back');s.marks(c,'back',X,by);s.tail(c,'back',ph,X,by-ry*.2)
        return c
    def sleep(s,ph=0):
        c=C();b=.8 if ph else 0;bx,rx,ry=s.b;by=G-ry*.86;_,_,hrx,hry=s.h
        s.tail(c,'sleep',ph,bx-rx,by)
        s.body(c,bx,by-b/2,rx,ry*.92+b/2,'sleep');s.marks(c,'sleep',bx,by)
        c.E(bx+rx*.35,G-1.2,4 if s.baby else 5,1.9,s.legr or s.fur,name='leg')
        x,y=s.h[0]-.5,G-hry+.2
        s.ears(c,'sleep',x,y);s.headshape(c,x,y,hrx,hry,'sleep');s.face(c,'sleep',x,y,True);s.top(c,'sleep',x,y)
        return c

def fx(v,x): return int(round(x+{'side':3,'sleep':1}.get(v,0)))

class Cow(Beast):
    # The grown cow is 17% bigger than the first sketches: the numbers grew, the pixels were not scaled (eyes, nostrils,
    # blush and outlines keep their size).
    BIG=1.17
    A=dict(b=(33,19.2,12.2),lh=8.8,lw=3.4,lx=(20.7,42.9),h=(52.9,36.3,12.2,11),fb=14.3,fl=7,dx=5,ey=-3)
    def __init__(s,stage='lon',state=None):
        super().__init__(stage,state);s.K=lambda v:v if s.baby else (s.BIG+v)/2 if s.teen else s.BIG
    B=dict(b=(36,10,7),lh=5.5,lw=2.3,lx=(29.5,41),h=(46.5,22,9,8.2),fb=8.2,fl=4,dx=3,ey=-3)
    P=ramp('8a5d50 6d4640 573534 43282b 301c20');mz=ramp('ffe0d6 fcc3b8 ec9f98 c97a78 7d434a')
    def ears(s,c,v,x,y):
        k=s.K(.78);o=-1 if v=='side' else 0
        for d in(-1,1):
            c.E(x+o+d*11.6*k,y-3.4*k,4.4*k,2.5*k,s.P if d<0 else s.fur,rot=d*16,name='ear')
            if v!='back': c.E(x+o+d*11.4*k,y-3*k,2.4*k,1.1*k,PINK,rot=d*16,line=0,name='ein')
        for d in(-1,1):
            if not s.baby: c.E(x+o+d*5.6*k,y-(9.8*s.BIG if not s.teen else 9),1.9*k,3.4*k,HORN,rot=d*20,name='horn')
    def face(s,c,v,x,y,closed):
        k=s.K(.8);Y=fx(v,x)
        c.E(Y-6*k,y-2.6*k,4.8*k,5.6*k,s.P,rot=12,only=('head',))
        c.E(Y,y+5.4*k,6.8*k,4.1*k,s.mz,line=1,name='mz')
        eyes(c,Y,y+s.ey,s.dx,v,closed,3,False)
        for d in(-3,2): c.D(Y+d,round(y+5*k-.4),'a85a62')
        mouth(c,Y,round(y+6*k+.6),'a85a62')
        for a in([Y-s.dx-6] if v=='side' else [Y-s.dx-6,Y+s.dx+4]): c.D(a,round(y+s.ey+4),PK);c.D(a+1,round(y+s.ey+4),PK)
    def top(s,c,v,x,y):
        if v!='back': c.E(fx(v,x)-1,y-s.h[3]+1.4,3*s.K(1),2*s.K(1),s.P if s.baby else s.fur,name='tuft')
        if s.young or v=='sleep': return
        r=ramp('8fd8f0 4fb3dc 3a86b8 2d618e 1d3c5e')
        k=s.BIG
        if v=='front': c.E(X,y+9.6*k,7*k,1.9,r,p=3,name='sc');c.E(X,y+12*k,2.9,2.8,GOLD,name='bell');c.D(X-1,y+12.6*k,'6a4314');c.D(X,y+12.6*k,'6a4314')
        if v=='side' and y<G-22: c.E(x-4.4*k,y+8.8*k,6*k,2,r,rot=14,p=3,name='sc');c.E(x-1,y+11.6*k,2.8,2.8,GOLD,name='bell');c.D(x-1,y+12*k,'6a4314')
    def marks(s,c,v,x,y):
        k=s.K(.64);o=('body',)
        if v in('side','sleep'):
            c.E(x-9*k,y-5*k,6.4*k,5.4*k,s.P,rot=-14,only=o);c.E(x+5*k,y-6.4*k,5*k,4.4*k,s.P,rot=10,only=o);c.E(x-1*k,y+5*k,3.4*k,2.6*k,s.P,only=o)
        if v=='front': c.E(x-9*k,y-1,5*k,5.6*k,s.P,only=o)
        if v=='back': c.E(x-7*k,y-4*k,6*k,5*k,s.P,rot=-20,only=o);c.E(x+8*k,y+3*k,4.6*k,4.4*k,s.P,only=o)
    def tail(s,c,v,ph,x,y):
        k=s.K(.75);w=1 if ph%2 else 0
        if v=='side':
            c.P([(x+2,y-2),(x+1,y-3.4),(x-2.6*k,y+2*k),(x-3.4*k-w,y+8*k),(x-1.6*k-w,y+8*k),(x-.4,y+2.6*k)],s.fur,name='tail');c.E(x-2.6*k-w,y+9.4*k,1.9*k+.3,2.7*k,s.P,name='tail')
        if v=='back': rect(c,x-1+w,y-5*k,x+1+w,y+5*k,s.fur,name='tail');c.E(x+w,y+6.4*k,2.1*k,2.8*k,s.P,name='tail')
        if v=='sleep': c.E(x+1,G-2.4,3.4*k,1.9,s.P,name='tail')
    def udder(s,c,v,x,y):
        if s.young: return
        f=s.state=='full'
        if v=='side':
            a,b=(6.4,4.8) if f else (3.8,2.4)
            c.E(x-4,y+(1 if f else -.6),a,b,PINK,name='ud')
            for q in((-6.4,-.6) if f else (-5,-2.6)): rect(c,x-4+q+1.6,y+(3.6 if f else .8),x-4+q+3.8,y+(6.4 if f else 2.8),PINK,line=0,name='ud')
        if v in('front','back') and f: c.E(x,y+1.4,5.4,4.6,PINK,name='ud')

class Sheep(Beast):
    ol='5a3d3a'
    A=dict(b=(35,14.6,10.6),lh=6.5,lw=2.5,lx=(26.5,41.5),h=(49,28,8.8,8.4),fb=12.6,fl=5,dx=3,ey=-1)
    B=dict(b=(36.5,9.6,7.4),lh=5,lw=2.1,lx=(30.5,40.5),h=(45.5,21,7.8,7.4),fb=8.8,fl=3.6,dx=3,ey=-1)
    skin=ramp('ffe3cb f6c9a8 dea586 b67d68 6e4640');legr=ramp('e9b592 cf9573 ab7459 865545 5a3d3a')
    wool=ramp('ffffff fff8ea f0e0cc d3b9a4 9a7a6c');bare=ramp('fff0e2 fbdcc8 e6bba4 bf9080 6e4640')
    @property
    def shorn(s): return s.state=='shorn'
    def fluff(s,c,x,y,rx,ry,name,n,br):
        c.E(x,y,rx-br*.4,ry-br*.4,s.wool,name=name)
        pts=[(x+math.cos(a)*(rx-br*.72),y+math.sin(a)*(ry-br*.72)) for a in [math.pi*2*i/n+.35 for i in range(n)]]
        for a,b in sorted(pts,key=lambda q:-q[1]): c.E(a,b,br,br,s.wool,line=0,name=name)
        c.E(x-.6,y-ry*.12,rx*.62,ry*.58,s.wool,line=0,name=name)
    def curls(s,c,pts):
        for a,b in pts:
            for i,j in((0,0),(1,1),(2,1),(3,0)): mix(c,a+i,b+j,'cfae98',.75)
    def body(s,c,x,y,rx,ry,v):
        if s.shorn:
            c.E(x,y+1,rx-2.4,ry-2.4,s.bare,p=2.5,name='body')
            for a in((-6,-1,4) if v!='front' else (-3,2)):
                for j in range(3): mix(c,x+a+j%2,y-3+j*2,'d99f8c',.6)
            return
        k=s.K(.7)
        s.fluff(c,x,y-.8,rx+1.2,ry+1,'body',11 if v!='front' else 9,4.6*k)
        if v!='front': s.curls(c,[(int(x+a*k),int(y+b*k)) for a,b in((-9,-3),(-3,-6),(-5,2),(2,1),(4,-5))])
        else: s.curls(c,[(int(x-7*k),int(y+2)),(int(x+3*k),int(y+3))])
    def headshape(s,c,x,y,rx,ry,v): c.E(x,y,rx,ry,s.skin,p=2.3,name='head')
    def ears(s,c,v,x,y):
        k=s.K(.8);o=-.6 if v=='side' else 0
        for d in(-1,1):
            c.E(x+d*10*k+o,y-1*k,4.2*k,2.5*k,s.skin,rot=d*28,name='ear')
            if v!='back': c.E(x+d*10*k+o,y-.6*k,2.3*k,1.1*k,PINK,rot=d*28,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        Y=fx(v,x);eyes(c,Y,y+s.ey+1,s.dx,v,closed);a=round(y+s.ey+4)
        for i in(-1,0): c.D(Y+i,a,'b5606a')
        mouth(c,Y,a+1,'b5606a')
    def top(s,c,v,x,y):
        k=s.K(.82);o=1 if v=='side' else 0
        if s.shorn:
            for d,b in((-2.2,0),(2.2,0),(0,-1.4)): c.E(x+o+d,y-s.h[3]+.8+b,2.4,2.2,s.wool,line=0,name='wo')
            return
        if v=='back': s.fluff(c,x,y-1,s.h[2]+1.2,s.h[3]+.4,'wo',9,4*k);return
        for d,b in((-6.4,1.4),(6.4,1.4),(-3.4,-1.2),(3.4,-1.2),(0,-2)): c.E(x+o+d*k,y-(s.h[3]-1.6)+b*k,3.8*k,3.5*k,s.wool,line=1 if b>1 else 0,name='wo')
    def tail(s,c,v,ph,x,y):
        r=s.wool if not s.shorn else s.bare;q=(2.4 if s.shorn else 3.2)*(.8 if s.baby else 1);w=1 if ph%2 else 0
        if v=='side': c.E(x+(2 if s.shorn else -.6),y+1-w,q,q*.9,r,name='tail')
        if v=='back': c.E(x+w-.5,y+3,q,q,r,name='tail')

class Goat(Beast):
    ol='4a2b28'; red=ramp('e59a62 c97642 a75a34 82432c 4a2b28')
    A=dict(b=(35,13,8.4),lh=9,lw=2.3,lx=(26,42.5),h=(49,31.5,8.6,8.4),fb=9.6,fl=4.4,dx=3,ey=-2)
    B=dict(b=(36.5,8.6,6),lh=6.5,lw=2,lx=(30.5,41.5),h=(45.5,23,8,7.6),fb=7,fl=3.4,dx=3,ey=-2)
    def headshape(s,c,x,y,rx,ry,v): c.E(x,y,rx,ry,s.red,p=2.3,name='head')
    def ears(s,c,v,x,y):
        k=s.K(.8);o=-.6 if v=='side' else 0
        for d in(-1,1):
            pts=[(d*3,-6.4),(d*4.6,-11),(d*7.6,-13)] if v=='sleep' else [(d*3,-7),(d*3.8,-12),(d*6.2,-15.6),(d*9,-16.4)]
            if s.baby: pts=[(d*3,-6.6),(d*3.4,-9.4)]
            if s.teen: pts=[(d*3,-7),(d*3.8,-10.6),(d*5.4,-12.6)]
            for i,(a,b) in enumerate(pts): c.E(x+o+a,y+b,2.2-.3*i,2.4-.2*i,HORN,line=1 if i==0 else 0,name='horn')
            c.E(x+o+d*9.6*k,y+1.4*k,2.5*k,5*k,s.red,rot=-d*24,name='ear')
            if v!='back': c.E(x+o+d*9.8*k,y+2*k,1.1*k,3*k,PINK,rot=-d*24,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        Y=fx(v,x);k=s.K(.86)
        c.P([(Y-1.6,y-10),(Y+1.6,y-10),(Y+2.6,y+1),(Y-2.6,y+1)],s.fur,only=('head',));c.E(Y,y+5*k,5.2*k,3.9*k,s.fur,only=('head',))
        eyes(c,Y,y+s.ey+1,s.dx,v,closed);a=round(y+s.ey+5)
        for i in(-1,0): c.D(Y+i,a,'b5606a')
        mouth(c,Y,a+1,'b5606a')
    def top(s,c,v,x,y):
        if s.young or v=='back': return
        Y=fx(v,x);b=y+s.h[3]
        if v!='sleep' and b<G-6: c.P([(Y-2.4,b-1.2),(Y+2.4,b-1.2),(Y+.8,b+(4.6 if not s.old else 7)),(Y-.8,b+(4.6 if not s.old else 7))],s.fur,name='beard')
    def marks(s,c,v,x,y):
        if v=='side': c.E(x+s.b[1]*.95,y-1,s.b[1]*.36,s.b[2]*.9,s.red,only=('body',))
        if v=='front': c.E(x,y-4,7,4,s.red,only=('body',))
    def tail(s,c,v,ph,x,y):
        w=1 if ph%2 else 0;k=s.K(.8)
        if v=='side': c.E(x,y-2.4*k-w,1.8*k,3.4*k,s.red,rot=-26,name='tail')
        if v=='back': c.E(x+w-.5,y-1,2*k,3.6*k,s.red,name='tail')
        if v=='sleep': c.E(x+.6,y+1,2.6*k,1.8*k,s.red,name='tail')
    def udder(s,c,v,x,y):
        if s.young or s.state!='full': return
        c.E(x-(3 if v=='side' else 0),y+1.4,4.6,3.8,PINK,name='ud')
        for q in((-3,1.4) if v=='side' else ()): rect(c,x-3+q,y+4,x-3+q+1.8,y+6.6,PINK,line=0,name='ud')

class Pig(Beast):
    ol='6e3344';fur=ramp('ffdcd8 fdbcbe ee969f cb6f80 81404f');hoof=ramp('b0697a 965264 7b4153 603245 4a2838')
    A=dict(b=(35,15,10.4),lh=5,lw=3,lx=(26,43),h=(49.5,24.5,10.2,9.2),fb=12,fl=5.6,dx=4,ey=-3)
    B=dict(b=(36.5,9.8,7),lh=4,lw=2.4,lx=(30.5,41.5),h=(46,18.5,8.8,7.8),fb=8.4,fl=4,dx=3,ey=-3)
    def __init__(s,stage='lon',state=None):
        super().__init__(stage,state)
        if state=='w1': s.b=(35.5,12.4,7.8);s.fb=9.2
        if state=='w3': s.b=(34,18,12.8);s.fb=15.4;s.lh=4;s.lx=(24,43);s.fl=6.6;x,y,a,b=s.h;s.h=(x+.8,y+1.6,a+1,b+.4)
    dk=ramp('f9a9ae ea8590 d0687a a84f64 81404f')
    def top(s,c,v,x,y):
        k=s.K(.82);o=-.4 if v=='side' else 0
        for d in(-1,1):
            c.P([(x+o+d*3*k,y-7.4*k),(x+o+d*8.8*k,y-12.6*k),(x+o+d*11.4*k,y-4.4*k),(x+o+d*8.2*k,y-3.6*k)],s.dk if v!='back' else s.fur,name='ear')
    def face(s,c,v,x,y,closed):
        k=s.K(.82);Y=fx(v,x)
        eyes(c,Y,y+s.ey+1,s.dx,v,closed);Z=Y+(1 if v=='side' else 0)
        c.E(Z,y+3.6*k,4.3*k,3*k,s.dk,p=2.6,name='sn')
        for d in(-2,1): c.D(Z+d,round(y+3.2*k),'8e3b52');c.D(Z+d,round(y+3.2*k)+1,'8e3b52')
        mouth(c,Z,round(y+7*k),'a34a62')
        if s.state=='full':
            for a,b in((-4,1),(-5,4),(4,3)): c.D(Z+a,round(y+b),'7a5038')
    def tail(s,c,v,ph,x,y):
        w=1 if ph%2 else 0
        if v in('side','sleep'):
            for a,b in((1,0),(0,-1),(-1,-1),(-2,0),(-2,1),(-1,2),(0,1),(-3,2),(-4,1)): c.D(x+a,y+b-w,'e58793')
        if v=='back':
            for a,b in((0,0),(1,1),(1,2),(0,3),(-1,3),(-2,2),(-2,1),(-1,0),(0,4),(1,5)): c.D(x+a,y+b-w,'c9647a')

class Bird:
    foot=BEAK
    def __init__(s,stage='lon',state=None): age(s,stage,state)
    def geo(s):
        if s.teen: return {k:lerp(s.GB[k],s.GA[k],.5) for k in s.GA}
        return s.GB if s.baby else s.GA
    def feet(s,c,ph,v,x=X,w=3.6,h=4):
        for i,d in((1,-1),(3,1)):
            k=0;up=0
            if v=='side': k={0:(0,0),2:(0,0),1:(2.4,-2.4),3:(-2.4,2.4)}[ph][0 if d<0 else 1];up=1 if k>0 else 0
            elif ph==i: up=2
            a=x+d*w*(.55 if v=='side' else 1)+k
            rect(c,a-1,G-h-3-up,a+1,G-up,s.foot,name='foot',flat=2)
            c.E(a+(.8 if v=='side' else 0),G-1-up,2.8,1.4,s.foot,name='foot')
    def face(s,c,v,x,y,closed,dx=3):
        Y=fx(v,x);eyes(c,Y,y-1,dx,v,closed);s.beak(c,v,Y,y)
    def back(s,ph=0): return s.front(ph,v='back')

class Hen(Bird):
    ol='5a3a32'
    GA=dict(b=(38,G-12,11,8.6),h=(46,G-22.5,7.8,7.4),fw=9.6);GB=dict(b=(39,G-7.6,7.4,5.6),h=(41.5,G-13.4,7.2,6.6),fw=7)
    def pal(s):
        if s.teen: y=ramp('fffbe2 fff0b8 ecd188 c4a35e 85663a');return y,y,ramp('fff4c4 f6dc92 d9b566 b08a45 85663a')
        return (CREAM,CREAM,ramp('fff6e6 f4e0c8 dcbfa4 b8957f 7d5e5c')) if not s.baby else (ramp('fff8ae ffe566 f5c23f d2952d 85551f'),)*3
    def crest(s,c,v,x,y):
        if s.baby:
            c.E(x-.8,y-7,1,2.2,s.pal()[0],rot=-20,name='tuft');c.E(x+1.4,y-7,1,2.2,s.pal()[0],rot=24,name='tuft');return
        o=1 if v=='side' else 0
        for d,b,r in((-3.6,.6,2),(0,-1,2.5),(3.6,.4,2)) if v=='side' else ((-2.2,.4,2),(0,-1.2,2.3),(2.2,.4,2)): c.E(x+o+d*(.6 if s.teen else 1),y-(8 if not s.teen else 6.8)+b,r*s.K(.2),(r+.5)*s.K(.2),RED,line=0,name='comb')
    def beak(s,c,v,Y,y):
        if v=='side': c.P([(Y-1.6,y+1.6),(Y+1.8,y+1.6),(Y+3.4,y+3),(Y+.4,y+4.8),(Y-1.6,y+4)],BEAK,name='beak')
        else: c.P([(Y-2.4,y+1.8),(Y+2.4,y+1.8),(Y,y+5.2)],BEAK,name='beak')
        if not s.young:
            for d in((0,) if v=='side' else (-1.4,1.4)): c.E(Y+d,y+6.4,1.5,2,RED,line=0,name='wat')
    def tailf(s,c,v,x,y,ph=0):
        b,_,w=s.pal();f=1 if ph%2 else 0
        if v=='side':
            if s.baby: c.P([(x+3,y+2),(x-2.4,y-2.6-f),(x+4,y-3)],b,name='tail');return
            for a,q in((-6,-9),(-7.6,-5),(-7,-1)): z=s.K(.6);c.E(x+3+a*.55*z,y+q*.62*z-f,5.4*z,2.5*z,w if q!=-5 else b,rot=48+q*3,name='tail')
        if v=='back':
            if s.baby: c.P([(x-2.6,y-1),(x+2.6,y-1),(x,y+3)],b,name='tail');return
            for d in(-1,1,0): c.E(x+d*3.4,y-4-(d==0)*1.4,2.5,5.4,w if d else b,rot=d*22,name='tail')
    def side(s,ph=0,closed=False,eat=False):
        c=C();g=s.geo();b,h,w=s.pal();bob=-1 if ph%2 and not eat else 0;x,y,rx,ry=g['b'];y+=bob;a=not s.baby
        s.feet(c,0 if eat else ph,'side',x+1,3.6 if a else 3,4 if a else 2)
        s.tailf(c,'side',x-rx,y-1,ph)
        c.E(x,y,rx,ry,b,p=2.2,name='body')
        hx_,hy,hr,hq=g['h'];hy+=bob
        if eat: hx_+=4 if a else 3.4;hy=G-hq-(4.4 if a else 2.6)-(ph%2)*1.4
        if a: c.E((hx_+x+5)/2,(hy+y)/2+1,6*s.K(.7),6.4*s.K(.7),b,line=0,name='body')
        s.crest(c,'side',hx_,hy);c.E(hx_,hy,hr,hq,h,p=2.2,line=0 if not eat else 1,name='head')
        c.E(x-2,y+(.6 if a else 1),6*s.K(.6) if a else 3.4,4.2*s.K(.6) if a else 2.5,w,rot=-12-(ph%2)*10,name='wing')
        if a and not s.teen:
            for q in(-4,-1,2): mix(c,x-2+q,y+3,'b8957f',.6);mix(c,x-1+q,y+4,'b8957f',.6)
        s.face(c,'side',hx_,hy,closed);return c
    def front(s,ph=0,closed=False,v='front'):
        c=C();g=s.geo();b,h,w=s.pal();bob=-1 if ph%2 else 0;_,y,_,ry=g['b'];y+=bob;fw=g['fw'];_,hy,hr,hq=g['h'];a=not s.baby;hy+=bob+(1 if a else 0);f=ph%2
        s.feet(c,ph,v,X,3.8 if a else 3,4 if a else 2)
        if v=='front' and a: s.tailf(c,'back',X,y-6)
        for d in(-1,1): c.E(X+d*(fw-.4),y+.6,2.4 if a else 1.8,5 if a else 3,w,rot=-d*(12+f*20),name='wing')
        c.E(X,y,fw,ry,b,p=2.2,name='body')
        s.crest(c,v,X,hy);c.E(X,hy,hr+.4,hq,h,p=2.2,line=0,name='head')
        if v=='front': s.face(c,'front',X,hy,closed)
        else: s.tailf(c,'back',X,y+1)
        return c
    def sleep(s,ph=0):
        c=C();g=s.geo();b,h,w=s.pal();q=.7 if ph else 0;x,_,rx,ry=g['b'];y=G-ry+.4;a=not s.baby
        s.tailf(c,'side',x-rx,y-1);c.E(x,y-q/2,rx+.6,ry+q/2,b,p=2.2,name='body')
        _,_,hr,hq=g['h'];hx_=x+(7 if a else 3);hy=y-(5 if a else 4.2)+q
        s.crest(c,'side',hx_,hy);c.E(hx_,hy,hr,hq,h,p=2.2,line=0,name='head')
        c.E(x-3,y+1.4,6*s.K(.6) if a else 3.4,4*s.K(.6) if a else 2.4,w,rot=-8,name='wing');s.face(c,'side',hx_,hy,True);return c

class Duck(Bird):
    ol='3d342c';G_=ramp('7fd08a 3f9c66 2c7655 215647 163634');BR=ramp('d9bfa0 b8946f 94714f 71543c 3d342c');BL=ramp('f2e6d6 dccab4 bfa68c 997e68 5e4a3e')
    GA=dict(b=(37.5,G-9.4,12,7.2),h=(46.5,G-22,7.6,7.2),fw=9.4);GB=dict(b=(38.5,G-7,8,5),h=(42.5,G-14,7,6.6),fw=7)
    def pal(s):
        if s.baby: y=ramp('ffef9e fbd45a e0a93a b57d2a 6e4a20');return y,y,ramp('d8a95a b98440 94652f 6e4a24 4e341c')
        if s.teen: return ramp('f6ecd0 e4d2a6 c4ad7e 9c8760 5e4e38'),ramp('dfe09a b9bd6c 8f984e 6b763e 3d342c'),ramp('d2b98e af9468 8c754f 6b5a3e 3d342c')
        return s.BL,s.G_,s.BR
    def beak(s,c,v,Y,y):
        o=ramp('ffd27a ffab3d ea8428 b85f1e 6e3a16')
        if v=='side': c.E(Y+1.6,y+3,3.9 if not s.baby else 3.2,1.8,o,name='beak');c.D(Y+1,y+2,'fff0c0')
        else: c.E(Y,y+3.2,3.5 if not s.baby else 3,1.9,o,name='beak');c.D(Y-1,y+2.4,'fff0c0')
    def tailf(s,c,v,x,y,ph=0):
        b=s.pal()[2] if not s.baby else s.pal()[0];k=s.K(.6);f=1 if ph%2 else 0
        if v=='side':
            c.P([(x+5*k,y+3*k),(x-4*k,y-4*k-f),(x+6*k,y-4*k)],b,name='tail')
            if not s.baby: c.E(x+.4,y-5.4-f,1.6,1.8,s.G_,line=0,name='tail')
        else: c.P([(x-4*k,y-1),(x+4*k,y-1),(x,y+5*k)],b,name='tail')
    def ring(s,c,x,y,w):
        if not s.teen: c.E(x,y,w,1.3,CREAM,p=3,line=0,name='ring')
    def breast(s,c,x,y,rx,ry):
        if not s.baby: c.E(x,y,rx,ry,s.BR,only=('body',))
    def tuft(s,c,x,y):
        if s.baby: c.E(x-.6,y-7,1,2,s.pal()[0],rot=-24,name='tuft');c.E(x+1.4,y-7,1,2,s.pal()[0],rot=20,name='tuft')
    def side(s,ph=0,closed=False,eat=False,swim=False):
        c=C();g=s.geo();b,h,w=s.pal();bob=-1 if ph%2 and not eat else 0;x,y,rx,ry=g['b'];y+=bob;a=not s.baby
        if not swim: s.feet(c,0 if eat else ph,'side',x+1,3.6 if a else 3,2)
        s.tailf(c,'side',x-rx,y-1,ph)
        c.E(x,y,rx,ry,b,p=2.2,name='body');s.breast(c,x+rx*.8,y,rx*.5,ry*1.2)
        hx_,hy,hr,hq=g['h'];hy+=bob
        if eat: hx_+=3.6;hy=G-hq-(2.6 if s.baby else 3.4)-(ph%2)*1.4
        elif a: c.E(hx_-1.4,(hy+y)/2+1,4.4,6.4*s.K(.6),h,line=1,name='neck');s.ring(c,hx_-1.6,hy+9,4.6)
        s.tuft(c,hx_,hy);c.E(hx_,hy,hr,hq,h,p=2.2,line=0 if not eat else 1,name='head')
        c.E(x-2,y+(-.4 if a else .6),7*s.K(.6) if a else 3.8,4*s.K(.6) if a else 2.5,w,rot=-10-(ph%2)*8,name='wing')
        if a and not s.teen: c.E(x-5,y+1,2.4,1.1,ramp('8fc4ee 5a94d6 4270b0 335488 243a60'),rot=-10,line=0,name='sp')
        s.face(c,'side',hx_,hy,closed)
        if swim:   # nothing below the water line
            for q in[q for q in c.rgb if q[1]>=G-4]: del c.rgb[q]
        return c
    def front(s,ph=0,closed=False,v='front'):
        c=C();g=s.geo();b,h,w=s.pal();bob=-1 if ph%2 else 0;_,y,_,ry=g['b'];y+=bob;fw=g['fw'];_,hy,hr,hq=g['h'];hy+=bob+.6;f=ph%2;a=not s.baby
        s.feet(c,ph,v,X,3.8 if a else 3,2)
        for d in(-1,1): c.E(X+d*(fw-.4),y+.4,2.4 if a else 1.8,4.6 if a else 3,w,rot=-d*(12+f*20),name='wing')
        c.E(X,y,fw,ry,b,p=2.2,name='body')
        if v=='front': s.breast(c,X,y-2,fw,5.4)
        if a: c.E(X,(hy+y)/2+1,4.6,5,h,line=1,name='neck');s.ring(c,X,hy+8.6,4.8)
        s.tuft(c,X,hy);c.E(X,hy,hr+.4,hq,h,p=2.2,line=0,name='head')
        if v=='front': s.face(c,'front',X,hy,closed)
        else: s.tailf(c,'back',X,y+1)
        return c
    def sleep(s,ph=0):
        c=C();g=s.geo();b,h,w=s.pal();q=.7 if ph else 0;x,_,rx,ry=g['b'];y=G-ry+.4;a=not s.baby
        s.tailf(c,'side',x-rx,y-1);c.E(x,y-q/2,rx+.4,ry+q/2,b,p=2.2,name='body');s.breast(c,x+rx*.8,y,rx*.5,ry*1.2)
        _,_,hr,hq=g['h'];hx_=x+(7 if a else 3.4);hy=y-(3.4 if a else 3)+q
        s.tuft(c,hx_,hy);c.E(hx_,hy,hr,hq,h,p=2.2,name='head')
        c.E(x-4,y+.6,6.6*s.K(.6) if a else 3.6,3.8*s.K(.6) if a else 2.4,w,rot=-8,name='wing');s.face(c,'side',hx_,hy,True);return c

EGG=ramp('fffdf6 ffeeda ecd0b4 c9a68c 8a6a58');DEGG=ramp('f4fffb d3f0e8 a9d2cc 80aaa8 527572');STRAW=ramp('fff0a8 f2cf62 d4a23f a87830 6b4a22')
def straw_nest(c,back):
    if back: c.E(X-1,G-4.6,15,4,STRAW,name='st');return
    c.E(X-1,G-2.6,15.6,3.8,STRAW,p=2.6,name='st')
    for i in range(14):
        a=X-15+i*2.2;b=G-4+(i*7%4);mix(c,a,b,'a87830',.7);mix(c,a+1,b,'a87830',.5)
        if i%3==0: c.D(a-1,G-6.2+(i%2),'f2cf62')
def nest(cls,egg,stage,eggs=True):
    """Sitting on a straw nest with eggs in front of it."""
    c=C();straw_nest(c,True);g=cls(stage).front(0)
    for (x,y),v in g.rgb.items():
        if y<G-5: c.rgb[x,y+4]=v;c.id[x,y+4]=g.id.get((x,y))
    straw_nest(c,False)
    for x,y in() if not eggs else((X-9,G-4.4),(X+8,G-4.6),(X+3,G-3.2)): c.E(x,y,2.7,3.4,egg,name='egg')
    return c

def shadow(im):
    w,h=im.size;g=h-4
    low=im.crop((0,g-14,w,h)).getbbox();cx=(low[0]+low[2])/2;rx=max(6,(low[2]-low[0])/2*.92);n=4
    m=Image.new('L',(w*n,h*n));ImageDraw.Draw(m).ellipse([(cx-rx)*n,(g-3)*n,(cx+rx)*n,(g+2.6)*n],fill=62)
    m=m.resize((w,h),Image.BOX).point(lambda a:min(62,(a+3)//6*6))   # few alpha steps: keeps the atlas under 256 colours
    o=Image.new('RGBA',(w,h),(40,28,36,0));o.putalpha(m);o.alpha_composite(im);return o
def zz_spot(im):
    """Where the "z z" frame goes (its bottom-left corner), relative to the feet, on the side the animal faces."""
    b=im.getbbox();x=b[2]-4;y=im.crop((x-6,0,W,H)).getbbox()[1]-2
    return x-X,y-G
def zz():
    canvas(16,16);im=Image.new('RGBA',(16,16));dp.glyph(im,1,10,dp.Z3);dp.glyph(im,7,4,dp.Z5);canvas();return im
SPECIES={'ga':Hen,'vit':Duck,'bo':Cow,'cuu':Sheep,'de':Goat,'heo':Pig}
def silver(c):
    """Old coat: paler and a little greyer; eyes, glasses and blush ('dot') keep their colour."""
    for q,(a,b,d) in list(c.rgb.items()):
        if c.id.get(q) in('dot','beak','comb','wat','mz','ud','ein','bell','sc','sn','foot','egg','st'): continue
        g=.3*a+.59*b+.11*d;c.rgb[q]=tuple(min(255,round((v*.74+g*.26)*.93+17)) for v in(a,b,d))
def frames(kind,stage='lon',state=None):
    global OLD
    canvas();cls=SPECIES[kind];a=cls(stage,state);f={};OLD=a.old and cls.__name__
    for i in range(4): f[f'side{i}']=a.side(i);f[f'front{i}']=a.front(i);f[f'back{i}']=a.back(i)
    f['blink']=a.side(0,True);f['front_blink']=a.front(0,True)
    f['eat0']=a.side(0,False,True);f['eat1']=a.side(1,True,True)
    if kind=='vit': f['swim0']=a.side(0,swim=True);f['swim1']=a.side(1,swim=True)
    if kind in('ga','vit') and not a.young: f['nest']=nest(cls,EGG if kind=='ga' else DEGG,stage);f['nest0']=nest(cls,EGG,stage,False)
    ol=a.ol;z=[a.sleep(i) for i in range(2)]
    if OLD:
        for c in list(f.values())+z: silver(c)
    OLD=False;out={k:(c.img(ol) if k.startswith('swim') else shadow(c.img(ol))) for k,c in f.items()}
    for i in range(2): out[f'sleep{i}']=shadow(z[i].img(ol))
    return out

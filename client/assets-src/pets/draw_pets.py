"""Draws the shop's own pets from scratch (no outside art) and packs them into one atlas.

Run: python3 client/assets-src/pets/draw_pets.py   (Pillow only)
- public/assets/decor/pets/pets.png: one row per pet in PETS order, columns in ORDER, then a row with the heart
  frames. 48x44 cells, 1 px margin, 2 px spacing. Shadow and "z z" are part of the frames. The numbers are mirrored
  by PET_ATLAS / PET_COLUMNS in shared/src/pets.ts: change both together.
  Below the hearts: the empty homes (draw_homes.py), 60x60 each, see petHomeAt.
- public/assets/decor/pets/<kind>.png: the pet sitting in front of its home, for the catalogs and while decorating or building.
Native frames have the feet on y=41. Ramp = [light, base, shade, dark, line].
"""
import math, os
from PIL import Image, ImageDraw
W,H,G=48,44,42
def hx(s): return tuple(int(s[i:i+2],16) for i in (0,2,4))
def ramp(s): return [hx(c) for c in s.split()]
class C:
    def __init__(s): s.rgb={}; s.tone={}; s.id={}
    def _put(s,cells,r,line,name,only,flat):
        cells={p:t for p,t in cells.items() if 0<=p[0]<W and 0<=p[1]<H}
        if only:
            for p in cells:
                if s.id.get(p) in only: s.rgb[p]=r[s.tone[p] if flat is None else flat]
            return
        if line:
            for (x,y) in cells:
                for q in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                    if q not in cells and q in s.rgb and not (name=='body' and s.id.get(q)=='leg'): s.rgb[q]=r[3 if line==1 else 4]
        for p,t in cells.items():
            t=t if flat is None else flat
            s.rgb[p]=r[t]; s.tone[p]=t; s.id[p]=name
    @staticmethod
    def _t(nx,ny):
        v=-.38*nx-.85*ny
        return 0 if v>.5 else 1 if v>-.33 else 2 if v>-.72 else 3
    def E(s,cx,cy,rx,ry,r,rot=0,p=2,line=1,name='x',only=None,flat=None):
        a=math.radians(rot);ca,sa=math.cos(a),math.sin(a);cells={}
        for y in range(H):
            for x in range(W):
                dx,dy=x+.5-cx,y+.5-cy
                u,v=(dx*ca+dy*sa)/rx,(-dx*sa+dy*ca)/ry
                if abs(u)**p+abs(v)**p<=1:
                    cells[x,y]=s._t(u*ca-v*sa,u*sa+v*ca)
        s._put(cells,r,line,name,only,flat)
    def P(s,pts,r,line=1,name='x',only=None,flat=None):
        k=8;im=Image.new('L',(W*k,H*k));ImageDraw.Draw(im).polygon([(x*k,y*k) for x,y in pts],fill=255)
        im=im.resize((W,H),Image.BOX);xs=[q[0] for q in pts];ys=[q[1] for q in pts]
        cx,cy=(min(xs)+max(xs))/2,(min(ys)+max(ys))/2;rx,ry=(max(xs)-min(xs))/2+.01,(max(ys)-min(ys))/2+.01
        cells={(x,y):s._t((x+.5-cx)/rx,(y+.5-cy)/ry) for y in range(H) for x in range(W) if im.getpixel((x,y))>=128}
        s._put(cells,r,line,name,only,flat)
    def D(s,x,y,c):
        x,y=int(x),int(y); s.rgb[x,y]=hx(c); s.id[x,y]='dot'
    def img(s,ol):
        im=Image.new('RGBA',(W,H));px=im.load();o=hx(ol)
        for (x,y),c in s.rgb.items():
            px[x,y]=c+(255,)
        for (x,y) in list(s.rgb):
            for q in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                if q not in s.rgb and 0<=q[0]<W and 0<=q[1]<H: px[q]=o+(255,)
        return im
EYE='2a1c22'; WH='ffffff'; PK='f59aa0'
def eye(c,x,y,closed=False,h=3,right=False):
    """3x4 eye with an inner highlight; the extra column goes outward."""
    x=int(x if right else x-1);y=int(y)-1;n=h+1
    for j in range(n):
        for i in range(3):
            if i!=1 and j in(0,n-1): mix(c,x+i,y+j,EYE,.5)
            else: c.D(x+i,y+j,EYE)
    c.D(x+1,y+(1 if h>2 else 0),WH)
def mix(c,x,y,col,k):
    x,y=int(x),int(y);b=c.rgb.get((x,y),(255,255,255));e=hx(col)
    c.rgb[x,y]=tuple(round(b[i]*(1-k)+e[i]*k) for i in range(3));c.id[x,y]='dot'
def omega(c,x,y,col):
    """Smiling w mouth centred on x (x = right one of the two middle columns)."""
    for i,j in((-3,0),(-2,1),(-1,0),(0,0),(1,1),(2,0)): mix(c,x+i,y+j,col,.8 if j else .55)
def cheeks(c,xs,y):
    for x in xs: c.D(x,y,PK);c.D(x+1,y,PK)
def eyes_front(c,cy,dx,closed,h=3):
    # symmetric about x=24
    eye(c,24-dx-2,cy,closed,h); eye(c,24+dx,cy,closed,h,True)
STEP={0:(0,0,0,0),1:(3,-3,-3,3),2:(0,0,0,0),3:(-3,3,3,-3)}

class Quad:
    fur=dark=belly=legr=None; ol='3a2420'
    body=(20,31,10,6.2); leg=(2.3,5); head=(31,21,9.6,8.4); legx=(13.5,26.5); fhead=(20.5,10.2,8.6); legline=1
    def ears(s,c,v,x,y,part): pass
    def face(s,c,v,x,y,closed): pass
    def tail(s,c,v,ph): pass
    def marks(s,c,v,ph,by): pass
    def extra(s,c,v,x,y): pass
    def paw(s,c,x,y,far=False,name='leg',rx=None):
        r=s.legr or s.fur; rx=rx or s.leg[0]
        rr=[r[2],r[2],r[3],r[3],r[4]] if far else r
        c.E(x,(y+G-s.leg[1]-3)/2,rx,(y-(G-s.leg[1]-3))/2,rr,p=4,line=0 if far else s.legline,name=name)
    stride=1; raise_=1; hop=1   # side walk: leg swing, height of a lifted paw, body bounce
    def side(s,ph,closed=False):
        c=C();st=[round(v*s.stride) for v in STEP[ph]];bob=-s.hop if ph%2 else 0
        bx,by,brx,bry=s.body;by+=bob
        lb,lf=s.legx
        def lift(d): return G-(s.raise_ if d>0 else 0)
        reach=lambda x: min(x,bx+brx-1.5) if s.stride>1 else x   # a long step stays joined to the chest
        s.paw(c,reach(lf+3+st[1]),lift(st[1]),True); s.paw(c,lb+3+st[3],lift(st[3]),True)
        s.tail(c,'side',ph)
        c.E(bx,by,brx,bry,s.fur,p=2.5,name='body'); s.marks(c,'side',ph,by)
        s.paw(c,lb+st[2],lift(st[2])); s.paw(c,reach(lf+st[0]),lift(st[0]))
        s.marks(c,'legs',ph,by)
        x,y,rx,ry=s.head;y+=bob
        s.ears(c,'side',x,y,'far');c.E(x,y,rx,ry,s.fur,p=2.3,name='head')
        s.face(c,'side',x,y,closed);s.ears(c,'side',x,y,'near');s.extra(c,'side',x,y)
        return c.img(s.ol)
    def front(s,ph,closed=False):
        c=C();bob=-1 if ph%2 else 0
        s.tail(c,'front',ph)
        w=s.fbody
        c.E(24,33+bob,w,6.5,s.fur,p=2.5,name='body');s.marks(c,'front',ph,33+bob)
        for i,x in((1,24-s.fleg),(3,24+s.fleg)):
            s.paw(c,x,G-(2 if ph==i else 0))
        y,rx,ry=s.fhead;y+=bob
        s.ears(c,'front',24,y,'far');c.E(24,y,rx,ry,s.fur,p=2.3,name='head');s.face(c,'front',24,y,closed);s.ears(c,'front',24,y,'near');s.extra(c,'front',24,y)
        return c.img(s.ol)
    fbody=8; fleg=4
    def back(s,ph):
        c=C();bob=-1 if ph%2 else 0
        y,rx,ry=s.fhead;y+=bob
        s.ears(c,'back',24,y,'far');c.E(24,y,rx,ry,s.fur,p=2.3,name='head');s.ears(c,'back',24,y,'near')
        for i,x in((1,24-s.fleg-.5),(3,24+s.fleg+.5)):
            s.paw(c,x,G-(2 if ph==i else 0))
        c.E(24,32.5+bob,s.fbody+1.2,7,s.fur,p=2.4,name='body');s.marks(c,'back',ph,32.5+bob)
        s.tail(c,'back',ph);s.extra(c,'back',24,y)
        return c.img(s.ol)
    def sit(s,ph,closed=False):
        c=C();s.tail(c,'sit',ph)
        w=s.fbody
        c.E(24,33.5,w+.3,8,s.fur,p=2.3,name='body');s.marks(c,'front',0,33)
        r=s.legr or s.fur
        for d in(-1,1): c.E(24+d*(w-.5),38.3,3.6,3.6,s.fur,name='haunch');c.E(24+d*(w-.2),40.6,3,1.6,r,line=1,name='leg')
        for d in(-1,1): c.E(24+d*2.4,38,2.1,4,r,p=3.5,name='leg')
        s.marks(c,'sit',0,33)
        y,rx,ry=s.fhead;y+=1
        s.ears(c,'front',24,y,'far');c.E(24,y,rx,ry,s.fur,p=2.3,name='head');s.face(c,'front',24,y,closed);s.ears(c,'front',24,y,'near');s.extra(c,'front',24,y)
        return c.img(s.ol)
    def sleep(s,ph):
        c=C();b=.8 if ph else 0
        c.E(20,35-b/2,12,7+b/2,s.fur,p=2.4,name='body');s.marks(c,'sleep',0,35)
        s.tail(c,'sleep',ph)
        c.E(27,40.7,4,1.6,s.legr or s.fur,name='leg')
        x,y=30,34.5;_,rx,ry=s.fhead;rx-=.6;ry-=.8
        s.ears(c,'sleep',x,y,'far');c.E(x,y,rx,ry,s.fur,p=2.3,name='head');s.face(c,'sleep',x,y,True);s.ears(c,'sleep',x,y,'near');s.extra(c,'sleep',x,y)
        return c.img(s.ol)

WHITE=ramp('ffffff fff6ea ecd9cb cdb3a8 8d6a62')
def nose(c,x,y,col=EYE,w=2):
    for i in range(w): c.D(x+i,y,col)
def vface(s,c,v,x,y,closed,ey,dx,h=3,ny=None,chk=True,nc=EYE,mouth=True):
    """eyes/nose/cheeks at integer rows. side = 3/4 view shifted right by 3px."""
    y=round(y)
    if v=='sleep':
        ox=int(x)-24+1
    elif v=='side': ox=int(x)-24+3
    else: ox=0
    l,r=24-dx-2+ox,24+dx+ox
    if v=='side': r-=2
    if v=='sleep' or closed:
        for q in(l,r):
            c.D(q-.0,y+ey+h-1,EYE);c.D(q+1,y+ey+h-1,EYE);c.D(q-1,y+ey+h-2,EYE);c.D(q+2,y+ey+h-2,EYE)
    else:
        eye(c,l,y+ey,False,h);eye(c,r,y+ey,False,h,True)
    if chk:
        cheeks(c,(l-3,)+(() if v=='side' else (r+3,)),y+ey+h)
        
    ny=ey+h-1 if ny is None else ny
    nose(c,23+ox,y+ny,nc)
    if mouth: omega(c,24+ox,y+ny+1,nc)
def fx(v,x): return x+{'side':3,'sleep':1}.get(v,0)

class Corgi(Quad):
    stride=1.5;raise_=2
    fur=ramp('ffc987 f3a04e d97c35 b65c2a 7a3a22');legr=WHITE;ol='4a2a22'
    body=(18.5,32,12,6.2);legx=(10,25);leg=(2.4,3.4);head=(31.5,21.5,9.8,8.4);fhead=(21.5,10.4,8.6);fbody=8.2
    def ears(s,c,v,x,y,part):
        inn=ramp('ffd0c4 f7b0a6 e58f8b c9706f 7a3a22')
        if part!='far': return
        o=1.5 if v=='side' else 0
        for d in(-1,1):
            c.P([(x+o+d*9.2,y-3),(x+o+d*9,y-13.5),(x+o+d*7.2,y-14),(x+o+d*1.6,y-6)],s.fur,name='ear')
            if v!='back': c.P([(x+o+d*7.8,y-4),(x+o+d*7.8,y-11.6),(x+o+d*4,y-6)],inn,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        X=fx(v,x)
        c.P([(X-1.6,y-10),(X+1.6,y-10),(X+2.4,y),(X-2.4,y)],WHITE,only=('head',))
        c.E(X,y+5,7,4.8,WHITE,only=('head',))
        vface(s,c,v,x,y,closed,-1,4,ny=2)
    def marks(s,c,v,ph,by):
        if v in('front','sit'): c.E(24,by,5,7,WHITE,only=('body',))
        if v=='side': c.E(28,by+3,6,6,WHITE,only=('body',)); c.E(18,by+8,17,5,WHITE,only=('body',))
        if v=='back': 
            for d in(-1,1): c.E(24+d*4,by+4.5,3.6,4,WHITE,only=('body',))
        if v=='sleep': c.E(18,by+7,13,3.6,WHITE,only=('body',))
    def tail(s,c,v,ph):
        w=1 if ph%2 else 0
        if v=='side': c.E(6.6,28-w,2.8,2.6,s.fur,name='tail')
        if v=='back': c.E(24+(w*2-1),28,2.8,2.6,s.fur,name='tail');
        if v=='sit': pass
        if v=='sleep': c.E(8.6,33,2.8,2.6,s.fur,name='tail')
    def extra(s,c,v,x,y): pass

class Rabbit(Quad):
    stride=1.5;raise_=2;hop=2
    fur=ramp('fffaf2 f7e6d3 e3c6b0 c4a08d 8a625a');ol='53353a'
    body=(20,32.5,9.6,6.8);legx=(14,25);leg=(2.3,3);head=(29.5,23,9,8);fhead=(23,9.6,8.2);fbody=7.6;fleg=3.7
    def ears(s,c,v,x,y,part):
        inn=ramp('ffd3d3 f9b7bb ea979f d17a86 8a625a')
        if part!='far': return
        if v=='sleep':
            for a,k in((-62,-7),(-48,-3)): 
                c.E(x+k-4,y-8,2.8,8,s.fur,rot=a,name='ear');
            c.E(x-8,y-8.2,1.2,5.5,inn,rot=-48,line=0,name='ein')
            return
        o=-.5 if v=='side' else 0
        for d in(-1,1):
            r=d*9-(8 if v=='side' else 0)
            ex=x+o+d*4.2
            c.E(ex,y-12.5,3,8.4,s.fur,rot=r,name='ear')
            if v!='back': c.E(ex,y-12,1.4,6,inn,rot=r,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        c.E(fx(v,x),y+4.6,4.4,3.2,WHITE,only=('head',))
        vface(s,c,v,x,y,closed,-1,3.0.__int__(),ny=2,nc='d9697a')
    def tail(s,c,v,ph):
        if v=='side': c.E(9.6,30.5,3.4,3.3,WHITE,name='tail')
        if v=='back': c.E(24,35,3.8,3.6,WHITE,line=1,name='tail')
        if v=='sleep': c.E(8,35.5,3.2,3.2,WHITE,name='tail')
    def marks(s,c,v,ph,by):
        if v=='front': c.E(24,by+1,4.4,6,WHITE,only=('body',))
        if v=='side': c.E(20,by+7,9,3.4,WHITE,only=('body',))

class RedPanda(Quad):
    fur=ramp('f39a5c dc6f3a bb4f2d 933926 5a2420');legr=ramp('6e4038 53302e 402427 301b20 22121a');ol='341a1e'
    body=(21,31.5,10,6.4);legx=(15,27);leg=(2.5,4.4);head=(32,21.5,9.8,8.2);fhead=(21.5,10.6,8.4);fbody=8
    cr=ramp('ffeccb f8cf98 e2a86e bd7f50 5a2420')
    def ears(s,c,v,x,y,part):
        if part!='far': return
        o=1 if v=='side' else 0
        for d in(-1,1):
            c.P([(x+o+d*10.4,y-3),(x+o+d*10.6,y-10),(x+o+d*8,y-11.6),(x+o+d*3,y-7)],WHITE if v!='back' else s.fur,name='ear')
            if v!='back': c.P([(x+o+d*8.8,y-4),(x+o+d*8.6,y-9),(x+o+d*5,y-7)],s.legr,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        X=fx(v,x)
        for d in(-1,1):
            c.E(X+d*8,y+2.5,3.6,4,WHITE,only=('head',))
            c.E(X+d*5,y-4,2.2,1.4,WHITE,only=('head',))
            c.E(X+d*4.6,y+5,1.5,3.4,s.fur,only=('head',),flat=2)
        c.E(X,y+4,3.6,3.2,WHITE,only=('head',))
        vface(s,c,v,x,y,closed,-1,4,ny=2,chk=False)
    def marks(s,c,v,ph,by):
        if v=='front': c.E(24,by+1,5,7,s.legr,only=('body',))
        if v=='side': c.E(22,by+8,17,5,s.legr,only=('body',))
        if v=='sleep': c.E(20,by+7.5,12,2.6,s.legr,only=('body',))
    def tail(s,c,v,ph):
        w=1 if ph%2 else 0
        if v=='side': pts=[(12,30,3.2),(9.5,28.5,3.6),(7,26.5-w,3.9),(5.6,23.5-w,4),(5.4,20-w,3.8),(6.2,17-w,3.1),(7,15-w,2.2)]
        elif v=='back': pts=[(24,31,3),(24.6+w,33,3.5),(25.4+w,35.5,3.8),(26+w,37.4,3.4),(26+w,39,2.4)]
        elif v=='sit': pts=[(33,38.5,3),(36,38,3.5),(38.6,36,3.7),(40,33+w,3.7),(40.2,29.8+w,3.4),(39.4,27+w,2.6)]
        elif v=='sleep': pts=[(9,34,3.6),(8.6,37,3.7),(11,38.8,3.6),(14.5,39,3.4),(18,39.2,3),(21,39.6,2.2)]
        elif v=='front': pts=[(33,33,3),(35.5,31,3.4),(37,28+w,3.5),(37.4,25+w,3.2),(37,22.4+w,2.3)]
        for i,(x,y,r) in enumerate(pts):
            last=i==len(pts)-1
            c.E(x,y,r,r,s.legr if last else (s.cr if i%2 else s.fur),line=0 if i else 1,name='tail')

class Capy(Quad):
    stride=1.5;raise_=2
    fur=ramp('f0c896 d8a36c b67f50 91603f 4a2f26');ol='3b2520'
    legr=ramp('c08d60 a5744c 86593c 6a4530 3b2520')
    body=(19,30.5,12,8);legx=(11,25.5);leg=(2.6,3.4);head=(32,21.5,9.4,8);fhead=(21.5,9.8,8.8);fbody=9.2;fleg=4.6
    def ears(s,c,v,x,y,part):
        if part!='far': return
        o=-2 if v=='side' else 0
        for d in(-1,1):
            c.E(x+o+d*7,y-7.2,2.4,2.4,s.fur,name='ear')
            if v!='back': c.E(x+o+d*7,y-6.8,1.1,1.2,s.legr,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        X=fx(v,x); m=ramp('d2a077 b98660 9a6a49 7a5038 4a2f26')
        if v=='side': c.E(x+6.2,y+2.6,5.6,5,s.fur,p=3,line=0,name='head');X=x+5
        c.E(X,y+4,5.6,4.6,m,p=2.8,only=('head',))
        yy=round(y);ox=int(X)-24
        l,r=24-6+ox,24+4+ox
        if v=='side': r-=1;l-=0
        if closed:
            for q in(l,r): c.D(q,yy,EYE);c.D(q+1,yy,EYE);c.D(q+2,yy,EYE) if q==l else c.D(q-1,yy,EYE)
        else:
            for q in(l,r):   # sleepy half-lidded look
                eye(c,q,yy-1,False,2,q==r)
        cheeks(c,(l-3,) if v in('side','sleep') else (l-3,r+3),yy+2)
        for d in(-2,1): c.D(24+ox+d,yy+2,'3a2420')
        omega(c,24+ox,yy+4,'3a2420')
    def extra(s,c,v,x,y):
        o=ramp('ffd07a ff9f36 ea7a22 c55a1c 7a3414');X=x-(1 if v=='side' else 0)
        c.E(X,y-10.4,3.6,3.2,o,line=2,name='or')
        yy=int(y-13);c.D(X,yy,'4d8b3a');c.D(X+1,yy,'6fb04a');c.D(X+2,yy,'8cc95c')

class Reindeer(Quad):
    fur=ramp('dfa873 c4854f a2653c 7f4b30 4a2a22');ol='3b2320'
    legr=ramp('a3683f 87522f 6d4029 543022 3b2320')
    body=(19.5,29.5,9.6,6);legx=(13,25);leg=(1.9,7);head=(30.5,20.5,9,7.8);fhead=(20.5,9.4,8);fbody=7;fleg=3.8
    ant=ramp('f2ddb4 dcbf8c b99763 957446 5f452e')
    def ears(s,c,v,x,y,part):
        if part!='far': return
        o=-.5 if v=='side' else 0
        a=math.radians(-28) if v=='sleep' else 0   # asleep the head hangs forward: the antlers lean back with it
        def lean(pts): return [(x+(px-x)*math.cos(a)-(py-y)*math.sin(a),y+(px-x)*math.sin(a)+(py-y)*math.cos(a)) for px,py in pts] if a else pts
        for d in(-1,1):
            X=x+o
            c.P(lean([(X+d*3,y-6),(X+d*5,y-6),(X+d*5.4,y-15.4),(X+d*3.4,y-15.4)]),s.ant,name='ant')
            c.P(lean([(X+d*4.4,y-10.9),(X+d*4.4,y-9),(X+d*9.6,y-10.4),(X+d*9.6,y-12.4)]),s.ant,line=0,name='ant')
            c.E(X+d*9.6,y-4.5,3.6,2,s.fur,rot=-d*20,name='ear')
            if v!='back': c.E(X+d*9.6,y-4.2,2,.9,ramp('ffd3c4 f3b3a4 d98f82 b56e64 4a2a22'),rot=-d*20,line=0,name='ein')
    def face(s,c,v,x,y,closed):
        X=fx(v,x);c.E(X,y+4.6,5,3.6,WHITE,only=('head',))
        vface(s,c,v,x,y,closed,-2,4,ny=1,mouth=False)
        yy=round(y);r=ramp('ff9a8a ee4a45 c92f38 9c2230 6a1724')
        c.E(int(X),yy+2.5,2.1,1.9,r,line=0,name='nose');c.D(int(X)-1,yy+1,WH)
        c.D(int(X)-1,yy+5,EYE);c.D(int(X),yy+5,EYE)
    def marks(s,c,v,ph,by):
        if v=='side':
            for a,b in((14,-3),(18,-2),(22,-3.4),(11.6,0),(16,.6)): c.D(a,by+b,'fff0d8')
            c.E(19,by+6.5,9,2.6,WHITE,only=('body',))
        if v=='front': c.E(24,by+1,4,6,WHITE,only=('body',))
        if v=='back':
            for a,b in((19,-3),(28,-3),(18,1),(29,1)): c.D(a,by+b,'fff0d8')
        if v=='sleep':
            for a,b in((12,-3),(16,-4),(13,1),(18,-1)): c.D(a,by+b,'fff0d8')
    def tail(s,c,v,ph):
        if v=='side': c.E(9.4,26.5,2.4,1.9,WHITE,rot=40,name='tail')
        if v=='back': c.E(24,30,2.2,2.8,WHITE,name='tail')
        if v=='sleep': c.E(8,33,2.2,2,WHITE,name='tail')
    def extra(s,c,v,x,y):
        r=ramp('ff8a7c dd4440 b72f36 8f2230 5e1522')
        if v in('front',): c.E(24,y+8.4,6.8,1.7,r,line=1,p=3,name='sc');c.E(24,y+10.2,1.8,1.8,ramp('fff0a0 f7c948 d99a2b a86f1e 6a4314'),line=1,name='bell')
        if v=='side': c.E(x-4,y+7.8,5.6,1.8,r,rot=14,p=3,name='sc');c.E(x-1,y+10,1.8,1.8,ramp('fff0a0 f7c948 d99a2b a86f1e 6a4314'),name='bell')
        if v=='back': c.E(24,y+6.6,6.8,1.5,r,p=3,name='sc')

class Penguin:
    ol='1f2438'; B=ramp('7f93bd 566a99 414f7c 313a60 1f2438'); O=ramp('ffd27a ffad3d e88a28 bf681e 7a3c18'); R=ramp('ff9184 e34b48 bd343c 932534 5e1522')
    def feet(s,c,ph,o=0,v='front'):
        for i,d in((1,-1),(3,1)):
            if v=='side':
                k={0:(0,0),2:(0,0),1:(2,-2),3:(-2,2)}[ph][0 if d<0 else 1]
                c.E(24+d*2.4+k,41-(1 if k>0 else 0),3,1.5,s.O,name='foot')
            else: c.E(24+d*4,41-(1.6 if ph==i else 0),3.2,1.5,s.O,name='foot')
    def scarf(s,c,y,v,w=9.2):
        c.E(24,y,w,1.9,s.R,p=3,line=1,name='sc')
        if v=='front': c.P([(27,y),(31,y),(31.6,y+7),(27.8,y+7)],s.R,name='sc');[c.D(a,y+6.5,'ffe3d2') for a in(28,30)]
        if v=='side': c.P([(16,y),(20,y),(18,y+7),(14,y+6)],s.R,name='sc')
        if v=='back': pass
    def core(s,ph,v,closed=False,sit=False):
        c=C();b=-1 if ph%2 and not sit else 0;dy=2 if sit else 0;t={1:-.8,3:.8}.get(ph,0) if not sit else 0
        if not sit: s.feet(c,ph,0,v)
        X=24+t
        flap=ph%2
        if v=='front' or v=='back':
            for d in(-1,1): c.E(X+d*9.8,31+b+dy,2.3,5.6,s.B,rot=-d*(16+flap*14),name='wing')
        c.E(X,32+b+dy,9.6,9.2 if not sit else 8.6,s.B,p=2.4,name='body')
        if v=='front': c.E(X,33.6+b+dy,7,8.4,WHITE,only=('body',))
        if v=='side': c.E(X+6.6,33.6+b+dy,6.6,8.6,WHITE,only=('body',))
        if v=='back': c.E(X,40+b,2.6,1.6,s.B,name='tail')
        hy=20.5+b+dy
        c.E(X,hy,10,8.8,s.B,p=2.3,name='head')
        fx_=X if v=='front' else X+4
        if v!='back':
            for d in(-1,1): c.E(fx_+d*3.6,hy+.6,4.3,5,WHITE,only=('head',))
            c.E(fx_,hy+4.4,7,4,WHITE,only=('head',))
            ox=0 if v=='front' else 4;y=round(hy)
            l,r=18+ox,28+ox-(2 if ox else 0)
            if closed:
                for q in(l,r): c.D(q-1,y,EYE);c.D(q,y+1,EYE);c.D(q+1,y+1,EYE);c.D(q+2,y,EYE)
            else: eye(c,l,y-1);eye(c,r,y-1,False,3,True)
            cheeks(c,(l-2,) if ox else (l-2,r+2),y+3)
            if ox: c.E(24+ox+.5,y+2.8,2.8,1.6,s.O,name='beak')
            else: c.E(24,y+2.6,2.3,1.6,s.O,name='beak')
        s.scarf(c,28.6+b+dy,v)
        if v=='side': c.E(X-2.4,33.5+b,2.6,5.4,s.B,rot=14+flap*16,line=2,name='wing')
        if sit:
            for d in(-1,1): c.E(24+d*5.6,40,3.3,2,s.O,name='foot')
        return c.img(s.ol)
    def side(s,ph,closed=False): return s.core(ph,'side',closed)
    def front(s,ph,closed=False): return s.core(ph,'front',closed)
    def back(s,ph): return s.core(ph,'back')
    def sit(s,ph,closed=False): return s.core(ph,'front',closed,True)
    def sleep(s,ph):
        c=C();b=.8 if ph else 0
        c.E(8.6,39,3.4,1.6,s.O,rot=-18,name='foot')
        c.E(19,35-b/2,12,7+b/2,s.B,p=2.3,name='body');c.E(20,41,12,4,WHITE,only=('body',))
        c.E(30.5,33.6,9.6,8.2,s.B,p=2.3,name='head')
        for d in(-1,1): c.E(31.5+d*3.6,34.6,4.2,4.4,WHITE,only=('head',))
        c.E(31.5,38,6.6,3.4,WHITE,only=('head',))
        for q in(26,35): c.D(q-1,34,EYE);c.D(q,35,EYE);c.D(q+1,35,EYE);c.D(q+2,34,EYE)
        cheeks(c,(25,36),37);c.E(32,37,2.3,1.5,s.O,name='beak')
        c.E(20.6,36.4,2.1,5,s.R,rot=10,p=3,name='sc')
        c.E(14.4,34.4-b/2,5,2.4,s.B,rot=-14,line=2,name='wing')
        return c.img(s.ol)

class Duck(Penguin):
    B=ramp('fff6a8 ffe066 f2bd3f d0922c 85551f');O=ramp('ffc06a ff9433 e06f22 b5521a 743012');ol='5a3a1c'
    def core(s,ph,v,closed=False,sit=False):
        c=C();b=-1 if ph%2 and not sit else 0;dy=2 if sit else 0;f=ph%2
        if not sit: s.feet(c,ph,0,v)
        X=24
        if v=='side':
            c.P([(11,34+b),(9.4,28.5+b),(17,31+b)],s.B,name='tail');c.E(22,34.5+b,9.4,6,s.B,p=2.2,name='body')
        else: c.E(X,35+b+dy*.6,8.6,6,s.B,name='body')
        if v=='back': c.P([(21,33+b),(27,33+b),(24,38.6+b)],s.B,name='tail')
        if v!='side':
            for d in(-1,1): c.E(X+d*8.4,34.5+b+dy*.6,2,4,s.B,rot=-d*(14+f*24),name='wing')
        else: c.E(19.6,33.5+b,4.8,3.2,s.B,rot=-10-f*14,line=1,name='wing')
        x=X+(3 if v=='side' else 0);hy=24+b+dy
        c.E(x-1,hy-9.6,1.1,2.6,s.B,rot=-24,name='tuft');c.E(x+1.2,hy-9.6,1.1,2.6,s.B,rot=24,name='tuft')
        c.E(x,hy,9,8,s.B,p=2.2,name='head')
        if v!='back':
            ox=6 if v=='side' else 0;y=round(hy);l,r=18+ox,28+ox-(2 if ox else 0)
            if closed:
                for q in(l,r): c.D(q-1,y,EYE);c.D(q,y+1,EYE);c.D(q+1,y+1,EYE);c.D(q+2,y,EYE)
            else: eye(c,l,y-1);eye(c,r,y-1,False,3,True)
            cheeks(c,(l-2,) if ox else (l-2,r+2),y+3)
            c.E(24+ox+(1.5 if ox else 0),y+3,3.4,1.7,s.O,name='beak');c.D(23+ox+(1 if ox else 0),y+2,'ffe0a8')
        if sit:
            for d in(-1,1): c.E(24+d*4.6,40.6,3,1.6,s.O,name='foot')
        return c.img(s.ol)
    def sleep(s,ph):
        c=C();b=.8 if ph else 0
        c.P([(9,37),(6.4,31),(15,33)],s.B,name='tail');c.E(20,36-b/2,11,6+b/2,s.B,p=2.3,name='body')
        c.E(17,35.4-b/2,5.4,3.4,s.B,rot=-8,line=1,name='wing')
        c.E(28,25.8,1.1,2.4,s.B,rot=-24,name='tuft');c.E(30.4,25.8,1.1,2.4,s.B,rot=24,name='tuft')
        c.E(29.5,34,8.6,7.6,s.B,p=2.2,name='head')
        for q in(24,33): c.D(q-1,34,EYE);c.D(q,35,EYE);c.D(q+1,35,EYE);c.D(q+2,34,EYE)
        cheeks(c,(23,34),37);c.E(30,37.4,3.2,1.6,s.O,name='beak')
        return c.img(s.ol)

PETS=[('pet_corgi',Corgi),('pet_rabbit',Rabbit),('pet_red_panda',RedPanda),('pet_capybara',Capy),('pet_penguin',Penguin),('pet_reindeer',Reindeer),('pet_duckling',Duck)]
ORDER=['side0','side1','side2','side3','front0','front1','front2','front3','back0','back1','back2','back3','stand_blink','sit0','sit1','sit_blink','sleep0','sleep1','sleepL0','sleepL1']
MARGIN,SPACING=1,2

def shadow(im):
    """Soft floor shadow under the pet, as wide as its lower half (same look as the players' shadow)."""
    low=im.crop((0,30,W,H)).getbbox();cx=(low[0]+low[2])/2;rx=max(8,(low[2]-low[0])/2*.92)
    k=4;m=Image.new('L',(W*k,H*k));ImageDraw.Draw(m).ellipse([(cx-rx)*k,38.6*k,(cx+rx)*k,43.8*k],fill=62)
    out=Image.new('RGBA',(W,H),(40,28,36,0));out.putalpha(m.resize((W,H),Image.BOX));out.alpha_composite(im);return out
Z5=['#####','...#.','..#..','.#...','#####'];Z3=['####','..#.','.#..','####']
def glyph(im,x,y,rows):
    """A letter z with a light rim, readable on grass and on dark wood."""
    px=im.load();on=[(x+i,y+j) for j,r in enumerate(rows) for i,ch in enumerate(r) if ch=='#']
    for a,b in on:
        for q in((a+1,b),(a-1,b),(a,b+1),(a,b-1)):
            if 0<=q[0]<W and 0<=q[1]<H: px[q]=(255,250,240,255)
    for q in on: px[q]=hx('4a3b6b')+(255,)
def zz(im,ph,left):
    """Two z's drifting up from the head, on its outer side. Never mirrored: a flipped z reads wrong."""
    side=im.crop((0,0,16,H) if left else (32,0,W,H)).getbbox();top=side[1] if side else 26
    y=max(8,top-6)-ph
    glyph(im,8 if left else 36,y,Z3);glyph(im,1 if left else 42,y-6,Z5)
    return im
def frames(cls):
    a=cls();f={}
    for i in range(4): f[f'side{i}']=a.side(i);f[f'front{i}']=a.front(i);f[f'back{i}']=a.back(i)
    f['stand_blink']=a.side(0,True);f['sit0']=a.sit(0);f['sit1']=a.sit(1);f['sit_blink']=a.sit(0,True)
    f={k:shadow(v) for k,v in f.items()}
    for i in range(2):
        z=a.sleep(i);f[f'sleep{i}']=zz(shadow(z),i,False);f[f'sleepL{i}']=zz(shadow(z.transpose(Image.FLIP_LEFT_RIGHT)),i,True)
    return f

HEART=['.##.##.','#######','#######','.#####.','..###..','...#...'];HEART_S=['#.#','###','.#.']
def heart(im,cx,cy,big,alpha):
    rows=HEART if big else HEART_S;x0=round(cx-len(rows[0])/2);y0=round(cy-len(rows)/2);layer=Image.new('RGBA',(W,H));px=layer.load()
    on=[(x0+i,y0+j) for j,r in enumerate(rows) for i,ch in enumerate(r) if ch=='#']
    for a,b in on:
        for q in((a+1,b),(a-1,b),(a,b+1),(a,b-1)):
            if 0<=q[0]<W and 0<=q[1]<H: px[q]=hx('8f2230')+(alpha,)
    for q in on: px[q]=hx('ff5d73' if q[1]<y0+3 else 'e8435c')+(alpha,)
    if big: px[x0+1,y0+1]=hx(WH)+(alpha,);px[x0+2,y0+1]=hx('ffc2cb')+(alpha,)
    im.alpha_composite(layer)
def heart_frames():
    """A pat: one heart pops up, two small ones follow, all rise and fade."""
    out=[]
    for i,(y,al) in enumerate([(36,255),(29,255),(23,255),(18,255),(13,220),(9,130)]):
        im=Image.new('RGBA',(W,H));heart(im,24,y,i>0,al)
        if i>1: heart(im,13,y+9,False,al)
        if i>2: heart(im,35,y+6,False,al)
        out.append(im)
    return out
if __name__=='__main__':
    from draw_homes import S,home
    out=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','public','assets','decor','pets')
    cell=lambda c,r:(MARGIN+c*(W+SPACING),MARGIN+r*(H+SPACING))
    homes=MARGIN+(len(PETS)+1)*(H+SPACING)
    atlas=Image.new('RGBA',(2*MARGIN+len(ORDER)*(W+SPACING)-SPACING,homes+S+MARGIN))
    for r,(kind,cls) in enumerate(PETS):
        f=frames(cls)
        for c,n in enumerate(ORDER): atlas.paste(f[n],cell(c,r))
        house=home(kind);atlas.paste(house,(MARGIN+r*(S+SPACING),homes))
        house.alpha_composite(f['sit0'],((S-W)//2,S-H));house.save(f'{out}/{kind}.png',optimize=True)
    for c,im in enumerate(heart_frames()): atlas.paste(im,cell(c,len(PETS)))
    atlas.save(f'{out}/pets.png',optimize=True)
    print('atlas',atlas.size,{k:Image.open(f'{out}/{k}.png').size for k,_ in PETS})

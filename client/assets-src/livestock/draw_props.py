"""Buildings, feed mill, sacks, troughs, fence, truck, scale, tools and icons of the livestock farm. Same light, ramps and
dark outline as the pets' homes (../pets/draw_homes.py). Only the vegetables come from the game:
client/public/assets/farm/crops/*-item.png. Run by build_livestock.py."""
import math, os, random
from PIL import Image, ImageDraw
import draw_livestock as L
from draw_pets import C, ramp, hx
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','public','assets','')
WOOD=ramp('f0c489 d9a066 b97f4c 8f5c38 5b3626');DARKW=ramp('c98f60 a66b42 835032 5e3826 3b231c')
STRAW=ramp('fdeb9c f3cd58 d2a03a a0742c 66481f');STEEL=ramp('f1f6fa cdd8e2 9fb0c0 6f8296 3c4656');WHITE=ramp('ffffff fbf3e6 dccdbd b09c90 6b5350')
JUTE=ramp('f7dfb0 e3c088 c39a62 957044 5c4029');GRN=ramp('b8e08a 86c05c 5c9a46 3f7238 264a2a');TEAL=ramp('9ad8cf 5fb5ac 418c88 30696c 214449')
REDW=ramp('e8806a cf5745 aa3f38 7f2d30 4b1c24');ROOFB=ramp('9fb0cc 7486a8 566588 3f4a69 272d44');PINKR=ramp('f7b3ae e58c8c c56670 964a5a 5a2b3a')
class P:
    """Small RGBA canvas with the few brushes the homes use."""
    def __init__(s,w,h): s.w,s.h=w,h;s.im=Image.new('RGBA',(w,h));s.d=ImageDraw.Draw(s.im)
    def r(s,x0,y0,x1,y1,c): s.d.rectangle([x0,y0,x1,y1],fill=c+(255,))
    def poly(s,p,c): s.d.polygon(p,fill=c+(255,))
    def dot(s,x,y,c):
        if 0<=x<s.w and 0<=y<s.h: s.im.putpixel((int(x),int(y)),c+(255,))
    def outline(s,c):
        px=s.im.load();on={(x,y) for y in range(s.h) for x in range(s.w) if px[x,y][3]}
        for x,y in on:
            for q in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                if q not in on and 0<=q[0]<s.w and 0<=q[1]<s.h: px[q]=c+(255,)
    def blob(s,fn,ol):
        """Draw with the pets' shaded ellipses / polygons, then paste."""
        L.canvas(s.w,s.h);c=C();fn(c);i=c.img(ol);L.canvas();s.im.alpha_composite(i);return s
    def shadow(s,x0,x1,y,hh=4,a=62):
        n=4;m=Image.new('L',(s.w*n,s.h*n));ImageDraw.Draw(m).ellipse([x0*n,(y-hh)*n,x1*n,(y+hh)*n],fill=a)
        o=Image.new('RGBA',s.im.size,(40,28,36,0));o.putalpha(m.resize(s.im.size,Image.BOX));o.alpha_composite(s.im);s.im=o;s.d=ImageDraw.Draw(o);return s
def crop_icon(name,size):
    i=Image.open(R+f'farm/crops/{name}-item.png').convert('RGBA');i=i.crop(i.getbbox());k=size/max(i.size)
    i=i.resize((max(1,round(i.width*k)),max(1,round(i.height*k))),Image.BOX)
    i.putalpha(i.getchannel('A').point(lambda a:255 if a>110 else 0));return i
FEED={'ga':'corn','vit':'wheat','de':'carrot','cuu':'lettuce','heo':'potato','bo':'sugarcane'}
BAND={'ga':'f7c23c','vit':'d9903a','de':'f0803a','cuu':'7cc24e','heo':'b07a4c','bo':'4aa878'}

def building(w,wall,rise,walls,roof,door,kind='gable',style='planks',over=7,thick=11,trim=None,horiz=False,windows=(),sign=None,inside='straw',ol=None):
    """w: wall width, wall: wall height, rise: gable height, door=(half width, height, arched)."""
    Wd=w+2*over+4;Hd=wall+rise+thick+10;p=P(Wd,Hd);cx=(Wd-1)/2;base=Hd-6;x0=over+2;x1=x0+w-1
    half=w/2+over
    def edge(x):
        t=abs(x-cx)/half
        if kind=='barn': return 3+rise*(t/.56*.42 if t<.56 else .42+(t-.56)/.44*.58)
        return 3+rise*t
    px=p.im.load()
    for x in range(x0,x1+1):
        for y in range(int(edge(x))+3,base+1):
            c=walls[1]
            if horiz:
                if y%8==0: c=walls[2]
                elif y%8==1: c=walls[0]
            else:
                if (x-x0)%9==8: c=walls[2]
                elif (x-x0)%9==0: c=walls[0]
            if x-x0<2: c=walls[0]
            if x1-x<3: c=walls[2]
            if y>base-2: c=walls[3]
            px[x,y]=c+(255,)
    # shade under the eaves
    for x in range(x0,x1+1):
        for y in range(int(edge(x))+thick,int(edge(x))+thick+3):
            if y<base: px[x,y]=walls[3 if y<edge(x)+thick+1.5 else 2]+(255,)
    if trim:
        p.r(x0,base-wall,x0+3,base,trim[1]);p.r(x1-3,base-wall,x1,base,trim[2]);p.r(x0,base-wall-2,x1,base-wall+1,trim[1]);p.r(x0,base-wall+2,x1,base-wall+2,walls[3])
    hw,dh,arch=door;px=p.im.load();dark,mid=hx('3a2430'),hx('4d3038');op=set()
    for y in range(base-dh,base+1):
        for x in range(round(cx-hw),round(cx+hw)+1):
            if arch and y<base-dh+hw*.8 and ((x-cx)/hw)**2+((y-(base-dh+hw*.8))/(hw*.8))**2>1: continue
            op.add((x,y));px[x,y]=(dark if y<base-dh*.36 else mid)+(255,)
    fr=trim or [walls[3]]*5
    for x,y in list(op):
        for a in range(-2,3):
            for b in(-2,-1,0):
                q=(x+a,y+b)
                if q not in op and q[1]<=base: px[q]=(fr[1] if a<=0 or not trim else fr[2])+(255,)
    if inside=='straw':
        rnd=random.Random(w)
        for x in range(round(cx-hw),round(cx+hw)+1):
            top=base-5-rnd.randrange(3)-(4 if abs(x-cx)<hw*.5 else 0)
            for y in range(top,base+1): px[x,y]=STRAW[(x*5+y*3)%7//3 if (x+y)%3 else 2]+(255,)
    for wx,wy,ww,wh in windows:
        a,b=round(cx+wx-ww/2),base-wy-wh
        p.r(a-2,b-2,a+ww+1,b+wh+1,fr[1] if trim else walls[3]);p.r(a,b,a+ww-1,b+wh-1,hx('4a3a52'));p.r(a,b,a+ww-1,b+1,hx('6b5a78'))
        p.r(a+ww//2-1,b,a+ww//2,b+wh-1,fr[2] if trim else walls[2]);p.r(a,b+wh//2,a+ww-1,b+wh//2,fr[2] if trim else walls[2])
    px=p.im.load()
    for x in range(1,Wd-1):
        t=edge(x)
        if t>base-6: continue
        left=x<cx
        for i in range(thick):
            y=round(t)+i
            c=roof[0] if i<2 and left else roof[1] if left or i<2 else roof[2]
            if style=='planks' and int(abs(x-cx))%9==8: c=roof[2] if left else roof[3]
            if style=='tiles': 
                if i%5==4: c=roof[2] if left else roof[3]
                elif (x+(i//5)*4)%8==0: c=roof[2] if left else roof[3]
            if style=='straw': c=roof[(x*3+i*2)%5//2+(0 if left else 1)]
            if i>=thick-2: c=roof[3]
            if 0<=y<Hd: px[x,y]=c+(255,)
        if style=='straw' and x%3!=1: px[x,round(t)+thick]=roof[2 if x%2 else 3]+(255,)
        if trim and style!='straw':
            for i in(thick-2,thick-1): px[x,round(t)+i]=trim[1 if left else 2]+(255,)
    p.outline(ol or walls[4]);p.base=base;p.cx=cx;p.edge=edge
    if sign: sign(p)
    p.shadow(1,Wd-1,base+1,4.6);return p
def plaque(p,x,y,icon):
    w,h=icon.width+6,icon.height+6;x0,y0=round(x-w/2),round(y-h/2)
    p.d.rounded_rectangle([x0,y0,x0+w-1,y0+h-1],3,fill=WOOD[1]+(255,),outline=WOOD[4]+(255,));p.d.line([(x0+2,y0+1),(x0+w-3,y0+1)],fill=WOOD[0]+(255,))
    p.im.alpha_composite(icon,(x0+3,y0+3))
def small(name):
    rows,cols={
     'egg':(['...##...','..#oo#..','.#ooow#.','.#oooo#.','#oooooo#','#oooooo#','.#oooo#.','..####..'],{'#':'8a6a58','o':'fff3e2','w':'ffffff'}),
     'milk':(['.####.','.#bb#.','.#ww#.','#wwww#','#wbbw#','#wbbw#','#wwww#','.####.'],{'#':'4a5570','w':'ffffff','b':'6fb8e8'}),
     'wool':(['..###..','.#www#.','#wwgww#','#wgwgw#','#wwgww#','.#www#.','..###..'],{'#':'8a6f66','w':'fff8ec','g':'d8c0ac'}),
     'snout':(['..#####..','.#ppppp#.','#ppdpdpp#','#ppdpdpp#','.#ppppp#.','..#####..'],{'#':'81404f','p':'f49aa4','d':'8e3b52'}),
     'feed':(['.#...#.','..###..','.#jjj#.','#jjgjj#','#jgggj#','#jjgjj#','.#####.'],{'#':'5c4029','j':'e9c98f','g':'5c9a46'}),
    }[name]
    im=Image.new('RGBA',(len(rows[0]),len(rows)))
    for y,r in enumerate(rows):
        for x,c in enumerate(r):
            if c!='.': im.putpixel((x,y),hx(cols[c])+(255,))
    return im
def coop():
    p=building(84,42,34,ramp('fff0cf f3d9a6 d8b378 a88050 6a4a2e'),STRAW,(12,27,True),style='straw',windows=((-30,14,12,11),(30,14,12,11)),sign=lambda p:plaque(p,p.cx,27,small('egg')))
    d=p.d;b=p.base   # nest shelf under the windows
    for x in(-30,30):
        a=round(p.cx+x);p.r(a-9,b-11,a+8,b-7,WOOD[2]);p.r(a-9,b-11,a+8,b-11,WOOD[0]);p.r(a-9,b-7,a+8,b-7,WOOD[4])
        for i in range(-8,8): p.dot(a+i,b-12-(i%3==0),STRAW[i%3])
    return p
def barn():
    p=building(118,62,58,REDW,ROOFB,(25,42,False),kind='barn',thick=12,over=8,trim=WHITE,horiz=True)
    b,c=p.base,round(p.cx)   # hay loft + open doors with a white X
    p.r(c-13,b-94,c+13,b-72,WHITE[1]);p.r(c-11,b-92,c+11,b-72,hx('3a2430'))
    for x in range(-11,12):
        t=7+int(3*math.cos(x/7));
        for y in range(b-72-t,b-71): p.dot(c+x,y,STRAW[(x*5+y*3)%3])
    p.r(c-13,b-72,c+13,b-71,WHITE[2])
    for s in(-1,1):
        x0=c+s*27+(0 if s>0 else -17);p.r(x0,b-42,x0+17,b,WHITE[1 if s<0 else 2]);p.r(x0+2,b-40,x0+15,b-2,REDW[1]);
        p.d.line([(x0+2,b-40),(x0+15,b-2)],fill=WHITE[1]+(255,),width=2);p.d.line([(x0+15,b-40),(x0+2,b-2)],fill=WHITE[2]+(255,),width=2)
        p.d.rectangle([x0-1,b-43,x0+18,b],outline=REDW[4]+(255,))
    plaque(p,c,30,small('milk'));return p
def fold():
    return building(98,46,40,ramp('fdf4e4 ecdcc4 cdb698 9d8468 5e4a3e'),TEAL,(19,33,True),style='tiles',windows=((-36,18,13,13),(36,18,13,13)),sign=lambda p:plaque(p,p.cx,30,small('wool')))
def sty():
    p=building(104,36,30,WOOD,PINKR,(22,25,True),style='tiles',windows=((-39,12,12,11),(39,12,12,11)),sign=lambda p:plaque(p,p.cx,25,small('snout')));return p

def sack(kind,open_=False,shade=True):
    p=P(34,40)
    def f(c):
        c.E(17,25,11.6,11.4,JUTE,p=2.9,name='b')
        if open_: c.E(17,12.4,9.4,3.6,JUTE,name='t');c.E(17,12.2,7.4,2.2,ramp('f6dc90 e6bd58 c0923a 8a6428 5c4029'),line=2,name='g')
        else: c.E(17,12,5,2.4,ramp('d86a5a b84a44 943a3a 702b30 4a1c22'),name='tie');c.P([(10,4),(24,4),(20,11.6),(14,11.6)],JUTE,name='n')
    p.blob(f,'4e3524')
    r=[hx(BAND[kind])]+[tuple(int(v*k) for v in hx(BAND[kind])) for k in(.8,)]
    px=p.im.load()
    for y in range(31,35):
        for x in range(34):
            if px[x,y][3] and px[x,y][:3]!=hx('4e3524'): px[x,y]=(r[0] if y<34 else r[1])+(255,)
    p.d.ellipse([9,16,25,31],fill=hx('fff6e2')+(255,),outline=r[1]+(255,));i=crop_icon(FEED[kind],13);p.im.alpha_composite(i,(17-i.width//2,24-i.height//2))
    return p.shadow(4,30,36.4,2.8) if shade else p
def trough(full):
    p=P(56,24)
    p.poly([(3,8),(52,8),(48,20),(7,20)],WOOD[1]);p.r(3,8,52,10,WOOD[0]);p.poly([(5,15),(50,15),(48,20),(7,20)],WOOD[2]);p.r(5,14,50,14,WOOD[3])
    p.r(6,9,49,11,hx('5b3626'))
    if full:
        for x in range(6,50):
            t=9-round(3.4*math.sin((x-5)/45*math.pi)+(x*7%3)*.5)
            for y in range(t,12): p.dot(x,y,hx(('f8dd8c','e8bd58','c9973e')[(x*3+y*5)%3]))
    else:
        for x in range(8,48):
            if x%5<3: p.dot(x,11,hx('d8ab50'))
    for x in(9,44): p.r(x,19,x+3,22,WOOD[3])
    p.outline(WOOD[4]);return p.shadow(3,53,21.6,2.4)
def water():
    p=P(50,24);p.poly([(3,7),(46,7),(43,20),(6,20)],STEEL[1]);p.r(3,7,46,8,STEEL[0]);p.poly([(4,15),(45,15),(43,20),(6,20)],STEEL[2])
    p.d.ellipse([5,5,44,12],fill=hx('5fb6e2')+(255,),outline=STEEL[3]+(255,));p.d.line([(12,7),(24,7)],fill=hx('c8ecfa')+(255,));p.d.line([(28,9),(35,9)],fill=hx('a5dcf4')+(255,))
    p.outline(STEEL[4]);return p.shadow(3,47,20.6,2.4)
def hay():
    p=P(56,44)
    def f(c):
        c.E(28,30,23,10.6,STRAW,p=2.8,name='a');c.E(27,18,16,10,STRAW,p=2.6,name='b');c.E(28,9,8,5.6,STRAW,name='c')
    p.blob(f,'66481f');rnd=random.Random(4);px=p.im.load()
    for _ in range(150):
        x,y=rnd.randrange(4,52),rnd.randrange(5,40)
        if px[x,y][3] and px[x-1,y][3] and px[x+1,y][3] and px[x,y][:3]!=hx('66481f'):
            c=STRAW[rnd.choice((0,2,2,3))];p.dot(x,y,c);p.dot(x+rnd.choice((-1,1)),y+1,c)
    return p.shadow(4,52,40,3.2)
def bale():
    p=P(40,28);p.r(3,8,36,23,STRAW[1]);p.poly([(3,8),(8,3),(38,3),(36,8)],STRAW[0]);
    for y in range(9,24,3):
        for x in range(4,36,5): p.r(x+y%4,y,x+2+y%4,y,STRAW[2])
    for x in(11,27): p.r(x,8,x+1,23,hx('b0564a'));p.d.line([(x,8),(x+4,3)],fill=hx('d8776a')+(255,))
    p.outline(STRAW[4]);return p.shadow(2,38,24,2.6)
def fence_h(n):
    """n sections of 32 px, posts at both ends."""
    p=P(32*n+8,28)
    for y,h in((9,4),(17,4)): p.r(3,y,32*n+4,y+h-1,WOOD[1]);p.r(3,y,32*n+4,y,WOOD[0]);p.r(3,y+h-1,32*n+4,y+h-1,WOOD[2])
    p.outline(WOOD[4])
    for i in range(n+1): post(p,32*i)
    return p
def post(p,x):
    q=P(8,28);q.r(1,3,6,25,WOOD[1]);q.r(2,2,5,2,WOOD[0]);q.r(1,3,2,25,WOOD[0]);q.r(5,3,6,25,WOOD[2]);q.r(1,24,6,25,WOOD[3]);q.outline(WOOD[4]);p.im.alpha_composite(q.im,(x,0))
def fence_v(n,step=32):
    p=P(8,step*n+28);p.r(2,8,3,step*n+8,WOOD[1]);p.r(4,8,5,step*n+8,WOOD[2]);p.outline(WOOD[4])
    for i in range(n+1):
        q=P(8,28);post(q,0);p.im.alpha_composite(q.im,(0,step*i))
    return p
def gate(open_=False):
    p=P(50,32)
    if open_:
        for x in(8,38): p.r(x,6,x+3,28,WHITE[1]);p.r(x+3,6,x+3,28,WHITE[2])
        for y in(9,17,24): p.r(8,y,11,y+1,WHITE[3]);p.r(38,y,41,y+1,WHITE[3])
        p.outline(WOOD[4])
    else:
        for y in(9,16,23): p.r(8,y,41,y+2,WHITE[1]);p.r(8,y+2,41,y+2,WHITE[2])
        p.d.line([(9,24),(40,10)],fill=WHITE[2]+(255,),width=2)
        for x in(8,24,39): p.r(x,7,x+2,26,WHITE[1]);p.r(x+2,7,x+2,26,WHITE[2])
        p.outline(WOOD[4])
    for x in(0,42):
        q=P(8,32);q.r(1,3,6,29,WOOD[1]);q.r(1,3,2,29,WOOD[0]);q.r(5,3,6,29,WOOD[2]);q.r(2,2,5,2,WOOD[0]);q.outline(WOOD[4]);p.im.alpha_composite(q.im,(x,0))
    return p
def pond(w=132,h=66):
    p=P(w,h);n=4
    def ring(k,c):
        m=Image.new('L',(w*n,h*n));d=ImageDraw.Draw(m)
        for (x,y,a,b) in((.36,.5,.33,.42),(.64,.52,.33,.4),(.5,.46,.36,.42)): d.ellipse([(x*w-a*w+k)*n,(y*h-b*h+k*.7)*n,(x*w+a*w-k)*n,(y*h+b*h-k*.7)*n],fill=255)
        p.im.paste(c+(255,),(0,0),m.resize((w,h),Image.BOX).point(lambda v:255 if v>127 else 0))
    for k,c in((0,'4f7a34'),(2,'c9a26a'),(4,'9c7a4e'),(6,'3f8fc0'),(8,'5cb0dc'),(17,'74c4ea')): ring(k,hx(c))
    for x,y,l in((34,26,12),(70,20,16),(86,40,12),(48,46,10)): p.d.line([(x,y),(x+l,y)],fill=hx('d4f1fb')+(255,));p.d.line([(x+3,y+2),(x+l-3,y+2)],fill=hx('a4dcf2')+(255,))
    for x,y in((24,38),(98,24)): p.d.ellipse([x,y,x+11,y+6],fill=GRN[1]+(255,),outline=GRN[3]+(255,));p.dot(x+6,y+3,GRN[2]);p.r(x+4,y+1,x+6,y+2,hx('ffc2d4'))
    for x,y in((13,20),(16,22),(118,44),(121,42)):
        p.d.line([(x,y),(x,y-12)],fill=GRN[3]+(255,));p.r(x-1,y-14,x,y-10,hx('8a5a34'))
    return p
def mud(w=110,h=44):
    p=P(w,h)
    for k,c in((0,'8a6238'),(2,'a5784a'),(5,'8f6440'),(12,'9c7049')):
        p.d.ellipse([k,k*.6,w*.72-k,h-1-k*.6],fill=hx(c)+(255,));p.d.ellipse([w*.3+k,2+k*.6,w-1-k,h-3-k*.6],fill=hx(c)+(255,))
    for x,y,l in((26,14,10),(60,24,14),(44,33,8)): p.d.line([(x,y),(x+l,y)],fill=hx('c39a6c')+(255,))
    return p

def mill(ph=None):
    """Feed mill without its crop. ph None = resting, 0..3 = running (wheel turns, body shakes on odd phases, steam).
    The heap in the hopper, the picture in the window and the sack are frames of their own: see mill_heap, SPOTS in
    build_livestock.py."""
    run=ph is not None;p=P(92,96);sh=(ph%2) if run else 0;y=sh+8
    # legs + body
    for x in(16,54): p.r(x,80,x+4,88,DARKW[1]);p.r(x+4,80,x+4,88,DARKW[3])
    p.r(12,44+y,62,82,TEAL[1]);p.r(12,44+y,62,46+y,TEAL[0]);p.r(12,44+y,14,82,TEAL[0]);p.r(58,46+y,62,82,TEAL[2]);p.r(12,79,62,82,TEAL[3])
    for q in((16,49),(57,49),(16,66),(57,66)): p.dot(q[0],q[1]+y,WHITE[1]);p.dot(q[0]+1,q[1]+1+y,TEAL[3])
    # hopper
    p.poly([(15,20+y),(59,20+y),(46,44+y),(28,44+y)],STEEL[1]);p.poly([(48,20+y),(59,20+y),(46,44+y),(41,44+y)],STEEL[2]);p.r(13,17+y,61,20+y,STEEL[0]);p.r(13,20+y,61,21+y,STEEL[3])
    # chute
    p.poly([(60,48+y),(78,54+y),(78,60+y),(60,58+y)],STEEL[2]);p.r(60,48+y,61,58+y,STEEL[3])
    p.outline(hx('24343c'))
    # window with the crop's colour + wheel
    p.d.rounded_rectangle([18,51+y,34,66+y],3,fill=hx('fff6e2')+(255,),outline=TEAL[4]+(255,))
    i=Image.new('RGBA',(1,1)) if run else small('feed');p.im.alpha_composite(i,(26-i.width//2,59+y-i.height//2))
    cx,cy=48,58+y;a0=(ph or 0)*math.pi/8
    p.d.ellipse([cx-11,cy-11,cx+11,cy+11],fill=DARKW[1]+(255,),outline=DARKW[4]+(255,));p.d.ellipse([cx-8,cy-8,cx+8,cy+8],fill=WOOD[1]+(255,),outline=DARKW[3]+(255,))
    for k in range(4):
        a=a0+k*math.pi/4;p.d.line([(cx+7*math.cos(a),cy+7*math.sin(a)),(cx-7*math.cos(a),cy-7*math.sin(a))],fill=DARKW[3]+(255,))
    p.d.ellipse([cx-3,cy-3,cx+3,cy+3],fill=L.GOLD[1]+(255,),outline=DARKW[4]+(255,))
    if run:
        for k,(x,yy) in enumerate(((9,40),(5,32),(10,25))):
            r=2+((k+ph)%3);p.d.ellipse([x-r,yy-r-ph,x+r,yy+r-ph],fill=(255,255,255,190-40*((k+ph)%3)))
    # status lamp
    p.d.ellipse([54,48+y,57,51+y],fill=hx('8df06a' if run else 'd8776a')+(255,))
    return p.shadow(8,86,89,4)
def mill_heap(kind,shake):
    """Vegetables in the hopper, drawn over the mill at (0, shake); the two frames jiggle against each other."""
    rnd=random.Random(3);n=crop_icon(FEED[kind],17);lay=Image.new('RGBA',(92,96))
    for x,yy in((16,6),(28,2),(41,5),(22,9),(35,8),(45,9)): lay.alpha_composite(n,(x,yy+8+(x+shake)%2))
    lay.paste((0,0,0,0),(0,25,92,96));return lay
def crumbs(ph):
    """Feed falling from the chute into the open sack."""
    p=P(92,96)
    for k in range(5): p.dot(74+k%3,68+(k*3+ph*2)%5,hx(('f8dd8c','e0b24e')[k%2]))
    return p.im
def steps():
    p=P(34,28)
    p.r(12,4,30,25,DARKW[1]);p.r(3,14,13,25,DARKW[1]);p.r(11,3,31,6,WOOD[1]);p.r(11,3,31,3,WOOD[0]);p.r(2,14,12,17,WOOD[1]);p.r(2,14,12,14,WOOD[0]);p.r(12,7,30,8,DARKW[3]);p.r(3,18,12,19,DARKW[3])
    p.outline(DARKW[4]);return p.shadow(1,33,25.6,2.2)
def truck(ph=0):
    """Small farm pickup driving left. The animal is drawn first, behind it (TRUCK_LOAD in build_livestock.py)."""
    p=P(120,76);y=-(ph%2)
    c=ramp('fff4e0 ffe0b0 f0be7c c08c50 6a4628');m=ramp('b6ecd6 7ed2b6 55ab94 3c7f73 254f4c')
    q=P(120,76);d=q.d
    q.r(50,40,113,58,m[1]);q.r(50,40,113,41,m[0]);q.r(50,54,113,58,m[2])                      # bed
    d.rounded_rectangle([14,22,52,58],7,fill=m[1]+(255,));d.rounded_rectangle([5,40,40,58],6,fill=m[1]+(255,));q.r(8,41,36,42,m[0]);q.r(6,54,50,58,m[2])
    q.outline(m[4]);d.rounded_rectangle([19,26,33,39],3,fill=hx('bfe9f7')+(255,),outline=m[4]+(255,));d.rounded_rectangle([36,26,48,39],3,fill=hx('bfe9f7')+(255,),outline=m[4]+(255,));d.line([(22,36),(29,28)],fill=(255,255,255,255));d.line([(39,36),(44,29)],fill=(255,255,255,255))
    d.line([(35,40),(35,57)],fill=m[3]+(255,));q.r(43,45,47,46,WHITE[0]);d.ellipse([4,44,10,50],fill=hx('fff0a0')+(255,),outline=m[4]+(255,));q.r(2,54,14,57,STEEL[1])
    for x in(54,68,82,96,109): q.r(x,24,x+3,42,WOOD[1]);q.r(x+3,24,x+3,42,WOOD[2])
    for yy in(27,34): q.r(53,yy,113,yy+3,WOOD[1]);q.r(53,yy,113,yy,WOOD[0]);q.r(53,yy+3,113,yy+3,WOOD[3])
    ic=small('feed');q.im.alpha_composite(ic,(78,46))
    p.im.alpha_composite(q.im,(0,y))
    for x in(24,92):
        p.d.ellipse([x-10,49,x+10,69],fill=hx('3a2e38')+(255,),outline=hx('221a22')+(255,));p.d.ellipse([x-5,54,x+5,64],fill=STEEL[1]+(255,),outline=STEEL[3]+(255,))
        a=ph*.8;p.d.line([(x-3*math.cos(a),59-3*math.sin(a)),(x+3*math.cos(a),59+3*math.sin(a))],fill=STEEL[3]+(255,))
    return p.shadow(6,114,69,4)
def scale_():
    """Animal scale: platform with a dial post behind it."""
    p=P(84,62);p.r(6,46,72,53,STEEL[1]);p.r(6,46,72,47,STEEL[0]);p.r(6,52,72,53,STEEL[3]);
    for x in range(12,70,6): p.r(x,49,x+2,49,STEEL[2])
    p.r(68,18,72,48,STEEL[2]);p.r(68,18,69,48,STEEL[0]);p.r(9,53,14,56,STEEL[3]);p.r(64,53,69,56,STEEL[3])
    p.outline(STEEL[4]);p.d.ellipse([59,2,81,24],fill=REDW[1]+(255,),outline=REDW[4]+(255,));p.d.ellipse([62,5,78,21],fill=hx('fffaf0')+(255,),outline=REDW[3]+(255,))
    for a in range(0,360,45): p.dot(70+6*math.cos(math.radians(a)),13+6*math.sin(math.radians(a)),hx('6b5350'))
    p.d.line([(70,13),(74,9)],fill=REDW[2]+(255,));p.dot(70,13,REDW[4]);return p.shadow(5,76,55.6,3)

# ---- tools (separate layers put in the worker's hand); each returns (image, grip x, grip y)
def basket(eggs=3,kind='ga'):
    p=P(26,24);p.d.arc([4,1,21,20],180,360,fill=DARKW[2]+(255,),width=2);p.poly([(3,11),(22,11),(19,21),(6,21)],WOOD[1])
    for y in range(12,21):
        for x in range(4,22):
            if p.im.getpixel((x,y))[3] and (x//2+y)%2: p.dot(x,y,WOOD[2])
    p.r(3,11,22,12,WOOD[0]);p.outline(WOOD[4])
    def e(c):
        for i in range(eggs): c.E(8.4+i*4.4,9.6-(i==1)*1.4,2.7,3.2,L.EGG if kind=='ga' else L.DEGG,name='e')
    if eggs:
        q=P(26,24).blob(e,'8a6a58' if kind=='ga' else '527572').im;q.paste((0,0,0,0),(0,11,26,24));p.im.alpha_composite(q)
    return p.im,12,2
def bucket(milk=True):
    p=P(20,20);p.d.arc([3,0,16,14],180,360,fill=STEEL[3]+(255,));p.poly([(2,7),(17,7),(15,18),(4,18)],STEEL[1]);p.poly([(12,7),(17,7),(15,18),(12,18)],STEEL[2]);p.r(2,7,17,8,STEEL[0]);p.r(3,13,16,13,STEEL[3])
    p.outline(STEEL[4]);
    if milk: p.d.ellipse([3,5,16,9],fill=(255,255,255,255),outline=STEEL[3]+(255,))
    return p.im,10,1
def stool():
    p=P(22,16)
    for x in(4,15): p.r(x,6,x+2,10,WOOD[2])
    p.r(1,3,20,6,WOOD[1]);p.r(1,3,20,3,WOOD[0]);p.outline(WOOD[4]);return p.im,11,3
def shears(open_):
    p=P(24,16);k=3 if open_ else 0
    p.poly([(1,7-k),(13,6),(13,8)],STEEL[1]);p.poly([(1,9+k),(13,8),(13,10)],STEEL[2]);p.d.ellipse([12,2-k//2,20,8-k//2],outline=REDW[1]+(255,),width=2);p.d.ellipse([12,8+k//2,20,14+k//2],outline=REDW[1]+(255,),width=2)
    p.outline(hx('3c2630'));return p.im,16,8
def broom(tilt=0):
    p=P(44,44);a=math.radians(56+tilt);x0,y0=30,4;L_=30;x1,y1=x0-L_*math.cos(a),y0+L_*math.sin(a)
    p.d.line([(x0,y0),(x1,y1)],fill=WOOD[2]+(255,),width=3);p.d.line([(x0,y0),(x1,y1)],fill=WOOD[1]+(255,),width=1)
    u=(-math.cos(a),math.sin(a));v=(u[1],-u[0])
    pt=lambda s,t:(x1+u[0]*s+v[0]*t,y1+u[1]*s+v[1]*t)
    p.poly([pt(-2,-3),pt(-2,3),pt(11,7),pt(11,-7)],STRAW[1]);
    for t in(-4,-1,2,5): p.d.line([pt(1,t*.6),pt(10,t)],fill=STRAW[2]+(255,))
    p.d.line([pt(0,-3),pt(0,3)],fill=REDW[1]+(255,),width=2);p.outline(hx('5b3626'));return p.im,int((x0*2+x1)/3),int((y0*2+y1)/3)
def shovel(load=True):
    p=P(40,34);p.d.line([(34,4),(14,22)],fill=WOOD[2]+(255,),width=3);p.d.line([(34,3),(14,21)],fill=WOOD[0]+(255,),width=1)
    p.poly([(16,18),(19,23),(9,31),(3,29),(4,22)],STEEL[1]);p.poly([(16,18),(17,21),(6,29),(3,29),(4,22)],STEEL[0]);p.outline(STEEL[4])
    if load:
        p.d.ellipse([2,18,15,26],fill=hx('e8bd58')+(255,),outline=hx('7a5424')+(255,));p.r(5,20,9,21,hx('f8dd8c'))
    return p.im,25,12
def crate(kind):
    p=P(32,28);i=crop_icon(FEED[kind],14)
    for x,y in((2,2),(10,0),(18,2),(6,4),(14,4)): p.im.alpha_composite(i,(x,y))
    q=P(32,28);q.r(2,12,29,24,WOOD[1])
    for y in(12,17,22): q.r(2,y,29,y,WOOD[0]);q.r(2,min(24,y+3),29,min(24,y+3),WOOD[3])
    q.r(2,12,4,24,WOOD[2]);q.r(27,12,29,24,WOOD[2]);q.outline(WOOD[4]);p.im.alpha_composite(q.im);return p.im,16,20

# ---- icons 32x32
def icon(name):
    p=P(32,32)
    def egg(r,o): p.blob(lambda c:(c.E(16,17.4,8.6,10.4,r,name='e')),o);p.d.ellipse([11,10,14,14],fill=(255,255,255,255))
    if name=='trung ga': egg(L.EGG,'8a6a58')
    elif name=='trung vit':
        egg(L.DEGG,'527572')
        for x,y in((18,12),(20,18),(14,21),(17,24)): p.dot(x,y,hx('80aaa8'));p.dot(x+1,y,hx('80aaa8'))
    elif name in('sua bo','sua de'):
        c=hx('4fa3dc' if name=='sua bo' else 'e08a4a');p.d.rounded_rectangle([9,10,23,28],3,fill=(255,255,255,255));p.r(12,5,20,10,hx('ffffff'));p.r(11,3,21,6,c);p.r(20,12,22,26,hx('dfe6f0'));p.r(9,16,23,23,c);p.outline(hx('4a5570'))
        i=Image.new('RGBA',(6,5));[i.putpixel(q,(255,255,255,255)) for q in((1,0),(2,0),(4,1),(0,2),(1,2),(3,3),(4,3))];p.im.alpha_composite(i,(13,17))
    elif name=='len':
        def f(c):
            for a in range(8): c.E(16+7*math.cos(a*.785),17+6*math.sin(a*.785),4.8,4.6,L.Sheep.wool,line=0,name='w')
            c.E(15.4,16,7.6,6.6,L.Sheep.wool,line=0,name='w')
        p.blob(f,'7a5c52')
        for x,y in((10,14),(17,11),(14,19),(20,18)): [p.dot(x+i,y+j,hx('cfae98')) for i,j in((0,0),(1,1),(2,1),(3,0))]
    elif name=='truffle':
        p.blob(lambda c:(c.E(12,19,7,6.4,DARKW,name='a'),c.E(20,17,7.4,7.4,DARKW,line=1,name='b'),c.E(15,12.4,5.4,4.6,DARKW,line=1,name='d')),'2c1a18')
        for x,y in((9,18),(12,21),(19,14),(23,18),(18,20),(14,11)): p.dot(x,y,hx('e0b488'));p.dot(x+1,y,hx('3b231c'))
    elif name.startswith('thit'):   # wrapped parcel with string and a coloured tag
        col=hx({'thit':'d8776a','thit ga':'f7c23c','thit vit':'3f9c66','thit bo':'6d4640','thit cuu':'8fb4dc','thit de':'c97642','thit heo':'f49aa4'}[name])
        p.d.rounded_rectangle([4,10,27,26],3,fill=JUTE[1]+(255,));p.r(5,11,26,12,JUTE[0]);p.r(5,23,26,26,JUTE[2]);p.r(15,10,16,26,WHITE[1]);p.r(4,17,27,18,WHITE[1]);p.outline(JUTE[4])
        p.d.ellipse([10,6,15,11],outline=WHITE[2]+(255,));p.d.ellipse([16,6,21,11],outline=WHITE[2]+(255,));p.d.rounded_rectangle([17,19,26,25],1,fill=col+(255,),outline=JUTE[4]+(255,))
    elif name=='cam': i=sack('ga').im.crop((2,2,33,34));p.im.alpha_composite(i,(0,0))
    elif name=='can': p.im.alpha_composite(scale_().im.resize((42,31),Image.BOX).crop((9,0,41,31)))
    return p.im

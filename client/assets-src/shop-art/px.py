"""Small pixel-art canvas and the palette shared by the scripts in this folder."""
from PIL import Image,ImageDraw
import random,math
def h(c): c=c.lstrip('#'); return tuple(int(c[i:i+2],16) for i in(0,2,4))+(255,)
OUT=h('3a2420')
def ramp(s): return [h(x) for x in s.split()]
WOOD=ramp('5a3626 774a31 966141 b27d52 cc9a6a e2ba87 f0d3a5')
CREAM=ramp('b8956f d8bb93 ecd7b2 f8ead0 fffaee')
STEEL=ramp('3e4654 5b6675 808d9b a6b3be cad4db eef3f5')
RED=ramp('7c2a2a a83c36 cc5847 e47c63 f3a78c')
GREEN=ramp('24503f 33704f 4b9160 74b274 a8d18b')
TEAL=ramp('1f5a5a 2c7d78 43a096 74c3b4 b5e2d3')
GOLD=ramp('8a5a1e b97f2a dba63e f2cb65 fbe9a6')
TERRA=ramp('7a3a2a 9c4f38 bd6a4c d68a68 e8ae8b')
GLASS=ramp('6f9fb3 a7cfdc d3ebf0 f4fcfd')
BLUE=ramp('35548a 4f7fbd 7fabdc b4d3ef e6f2fb')
class C:
    def __init__(s,w,h_): s.im=Image.new('RGBA',(w,h_),(0,0,0,0)); s.d=ImageDraw.Draw(s.im); s.w=w;s.h=h_
    def r(s,x,y,w,h_,c):
        if w>0 and h_>0: s.d.rectangle((x,y,x+w-1,y+h_-1),fill=c)
        return s
    def e(s,x,y,w,h_,c): s.d.ellipse((x,y,x+w-1,y+h_-1),fill=c); return s
    def p(s,pts,c): s.d.polygon(pts,fill=c); return s
    def l(s,pts,c,w=1): s.d.line(pts,fill=c,width=w); return s
    def x(s,c,*pts):
        for a in pts: s.im.putpixel(a,c) if 0<=a[0]<s.w and 0<=a[1]<s.h else None
        return s
    def rr(s,x,y,w,h_,c,k=1):
        for i in range(h_):
            t=max(0,k-min(i,h_-1-i)); s.r(x+t,y+i,w-2*t,1,c)
        return s
    def put(s,o,x,y): s.im.alpha_composite(o.im if isinstance(o,C) else o,(x,y)); return s
    def flip(s): s.im=s.im.transpose(Image.FLIP_LEFT_RIGHT); s.d=ImageDraw.Draw(s.im); return s
def outline(c,col=OUT):
    """1px outline drawn just outside the opaque pixels."""
    a=c.im.getchannel('A').load(); o=C(c.w,c.h); o.im.paste(c.im); q=o.im.load()
    for y in range(c.h):
        for x in range(c.w):
            if a[x,y]==0 and any(0<=x+i<c.w and 0<=y+j<c.h and a[x+i,y+j]>128 for i,j in((1,0),(-1,0),(0,1),(0,-1))): q[x,y]=col
    return o
def shadow(w,h_,a=70):
    c=C(w,h_); c.e(0,0,w,h_,(50,30,30,a)); return c
def obj(w,h_,fn,col=OUT):
    c=C(w+2,h_+2); i=C(w,h_); fn(i); c.put(i,1,1); return outline(c,col)
def mix(a,b,t): return tuple(round(a[i]*(1-t)+b[i]*t) for i in range(3))+(255,)

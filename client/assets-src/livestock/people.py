"""Composes one dressed person from the fashion sheets, for the preview only (rules: the fashion CONTRACT.md, part 3).
The sheets are looked for in client/public/assets/fashion/, or in $FASHION_DIR while they live on another branch."""
import json, os
from functools import lru_cache
from PIL import Image
F=os.path.join(os.environ.get('FASHION_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','public','assets','fashion'),'')
M=json.load(open(F+'manifest.json')) if os.path.exists(F+'manifest.json') else None
ORDER='than toc ao quan bo giay mu kinh co lung duoi'.split()
rgb=lambda s:tuple(int(s[i:i+2],16) for i in(1,3,5))
@lru_cache(None)
def sheet(path): return Image.open(F+path+'.png').convert('RGBA'),json.load(open(F+path+'.json'))['frames']
@lru_cache(None)
def person(pose,build,skin,hair,eye,items,mirror=False):
    """items = tuple of ids. Returns (image, (ox, oy), hand or None): origin = between the feet."""
    P=M['poses'][pose];im=Image.new('RGBA',(P['w'],P['h']));parts=[]
    flat=any(M['items'][i].get('flatHair') for i in items)
    for i in ('than',)+items:
        it=M['items'][i];f=(it.get('flat') if flat and it['slot']=='toc' else None) or it['files'];sh,fr=sheet(f[build])
        for n,q in enumerate(fr.get(pose,[])): parts.append((q[0],ORDER.index(it['slot']),n,sh,q))
    for z,_,_,sh,q in sorted(parts,key=lambda t:t[:3]):
        _,sx,sy,w,h,dx,dy=q;im.alpha_composite(sh.crop((sx,sy,sx+w,sy+h)),(P['ox']+dx,P['oy']+dy))
    c=M['colors'];table={}
    for k,v in(('skin',skin),('hair',hair),('eye',eye)):
        for a,b in zip(c['placeholders'][k],c['tables'][k][v]): table[rgb(a)]=rgb(b)
    im.putdata([(table.get(p[:3],p[:3])+(p[3],)) if p[3] else (0,0,0,0) for p in im.getdata()])
    ox=P['ox'];hand=P.get('hand')
    if mirror:
        im=im.transpose(Image.FLIP_LEFT_RIGHT);ox=P['w']-ox
        if hand: hand=[-hand[0],hand[1]]
    return im,(ox,P['oy']),hand
def put(canvas,p,x,y):
    im,(ox,oy),_=p;over(canvas,im,x-ox,y-oy)
def over(c,im,x,y):
    x,y=int(round(x)),int(round(y));l,t=max(0,-x),max(0,-y)
    if l>=im.width or t>=im.height or x>=c.width or y>=c.height: return
    c.alpha_composite(im.crop((l,t,im.width,im.height)),(x+l,y+t))
W1=('f','ngam','den','xanh_la',('toc_tet_doi','yem_jean','mu_rom','ung'))
W2=('m','hong','hat_de','xanh_duong',('toc_ngan_roi','yem_jean','non_la','ung'))
W3=('f','sang','nau','nau',('toc_hai_chum','yem_hong','khan_ran','mu_rom','ung'))

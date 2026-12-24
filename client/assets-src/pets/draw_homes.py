"""The homes of the pets in draw_pets.py: same light, outline and palette style. Used by that script, nothing to run here.

home(kind) = the empty home (60x60, base on y=56 like the pets' feet, shadow included). Every home is one wooden kennel
with its own colours, roof and floor: planks, straw (duckling), leaves (red panda) or snow (penguin, reindeer).
"""
import math
from PIL import Image, ImageDraw
import draw_pets as dp
S=60
BASE=56
WOOD='f0c489 d9a066 b97f4c 8f5c38 5b3626'
# kind: walls, roof, roof style, bed, floor style, badge
HOMES={
 'pet_corgi':(WOOD,'f08a78 dc5f55 b84547 8c3340 5c2433','planks','8fd0e8 5fb0d6 4488b4 32668f 234a6b','cushion','bone'),
 'pet_rabbit':('fff3e6 f3dcc8 d9b8a4 b08c80 6e4c50','ffc4d2 f497b0 d6708f a94f70 6f3350','planks','fff6d8 ffe39a e6bd68 bd8f45 7d5a30','cushion','carrot'),
 'pet_red_panda':('d9a878 b97f50 96603a 6e432b 45281f','a8d878 74b856 4f9145 386c3c 264a30','leaves','f6c98a e8a04e c47a35 965627 5e3520','cushion','leaf'),
 'pet_capybara':('e6cfa0 cbab74 a58452 7a5d3b 4c3828','9ad8cf 63b5b0 458e90 336b72 24494f','planks','fff0dc f2d3a8 d1a878 a47c55 6b4d38','cushion','orange'),
 'pet_penguin':('dcecfb b4d0ec 8aaacf 647fa8 3e4d70','a4b4e8 7487c8 5464a2 3e4a7c 2a3154','snow','ffffff e2eefa b8cce4 8ca4c4 56688c','cushion','fish'),
 'pet_reindeer':('c98f60 a66b42 835032 5e3826 3b231c','e88a78 c9504c a03a40 762c36 4c1f2a','snow','fbe7a0 ecc65e c99a3e 987030 604320','straw','star'),
 'pet_duckling':('fbe0a0 e8bd68 c69444 966b32 5d4122','fdeb9c f3cd58 d2a03a a0742c 66481f','straw','fbe7a0 ecc65e c99a3e 987030 604320','straw','heart'),
}
def poly(im,pts,fill): ImageDraw.Draw(im).polygon(pts,fill=fill+(255,))
def rect(im,x0,y0,x1,y1,c): ImageDraw.Draw(im).rectangle([x0,y0,x1,y1],fill=c+(255,))
def edge(x): return 5+abs(x-29.5)*.79   # top of the roof at column x (gable)
def outline(im,c):
    px=im.load();on={(x,y) for y in range(S) for x in range(S) if px[x,y][3]}
    for x,y in on:
        for q in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
            if q not in on and 0<=q[0]<S and 0<=q[1]<S: px[q]=c+(255,)
def badge(im,name):
    """Small sign on the gable, 9x7 around (29.5, 19)."""
    art={
     'bone':(['##.....##','#########','.#######.','#########','##.....##'],{'#':'fff8ec'}),
     'carrot':(['......gg.','.....gg.g','..oooogg.','.ooooo...','ooooo....','oo.......'],{'o':'f58a3c','g':'6fb552'}),
     'leaf':(['.....###.','..######.','.####d##.','.##dd###.','.#d####..','d.###....'],{'#':'d6f09a','d':'4f9145'}),
     'orange':(['....gg...','...gg....','..ooooo..','.oowoooo.','.ooooooo.','..ooooo..'],{'o':'f79b3c','g':'5a9c4c','w':'ffd59a'}),
     'fish':(['..####..#','.######.#','#k#######','.######.#','..####..#'],{'#':'ffd27a','k':'3e4d70'}),
     'star':(['....#....','...###...','#########','..#####..','..##.##..','.#.....#.'],{'#':'ffe07a'}),
     'heart':(['.##...##.','####.####','#########','.#######.','...###...','....#....'],{'#':'ff7f8e'}),
    }[name]
    rows,cols=art;px=im.load();x0,y0=25,16;on={(x0+i,y0+j):dp.hx(cols[c]) for j,r in enumerate(rows) for i,c in enumerate(r) if c!='.'}
    for x,y in on:
        for q in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
            if q not in on: px[q]=dp.hx('5b3626')+(255,)
    for q,c in on.items(): px[q]=c+(255,)
def home(kind):
    walls,roof,style,bed,floor,sign=HOMES[kind];w,r,b=dp.ramp(walls),dp.ramp(roof),dp.ramp(bed)
    im=Image.new('RGBA',(S,S))
    # Front wall with its gable: upright boards, lit from the left.
    poly(im,[(9,55),(9,27),(29,9),(30,9),(50,27),(50,55)],w[1])
    px=im.load()
    for y in range(S):
        for x in range(S):
            if not px[x,y][3]: continue
            c=w[1]
            if x in(9,10): c=w[0]
            elif x>=48: c=w[2]
            if x in(15,44): c=w[2]
            elif x in(16,45): c=w[0]
            if y>=54: c=w[2]
            px[x,y]=c+(255,)
    # Doorway: arch, dark inside, lighter towards the floor.
    for y in range(26,56):
        for x in range(17,43):
            if y<36 and ((x-29.5)/12.5)**2+((y-36)/10)**2>1: continue
            px[x,y]=(dp.hx('3a2430') if y<40 else dp.hx('4d3038'))+(255,)
    arch=[q for y in range(25,56) for q in [(x,y) for x in range(15,45)] if px[q][:3] not in(dp.hx('3a2430'),dp.hx('4d3038')) and any(0<=q[0]+a<S and 0<=q[1]+d<S and px[q[0]+a,q[1]+d][:3] in(dp.hx('3a2430'),dp.hx('4d3038')) for a,d in((1,0),(-1,0),(0,1),(0,-1)))]
    for q in arch: px[q]=w[3]+(255,)
    # Bed.
    d=ImageDraw.Draw(im)
    if floor=='cushion':
        d.rounded_rectangle([18,48,41,56],3,fill=b[1]+(255,));d.line([(20,48),(39,48)],fill=b[0]+(255,));d.line([(19,55),(40,55)],fill=b[2]+(255,))
        for x in(23,29,35): d.point((x,52),fill=b[2]+(255,))
    else:
        for x in range(17,43):
            top=49+(x*7%5)//2
            for y in range(top,57): px[x,y]=b[(x*5+y*3)%7//3 if (x+y)%3 else 2]+(255,)
    # Roof: two thick slopes over the gable, wider than the walls.
    for x in range(2,58):
        t=edge(x);thick=9
        for i in range(thick):
            y=round(t)+i
            if not 0<=y<S: continue
            left=x<30;c=r[0] if i<2 and left else r[1] if left else r[1] if i<2 else r[2]
            if style=='planks' and (abs(x-29.5)//1)%8==7: c=r[2] if left else r[3]
            if style=='straw': c=r[(x*3+i*2)%5//2+(0 if left else 1)]
            if style=='leaves': c=r[((x+i*2)//3+i//3)%3+(0 if left else 0)]
            if i>=thick-2: c=r[3]
            px[x,y]=c+(255,)
        if style in('straw','leaves') and x%3!=1:
            y=round(t)+thick
            if y<S: px[x,y]=r[2 if x%2 else 3]+(255,)
    if style=='snow':
        for x in range(2,58):
            t=round(edge(x));deep=4+(1 if x%9 in(3,4,5) else 0)+(2 if x%14 in(6,7) else 0)
            for y in range(t-2,t-2+deep): px[x,y]=dp.hx('ffffff' if x<31 or y<t else 'd8e6f6')+(255,)
            px[x,t-2+deep]=dp.hx('b4c8e2')+(255,)
    outline(im,w[4])
    badge(im,sign)
    k=4;m=Image.new('L',(S*k,S*k));ImageDraw.Draw(m).ellipse([5*k,51*k,55*k,59.6*k],fill=62)
    out=Image.new('RGBA',(S,S),(40,28,36,0));out.putalpha(m.resize((S,S),Image.BOX));out.alpha_composite(im);return out

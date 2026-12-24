"""Builds the livestock farm's pictures and their frame table. Pillow only; running it again writes the same files.

    python3 client/assets-src/livestock/build_livestock.py

Writes (all overwritten):
- client/public/assets/livestock/animals.png   6 kinds x 4 ages x poses, plus product states and the pig's weights
- client/public/assets/livestock/props.png     buildings, mill, troughs, sacks, pond, fence, truck, tools, effects, icons
- client/public/assets/livestock/background.png  the area's ground, 960x600 (grass, paths, outer fence, plants, deck)
- client/src/scenes/livestockFrames.ts         where each frame is, plus the worker jobs and the scene layout

Frames are trimmed, identical ones share a place, and they sit 2 px apart (1 px from the edge) so nothing bleeds.
A frame is [x, y, w, h, left, top]: its place in the picture, then its top-left corner relative to the anchor (feet of
an animal or a prop, grip of a tool, centre of an icon).
"""
import json, os, random, sys
HERE=os.path.dirname(os.path.abspath(__file__));CLIENT=os.path.join(HERE,'..','..')
sys.path[:0]=[HERE,os.path.join(HERE,'..','tools')]
from PIL import Image, ImageDraw
import build_farm_country as B
import draw_livestock as L, draw_props as D, actions as A
from draw_pets import hx
OUT=os.path.join(CLIENT,'public','assets','livestock');TS=os.path.join(CLIENT,'src','scenes','livestockFrames.ts')
SHEET=1024;GAP=2
# Poses of every animal, in table order (side2 = side0 and so on, so three walk pictures make the four steps).
POSES=['side0','side1','side3','front0','front1','front3','back0','back1','back3','blink','front_blink','eat0','eat1','sleep0','sleep1']
STATES={'bo':('full',),'de':('full',),'cuu':('shorn',),'heo':('w1','w3')}

def pack(frames):
    """{name: (image, ax, ay)} -> (atlas, {name: [x, y, w, h, left, top]}). Tallest first, each at the lowest free place."""
    trimmed={};places={}
    for n,(im,ax,ay) in frames.items():
        b=im.getchannel('A').getbbox();c=im.crop(b);c.putdata([p if p[3] else (0,0,0,0) for p in c.getdata()])
        trimmed[n]=(c.size,c.tobytes(),b[0]-ax,b[1]-ay);places[c.size,c.tobytes()]=c
    top=[1]*SHEET;at={}   # skyline: lowest free row of every column
    for k in sorted(places,key=lambda k:(-k[0][1],-k[0][0],k[1])):
        w,h=k[0];y,x=min((max(top[x:x+w+GAP]),x) for x in range(1,SHEET-w))
        at[k]=(x,y);top[x:x+w+GAP]=[y+h+GAP]*len(top[x:x+w+GAP])
    im=Image.new('RGBA',(SHEET,max(top)-GAP+1))
    for k,p in at.items(): im.paste(places[k],p)
    return im,{n:[*at[s,b],*s,l,t] for n,(s,b,l,t) in trimmed.items()}

def few(im,limit=256,slack=40):
    """A picture barely over the palette's limit: give its rarest colours to their nearest neighbour (invisible)."""
    n={c:k for k,c in im.getcolors(1<<24)};to={}
    if len(n)<=limit or len(n)>limit+slack: return im
    for c in sorted(n,key=lambda c:(n[c],c))[:len(n)-limit]:
        to[c]=min((q for q in n if q not in to and q!=c),key=lambda q:(sum((a-b)**2 for a,b in zip(c,q))+(q[3]!=c[3])*10**6,q))
    def end(c):
        while c in to: c=to[c]
        return c
    im=im.copy();im.putdata([end(c) for c in im.getdata()]);return im
def save(im,name):
    """Indexed when there are at most 256 colours (lossless), else true colour."""
    path=os.path.join(OUT,name);cols=im.getcolors(1<<24)
    if len(cols)<=256:
        cols=sorted((c for _,c in cols),key=lambda c:(c[3],c));at={c:i for i,c in enumerate(cols)}
        p=Image.new('P',im.size);p.putdata([at[c] for c in im.getdata()]);p.putpalette([v for c in cols for v in c[:3]]);a=bytes(c[3] for c in cols)
        p.save(path,optimize=True,**({'transparency':a} if a[0]<255 else {}))
    else: im.save(path,optimize=True)
    print(name,im.size,len(cols),'colours',os.path.getsize(path)//1024,'KB')

def animals():
    frames={};info={}
    for kind in L.SPECIES:
        for age in L.AGES:
            for state in(None,)+(STATES.get(kind,()) if age in('lon','gia') else ()):
                key='_'.join(filter(None,(kind,age,state)));f=L.frames(kind,age,state);assert f['side0'].tobytes()==f['side2'].tobytes()
                for n in POSES+[n for n in('swim0','swim1','nest','nest0') if n in f]: frames[key,n]=(f[n],L.X,L.G)
                a=L.SPECIES[kind](age,state);h=a.h if hasattr(a,'h') else a.geo()['h'];hx_,up=h[0]-L.X,(h[1] if hasattr(a,'h') else L.G-h[1])
                info[key]=[*L.zz_spot(f['sleep0']),round(hx_+5),-round(up-7),-(f['side0'].getbbox()[1]-L.G)]
    im,at=pack(frames);table={}
    for (key,n),v in at.items(): table.setdefault(key,{})[n]=v
    return im,table,info

def lamp():
    p=D.P(14,50);p.r(6,10,7,46,D.DARKW[2]);p.r(3,8,10,9,D.DARKW[3]);p.r(4,10,9,18,hx('ffe28a'));p.r(4,10,5,18,hx('fff6cf'));p.r(3,19,10,20,D.DARKW[3]);p.outline(hx('2c1a18'));return p.shadow(1,13,47,2)
def small(im,size): return im.resize((size,size),Image.BOX)
def grain(ph):
    """Feed pouring from the tilted sack; anchor = hand."""
    im=Image.new('RGBA',(48,48));d=ImageDraw.Draw(im)
    for i in range(14):
        k=((i+ph*.5)/14)%1;x=22+6*k+(i*7%3-1);y=12+3+8*k**1.4;d.rectangle([int(x),int(y),int(x)+1,int(y)+1],fill=hx(('f8dd8c','d9a33c')[i%2])+(255,))
    return im
def dust(f):
    """Puffs and straw in front of the broom; anchor (40, 30) = the swept spot."""
    im=Image.new('RGBA',(80,40));d=ImageDraw.Draw(im);X,Y=-10,30
    for i in range(5): r=1.5+(i+f)%3;x=X+36+i*7-(f%2)*5;y=Y-3-(i*3+f*2)%6;d.ellipse([x-r,y-r,x+r,y+r],fill=hx('e8cfa0')+(200,))
    for i in range(6): d.line([(X+34+i*6-(f%2)*3,Y-1-(i%2)),(X+37+i*6-(f%2)*3,Y-2+(i%2))],fill=D.STRAW[(i+f)%3]+(255,))
    return im
def turned(im,gx,gy,rot):
    r=Image.new('RGBA',(80,80));r.alpha_composite(im,(40-gx,40-gy));return r.rotate(rot,Image.NEAREST),40,40
ICONS=['trung ga','trung vit','sua bo','sua de','len','truffle','thit ga','thit vit','thit bo','thit cuu','thit de','thit heo','can']
def props():
    f={}
    def foot(n,p): im=p if isinstance(p,Image.Image) else p.im;f[n]=(im,im.width//2,im.height-5)
    def centre(n,im): f[n]=(im,im.width//2,im.height//2)
    for n,p in(('coop',D.coop()),('barn',D.barn()),('fold',D.fold()),('sty',D.sty()),('mill_rest',D.mill())): foot(n,p)
    for i in range(4): foot(f'mill_run{i}',D.mill(i));foot(f'crumbs{i}',D.crumbs(i));foot(f'truck{i}',D.truck(i));f[f'grain{i}']=(grain(i),0,12);f[f'dust{i}']=(dust(i),40,30)
    for n,p in(('trough_empty',D.trough(False)),('trough_full',D.trough(True)),('water',D.water()),('hay',D.hay()),('bale',D.bale()),('steps',D.steps()),('scale',D.scale_()),('lamp',lamp())): foot(n,p)
    s=B.sign.crop(B.sign.getbbox());f['sign']=(s,s.width//2,s.height)
    centre('pond',D.pond().im);centre('mud',D.mud().im)
    for n in(4,5,6): f[f'fence_h{n}']=(D.fence_h(n).im,0,26)
    for n in(6,7): f[f'fence_v{n}']=(D.fence_v(n).im,0,20)
    f['gate_closed']=(D.gate().im,0,30);f['gate_open']=(D.gate(True).im,0,30)
    for k in L.SPECIES:
        for i in(0,1): foot(f'heap_{k}{i}',D.mill_heap(k,i))
        centre(f'crop_{k}',D.crop_icon(D.FEED[k],13));centre(f'crop_{k}_small',D.crop_icon(D.FEED[k],11))
        c=D.crate(k);f[f'crate_{k}']=c;foot(f'sack_{k}',D.sack(k));foot(f'sack_{k}_open',D.sack(k,True));f[f'sack_{k}_carry']=(D.sack(k,False,False).im,14,19)
        for i in(0,1):
            f[f'crate_{k}_pour{i}']=turned(*c,-24-6*i);q=D.sack(k,True,False).im.rotate(-104-6*i,Image.NEAREST,expand=True);f[f'sack_{k}_pour{i}']=(q.crop(q.getbbox()),10,14)
    f['basket']=D.basket(0)
    for i in(1,2,3): f[f'basket_ga{i}']=D.basket(i);f[f'basket_vit{i}']=D.basket(i,'vit')
    f['bucket']=D.bucket(False);f['bucket_milk']=D.bucket(True);f['stool']=D.stool();f['shears0']=D.shears(0);f['shears1']=D.shears(1)
    f['broom0']=D.broom(-8);f['broom1']=D.broom(10);f['shovel']=D.shovel(False);f['shovel_full']=D.shovel(True)
    centre('egg_ga',small(D.icon('trung ga'),11));centre('egg_vit',small(D.icon('trung vit'),11));centre('wool_small',small(D.icon('len'),15));centre('truffle_small',small(D.icon('truffle'),15))
    f['milk']=(Image.new('RGBA',(2,8),(255,255,255,255)),1,4);f['zz']=(L.zz(),0,16)
    for n in ICONS: centre('icon_'+n.replace(' ','_'),D.icon(n))
    return pack(f)

# ---- the area (960x600)
def path(rnd):
    """From the worker house (x 76) down to the exit, with one row to the right between the pens."""
    v={(0,j) for j in range(16)}|{(i,6) for i in range(27)}|{(i,j) for i in(-1,1) for j in range(13,16)}|{(i,j) for i in range(4) for j in(11,12)};im=B.blank()
    for i in range(-4,31):
        for j in range(-1,20):
            k=tuple(int(q in v) for q in((i,j),(i+1,j),(i,j+1),(i+1,j+1)))
            if any(k): im.paste(B.dirt(rnd) if all(k) or k not in B.CORNER_TILES else B.tile(B.grass_dirt,*B.CORNER_TILES[k]),(76+32*i,140+32*j))
    return im
def background():
    rnd=random.Random(11);c=Image.new('RGBA',(960,600),B.GRASS)
    for _ in range(70): c.alpha_composite(B.tile(B.grass_dirt,rnd.choice((0,32,64)),160 if rnd.random()<.75 else 192),(rnd.randrange(928),rnd.randrange(568)))
    B.merge_path(c,path(rnd));B.draw_fence(c);B.draw_exit_deck(c);f,b=B.flower,B.bush
    for s,x,y in((b(B.BUSH_GREEN),160,46),(f(4,1),190,46),(b(B.BUSH_PINK),530,46),(f(5,1),500,46),(f(3,1),24,262),(b(B.BUSH_GREEN),24,292),(b(B.BUSH_PINK),24,420),(f(0,1),24,450)): B.put(c,s,x,y)
    for x,y in((210,180),(330,250),(600,230),(860,250),(300,520),(700,540),(420,180),(800,140),(610,430)): c.alpha_composite(B.tile(B.grass_dirt,0,160),(x,y))
    return c
def pen(x,y,cols,rows,top):
    """Fence pieces around x..x+32*cols, y..y+32*rows, gate in the sixth section on the path's side."""
    out=[]
    for yy,gate in((y,top),(y+32*rows,not top)):
        rest=cols-6 if gate else cols//2;out+=[[f'fence_h{5 if gate else cols//2}',x,yy+26],[f'fence_h{rest}',x+32*(6 if gate else cols//2),yy+26]]
        if gate: out.append(['gate_open',x+155,yy+27])
    return out+[[f'fence_v{rows}',x,y+20],[f'fence_v{rows}',x+32*cols,y+20]]
PENS={'ga_vit':(196,60,10,7,False),'bo':(556,60,12,7,False),'de_cuu':(196,356,10,6,True),'heo':(556,356,12,6,True)}
HOMES={'ga_vit':['coop',262,172],'bo':['barn',640,206],'de_cuu':['fold',268,478],'heo':['sty',632,474]}
LAYOUT=dict(
    flat=[['pond',438,239],['mud',835,496]],                                    # under everybody
    fences=[q for p in PENS.values() for q in pen(*p)],
    lamps=[['lamp',186,352],['lamp',536,310],['lamp',536,372],['lamp',934,352]],
    extras=[['water',440,150],['water',868,170],['water',470,440],['water',900,424],['hay',880,118],['bale',818,112],['bale',466,546]],
    homes=HOMES,troughs={'ga_vit':[306,206],'bo':[772,196],'de_cuu':[392,456],'heo':[742,452]},
    mill=[152,300],scale=[864,346],truck=[144,521],sacks=[[118,196],[142,200],[166,196]])
# Parts of the mill relative to its foot: middle of the window (the crop's picture), foot of the sack under the chute.
MILL_PARTS=dict(window=[-20,-24],sack=[29,-1])

def ts(at_animals,info,at_props,sizes):
    row=lambda d:'{\n'+''.join(f'  {json.dumps(k)}: {json.dumps(v)},\n' for k,v in d.items())+'}'
    flat={k:[n for p in POSES for n in v[p]] for k,v in at_animals.items()};extra={k:{n:q for n,q in v.items() if n not in POSES} for k,v in at_animals.items()}
    parts=[('LIVESTOCK_SHEETS','Pictures (relative to the app base) and their sizes.',row(sizes)),
      ('ANIMAL_POSES','Order of the poses in ANIMAL_FRAMES.',json.dumps(POSES)),
      ('ANIMAL_FRAMES','Per animal picture set "<kind>_<age>[_<state>]": x, y, w, h, left, top of each pose, in one flat list.',row(flat)),
      ('ANIMAL_EXTRA_FRAMES','Swimming ducks and birds on the nest (nest0 = no eggs).',row({k:v for k,v in extra.items() if v})),
      ('ANIMAL_SPOTS','Per picture set: corner of the "zz" frame (x, y), end of the lead rope at the neck (x, y), standing height.',row(info)),
      ('PROP_FRAMES','x, y, w, h, left, top of each prop.',row(at_props)),
      ('WORKER_HANDS','Hand of each fashion pose the jobs use, relative to the feet, facing left.',row(A.HANDS)),
      ('WORKER_JOBS','What a worker does, frame by frame. Positions are relative to the foot of the target.',row({k:v for k,v in A.table().items()})),
      ('WORKER_CARRY','Grip of a carried tool relative to the hand, facing right / down / up.',row(A.CARRY)),
      ('WORK_SPOTS','Fixed offsets: worker to animal (milk, eggs), animal to scale / truck, parts of the mill.',row(dict(milk=A.MILK_SPOT,egg=A.EGG_SPOT,scale=A.SCALE_SPOT,truck=A.TRUCK_LOAD,mill=MILL_PARTS))),
      ('LIVESTOCK_LAYOUT','Where the props stand (their foot, in area coordinates 960x600).',row(LAYOUT))]
    return '// Generated by client/assets-src/livestock/build_livestock.py: do not edit, run the script. Helpers: livestockArt.ts.\n\n'+'\n'.join(f'/** {doc} */\nexport const {n} = {v};\n' for n,doc,v in parts)

if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True);a,fa,info=animals();p,fp=props();b=background().convert('RGB').convert('RGBA');sizes={}
    for n,im in(('animals',a),('props',p),('background',b)): save(few(im),n+'.png');sizes[n]=dict(file=f'assets/livestock/{n}.png',width=im.width,height=im.height)
    open(TS,'w').write(ts(fa,info,fp,sizes));print('livestockFrames.ts',os.path.getsize(TS)//1024,'KB')

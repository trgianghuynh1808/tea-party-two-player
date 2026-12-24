"""Rebuilds pictures from the built atlases only (animals.png, props.png, background.png and livestockFrames.ts), to
compare with the approved mock-ups: python3 client/assets-src/livestock/preview.py <output dir>
Writes area.png (960x600), jobs.png (worker jobs, 2x), animals.png (every picture set, 2x), props.png (2x).
Workers are drawn only when the fashion sheets are there (see people.py)."""
import json, os, re, sys
from PIL import Image, ImageDraw
import people as H
HERE=os.path.dirname(os.path.abspath(__file__));CLIENT=os.path.join(HERE,'..','..');PUB=os.path.join(CLIENT,'public')
T={n:json.loads(re.sub(r',\n\}$','\n}',v)) for n,v in re.findall(r'export const (\w+) = (.*?);\n(?=\n|$)',open(os.path.join(CLIENT,'src','scenes','livestockFrames.ts')).read(),re.S)}
S={n:Image.open(os.path.join(PUB,v['file'])).convert('RGBA') for n,v in T['LIVESTOCK_SHEETS'].items()}
def over(c,im,x,y):
    x,y=round(x),round(y);l,t=max(0,-x),max(0,-y)
    if l<im.width and t<im.height and x<c.width and y<c.height: c.alpha_composite(im.crop((l,t,im.width,im.height)),(x+l,y+t))
def blit(c,sheet,q,x,y,flip=False):
    fx,fy,w,h,l,t=q;im=S[sheet].crop((fx,fy,fx+w,fy+h))
    if flip: im=im.transpose(Image.FLIP_LEFT_RIGHT);l=-l-w
    over(c,im,x+l,y+t)
def prop(c,n,x,y,flip=False): blit(c,'props',T['PROP_FRAMES'][n],x,y,flip)
def beast(c,key,pose,x,y,flip=False):
    pose={'side2':'side0','front2':'front0','back2':'back0'}.get(pose,pose);i=T['ANIMAL_POSES'].index(pose) if pose in T['ANIMAL_POSES'] else -1
    blit(c,'animals',T['ANIMAL_FRAMES'][key][i*6:i*6+6] if i>=0 else T['ANIMAL_EXTRA_FRAMES'][key][pose],x,y,flip)
    if pose.startswith('sleep'): zx,zy=T['ANIMAL_SPOTS'][key][:2];prop(c,'zz',x+(zx if not flip else -zx-16),y+zy-int(pose[-1]))
def shade(c,x,y,rx=13):
    n=4;m=Image.new('L',(c.width*n,c.height*n));ImageDraw.Draw(m).ellipse([(x-rx)*n,(y-3.4)*n,(x+rx)*n,(y+3.4)*n],fill=62)
    o=Image.new('RGBA',c.size,(40,28,36,0));o.putalpha(m.resize(c.size,Image.BOX));c.alpha_composite(o)
def man(c,who,pose,right,x,y):
    shade(c,x,y-1)
    if H.M: H.put(c,H.person(pose,*who,mirror=right),x,y)
def mill(c,x,y,crop=None,ph=None):
    k=T['WORK_SPOTS']['mill'];sh=(ph or 0)%2;prop(c,'mill_rest' if ph is None else f'mill_run{ph}',x,y)
    if crop and ph is not None: prop(c,f'heap_{crop}{sh}',x,y+sh);prop(c,f'crop_{crop}',x+k['window'][0],y+k['window'][1]+sh)
    if crop: prop(c,f'sack_{crop}_open',x+k['sack'][0],y+k['sack'][1])
    if ph is not None: prop(c,f'crumbs{ph}',x,y)
def job(c,name,f,who,x,y,kind):
    """One frame of a worker job around the target's foot (x, y)."""
    j=T['WORKER_JOBS'][name];q=j['frames'][f];t=j['target'];key=lambda s=None:'_'.join(filter(None,(kind,'lon',s)))
    if t=='mill': mill(c,x,y,kind,f if f else None)
    if t=='trough': prop(c,'trough_full' if f>1 else 'trough_empty',x,y)
    if t=='scale': dx,dy=T['WORK_SPOTS']['scale'];prop(c,'scale',x,y);beast(c,'heo_lon_w3',q['animal'],x+dx,y+dy)
    if t=='truck': dx,dy=T['WORK_SPOTS']['truck'];beast(c,'heo_lon_w3','blink',x-4*f+dx,y+dy-f%2,True);prop(c,f'truck{f}',x-4*f,y)
    if t=='animal': beast(c,key('shorn' if q['animal']=='shorn' else 'full' if name.startswith('sua') else 'w3' if kind=='heo' else None),'side0' if q['animal']=='shorn' else q['animal'],x,y)
    lay=lambda l:prop(c,l[0].replace('*',kind),x+l[1],y+l[2],len(l)>3)
    for l in q['back']: lay(l)
    man(c,who,q['pose'],q['right'],x+q['x'],y+q['y'])
    if name=='dat':
        nx,ny=T['ANIMAL_SPOTS'][key('w3')][2:4];hx,hy=q['hand'];d=ImageDraw.Draw(c);d.line([(x+hx-2,y+hy+1),(x+(hx+nx)/2,y-13),(x+nx,y+ny)],fill=(138,90,52,255),width=2)
    for l in q['front']: lay(l)
def area(t=0):
    c=S['background'].copy();L=T['LIVESTOCK_LAYOUT'];it=[];add=lambda y,fn:it.append((y,fn))
    over_=Image.open(os.path.join(PUB,'assets/farm/scene/worker-house.png')).convert('RGBA');add(140,lambda c:over(c,over_,12,8))
    for q in L['flat']: prop(c,*q)
    for n,x,y in L['fences']+L['lamps']+L['extras']+list(L['homes'].values()): add(y,lambda c,n=n,x=x,y=y:prop(c,n,x,y))
    for k,(x,y) in L['troughs'].items(): add(y,lambda c,k=k,x=x,y=y:prop(c,'trough_empty' if k=='de_cuu' else 'trough_full',x,y))
    for k,(x,y) in zip(('de','bo','heo'),L['sacks']): add(y,lambda c,k=k,x=x,y=y:prop(c,'sack_'+k,x,y))
    x,y=L['mill'];add(y,lambda c:mill(c,152,300,'ga',t%4));x,y=L['scale'];add(y,lambda c:prop(c,'scale',864,346))
    for key,pose,x,y,l in (('ga_lon','side0',352,140,0),('ga_non','side2',346,164,0),('ga_lon','eat0',282,214,0),('ga_choai','eat1',330,216,1),('ga_lon','nest',404,112,0),('ga_gia','front0',472,196,0),('vit_lon','swim0',398,242,0),('vit_non','swim0',452,258,1),('vit_choai','swim1',430,268,0),('vit_gia','side1',332,262,1),
        ('bo_lon_full','side0',846,232,1),('bo_lon','eat0',726,206,0),('bo_non','side1',706,252,0),('bo_gia','blink',612,260,0),('cuu_lon','side0',330,520,0),('cuu_lon_shorn','front0',420,520,0),('cuu_non','side1',290,540,0),('de_lon','eat0',356,460,0),('de_choai','side0',478,500,1),('de_non','sleep0',250,544,0),
        ('heo_lon_w3','sleep0',830,506,0),('heo_lon','eat1',706,460,0),('heo_non','side1',660,538,0),('heo_choai','side2',742,540,1)):
        add(y,lambda c,a=(key,pose,x,y,l):beast(c,*a))
    def worker(who,pose,right,x,y,tool=None):
        def go(c):
            man(c,who,pose,right,x,y)
            if tool: hx,hy=T['WORKER_HANDS'][pose];prop(c,tool[0],x+(-hx if right else hx)+tool[1],y+hy+tool[2])
        add(y,go)
    cr=T['WORKER_CARRY'];worker(H.W1,'hold_left_1',True,78,262,('crate_ga',*cr['crate_*'][0]));worker(H.W3,'hold_left_0',True,384,176,('basket_ga2',*cr['basket_*3'][0]));worker(H.W2,'hold_left_1',True,300,330,('sack_ga_carry',0,0));worker(H.W2,'fish_left_1',False,904,540,('broom1',-1,6))
    x,y=L['truck'];dx,dy=T['WORK_SPOTS']['truck'];add(y,lambda c:(beast(c,'heo_lon_w3','blink',x+dx,y+dy,True),prop(c,'truck0',x,y)))
    for _,fn in sorted(it,key=lambda q:q[0]): fn(c)
    return c
GREEN=(104,160,64,255)
def twice(c,path): c.resize((c.width*2,c.height*2),0).convert('RGB').save(path)
if __name__=='__main__':
    o=sys.argv[1];os.makedirs(o,exist_ok=True);area().convert('RGB').save(o+'/area.png')
    # target's foot inside a 190x124 box
    ROWS=[('xay','ga',W,132) for W in(H.W1,)]+[('cam','bo',H.W2,128),('trung','ga',H.W3,110),('trung','vit',H.W1,110),('sua_bo','bo',H.W1,100),('sua_de','de',H.W3,100),('len','cuu',H.W2,100),('dat','heo',H.W3,50),('can','heo',H.W3,106),('quet','ga',H.W1,50),('ban','heo',H.W2,74)]
    c=Image.new('RGBA',(4*190,len(ROWS)*124),GREEN)
    for r,(n,k,who,x) in enumerate(ROWS):
        for f in range(4): b=Image.new('RGBA',(190,124));job(b,n,f,who,x,100,k);c.alpha_composite(b,(f*190,r*124))
    twice(c,o+'/jobs.png')
    show=['side0','side1','front0','back0','eat0','eat1','sleep0','blink','nest','swim0'];keys=list(T['ANIMAL_FRAMES']);c=Image.new('RGBA',(len(show)*84*2,((len(keys)+1)//2)*62),GREEN)
    for i,k in enumerate(keys):
        for j,p in enumerate(show):
            if p in T['ANIMAL_POSES'] or p in T['ANIMAL_EXTRA_FRAMES'].get(k,{}): beast(c,k,p,(i%2)*840+j*84+40,(i//2)*62+58)
    twice(c,o+'/animals.png')
    c=Image.new('RGBA',S['props'].size,GREEN);c.alpha_composite(S['props']);twice(c,o+'/props.png')

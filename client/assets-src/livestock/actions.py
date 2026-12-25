"""What a worker does in each job, as data: pose of the fashion sheets, where they stand, where the hand is and which
atlas frames go behind / in front of them. build_livestock.py writes it to livestockFrames.ts, preview.py draws it.

All positions are relative to the foot of the thing worked on (mill, trough, animal, scale, sweeping spot, truck).
Poses are drawn facing left in the fashion sheets; right=True mirrors them. "*" in a frame name = the animal kind.
"""
# Hand of each pose used, relative to the feet, facing left: copied from the fashion manifest ("hand"), except
# sit_left, which has none there (measured on the drawing: the fist resting on the knee).
HANDS={'hold_left_0':(-10,-22),'hold_left_1':(-10,-23),'hold_left_2':(-10,-22),'hold_down_0':(0,-20),'hold_down_1':(0,-21),'hold_down_2':(0,-20),
       'hold_up_0':(0,-20),'hold_up_1':(0,-21),'hold_up_2':(0,-20),'fish_left_0':(-11,-25),'fish_left_1':(-12,-30),'sit_left':(-10,-17)}
# Where the worker squats so that the fist is ON the udder / the first egg (feet of the pose, relative to the animal's).
MILK_SPOT={'bo':(-27,8),'de':(-22,8)}
EGG_SPOT=(-22,9)
SCALE_SPOT=(-8,-10)     # the animal's feet on the scale
TRUCK_LOAD=(24,-30)     # the animal's feet in the truck: drawn before the truck, facing left
# Tool in the hand while walking: grip relative to the hand, facing right / down / up (up: drawn behind the worker).
CARRY={'crate_*':((6,3),(0,3),(0,3)),'sack_*_carry':((0,0),(-3,2),(-3,2)),'basket':((2,-1),(0,-1),(0,-1)),'basket_*3':((2,-1),(0,-1),(0,-1)),
       'bucket':((2,0),(0,0),(0,0)),'bucket_milk':((2,0),(0,0),(0,0))}

def frame(pose,right,at,tools=(),back=(),front=(),**k):
    """tools: (frame, dx, dy[, flip]) from the hand; back / front: (frame, x, y[, flip]) from the target."""
    h=HANDS.get(pose);hand=[at[0]+(-h[0] if right else h[0]),at[1]+h[1]] if h else None
    put=lambda q:[q[0],round(q[1]),round(q[2])]+([1] if len(q)>3 and q[3] else [])
    front=[put(q) for q in front]+[put((q[0],hand[0]+q[1],hand[1]+q[2])+tuple(q[3:])) for q in tools]
    return dict(pose=pose,right=right,x=at[0],y=at[1],hand=hand,back=[put(q) for q in back],front=front,**k)

def grind(f):
    if f==0: return frame('hold_left_1',True,(-60,-22),[('crate_*',6,3)],[('steps',-63,-3)])
    fall=[(i/3+f*.17)%1 for i in range(3)]
    return frame('fish_left_1',True,(-60,-22),[('crop_*_small',20+k*13,-15+k*k*14) for k in fall]+[(f'crate_*_pour{f%2}',5,-3)],[('steps',-63,-3)])
def feed(f):
    if f==0: return frame('hold_left_0',True,(-78,2),[('sack_*_carry',0,0)])
    return frame('fish_left_0',True,(-50,2),[(f'sack_*_pour{f%2}',0,0),(f'grain{f}',0,0)])
def eggs(f):
    """Stand with the basket, squat and take the egg nearest to the worker, put it in the basket, stand up."""
    bag='basket_*%d'%f if f else 'basket'
    if f in(0,3): return frame('hold_left_1',True,(-36,4),[(bag,2,-1)],animal='nest' if f==0 else 'nest0')
    return frame('sit_left',True,EGG_SPOT,[('egg_*',2,0)] if f==1 else [],front=[(bag,-37,-9)],animal='nest' if f==1 else 'nest0')
def milk(kind):
    x,y=MILK_SPOT[kind];h=x+10
    def one(f):
        streams=[('milk',h+d,0) for d in((4,),(9,),(4,9),())[f]]
        return frame('sit_left',True,(x,y),back=[('stool',x-6,y-9)],front=[('bucket_milk' if f else 'bucket',h+7,-1)]+streams,animal='blink' if f==3 else 'side0')
    return one
def shear(f):
    wool=[(),(('wool_small',-21,-8),),(('wool_small',-21,-8),('wool_small',-5,-33)),(('icon_len',36,-10),('icon_len',50,-4))][f]
    return frame('hold_left_1' if f!=2 else 'fish_left_0',True,(-44,0),[(f'shears{f%2}',4,0,True)],front=wool,animal=('side0','blink','blink','shorn')[f])
def lead(f):
    """The animal walks behind; the game draws the rope from `hand` to the animal's neck."""
    return frame(f'hold_left_{(0,1,2,1)[f]}',True,(56,0),animal=f'side{(1,0,3,0)[f]}')
def weigh(f): return frame('hold_left_1',True,(-64,-2),animal=('side0','blink')[f%2])
def sweep(f): return frame(f'fish_left_{f%2}',False,(42,0),[(f'broom{f%2}',-1,8 if f%2 else 3)],front=[(f'dust{f}',0,0)])
def goodbye(f): return frame(('walk_down_1','dance_0')[f%2],False,(76,-4))
# job: (frame function, ms per frame, what it is done to)
JOBS={'xay':(grind,240,'mill'),'cam':(feed,260,'trough'),'trung':(eggs,420,'animal'),'sua_bo':(milk('bo'),360,'animal'),'sua_de':(milk('de'),360,'animal'),
      'len':(shear,300,'animal'),'dat':(lead,160,'animal'),'can':(weigh,500,'scale'),'quet':(sweep,280,'ground'),'ban':(goodbye,300,'truck')}
def table(): return {n:dict(ms=ms,target=t,frames=[fn(f) for f in range(4)]) for n,(fn,ms,t) in JOBS.items()}

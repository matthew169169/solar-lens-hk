import json, cv2, numpy as np
from sheets import SITES, D
from truth import load
G=.15; W,H=5000,4000
for name in SITES:
    t=load(name); f=lambda a: cv2.resize(a.astype(np.float32),(W,H),interpolation=cv2.INTER_AREA)>.15
    known=cv2.dilate((f(t['lab']>0)).astype(np.uint8),np.ones((3,3),np.uint8))>0
    z=np.load(f'prob/{SITES[name]}.npz'); new=z['p'][2]>127; hly=np.unpackbits(z['hly'])[:W*H].reshape(H,W)>0
    out=[]
    for m in (new,hly):
        n,l,s,_=cv2.connectedComponentsWithStats((m&~known).astype(np.uint8),connectivity=4)
        a=s[1:,4]*G*G; out+= [int((a>4).sum()), int(a[a>4].sum())]
    c=json.load(open(D/f'review/{name}/candidates.json')); X=set(json.load(open(D/'decisions.json'))[name].get('X',[]))
    r=[x['trace_m2']/x['live_m2'] for x in c if x['trace_m2'] and x['live_m2']>8 and x['id'] not in X]
    print(f"{name:13s} unreviewed new-YOLO regions>4m2: {out[0]} ({out[1]} m2)  HLY-only: {out[2]} ({out[3]} m2)  edge-trace/YOLO area median {np.median(r):.3f} IQR {np.percentile(r,25):.3f}-{np.percentile(r,75):.3f} total {sum(x['trace_m2'] for x in c if x['trace_m2'] and x['id'] not in X)/sum(x['live_m2'] for x in c if x['trace_m2'] and x['id'] not in X):.3f}",flush=True)

"""Y on drone photos, from panels marked on those same photos (8 traced by hand, 152 reviewed), versus the survey Y."""
from yolo import SOLAR, REPO
import json
from pathlib import Path
import cv2, numpy as np
import yolo, train_pseudo as tp
L=Path('../claude-labels'); DEC=json.load(open(L/'decisions.json')); fit=json.load(open('fit.json'))
TR={k.zfill(4):m for k,(r,m,_) in tp.read_frames((SOLAR/'flight-data/HLY')).items()}
rows=[]
for p in sorted(Path('drone').glob('*.npz')):
    k=p.stem
    if k.startswith('._'): continue
    z=np.load(p); h,w=z['shape']; q=np.unpackbits(z['m'])[:h*w].reshape(h,w); g=float(z['g']); n,l,s,_=cv2.connectedComponentsWithStats(q); keep=s[:,4]>=1/g**2; keep[0]=False; q=keep[l]
    if k in TR: t=cv2.resize(TR[k].astype(np.float32),(w,h),interpolation=cv2.INTER_AREA); u=np.zeros((h,w),bool); src='traced'
    elif k in DEC:
        f=L/('hly' if k<'0585' else 'tmt')/f'{k}.npz'
        if not f.exists(): continue
        lab=np.load(f)['labels']; ids=np.unique(lab)[1:]; d=DEC[k]; acc=[i for i in ids if i not in d['reject'] and i not in d['unsure']]
        t=cv2.resize(np.isin(lab,acc).astype(np.float32),(w,h),interpolation=cv2.INTER_AREA); u=cv2.resize(np.isin(lab,d['unsure']).astype(np.uint8),(w,h),interpolation=cv2.INTER_NEAREST)>0; src='reviewed'
    else: continue
    a=float(t[~u].sum()*g*g); b=float((q&~u).sum()*g*g); rows.append(dict(key=k,site='honglokyuen' if k<'0585' else 'taipo' if k>='0617' else 'tmt',src=src,real=a,yolo=b,tp=float(t[q&~u].sum()*g*g),height=float(z['g'])))
json.dump(rows,open('dronetruth.json','w'))
def rep(name,q,site):
    if not q: return
    r=np.array([(x['real'],x['yolo'],x['tp']) for x in q]); y=fit[site]['0.35']['Y']; big=r[:,0]>200; e=r[big,1]*y/r[big,0]-1
    print(f"{name:26s} n {len(q):3d} drone Y {r[:,0].sum()/r[:,1].sum():.3f} (P {r[:,2].sum()/r[:,1].sum():.2f} R {r[:,2].sum()/r[:,0].sum():.2f}) | survey Y {y:.3f} -> total error {100*(r[:,1].sum()*y/r[:,0].sum()-1):+.1f}%, per photo median abs {100*np.median(abs(e)):.1f}%, without Y {100*(r[:,1].sum()/r[:,0].sum()-1):+.1f}%")
for site in ('honglokyuen','tmt','taipo'):
    for src in ('traced','reviewed'): rep(f'{site} {src}',[x for x in rows if x['site']==site and x['src']==src],site)

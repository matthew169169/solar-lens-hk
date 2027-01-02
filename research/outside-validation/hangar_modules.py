"""Measure the module step on each HAECO hangar at the survey's own 6 cm scale, then count modules = module area / step area."""
import sys,json,numpy as np,cv2,rasterio
from pathlib import Path
from rasterio.windows import Window
sys.path[:0]=['training-work/ruler']; import free
d=json.load(open('solar-web/public/demo/haeco.json'))['images'][1]; g=.06; ds=rasterio.open('HK Aerial Photo/2025HAECO.tif'); k=1600/12500
B={'Hangar 1 (2,200 panels published)':(180,580,680,880),'Hangar 2':(700,410,1095,690),'Hangar 3':(1100,290,1470,560)}
def ar(r): return abs(sum(p[0]*q[1]-q[0]*p[1] for p,q in zip(r,r[1:])))/2*g*g
for n,(x,y,X,Y) in B.items():
    S=[];A=0
    for f in d['features']:
        if f.get('excluded'): continue
        c=np.array(f['rings'][0]).mean(0)*k
        if not(x<c[0]<X and y<c[1]<Y): continue
        A+=ar(f['rings'][0])-sum(map(ar,f['rings'][1:])); q=np.float32(f['rings'][0]); x0,y0=np.maximum(0,q.min(0)-20).astype(int); x1,y1=(q.max(0)+20).astype(int)
        im=np.moveaxis(ds.read([3,2,1],window=Window(x0,y0,x1-x0,y1-y0)),0,2).copy(); r=free.region(im,(q-np.float32([x0,y0])).reshape(-1,1,2)); b=free.best_pair(*r) if r else None
        if b: S.append((b[1]*g,b[2]*g))
    S=np.array(S); m=np.median(S,0) if len(S) else None; print(n,'outlined',round(A),'m2;',len(S),'grids, median step',None if m is None else m.round(2),'IQR',None if m is None else np.percentile(S,[25,75],0).round(2).tolist())

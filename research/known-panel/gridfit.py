"""Scale of a photo from its solar modules alone: match grid pitches (pixels) to standard module sizes."""
import json,sys
from multiprocessing import Pool
from pathlib import Path
import cv2,numpy as np
sys.path.insert(0,'../factor-y')
import grid
GAP=.02  # m between modules
MODULES=[(.992,1.65),(1.002,1.69),(1.038,1.755),(1.134,1.722),(.992,1.96),(1.038,2.094),(1.134,2.278)]
CAT=np.log(np.array(MODULES)+GAP)
def pair(ax,lo=.25):
    best=None
    for A,B in((0,1),(1,0)):
        for a,va in ax[A]:
            for b,vb in ax[B]:
                if 1.45<=b/a<=2.12 and va>lo and vb>lo and (best is None or va+vb>best[0]): best=(va+vb,a,b)
    return best
def fit(pairs,sig=.025,lo=.01,hi=.4):
    """pairs: (weight, short, long) in pixels. Returns metres per pixel, support (regions that match), count."""
    P=np.log(np.array([[a,b] for _,a,b in pairs])); w=np.array([p[0] for p in pairs]); G=np.linspace(np.log(lo),np.log(hi),1500)
    d=P[None,:,None,:]+G[:,None,None,None]-CAT[None,None]; s=np.exp(-(d**2).sum(-1)/(2*sig**2)).max(-1); score=(s*w).sum(1); i=score.argmax(); return float(np.exp(G[i])),float((s[i]>.3).sum()),len(pairs)
SITES={'haeco':'2025HAECO','fairviewpark':'2025fairviewpark','honglokyuen':'2026HongLokYuen','lamma':'2025Lamma','saikung':'2025Saikung','taipo':'2026Taipo','tmt':'2026TMT','yl':'2026YL','cheungchau':'2025cheungchau','ymt':'2025YMT','sheko':'2025sheko'}
def survey(s):
    import rasterio
    from rasterio.windows import Window
    P=np.load(f'../factor-y/prob/{SITES[s]}.npz')['p'][2]; m=(P>127).astype(np.uint8); cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); o=[]
    with rasterio.open(next(p for p in ((Path(__file__).resolve().parents[2]/'HK Aerial Photo')).glob(SITES[s]+'.tif'))) as ds:
        f=ds.width/5000; g=750/ds.width
        for c in cs:
            if cv2.contourArea(c)*.0225<8: continue
            x,y,w,h=cv2.boundingRect(c); x0,y0,x1,y1=[int(v) for v in(max(0,(x-10)*f),max(0,(y-10)*f),min(ds.width,(x+w+10)*f),min(ds.height,(y+h+10)*f))]
            im=np.moveaxis(ds.read([3,2,1],window=Window(x0,y0,x1-x0,y1-y0)),0,2).copy(); q=((c.reshape(-1,2).astype(np.float32)+.5)*f-np.float32([x0,y0])).reshape(-1,1,2); r=grid.region(im,q,g)
            if r: o.append(dict(size=r[1],peaks=[[(float(l*g),float(v)) for l,v in ax] for ax in r[0]]))
    return s,g,o
if __name__=='__main__':
    with Pool(5) as p: S=p.map(survey,SITES,chunksize=1)
    json.dump(S,open('grid-surveys.json','w')); print('SURVEYS (map scale known)')
    for s,g,o in S:
        q=[x for x in(pair(r['peaks']) for r in o) if x]; 
        if len(q)<1: print(s,round(g,4),len(o),'none'); continue
        px=[(w,a/g,b/g) for w,a,b in q]; e,n,N=fit(px); print(f'{s:13s} map {g:.4f} m/px  modules {e:.4f}  {100*(e/g-1):+.1f}% linear  {100*((e/g)**2-1):+.1f}% area   matched {n:.0f} of {N} grids, {len(o)} regions')
    R=json.load(open('grid.json')); print('DRONE (height scale approximate)')
    E={}
    for k,g,o in R:
        q=[x for x in(pair(r['peaks']) for r in o) if x]
        if len(q)<3: continue
        e,n,N=fit([(w,a/g,b/g) for w,a,b in q]); E.setdefault(grid.site(k),[]).append((k,e/g-1,n,N,g))
    for s,v in E.items():
        a=np.array([x[1] for x in v]); sup=np.array([x[2]/x[3] for x in v]); print(s,len(v),'photos; linear diff median %+.1f%%, 10-90%%: %+.1f to %+.1f%%'%(100*np.median(a),*(100*np.percentile(a,[10,90]))),' within 5%%: %d, 10%%: %d'%((abs(a)<.05).sum(),(abs(a)<.1).sum()))
        print('   ',' '.join(f'{k}:{100*d:+.0f}({n:.0f}/{N})' for k,d,n,N,g in v))

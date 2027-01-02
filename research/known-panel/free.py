"""Scale-free version: everything in pixels, so it also works for photos without any scale. Then: when can it be trusted?"""
import json,sys
from multiprocessing import Pool
from pathlib import Path
import cv2,numpy as np
import grid,gridfit
MINLAG=5; MAXSIDE=1200
def steps(pk,share):
    """The fundamental step of one axis: the first peak nearly as strong as the strongest. Half-cut modules also repeat at half length, so keep its double."""
    if not pk: return []
    top=max(v for _,v in pk); i=next(i for i,(_,v) in enumerate(pk) if v>=share*top); a,v=pk[i]; o=[(a,v,1)]
    d=[(b,u) for b,u in pk if abs(b/a-2)<.12]
    return o+([(d[0][0],d[0][1],2)] if d else [])
def best_pair(px,py,share=.6):
    b=None
    for A,B in((px,py),(py,px)):
        for a,va,m in steps(A,share):
            if m==2: continue  # the short side is always the fundamental
            for l,vl,_ in steps(B,share):
                if 1.45<=l/a<=2.12 and va>.25 and vl>.25 and (b is None or va+vl>b[0]): b=(va+vl,a,l)
    return b
def region(im,c,rect=None):
    (cx,cy),(w,h),ang=cv2.minAreaRect(c)
    if w<h: w,h,ang=h,w,ang+90
    if h<22: return None
    W,H=int(min(MAXSIDE,w*.94)),int(min(MAXSIDE,h*.94)); g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY).astype(np.float32); best=None
    for d in np.arange(-3,3.01,.5):
        M=cv2.getRotationMatrix2D((cx,cy),ang+d,1); M[0,2]+=W/2-cx; M[1,2]+=H/2-cy
        q=cv2.warpAffine(g,M,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE); q=np.minimum(q,np.percentile(q,97)); x,y=q.mean(0),q.mean(1); s=np.abs(np.diff(x)).mean()+np.abs(np.diff(y)).mean()
        if best is None or s>best[0]: best=(s,x,y)
    return [grid.peaks(grid.acf(best[1]),MINLAG),grid.peaks(grid.acf(best[2]),MINLAG)]
def photo(k):
    S=grid.S; f=next(p for d in('HLY','TMT-TaiPo-2026-11-16') for p in [S/f'flight-data/{d}/DJI_{k}.JPG'] if p.exists()); import re
    rel=float(re.search(rb'RelativeAltitude="([^"]*)"',open(f,'rb').read(300000)).group(1)); g=(rel+grid.OFF[grid.site(k)])*grid.K
    z=np.load(f'../factor-y/drone/{k}.npz'); h,w=z['shape']; q=np.unpackbits(z['m'])[:h*w].reshape(h,w); im=cv2.imread(str(f)); q=cv2.resize(q,(im.shape[1],im.shape[0]),interpolation=cv2.INTER_NEAREST); cs,_=cv2.findContours(q,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    return k,g,len(cs),[p for c in cs if (p:=region(im,c))]
def survey(s):
    import rasterio
    from rasterio.windows import Window
    P=np.load(f'../factor-y/prob/{gridfit.SITES[s]}.npz')['p'][2]; cs,_=cv2.findContours((P>127).astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); o=[]
    with rasterio.open((Path(__file__).resolve().parents[2]/'HK Aerial Photo')/(gridfit.SITES[s]+'.tif')) as ds:
        f=ds.width/5000; g=750/ds.width
        for c in cs:
            x,y,w,h=cv2.boundingRect(c); x0,y0,x1,y1=[int(v) for v in(max(0,(x-10)*f),max(0,(y-10)*f),min(ds.width,(x+w+10)*f),min(ds.height,(y+h+10)*f))]
            if max(x1-x0,y1-y0)*.94<22: continue
            im=np.moveaxis(ds.read([3,2,1],window=Window(x0,y0,x1-x0,y1-y0)),0,2).copy(); q=((c.reshape(-1,2).astype(np.float32)+.5)*f-np.float32([x0,y0])).reshape(-1,1,2); p=region(im,q)
            if p: o.append(p)
    return s,g,len(cs),o
if __name__=='__main__':
    ks=sorted(p.stem for p in Path('../factor-y/drone').glob('0*.npz'))
    with Pool(5) as p: D=p.map(photo,ks,chunksize=6); S=p.map(survey,gridfit.SITES,chunksize=1)
    json.dump(dict(drone=D,surveys=S),open('peaks.json','w'),default=float)
    print(len(D),[ (s,len(o)) for s,g,n,o in S])

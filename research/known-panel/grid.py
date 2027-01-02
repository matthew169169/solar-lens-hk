"""Solar-module grid pitch inside YOLO outlines, as a ruler that does not depend on flight height."""
import json,re,sys
from multiprocessing import Pool
from pathlib import Path
import cv2,numpy as np
S=Path(__file__).resolve().parents[2]; K=34.61/96000; OFF={'hly':73,'tmt':-17,'taipo':-30}
site=lambda k:'hly' if k<'0585' else 'taipo' if k>='0617' else 'tmt'
def acf(p):
    p=p-cv2.GaussianBlur(p.reshape(1,-1),(0,0),max(3,len(p)/6)).ravel(); p=p-p.mean(); n=len(p); f=np.fft.rfft(p,2*n); a=np.fft.irfft(f*np.conj(f))[:n//2+1]; w=np.arange(n,n-len(a),-1); a=a/w; return a/max(a[0],1e-9)
def peaks(a,lo):
    """Local maxima with parabolic refinement: (lag, height)."""
    o=[]
    for i in range(max(2,int(lo)),len(a)-1):
        if a[i]>a[i-1] and a[i]>=a[i+1] and a[i]>.15:
            d=a[i-1]-2*a[i]+a[i+1]; o.append((i+(.5*(a[i-1]-a[i+1])/d if d else 0),a[i]))
    return o
def region(im,c,g):
    (cx,cy),(w,h),ang=cv2.minAreaRect(c); 
    if w<h: w,h,ang=h,w,ang+90
    if h*g<2.5 or w*g>25: return None
    M=cv2.getRotationMatrix2D((cx,cy),ang,1); W,H=int(w*.94),int(h*.94); M[0,2]+=W/2-cx; M[1,2]+=H/2-cy
    p=cv2.warpAffine(im,M,(W,H),flags=cv2.INTER_CUBIC).astype(np.float32); m=cv2.cvtColor(p,cv2.COLOR_BGR2GRAY)
    out=[]
    best=None
    for d in np.arange(-3,3.01,.5):  # fine rotation: sharpest projections
        R=cv2.getRotationMatrix2D((W/2,H/2),d,1); q=cv2.warpAffine(m,R,(W,H),borderMode=cv2.BORDER_REPLICATE)[3:-3,3:-3]; q=np.minimum(q,np.percentile(q,97)); x,y=q.mean(0),q.mean(1); s=np.abs(np.diff(x)).mean()+np.abs(np.diff(y)).mean()
        if best is None or s>best[0]: best=(s,x,y)
    return [peaks(acf(best[1]),.4/g),peaks(acf(best[2]),.4/g)],(w*g,h*g)
def photo(k):
    f=next(p for d in('HLY','TMT-TaiPo-2026-11-16') for p in [S/f'flight-data/{d}/DJI_{k}.JPG'] if p.exists()); b=open(f,'rb').read(300000)
    rel=float(re.search(rb'RelativeAltitude="([^"]*)"',b).group(1)); g=(rel+OFF[site(k)])*K; z=np.load(f'../factor-y/drone/{k}.npz'); h,w=z['shape']; q=np.unpackbits(z['m'])[:h*w].reshape(h,w)
    im=cv2.imread(str(f)); q=cv2.resize(q,(im.shape[1],im.shape[0]),interpolation=cv2.INTER_NEAREST); cs,_=cv2.findContours(q,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); o=[]
    for c in cs:
        if cv2.contourArea(c)*g*g<8: continue
        r=region(im,c,g)
        if r: o.append(dict(size=r[1],peaks=[[(float(l*g),float(v)) for l,v in ax] for ax in r[0]]))
    return k,g,o
if __name__=='__main__':
    ks=sorted(p.stem for p in Path('../factor-y/drone').glob('0*.npz'))
    with Pool(5) as p: R=p.map(photo,ks,chunksize=6)
    json.dump(R,open('grid.json','w'))
    for s in('hly','tmt','taipo'):
        L=[l for k,g,o in R if site(k)==s for r in o for ax in r['peaks'] for l,v in ax[:1] if v>.3]; h,_=np.histogram(L,np.arange(.4,3.01,.1)); print(s,len(L),' '.join(f'{.4+.1*i:.1f}:{n}' for i,n in enumerate(h)))

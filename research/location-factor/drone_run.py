"""YOLO at 0.15 m, four flips, on every overhead drone photo, using the location's take-off height for the scale."""
from yolo import SOLAR, REPO
import json, re, sys, time
from pathlib import Path
import cv2, numpy as np
import yolo, prob
S=SOLAR; K=34.61/96000; G=.15
OFF={'hly':73,'tmt':-17,'taipo':-30}
def site(k): return 'hly' if k<'0585' else 'taipo' if k>='0617' else 'tmt'
if __name__=='__main__':
    m=yolo.session(); out=Path('drone'); out.mkdir(exist_ok=True); rows=[]
    skip={f'{i:04d}' for i in (*range(580,585),607,608,612,613,614,615,616,617,628,629,630,631,632,633,645,646,647,648,649,650)}
    for f in ('HLY','TMT-TaiPo-2026-11-16'):
        for p in sorted((S/'flight-data'/f).glob('DJI_*.JPG')):
            k=p.stem[4:]
            if p.name.startswith('._') or k in skip: continue
            o=out/f'{k}.npz'
            if o.exists(): continue
            rel=float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"',open(p,'rb').read(200000)).group(1)); g=(rel+OFF[site(k)])*K
            im=cv2.imread(str(p))[:,:,::-1]; s=min(1,g/G); rgb=cv2.resize(im,None,fx=s,fy=s,interpolation=cv2.INTER_AREA) if s<1 else im
            q=prob.probs(m,np.ascontiguousarray(rgb),(.35,))[0]>.5
            np.savez_compressed(o,m=np.packbits(q),shape=q.shape,rel=rel,g=g/s)
            print(k,round(float(q.mean()*100),2),'%',flush=True)

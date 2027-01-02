"""Module ruler on outside roofs with a known scale. Chinese photos are grouped by flight area (12 photos = about one wide photo)."""
import sys,json,re,zipfile
from multiprocessing import Pool
from pathlib import Path
H=Path(__file__).resolve().parent; sys.path[:0]=[str(H.parent/'ruler')]
import cv2,numpy as np,free
from trustfit import fit
def one(n):
    z=zipfile.ZipFile(H.parent/'outside/pv01/PV01.zip'); d=lambda n,f:cv2.imdecode(np.frombuffer(z.read(n),np.uint8),f); im=d(n,1); l=(d(n[:-4]+'_label.bmp',0)>0).astype(np.uint8); cs,_=cv2.findContours(l,0,cv2.CHAIN_APPROX_NONE)
    return n,[b for c in cs if cv2.contourArea(c)>400 and (r:=free.region(im,c)) and (b:=free.best_pair(*r))]
if __name__=='__main__':
    N=sorted(n for n in zipfile.ZipFile(H.parent/'outside/pv01/PV01.zip').namelist() if n.endswith('.bmp') and '_label' not in n)
    with Pool(4) as p: R=p.map(one,N,chunksize=20)
    S=np.array([b[1:3] for _,bs in R for b in bs])*.1; print(len(S),'groups with a module grid; median module step',np.median(S,0).round(2),'m'); h,e=np.histogram(S[:,0],np.arange(.5,1.4,.1)); print('short side',dict(zip(e.round(1),h.tolist())))
    o=[]
    for i in range(0,len(R),12):
        P=[b for _,bs in R[i:i+12] for b in bs]
        if P: f=fit(P); o.append((f[0]/.1-1 if f[0] else None,f[1],f[2]))
    t=[x for x in o if x[0] is not None and x[1]>=5 and x[2]>=1.2]; E=np.array([x[0] for x in t]); print(len(o),'sets,',len(t),'trusted; within 6%',np.mean(abs(E)<.06).round(2),'within 10%',np.mean(abs(E)<.1).round(2),'median',np.median(E).round(3),'worst',E[np.argmax(abs(E))].round(2)); print(sorted((100*E).round().astype(int).tolist()))

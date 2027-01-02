"""How big are single outlined groups, in metres, where the module grid confirms the photo scale? And how big is a pair of neighbours on one roof?"""
import json,cv2,numpy as np
from trust import *
import grid
ok={k:fit([p for p in o])[0]/g for kind,k,g,o in [(kd,k,g,o) for kd in('drone',) for k,g,n,o in J[kd]] if len(o)>=5 and (f:=fit(o))[1]>=5 and f[2]>=1.2}
out={}
for k,r in ok.items():
    z=np.load(f'../factor-y/drone/{k}.npz'); h,w=z['shape']; m=np.unpackbits(z['m'])[:h*w].reshape(h,w); cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); u=.15*r; R=[]
    for c in cs:
        a=cv2.contourArea(c)*u*u
        if 15<a<200: (x,y),(p,q),t=cv2.minAreaRect(c); R.append((x*u,y*u,max(p,q)*u,min(p,q)*u,a,c))
    for i,A in enumerate(R):
        out.setdefault(grid.site(k),[]).append((A[2],A[3],A[4]))
        best=None
        for j,B in enumerate(R):
            if i==j: continue
            d=np.hypot(A[0]-B[0],A[1]-B[1])
            if d<11 and (best is None or d<best[0]): best=(d,B)
        if best:
            (_,(p,q),_)=cv2.minAreaRect(np.vstack([A[5],best[1][5]])); fill=(A[4]+best[1][4])/(p*q*u*u)
            if fill>.72: out.setdefault(grid.site(k)+' pair',[]).append((max(p,q)*u,min(p,q)*u,p*q*u*u))
for s,v in out.items(): a=np.array(v); print(f'{s:11s} n={len(a):4d} median {np.median(a[:,0]):.1f} x {np.median(a[:,1]):.1f} m, area {np.median(a[:,2]):.0f} m2 (middle half {np.percentile(a[:,2],25):.0f}-{np.percentile(a[:,2],75):.0f})')

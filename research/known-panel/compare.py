"""Match straightened roofs to the same roofs in the straight-down photo (turn + shift only, no scaling) and compare areas."""
import json,cv2,numpy as np
def load(t):
    J=json.load(open(f'o{t}.json')); g=J['meta']['affine'][0]; R=[]
    for r in J['features']:
        p=np.array(r[0],np.float32)*g; (x,y),_,_=cv2.minAreaRect(p); R.append((x,y,cv2.contourArea(p)))
    return np.array(R)
B=load(0); rel=[]
for t in(25,40,55):
    A=load(t); best=None
    for i in range(len(A)):
        for j in range(len(A)):
            if i==j: continue
            for k in range(len(B)):
                for l in range(len(B)):
                    if k==l: continue
                    a=complex(*(A[j,:2]-A[i,:2])); b=complex(*(B[l,:2]-B[k,:2]))
                    if abs(a)<15 or abs(abs(a)/abs(b)-1)>.06: continue
                    r=b/a/abs(b/a); P=(A[:,0]+1j*A[:,1]-complex(*A[i,:2]))*r+complex(*B[k,:2]); d=abs(P[:,None]-(B[:,0]+1j*B[:,1])[None]); n=(d.min(1)<1.5).sum(); s=(n,-d.min(1)[d.min(1)<1.5].sum())
                    if best is None or s>best[0]: best=(s,d)
    d=best[1]; m=[(i,d[i].argmin()) for i in range(len(A)) if d[i].min()<1.5]; e=np.array([A[i,2]/B[j,2]-1 for i,j in m if B[j,2]>20]); tot=sum(A[i,2] for i,j in m)/sum(B[j,2] for i,j in m)-1
    rel+=list(e); print(f'{t} deg: {len(m)} roofs matched, total {100*tot:+.1f}%, per group median |error| {100*np.median(abs(e)):.1f}%, worst {100*abs(e).max():.1f}%')

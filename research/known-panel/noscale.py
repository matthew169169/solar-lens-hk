"""Pretend the photo has no scale: scan at a 1,536 px long edge (then 768 / 3072 if that fails), read the module grid, compare with the height scale."""
import sys,json,cv2,numpy as np
sys.path.insert(0,'../factor-y'); import yolo,prob,grid,free
from trustfit import fit
part,parts=int(sys.argv[1]),int(sys.argv[2]); J=json.load(open('peaks.json')); G={k:g for k,g,*_ in J['drone']}; G.update({'0645':.0127,'0648':.0306,'0649':.0308,'0650':.0305})
ks=sorted(G)[::3]+['0645','0648','0649','0650']; ks=sorted(set(ks))[part::parts]; m=yolo.session()
def attempt(im,edge):
    H,W=im.shape[:2]; s=min(1,edge/max(H,W)); rgb=cv2.cvtColor(cv2.resize(im,(round(W*s),round(H*s)),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2RGB); p=prob.probs(m,rgb,(.35,))[0]
    q=cv2.resize((p>.5).astype(np.uint8),(W,H),interpolation=cv2.INTER_NEAREST); cs,_=cv2.findContours(q,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); px=(.15/ (1/s))**-2
    P=[b for c in cs if cv2.contourArea(c)>44/s/s and (r:=free.region(im,c)) and (b:=free.best_pair(*r))]
    return fit(P)+(len(P),len(cs)) if P else (0,0,0,0,0,len(cs))
for k in ks:
    im=cv2.imread(str(next((grid.S/'flight-data').glob(f'*/DJI_{k}.JPG')))); out=[]
    for e in(1536,768,3072):
        a=attempt(im,e); ok=a[1]>=5 and a[2]>=1.2; out.append((e,round(100*(a[0]/G[k]-1)) if a[0] else None,a[1],round(a[2],2),bool(ok)))
        if ok: break
    print(json.dumps([k,G[k],out]),flush=True)

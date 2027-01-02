"""The four 2x digital zoom photos: height scale (corrected for zoom) against the solar-module ruler."""
import sys,re,cv2,numpy as np
sys.path.insert(0,'../factor-y'); import yolo,prob,grid,free
from trustfit import fit
m=yolo.session()
for k in('0645','0648','0649','0650'):
    f=next((grid.S/'flight-data').glob(f'*/DJI_{k}.JPG')); rel=float(re.search(rb'RelativeAltitude="([^"]*)"',open(f,'rb').read(300000)).group(1)); g=(rel-30)*grid.K/2
    im=cv2.imread(str(f)); H,W=im.shape[:2]; s=g/.15; rgb=cv2.cvtColor(cv2.resize(im,(round(W*s),round(H*s)),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2RGB); p=prob.probs(m,rgb,(.35,))[0]
    q=cv2.resize((p>.5).astype(np.uint8),(W,H),interpolation=cv2.INTER_NEAREST); cs,_=cv2.findContours(q,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); pairs=[]; big=[]
    for c in cs:
        if cv2.contourArea(c)*g*g<8: continue
        (_,(w,h),_)=cv2.minAreaRect(c); big.append((round(max(w,h)*g,1),round(min(w,h)*g,1))); r=free.region(im,c); b=r and free.best_pair(*r)
        if b: pairs.append(b)
    e=fit(pairs) if pairs else None
    print(k,f'size {W}x{H} height scale/2 {g:.4f}','modules '+(f'{e[0]:.4f} ({100*(e[0]/g-1):+.0f}%) matched {e[1]}/{len(pairs)} margin {e[2]:.2f}' if e else 'none'),'groups (m):',sorted(big,reverse=True)[:9])

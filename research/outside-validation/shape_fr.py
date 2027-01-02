"""Independent check of the shape rule: French Google photos at their true scale, in sets of 12; hand outlines."""
import json,math,cv2,numpy as np,random
from multiprocessing import Pool
from modules_out import H,free
from trustfit import fit
from latitude import LAT
D=H.parent/'outside/bdappv-images'; M=json.load(open(D/'pick.json'))
def one(m):
    i=m['identifiant']; im=cv2.imread(str(D/f'google_img_{i}.png')); l=(cv2.imread(str(D/f'google_mask_{i}.png'),0)>0).astype(np.uint8); g=.149291*math.cos(math.radians(LAT.get(m['departement'].zfill(2),46.5))); cs,_=cv2.findContours(l,0,cv2.CHAIN_APPROX_NONE)
    return g,[b for c in cs if cv2.contourArea(c)>400 and (r:=free.region(im,c)) and (b:=free.best_pair(*r))]
if __name__=='__main__':
    with Pool(4) as p: R=[x for x in p.map(one,M,chunksize=10) if x[1]]
    print(len(R),'photos with a module grid'); S=np.array([(b[1]*g,b[2]*g) for g,B in R for b in B]); print('median step',np.median(S,0).round(2),'shape quartiles',np.percentile(S[:,1]/S[:,0],[25,50,75]).round(2)); ok=[];no=[]; n=0
    for seed in range(40):  # random sets of 12 photos, each brought to one common scale
        random.seed(seed); q=R[:]; random.shuffle(q)
        for k in range(0,len(q)-11,12):
            P=[(b[0],b[1]*g/.1,b[2]*g/.1) for g,B in q[k:k+12] for b in B]; n+=1
            f=fit(P)
            if f[1]>=5 and f[2]>=1.2: r=float(np.median([b[2]/b[1] for b in P])); (ok if 1.58<=r<=1.76 else no).append(100*(f[0]/.1-1))
    for t,e in(('shape normal (accepted)',ok),('shape not normal (now refused)',no)): e=np.array(e); print(t,len(e),'of',n,'sets;',f'within 10%: {np.mean(abs(e)<=10):.2f}, median {np.median(e):+.0f}%, 90% range {np.percentile(e,[5,95]).round()}' if len(e) else '')
    # shape of real groups by roof tilt

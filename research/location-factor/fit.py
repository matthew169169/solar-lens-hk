"""Final Y per location: real panel area (reviewed) / area YOLO outlines, on the current survey, with leave-out tests."""
import json, sys
from multiprocessing import Pool
import cv2, numpy as np
from sheets import SITES, D
from truth import load
G=.15; W,H=5000,4000; EX=json.load(open('decisions_extra.json')); CUT={'0.15':0,'0.25':1,'0.35':2,'0.5':3}
def maps(name):
    t=load(name); f=lambda a: cv2.resize(a.astype(np.float32),(W,H),interpolation=cv2.INTER_AREA)
    T=f(t['truth']*np.where(t['share']>0,t['share'],1)); U=f(t['unsure'])>0
    lab=np.load(f'review2/extra-{name}/lab.npz')['lab']; T=np.maximum(T,np.isin(lab,EX['accept'].get(name,[])).astype(np.float32)); U|=cv2.dilate(np.isin(lab,EX['unsure'].get(name,[])).astype(np.uint8),np.ones((5,5),np.uint8))>0
    P=np.load(f'prob/{SITES[name]}.npz')['p']; out={}
    for c,k in CUT.items():
        n,l,s,_=cv2.connectedComponentsWithStats((P[k]>127).astype(np.uint8),connectivity=4); keep=s[:,4]>=1/G**2; keep[0]=False; out[c]=keep[l]&~U
    T[U]=0
    return T,out
def one(name):
    T,M=maps(name); r={'truth':float(T.sum()*G*G)}
    for c,m in M.items():
        det=float(m.sum()*G*G); tp=float(T[m].sum()*G*G); r[c]=dict(det=det,tp=tp,P=tp/det,R=tp/r['truth'],Y=r['truth']/det)
        # Y of 5 x 4 tiles of 150 m: how well does the location's own Y (from the other tiles) predict each tile's real area?
        a=T.reshape(4,1000,5,1000).sum((1,3))*G*G; b=m.reshape(4,1000,5,1000).sum((1,3))*G*G
        r[c]['tiles']=[[float(x),float(y)] for x,y in zip(a.ravel(),b.ravel())]
    return name,r
if __name__=='__main__':
    with Pool(4) as p: R=dict(p.map(one,SITES,chunksize=1))
    json.dump(R,open('fit.json','w'),indent=1); rng=np.random.default_rng(1)
    for c in CUT:
        print('cutoff',c)
        for n in SITES:
            r=R[n]; d=r[c]; t=np.array(d['tiles']); boot=[(lambda q:q[:,0].sum()/max(1,q[:,1].sum()))(t[rng.integers(0,20,20)]) for _ in range(2000)]
            halves=[]  # fit on half the tiles, predict the total of the other half
            for _ in range(400):
                q=rng.permutation(20); a,b=t[q[:10]],t[q[10:]]
                if a[:,1].sum()>0 and b[:,0].sum()>50: halves.append(abs(b[:,1].sum()*a[:,0].sum()/a[:,1].sum()/b[:,0].sum()-1))
            d['ci']=[float(v) for v in np.percentile(boot,[2.5,97.5])]; d['half_err']=float(np.median(halves)); 
            others=[m for m in SITES if m!=n]; gy=np.median([R[m][c]['Y'] for m in others]); d['raw_err']=1/d['Y']-1; d['general_err']=gy/d['Y']-1
            if c in('0.35','0.5'): print(f"  {n:13s} real {r['truth']:6.0f} YOLO {d['det']:6.0f} P {d['P']:.2f} R {d['R']:.2f} Y {d['Y']:.3f} CI {d['ci'][0]:.2f}-{d['ci'][1]:.2f}  no factor {100*d['raw_err']:+5.1f}%  other places' Y {100*d['general_err']:+5.1f}%  half-split err {100*d['half_err']:.1f}%")
        ys=[R[n][c]['Y'] for n in SITES]; ex=[R[n][c] for n in SITES if n!='sheko']
        print('  median Y %.3f  mean P %.3f mean R %.3f (excl Wan Chai)  mean |half err| %.3f mean |raw| %.3f'%(np.median(ys),np.mean([e['P'] for e in ex]),np.mean([e['R'] for e in ex]),np.mean([R[n][c]['half_err'] for n in SITES]),np.mean([abs(R[n][c]['raw_err']) for n in SITES])))
    json.dump(R,open('fit.json','w'),indent=1)

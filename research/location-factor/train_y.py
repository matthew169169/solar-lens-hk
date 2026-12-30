"""Collect training data for Y: real panel area (panel groups x 13 x 8 m) and YOLO's outlined area, per 150 m survey block and per drone photo."""
import json
from multiprocessing import Pool
from pathlib import Path
import cv2, numpy as np
from yolo import REPO, SOLAR
import train_pseudo as tp
from sheets import SITES
from fit import maps
GAP=1.5; LO,HI=5,200; F=json.load(open(REPO/'research/hly/field-checks.json')); MARK={k.zfill(4):n for f in ('hly_2026_11_12','tmt_taipo_2026_11_16') for k,n in F[f]['groups'].items()}
L=Path('../claude-labels'); DEC=json.load(open(L/'decisions.json'))
def groups(m,g,gap=GAP):
    """Panel groups: outlines on one roof joined when closer than gap metres. Returns areas (m2) and centres (px)."""
    r=int(round(gap/2/g)); j=cv2.dilate(m.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1))) if r else m.astype(np.uint8)
    n,l,_,c=cv2.connectedComponentsWithStats(j,connectivity=8); return np.bincount(l[m>0],minlength=n)[1:]*g*g,c[1:]
def tally(a):  # one group = one known panel; above 200 m2 it is a continuous array and counts at its own checked area
    a=np.asarray(a); return int(((a>=LO)&(a<=HI)).sum()),float(a[a>HI].sum())
def survey(s):
    T,M=maps(s); m=M['0.35']; a,c=groups(T>=.5,.15); b=[]
    for y in range(4):
        for x in range(5):
            q=(c[:,0]//1000==x)&(c[:,1]//1000==y); n,big=tally(a[q]); b.append([n,big,float(m[y*1000:(y+1)*1000,x*1000:(x+1)*1000].sum()*.15**2)])
    return s,b
def photo(p):
    k=p.stem; z=np.load(p); h,w=z['shape']; g=float(z['g']); q=np.unpackbits(z['m'])[:h*w].reshape(h,w); n,l,st,_=cv2.connectedComponentsWithStats(q); keep=st[:,4]>=1/g**2; keep[0]=False; q=keep[l]
    r=dict(key=k,site='honglokyuen' if k<'0585' else 'taipo' if k>='0617' else 'tmt',yolo=float(q.sum()*g*g),marked=MARK.get(k),height=round(g/3.6052e-4*w/4000))
    f=L/('hly' if k<'0585' else 'tmt')/f'{k}.npz'
    if k in DEC and f.exists():
        lab=np.load(f)['labels']; d=DEC[k]; acc=[i for i in np.unique(lab)[1:] if i not in d['reject'] and i not in d['unsure']]
        t=cv2.resize(np.isin(lab,acc).astype(np.float32),(w,h),interpolation=cv2.INTER_AREA)>=.5; r['reviewed']={str(gap):tally(groups(t,g,gap)[0]) for gap in (0,.5,1,1.5)}
    return r
if __name__=='__main__':
    ph=[p for p in sorted(Path('drone').glob('*.npz')) if not p.name.startswith('._')]
    with Pool(5) as p: S=dict(p.imap_unordered(survey,SITES)); D=p.map(photo,ph,chunksize=8)
    json.dump(dict(blocks={s:S[s] for s in SITES},photos=D),open('train-y.json','w'))
    for s in SITES:
        b=np.array(S[s]); print(f"{s:13s} panels {b[:,0].sum():4.0f} large {b[:,1].sum():6.0f} YOLO {b[:,2].sum():6.0f}  Y {(b[:,0].sum()*104+b[:,1].sum())/b[:,2].sum():.2f}")
    for s in ('honglokyuen','tmt','taipo'):
        r=[x for x in D if x['site']==s]; m=[x for x in r if x['marked']]; v=[x for x in r if 'reviewed' in x]; both=[x for x in m if 'reviewed' in x]
        print(s,'photos',len(r),'| marked:',sum(x['marked'] for x in m),'YOLO',round(sum(x['yolo'] for x in m)),'Y',m and round(sum(x['marked'] for x in m)*104/sum(x['yolo'] for x in m),2),'| reviewed',len(v),{g:round(sum(x['reviewed'][g][0]*104+x['reviewed'][g][1] for x in v)/sum(x['yolo'] for x in v),2) for g in('0','0.5','1','1.5')},'| reviewed vs marked count',{g:(sum(x['reviewed'][g][0] for x in both),sum(x['marked'] for x in both)) for g in('0','0.5','1','1.5')} if both else '')

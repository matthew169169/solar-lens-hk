"""Image size of one panel group. Nearby YOLO outlines on one roof are joined, then checked against the field-sheet counts."""
import json, sys
from multiprocessing import Pool
import cv2, numpy as np
from yolo import REPO
from sheets import SITES
from fit import maps
F=json.load(open(REPO/'research/hly/field-checks.json')); SHEET={**F['hly_2026_11_12']['groups'],**F['tmt_taipo_2026_11_16']['groups']}
GAPS=(0,.5,1,1.5,2,3,4); MIN=(1,5,10)
def groups(m,g,gap):
    """Areas (m2) of outlines joined when closer than gap metres."""
    r=int(round(gap/2/g)); j=cv2.dilate(m.astype(np.uint8),cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,2*r+1))) if r else m.astype(np.uint8)
    n,l=cv2.connectedComponents(j,connectivity=8); return np.bincount(l[m>0],minlength=n)[1:]*g*g
def photo(k):
    z=np.load(f'drone/{k}.npz'); h,w=z['shape']; g=float(z['g']); m=np.unpackbits(z['m'])[:h*w].reshape(h,w)
    return k,{gap:groups(m,g,gap).tolist() for gap in GAPS}
def survey(s):
    T,M=maps(s); m=M['0.35']; n,l=cv2.connectedComponents(m.astype(np.uint8),connectivity=8); t=np.bincount(l.ravel(),T.ravel(),n); a=np.bincount(l.ravel(),minlength=n)
    keep=t/np.maximum(a,1)>=.5; keep[0]=False; ok=keep[l]  # only outlines that are solar
    return s,{gap:groups(ok,.15,gap).tolist() for gap in GAPS}
if __name__=='__main__':
    with Pool(4) as p: D=dict(p.map(photo,[k.zfill(4) for k in SHEET])); S=dict(p.imap_unordered(survey,SITES))
    json.dump(dict(photos=D,surveys=S),open('panelsize-raw.json','w'))
    for lo in MIN:
        for gap in GAPS:
            row=[]
            for name,ks in (('HLY',F['hly_2026_11_12']['groups']),('TMT',F['tmt_taipo_2026_11_16']['groups'])):
                c=[(sum(a>=lo for a in D[k.zfill(4)][gap]),n) for k,n in ks.items()]; row.append(f"{name} found {sum(x for x,_ in c)} of {sum(n for _,n in c)}, per-photo err {100*np.mean([abs(x/n-1) for x,n in c]):.0f}%")
            print(f'min {lo:2d} m2 gap {gap:3}: ',' | '.join(row))

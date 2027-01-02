"""Score the detector and the area on outside photos."""
import json,glob,math,re,sys
import numpy as np
from pathlib import Path
H=Path(__file__).resolve().parent; OUT=H.parent/'outside'; rng=np.random.default_rng(0)
def rows(s): return [r for p in sorted(glob.glob(str(H/f'{s}-[0-9].jsonl'))) for l in open(p) if (r:=json.loads(l))['label_px']>0]
def ci(f,n,B=1000): v=[f(rng.integers(0,n,n)) for _ in range(B)]; return np.percentile(v,[2.5,97.5])
def table(R,title):
    print(f'\n{title}: {len(R)} photos'); L=np.array([r['label_px'] for r in R],float)
    for k in R[0]['r']:
        P,I=np.array([r['r'][k] for r in R],float).T; u=L+P-I; iou=I.sum()/u.sum(); a=ci(lambda i:P[i].sum()/L[i].sum(),len(R)) if k=='0.15/0.35' else (0,0)
        print(f"  {k:9} IoU {iou:.3f}  correct {I.sum()/max(P.sum(),1):.3f}  covered {I.sum()/L.sum():.3f}  area found/true {P.sum()/L.sum():.3f}"+(f' ({a[0]:.2f}-{a[1]:.2f})' if a[0] else '')+f"  photos found {np.mean(I>=.25*L):.3f}  one-photo area error, median of found {np.median(abs(P/L-1)[I>=.25*L]):.3f}")
if __name__=='__main__':
    if (R:=rows('pv01')):
        table(R,'China drone photos, 0.1 m')
        K={}
        for r in R: K.setdefault(re.sub(r'.*/','',r['id'].rsplit('/',1)[0]) if '/' in r['id'] else r['id'][:9],[]).append(r)
        for k,v in K.items():
            P,I=np.array([x['r']['0.15/0.35'] for x in v],float).T; L=np.array([x['label_px'] for x in v],float); print('   ',k,len(v),'photos  IoU',round(I.sum()/(L+P-I).sum(),3),'area found/true',round(P.sum()/L.sum(),3),'found',round(np.mean(I>=.25*L),2))
    G={r['id']:r for r in rows('google')}; N={r['id']:r for r in rows('ign')}
    if G: table(list(G.values()),'France, Google 0.1 m')
    if N: table(list(N.values()),'France, IGN 0.2 m')

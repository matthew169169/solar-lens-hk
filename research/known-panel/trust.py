import json,numpy as np
from gridfit import CAT
import sys
from free import best_pair
J=json.load(open('peaks.json')); SHARE=float(sys.argv[1]) if len(sys.argv)>1 else .6
for kind in J:
    for row in J[kind]: row[3]=[p for a in row[3] if (p:=best_pair(a[0],a[1],SHARE))]
G=np.linspace(np.log(.002),np.log(.4),2700); SIG=.025
def fit(pairs):
    P=np.log(np.array([[a,b] for _,a,b in pairs])); w=np.array([min(p[0],1.5) for p in pairs]); d=P[None,:,None,:]+G[:,None,None,None]-CAT[None,None]; s=np.exp(-(d**2).sum(-1)/(2*SIG**2)).max(-1); sc=(s*w).sum(1); i=sc.argmax(); far=np.abs(G-G[i])>.05; second=sc[far].max()
    return np.exp(G[i]),(s[i]>.3).sum(),sc[i]/max(second,1e-6),sc[i]/w.sum()
R=[]
for kind in('surveys','drone'):
    for k,g,n,o in J[kind]:
        if not o: continue
        e,m,r,f=fit(o); R.append((kind,k,e/g-1,m,r,f,len(o)))
        if kind=='surveys': print(f'{k:13s} {100*(e/g-1):+.1f}% matched {m}/{len(o)} margin {r:.2f} share {f:.2f}')
a=np.array([x[2] for x in R]); m=np.array([x[3] for x in R]); r=np.array([x[4] for x in R])
for mm in(3,4,5,6,8,10):
    for rr in(1,1.1,1.2,1.3,1.5):
        q=(m>=mm)&(r>=rr); print(f'matched>={mm} margin>={rr}: {q.sum():3d} photos, within 6%: {100*(abs(a[q])<.06).mean():.0f}%, within 10%: {100*(abs(a[q])<.1).mean():.0f}%, worst {100*abs(a[q]).max():.0f}%')
print('failures with 4+ matches:'); [print(x[1],f'{100*x[2]:+.0f}%',f'matched {x[3]}/{x[6]} margin {x[4]:.2f} share {x[5]:.2f}') for x in R if x[3]>=4 and abs(x[2])>.08]

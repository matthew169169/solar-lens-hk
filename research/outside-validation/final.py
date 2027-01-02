"""The real app build on every outside photo: found or missed, area against the outlines and the recorded sizes, and which Y fits."""
import re,json,math,glob
import numpy as np
from score import rows,OUT,ci
from latitude import LAT
M={m['identifiant']:m for m in json.load(open(OUT/'bdappv-images/pick.json'))}; A={}
for f in sorted(glob.glob('app-[0-9].txt')):
    for l in open(f):
        m=re.match(r'(\S+)\.tif: (\w+)(?:.*?, ([\d.]+) m²)?',l)
        if m: A[m[1]]=float(m[3] or 0) if m[2]=='scanned' else None
print(len(A),'photos scanned;',sum(v is None for v in A.values()),'failed')
def boot(P,T): return ci(lambda i:P[i].sum()/T[i].sum(),len(P))
Ys={}
for s,pre,name in(('google','go-','France, Google'),('ign','ig-','France, IGN'),('pv01','cn-','China, drone')):
    R=rows(s); P=[];L=[];S=[];T=[];K=[]
    for r in R:
        i=r['id'] if s!='pv01' else r['id'].split('/')[-1][:-4]; a=A.get(pre+i)
        if a is None: continue
        g=.1 if s=='pv01' else .2 if s=='ign' else .149291*math.cos(math.radians(LAT.get(M[i]['departement'].zfill(2),46.5)))
        P.append(a); L.append(r['label_px']*g*g); K.append(r['id'].split('/')[1][13:] if s=='pv01' else ''); T.append(r['touch']); S.append(float(M[i]['surface'])*math.cos(math.radians(float(M[i]['tilt']))) if s!='pv01' else np.nan)
    P,L,S,T=map(np.array,(P,L,S,T)); K=np.array(K); big=L>=4; f=P>.25*L; c=boot(P,L)
    print(f'\n{name}: {len(P)} photos; found {100*np.mean(f[big]):.0f}% of {big.sum()} photos with at least 4 m2; app/hand outline total {P.sum()/L.sum():.3f} ({c[0]:.2f}-{c[1]:.2f}); found only: total {P[f].sum()/L[f].sum():.3f} median {np.median((P/L)[f]):.3f}')
    for k in np.unique(K):
        if k: q=K==k; print('  ',k,q.sum(),'found',f'{100*np.mean(f[q&big]):.0f}%','app/hand total',round(P[q].sum()/L[q].sum(),3),'found only',round(P[q&f].sum()/L[q&f].sum(),3))
    if s!='pv01':
        w=~T; c=boot(P[w],S[w]); wf=w&f; print(f'   against recorded size ({w.sum()} whole): app/recorded total {P[w].sum()/S[w].sum():.3f} ({c[0]:.2f}-{c[1]:.2f}); found: total {P[wf].sum()/S[wf].sum():.3f} median {np.median((P/S)[wf]):.3f}; hand/recorded {L[w].sum()/S[w].sum():.3f}')
        for y in(1,.97,.9,2.06): e=abs(y*P[wf]/S[wf]-1); print(f'     Y {y}: one roof typically {100*np.median(e):.0f}% off, within 25% {100*np.mean(e<.25):.0f}%; total {100*(y*P[w].sum()/S[w].sum()-1):+.0f}%')
        Ys[name]=S[w].sum()/P[w].sum()
    else: Ys[name]=L.sum()/P.sum()
Ys['HAECO hangars (8,200 panels)']=(2200*1.16*2.31+6000*1.095*2.195)/(5950+7025+6611)
print('\nY that would make each total right:',{k:round(float(v),2) for k,v in Ys.items()},' geometric mean',round(float(np.exp(np.mean(np.log(list(Ys.values()))))),2))

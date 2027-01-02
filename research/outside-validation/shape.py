"""Does the seen module shape (long / short) tell safe scales from wrong ones? Hong Kong (known scale) and China."""
import sys,json,zipfile,numpy as np
from multiprocessing import Pool
from modules_out import *
import free
from trustfit import fit
def line(src,P,g):
    if len(P)<5: return
    f=fit(P)
    if f[1]>=5 and f[2]>=1.2: r=np.array([b[2]/b[1] for b in P]); return src,round(100*(f[0]/g-1)),round(float(np.median(r)),2),f[1]
if __name__=='__main__':
    O=[]; J=json.load(open(H.parent/'ruler/peaks.json'))
    for k,g,n,Q in J['drone']+J['surveys']:
        P=[b for q in Q if (b:=free.best_pair([tuple(x) for x in q[0]],[tuple(x) for x in q[1]]))]; x=line('HK '+str(k),P,g); O+=[x] if x else []
    N=sorted(n for n in zipfile.ZipFile(H.parent/'outside/pv01/PV01.zip').namelist() if n.endswith('.bmp') and '_label' not in n)
    with Pool(4) as p: R=p.map(one,N,chunksize=20)
    for i in range(0,len(R),12):
        x=line('CN',[b for _,bs in R[i:i+12] for b in bs],.1); O+=[x] if x else []
    for s in('HK','CN'):
        print(s); Q=[o for o in O if o[0].startswith(s)]
        for a,b in((1.4,1.58),(1.58,1.76),(1.76,1.9),(1.9,2.2)):
            e=[o[1] for o in Q if a<=o[2]<b]; print(f'  shape {a}-{b}: {len(e)} trusted, within 10%: {sum(abs(x)<=10 for x in e)}, errors %',sorted(e))

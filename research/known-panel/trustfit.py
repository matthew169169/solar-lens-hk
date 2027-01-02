import numpy as np
from gridfit import CAT
G=np.linspace(np.log(.002),np.log(.4),2700); SIG=.025
def fit(pairs):
    P=np.log(np.array([[a,b] for _,a,b in pairs])); w=np.array([min(p[0],1.5) for p in pairs]); d=P[None,:,None,:]+G[:,None,None,None]-CAT[None,None]; s=np.exp(-(d**2).sum(-1)/(2*SIG**2)).max(-1); sc=(s*w).sum(1); i=sc.argmax(); far=np.abs(G-G[i])>.05; second=sc[far].max()
    return float(np.exp(G[i])),int((s[i]>.3).sum()),float(sc[i]/max(second,1e-6)),float(sc[i]/w.sum())

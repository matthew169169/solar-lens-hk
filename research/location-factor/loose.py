"""How much larger are the December review outlines (union of three detectors at low cutoffs) than hand traces?"""
from yolo import SOLAR, REPO
import json, sys
from multiprocessing import Pool
from pathlib import Path
import cv2, numpy as np, onnxruntime as ort
import yolo, train_pseudo as tp
PUB=lambda f: REPO/('public/models' if f=='solar.onnx' else 'research/hly/models')/f; TR={k:(r,m) for k,(r,m,_) in tp.read_frames((SOLAR/'flight-data/HLY')).items()}
def one(k):
    cv2.setNumThreads(1); so=ort.SessionOptions(); so.intra_op_num_threads=1; ss=lambda f: ort.InferenceSession(str(PUB(f)),so,providers=['CPUExecutionProvider'])
    rgb,t=TR[k]; u=tp.aerial_mask(ss('solar.onnx'),rgb,.2)
    for f in('hly-v1.onnx','hly-v3.onnx'): u|=tp.drone_mask(ss(f),rgb,.3,True)
    u,_=tp.keep_regions(u,60); n,l,s,_=cv2.connectedComponentsWithStats(u,connectivity=4); a=b=0
    for i in range(1,n):
        c=l==i; o=int((t[c]>0).sum())
        if o/s[i,4]>.4: a+=int(s[i,4]); 
    keep=np.isin(l,[i for i in range(1,n) if (t[l==i]>0).mean()>.4]); near=cv2.dilate(keep.astype(np.uint8),np.ones((7,7),np.uint8))>0
    return k,int(keep.sum()),int((t[near]>0).sum()),int((t>0).sum())
if __name__=='__main__':
    with Pool(4) as p: R=p.map(one,TR,chunksize=1)
    for r in R: print(r[0],'accepted-style outline / trace',round(r[1]/r[2],3),'traced panels reached',round(r[2]/r[3],3))
    A=np.array([r[1:] for r in R]).sum(0); f=A[0]/A[2]; print('outline looseness',round(A[0]/A[1],3),'net area vs all traces',round(f,3))
    fit=json.load(open('fit.json')); rows=json.load(open('dronetruth.json')); out={}
    for s in('honglokyuen','tmt','taipo'):
        q=[x for x in rows if x['site']==s and x['src']=='reviewed']; a=sum(x['real'] for x in q)/(A[0]/A[1]); b=sum(x['yolo'] for x in q); tr=[x for x in rows if x['site']==s and x['src']=='traced']
        yr=a/b; yt=sum(x['real'] for x in tr)/sum(x['yolo'] for x in tr) if tr else None; ys=fit[s]['0.35']['Y']; yd=yt if yt else yr
        y=float(np.sqrt(ys*yd)); out[s]=dict(survey=ys,drone_reviewed=yr,drone_traced=yt,pooled=y); print(s,'survey Y',round(ys,3),'drone Y reviewed (outline-corrected)',round(yr,3),'traced',yt and round(yt,3),'-> one Y',round(y,3),'| survey error',f'{100*(y/ys-1):+.1f}%','drone error',f'{100*(y/yd-1):+.1f}%')
    json.dump(dict(looseness=A[0]/A[1],sites=out),open('pooled.json','w'),indent=1,default=float)

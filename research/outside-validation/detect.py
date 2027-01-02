"""Run the app's detector on outside photos at several resolutions and score cutoffs; save one row per photo.
detect.py <set: google|ign|pv01> <part> <parts>"""
import sys,json
from pathlib import Path
HERE=Path(__file__).resolve().parent; SOLAR=HERE.parents[1]; OUT=HERE.parent/'outside'
sys.path[:0]=[str(SOLAR/'solar-web/research/location-factor'),str(SOLAR/'solar-web/research/hly')]
import cv2,numpy as np,yolo
SET,part,parts=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); CUT=(.15,.25,.35,.5); RES=(.1,.15,.2); GSD={'google':.1,'ign':.2,'pv01':.1}[SET]
if SET=='pv01':
    import zipfile; z=zipfile.ZipFile(OUT/'pv01/PV01.zip'); names=sorted(n for n in z.namelist() if n.lower().endswith(('.bmp','.png','.tif','.jpg')) and '_label' not in n and '__MACOSX' not in n)
    dec=lambda n,f: cv2.imdecode(np.frombuffer(z.read(n),np.uint8),f)
    items=[(n,lambda n=n:(dec(n,1),dec(n.rsplit('.',1)[0]+'_label.'+n.rsplit('.',1)[1],0))) for n in names]
else:
    D=OUT/'bdappv-images'; items=[(m['identifiant'],lambda i=m['identifiant']:(cv2.imread(str(D/f'{SET}_img_{i}.png')),cv2.imread(str(D/f'{SET}_mask_{i}.png'),0))) for m in json.load(open(D/'pick.json'))]
S=yolo.session(); f=open(HERE/f'{SET}-{part}.jsonl','w')
for name,load in items[part::parts]:
    im,lab=load(); H,W=im.shape[:2]; lab=(lab>0).astype(np.uint8); row=dict(id=name,w=W,h=H,label_px=int(lab.sum()),touch=bool(lab[0].any() or lab[-1].any() or lab[:,0].any() or lab[:,-1].any()),r={})
    for res in RES:
        s=GSD/res; rgb=cv2.cvtColor(cv2.resize(im,(round(W*s),round(H*s)),interpolation=cv2.INTER_AREA if s<1 else cv2.INTER_LINEAR),cv2.COLOR_BGR2RGB)
        for c,m in zip(CUT,yolo.masks(S,np.ascontiguousarray(rgb),CUT,flips=True)):
            m=yolo.tp.keep_regions(m,1/res/res)[0]; p=cv2.resize(m.astype(np.float32),(W,H),interpolation=cv2.INTER_LINEAR)>=.5
            row['r'][f'{res}/{c}']=[int(p.sum()),int((p&(lab>0)).sum())]
            if res==.15 and c==.35:
                n,_,st,_=cv2.connectedComponentsWithStats(m,connectivity=4); row['groups']=sorted((round(float(a)*res*res,1) for a in st[1:,4]),reverse=True)
    f.write(json.dumps(row)+'\n'); f.flush()
print(SET,part,'done')

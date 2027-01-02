"""Exact copy of the app's averaging, at several agreement levels and score cutoffs. vote.py run <set> | vote.py score"""
import sys,json,math,zipfile,re
from pathlib import Path
H=Path(__file__).resolve().parent; SOLAR=H.parents[1]; OUT=H.parent/'outside'; sys.path[:0]=[str(SOLAR/'solar-web/research/location-factor'),str(SOLAR/'solar-web/research/hly')]
import cv2,numpy as np
AG=(.5,.45,.4,.3,.2); CU=(.15,.25,.35)
def grid(S,im,g,truth):
    import prob; h,w=im.shape[:2]; s=min(1,g/.15); rgb=cv2.cvtColor(cv2.resize(im,(round(w*s),round(h*s)),interpolation=cv2.INTER_AREA) if s<1 else im,cv2.COLOR_BGR2RGB); p=prob.probs(S,np.ascontiguousarray(rgb),CU); m1=(1/(g/s))**2; o={}
    for c,q in zip(CU,p):
        for a in AG:
            m=prob.tp.keep_regions((q>a).astype(np.uint8),m1)[0]; m=cv2.resize(m,(w,h),interpolation=cv2.INTER_NEAREST)>0; o[f'{c}/{a}']=[int(m.sum()),int((m&truth).sum())]
    return o
if __name__=='__main__' and sys.argv[1]=='run':
    import yolo; s=sys.argv[2]; S=yolo.session(); f=open(H/f'vote-{s}.jsonl','w')
    if s=='hk':
        import train_pseudo as tp
        for k,(rgb,t,_) in tp.read_frames(SOLAR/'flight-data/HLY').items():
            b=open(SOLAR/f'flight-data/HLY/DJI_0{k}.JPG','rb').read(200000); rel=float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"',b).group(1)); im=cv2.imread(str(SOLAR/f'flight-data/HLY/DJI_0{k}.JPG')); g=(rel+73)*34.61/96000; t=cv2.resize(t.astype(np.uint8),(im.shape[1],im.shape[0]),interpolation=cv2.INTER_NEAREST)>0
            f.write(json.dumps(dict(id=k,L=int(t.sum()),g=g,r=grid(S,im,g,t)))+'\n'); f.flush()
    elif s=='pv01':
        z=zipfile.ZipFile(OUT/'pv01/PV01.zip'); d=lambda n,c:cv2.imdecode(np.frombuffer(z.read(n),np.uint8),c)
        for n in sorted(n for n in z.namelist() if n.endswith('.bmp') and '_label' not in n):
            t=d(n[:-4]+'_label.bmp',0)>0; f.write(json.dumps(dict(id=n,L=int(t.sum()),g=.1,r=grid(S,d(n,1),.1,t)))+'\n')
    else:
        from latitude import LAT
        for m in json.load(open(OUT/'bdappv-images/pick.json')):
            i=m['identifiant']; g=.2 if s=='ign' else .149291*math.cos(math.radians(LAT.get(m['departement'].zfill(2),46.5))); t=cv2.imread(str(OUT/f'bdappv-images/{s}_mask_{i}.png'),0)>0; f.write(json.dumps(dict(id=i,L=int(t.sum()),g=g,r=grid(S,cv2.imread(str(OUT/f'bdappv-images/{s}_img_{i}.png')),g,t)))+'\n')
elif __name__=='__main__':
    D={s:[json.loads(l) for l in open(H/f'vote-{s}.jsonl')] for s in('google','ign','pv01','hk') if (H/f'vote-{s}.jsonl').exists()}
    def sc(R,k): g=np.array([r['g']**2 for r in R]); P,I=np.array([r['r'][k] for r in R],float).T*g; L=np.array([r['L'] for r in R])*g; b=L>=4; return I.sum()/(L+P-I).sum(),np.mean(I[b]>=.25*L[b]),P.sum()/L.sum(),1-I.sum()/P.sum()
    for name,sl in(('tuning half',slice(0,None,2)),('checking half',slice(1,None,2))):
        print(name,'  IoU/found/area ratio/false share'); 
        for k in D['google'][0]['r']:
            v=[sc(D[s][sl],k) for s in('google','ign','pv01') if s in D]; print(f'  {k:9}','  '.join('%.3f %.2f %.2f %.2f'%x for x in v),'  mean IoU %.3f'%np.mean([x[0] for x in v]))
    if 'hk' in D:
        print('Hong Kong, 8 traced photos'); [print(f'  {k:9}','pooled %.3f %.2f %.2f %.2f'%sc(D['hk'],k),' mean of photos %.3f'%np.mean([sc([r],k)[0] for r in D['hk']])) for k in D['hk'][0]['r']]

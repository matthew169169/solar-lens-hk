"""Second review: (extra) new-detector or HLY-only regions never reviewed on current surveys; (old) all new-detector regions on other dates."""
from yolo import SOLAR, REPO
import json, sys, math
from pathlib import Path
from multiprocessing import Pool
import cv2, numpy as np
from sheets import SITES, D
G=.15; W,H=5000,4000
OLD={'haeco':'2017HAECO','fairviewpark':'2016Fairviewpark','honglokyuen':'2017HongLokYuen','lamma':'2017Lamma','saikung':'2016Saikung','taipo':'2016Taipo','tmt':'2016TMT','yl':'2016YL','cheungchau':'2016cheungchau','ymt':'2017YMT','sheko':'2017sheko',
     'fairview2020':'20200226SA2_B05_2SE16C_Fairview2020','quayside2017':'20170213SA1_B05_11NE17D_Quaryside_2017','quayside2021':'20210128SA1_B05_11NE17D_Quaryside_2021','quayside2025':'20250912SA1_B06_11NE17D_Quaryside_2025'}
def regions(a):
    kind,name=a; stem=SITES[name] if kind=='extra' else OLD[name]
    z=np.load(f'prob/{stem}.npz'); new=z['p'][2]>127
    if kind=='extra':
        from truth import load
        t=load(name); known=cv2.dilate((cv2.resize((t['lab']>0).astype(np.float32),(W,H),interpolation=cv2.INTER_AREA)>.15).astype(np.uint8),np.ones((3,3),np.uint8))>0
        hly=np.unpackbits(z['hly'])[:W*H].reshape(H,W)>0; src=[(new&~known,4,(0,235,255)),(hly&~known&~new,14,(255,0,255))]
    else: src=[(new,1,(0,235,255))]
    lab=np.zeros((H,W),np.int32); rows=[]; full=cv2.imread(f'prob/{stem}.jpg')
    path=next(p for d in ('HK Aerial Photo','flight-data/aerial') for p in (SOLAR/d).glob(stem+'.*') if not p.name.startswith('._'))
    import rasterio
    from rasterio.windows import Window
    tiles=[]
    with rasterio.open(path) as ds:
        f=ds.width/W
        for m,mina,col in src:
            n,l,s,_=cv2.connectedComponentsWithStats(m.astype(np.uint8),connectivity=4)
            for i in sorted(range(1,n),key=lambda i:-s[i,4]):
                if s[i,4]*G*G<mina: break
                q=len(rows)+1; lab[l==i]=q; x,y,bw,bh,ar=s[i]; pad=max(16,int(max(bw,bh)*.25)); x0,y0,x1,y1=max(0,x-pad),max(0,y-pad),min(W,x+bw+pad),min(H,y+bh+pad)
                rows.append(dict(id=q,bbox=[int(v) for v in (x,y,bw,bh)],m2=round(float(ar*G*G),1),src='yolo' if col[0]==0 else 'hly'))
                o=180/max(x1-x0,y1-y0); ow,oh=max(1,int((x1-x0)*o)),max(1,int((y1-y0)*o))
                v=np.moveaxis(ds.read([3,2,1],window=Window(x0*f,y0*f,(x1-x0)*f,(y1-y0)*f),out_shape=(3,oh,ow),resampling=rasterio.enums.Resampling.average if f*(x1-x0)>ow else rasterio.enums.Resampling.cubic),0,2).copy()
                c,_=cv2.findContours(cv2.resize((l[y0:y1,x0:x1]==i).astype(np.float32),(ow,oh)).__gt__(.5).astype(np.uint8),cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE); cv2.drawContours(v,c,-1,col,1)
                t=np.full((182,182,3),40,np.uint8); t[1:1+oh,1:1+ow]=v[:180,:180]; cv2.rectangle(t,(0,0),(11*len(str(q))+6,17),(0,0,0),-1); cv2.putText(t,str(q),(2,13),cv2.FONT_HERSHEY_SIMPLEX,.46,(255,255,255),1,cv2.LINE_AA); tiles.append(t)
    out=Path(f'review2/{kind}-{name}'); out.mkdir(parents=True,exist_ok=True); np.savez_compressed(out/'lab.npz',lab=lab.astype(np.uint16)); json.dump(rows,open(out/'rows.json','w'))
    return kind,name,tiles,sum(r['m2'] for r in rows)
if __name__=='__main__':
    kind=sys.argv[1]; names=sys.argv[2:] or list(SITES if kind=='extra' else OLD)
    with Pool(5) as p: R=p.map(regions,[(kind,n) for n in names],chunksize=1)
    # one combined run of sheets, each site starting on a labelled row
    k=0; page=[]; cap=[]
    def flush():
        global k
        if not page: return
        k+=1; s=np.full((len(page)*184,8*184,3),255,np.uint8)
        for r,row in enumerate(page):
            for c,t in enumerate(row): s[r*184:r*184+182,c*184:c*184+182]=t
        cv2.imwrite(f'review2/{kind}-{k:02d}.jpg',s,[cv2.IMWRITE_JPEG_QUALITY,80]); page.clear()
    for kd,name,tiles,a in R:
        print(name,len(tiles),'regions',round(a),'m2')
        for i in range(0,len(tiles),8):
            row=tiles[i:i+8]; cv2.putText(row[0],name[:14],(3,176),cv2.FONT_HERSHEY_SIMPLEX,.5,(60,60,255),1,cv2.LINE_AA); page.append(row)
            if len(page)==6: flush()
    flush(); print('sheets',k)

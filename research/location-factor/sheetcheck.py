"""Panel-group size on the field-sheet photos: traced / YOLO area per marked group, against 13 x 8, 13 x 7 and 6 x 6 m."""
from yolo import SOLAR, REPO
import json, re, sys
from pathlib import Path
import numpy as np
import yolo, train_pseudo as tp
S=SOLAR; K=34.61/96000
F=json.load(open(REPO/'research/hly/field-checks.json')); hg=F['hly_2026_11_12']['groups']; tg=F['tmt_taipo_2026_11_16']['groups']
TR={k.zfill(4):m for k,(r,m,_) in tp.read_frames(S/'flight-data/HLY').items()}
def yolo_area(k):
    p=Path(f'drone/{k}.npz')
    if not p.exists(): return None
    z=np.load(p); h,w=z['shape']; m=np.unpackbits(z['m'])[:h*w]; return float(m.sum()*float(z['g'])**2)
off={'0464':71,'0469':71}
tot=np.zeros(3)
for k,n in hg.items():
    rel=float(re.search(rb'RelativeAltitude="([^"]*)"',open(S/f'flight-data/HLY/DJI_{k}.JPG','rb').read(200000)).group(1)); g=(rel+off.get(k,73))*K
    t=float(TR[k].mean()*4000*2250*g*g); y=yolo_area(k); tot+=[n,t,y or 0]
    print(k,'groups',n,'traced m2',round(t),'per group',round(t/n,1),'YOLO m2',y and round(y),'traced/YOLO',y and round(t/y,3))
print('HLY total: groups %d traced %.0f = %.1f m2 per group; YOLO %.0f; Y from traces %.3f; Y if a group is 13x8 %.3f; 13x7 %.3f'%(tot[0],tot[1],tot[1]/tot[0],tot[2],tot[1]/tot[2],tot[0]*104/tot[2],tot[0]*91/tot[2]))
a=b=0
for k,n in tg.items():
    y=yolo_area(k)
    if y: a+=n; b+=y; print(k,'groups',n,'YOLO m2',round(y),'per group',round(y/n,1))
if b: print('TMT total: YOLO %.1f m2 per group; Y if a group is 6x6 %.3f; 13x8 %.3f'%(b/a,a*36/b,a*104/b))

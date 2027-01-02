"""Fetch PV01.zip in resumable pieces, and only the chosen photos and outlines from the big BDAPPV archive."""
import sys,time,zlib,struct,pickle,random,csv,io,zipfile,json,hashlib,urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
O=Path(sys.argv[1]); mode=sys.argv[2]; Z='https://zenodo.org/api/records/'
import threading
LK=threading.Lock()
def rng(u,a,b):
    with LK: time.sleep(.52)  # stay under the site's 133 requests a minute
    for t in range(6):
        try:
            d=urllib.request.urlopen(urllib.request.Request(u,headers={'Range':f'bytes={a}-{b}'}),timeout=60).read()
            if len(d)==b-a+1: return d
        except Exception as e: err=e
        time.sleep(3*(t+1))
    raise SystemExit(f'failed {a} {err}')
if mode=='pv01':
    u=Z+'5171712/files/PV01.zip/content'; n=int(urllib.request.urlopen(urllib.request.Request(u,headers={'Range':'bytes=0-0'}),timeout=60).headers['content-range'].split('/')[1]); S=4<<20; P=O/'pv01/parts'; P.mkdir(exist_ok=True)
    def one(a):
        f=P/str(a)
        if not f.exists(): d=rng(u,a,min(a+S,n)-1); f.write_bytes(d)
    with ThreadPoolExecutor(4) as e: list(e.map(one,range(0,n,S)))
    d=b''.join((P/str(a)).read_bytes() for a in range(0,n,S)); print('PV01',len(d),hashlib.md5(d).hexdigest()); (O/'pv01/PV01.zip').write_bytes(d)
else:
    L={n:(o,c,s,t,crc) for n,o,c,s,t,crc in pickle.load(open(O/'bdappv-images/index.pkl','rb'))}
    M=list(csv.DictReader(io.TextIOWrapper(zipfile.ZipFile(O/'bdappv-data/data.zip').open('data/validation/metadata.csv'),'utf-8')))
    def f(x):
        try: return float(x)
        except: return 0
    def has(p,i): return f'bdappv/{p}/img/{i}.png' in L and f'bdappv/{p}/mask/{i}.png' in L
    K=[m for m in M if m['GoogleControlled']=='True' and m['IGNControlled']=='True' and has('google',m['identifiant']) and has('ign',m['identifiant']) and f(m['surface'])>0 and f(m['countArrays'])>0 and m['tilt'] not in('','nan') and 1.1<=f(m['surface'])/f(m['countArrays'])<=2.2]
    print(len(M),'installations,',len(K),'with both photos, both outlines and a plausible recorded area')
    random.seed(20270102); random.shuffle(K); bins=[(10,25),(25,45),(45,100),(100,400)]; pick=[]
    for a,b in bins: q=[m for m in K if a<=f(m['surface'])<b]; pick+=q[:75]; print(a,b,len(q),'available',min(75,len(q)),'taken')
    json.dump(pick,open(O/'bdappv-images/pick.json','w')); u=Z+'7358126/files/bdappv.zip/content'
    N=[f'bdappv/{p}/{k}/{m["identifiant"]}.png' for m in pick for p in('google','ign') for k in('mask','img')]
    def one(n):
        q=O/'bdappv-images'/n.replace('bdappv/','').replace('/','_')
        if q.exists(): return 0
        o,c,s,t,crc=L[n]; d=rng(u,o,o+30+len(n)+400+c-1); a,b=struct.unpack('<HH',d[26:30]); d=d[30+a+b:30+a+b+c]; d=zlib.decompress(d,-15) if t==8 else d
        assert len(d)==s and zlib.crc32(d)==crc,n; q.write_bytes(d); return c
    for p in('google','ign'):  # outlines are tiny and stored together: read each folder as a few blocks
        R=sorted((L[n][0],L[n][1],n) for n in L if n.startswith(f'bdappv/{p}/mask/') and n.endswith('.png')); want={n for n in N if '/mask/' in n and not (O/'bdappv-images'/n.replace('bdappv/','').replace('/','_')).exists()}
        G=[]
        for o,c,n in R:
            if n not in want: continue
            if G and o-G[-1][1]<300000: G[-1][1]=o+c+500; G[-1][2].append(n)
            else: G.append([o,o+c+500,[n]])
        for a0,b0,ns in G:
            d=rng(u,a0,b0)
            for n in ns:
                o,c,s,t,crc=L[n]; o-=a0; x,y=struct.unpack('<HH',d[o+26:o+30]); q=d[o+30+x+y:o+30+x+y+c]; q=zlib.decompress(q,-15) if t==8 else q; assert zlib.crc32(q)==crc; (O/'bdappv-images'/n.replace('bdappv/','').replace('/','_')).write_bytes(q)
        print(p,'outlines in',len(G),'blocks',flush=True)
    with ThreadPoolExecutor(6) as e: print('fetched',round(sum(e.map(one,N))/1e6,1),'MB',len(N),'files')

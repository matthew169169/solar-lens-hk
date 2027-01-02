"""Read only the index of the 8.2 GB BDAPPV archive over HTTP ranges."""
import io,urllib.request,zipfile,pickle,sys
URL='https://zenodo.org/api/records/7358126/files/bdappv.zip/content'
class Remote(io.RawIOBase):
    def __init__(s): s.size=8165112873; s.p=0; s.n=0
    def seekable(s): return True
    def readable(s): return True
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.size+o; return s.p
    def tell(s): return s.p
    def readinto(s,b):
        if s.p>=s.size: return 0
        e=min(s.p+len(b),s.size)-1; r=urllib.request.Request(URL,headers={'Range':f'bytes={s.p}-{e}'}); d=urllib.request.urlopen(r,timeout=60).read(); b[:len(d)]=d; s.p+=len(d); s.n+=len(d); return len(d)
R=Remote(); z=zipfile.ZipFile(io.BufferedReader(R,1<<22)); L=[(i.filename,i.header_offset,i.compress_size,i.file_size,i.compress_type,i.CRC) for i in z.infolist()]
pickle.dump(L,open(sys.argv[1],'wb')); print(len(L),'entries, read',round(R.n/1e6,1),'MB')

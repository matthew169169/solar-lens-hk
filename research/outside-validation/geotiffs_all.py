"""Every outside photo as a GeoTIFF with its true scale at a neutral place, in folders of up to 130 for the real app."""
import json,math,zipfile,cv2,numpy as np,rasterio
from rasterio.transform import from_origin
from pathlib import Path
from score import OUT
from latitude import LAT
D=OUT/'web-all'; M=json.load(open(OUT/'bdappv-images/pick.json')); z=zipfile.ZipFile(OUT/'pv01/PV01.zip'); N=sorted(n for n in z.namelist() if n.endswith('.bmp') and '_label' not in n); I=OUT/'bdappv-images'
W=[('go-'+m['identifiant'],lambda m=m:cv2.imread(str(I/f'google_img_{m["identifiant"]}.png')),.149291*math.cos(math.radians(LAT.get(m['departement'].zfill(2),46.5)))) for m in M]+[('ig-'+m['identifiant'],lambda m=m:cv2.imread(str(I/f'ign_img_{m["identifiant"]}.png')),.2) for m in M]+[('cn-'+Path(n).stem,lambda n=n:cv2.imdecode(np.frombuffer(z.read(n),np.uint8),1),.1) for n in N]
for k,(n,f,g) in enumerate(W):
    d=D/f'{k%9}'; d.mkdir(parents=True,exist_ok=True); im=f()
    with rasterio.open(d/(n+'.tif'),'w',driver='GTiff',width=im.shape[1],height=im.shape[0],count=3,dtype='uint8',crs='EPSG:2326',transform=from_origin(850000,812000,g,g),photometric='RGB') as t: t.write(im[:,:,::-1].transpose(2,0,1))
print(len(W))

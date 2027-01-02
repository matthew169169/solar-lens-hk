"""Test photos without metadata: overhead copies, and a real photo re-projected to a 40 degree view (26 mm lens). Saves known panel corners and true areas."""
import sys,json,cv2,numpy as np
import grid
from free import region
J=json.load(open('peaks.json')); G={k:g for k,g,*_ in J['drone']}; G.update({'0648':.0337})
info={}
for k in('0597','0648','0620'):
    f=str(next((grid.S/'flight-data').glob(f'*/DJI_{k}.JPG'))); im=cv2.imread(f); cv2.imwrite(f'photos/plain-{k}.jpg',im,[cv2.IMWRITE_JPEG_QUALITY,93]); info[k]=dict(g=G[k],shape=im.shape[:2])
k='0648'; im=cv2.imread(f'photos/plain-{k}.jpg'); g=.0337; H,W=im.shape[:2]
# ground in metres (y away), origin at the photo centre
A=np.array([[1/g,0,W/2],[0,-1/g,H/2],[0,0,1.]])
t=np.radians(40); w,h=4000,3000; F=26*w/34.61; d=62.
R=np.array([[1,0,0],[0,-np.cos(t),0],[0,np.sin(t),0.]]); K=np.array([[F,0,w/2],[0,F,h/2],[0,0,1]])
P=K@np.column_stack([[1,0,0],[0,-np.cos(t),np.sin(t)],[0,0,d]]); M=P@np.linalg.inv(A)
out=cv2.warpPerspective(im,M,(w,h),flags=cv2.INTER_AREA,borderValue=(114,114,114)); cv2.imwrite('photos/angle-0648.jpg',out,[cv2.IMWRITE_JPEG_QUALITY,93])
proj=lambda p:(lambda q:q[:,:2]/q[:,2:])(np.column_stack([p,np.ones(len(p))])@M.T)
# roof array corners in DJI_0648 (crop offset 700,300)
c=np.array([(137,968),(432,768),(560,940),(262,1150)],float)+[700,300]; e=np.linalg.norm(np.roll(c,-1,0)-c,axis=1)*g
info['corners']=c.tolist(); info['edges_m']=e.tolist(); info['angle_corners']=proj(c).tolist(); json.dump(info,open('photos/info.json','w')); print(info)
s=cv2.resize(out,None,fx=.35,fy=.35,interpolation=cv2.INTER_AREA); cv2.polylines(s,[np.int32(proj(c)*.35)],True,(0,200,255),2); cv2.imwrite('angle-view.jpg',s)

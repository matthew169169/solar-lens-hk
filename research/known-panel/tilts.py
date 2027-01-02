import json,cv2,numpy as np
im=cv2.imread('photos/plain-0648.jpg'); g=.0337; H,W=im.shape[:2]; c=np.array(json.load(open('photos/info.json'))['corners']); o={}
for tilt in(25,40,55):
    t=np.radians(tilt); w,h=4000,3000; F=26*w/34.61; d=62.; ox,oy=-15.,0. if tilt<50 else -4.
    A=np.array([[1/g,0,W/2+ox/g],[0,-1/g,H/2-oy/g],[0,0,1.]]); K=np.array([[F,0,w/2],[0,F,h/2],[0,0,1]]); M=K@np.array([[1,0,0],[0,-np.cos(t),0],[0,np.sin(t),d]])@np.linalg.inv(A)
    big=cv2.warpPerspective(im,np.diag([2,2,1.])@M,(w*2,h*2),flags=cv2.INTER_LINEAR,borderValue=(114,114,114)); cv2.imwrite(f'photos/t{tilt}.jpg',cv2.resize(big,(w,h),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_JPEG_QUALITY,93])
    q=np.column_stack([c,np.ones(4)])@M.T; q=q[:,:2]/q[:,2:]; o[tilt]=' '.join(f'{x:.0f},{y:.0f}' for x,y in q); print(tilt,o[tilt])
    open(f'photos/t{tilt}.txt','w').write(o[tilt])

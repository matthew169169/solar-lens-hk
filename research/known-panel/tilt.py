"""Four marked corners of one known panel in a tilted photo: how wrong are areas at a distance? Free homography against a pose with known lens."""
import numpy as np,cv2
rng=np.random.default_rng(1); W,H,F=4000,2250,2774.
def cam(tilt,height):
    a=np.radians(tilt); R=np.array([[1,0,0],[0,-np.cos(a),-np.sin(a)],[0,np.sin(a),-np.cos(a)]]); K=np.array([[F,0,W/2],[0,F,H/2],[0,0,1]]); d=height/np.cos(a); C=-R.T@np.array([0,0,d])  # looks at the ground origin from distance d
    t=-R@C; return K@np.column_stack([R[:,0],R[:,1],t]),K
app=lambda M,p:(lambda q:q[:,:2]/q[:,2:])(np.column_stack([p,np.ones(len(p))])@M.T)
area=lambda p:abs(np.sum(p[:,0]*np.roll(p[:,1],-1)-p[:,1]*np.roll(p[:,0],-1)))/2
def rect(cx,cy,l,w,a):
    c,s=np.cos(a),np.sin(a); return np.array([[x*c-y*s+cx,x*s+y*c+cy] for x,y in((-l/2,-w/2),(l/2,-w/2),(l/2,w/2),(-l/2,w/2))])
def pose(obj,img,K):
    best=None
    for ok,rv,tv in [cv2.solvePnP(np.column_stack([obj,np.zeros(4)]).astype(float),img.astype(float),K,None,flags=f) for f in(cv2.SOLVEPNP_IPPE,cv2.SOLVEPNP_ITERATIVE)]:
        R,_=cv2.Rodrigues(rv); M=K@np.column_stack([R[:,0],R[:,1],tv.ravel()]); e=np.abs(app(M,obj)-img).max(); best=(e,M) if best is None or e<best[0] else best
    return best[1]
print('median |area error| % (90th pct), corner marking error 1.5 px, known panel 12 x 7 m')
for height in(40,100,180):
    for tilt in(0,20,40,55):
        G,K=cam(tilt,height); E={m:{d:[] for d in(0,15,30,60)} for m in('scale','free','lens','lens10')}
        for _ in range(300):
            a=rng.uniform(0,np.pi); ref=rect(0,0,12,7,a); obj=rect(0,0,12,7,0); im=app(G,ref)+rng.normal(0,1.5,(4,2))
            Hf=cv2.getPerspectiveTransform(obj.astype(np.float32),im.astype(np.float32)); Hl=pose(obj,im,K); K2=K.copy(); K2[0,0]*=1.1; K2[1,1]*=1.1; H2=pose(obj,im,K2); s=84/area(im)
            for d in E['free']:
                b=rng.uniform(0,2*np.pi); t=rect(d*np.cos(b),d*np.sin(b),8,6,a); q=app(G,t)
                if (np.column_stack([t,np.ones(4)])@G.T)[:,2].min()<=0 or q.min()<0 or q[:,0].max()>W or q[:,1].max()>H: continue
                E['scale'][d].append(area(q)*s/48-1)
                for m,M in(('free',Hf),('lens',Hl),('lens10',H2)): E[m][d].append(area(app(np.linalg.inv(M),q))/48-1)
        for m in E: print(f'height {height:3d} tilt {tilt:2d} {m:7s}','  '.join(f'{d:2d} m: {100*np.median(np.abs(v)):4.0f} ({100*np.percentile(np.abs(v),90):4.0f})' if len(v)>20 else f'{d:2d} m:   out of view' for d,v in E[m].items()))

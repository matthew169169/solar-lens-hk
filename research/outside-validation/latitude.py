"""Are the Google photos a fixed 0.1 m, or web-map zoom 20 (0.1493 m x cos latitude)? Compare with IGN's fixed 0.2 m by latitude."""
import json,math,numpy as np
from score import rows,OUT
LAT=dict(zip([f'{i:02d}' for i in range(1,96)],[46.1,49.5,46.4,44.1,44.6,43.9,44.7,49.6,42.9,48.3,43.1,44.3,43.5,49.1,45.0,45.7,45.8,47.0,45.4,42.0,47.4,48.4,46.1,45.1,47.2,44.7,49.1,48.4,48.2,44.0,43.4,43.7,44.8,43.6,48.1,46.8,47.3,45.3,46.7,44.0,47.6,45.7,45.1,47.4,47.9,44.6,44.4,44.5,47.4,49.1,48.9,48.1,48.1,48.8,49.0,47.8,49.0,47.1,50.4,49.4,48.6,50.5,45.7,43.3,43.1,42.6,48.7,47.9,45.9,47.6,46.6,48.0,45.5,46.0,48.9,49.7,48.6,48.8,46.5,49.9,43.8,44.0,43.5,44.0,46.7,46.6,45.9,48.2,47.8,47.6,48.5,48.8,48.9,48.8,49.1]))
if __name__=='__main__':
    M={m['identifiant']:m for m in json.load(open(OUT/'bdappv-images/pick.json'))}; G={r['id']:r for r in rows('google')}; N={r['id']:r for r in rows('ign')}
    D=[(LAT[d],N[i]['label_px']*.04/G[i]['label_px'],G[i]['label_px']/(float(M[i]['surface'])*math.cos(math.radians(float(M[i]['tilt']))))) for i in G if i in N and not G[i]['touch'] and not N[i]['touch'] and G[i]['label_px']>400 and (d:=M[i]['departement'].zfill(2)) in LAT]
    L,q,p=np.array(D).T; z=(.149291*np.cos(np.radians(L)))**2
    for a,b in((42,44.5),(44.5,46.5),(46.5,48),(48,51)):
        k=(L>=a)&(L<b); print(f'lat {a}-{b}: n={k.sum()}  scale implied by IGN {np.median(q[k])**.5:.4f}  by recorded size {np.median(p[k])**-.5:.4f}  zoom-20 {np.median(z[k])**.5:.4f} m')
    for n,y in(('IGN',q),('recorded',1/p)): r=np.polyfit(np.log(z),np.log(y),1); print(n,'slope vs zoom-20 area (1 = web-map zoom 20, 0 = fixed scale)',round(r[0],2))

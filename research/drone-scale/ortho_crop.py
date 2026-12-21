"""Find each drone photo's GPS point in the 2026 orthophoto and save a 500 m crop around it."""
import json, sys, glob, os, re
import numpy as np, rasterio
from rasterio.warp import transform
from rasterio.windows import from_bounds
from PIL import Image
from pathlib import Path
SOLAR = Path(__file__).resolve().parents[3]  # the folder holding solar-web, flight-data and the aerial photos
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
def gps(p):
    im = Image.open(p); g = im.getexif().get_ifd(0x8825)
    dms = lambda v: float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
    lat, lon = dms(g[2]) * (1 if g[1] == 'N' else -1), dms(g[4]) * (1 if g[3] == 'E' else -1)
    raw = open(p, 'rb').read(200000)
    rel = float(re.search(rb'drone-dji:RelativeAltitude="([^"]*)"', raw).group(1))
    return lat, lon, rel
ORTHO = {'HLY': f'{SOLAR}/HK Aerial Photo/2026HongLokYuen.tif',
         'TMT': [f'{SOLAR}/HK Aerial Photo/2026TMT.tif', f'{SOLAR}/HK Aerial Photo/2026Taipo.tif']}
rows = []
for flight, keys in [('HLY', sys.argv[2].split(',')), ('TMT', sys.argv[3].split(','))]:
    folder = 'HLY' if flight == 'HLY' else 'TMT-TaiPo-2026-11-16'
    for k in keys:
        p = f'{SOLAR}/flight-data/{folder}/DJI_{k}.JPG'
        lat, lon, rel = gps(p)
        (e,), (n,) = transform('EPSG:4326', 'EPSG:2326', [lon], [lat])
        for tif in ([ORTHO[flight]] if flight == 'HLY' else ORTHO[flight]):
            with rasterio.open(tif) as r:
                b = r.bounds
                if not (b.left < e < b.right and b.bottom < n < b.top): continue
                half = 260
                w = from_bounds(max(b.left, e - half), max(b.bottom, n - half), min(b.right, e + half), min(b.top, n + half), r.transform)
                arr = r.read([1, 2, 3], window=w)
                Image.fromarray(np.moveaxis(arr, 0, -1)).save(f'{OUT}/ortho_{k}.png')
                rows.append(dict(flight=flight, key=k, rel=rel, e=round(e, 1), n=round(n, 1), tif=os.path.basename(tif), gsd=r.res[0],
                                 crop_shape=[int(arr.shape[2]), int(arr.shape[1])]))
                print(rows[-1], flush=True)
                break
        else:
            print(flight, k, 'outside both orthophotos', round(e), round(n))
json.dump(rows, open(f'{OUT}/crops.json', 'w'), indent=1)

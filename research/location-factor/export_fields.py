"""Export the saved YOLO probability maps and review decisions as raw arrays for build_studies.mjs."""
import json, sys
from pathlib import Path
import numpy as np
work, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True); sys.path.insert(0, str(work))
from sheets import SITES
from sheets2 import OLD
dec = json.loads((work / 'decisions_old.json').read_text()); index = {}
for site, stem in SITES.items():
    for period, name in (('newer', stem), ('older', OLD[site])):
        np.load(work / f'prob/{name}.npz')['p'][2].tofile(out / f'{site}-{period}.u8')
    np.load(work / f'review2/old-{site}/lab.npz')['lab'].tofile(out / f'{site}-older.lab')
    index[site] = dict(solar=dec['accept'][site], unsure=dec['unsure'].get(site, []))
(out / 'index.json').write_text(json.dumps(index)); print(len(index), 'locations exported')

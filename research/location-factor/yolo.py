"""Shared helpers: the website's YOLO model on the Mac GPU (outputs match the CPU to 0.002)."""
import sys
from pathlib import Path
sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
SOLAR = REPO.parent  # holds 'HK Aerial Photo', 'flight-data' and the working folder these scripts run in
sys.path.insert(0, str(REPO / 'research/hly'))
import cv2, numpy as np, onnxruntime as ort
import train_pseudo as tp
MODEL = str(REPO / 'public/models/solar.onnx')
def session():
    return ort.InferenceSession(MODEL, providers=[('CoreMLExecutionProvider', {'ModelFormat': 'MLProgram', 'MLComputeUnits': 'CPUAndGPU', 'RequireStaticInputShapes': '1'}), 'CPUExecutionProvider'])
def masks(model, rgb, cutoffs, flips=False):
    """Masks at several box cutoffs; with flips, the union vote is the mean of the four flipped views >= 0.5."""
    if not flips: return tp.aerial_masks(model, rgb, cutoffs)
    views = []
    for h, v in ((0, 0), (1, 0), (0, 1), (1, 1)):
        a = rgb[:, ::-1] if h else rgb; a = a[::-1] if v else a
        views.append([(m[::-1] if v else m)[:, ::-1] if h else (m[::-1] if v else m) for m in tp.aerial_masks(model, np.ascontiguousarray(a), cutoffs)])
    return [(np.mean([v[i] for v in views], 0) >= .5).astype(np.uint8) for i in range(len(cutoffs))]

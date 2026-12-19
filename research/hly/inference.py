"""Offline counterpart of browser segmentation for the local cross-check."""
import cv2
import numpy as np
import onnxruntime as ort


def session(path):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), options, providers=['CPUExecutionProvider'])


def yolo(outputs, threshold):
    boxes, proto = sorted(outputs, key=lambda x: x.ndim)
    pred = boxes[0].T
    candidates = pred[pred[:, 4] >= threshold]
    mask = np.zeros((160, 160), np.uint8)
    if not len(candidates):
        return mask
    coords = candidates[:, :4].copy()
    coords[:, :2] -= coords[:, 2:] / 2
    coords[:, 2:] += coords[:, :2]
    coords = coords.clip(0, 640)
    xywh = coords.copy()
    xywh[:, 2:] -= coords[:, :2]
    keep = cv2.dnn.NMSBoxes(xywh.tolist(), candidates[:, 4].tolist(), 0., .45)
    for idx in keep[:300]:
        x, y, w, h = coords[idx] / 4
        region = np.s_[int(y):int(np.ceil(h)), int(x):int(np.ceil(w))]
        logits = np.einsum('i,ijk->jk', candidates[idx, 5:], proto[0][:, *region])
        mask[region] |= (logits > 0).astype(np.uint8)
    return mask


def predict(model, rgb, drone=False, threshold=.5, min_area=12):
    height, width = rgb.shape[:2]
    binary = np.zeros((height, width), np.uint8)
    for y in range(0, height, 512):
        for x in range(0, width, 512):
            left, top = max(0, x-64), max(0, y-64)
            tile = rgb[top:top+640, left:left+640]
            padded = np.full((640, 640, 3), 114, np.uint8)
            padded[:tile.shape[0], :tile.shape[1]] = tile
            batch = np.ascontiguousarray(padded.transpose(2, 0, 1)[None], dtype=np.float32) / 255
            outputs = model.run(None, {model.get_inputs()[0].name: batch})
            if drone:
                mask = (outputs[0][0, 0] > np.log(threshold/(1-threshold))).astype(np.uint8)
            else:
                mask = yolo(outputs, threshold)
            mask = cv2.resize(mask, (640, 640), interpolation=cv2.INTER_NEAREST)
            dst = binary[y:y+512, x:x+512]
            dst[:] = mask[y-top:y-top+dst.shape[0], x-left:x-left+dst.shape[1]]
    _, labels, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=4)
    keep = stats[:, cv2.CC_STAT_AREA] >= min_area
    keep[0] = False
    return keep[labels].astype(np.uint8), int(keep.sum())

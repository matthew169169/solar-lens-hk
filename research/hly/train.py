"""Train the optional flight segmentation model. Only reads clean, full-size JPEGs."""
import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import torch
from torch import nn

HERE = Path(__file__).resolve().parent
LABELS = json.loads((HERE / 'labels.json').read_text())
WIDTH, HEIGHT = 1536, 864
SEED = 121126
# The northern views include repeated roofs at multiple scales.
# Reserve the two southern views together for a frame holdout before refitting.
HOLDOUT = {'501', '510'}


def read_frames(path):
    result = {}
    reference = json.loads((HERE / 'overlays.json').read_text())
    if set(reference) != set(LABELS['frames']):
        raise ValueError('Traces and source identity records disagree')
    for key, row in LABELS['frames'].items():
        source = path / f'DJI_{int(key):04d}.JPG'
        with source.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != reference[key]['sha256']:
                raise ValueError(f'Source photo does not match trace {key}')
        bgr = cv2.imread(str(source))
        if bgr is None or bgr.shape[:2] != (2250, 4000):
            raise ValueError(f'Expected original 4000 × 2250 DJI frame {key}')
        rgb = cv2.resize(bgr[:, :, ::-1], (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
        mask = np.zeros((HEIGHT, WIDTH), np.uint8)
        for outline in row['polygons']:
            xy = np.array(outline).reshape(-1, 2)
            if (len(xy) < 3 or not np.isfinite(xy).all() or np.any(xy < 0) or np.any(xy > LABELS['canvas'])):
                raise ValueError(f'Invalid training polygon on {key}')
            xy = np.rint(xy * [WIDTH, HEIGHT] / LABELS['canvas']).astype(np.int32)
            cv2.fillPoly(mask, [xy], 1)
        if not mask.any():
            raise ValueError(f'Missing positive trace on {key}')
        result[key] = rgb, mask, np.argwhere(mask)
    return result


def block(in_channels, out, stride=1):
    return nn.Sequential(nn.Conv2d(in_channels, out, 3, stride, 1, bias=False),
                         nn.BatchNorm2d(out), nn.ReLU())


class FlightNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.fine = nn.Sequential(block(3, 16, 2), block(16, 16))
        self.mid = nn.Sequential(block(16, 24, 2), block(24, 24))
        self.deep = nn.Sequential(block(24, 40, 2), block(40, 40), block(40, 40))
        self.up = nn.Upsample(scale_factor=2, mode='bilinear', align_corners=False)
        self.merge = nn.Sequential(block(64, 24), block(24, 16))
        self.head = nn.Sequential(block(32, 16), nn.Conv2d(16, 1, 1))

    def forward(self, rgb):
        fine = self.fine((rgb - 0.4) * 4)
        mid = self.mid(fine)
        deep = self.deep(mid)
        fused = self.merge(torch.cat([mid, self.up(deep)], 1))
        return self.head(torch.cat([fine, self.up(fused)], 1))


def batch(frames, rng, size=128):
    images, targets = [], []
    for _ in range(8):
        rgb, mask, positives = frames[rng.integers(len(frames))]
        if rng.random() < .6:
            y, x = positives[rng.integers(len(positives))] + rng.integers(-38, 39, 2)
        else:
            y, x = rng.integers(0, [HEIGHT, WIDTH])
        m = cv2.getRotationMatrix2D((float(x), float(y)), rng.uniform(0, 360), rng.uniform(.72, 1.4))
        m[:, 2] += [size/2 - x, size/2 - y]
        if rng.random() < .5:
            m[0] *= -1
            m[0, 2] += size - 1
        crop = cv2.warpAffine(rgb, m, (size, size), borderMode=cv2.BORDER_REFLECT_101)
        truth = cv2.warpAffine(mask, m, (size, size), flags=cv2.INTER_NEAREST,
                               borderMode=cv2.BORDER_REFLECT_101)
        gain = rng.uniform(.8, 1.2) * rng.uniform(.95, 1.05, 3)
        crop = np.clip(crop * (gain / 255) + rng.uniform(-.05, .05), 0, 1)
        images.append(crop)
        targets.append(truth)
    inputs = torch.from_numpy(np.array(images, np.float32)).permute(0, 3, 1, 2)
    truth = torch.from_numpy(np.array(targets, np.float32))[:, None]
    return inputs, nn.functional.avg_pool2d(truth, 2)


def train(frames, steps, dest):
    torch.manual_seed(SEED)
    rng = np.random.default_rng(SEED)
    net = FlightNet().to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(net.parameters(), lr=.002)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, steps, eta_min=.0001)
    print('Training on', ', '.join(frames), flush=True)
    for step in range(1, steps + 1):
        inputs, target = batch(list(frames.values()), rng)
        logits = net(inputs)
        p = logits.sigmoid()
        dice = (2 * (p * target).sum() + 1) / (p.sum() + target.sum() + 1)
        loss = nn.functional.binary_cross_entropy_with_logits(logits, target) + .45 * (1 - dice)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        schedule.step()
        if step % 100 == 0:
            print(f'{step}/{steps} batch loss {loss.item():.4f}', flush=True)
    net.eval()
    torch.save(net.state_dict(), dest.with_suffix('.pt'))
    torch.onnx.export(net, torch.zeros(1, 3, 640, 640), str(dest), input_names=['rgb'],
                      output_names=['logits'], opset_version=17, dynamo=False)
    print(dest.name, hashlib.sha256(dest.read_bytes()).hexdigest(), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('images', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--steps', type=int, default=1200)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(3)
    data = read_frames(args.images)
    train({k: v for k, v in data.items() if k not in HOLDOUT}, args.steps, args.output / 'holdout.onnx')
    train(data, args.steps, args.output / 'hly-v1.onnx')

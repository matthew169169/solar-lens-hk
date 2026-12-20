"""Run with python -m unittest discover -s research/hly from the repository root."""
import json
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

import train_pseudo as tp
from audit_training import BUFFER, pseudo_keys
from reviewed import fingerprint, merge_sources, reviewed_frames, reviewed_mask


def outline(x, reviewed=True):
    return dict(reviewed=reviewed, rings=[[[x, 15], [x + 20, 15], [x + 20, 35], [x, 35]]])


class TrainingTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        photo = self.path / 'sample.jpg'
        cv2.imwrite(str(photo), np.full((90, 160, 3), 50, np.uint8))
        self.item = dict(name=photo.name, width=160, height=90, size_bytes=photo.stat().st_size,
                         sample_fingerprint=fingerprint(photo), positives=[outline(10)], excluded=[outline(60)],
                         unreviewed=[], complete=True)

    def load(self, *items):
        p = self.path / 'labels.json'
        p.write_text(json.dumps(dict(kind='solar-lens-training-labels', version=1, images=items)))
        return reviewed_frames(p, self.path)

    def test_complete_means_only_proposals_reviewed(self):
        _, mask, weight = next(iter(self.load(self.item).values()))
        self.assertEqual((mask[200, 150], weight[200, 150]), (1, 1))
        self.assertEqual((mask[200, 650], weight[200, 650]), (0, 1))
        self.assertEqual(weight[200, 1100], 0)

    def test_zero_and_unreviewed_are_not_background(self):
        for complete in (True, False):
            with self.assertRaises(ValueError):
                self.load(dict(self.item, positives=[], excluded=[], complete=complete))
        partial = dict(self.item, complete=False, unreviewed=[outline(20, False)])
        mask, weight = reviewed_mask(partial)
        self.assertEqual((mask[200, 240], weight[200, 240]), (0, 0))
        self.assertEqual(weight[200, 150], 1)

    def test_invalid_identity_or_annotation_stops_import(self):
        for update in [dict(name='../sample.jpg'), dict(sample_fingerprint=None), dict(size_bytes=0),
                       dict(width=320, height=180), dict(complete=False), dict(excluded=[outline(60, False)]),
                       dict(positives=[outline(60)]), dict(positives=[outline(-5)]),
                       dict(excluded=[outline(float('nan'))]), dict(positives=[dict(rings=[])])]:
            with self.subTest(update=update), self.assertRaises(ValueError):
                self.load(dict(self.item, **update))

    def test_legacy_partial_review_cannot_silently_mark_unknowns_negative(self):
        old = outline(60)
        del old['reviewed']
        with self.assertRaisesRegex(ValueError, 'Re-export legacy'):
            self.load(dict(self.item, excluded=[old], complete=False, unreviewed=[outline(95, False)]))

    def test_duplicate_or_held_out_image_cannot_leak(self):
        with self.assertRaises(ValueError):
            self.load(self.item, self.item)
        review = self.load(self.item)
        frame = next(iter(review.values()))
        for traces, extra, reviews in [({'501': frame}, {}, [review]), ({}, {}, [review, review]),
                                       ({'501': frame}, {'0600': frame[0].copy()}, [])]:
            with self.assertRaises(ValueError):
                merge_sources(traces, extra, reviews)
        traces, extra = merge_sources({}, {'0600': frame[0].copy()}, [review])
        self.assertEqual(len(traces), 1)
        self.assertFalse(extra)

    def test_only_confirmed_negative_crops_have_weight(self):
        rgb, mask, weight = next(iter(self.load(dict(self.item, positives=[])).values()))
        counts = [0]
        _, target, pooled = tp.batch([(rgb, mask, weight, np.argwhere(weight), True)],
                                      np.random.default_rng(82), counts=counts)
        self.assertEqual(counts, [8])
        self.assertEqual(target.sum().item(), 0)
        self.assertGreater(pooled.sum().item(), 0)

    def test_fold_buffer(self):
        roles = {f'{i:04d}': 'pseudo' for i in range(464, 580)}
        for fold in tp.FOLDS:
            for key in pseudo_keys(roles, fold):
                if key not in tp.OVERHEAD:
                    self.assertGreater(min(abs(int(key) - int(k)) for k in fold), BUFFER)

    def test_multi_threshold_inference_uses_one_pass(self):
        class Fake:
            name = 'rgb'
            calls = 0

            def get_inputs(self):
                return [self]

            def run(self, *_):
                self.calls += 1
                return [np.full((1, 1, 320, 320), -.25, np.float32)]
        model = Fake()
        high, low = tp.drone_masks(model, np.zeros((24, 24, 3), np.uint8), [.5, .3])
        self.assertEqual(model.calls, 1)
        self.assertFalse(high.any())
        self.assertTrue(low.all())

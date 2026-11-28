"""Load portable numeric weights for the roadmap classifiers."""
import json
from pathlib import Path

import numpy as np

from scripts.roadmap_features import blur_features, material_features


class LinearRoadmapModel:
    def __init__(self, path, labels, feature_count, binary=False):
        payload = json.loads(Path(path).read_text(encoding='utf-8'))
        if payload.get('labels') != list(labels):
            raise ValueError('Linear model labels do not match its configured classes.')
        self.mean = np.asarray(payload['mean'], dtype=np.float64)
        self.scale = np.asarray(payload['scale'], dtype=np.float64)
        self.weights = np.asarray(payload['weights'], dtype=np.float64)
        self.intercept = np.asarray(payload['intercept'], dtype=np.float64)
        rows = 1 if binary else len(labels)
        if (self.mean.shape != (feature_count,) or self.scale.shape != (feature_count,)
                or self.weights.shape != (rows, feature_count) or self.intercept.shape != (rows,)
                or not all(np.isfinite(value).all() for value in (self.mean, self.scale, self.weights, self.intercept))
                or np.any(self.scale <= 0)):
            raise ValueError('Invalid linear model weights.')
        self.temperature = float(payload.get('temperature', 1))
        if not np.isfinite(self.temperature) or self.temperature <= 0:
            raise ValueError('Invalid material calibration temperature.')

    def margins(self, features):
        return self.weights @ ((features - self.mean) / self.scale) + self.intercept

    def material_scores(self, image):
        logits = self.margins(material_features(image)) / self.temperature
        weights = np.exp(logits - logits.max())
        return weights / weights.sum()

    def predicts_blur(self, image):
        # With these ordered labels, a positive binary margin is undistorted.
        return bool(self.margins(blur_features(image))[0] < 0)

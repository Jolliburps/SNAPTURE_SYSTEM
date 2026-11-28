"""Lazy bridge from Django to local inference models."""

from __future__ import annotations

import sys
import logging
from functools import lru_cache
from pathlib import Path

from django.conf import settings

from .materials import SCOPE_LABELS, material_info

_predictor = None
_startup_error: str | None = None
logger = logging.getLogger(__name__)


def _ml_directory():
    ml_dir = Path(getattr(settings, "SNAPTURE_ML_DIR", "")).resolve()
    if str(ml_dir) not in sys.path:
        sys.path.insert(0, str(ml_dir))
    return ml_dir


@lru_cache(maxsize=1)
def _load_blur_model(ml_dir):
    path = ml_dir / 'models/candidates/scanyourtrash-20261126/certh_blur_weights.json'
    try:
        from scripts.roadmap_models import LinearRoadmapModel
        return LinearRoadmapModel(path, ['blurred', 'undistorted'], feature_count=12, binary=True)
    except (OSError, ValueError, KeyError, ImportError):
        logger.warning('CERTH blur pilot unavailable; using existing photo checks.', exc_info=True)
        return None


def photo_blur_warning(image):
    try:
        model = _load_blur_model(_ml_directory())
        return model is not None and model.predicts_blur(image)
    except (ValueError, OSError, ImportError):
        return False


def _load_predictor():
    global _predictor, _startup_error
    if _predictor is not None or _startup_error is not None:
        return _predictor
    _ml_directory()
    try:
        from scripts.inference import ModelPredictor

        predictor = ModelPredictor()
        if len(predictor.labels) != len(SCOPE_LABELS) or set(predictor.labels) != set(SCOPE_LABELS):
            raise ValueError("The active checkpoint must contain exactly the seven supported SNAPTURE categories.")
        _predictor = predictor
    except (FileNotFoundError, OSError, ValueError, ImportError) as error:
        _startup_error = str(error)
    return _predictor


def model_status() -> dict[str, object]:
    predictor = _load_predictor()
    if predictor is None:
        return {"loaded": False, "error": _startup_error}
    return {
        "loaded": True,
        "classes": predictor.labels,
        "threshold": predictor.confidence_threshold,
        "class_confidence_thresholds": predictor.class_confidence_thresholds,
        "model_version": predictor.model_version,
        "experimental_model": predictor.experimental_model,
        "generic_classes_need_verification": sorted(predictor.generic_classes),
    }


def predict_image(image_bytes: bytes) -> dict[str, object]:
    predictor = _load_predictor()
    if predictor is None:
        raise RuntimeError(f"Model is not ready: {_startup_error}")
    result = predictor.predict_bytes(image_bytes)
    decision = str(result["decision"])
    # Defense in depth: never trust a stale/legacy predictor to expose a raw
    # class outside the seven thesis categories.
    if decision not in SCOPE_LABELS:
        decision = "unknown_unsupported"
        result = {
            **result,
            "decision": decision,
            "needs_verification": True,
            "unsupported_class": True,
        }
    info = material_info(decision)
    return {
        **result,
        "label": decision,
        "model_class": result["class"],
        "title": info["title"],
        "preparation": info["preparation"],
        "reuse_options": info.get("reuse_options", []),
    }

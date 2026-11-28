"""Exercise rejection and label mapping without depending on image accuracy."""
import unittest
from unittest.mock import Mock, patch

import numpy as np
from PIL import Image

from scripts.inference import ModelPredictor, PROJECT_DIR, SCOPE_CLASSES


class ScopeInferenceTests(unittest.TestCase):
    def test_scanyourtrash_checkpoint_keeps_the_70_percent_floor(self):
        folder = PROJECT_DIR / 'models/candidates/scanyourtrash-20261126'
        with patch.dict('os.environ', {'SNAPTURE_CONFIDENCE_THRESHOLD': '0.2'}):
            predictor = ModelPredictor(folder/'material_weights.json', folder/'labels.json', folder/'model_config.json')
        self.assertEqual(set(predictor.labels), SCOPE_CLASSES)
        for score, expected in ((.699, 'unknown_unsupported'), (.70, predictor.labels[0])):
            with self.subTest(score=score), patch.object(predictor.model, 'material_scores', return_value=np.array([score]+[(1-score)/6]*6)):
                result = predictor.predict_image(Image.new('RGB', (64, 64)))
            self.assertEqual(result['decision'], expected)
            self.assertEqual(result['threshold'], .70)

    def test_preprocessing_keeps_raw_rgb_range_and_configured_dimensions(self):
        predictor = ModelPredictor.__new__(ModelPredictor)
        predictor.image_size = (8, 12)
        image = Image.new('RGBA', (30, 50), (255, 0, 128, 255))
        result = predictor._prepare_image(image)
        self.assertEqual(result.shape, (1, 8, 12, 3))
        self.assertEqual(result.dtype, np.float32)
        np.testing.assert_array_equal(result[0, 0, 0], [255, 0, 128])

    def predictor(self, label, confidence):
        predictor = ModelPredictor.__new__(ModelPredictor)
        predictor.labels = [label, "paper" if label != "paper" else "cardboard"]
        predictor.image_size = (2, 2)
        predictor.confidence_threshold = 0.8
        predictor.class_confidence_thresholds = {}
        predictor.scope_classes = set(SCOPE_CLASSES)
        predictor.unsupported_classes = set()
        predictor.generic_classes = {"plastic", "metal"}
        predictor.model_version = "candidate-unverified-test"
        predictor.experimental_model = True
        predictor.model = Mock()
        predictor.model.predict.return_value = np.array([[confidence, 1 - confidence]])
        return predictor

    def test_all_seven_labels_are_mapped_to_material_decisions(self):
        for label in SCOPE_CLASSES:
            with self.subTest(label=label):
                result = self.predictor(label, 0.95).predict_image(Image.new("RGB", (4, 4)))
                self.assertEqual(result["decision"], label)
                self.assertTrue(result["experimental_model"])

    def test_below_threshold_is_rejected_without_losing_diagnostic_label(self):
        result = self.predictor("cardboard", 0.79).predict_image(Image.new("RGB", (4, 4)))
        self.assertEqual(result["decision"], "unknown_unsupported")
        self.assertEqual(result["class"], "cardboard")
        self.assertTrue(result["needs_verification"])

    def test_unsupported_class_is_rejected_even_when_confident(self):
        result = self.predictor("glass", 0.99).predict_image(Image.new("RGB", (4, 4)))
        self.assertEqual(result["decision"], "unknown_unsupported")

    def test_restored_coconut_output_keeps_its_own_label(self):
        result = self.predictor("coconut_shells", 0.99).predict_image(Image.new("RGB", (4, 4)))
        self.assertEqual(result["class"], "coconut_shells")
        self.assertEqual(result["decision"], "coconut_shells")

    def test_corrupt_photo_is_rejected(self):
        with self.assertRaises(ValueError):
            self.predictor("paper", 0.99).predict_bytes(b"not an image")

    def test_exif_rotation_is_applied_before_resize(self):
        image = Image.new("RGB", (2, 1))
        image.putpixel((0, 0), (255, 0, 0))
        image.putpixel((1, 0), (0, 0, 255))
        image.getexif()[274] = 6
        predictor = self.predictor("paper", 0.99)
        predictor.image_size = (2, 1)
        array = predictor._prepare_image(image)
        self.assertEqual(array.shape, (1, 2, 1, 3))
        self.assertEqual(array[0, 0, 0].tolist(), [255, 0, 0])
        self.assertEqual(array[0, 1, 0].tolist(), [0, 0, 255])

    def test_resize_matches_training_bilinear_rgb_without_double_normalizing(self):
        image = Image.fromarray(np.arange(5*7*3, dtype=np.uint8).reshape(5,7,3))
        predictor = self.predictor('paper', .99)
        actual = predictor._prepare_image(image)
        expected = np.asarray(image.resize((2,2), Image.Resampling.BILINEAR), dtype=np.float32)
        np.testing.assert_array_equal(actual[0], expected)
        self.assertEqual(actual.dtype, np.float32)


if __name__ == "__main__":
    unittest.main()

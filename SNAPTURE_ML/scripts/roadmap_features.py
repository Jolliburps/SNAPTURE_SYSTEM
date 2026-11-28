"""Image features shared by the deployed ScanYourTrash and CERTH models."""
import numpy as np
from PIL import Image, ImageOps


def material_features(image):
    import cv2

    width, height = image.size
    if image.getexif().get(274) in (5, 6, 7, 8):
        width, height = height, width
    image.draft('RGB', (192, 192))
    image.thumbnail((256, 256))
    image = ImageOps.exif_transpose(image).convert('RGB')
    rgb = np.asarray(ImageOps.pad(image, (96, 96), color=(128, 128, 128)))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    dy, dx = np.gradient(gray.astype(np.float32))
    magnitude = np.hypot(dx, dy)
    directions = ((np.arctan2(dy, dx) % np.pi) * (9 / np.pi)).astype(np.int32) % 9
    cells = (np.arange(96)[:, None] // 8) * 12 + (np.arange(96)[None, :] // 8)
    hog = np.bincount((cells * 9 + directions).ravel(), weights=magnitude.ravel(), minlength=1296).reshape(144, 9)
    hog = (hog / (np.linalg.norm(hog, axis=1, keepdims=True) + 1e-6)).ravel()
    color = []
    for top, bottom in ((0, 96), (0, 48), (48, 96)):
        for left, right in ((0, 96), (0, 48), (48, 96)):
            region = hsv[top:bottom, left:right]
            for channel, bins, limit in ((0, 12, 180), (1, 8, 256), (2, 8, 256)):
                hist = cv2.calcHist([region], [channel], None, [bins], [0, limit]).ravel()
                color.extend(hist / hist.sum())
    signals = [np.log(width / height), float(gray.mean()) / 255, float(gray.std()) / 255,
               np.mean(gray < 50), np.mean(gray >= 245), cv2.Laplacian(gray, cv2.CV_32F).var()]
    return np.asarray([*hog, *color, *signals], dtype=np.float32)


def blur_features(image):
    import cv2

    image = ImageOps.exif_transpose(image).convert('L')
    scale = 320 / max(image.size)
    image = image.resize(tuple(max(8, round(d * scale)) for d in image.size), Image.Resampling.LANCZOS)
    gray = np.asarray(image, dtype=np.float32)
    height, width = gray.shape
    gray = gray[height//16:height-height//16, width//16:width-width//16]
    features = []
    for view in (gray, cv2.resize(gray, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)):
        gradient = np.hypot(cv2.Sobel(view, cv2.CV_32F, 1, 0), cv2.Sobel(view, cv2.CV_32F, 0, 1))
        for block in (gradient, abs(cv2.Laplacian(view, cv2.CV_32F))):
            features.extend(np.log1p([block.mean(), block.std(), np.percentile(block, 90)]))
    return np.asarray(features)

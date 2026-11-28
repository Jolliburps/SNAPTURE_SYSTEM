# ScanYourTrash material classifier and CERTH blur pilot

The material weights export the updated seven-class training run, which added 267 ScanYourTrash frames. The exported features reproduce all 3,561 saved holdout predictions before the confidence gate is applied. Temperature calibration uses that same 3,561-image set, so confidence-gated results on it are calibration statistics. The application requires a calibrated score of at least 0.70 and still checks the object and scan evidence.

The CERTH binary model uses the 30-image training subset from the blur pilot. Its output adds an advisory warning to the existing photo-quality checks. The warning alone does not reject a photo or change the material category.

The weight files contain numeric parameters. The serving process uses NumPy and OpenCV and can load them without scikit-learn or joblib.

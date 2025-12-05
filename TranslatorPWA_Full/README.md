Translator PoC - Full PWA bundle (OCR + PDF + offline translation)
=================================================================

This PWA integrates:
- Tesseract.js (OCR) for English & Japanese
- pdf.js for PDF rendering and page extraction
- transformers.js (Xenova) as an optional on-device translation backend (may require heavy model downloads)
- Fallback to an online translation API (LibreTranslate) if transformers.js isn't available or model download fails
- Live camera OCR using getUserMedia + Tesseract.js worker

How to use:
1. Run a static server in the folder (recommended for full functionality):
   python3 -m http.server 8000
   then open http://localhost:8000 in Safari on iPad.
2. Add to Home Screen to install as a PWA.

Notes on offline translation:
- transformers.js can run models in browser (WASM). Models are large; downloading over mobile may take time.
- If you want reliable offline translation on iPad, consider providing a pre-downloaded model hosted alongside the PWA and change pipeline() call to reference the local model files.

Privacy & Permissions:
- Camera requires user permission. All OCR and translation happen on-device when using Tesseract and transformers.js. Online fallback sends text to the chosen API (LibreTranslate by default).

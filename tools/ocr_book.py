"""OCR of a scanned PDF book with pypdfium2, OpenCV preprocessing (deskew, CLAHE contrast, adaptive threshold), and Tesseract or CPU Surya OCR.
Output: data/cache/ocr/<name>/p0001.txt ... and <name>.txt (all pages). Resumable, one page at a time.
OCR_PSM=3 turns on page segmentation with columns (the encyclopedia of streets is in two columns); default is 6.
OCR_ENGINE=surya (or --engine surya) runs Surya OCR strictly on CPU (TORCH_DEVICE=cpu).
Usage: python -P tools/ocr_book.py <pdf> <name> <lang> [first last] [--engine tesseract|surya]
"""
import argparse
import os
import subprocess
import sys

import cv2
import numpy as np
import pypdfium2 as pdfium
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TESS = "C:/Program Files/Tesseract-OCR/tesseract.exe"
TESSDATA = os.path.join(ROOT, "data", "cache", "tessdata")


def deskew_gray(gray):
    """Rotate slightly skewed text pages (0.3..8 deg) to horizontal using foreground bounding box."""
    inv = cv2.bitwise_not(gray)
    _, thr = cv2.threshold(inv, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
    coords = np.column_stack(np.where(thr > 0))
    if len(coords) < 500:
        return gray
    rect = cv2.minAreaRect(coords)
    angle = rect[-1]
    if angle < -45:
        angle = -(90 + angle)
    elif angle > 45:
        angle = 90 - angle
    else:
        angle = -angle
    if abs(angle) < 0.3 or abs(angle) > 8.0:
        return gray
    h, w = gray.shape[:2]
    M = cv2.getRotationMatrix2D((w // 2, h // 2), angle, 1.0)
    return cv2.warpAffine(gray, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def preprocess_for_tesseract(pil_img):
    """Deskew, boost local contrast (CLAHE), and apply gentle adaptive binarization."""
    arr = np.array(pil_img.convert("L"))
    arr = deskew_gray(arr)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    arr = clahe.apply(arr)
    arr = cv2.adaptiveThreshold(arr, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11)
    return Image.fromarray(arr)


def preprocess_for_surya(pil_img):
    """Deskew and boost contrast while keeping grayscale/RGB detail for Surya."""
    arr = np.array(pil_img.convert("L"))
    arr = deskew_gray(arr)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
    arr = clahe.apply(arr)
    return Image.fromarray(arr).convert("RGB")


def run_surya_page(pil_img, lang):
    os.environ["TORCH_DEVICE"] = "cpu"
    from surya.recognition import RecognitionPredictor
    if not hasattr(run_surya_page, "_rec"):
        run_surya_page._rec = RecognitionPredictor()
    preds = run_surya_page._rec([pil_img])
    p = preds[0]
    if hasattr(p, "text_lines"):
        return "\n".join(line.text for line in p.text_lines)
    if hasattr(p, "blocks"):
        return "\n".join(getattr(b, "text", str(b)) for b in p.blocks)
    return str(p)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("name")
    ap.add_argument("lang")
    ap.add_argument("first", nargs="?", type=int)
    ap.add_argument("last", nargs="?", type=int)
    ap.add_argument("--engine", default=os.environ.get("OCR_ENGINE", "tesseract"), choices=["tesseract", "surya"])
    args = ap.parse_args()

    pdf_doc = pdfium.PdfDocument(args.pdf)
    n = len(pdf_doc)
    a = args.first if args.first is not None else 1
    b = args.last if args.last is not None else n
    out = os.path.join(ROOT, "data", "cache", "ocr", args.name)
    os.makedirs(out, exist_ok=True)
    ip = os.path.join(out, f"tmp_{os.getpid()}.png")

    for i in range(a, min(b, n) + 1):
        tp = os.path.join(out, "p%04d.txt" % i)
        if os.path.exists(tp):
            continue
        raw_pil = pdf_doc[i - 1].render(scale=3.0).to_pil()
        if args.engine == "surya":
            proc = preprocess_for_surya(raw_pil)
            text = run_surya_page(proc, args.lang)
            with open(tp, "w", encoding="utf-8") as f:
                f.write(text)
        else:
            proc = preprocess_for_tesseract(raw_pil)
            proc.save(ip)
            r = subprocess.run(
                [TESS, ip, tp[:-4], "-l", args.lang, "--tessdata-dir", TESSDATA, "--psm", os.environ.get("OCR_PSM", "6")],
                capture_output=True, text=True,
            )
            if r.returncode != 0:
                print("page", i, "tesseract error", r.stderr[:100], flush=True)
        if i % 10 == 0:
            print(args.name, i, "/", n, flush=True)

    if os.path.exists(ip):
        try:
            os.remove(ip)
        except OSError:
            pass

    if args.first is not None:
        return
    with open(os.path.join(ROOT, "data", "cache", "ocr", args.name + ".txt"), "w", encoding="utf-8") as f:
        for i in range(1, n + 1):
            tp = os.path.join(out, "p%04d.txt" % i)
            if os.path.exists(tp):
                f.write("\n=====PAGE %d=====\n" % i + open(tp, encoding="utf-8", errors="replace").read())
    print("done", args.name)


if __name__ == "__main__":
    main()

"""
Extract multiple-choice questions from a scanned Romanian PDF.
Uses pypdfium2 for page rendering, OpenCV to remove table lines,
and Tesseract OCR (Romanian) for text recognition.
Saves raw OCR per page so reruns skip already-processed pages.
"""

import os
import re
import json
import csv
import pytesseract
import pypdfium2
import cv2
import numpy as np
from PIL import Image

# --- Configuration ---
PDF_PATH = r"C:\Users\Raul\Documents\iubitagrile\CamScanner 2025-05-09 14.26.pdf"
CACHE_DIR = r"C:\Users\Raul\Documents\iubitagrile\ocr_cache_v2"
OUTPUT_JSON = r"C:\Users\Raul\Documents\iubitagrile\questions.json"
OUTPUT_CSV = r"C:\Users\Raul\Documents\iubitagrile\questions.csv"
RAW_TEXT_FILE = r"C:\Users\Raul\Documents\iubitagrile\raw_ocr_text.txt"

TESSERACT_CMD = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
TESSDATA_PREFIX = r"C:\Users\Raul\tessdata"

# Scale for rendering: 3.5 gives good resolution for table-heavy pages
RENDER_SCALE = 3.5

# Tesseract config: Romanian + English, OEM 3 (LSTM), PSM 1 (auto page segmentation)
TESS_CONFIG = "-l ron+eng --oem 3 --psm 1"


def setup_tesseract():
    pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
    os.environ["TESSDATA_PREFIX"] = TESSDATA_PREFIX


def remove_table_lines(pil_img):
    """
    Remove horizontal and vertical table lines from a scanned page image.
    Uses a large kernel (500px) so only full-width table borders are detected,
    preserving all character strokes. Adds a small dilation to repair edge damage.
    """
    img = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2GRAY)

    # Otsu thresholding for robust binary image regardless of scan brightness
    _, thresh = cv2.threshold(img, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    # Detect horizontal lines: kernel width 500px → only spans 500+ pixels (full table borders)
    h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (500, 1))
    h_lines = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, h_kernel, iterations=1)

    # Detect vertical lines: kernel height 500px
    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 500))
    v_lines = cv2.morphologyEx(thresh, cv2.MORPH_OPEN, v_kernel, iterations=1)

    # Remove both from the thresholded image
    lines = cv2.add(h_lines, v_lines)
    cleaned = cv2.subtract(thresh, lines)

    # Small dilation to repair any character edge pixels lost near the removed lines
    repair = cv2.getStructuringElement(cv2.MORPH_RECT, (2, 2))
    cleaned = cv2.dilate(cleaned, repair, iterations=1)

    # Convert back to white-background image for Tesseract
    return cv2.bitwise_not(cleaned)


def render_and_ocr_page(doc, page_idx):
    """Render one PDF page, remove table lines, then OCR it."""
    page = doc[page_idx]
    bitmap = page.render(scale=RENDER_SCALE)
    pil_img = bitmap.to_pil()
    page.close()

    cleaned = remove_table_lines(pil_img)
    text = pytesseract.image_to_string(cleaned, config=TESS_CONFIG)
    return text


def get_all_pages_text(pdf_path, cache_dir):
    """OCR all pages, using per-page cache files to allow resuming."""
    os.makedirs(cache_dir, exist_ok=True)
    doc = pypdfium2.PdfDocument(pdf_path)
    total = len(doc)
    pages_text = []

    for i in range(total):
        cache_file = os.path.join(cache_dir, f"page_{i+1:03d}.txt")
        if os.path.exists(cache_file):
            with open(cache_file, encoding="utf-8") as f:
                text = f.read()
            print(f"  [cache] Page {i+1}/{total}")
        else:
            print(f"  [OCR]   Page {i+1}/{total} ...", end="", flush=True)
            text = render_and_ocr_page(doc, i)
            with open(cache_file, "w", encoding="utf-8") as f:
                f.write(text)
            print(" done")
        pages_text.append(text)

    doc.close()
    return pages_text


def normalize(text):
    """Collapse whitespace and normalize common OCR artifacts."""
    text = re.sub(r'\r\n|\r', '\n', text)
    # Replace form-feed / page separators
    text = text.replace('\f', '\n')
    # Collapse multiple blank lines to one
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text


def parse_questions(pages_text):
    """
    Combine all page text and extract question blocks.
    Handles questions/answers that span page boundaries.
    """
    # Join pages with a newline so cross-page content flows naturally
    full_text = "\n".join(pages_text)
    full_text = normalize(full_text)

    # Save raw OCR text for inspection / debugging
    with open(RAW_TEXT_FILE, "w", encoding="utf-8") as f:
        f.write(full_text)
    print(f"\nRaw OCR text saved to: {RAW_TEXT_FILE}")

    questions = []

    # --- Pattern explanation ---
    # We look for blocks that start with a question number "N." followed by text,
    # then a), b), c) answers, then "Varianta corecta de raspuns" with the letter.
    # We use DOTALL and split on question boundaries.

    # Split the text into candidate question blocks by locating question numbers.
    # Romanian books often number questions as "1.", "2." at line start.
    # The split keeps the delimiter with the following block (lookahead).
    blocks = re.split(r'(?m)(?=^\s*\d{1,3}\.\s)', full_text)

    correct_ans_re = re.compile(
        r'[Vv]arianta\s+corect[aă]\s+de\s+r[aă]spuns\s*:?\s*([abcABC])',
        re.IGNORECASE | re.DOTALL
    )

    for block in blocks:
        block = block.strip()
        if not block:
            continue

        # Must start with a question number
        num_match = re.match(r'^(\d{1,3})\.\s+', block)
        if not num_match:
            continue
        q_num = int(num_match.group(1))

        # Question text: everything between the number and the first "a)"
        q_text_match = re.match(
            r'^\d{1,3}\.\s+(.*?)(?=\ba\)\s)',
            block, re.DOTALL | re.IGNORECASE
        )
        if not q_text_match:
            continue
        q_text = re.sub(r'\s+', ' ', q_text_match.group(1)).strip()

        # Extract each answer option
        a_match = re.search(r'\ba\)\s*(.*?)(?=\bb\)\s)', block, re.DOTALL | re.IGNORECASE)
        b_match = re.search(r'\bb\)\s*(.*?)(?=\bc\)\s)', block, re.DOTALL | re.IGNORECASE)
        # c) ends at the correct-answer line OR the next question number
        c_match = re.search(
            r'\bc\)\s*(.*?)(?=[Vv]arianta\s+corect|\b\d{1,3}\.\s|$)',
            block, re.DOTALL | re.IGNORECASE
        )

        correct_match = correct_ans_re.search(block)

        if not (a_match and b_match and c_match):
            # Block incomplete — possibly a very malformed OCR result; skip
            continue

        def clean(s):
            return re.sub(r'\s+', ' ', s).strip()

        questions.append({
            "number": q_num,
            "question": q_text,
            "a": clean(a_match.group(1)),
            "b": clean(b_match.group(1)),
            "c": clean(c_match.group(1)),
            "correct": correct_match.group(1).lower() if correct_match else None,
        })

    return questions


def save_json(questions, path):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(questions, f, ensure_ascii=False, indent=2)
    print(f"JSON saved: {path}")


def save_csv(questions, path):
    fieldnames = ["number", "question", "a", "b", "c", "correct"]
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(questions)
    print(f"CSV  saved: {path}")


def main():
    setup_tesseract()

    print(f"PDF: {PDF_PATH}")
    print(f"OCR cache: {CACHE_DIR}\n")

    print("Step 1 — OCR all pages (cached pages are instant):")
    pages_text = get_all_pages_text(PDF_PATH, CACHE_DIR)

    print("\nStep 2 — Parse question blocks:")
    questions = parse_questions(pages_text)
    print(f"  Found {len(questions)} questions.")

    if questions:
        save_json(questions, OUTPUT_JSON)
        save_csv(questions, OUTPUT_CSV)
        print("\nSample (first question):")
        q = questions[0]
        print(f"  Q{q['number']}: {q['question'][:80]}...")
        print(f"  a) {q['a'][:60]}")
        print(f"  b) {q['b'][:60]}")
        print(f"  c) {q['c'][:60]}")
        print(f"  Correct: {q['correct']}")
    else:
        print("\nNo questions parsed. Check raw_ocr_text.txt for OCR output.")
        print("The regex patterns may need tuning based on actual OCR output.")


if __name__ == "__main__":
    main()

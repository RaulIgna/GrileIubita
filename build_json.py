"""
Parse document_text.txt (OCR output with page separators) into structured JSON.
Handles all OCR quirks found in the Romanian scanned book.
"""

import re
import json

INPUT = r"C:\Users\Raul\Documents\iubitagrile\document_text.txt"
OUTPUT = r"C:\Users\Raul\Documents\iubitagrile\questions.json"

LETTER_TO_INDEX = {"a": 0, "b": 1, "c": 2}

# OCR artifacts that look like answer letters
OCR_LETTER_MAP = {
    "@": "a",   # '@' looks like 'a'
    "¢": "c",   # '¢' looks like 'c'
}


def fix_ocr_letter(ch):
    ch = ch.lower()
    return OCR_LETTER_MAP.get(ch, ch)


def clean_text(s):
    """Collapse whitespace, remove stray page numbers and OCR header repetitions."""
    # Remove standalone page numbers (a line that is only digits)
    s = re.sub(r'(?m)^\s*\d{1,3}\s*$', '', s)
    # Remove book header lines — match on non-accented keywords unique to headers
    s = re.sub(r'(?mi)^.*TESTE.{0,10}GRIL.*$', '', s)
    s = re.sub(r'(?mi)^.*SUSTINEREA.*EXAMEN.*$', '', s)
    s = re.sub(r'(?mi)^.*SPECIALIZAREA.*SOCIAL.*$', '', s)
    # Collapse all newlines and extra spaces into a single space
    s = re.sub(r'\n+', ' ', s)
    s = re.sub(r'\s{2,}', ' ', s)
    return s.strip()


def load_text(path):
    with open(path, encoding="utf-8") as f:
        raw = f.read()

    # Strip page separator blocks entirely
    raw = re.sub(r'={20,}\s*\n\s*PAGINA\s+\d+\s*\n\s*={20,}', '\n', raw)
    return raw


def split_into_blocks(text):
    """
    Split on lines that start a new question: a number followed by a period and text.
    We use a lookahead so the delimiter stays with its block.
    """
    # Pattern: line starting with 1-3 digits, a dot OR comma (OCR artifact), then a space + content
    parts = re.split(r'(?m)(?=^\s*\d{1,3}[.,]\s+[A-ZĂÎȘȚÂ„"a-z])', text)
    return parts


def extract_correct(block):
    """
    Extract correct answer letter from the 'Varianta corecta' line.
    Strategy: collapse all whitespace first so word-splits across lines don't break matching.
    """
    # Collapse all whitespace into single spaces for robust matching
    flat = re.sub(r'\s+', ' ', block)

    # Core pattern: "arianta" (V optional, OCR may eat it) ... ": letter)"
    # Middle is flexible to handle garbled "răspuns" → "răspu ns", "r spuns", etc.
    m = re.search(
        r'[Vv]?arianta\b.{5,120}?:\s*([a-cA-C@¢])\s*[\)."\']?',
        flat, re.IGNORECASE
    )
    if m:
        return fix_ocr_letter(m.group(1))

    # Last-resort: any letter in a/b/c after "arianta" within 150 chars (no colon required)
    m2 = re.search(r'arianta.{5,150}([a-cA-C@¢])\s*[\)."\']', flat, re.IGNORECASE)
    if m2:
        return fix_ocr_letter(m2.group(1))

    return None


def parse_block(block):
    """Parse one question block into a dict."""
    block = block.strip()
    if not block:
        return None

    # Must start with question number (dot or comma as separator — OCR artifact)
    num_m = re.match(r'^(\d{1,3})[.,]\s+', block)
    if not num_m:
        return None
    q_num = int(num_m.group(1))

    # Question text: between number and first a)
    q_m = re.match(r'^\d{1,3}[.,]\s+(.*?)(?=\ba\)\s)', block, re.DOTALL | re.IGNORECASE)
    if not q_m:
        return None
    question = clean_text(q_m.group(1))

    # Answer a): between a) and b)
    a_m = re.search(r'\ba\)\s*(.*?)(?=\bb\)\s)', block, re.DOTALL | re.IGNORECASE)
    # Answer b): between b) and c)
    b_m = re.search(r'\bb\)\s*(.*?)(?=\bc\)\s)', block, re.DOTALL | re.IGNORECASE)
    # Answer c): between c) and the correct-answer line (or end)
    c_m = re.search(
        r'\bc\)\s*(.*?)(?=[Vv]arianta\s+corect|\Z)',
        block, re.DOTALL | re.IGNORECASE
    )

    if not (a_m and b_m and c_m):
        return None

    answers = [
        clean_text(a_m.group(1)),
        clean_text(b_m.group(1)),
        clean_text(c_m.group(1)),
    ]

    correct_letter = extract_correct(block)
    correct_index = LETTER_TO_INDEX.get(correct_letter) if correct_letter else None

    return {
        "number": q_num,
        "question": question,
        "answers": answers,
        "correct_answer": correct_index,   # 0 = a, 1 = b, 2 = c
    }


def main():
    print("Reading text file...")
    text = load_text(INPUT)

    print("Splitting into question blocks...")
    blocks = split_into_blocks(text)

    print("Parsing each block...")
    questions = []
    skipped = []
    for block in blocks:
        result = parse_block(block)
        if result:
            questions.append(result)
        else:
            if len(block.strip()) > 20:
                skipped.append(block.strip()[:120])

    questions.sort(key=lambda q: q["number"])

    # Save first — before any print that could fail on Romanian chars
    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump(questions, f, ensure_ascii=False, indent=2)

    missing_correct = [q for q in questions if q["correct_answer"] is None]

    print(f"\nResults:")
    print(f"  Questions parsed:          {len(questions)}")
    print(f"  Missing correct answer:    {len(missing_correct)}")
    print(f"  Blocks skipped (no a/b/c): {len(skipped)}")
    print(f"\nJSON saved to: {OUTPUT}")

    # Write summary to file to avoid console encoding issues with Romanian chars
    summary_path = OUTPUT.replace("questions.json", "parse_summary.txt")
    with open(summary_path, "w", encoding="utf-8") as f:
        f.write(f"Total questions: {len(questions)}\n")
        f.write(f"Missing correct answer: {len(missing_correct)}\n")
        f.write(f"Skipped blocks: {len(skipped)}\n\n")
        if missing_correct:
            f.write("--- Questions missing correct answer ---\n")
            for q in missing_correct:
                f.write(f"  Q{q['number']}: {q['question'][:80]}\n")
        f.write("\n--- Sample: Q2 ---\n")
        sample = next((q for q in questions if q["number"] == 2), questions[0])
        f.write(json.dumps(sample, ensure_ascii=False, indent=2))
    print(f"Summary saved to: {summary_path}")


if __name__ == "__main__":
    main()

"""
Merge v1 and v2 OCR outputs to get maximum question coverage.
- v1 (no line removal): better question number recognition, missing some answers
- v2 (line removal): captures more answers but some question numbers garbled

Strategy: parse both separately, then for each question number keep whichever
version has more complete data (all 3 answers > 2 answers > 1 answer).
"""

import re
import json
import os

V1_CACHE = r"C:\Users\Raul\Documents\iubitagrile\ocr_cache"
V2_CACHE = r"C:\Users\Raul\Documents\iubitagrile\ocr_cache_v2"
OUTPUT = r"C:\Users\Raul\Documents\iubitagrile\questions.json"
SUMMARY = r"C:\Users\Raul\Documents\iubitagrile\parse_summary.txt"

LETTER_TO_INDEX = {"a": 0, "b": 1, "c": 2}
OCR_LETTER_MAP = {"@": "a", "¢": "c"}


def fix_ocr_letter(ch):
    ch = ch.lower()
    return OCR_LETTER_MAP.get(ch, ch)


def load_cache_text(cache_dir):
    """Load and combine all OCR pages from a cache directory with page separators."""
    files = sorted(f for f in os.listdir(cache_dir) if f.endswith(".txt"))
    parts = []
    for fname in files:
        page_num = fname.replace("page_", "").replace(".txt", "").lstrip("0") or "0"
        with open(os.path.join(cache_dir, fname), encoding="utf-8") as f:
            content = f.read().strip()
        parts.append(f"\n{'='*60}\n  PAGINA {page_num}\n{'='*60}\n\n{content}\n")
    return "\n".join(parts)


def clean_text(s):
    """Remove page numbers, book headers, and collapse whitespace."""
    s = re.sub(r'(?m)^\s*\d{1,3}\s*$', '', s)
    s = re.sub(r'(?mi)^.*TESTE.{0,10}GRIL.*$', '', s)
    s = re.sub(r'(?mi)^.*SUSTINEREA.*EXAMEN.*$', '', s)
    s = re.sub(r'(?mi)^.*SPECIALIZAREA.*SOCIAL.*$', '', s)
    s = re.sub(r'\n+', ' ', s)
    s = re.sub(r'\s{2,}', ' ', s)
    return s.strip()


def preprocess(text):
    """Strip page separators and return clean continuous text."""
    return re.sub(r'={20,}\s*\n\s*PAGINA\s+\d+\s*\n\s*={20,}', '\n', text)


def extract_correct(block):
    flat = re.sub(r'\s+', ' ', block)
    m = re.search(
        r'[Vv]?arianta\b.{5,120}?:\s*([a-cA-C@¢])\s*[\)."\']?',
        flat, re.IGNORECASE
    )
    if m:
        return fix_ocr_letter(m.group(1))
    m2 = re.search(r'arianta.{5,150}([a-cA-C@¢])\s*[\)."\']', flat, re.IGNORECASE)
    if m2:
        return fix_ocr_letter(m2.group(1))
    return None


def parse_block(block):
    block = block.strip()
    if not block:
        return None
    num_m = re.match(r'^(\d{1,3})[.,]\s+', block)
    if not num_m:
        return None
    q_num = int(num_m.group(1))

    # Match question text up to a) — also accept garbled a) like "|a)", "_a)", etc.
    a_marker = r'(?:\ba\)|[|\[_]{1,3}\s*a\)|\ba\.)\s'
    q_m = re.match(rf'^\d{{1,3}}[.,]\s+(.*?)(?={a_marker})', block, re.DOTALL | re.IGNORECASE)

    # Fallback: if a) is garbled, grab everything before b) as the question+answer_a block
    if not q_m:
        q_m = re.match(r'^\d{1,3}[.,]\s+(.*?)(?=\bb\)\s)', block, re.DOTALL | re.IGNORECASE)
        if not q_m:
            return None
        # Split question from answer_a at the last newline before b)
        raw = q_m.group(1)
        parts = re.split(r'\n', raw.rstrip())
        if len(parts) >= 2:
            question_text = clean_text('\n'.join(parts[:-1]))
            ans_a_text = clean_text(parts[-1])
        else:
            question_text = clean_text(raw)
            ans_a_text = ""
    else:
        question_text = clean_text(q_m.group(1))
        ans_a_text = None  # Will be filled from a_m below

    b_m = re.search(r'\bb\)\s*(.*?)(?=\bc\)\s)', block, re.DOTALL | re.IGNORECASE)
    c_m = re.search(r'\bc\)\s*(.*?)(?=[Vv]arianta\s+corect|\Z)', block, re.DOTALL | re.IGNORECASE)

    if not (b_m and c_m):
        return None

    if ans_a_text is None:
        # Normal case: a) was found cleanly
        a_m = re.search(rf'{a_marker}(.*?)(?=\bb\)\s)', block, re.DOTALL | re.IGNORECASE)
        ans_a_text = clean_text(a_m.group(1)) if a_m else ""

    answers = [
        ans_a_text,
        clean_text(b_m.group(1)),
        clean_text(c_m.group(1)),
    ]

    correct_letter = extract_correct(block)
    correct_index = LETTER_TO_INDEX.get(correct_letter) if correct_letter else None

    return {
        "number": q_num,
        "question": question_text,
        "answers": answers,
        "correct_answer": correct_index,
    }


def parse_all(text):
    text = preprocess(text)
    blocks = re.split(r'(?m)(?=^\s*\d{1,3}[.,]\s+[A-ZĂÎȘȚÂ„"a-z])', text)
    questions = {}
    for block in blocks:
        result = parse_block(block)
        if result:
            num = result["number"]
            if num not in questions:
                questions[num] = result
            else:
                # Keep the first occurrence
                pass
    return questions


def answer_score(q):
    """Score completeness: 3 = all answers, 2 = two, 1 = one, 0 = none."""
    if q is None:
        return -1
    return sum(1 for a in q["answers"] if a)


def merge(v1_questions, v2_questions):
    """Merge v1 and v2 question dicts, keeping best answer coverage per question."""
    all_nums = set(v1_questions.keys()) | set(v2_questions.keys())
    merged = {}
    for num in all_nums:
        q1 = v1_questions.get(num)
        q2 = v2_questions.get(num)
        if q1 is None:
            merged[num] = q2
        elif q2 is None:
            merged[num] = q1
        else:
            # Both exist — prefer whichever has more complete answers
            s1 = answer_score(q1)
            s2 = answer_score(q2)
            if s2 > s1:
                # v2 has more answers — but use v1's question text (cleaner)
                merged[num] = {
                    "number": num,
                    "question": q1["question"] if q1["question"] else q2["question"],
                    "answers": q2["answers"],
                    "correct_answer": q1["correct_answer"] if q1["correct_answer"] is not None else q2["correct_answer"],
                }
            else:
                merged[num] = q1
                # Fill in missing correct_answer from v2 if v1 doesn't have it
                if merged[num]["correct_answer"] is None and q2["correct_answer"] is not None:
                    merged[num]["correct_answer"] = q2["correct_answer"]
    return merged


def main():
    print("Loading v1 OCR (no line removal)...")
    v1_text = load_cache_text(V1_CACHE)
    print("Loading v2 OCR (line removal)...")
    v2_text = load_cache_text(V2_CACHE)

    print("Parsing v1...")
    v1_q = parse_all(v1_text)
    print(f"  v1: {len(v1_q)} questions")

    print("Parsing v2...")
    v2_q = parse_all(v2_text)
    print(f"  v2: {len(v2_q)} questions")

    print("Merging...")
    merged = merge(v1_q, v2_q)
    questions = sorted(merged.values(), key=lambda q: q["number"])
    print(f"  merged: {len(questions)} questions")

    missing_correct = [q for q in questions if q["correct_answer"] is None]
    missing_nums = sorted(set(range(1, 213)) - set(q["number"] for q in questions))

    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump(questions, f, ensure_ascii=False, indent=2)

    with open(SUMMARY, "w", encoding="utf-8") as f:
        f.write(f"Total questions extracted: {len(questions)}\n")
        f.write(f"Missing correct answer:    {len(missing_correct)}\n")
        f.write(f"Question numbers not found ({len(missing_nums)}): {', '.join(map(str, missing_nums))}\n\n")
        f.write("--- Questions missing correct answer ---\n")
        for q in missing_correct:
            f.write(f"  Q{q['number']}: {q['question'][:80]}\n")
        f.write("\n--- Sample: Q2 ---\n")
        sample = next((q for q in questions if q["number"] == 2), questions[0])
        f.write(json.dumps(sample, ensure_ascii=False, indent=2))

    print(f"\nJSON saved: {OUTPUT}")
    print(f"Summary:    {SUMMARY}")


if __name__ == "__main__":
    main()

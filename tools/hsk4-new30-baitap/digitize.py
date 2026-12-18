"""Số hoá 20 phiếu bài tập NEW HSK 4 – 3.0 (docx bài tập + docx đáp án có giải thích).

Nguồn: Google Drive / TÀI LIỆU GIẢNG DẠY KAT / HSK4 / {HSK4 1, HSK4 2} {BÀI TẬP, ĐÁP ÁN}.
Đọc docx qua `textutil` (macOS), mỗi ô bảng thành một dòng. Ghi:
  supabase/library/hsk4-new30-baitap.json   payload câu hỏi + đáp án + giải thích
  tools/hsk4-new30-baitap/manifest.json    SHA-256 nguồn, độ phủ từng bài/dạng
Không ghi database. Mọi bất thường làm script dừng (assert) thay vì đoán.
"""
import hashlib
import json
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = BASE.parent.parent
DRIVE = Path.home() / 'Library/CloudStorage/GoogleDrive-hieusachtienghoa@gmail.com'
PAYLOAD = REPO / 'supabase/library/hsk4-new30-baitap.json'
WORK = BASE / 'work'
TEXTBOOK = {'code': 'hsk4-new30', 'name': 'HSK 4 — Tân giáo trình 3.0'}

SECTION_TITLES = {
    1: 'Sắp xếp từ thành câu hoàn chỉnh', 2: 'Điền từ / cấu trúc vào chỗ trống',
    3: 'Viết lại câu theo mẫu ngữ pháp', 4: 'Luyện dịch câu Trung – Việt / Việt – Trung',
    5: 'Hoàn thành hội thoại ngắn', 6: 'Đặt câu với từ / cụm từ',
    7: 'Từ gần nghĩa / trái nghĩa · phân biệt từ', 8: 'Phát hiện và sửa lỗi sai',
    9: 'Đọc hiểu ngữ pháp và dịch đoạn', 10: 'Viết đoạn văn dựa trên từ đã cho',
}
SECTION_SIZE = {1: 12, 2: 16, 3: 12, 4: 12, 5: 16, 6: 10, 7: 8, 8: 10, 9: 2, 10: 2}
PUNCT = set('，。？！：；、“”‘’（）…—,.?!:;')
BLANK = re.compile(r'_{3,}')
HAN = re.compile(r'[\u3400-\u9fff]')


def nfc(s):
    return unicodedata.normalize('NFC', s)


def find_root():
    for d in DRIVE.iterdir():
        for k in d.iterdir():
            if nfc(k.name) == 'TÀI LIỆU GIẢNG DẠY KAT':
                for h in k.iterdir():
                    if nfc(h.name) == 'HSK4':
                        return h
    sys.exit('Không thấy thư mục TÀI LIỆU GIẢNG DẠY KAT/HSK4 trong Google Drive.')


def sources(root):
    found = {}
    for sub in root.iterdir():
        if not sub.is_dir():
            continue
        kind = 'answers' if 'ĐÁP ÁN' in nfc(sub.name) else 'exercises'
        for f in sub.glob('*.docx'):
            m = re.match(r'Bai_(\d+)_(Bai_tap|Dap_an)', nfc(f.name))
            assert m, f.name
            unit = int(m.group(1))
            assert (unit, kind) not in found, f'Trùng file bài {unit} {kind}'
            assert (m.group(2) == 'Dap_an') == (kind == 'answers'), f.name
            found[(unit, kind)] = f
    assert set(found) == {(u, k) for u in range(1, 21) for k in ('exercises', 'answers')}, sorted(found)
    return found


def text_of(path):
    out = subprocess.run(['textutil', '-convert', 'txt', '-stdout', str(path)], capture_output=True, check=True).stdout
    lines = [nfc(l).replace('\f', '').replace('\xa0', ' ').rstrip() for l in out.decode('utf-8').splitlines()]
    return [l for l in lines if l.strip()]


def split_sections(lines, answers):
    """Section header = a line "01".."10" followed by an upper-case title line."""
    starts = []
    for i, l in enumerate(lines[:-1]):
        if re.fullmatch(r'(0[1-9]|10)', l.strip()) and lines[i + 1].strip().isupper() and len(lines[i + 1].strip()) > 8 \
                and not HAN.search(lines[i + 1]):
            n = int(l)
            if n == (starts[-1][1] + 1 if starts else 1):
                starts.append((i, n))
    assert [n for _, n in starts] == list(range(1, 11)), [n for _, n in starts]
    out = {}
    for j, (i, n) in enumerate(starts):
        end = starts[j + 1][0] if j + 1 < len(starts) else len(lines)
        out[n] = {'title': lines[i + 1].strip(), 'body': lines[i + 2:end]}
    return out


def items(body, width=2):
    """Exercise items written as 'NN   text' (number, 3 spaces, text)."""
    res = []
    for l in body:
        m = re.match(r'^(\d{%d})\s{2,}(.*)$' % width, l)
        if m:
            res.append([int(m.group(1)), m.group(2).strip(), []])
        elif res and not set(l.strip()) <= set('_') and not l.startswith('PHẦN '):
            res[-1][2].append(l.strip())
    return res


def rows(body):
    """Answer table rows: a line with only a two-digit number starts a row."""
    res = []
    for l in body:
        if re.fullmatch(r'\d{2}', l.strip()):
            res.append([int(l), []])
        elif res:
            res[-1][1].append(l.strip())
    return res


def clean_sentence(s):
    return s.strip()


def blanks(s):
    return BLANK.sub('___', s)


def segment(sentence, tokens):
    """Order the given tokens (plus punctuation) to spell the model sentence."""
    target = sentence
    pool = Counter(tokens)
    out = []

    def go(pos):
        if pos == len(target):
            return not +pool
        ch = target[pos]
        if ch in PUNCT:
            out.append(ch)
            if go(pos + 1):
                return True
            out.pop()
            return False
        for t in sorted(pool, key=len, reverse=True):
            if pool[t] and target.startswith(t, pos):
                pool[t] -= 1
                out.append(t)
                if go(pos + len(t)):
                    return True
                out.pop()
                pool[t] += 1
        return False

    return list(out) if go(0) else None


def table_rows(body, n, cols):
    r = rows(body)
    got = [x for x in r if x[1]]
    assert [x[0] for x in got] == list(range(1, n + 1)), ([x[0] for x in got], n)
    for x in got:
        assert len(x[1]) >= cols, x
    return {x[0]: x[1] for x in got}


def parse_unit(unit, ex_lines, an_lines, src):
    ex = split_sections(ex_lines, False)
    an = split_sections(an_lines, True)
    for doc in (ex, an):
        body = doc[10]['body']
        cut = next((i for i, l in enumerate(body) if l.startswith('GHI CHÚ')), None)
        if cut is not None:
            assert 'không tính vào 100' in ' '.join(body[cut:cut + 2]) or doc is an, body[cut:cut + 2]
            doc[10]['body'] = body[:cut]
    header = ex_lines[1] if len(ex_lines) > 1 else ''
    assert f'BÀI SỐ {unit}' in header and '3.0' in header, header
    assert f'BÀI SỐ {unit}' in an_lines[1], an_lines[1]
    grammar_line = ex_lines[2]
    corrections = []
    qs = []
    base = {1: 0}
    for s in range(2, 11):
        base[s] = base[s - 1] + SECTION_SIZE[s - 1]

    def source(section, numbers, extra=None):
        d = {'file': src['exercises']['file'], 'sha256': src['exercises']['sha256'],
             'answer_file': src['answers']['file'], 'answer_sha256': src['answers']['sha256'],
             'unit': unit, 'section': section, 'section_title': SECTION_TITLES[section],
             'local_numbers': [n - base[section] for n in numbers], 'numbers': numbers}
        if extra:
            d.update(extra)
        return d

    def add(section, local, qtype, content, answer, explanation):
        numbers = [base[section] + n for n in (local if isinstance(local, list) else [local])]
        content['source'] = source(section, numbers)
        assert explanation and explanation.strip(), (unit, section, local)
        qs.append({'type': qtype, 'content': content, 'answer': answer, 'explanation': explanation.strip()})

    # 1. Sắp xếp
    ex1 = items(ex[1]['body'])
    an1 = table_rows(an[1]['body'], 12, 2)
    assert len(ex1) == 12
    for n, text, _ in ex1:
        tokens = [t.strip() for t in text.split('/') if t.strip()]
        model, expl = an1[n][0], ' '.join(an1[n][1:])
        order = segment(model, tokens)
        if order is None:
            raise AssertionError(f'Bài {unit} sắp xếp {n}: khối {tokens} không ghép ra {model}')
        shown = list(tokens) + [t for t in order if t in PUNCT and len(t) == 1]
        assert sorted(shown) == sorted(order)
        add(1, n, 'reorder', {'tokens': shown, 'translation': None}, order,
            f'Câu đúng: {model}\n{expl}')
        qs[-1]['content'].pop('translation')

    # 2. Điền từ, ngân hàng từ chung cả mục
    body = ex[2]['body']
    first = next(i for i, l in enumerate(body) if re.match(r'^01\s{2,}', l))
    instr = [l for l in body[:first] if not HAN.search(l)]
    bank = [l.strip() for l in body[:first] if HAN.search(l)]
    assert len(bank) == 16 and all(not re.search(r'\s', w) for w in bank), (unit, bank)
    ex2 = items(body[first:])
    an2 = table_rows(an[2]['body'], 16, 2)
    assert len(ex2) == 16
    used = []
    for n, text, more in ex2:
        assert not more, (unit, n, more)
        prompt = blanks(text)
        assert prompt.count('___') == 1, (unit, 2, n, text)
        word = an2[n][0]
        assert word in bank, (unit, n, word)
        used.append(word)
        add(2, n, 'fill_blank', {'prompt': prompt, 'word_bank': {
            'words': bank, 'instruction': ' '.join(instr[1:]) or 'Chọn đúng từ trong ngân hàng. Mỗi từ được sử dụng một lần.',
            'reuse': False, 'group': f'hsk4-new30-u{unit}-s2'}}, [word], f'Đáp án: {word}\n' + ' '.join(an2[n][1:]))
    assert sorted(used) == sorted(bank), (unit, 'bank usage')

    # 3. Viết lại câu
    ex3 = items(ex[3]['body'])
    an3 = table_rows(an[3]['body'], 12, 2)
    assert len(ex3) == 12
    for n, text, more in ex3:
        struct = [m for m in more if m.startswith('Cấu trúc bắt buộc')]
        assert len(struct) == 1, (unit, 3, n, more)
        st = re.sub(r'^Dùng\s+', '', struct[0].split(':', 1)[1].strip())
        model = an3[n][0]
        add(3, n, 'sentence_correction', {
            'prompt': f'Viết lại câu, giữ nguyên ý, dùng cấu trúc: {st}\n{text}',
            'hint': 'Viết lại câu hoàn chỉnh bằng chữ Hán. Câu này không chấm điểm — sau khi nộp, xem câu mẫu để tự đối chiếu.',
            'target_language': 'zh', 'self_check': True},
            [model], f'Câu mẫu: {model}\n' + ' '.join(an3[n][1:]))

    # 4. Dịch câu: A Trung→Việt (6), B Việt→Trung (6)
    ex4 = items(ex[4]['body'])
    assert len(ex4) == 12
    an4 = table_rows([l for l in an[4]['body'] if not l.startswith('PHẦN')], 12, 2)
    for n, text, more in ex4:
        assert not [m for m in more if not m.startswith('PHẦN')], (unit, 4, n, more)
        model, note = an4[n][0], ' '.join(an4[n][1:])
        if n <= 6:
            assert HAN.search(text) and not HAN.search(model), (unit, n)
            # Bản dịch tiếng Việt không chấm đúng từng chữ được: giáo viên chấm, HV xem bản gợi ý.
            add(4, n, 'essay', {'prompt': f'Dịch sang tiếng Việt:\n{text}', 'target_language': 'vi',
                                'hint': 'Dịch tự nhiên, đủ ý. Sau khi nộp, xem bản dịch gợi ý để tự đối chiếu.'},
                [model], f'Bản dịch gợi ý: {model}\nLưu ý: {note}')
        else:
            assert not HAN.search(text) and HAN.search(model), (unit, n)
            add(4, n, 'translation', {'prompt': text, 'target_language': 'zh', 'self_check': True,
                                      'hint': 'Câu này không chấm điểm — sau khi nộp, xem câu gợi ý để tự đối chiếu.'},
                [model], f'Câu tiếng Trung gợi ý: {model}\nLưu ý: {note}')

    # 5. Hội thoại: 4 đoạn × 4 ô
    body = ex[5]['body']
    heads = [i for i, l in enumerate(body) if re.match(r'^\d\.\s+HỘI THOẠI', l)]
    assert len(heads) == 4, (unit, heads)
    abody = an[5]['body']
    aheads = [i for i, l in enumerate(abody) if re.match(r'^\d\.\s+HỘI THOẠI', l)]
    assert len(aheads) == 4
    instr5 = ' '.join(l for l in body[:heads[0]] if not re.fullmatch(r'\d+ ô', l))
    for k, h in enumerate(heads):
        seg = body[h:heads[k + 1] if k + 1 < 4 else len(body)]
        title = re.sub(r'^\d\.\s+', '', seg[0]).strip()
        words = [w.strip() for w in seg[1].split('·')]
        assert len(words) == 4, (unit, k, seg[1])
        lines = [blanks(l.strip()) for l in seg[2:]]
        lines = [re.sub(r'^([AB]):\s+', r'\1: ', l) for l in lines]
        assert all(re.match(r'^[AB]: ', l) for l in lines), (unit, k, lines)
        prompt = '\n'.join(lines)
        assert prompt.count('___') == 4, (unit, k, prompt)
        aseg = abody[aheads[k]:aheads[k + 1] if k + 1 < 4 else len(abody)]
        assert re.sub(r'^\d\.\s+', '', aseg[0]).strip() == title, (unit, k)
        expl = [l for l in aseg if l.startswith('Giải thích')]
        assert len(expl) == 1
        cells = [l for l in aseg[1:] if l not in ('Ô trống', 'Từ cần điền') and not l.startswith('Giải thích')]
        assert cells[0::2] == ['1', '2', '3', '4'], (unit, k, cells)
        ans = cells[1::2]
        assert sorted(ans) == sorted(words), (unit, k, ans, words)
        add(5, [4 * k + i for i in range(1, 5)], 'fill_blank', {'prompt': f'{title}\n{prompt}', 'word_bank': {
            'words': words, 'instruction': instr5, 'reuse': False, 'group': f'hsk4-new30-u{unit}-s5-d{k + 1}'}},
            ans, f'Đáp án: {" · ".join(ans)}\n{expl[0].split(":", 1)[1].strip()}')

    # 6. Đặt câu
    ex6 = items(ex[6]['body'])
    an6 = table_rows(an[6]['body'], 10, 2)
    assert len(ex6) == 10
    for n, text, more in ex6:
        word = text.rstrip('→ ').strip()
        assert an6[n][0] == word, (unit, n, word, an6[n][0])
        rest = ' '.join(an6[n][1:])
        parts = re.split(r'\s{2,}', rest, maxsplit=1)
        model = parts[0].strip()
        assert HAN.search(model) and word.replace('……', '') [:1] in model, (unit, 6, n, model)
        add(6, n, 'essay', {'prompt': f'Đặt một câu tiếng Trung hoàn chỉnh với từ: {word}',
                            'hint': 'Câu cần đúng nghĩa, từ loại và ngữ cảnh của từ. Sau khi nộp, xem câu mẫu để tự đối chiếu.',
                            'target_language': 'zh'},
            [model], f'Câu mẫu: {model}\n' + (parts[1].strip() if len(parts) > 1 else ''))

    # 7. Trắc nghiệm gần/trái nghĩa hoặc phân biệt từ
    ex7 = items(ex[7]['body'])
    an7 = table_rows(an[7]['body'], 8, 2)
    assert len(ex7) == 8
    for n, text, more in ex7:
        assert len(more) == 1, (unit, 7, n, more)
        opts = re.split(r'\s{2,}(?=[A-D]\.\s)', more[0].strip())
        assert [o[:2] for o in opts] == ['A.', 'B.', 'C.', 'D.'], (unit, n, opts)
        opts = [o[2:].strip() for o in opts]
        m = re.match(r'^([A-D])\.\s*(.*)$', an7[n][0])
        assert m and opts['ABCD'.index(m.group(1))] == m.group(2).strip(), (unit, 7, n, an7[n][0], opts)
        add(7, n, 'multiple_choice', {'prompt': text, 'options': opts}, m.group(1),
            f'Đáp án: {an7[n][0]}\n' + ' '.join(an7[n][1:]))

    # 8. Sửa lỗi
    ex8 = items(ex[8]['body'])
    an8 = table_rows(an[8]['body'], 10, 2)
    assert len(ex8) == 10
    for n, text, more in ex8:
        assert not more, (unit, 8, n, more)
        model = an8[n][0]
        assert model != text, (unit, 8, n)
        add(8, n, 'sentence_correction', {'prompt': text, 'hint': 'Câu có một lỗi chính. Viết lại câu đúng bằng chữ Hán. Câu này không chấm điểm — sau khi nộp, xem câu đúng để tự đối chiếu.',
                                          'target_language': 'zh', 'self_check': True}, [model], f'Câu đúng: {model}\n' + ' '.join(an8[n][1:]))

    # 9. Dịch đoạn
    ex9 = items(ex[9]['body'])
    assert len(ex9) == 2
    abody = an[9]['body']
    ah = [i for i, l in enumerate(abody) if re.match(r'^0[12]\s+ĐOẠN', l)]
    assert len(ah) == 2
    for k, (n, text, more) in enumerate(ex9):
        passage = '\n'.join(m for m in more if m != 'BÀI DỊCH:')
        assert HAN.search(passage) and 'BÀI DỊCH:' in more, (unit, 9, n)
        aseg = abody[ah[k] + 1:ah[k + 1] if k == 0 else len(abody)]
        focus = [l for l in aseg if l.startswith('Các cấu trúc')]
        model = '\n'.join(l for l in aseg if not l.startswith('Các cấu trúc'))
        assert model and not HAN.search(model.replace('', '')[:20]), (unit, 9, k)
        add(9, n, 'essay', {'prompt': f'{text}\nDịch đoạn văn sau sang tiếng Việt, chú ý các cấu trúc ngữ pháp mục tiêu.',
                            'passage': passage, 'target_language': 'vi',
                            'hint': 'Sau khi nộp, xem bản dịch mẫu để tự đối chiếu.'},
            [model], f'Bản dịch mẫu:\n{model}' + (f'\n{focus[0]}' if focus else ''))

    # 10. Viết đoạn văn
    ex10 = items(ex[10]['body'])
    assert len(ex10) == 2, (unit, ex10)
    criteria_at = next((i for i, l in enumerate(ex[10]['body']) if l.startswith('TIÊU CHÍ')), None)
    criteria = []
    if criteria_at is not None:
        cb = ex[10]['body'][criteria_at + 1:]
        cb = [l for l in cb if l not in ('Tiêu chí', 'Yêu cầu')]
        criteria = [f'• {a}: {b}' for a, b in zip(cb[0::2], cb[1::2])]
    abody = an[10]['body']
    ah = [i for i, l in enumerate(abody) if re.match(r'^0[12]\s+CHỦ ĐỀ', l)]
    assert len(ah) == 2
    for k, (n, text, more) in enumerate(ex10):
        req = [m for m in more if m not in ('BÀI VIẾT:',) and not m.startswith('TIÊU CHÍ')]
        if criteria_at is not None and k == 1:
            req = req[:req.index('TIÊU CHÍ TỰ ĐÁNH GIÁ BÀI VIẾT')] if 'TIÊU CHÍ TỰ ĐÁNH GIÁ BÀI VIẾT' in req else req
            req = [r for r in req if r not in ('Tiêu chí', 'Yêu cầu') and f'• {r}' not in ' '.join(criteria)]
            req = req[:2]
        req = [r for r in req if r.startswith('Viết') or r.startswith('TỪ GỢI Ý')]
        assert len(req) == 2, (unit, 10, n, req)
        aseg = abody[ah[k] + 1:ah[k + 1] if k == 0 else len(abody)]
        notes = [l for l in aseg if l.startswith('Nhận xét')]
        model = '\n'.join(l for l in aseg if not l.startswith('Nhận xét') and HAN.search(l) and not l.startswith('Tiêu chí'))
        assert model and notes, (unit, 10, k, aseg[:3])
        expl = f'Bài viết mẫu:\n{model}\n{notes[0]}'
        if criteria:
            expl += '\nTiêu chí tự đánh giá:\n' + '\n'.join(criteria)
        prompt = f'{text}\n{req[0]}\n{re.sub(r"\s+", " ", req[1])}'
        add(10, n, 'essay', {'prompt': prompt, 'target_language': 'zh',
                             'hint': 'Viết thành đoạn văn có mở bài – phát triển ý – kết luận. Sau khi nộp, xem bài mẫu để tự đối chiếu.'},
            [model], expl)

    nums = sorted(n for q in qs for n in q['content']['source']['numbers'])
    assert nums == list(range(1, 101)), (unit, nums)
    return {'grammar_line': grammar_line, 'questions': qs, 'section7_title': ex[7]['title']}


def main():
    root = find_root()
    files = sources(root)
    WORK.mkdir(exist_ok=True)
    live = json.loads((BASE / 'live-lessons.json').read_text())
    assert live['name'] == TEXTBOOK['name']
    titles = {l['unit']: l['title'] for l in live['lessons']}
    assert sorted(titles) == list(range(1, 21))
    lessons = []
    manifest = {'root': 'Google Drive/Drive của tôi/TÀI LIỆU GIẢNG DẠY KAT/HSK4', 'textbook': TEXTBOOK, 'sources': []}
    for unit in range(1, 21):
        src = {}
        lines = {}
        for kind in ('exercises', 'answers'):
            f = files[(unit, kind)]
            src[kind] = {'file': f'{nfc(f.parent.name)}/{nfc(f.name)}', 'sha256': hashlib.sha256(f.read_bytes()).hexdigest()}
            lines[kind] = text_of(f)
            (WORK / f'u{unit:02d}-{kind}.txt').write_text('\n'.join(lines[kind]) + '\n')
        r = parse_unit(unit, lines['exercises'], lines['answers'], src)
        lessons.append({'unit': unit, 'title': titles[unit], 'questions': r['questions']})
        manifest['sources'].append({'unit': unit, **{k: v for k, v in src.items()}, 'grammar': r['grammar_line'],
                                    'section7': r['section7_title'], 'source_items': 100, 'records': len(r['questions']),
                                    'types': dict(Counter(q['type'] for q in r['questions']))})
        print(f'Bài {unit:2d}: {len(r["questions"])} bản ghi, 100 mục — {r["grammar_line"]}')
    hashes = Counter(s[k]['sha256'] for s in manifest['sources'] for k in ('exercises', 'answers'))
    assert all(v == 1 for v in hashes.values()), 'Có file nguồn trùng byte'
    payload = {'textbook': TEXTBOOK, 'lessons': lessons}
    PAYLOAD.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + '\n')
    manifest['payload_sha256'] = hashlib.sha256(PAYLOAD.read_bytes()).hexdigest()
    manifest['records'] = sum(len(l['questions']) for l in lessons)
    manifest['types'] = dict(Counter(q['type'] for l in lessons for q in l['questions']))
    (BASE / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'records': manifest['records'], 'types': manifest['types']}, ensure_ascii=False))


if __name__ == '__main__':
    main()

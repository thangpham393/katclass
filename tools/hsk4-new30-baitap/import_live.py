"""Plan / apply / verify bài tập HSK 4 3.0 (docx KAT) vào giáo trình hsk4-new30.

Chỉ ghi `questions` và `question_answers` (answer + explanation). Không sửa giáo trình,
bài học, từ vựng, bài đã giao hay lượt nộp. UUID xác định theo nội dung; chạy lại
bỏ qua câu đã có, bổ sung đáp án thiếu; nội dung/đáp án/giải thích bị sửa làm dừng.

  python3 tools/hsk4-new30-baitap/import_live.py           # lập kế hoạch
  python3 tools/hsk4-new30-baitap/import_live.py --apply   # ghi phần thiếu rồi đọc lại
  python3 tools/hsk4-new30-baitap/import_live.py --verify  # chỉ đọc lại toàn bộ
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import uuid

BASE = Path(__file__).resolve().parent
REPO = BASE.parent.parent
sys.path.insert(0, str(BASE.parent / 'hsk1-import'))
from import_live import Database, chunks, fetch_answers, key  # noqa: E402

PAYLOAD = REPO / 'supabase/library/hsk4-new30-baitap.json'
TAG = 'hsk4-new30-kat-docx'


def paged(db, table, query):
    result = []
    for offset in range(0, 100000, 250):
        batch = db.request(table, {**query, 'limit': '250', 'offset': str(offset)})
        result.extend(batch)
        if len(batch) < 250:
            return result
    raise RuntimeError('Pagination guard reached.')


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true')
    mode.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    subprocess.run(['node', str(BASE / 'validate-payload.cjs')], cwd=REPO, check=True)
    payload = json.loads(PAYLOAD.read_text())
    (BASE / 'work').mkdir(exist_ok=True)
    db = Database()
    tb = db.request('textbooks', {'select': '*', 'code': 'eq.hsk4-new30'})
    assert len(tb) == 1
    tb = tb[0]
    assert tb['level'] == 'HSK4' and tb['name'] == payload['textbook']['name']
    lessons = paged(db, 'lessons', {'select': '*', 'textbook_id': 'eq.' + tb['id'], 'order': 'unit,id'})
    by_unit = {l['unit']: l for l in lessons}
    assert len(lessons) == len(by_unit) == 20
    lesson_ids = [by_unit[l['unit']]['id'] for l in payload['lessons']]
    query = {'select': '*', 'lesson_id': 'in.(' + ','.join(lesson_ids) + ')', 'order': 'id'}
    existing = paged(db, 'questions', query)
    by_key = {}
    for q in existing:
        if q['is_test_snapshot']:
            continue
        k = key(q)
        assert k not in by_key, 'Duplicate active content; review before writing.'
        by_key[k] = q

    expected = []
    for l in payload['lessons']:
        lesson = by_unit[l['unit']]
        assert lesson['title'] == l['title'], f'Bài {l["unit"]}: tên bài đã đổi.'
        for q in l['questions']:
            row = {'lesson_id': lesson['id'], 'type': q['type'], 'content': q['content']}
            prior = by_key.get(key(row))
            qid = prior['id'] if prior else str(uuid.uuid5(uuid.NAMESPACE_URL, 'classhub-hsk4-new30-docx|' + key(row)))
            expected.append({'id': qid, **row, 'level': tb['level'], 'tags': [tb['code'], TAG],
                             'created_by': tb['created_by'], 'is_test_snapshot': False,
                             'answer': q['answer'], 'explanation': q['explanation']})
    assert len({q['id'] for q in expected}) == len(expected)

    current = []
    for group in chunks([q['id'] for q in expected], 100):
        current.extend(db.request('questions', {'select': '*', 'id': 'in.(' + ','.join(group) + ')', 'limit': '250'}))
    current_by_id = {q['id']: q for q in current}
    answers = {a['question_id']: a for a in fetch_answers(db, [q['id'] for q in expected], 'question_id,answer,explanation')}
    for q in expected:
        old = current_by_id.get(q['id'])
        if old:
            assert key(old) == key(q) and not old['is_test_snapshot'], f'ID/content conflict: {q["id"]}'
        if q['id'] in answers:
            a = answers[q['id']]
            assert a['answer'] == q['answer'] and a['explanation'] == q['explanation'], f'Edited answer: {q["id"]}'

    plan = [{'unit': l['unit'],
             'records': sum(q['content']['source']['unit'] == l['unit'] for q in expected),
             'new': sum(q['content']['source']['unit'] == l['unit'] and q['id'] not in current_by_id for q in expected)}
            for l in payload['lessons']]
    report = {'textbook_id': tb['id'], 'textbook_code': tb['code'],
              'payload_sha256': hashlib.sha256(PAYLOAD.read_bytes()).hexdigest(),
              'mode': 'apply' if args.apply else 'verify' if args.verify else 'plan',
              'source_items': 2000, 'expected_records': len(expected),
              'existing_questions_in_lessons': len(existing),
              'new_records': sum(p['new'] for p in plan),
              'missing_answers': sum(q['id'] not in answers for q in expected),
              'types': dict(Counter(q['type'] for q in expected)), 'lessons': plan}

    if not args.verify:
        ts = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        backup = {'textbook': tb, 'lessons': lessons, 'questions': existing,
                  'answers': fetch_answers(db, [q['id'] for q in existing]) if existing else []}
        (BASE / 'work' / f'before-{ts}.json').write_text(json.dumps(backup, ensure_ascii=False, indent=1) + '\n')
    if args.apply:
        for group in chunks(expected, 50):
            new = [{k: v for k, v in q.items() if k not in ('answer', 'explanation')} for q in group if q['id'] not in current_by_id]
            if new:
                db.request('questions', query={'on_conflict': 'id'}, data=new, prefer='resolution=ignore-duplicates,return=minimal')
            missing = [{'question_id': q['id'], 'answer': q['answer'], 'explanation': q['explanation']} for q in group if q['id'] not in answers]
            if missing:
                db.request('question_answers', query={'on_conflict': 'question_id'}, data=missing, prefer='resolution=ignore-duplicates,return=minimal')
        print(f'Đã ghi {report["new_records"]} câu hỏi mới.', flush=True)
    if args.apply or args.verify:
        actual = paged(db, 'questions', query)
        actual_by_id = {q['id']: q for q in actual}
        got = {a['question_id']: a for a in fetch_answers(db, [q['id'] for q in expected], 'question_id,answer,explanation')}
        for q in expected:
            old = actual_by_id.get(q['id'])
            assert old, f'Missing question: {q["id"]}'
            assert key(old) == key(q) and old['is_test_snapshot'] is False
            assert old['level'] == q['level'] and TAG in old['tags']
            assert got.get(q['id'], {}).get('answer') == q['answer'], f'Answer mismatch: {q["id"]}'
            assert got[q['id']]['explanation'] == q['explanation'], f'Explanation mismatch: {q["id"]}'
        assert db.request('textbooks', {'select': '*', 'id': 'eq.' + tb['id']})[0] == tb
        assert paged(db, 'lessons', {'select': '*', 'textbook_id': 'eq.' + tb['id'], 'order': 'unit,id'}) == lessons
        assert len([q for q in actual if TAG in (q['tags'] or [])]) == len(expected), 'Unexpected extra rows.'
        report.update({'verified_at': datetime.now(timezone.utc).isoformat(), 'verified_questions': len(expected),
                       'verified_answers_with_explanation': len(got), 'metadata_unchanged': True})
        (BASE / 'import-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
        print(f'VERIFIED {len(expected)} câu hỏi + đáp án + giải thích; giáo trình/bài học không đổi.')
    else:
        print(json.dumps({k: v for k, v in report.items() if k != 'lessons'}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

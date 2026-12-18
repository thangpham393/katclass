"""Một lần (18/12/2026): cập nhật content của các câu đã nhập theo payload mới
(self_check + gợi ý) cho viết lại câu, sửa lỗi, dịch Việt → Trung. Giữ nguyên ID,
đáp án, giải thích. Chỉ khác nhau ở self_check/hint mới được phép; khác hơn thì dừng."""
import json, sys
from pathlib import Path
BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE.parent / 'hsk1-import'))
from import_live import Database, chunks  # noqa: E402

import urllib.request, urllib.parse
db = Database()


def patch(qid, content):
    url = db.endpoint + 'questions?' + urllib.parse.urlencode({'id': 'eq.' + qid})
    req = urllib.request.Request(url, method='PATCH', data=json.dumps({'content': content}, ensure_ascii=False).encode(),
                                 headers={'apikey': db.secret, 'Authorization': 'Bearer ' + db.secret,
                                          'Content-Type': 'application/json', 'Prefer': 'return=minimal'})
    urllib.request.urlopen(req, timeout=45).read()
payload = json.loads((BASE.parent.parent / 'supabase/library/hsk4-new30-baitap.json').read_text())
rows = []
for off in range(0, 5000, 500):
    b = db.request('questions', {'select': 'id,type,content', 'tags': 'cs.{hsk4-new30-kat-docx}', 'order': 'id', 'limit': '500', 'offset': str(off)})
    rows += b
    if len(b) < 500: break
assert len(rows) == 1760
live = {(r['content']['source']['unit'], tuple(r['content']['source']['numbers'])): r for r in rows}
assert len(live) == 1760
changed = 0
for l in payload['lessons']:
    for q in l['questions']:
        r = live[(l['unit'], tuple(q['content']['source']['numbers']))]
        assert r['type'] == q['type']
        if r['content'] == q['content']: continue
        strip = lambda c: {k: v for k, v in c.items() if k not in ('self_check', 'hint')}
        assert strip(r['content']) == strip(q['content']), r['id']
        assert q['content'].get('self_check') is True
        patch(r['id'], q['content'])
        changed += 1
print('đã cập nhật', changed)

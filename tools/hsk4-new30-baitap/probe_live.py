"""Read-only probe of the HSK 4 3.0 textbook, lessons and existing questions."""
import sys, json
from pathlib import Path
BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE.parent/'hsk1-import'))
from import_live import Database
db=Database()
tb=db.request('textbooks',{'select':'id,code,name,level,created_by','code':'like.hsk4*'})
print(json.dumps(tb,ensure_ascii=False,indent=1))
t=[x for x in tb if x['code']=='hsk4-new30'][0]
ls=db.request('lessons',{'select':'id,unit,title','textbook_id':'eq.'+t['id'],'order':'unit'})
for l in ls: print(l['unit'],l['id'],l['title'])
ids=','.join(l['id'] for l in ls)
qs=db.request('questions',{'select':'id,type,tags,is_test_snapshot,lesson_id','lesson_id':'in.('+ids+')','limit':'5000'})
print('existing questions',len(qs))
from collections import Counter
print(Counter((q['type'],tuple(q['tags'] or [])) for q in qs))
r=db.request('question_answers',{'select':'question_id,explanation','limit':'1'})
print('explanation column ok',r[:1] is not None)

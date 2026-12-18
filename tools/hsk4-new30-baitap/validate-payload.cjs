// Kiểm tra payload HSK 4 3.0 trước khi ghi live: schema app, độ phủ 100 mục/bài,
// ngân hàng từ, khối sắp xếp, giải thích và không lộ đáp án trong đề.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const crypto = require('node:crypto');

const filename = path.resolve('src/lib/question-schema.ts');
const schema = new Module(filename);
schema._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename);

const payloadPath = 'supabase/library/hsk4-new30-baitap.json';
const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
const manifest = JSON.parse(fs.readFileSync('tools/hsk4-new30-baitap/manifest.json', 'utf8'));
const live = JSON.parse(fs.readFileSync('tools/hsk4-new30-baitap/live-lessons.json', 'utf8'));
assert.equal(manifest.payload_sha256, crypto.createHash('sha256').update(fs.readFileSync(payloadPath)).digest('hex'));
assert.equal(payload.textbook.code, 'hsk4-new30');
assert.equal(payload.textbook.name, live.name);
assert.deepEqual(payload.lessons.map(l => l.unit), Array.from({ length: 20 }, (_, i) => i + 1));

const sizes = { 1: 12, 2: 16, 3: 12, 4: 12, 5: 16, 6: 10, 7: 8, 8: 10, 9: 2, 10: 2 };
const types = {};
let records = 0;
for (const lesson of payload.lessons) {
  const src = manifest.sources.find(s => s.unit === lesson.unit);
  assert.equal(lesson.title, live.lessons.find(l => l.unit === lesson.unit).title);
  const numbers = [];
  const perSection = {};
  const banks = {};
  for (const q of lesson.questions) {
    schema.exports.validateQuestionDefinition(q);
    const s = q.content.source;
    assert.equal(s.unit, lesson.unit);
    assert.equal(s.file, src.exercises.file); assert.equal(s.sha256, src.exercises.sha256);
    assert.equal(s.answer_sha256, src.answers.sha256);
    assert(typeof q.explanation === 'string' && q.explanation.trim().length > 5, 'Thiếu giải thích');
    numbers.push(...s.numbers);
    perSection[s.section] = (perSection[s.section] ?? 0) + s.numbers.length;
    const contentText = JSON.stringify({ ...q.content, source: undefined });
    assert(!/ĐÁP ÁN|Giải thích|Câu mẫu|Bản dịch gợi ý/.test(contentText), 'Lộ phần đáp án trong đề');
    if (['translation', 'sentence_correction', 'essay'].includes(q.type)) {
      for (const a of q.answer) assert(!contentText.includes(a), `Đáp án nằm sẵn trong đề: ${lesson.unit}/${s.numbers}`);
    }
    if (q.type === 'fill_blank') {
      const bank = q.content.word_bank;
      assert(bank && bank.reuse === false);
      for (const a of q.answer) assert(bank.words.includes(a));
      (banks[bank.group] ??= []).push(...q.answer);
      if (s.section === 5) assert.deepEqual([...q.answer].sort(), [...bank.words].sort());
    }
    if (q.type === 'reorder') assert.notDeepEqual(q.content.tokens, q.answer, 'Khối sắp xếp chưa bị đảo');
    const selfCheck = [3, 8].includes(s.section) || (s.section === 4 && q.type === 'translation');
    assert.equal(q.content.self_check === true, selfCheck, `self_check sai ở ${lesson.unit}/${s.numbers}`);
    types[q.type] = (types[q.type] ?? 0) + 1;
    records++;
  }
  assert.deepEqual(numbers.slice().sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i + 1), `Bài ${lesson.unit} thiếu/trùng mục`);
  for (const [sec, n] of Object.entries(sizes)) assert.equal(perSection[sec], n, `Bài ${lesson.unit} mục ${sec}`);
  const s2 = banks[`hsk4-new30-u${lesson.unit}-s2`];
  assert.equal(new Set(s2).size, 16, `Bài ${lesson.unit}: ngân hàng từ mục 2 phải dùng mỗi từ một lần`);
}
assert.equal(records, manifest.records);
console.log(`OK: ${payload.lessons.length} bài, ${records} bản ghi, 2000 mục nguồn`, types);

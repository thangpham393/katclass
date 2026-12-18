-- Câu dịch / viết lại / sửa câu có content.self_check = true: KHÔNG chấm điểm.
-- Không tính vào điểm bài, không cần giáo viên chấm; sau khi nộp học viên thấy
-- bài làm của mình + đáp án tham khảo + giải thích. Dùng cho bài tập HSK 4 3.0
-- (viết lại câu, sửa lỗi sai, dịch Việt → Trung). Chạy sau 0052 (và 0080).
-- Câu không có self_check giữ nguyên cách chấm. Lượt nộp cũ giữ review đã lưu. Chạy lại an toàn.
begin;

create or replace function public.grade_question_answer(qtype text, content jsonb, expected jsonb, actual jsonb)
returns table(total int, correct int)
language plpgsql immutable parallel safe set search_path = pg_catalog, public as $$
begin
  if content ->> 'self_check' = 'true' then
    -- Câu tham khảo: không chấm, không tính vào điểm, không chờ giáo viên.
    return query select 0, 0;
  elsif qtype = 'essay' then
    return query select 0, 0;
  elsif qtype in ('translation', 'sentence_correction') then
    return query select 1, public.written_answer_matches(expected, actual)::int;
  elsif qtype = 'hanzi_pinyin' or (qtype = 'reorder' and content ->> 'require_pinyin' = 'true') then
    return query select 2,
      public.written_answer_matches(expected -> 'hanzi', actual -> 'hanzi')::int +
      public.pinyin_answer_matches(expected -> 'pinyin', actual -> 'pinyin')::int;
  elsif qtype in ('matching', 'multi_matching', 'reading') then
    return query select count(*)::int, count(*) filter (where a.value = actual -> a.key)::int
      from jsonb_each(case when jsonb_typeof(expected) = 'object' then expected else '{}'::jsonb end) a;
  else
    return query select 1, coalesce(expected = actual, false)::int;
  end if;
end;
$$;

create or replace function public.build_question_review(qtype text, content jsonb, expected jsonb, actual jsonb, legacy boolean default false)
returns jsonb language plpgsql immutable parallel safe set search_path = pg_catalog, public as $$
declare
  parts jsonb := '[]'::jsonb;
  g record;
  item record;
  matched boolean;
  reading_type text;
begin
  if content ->> 'self_check' = 'true' then
    return jsonb_build_object('type', qtype, 'content', content, 'actual', actual, 'total', 0, 'correct', 0,
      'parts', jsonb_build_array(jsonb_build_object('key', 'answer', 'label', 'Bài làm', 'expected', expected,
        'actual', actual, 'correct', null,
        'reason', 'Câu này không chấm điểm. Tự đối chiếu bài làm với đáp án tham khảo và giải thích bên dưới; cách diễn đạt khác vẫn có thể đúng.')));
  end if;
  select * into g from public.grade_question_answer(qtype, content, expected, actual);
  if qtype = 'essay' then
    -- No model essay is sent to students as an automatic "correct answer".
    parts := jsonb_build_array(public.question_review_part('answer', 'Bài làm', null, actual, null, ''));
  elsif qtype = 'hanzi_pinyin' or (qtype = 'reorder' and content ->> 'require_pinyin' = 'true') then
    matched := public.written_answer_matches(expected -> 'hanzi', actual -> 'hanzi');
    parts := parts || jsonb_build_array(public.question_review_part('hanzi', 'Chữ Hán', expected -> 'hanzi', actual -> 'hanzi', matched,
      'Chữ Hán chưa khớp đáp án mẫu. Đối chiếu các chữ và thứ tự trong câu; khoảng trắng và dấu câu không ảnh hưởng điểm.'));
    matched := case when legacy then public.written_answer_matches(expected -> 'pinyin', actual -> 'pinyin')
      else public.pinyin_answer_matches(expected -> 'pinyin', actual -> 'pinyin') end;
    parts := parts || jsonb_build_array(public.question_review_part('pinyin', 'Pinyin', expected -> 'pinyin', actual -> 'pinyin', matched,
      case when legacy then 'Lượt nộp cũ chấm theo cả dấu thanh. Quy tắc mới cho phép nhập không dấu.'
      else 'Âm Pinyin chưa khớp đáp án mẫu. Có thể bỏ dấu thanh, dùng số thanh và viết liền; ü, v, u: được xem là tương đương.' end));
    select count(*) filter(where (p ->> 'correct')::boolean)::int into g.correct from jsonb_array_elements(parts) p;
  elsif qtype in ('matching', 'multi_matching', 'reading') then
    for item in select key, value from jsonb_each(case when jsonb_typeof(expected) = 'object' then expected else '{}'::jsonb end) order by key loop
      reading_type := content -> 'items' -> (case when qtype = 'reading' then item.key::int else 0 end) ->> 'type';
      parts := parts || jsonb_build_array(public.question_review_part(item.key,
        case when qtype = 'multi_matching' then 'Mục ' || (split_part(item.key, ':', 1)::int + 1) || ' · ' || coalesce(content -> 'columns' -> split_part(item.key, ':', 2)::int ->> 'label', 'Cột')
          when qtype = 'reading' then 'Câu đọc hiểu ' || (item.key::int + 1) else 'Cặp nối ' || (item.key::int + 1) end,
        item.value, actual -> item.key, coalesce(item.value = actual -> item.key, false),
        case when qtype = 'reading' and reading_type = 'short_answer' then 'Câu trả lời chưa khớp đáp án mẫu của câu đọc hiểu. Đối chiếu với thông tin trong đoạn văn.'
          when qtype = 'reading' then 'Lựa chọn chưa đúng theo đoạn văn. Đối chiếu câu hỏi với đáp án bên dưới.'
          else 'Bạn nối chưa đúng mục tương ứng. Xem cặp chữ Hán, phiên âm hoặc nghĩa đúng bên dưới.' end));
    end loop;
  elsif qtype = 'fill_blank' and jsonb_typeof(expected) = 'array' then
    for item in select value, ordinality from jsonb_array_elements(expected) with ordinality loop
      parts := parts || jsonb_build_array(public.question_review_part((item.ordinality - 1)::text, 'Chỗ trống ' || item.ordinality,
        item.value, actual -> (item.ordinality::int - 1), coalesce(item.value = actual -> (item.ordinality::int - 1), false),
        'Từ điền chưa khớp đáp án của ô này. Bài điền từ cần đúng tất cả các ô để có điểm câu hỏi.'));
    end loop;
  else
    parts := jsonb_build_array(public.question_review_part('answer', 'Câu trả lời', expected, actual, g.correct = g.total,
      case when qtype in ('translation', 'sentence_correction') then 'Câu trả lời chưa khớp các mẫu được chấp nhận. Đối chiếu với mẫu bên dưới; hệ thống bỏ qua khoảng trắng và dấu câu, chưa chấm các cách diễn đạt khác theo nghĩa.'
        when qtype = 'reorder' then 'Các từ chưa đúng thứ tự hoặc còn thiếu từ. So sánh câu đã xếp với câu đúng bên dưới.'
        else 'Bạn chọn đáp án chưa đúng. Đối chiếu nội dung lựa chọn với đáp án đúng bên dưới.' end));
  end if;
  return jsonb_build_object('type', qtype, 'content', content, 'actual', actual, 'total', g.total, 'correct', g.correct, 'parts', parts);
end;
$$;

revoke all on function public.grade_question_answer(text, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.build_question_review(text, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;

commit;

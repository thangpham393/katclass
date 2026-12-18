-- Sau khi nộp bài, học viên xem được cả giải thích / bài mẫu của câu tự luận (essay):
-- đặt câu, dịch sang tiếng Việt, dịch đoạn, viết đoạn văn (bộ bài tập HSK 4 3.0).
-- Trước đây 0052 ẩn explanation của essay. Phần tự luận vẫn "Chờ giáo viên chấm",
-- không tính đúng/sai tự động, và đáp án mẫu (expected) vẫn không gửi như "đáp án đúng".
-- Chỉ thay build_homework_review; không đổi câu hỏi, đáp án, lượt nộp hay điểm đã có.
-- Lượt nộp cũ giữ review đã lưu lúc nộp. Chạy lại an toàn.
begin;

create or replace function public.build_homework_review(hw_id uuid, answers jsonb, legacy boolean default false)
returns jsonb language sql stable set search_path = pg_catalog, public as $$
  select coalesce(jsonb_agg(public.build_question_review(q.type, q.content, qa.answer, answers -> q.id::text, legacy)
    || jsonb_build_object('question_id', q.id, 'explanation', qa.explanation)
    order by hq.sort, q.id), '[]'::jsonb)
  from public.homework_questions hq join public.questions q on q.id = hq.question_id
  join public.question_answers qa on qa.question_id = q.id
  where hq.homework_id = hw_id;
$$;

revoke all on function public.build_homework_review(uuid, jsonb, boolean) from public, anon, authenticated;

commit;

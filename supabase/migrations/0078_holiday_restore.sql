-- =====================================================================
-- 0078: XOÁ NGÀY NGHỈ → ĐƯA BUỔI ĐÃ DỜI VỀ LỊCH CŨ.
-- Chạy SAU 0077_center_holidays.sql.
--
-- • center_holiday_moves: mỗi lần "Dời buổi đã sinh" (apply_center_holiday)
--   ghi lại vị trí cũ (ngày, giờ, phòng, GV) và vị trí mới của từng buổi.
-- • remove_center_holiday(id, apply): đưa các buổi đó về vị trí cũ rồi xoá
--   ngày nghỉ. Chỉ đưa về buổi còn đúng chỗ đã dời tới, chưa học, chưa huỷ
--   và vị trí cũ chưa qua; lớp nào vướng trùng GV/phòng với lớp khác thì
--   giữ nguyên lớp đó và báo lại. Ngày nghỉ vẫn được xoá.
-- • Lưu ý: các lần dời làm TRƯỚC khi chạy 0078 không có nhật ký nên không
--   tự quay về được.
-- =====================================================================

create table if not exists public.center_holiday_moves (
  id bigint generated always as identity primary key,
  holiday_id uuid not null references public.center_holidays (id) on delete cascade,
  session_id uuid not null references public.sessions (id) on delete cascade,
  class_id uuid not null references public.classes (id) on delete cascade,
  old_date date not null,
  old_start time not null,
  old_end time not null,
  old_room uuid,
  old_teacher uuid,
  new_date date not null,
  new_start time not null,
  new_end time not null,
  created_at timestamptz not null default now()
);

create index if not exists center_holiday_moves_holiday_idx
  on public.center_holiday_moves (holiday_id, class_id);

alter table public.center_holiday_moves enable row level security;
drop policy if exists center_holiday_moves_read on public.center_holiday_moves;
create policy center_holiday_moves_read on public.center_holiday_moves
  for select to authenticated using (public.has_perm('classes.manage'));

-- ---------------------------------------------------------------------
-- apply_center_holiday: như 0077, thêm ghi nhật ký trước khi dời.
-- ---------------------------------------------------------------------
create or replace function public.apply_center_holiday(
  p_holiday_id uuid,
  p_apply boolean default false
)
returns table (
  class_id uuid,
  class_name text,
  in_holiday int,
  moved int,
  last_old date,
  last_new date,
  held_in_holiday int,
  conflict text,
  applied boolean
)
security definer
set search_path = public
language plpgsql
as $$
#variable_conflict use_column
declare
  h center_holidays;
  v_from date;
  r record;
  v_in int;
  v_held int;
  v_moved int;
  v_conf text;
  v_last_old date;
  v_last_new date;
begin
  if not public.has_perm('classes.manage') then
    raise exception 'Bạn không có quyền sửa lịch lớp.' using errcode = '42501';
  end if;
  select * into h from center_holidays where id = p_holiday_id;
  if not found then
    raise exception 'Không tìm thấy ngày nghỉ.';
  end if;
  v_from := greatest(h.start_date, current_date);
  if v_from > h.end_date then
    return;
  end if;

  for r in
    select c.id, c.name
      from classes c
     where (h.branch_id is null or c.branch_id = h.branch_id)
       and c.status in ('planned', 'active')
       and exists (select 1 from class_schedules cs where cs.class_id = c.id)
       and exists (
         select 1 from sessions s
          where s.class_id = c.id and s.status <> 'cancelled'
            and s.date between v_from and h.end_date
       )
     order by c.name
  loop
    select count(*) filter (where s.type = 'regular' and s.status = 'scheduled'
                              and not exists (select 1 from teaching_logs t where t.session_id = s.id)
                              and not exists (select 1 from attendance a where a.session_id = s.id)),
           count(*) filter (where not (s.type = 'regular' and s.status = 'scheduled'
                              and not exists (select 1 from teaching_logs t where t.session_id = s.id)
                              and not exists (select 1 from attendance a where a.session_id = s.id)))
      into v_in, v_held
      from sessions s
     where s.class_id = r.id and s.status <> 'cancelled'
       and s.date between v_from and h.end_date;

    if v_in = 0 then
      class_id := r.id; class_name := r.name; in_holiday := 0; moved := 0;
      last_old := null; last_new := null; held_in_holiday := v_held;
      conflict := null; applied := false;
      return next;
      continue;
    end if;

    drop table if exists _holiday_plan;
    create temp table _holiday_plan on commit drop as
      select x.* from public.reschedule_class_sessions(r.id, v_from, false) x;

    select count(*), max(p.old_date), max(p.new_date),
           string_agg(distinct to_char(p.new_date, 'DD/MM') || ' ' || p.conflict, '; ')
      into v_moved, v_last_old, v_last_new, v_conf
      from _holiday_plan p;

    applied := false;
    if p_apply and v_conf is null and v_moved > 0 then
      -- Ghi vị trí cũ (phòng/GV lấy từ buổi trước khi dời) để xoá ngày nghỉ thì trả về
      insert into center_holiday_moves
        (holiday_id, session_id, class_id, old_date, old_start, old_end, old_room, old_teacher,
         new_date, new_start, new_end)
      select p_holiday_id, p.session_id, r.id, p.old_date, p.old_start, p.old_end, s.room_id, s.teacher_id,
             p.new_date, p.new_start, p.new_end
        from _holiday_plan p
        join sessions s on s.id = p.session_id;

      perform public.reschedule_class_sessions(r.id, v_from, true);
      applied := true;
    end if;

    class_id := r.id; class_name := r.name; in_holiday := v_in; moved := v_moved;
    last_old := v_last_old; last_new := v_last_new; held_in_holiday := v_held;
    conflict := v_conf;
    return next;
  end loop;
end;
$$;

revoke all on function public.apply_center_holiday(uuid, boolean) from public;
grant execute on function public.apply_center_holiday(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- remove_center_holiday: xem trước (p_apply = false) hoặc đưa buổi về lịch
-- cũ + xoá ngày nghỉ (p_apply = true).
-- ---------------------------------------------------------------------
create or replace function public.remove_center_holiday(
  p_holiday_id uuid,
  p_apply boolean default false
)
returns table (
  class_id uuid,
  class_name text,
  restorable int,  -- số buổi đưa về được
  skipped int,     -- buổi đã học / đã đổi lịch sau đó / vị trí cũ đã qua → giữ nguyên
  conflict text,   -- trùng GV/phòng → giữ nguyên cả lớp
  applied boolean
)
security definer
set search_path = public
language plpgsql
as $$
#variable_conflict use_column
declare
  h center_holidays;
  r record;
  v_class text;
begin
  if not public.has_perm('classes.manage') then
    raise exception 'Bạn không có quyền sửa lịch lớp.' using errcode = '42501';
  end if;
  select * into h from center_holidays where id = p_holiday_id;
  if not found then
    raise exception 'Không tìm thấy ngày nghỉ.';
  end if;

  -- Mỗi buổi: vị trí cũ = lần ghi ĐẦU, vị trí mới = lần ghi CUỐI (nếu dời 2 lần)
  drop table if exists _restore_plan;
  create temp table _restore_plan on commit drop as
  with first_move as (
    select distinct on (m.session_id) m.session_id, m.class_id,
           m.old_date, m.old_start, m.old_end, m.old_room, m.old_teacher
      from center_holiday_moves m
     where m.holiday_id = p_holiday_id
     order by m.session_id, m.id
  ),
  last_move as (
    select distinct on (m.session_id) m.session_id, m.new_date, m.new_start, m.new_end
      from center_holiday_moves m
     where m.holiday_id = p_holiday_id
     order by m.session_id, m.id desc
  )
  select f.*, l.new_date, l.new_start, l.new_end,
         row_number() over (order by f.session_id) as rn,
         (s.status = 'scheduled'
           and s.date = l.new_date and s.start_time = l.new_start
           and f.old_date >= current_date
           and not exists (select 1 from teaching_logs t where t.session_id = s.id)
           and not exists (select 1 from attendance a where a.session_id = s.id)
           -- vị trí cũ rơi vào một kỳ nghỉ khác thì thôi
           and not exists (
             select 1 from center_holidays o
              where o.id <> p_holiday_id
                and f.old_date between o.start_date and o.end_date
                and (o.branch_id is null or o.branch_id = c.branch_id)
           )) as ok
    from first_move f
    join last_move l on l.session_id = f.session_id
    join sessions s on s.id = f.session_id
    join classes c on c.id = f.class_id;

  alter table _restore_plan add column conflict text;

  -- Vị trí cũ đã có buổi khác của chính lớp (không nằm trong kế hoạch) → bỏ buổi đó
  update _restore_plan p set ok = false
   where p.ok and exists (
     select 1 from sessions o
      where o.class_id = p.class_id and o.date = p.old_date and o.start_time = p.old_start
        and o.id not in (select session_id from _restore_plan where ok)
   );

  update _restore_plan p set conflict = coalesce(
      (select 'GV trùng ' || to_char(p.old_date, 'DD/MM') || ': ' || coalesce(c2.name, 'buổi học bù')
         from sessions o left join classes c2 on c2.id = o.class_id
        where p.old_teacher is not null and o.teacher_id = p.old_teacher
          and o.status <> 'cancelled'
          and o.id not in (select session_id from _restore_plan where ok)
          and tsrange(o.date + o.start_time, o.date + o.end_time)
              && tsrange(p.old_date + p.old_start, p.old_date + p.old_end)
        limit 1),
      (select 'Phòng trùng ' || to_char(p.old_date, 'DD/MM') || ': ' || coalesce(c2.name, 'buổi học bù')
         from sessions o left join classes c2 on c2.id = o.class_id
        where p.old_room is not null and o.room_id = p.old_room
          and o.status <> 'cancelled'
          and o.id not in (select session_id from _restore_plan where ok)
          and tsrange(o.date + o.start_time, o.date + o.end_time)
              && tsrange(p.old_date + p.old_start, p.old_date + p.old_end)
        limit 1))
   where p.ok;

  -- Lớp có buổi vướng trùng → giữ nguyên cả lớp để không đảo thứ tự buổi
  for r in
    select p.class_id, c.name,
           count(*) filter (where p.ok) as n_ok,
           count(*) filter (where not p.ok) as n_skip,
           string_agg(distinct p.conflict, '; ') as conf
      from _restore_plan p join classes c on c.id = p.class_id
     group by p.class_id, c.name
     order by c.name
  loop
    class_id := r.class_id; class_name := r.name;
    restorable := r.n_ok; skipped := r.n_skip; conflict := r.conf;
    applied := p_apply and r.conf is null and r.n_ok > 0;
    return next;
  end loop;

  if not p_apply then
    return;
  end if;

  delete from _restore_plan p
   where not p.ok
      or p.class_id in (select q.class_id from _restore_plan q where q.conflict is not null);

  perform set_config('classhub.bulk_reschedule', 'on', true);
  -- Bước 1: đỗ tạm để unique (lớp, ngày, giờ) + chặn trùng GV/phòng không vướng nhau
  update sessions s
     set teacher_id = null, room_id = null,
         start_time = time '00:00' + p.rn * interval '1 second',
         end_time = time '00:00' + (p.rn + 1) * interval '1 second'
    from _restore_plan p
   where s.id = p.session_id;
  -- Bước 2: về vị trí cũ
  update sessions s
     set date = p.old_date, start_time = p.old_start, end_time = p.old_end,
         room_id = p.old_room, teacher_id = p.old_teacher
    from _restore_plan p
   where s.id = p.session_id;
  perform set_config('classhub.bulk_reschedule', 'off', true);

  -- Báo HV/PH mỗi lớp 1 thông báo
  for r in select distinct p.class_id from _restore_plan p loop
    select c.name into v_class from classes c where c.id = r.class_id;
    with stu as (
      select cs.student_id as sid
        from class_students cs
       where cs.class_id = r.class_id and cs.status = 'active'
      union
      select mc.student_id
        from makeup_credits mc
        join _restore_plan p on p.session_id = mc.makeup_session_id
       where mc.status = 'scheduled'
    )
    insert into notifications (recipient_id, type, title, body, link)
    select x.pid, 'schedule_change', 'Lớp học lại theo lịch cũ',
           'Trung tâm huỷ ngày nghỉ "' || h.name || '" — lớp ' || coalesce(v_class, '?')
             || ' học lại theo lịch cũ từ ngày ' || to_char(greatest(h.start_date, current_date), 'DD/MM/YYYY') || '.',
           x.link
      from (
        select sid as pid, '/student'::text as link from stu
        union
        select ps.parent_id, '/parent'
          from parent_students ps join stu on stu.sid = ps.student_id
      ) x;
  end loop;

  delete from center_holidays where id = p_holiday_id;
end;
$$;

revoke all on function public.remove_center_holiday(uuid, boolean) from public;
grant execute on function public.remove_center_holiday(uuid, boolean) to authenticated;

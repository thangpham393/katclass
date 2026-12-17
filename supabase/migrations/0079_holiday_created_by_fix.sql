-- =====================================================================
-- 0079: Sửa lỗi tạo ngày nghỉ "violates foreign key constraint
-- center_holidays_created_by_fkey".
-- Chạy SAU 0078_holiday_restore.sql.
--
-- 0077 đặt created_by default auth.uid(), nhưng từ 0004 profiles.id tách
-- khỏi auth.users (profiles.user_id mới là id đăng nhập) → phải dùng
-- my_profile_id().
-- =====================================================================

alter table public.center_holidays
  alter column created_by set default public.my_profile_id();

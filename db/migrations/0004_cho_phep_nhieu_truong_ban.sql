-- Quyết định 02/12/2026: cho phép nhiều Bậc 01.01 (Trưởng Ban Biên tập) hiệu lực cùng lúc.
-- Bỏ ràng buộc "tối đa 1 HEAD" (0001_init_schema.sql). Giữ nguyên ràng buộc 1 ACTING_HEAD.
-- Quay lại: CREATE UNIQUE INDEX uq_members_single_active_head ON members (role)
--   WHERE role = 'HEAD' AND access_enabled = true AND archived_at IS NULL AND activity_status <> 'INACTIVE';
--   (chỉ chạy được khi còn tối đa 1 HEAD hiệu lực)
DROP INDEX IF EXISTS uq_members_single_active_head;

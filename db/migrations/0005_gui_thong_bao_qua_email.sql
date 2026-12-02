-- Gửi thông báo quan trọng qua email (SMTP dùng chung với cổng thông tin).
-- Mỗi thông báo có trạng thái email riêng; tác vụ định kỳ (mỗi phút) gửi các bản PENDING theo lô.
--   NONE     : loại thông báo không gửi email
--   PENDING  : chờ gửi (hoặc chờ gửi lại sau lỗi tạm thời)
--   SENDING  : đang được một lượt chạy xử lý (lượt chạy hỏng giữa chừng sẽ được nhận lại sau 10 phút)
--   SENT / SKIPPED (không có email, tài khoản bị khóa, đã đọc trên web) / FAILED (hết số lần thử) / EXPIRED (quá cũ)
ALTER TABLE notifications
  ADD COLUMN email_status TEXT NOT NULL DEFAULT 'NONE'
    CHECK (email_status IN ('NONE', 'PENDING', 'SENDING', 'SENT', 'SKIPPED', 'FAILED', 'EXPIRED')),
  ADD COLUMN email_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN email_last_attempt_at TIMESTAMPTZ,
  ADD COLUMN email_sent_at TIMESTAMPTZ,
  ADD COLUMN email_error TEXT;

CREATE INDEX idx_notifications_email_queue
  ON notifications (created_at)
  WHERE email_status IN ('PENDING', 'SENDING');

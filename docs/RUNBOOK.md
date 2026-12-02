# Hướng dẫn Vận hành, Triển khai & Khôi phục (`RUNBOOK.md`)

## 1. Preflight trên máy chủ trước khi triển khai chung (Bắt buộc)
Người có quyền vận hành máy chủ cổng thông tin kiểm tra các chỉ số sau trước khi deploy `tnth-work`:
- Bộ nhớ & CPU: `free -h`, `uptime`, `docker stats --no-stream`
- Ổ đĩa & phân vùng: `df -h` (đảm bảo dư tối thiểu 20% headroom sau khi cấp quota 5GB cho `/srv/tnth-work/uploads`)
- Kết nối PostgreSQL hiện tại và cấu hình `max_connections`
- DNS & WAF OneShield cho subdomain dự kiến `work.thanhnientruonghoc.io.vn`

## 2. Chuẩn bị database dùng chung với cổng thông tin (chạy một lần)
`tnth-work` nằm trong **cùng database** với cổng thông tin, ở schema `work`, đăng nhập bằng role `tnth_work`.
Role này không đọc/ghi được bảng của cổng, chỉ đọc view `work.portal_accounts`.
Sao lưu trước, rồi chạy bằng superuser (`<db>` là database cổng đang dùng):
```bash
docker exec -i tnth-db-1 psql -U postgres -d <db> -v work_password="$WORK_DB_PASSWORD" < deploy/setup-shared-db.sql
```
**Lưu ý khi khôi phục database cổng:** `pg_restore --no-owner --role=... --no-acl` sẽ đổi chủ sở hữu schema `work`
và mất phân quyền của `tnth_work`. Script khôi phục của cổng phải xử lý schema `work` riêng.

## 3. Kho tệp private & cấu hình môi trường
```bash
sudo mkdir -p /srv/tnth-work/uploads
sudo chown -R 1000:1000 /srv/tnth-work/uploads
sudo chmod 700 /srv/tnth-work/uploads
```
Tạo `.env.production` (quyền `600`, không commit):
```
APP_ENV=production
APP_URL=https://work.thanhnientruonghoc.io.vn
PORTAL_AUTH_MODE=shared
DATABASE_URL=postgres://tnth_work:<mật khẩu>@db:5432/<db>?sslmode=disable
```

## 4. Build, migration, dữ liệu nền, tài khoản quản trị đầu tiên
```bash
docker compose build
docker compose run --rm work-web node scripts/db-migrate.mjs
docker compose run --rm work-web node scripts/db-seed.mjs
docker compose run --rm -e ALLOW_HEAD_BOOTSTRAP=true work-web node scripts/bootstrap-admin.mjs admin.bbt "Quản trị viên"
```
Lệnh cuối tạo tài khoản **nội bộ** bậc 01.01 và in mật khẩu tạm một lần. Đăng nhập rồi đổi mật khẩu trong Cài đặt.
Sau đó vào **Thành viên → Cấp quyền**, tìm tài khoản cổng thông tin theo email và chọn cấp bậc, tổ.

(`scripts/bootstrap-head.mjs` vẫn dùng được nếu muốn đặt Trưởng Ban là một tài khoản cổng thông tin.)

## 5. Khởi động, Caddy, cron
1. `docker compose up -d` (không mở cổng ra máy chủ; vào qua mạng `tnth_internal`).
2. Thêm khối trong `deploy/Caddyfile.work.example` vào Caddyfile của cổng thông tin rồi nạp lại Caddy.
   **Không mở `file_server` cho `/srv/tnth-work/uploads`.**
3. Kiểm tra: `curl -fsS https://work.thanhnientruonghoc.io.vn/api/v1/health/ready`
4. Cron nhắc deadline & nhiệm vụ định kỳ:
   ```cron
   * * * * * docker compose -f /root/tnth-work/docker-compose.yml exec -T work-web node scripts/jobs.cjs >> /var/log/tnth-work-jobs.log 2>&1
   ```

### Email thông báo
Thông báo cần hành động (giao việc, sắp đến hạn, quá hạn, đổi hạn, xin dời hạn, nghiệm thu/yêu cầu sửa,
biểu quyết, Hội đồng điều hành) được gửi thêm qua email bằng SMTP của cổng thông tin. Thêm vào `.env.production`
các biến `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (giống `.env.production` của cổng) và `MAIL_FROM`,
rồi `docker compose up -d` để nạp lại.
- Tác vụ mỗi phút gửi tối đa 40 thư/lượt; lỗi máy chủ thư tự thử lại (2, 4, 8, 16 phút), quá 5 lần thì `FAILED`.
- Không gửi khi người nhận đã đọc trên web, bị thu hồi quyền hoặc không có email; thư chờ quá 12 giờ bị bỏ.
- Email nhận: tài khoản cổng dùng email đăng nhập của cổng; tài khoản nội bộ dùng email trong hồ sơ.
- Kiểm tra: `docker compose exec -T work-web node scripts/jobs.cjs --verify-email` (chỉ đăng nhập SMTP),
  `... --test-email <địa chỉ>` (gửi 1 thư thử). Tắt nhanh: `EMAIL_NOTIFICATIONS=off`.
- Theo dõi: `SELECT email_status, count(*) FROM work.notifications GROUP BY 1;`

## 6. Sao lưu & Khôi phục (Backup / Restore)
- Chạy hằng đêm (cùng lúc khóa dọn orphan): `bash scripts/backup.sh`
- Đồng bộ thư mục `/var/backups/tnth-work` sang kho lưu trữ mã hóa **ngoài máy chủ** (ví dụ `restic` hoặc `rclone` mã hóa).
- Kiểm thử restore định kỳ vào DB/thư mục test:
  ```bash
  bash scripts/restore.sh /var/backups/tnth-work/<timestamp> <TEST_DATABASE_URL> /tmp/work-uploads-test
  ```

## 7. Rollback nhanh khi lỗi deploy
1. Dừng container mới hoặc quay lại tag image cũ (`tnth-work:previous`).
2. Không tự chạy `DROP TABLE` trên production; chỉ restore từ bản dump trước migration nếu thực sự cần và đã có xác nhận của người vận hành.

-- Chuẩn bị database dùng chung với cổng thông tin. Chạy MỘT lần bằng superuser, trong database của cổng:
--   psql -U postgres -d <db_cổng_thông_tin> -v work_password="<mật khẩu mạnh>" -f setup-shared-db.sql
-- Không sửa bảng nào của cổng: chỉ thêm role tnth_work, schema work và view chỉ đọc work.portal_accounts.
--
-- Gỡ bỏ:  DROP SCHEMA work CASCADE;
--         REVOKE CONNECT ON DATABASE <db> FROM tnth_work;  DROP ROLE tnth_work;
\set ON_ERROR_STOP on
BEGIN;

CREATE ROLE tnth_work LOGIN PASSWORD :'work_password' NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20;
GRANT CONNECT ON DATABASE :"DBNAME" TO tnth_work;

CREATE SCHEMA work AUTHORIZATION tnth_work;
REVOKE ALL ON SCHEMA work FROM PUBLIC;
ALTER ROLE tnth_work IN DATABASE :"DBNAME" SET search_path = work;

-- View chạy bằng quyền của chủ sở hữu (superuser) nên tnth_work không cần quyền trên bảng của cổng.
-- Chỉ lộ đúng các cột cần cho đăng nhập và cấp quyền.
CREATE VIEW work.portal_accounts AS
SELECT a.id::text       AS id,
       a.username::text AS username,
       a.email::text    AS email,
       a.password_hash::text AS password_hash,
       a.status::text   AS status,
       a.contact_person::text AS display_name
FROM public.accounts a
WHERE a.deleted_at IS NULL;

REVOKE ALL ON work.portal_accounts FROM PUBLIC;
GRANT SELECT ON work.portal_accounts TO tnth_work;

COMMIT;

-- 0006_v3_roles_meetings_chat_archive.sql
-- Nâng cấp V3 theo Bảng mô tả web phân công (cập nhật 06/12/2026):
-- 1) Mở rộng lên 11 cấp bậc: thêm Bậc 07 (CHIEF_SECRETARY - Chánh Thư ký) và Bậc 08 (DEPUTY_SECRETARY - Phó Chánh Thư ký)
-- 2) Bổ sung 6 nhóm trường trình độ & chứng chỉ trên member_profiles
-- 3) Kho tài liệu lưu trữ nội bộ (4 khối phân quyền chặt chẽ: Mật, Tuyệt mật, Biên bản HĐĐH, Biên bản Tổ & Toàn Ban)
-- 4) Nhắc lịch họp trực tuyến (Họp HĐĐH, Họp Tổ chuyên môn, Họp toàn thể Ban), xác nhận tham dự (RSVP) & nộp biên bản PDF tính KPI cho Bậc 07/08
-- 5) Nhóm chat công việc nội bộ (nhắn tin, 5 cảm xúc tương tác, quản lý thành viên)

-- 1. Mở rộng ràng buộc 11 cấp bậc trên members, member_role_history và purpose trên files
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'members'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE members DROP CONSTRAINT %I', c_name);
  END LOOP;

  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'member_role_history'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%new_role%'
  LOOP
    EXECUTE format('ALTER TABLE member_role_history DROP CONSTRAINT %I', c_name);
  END LOOP;

  FOR c_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'files'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%purpose%'
  LOOP
    EXECUTE format('ALTER TABLE files DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE members
  ADD CONSTRAINT chk_members_role_v3 CHECK (
    role IN (
      'HEAD',
      'ACTING_HEAD',
      'DEPUTY_INSPECTOR',
      'DEPUTY',
      'TEAM_LEAD',
      'TEAM_DEPUTY',
      'MEMBER',
      'COLLABORATOR',
      'OBSERVER',
      'CHIEF_SECRETARY',
      'DEPUTY_SECRETARY'
    )
  );

ALTER TABLE member_role_history
  ADD CONSTRAINT chk_member_role_history_new_role_v3 CHECK (
    new_role IN (
      'HEAD',
      'ACTING_HEAD',
      'DEPUTY_INSPECTOR',
      'DEPUTY',
      'TEAM_LEAD',
      'TEAM_DEPUTY',
      'MEMBER',
      'COLLABORATOR',
      'OBSERVER',
      'CHIEF_SECRETARY',
      'DEPUTY_SECRETARY'
    )
  );

ALTER TABLE files
  ADD CONSTRAINT chk_files_purpose_v3 CHECK (
    purpose IN (
      'AVATAR',
      'SUBMISSION',
      'MISSION_ATTACHMENT',
      'COMMENT',
      'REGULATION',
      'CONDUCT_EVIDENCE',
      'COUNCIL_DOCUMENT',
      'INITIATIVE',
      'GRAPHIC_ASSET',
      'MEETING_ATTACHMENT',
      'MEETING_MINUTES',
      'DOCUMENT_ARCHIVE',
      'CHAT_ATTACHMENT'
    )
  );

-- 2. Bổ sung 6 nhóm trường trình độ & chứng chỉ trong member_profiles
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS general_education_level TEXT NOT NULL DEFAULT '';
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS professional_qualification TEXT NOT NULL DEFAULT '';
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS political_theory_level TEXT NOT NULL DEFAULT '';
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS foreign_languages JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS it_certificates JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE member_profiles ADD COLUMN IF NOT EXISTS training_certificates JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Đóng dấu bảo mật khi lưu trữ hồ sơ trình Hội đồng điều hành
ALTER TABLE council_items ADD COLUMN IF NOT EXISTS archive_classification TEXT NOT NULL DEFAULT 'NONE'
  CHECK (archive_classification IN ('NONE', 'CONFIDENTIAL', 'TOP_SECRET'));

-- 4. Kho tài liệu lưu trữ nội bộ (4 khối tài liệu)
CREATE TABLE IF NOT EXISTS archive_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  block TEXT NOT NULL CHECK (
    block IN ('CONFIDENTIAL', 'TOP_SECRET', 'COUNCIL_MINUTES', 'GENERAL_MINUTES')
  ),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  security_stamp TEXT NOT NULL DEFAULT 'NORMAL' CHECK (
    security_stamp IN ('NORMAL', 'CONFIDENTIAL', 'TOP_SECRET')
  ),
  source_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (
    source_type IN ('MANUAL', 'COUNCIL_ITEM', 'MEETING_MINUTES', 'MISSION')
  ),
  source_id UUID,
  links JSONB NOT NULL DEFAULT '[]'::jsonb,
  file_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_archive_documents_block ON archive_documents (block, archived_at DESC) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_archive_documents_source ON archive_documents (source_type, source_id);

-- 5. Nhắc lịch họp trực tuyến & xác nhận tham dự & biên bản PDF
CREATE TABLE IF NOT EXISTS meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  meeting_type TEXT NOT NULL CHECK (meeting_type IN ('COUNCIL', 'TEAM', 'ALL_HANDS')),
  team_id UUID REFERENCES teams(id) ON DELETE RESTRICT,
  scheduled_at TIMESTAMPTZ NOT NULL,
  agenda TEXT NOT NULL DEFAULT '',
  meeting_url TEXT NOT NULL DEFAULT '',
  attachment_file_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  linked_council_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'COMPLETED', 'CANCELLED')),
  minutes_due_at TIMESTAMPTZ NOT NULL,
  minutes_file_id UUID REFERENCES files(id) ON DELETE SET NULL,
  minutes_uploaded_by UUID REFERENCES members(id) ON DELETE RESTRICT,
  minutes_uploaded_at TIMESTAMPTZ,
  minutes_on_time BOOLEAN NOT NULL DEFAULT false,
  minutes_archive_doc_id UUID REFERENCES archive_documents(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meetings_scheduled ON meetings (scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetings_type_status ON meetings (meeting_type, status, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS meeting_participants (
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_mandatory BOOLEAN NOT NULL DEFAULT true,
  rsvp_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (rsvp_status IN ('PENDING', 'ATTENDING', 'DECLINED')),
  decline_reason TEXT NOT NULL DEFAULT '',
  responded_at TIMESTAMPTZ,
  PRIMARY KEY (meeting_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_meeting_participants_member ON meeting_participants (member_id, rsvp_status);

-- 6. Nhóm chat công việc nội bộ
CREATE TABLE IF NOT EXISTS chat_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_group_members (
  group_id UUID NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  added_by UUID REFERENCES members(id) ON DELETE RESTRICT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_group_members_member ON chat_group_members (member_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES chat_groups(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  body TEXT NOT NULL DEFAULT '',
  file_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  reply_to_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_group_time ON chat_messages (group_id, created_at ASC);

CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  reaction TEXT NOT NULL CHECK (reaction IN ('HEART', 'LIKE', 'HAHA', 'SAD', 'ANGRY')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, member_id, reaction)
);

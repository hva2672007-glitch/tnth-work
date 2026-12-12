-- Migration 0007: Hỗ trợ đính kèm tệp feedback khi nghiệm thu / trả lại yêu cầu chỉnh sửa

ALTER TABLE reviews
  ADD COLUMN IF NOT EXISTS feedback_file_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
DECLARE
  con_name text;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  WHERE c.conrelid = 'files'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%purpose%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE files DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE files
  ADD CONSTRAINT files_purpose_check CHECK (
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
      'CHAT_ATTACHMENT',
      'REVIEW_FEEDBACK'
    )
  );

import { query, type DbClient } from "@/server/db";

/**
 * Loại thông báo cần người nhận hành động → gửi thêm email (tác vụ định kỳ gửi theo lô, xem email.ts).
 * Các thông báo còn lại chỉ hiện trên chuông của web.
 */
export const EMAIL_EVENT_TYPES: ReadonlySet<string> = new Set([
  // Được giao việc
  "TASK_ASSIGNED",
  "TASK_AWAITING_DELEGATION",
  "TASK_UNBLOCKED",
  "ASSIGNMENT_TRANSFERRED_IN",
  // Hạn nộp
  "DEADLINE_APPROACHING",
  "DEADLINE_OVERDUE",
  "DEADLINE_CHANGED",
  "DEADLINE_EXTENSION_REQUESTED",
  "DEADLINE_EXTENSION_APPROVED",
  "DEADLINE_EXTENSION_REJECTED",
  // Nghiệm thu
  "PRODUCT_SUBMITTED",
  "SUBMISSION_REVISION_REQUIRED",
  // Biểu quyết, Hội đồng điều hành
  "APPROVAL_REQUESTED",
  "COUNCIL_ITEM_SUBMITTED",
  "COUNCIL_RED_ALERT",
  // Lịch họp trực tuyến
  "MEETING_SCHEDULED",
  "MEETING_REMINDER",
]);

export interface NotificationInput {
  recipientId: string;
  eventType: string;
  targetType: string;
  targetId?: string | null;
  title: string;
  message: string;
  link?: string;
  dedupeKey?: string | null;
  payload?: Record<string, unknown>;
}

export async function createNotification(input: NotificationInput, tx?: DbClient): Promise<void> {
  const sql = `
    INSERT INTO notifications (recipient_id, event_type, target_type, target_id, title, message, link, dedupe_key, payload, email_status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
    ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  `;
  const params = [
    input.recipientId,
    input.eventType,
    input.targetType,
    input.targetId ?? null,
    input.title,
    input.message,
    input.link ?? "/",
    input.dedupeKey ?? null,
    JSON.stringify(input.payload ?? {}),
    EMAIL_EVENT_TYPES.has(input.eventType) ? "PENDING" : "NONE",
  ];
  if (tx) {
    await tx.query(sql, params);
  } else {
    await query(sql, params);
  }
}

export async function createNotifications(
  recipientIds: string[],
  template: Omit<NotificationInput, "recipientId">,
  tx?: DbClient,
): Promise<void> {
  const uniqueIds = [...new Set(recipientIds.filter(Boolean))];
  for (const recipientId of uniqueIds) {
    await createNotification({ ...template, recipientId }, tx);
  }
}

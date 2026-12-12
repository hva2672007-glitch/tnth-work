"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileDown,
  FileText,
  Plus,
  Upload,
  Users,
  Video,
  XCircle,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/components/app-shell";
import { RoleBadge } from "@/components/badges";
import {
  MEETING_RSVP_LABELS,
  MEETING_TYPE_LABELS,
  type MeetingRsvpStatus,
  type MeetingStatus,
  type MeetingType,
  type MemberRole,
} from "@/lib/constants";
import { formatVnDateTime } from "@/lib/date";

interface MeetingItem {
  id: string;
  code: string;
  title: string;
  meetingType: MeetingType;
  teamId: string | null;
  teamName: string | null;
  scheduledAt: string;
  agenda: string;
  meetingUrl: string;
  attachments: Array<{ id: string; originalName: string; sizeBytes: number }>;
  linkedCouncilItems: Array<{ id: string; code: string; title: string; status: string }>;
  status: MeetingStatus;
  minutesDueAt: string;
  minutesFile: {
    id: string;
    originalName: string;
    uploadedByName: string | null;
    uploadedAt: string | null;
    onTime: boolean;
    archiveDocId: string | null;
  } | null;
  creatorName: string;
  createdAt: string;
  myRsvp: {
    status: MeetingRsvpStatus;
    declineReason: string;
    respondedAt: string | null;
  } | null;
  rsvpSummary: {
    total: number;
    attending: number;
    declined: number;
    pending: number;
  };
  participants: Array<{
    memberId: string;
    displayName: string;
    role: string;
    rsvpStatus: MeetingRsvpStatus;
    declineReason: string;
    respondedAt: string | null;
  }>;
  canUploadMinutes: boolean;
  canCancel: boolean;
}

interface TeamOption {
  id: string;
  code: string;
  name: string;
}

interface CouncilOption {
  id: string;
  code: string;
  title: string;
  status: string;
}

const RSVP_TONE: Record<MeetingRsvpStatus, string> = {
  PENDING: "text-amber-700",
  ATTENDING: "text-emerald-700",
  DECLINED: "text-red-700",
};

function defaultDatetimeLocal(hoursAhead: number): string {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function MeetingsContent() {
  const { actor, capabilities } = useAuth();
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("id");

  const [filterType, setFilterType] = useState<MeetingType | "ALL">("ALL");
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [councilItems, setCouncilItems] = useState<CouncilOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(highlightId);

  // Form tạo lịch họp
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [meetingType, setMeetingType] = useState<MeetingType>("TEAM");
  const [teamId, setTeamId] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => defaultDatetimeLocal(24));
  const [minutesDueAt, setMinutesDueAt] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [agenda, setAgenda] = useState("");
  const [selectedCouncilIds, setSelectedCouncilIds] = useState<string[]>([]);
  const [uploadedAttachments, setUploadedAttachments] = useState<Array<{ id: string; originalName: string }>>([]);
  const [uploadingAttach, setUploadingAttach] = useState(false);
  const [creating, setCreating] = useState(false);

  // RSVP decline inline state
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Secretary PDF upload state
  const [minutesMeetingId, setMinutesMeetingId] = useState<string | null>(null);
  const [minutesNote, setMinutesNote] = useState("");
  const [minutesFile, setMinutesFile] = useState<{ id: string; originalName: string } | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);

  const canCreateAll = Boolean(capabilities?.canCreateAllMeetingTypes);
  const canCreate = Boolean(capabilities?.canCreateMeeting);

  const selectableTeams = useMemo(() => {
    if (canCreateAll) return teams;
    const leadIds = actor?.leadTeamIds ?? [];
    if (leadIds.length === 0) return teams;
    return teams.filter((t) => leadIds.includes(t.id));
  }, [teams, canCreateAll, actor?.leadTeamIds]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filterType !== "ALL" ? `?type=${filterType}` : "";
      const [list, metaTeams] = await Promise.all([
        apiFetch<MeetingItem[]>(`/api/v1/meetings${qs}`),
        apiFetch<TeamOption[]>("/api/v1/teams").catch(() => [] as TeamOption[]),
      ]);
      setMeetings(list);
      setTeams(metaTeams);
      if (canCreateAll) {
        apiFetch<{ items?: CouncilOption[] } | CouncilOption[]>("/api/v1/council")
          .then((res) => setCouncilItems(Array.isArray(res) ? res : (res.items ?? [])))
          .catch(() => setCouncilItems([]));
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách lịch họp.");
    } finally {
      setLoading(false);
    }
  }, [filterType, canCreateAll]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const effectiveMeetingType: MeetingType = canCreateAll ? meetingType : "TEAM";
  const effectiveTeamId = teamId || selectableTeams[0]?.id || "";

  const handleUploadAttachments = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingAttach(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("purpose", "MEETING_ATTACHMENT");
      for (const f of Array.from(files)) form.append("files", f);
      const res = await apiFetch<{ files: Array<{ id: string; originalName: string }> }>("/api/v1/files", {
        method: "POST",
        body: form,
      });
      setUploadedAttachments((prev) => [...prev, ...res.files]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tải tệp đính kèm thất bại.");
    } finally {
      setUploadingAttach(false);
    }
  };

  const handleCreateMeeting = async () => {
    if (title.trim().length < 3) {
      setError("Vui lòng nhập tên cuộc họp (tối thiểu 3 ký tự).");
      return;
    }
    if (!scheduledAt) {
      setError("Vui lòng chọn thời gian họp.");
      return;
    }
    if (effectiveMeetingType === "TEAM" && !effectiveTeamId) {
      setError("Họp Tổ chuyên môn bắt buộc chọn Tổ phụ trách.");
      return;
    }

    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ id: string; code: string; participantCount: number }>("/api/v1/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          meetingType: effectiveMeetingType,
          teamId: effectiveMeetingType === "TEAM" ? effectiveTeamId : null,
          scheduledAt: new Date(scheduledAt).toISOString(),
          minutesDueAt: minutesDueAt ? new Date(minutesDueAt).toISOString() : null,
          meetingUrl: meetingUrl.trim(),
          agenda: agenda.trim(),
          attachmentFileIds: uploadedAttachments.map((f) => f.id),
          linkedCouncilItemIds: effectiveMeetingType === "COUNCIL" ? selectedCouncilIds : [],
        }),
      });
      setNotice(`Đã tạo lịch họp ${res.code} và gửi thông báo tới ${res.participantCount} thành viên.`);
      setTitle("");
      setAgenda("");
      setMeetingUrl("");
      setMinutesDueAt("");
      setSelectedCouncilIds([]);
      setUploadedAttachments([]);
      setShowCreate(false);
      setExpandedId(res.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo lịch họp.");
    } finally {
      setCreating(false);
    }
  };

  const handleRsvp = async (meetingId: string, status: "ATTENDING" | "DECLINED", reason?: string) => {
    setBusyActionId(meetingId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/meetings/${meetingId}/rsvp`, {
        method: "POST",
        body: JSON.stringify({ status, reason: reason ?? "" }),
      });
      setDecliningId(null);
      setDeclineReason("");
      setNotice(status === "ATTENDING" ? "Đã xác nhận tham gia cuộc họp." : "Đã gửi lý do vắng họp tới người chủ trì.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật xác nhận tham gia.");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleUploadMinutesPdf = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const f = files[0];
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      setError("Biên bản cuộc họp bắt buộc định dạng PDF (.pdf).");
      return;
    }
    setUploadingPdf(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("purpose", "MEETING_MINUTES");
      form.append("files", f);
      const res = await apiFetch<{ files: Array<{ id: string; originalName: string }> }>("/api/v1/files", {
        method: "POST",
        body: form,
      });
      if (res.files[0]) setMinutesFile(res.files[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải tệp PDF biên bản.");
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleSubmitMinutes = async (meetingId: string) => {
    if (!minutesFile) {
      setError("Vui lòng chọn tệp PDF biên bản cuộc họp trước khi nộp.");
      return;
    }
    setBusyActionId(meetingId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        status: string;
        minutesOnTime: boolean;
        archiveCode: string;
      }>(`/api/v1/meetings/${meetingId}/minutes`, {
        method: "POST",
        body: JSON.stringify({ fileId: minutesFile.id, note: minutesNote.trim() }),
      });
      setMinutesMeetingId(null);
      setMinutesFile(null);
      setMinutesNote("");
      setNotice(
        `Đã hoàn thành cuộc họp và tự động lưu biên bản vào Kho tài liệu (${res.archiveCode}). ${
          res.minutesOnTime ? "Ghi nhận +1 điểm KPI Thư ký (đúng hạn)." : "Biên bản nộp sau hạn nên không cộng điểm đúng hạn."
        }`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể nộp biên bản cuộc họp.");
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCancelMeeting = async (meetingId: string, code: string) => {
    if (!window.confirm(`Bạn chắc chắn muốn hủy lịch họp ${code}?`)) return;
    setBusyActionId(meetingId);
    setError(null);
    try {
      await apiFetch(`/api/v1/meetings/${meetingId}/cancel`, { method: "POST" });
      setNotice(`Đã hủy lịch họp ${code}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể hủy lịch họp.");
    } finally {
      setBusyActionId(null);
    }
  };

  const toggleCouncilPick = (id: string) => {
    setSelectedCouncilIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Calendar className="h-6 w-6 text-blue-600" /> Lịch họp trực tuyến
          </h1>
          <p className="text-sm text-slate-500">
            Thông báo tự động theo cơ cấu, bắt buộc xác nhận tham gia / lý do vắng, Thư ký nộp biên bản PDF tự lưu vào Kho tài liệu
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> {showCreate ? "Đóng biểu mẫu" : "Tạo lịch họp mới"}
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

      {/* Biểu mẫu tạo lịch họp */}
      {showCreate && canCreate && (
        <section className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-5">
          <h2 className="text-base font-bold text-slate-900">Tạo lịch họp trực tuyến mới</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tên cuộc họp *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Họp giao ban Hội đồng điều hành tháng 12/2026"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Loại cuộc họp *</label>
              <select
                value={effectiveMeetingType}
                onChange={(e) => setMeetingType(e.target.value as MeetingType)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {canCreateAll && <option value="COUNCIL">{MEETING_TYPE_LABELS.COUNCIL.name}</option>}
                <option value="TEAM">{MEETING_TYPE_LABELS.TEAM.name}</option>
                {canCreateAll && <option value="ALL_HANDS">{MEETING_TYPE_LABELS.ALL_HANDS.name}</option>}
              </select>
              <p className="mt-1 text-[11px] text-slate-500">
                {MEETING_TYPE_LABELS[effectiveMeetingType].participantsHint} · {MEETING_TYPE_LABELS[effectiveMeetingType].secretaryHint}
              </p>
            </div>

            {effectiveMeetingType === "TEAM" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tổ chuyên môn *</label>
                <select
                  value={effectiveTeamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {selectableTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Thời gian bắt đầu họp *</label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Hạn Thư ký nộp biên bản PDF (mặc định +24h sau giờ họp)
              </label>
              <input
                type="datetime-local"
                value={minutesDueAt}
                onChange={(e) => setMinutesDueAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Link phòng họp trực tuyến (Google Meet / Zoom / Teams)</label>
              <input
                type="url"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                placeholder="https://meet.google.com/..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nội dung / Chương trình cuộc họp</label>
              <textarea
                rows={3}
                value={agenda}
                onChange={(e) => setAgenda(e.target.value)}
                placeholder="Liệt kê các nội dung trọng tâm cần thảo luận và quyết nghị..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            {effectiveMeetingType === "COUNCIL" && councilItems.length > 0 && (
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Gắn tài liệu đang trình Hội đồng điều hành ({selectedCouncilIds.length} đã chọn)
                </label>
                <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2.5">
                  {councilItems.slice(0, 25).map((ci) => (
                    <label key={ci.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={selectedCouncilIds.includes(ci.id)}
                        onChange={() => toggleCouncilPick(ci.id)}
                        className="rounded border-slate-300"
                      />
                      <span className="font-mono font-semibold text-blue-700">{ci.code}</span>
                      <span className="truncate text-slate-700">{ci.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tài liệu đính kèm cuộc họp (tùy chọn)</label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" /> {uploadingAttach ? "Đang tải..." : "Tải tệp đính kèm"}
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    disabled={uploadingAttach}
                    onChange={(e) => void handleUploadAttachments(e.target.files)}
                  />
                </label>
                {uploadedAttachments.map((f) => (
                  <span key={f.id} className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-1 text-xs text-blue-800">
                    {f.originalName}
                    <button
                      type="button"
                      onClick={() => setUploadedAttachments((prev) => prev.filter((x) => x.id !== f.id))}
                      className="font-bold text-blue-600 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreateMeeting()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {creating ? "Đang tạo..." : "Phát hành lịch họp"}
            </button>
          </div>
        </section>
      )}

      {/* Bộ lọc loại cuộc họp */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(["ALL", "COUNCIL", "TEAM", "ALL_HANDS"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setFilterType(t)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              filterType === t ? "bg-blue-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t === "ALL" ? "Tất cả lịch họp" : MEETING_TYPE_LABELS[t].name}
          </button>
        ))}
      </div>

      {/* Danh sách lịch họp */}
      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">Đang tải danh sách lịch họp...</div>
      ) : meetings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          Chưa có lịch họp nào trong mục này.
        </div>
      ) : (
        <div className="space-y-4">
          {meetings.map((m) => {
            const isExpanded = expandedId === m.id;
            const isScheduled = m.status === "SCHEDULED";
            const isCompleted = m.status === "COMPLETED";
            const isCancelled = m.status === "CANCELLED";

            return (
              <article
                key={m.id}
                className={`rounded-xl border bg-white p-5 shadow-xs transition ${
                  highlightId === m.id ? "border-blue-400 ring-2 ring-blue-100" : "border-slate-200"
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">
                        {m.code}
                      </span>
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                        {MEETING_TYPE_LABELS[m.meetingType].name}
                        {m.teamName ? ` · ${m.teamName}` : ""}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isCompleted
                            ? "bg-emerald-50 text-emerald-700"
                            : isCancelled
                              ? "bg-slate-100 text-slate-500"
                              : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {isCompleted ? "Đã hoàn thành (Có biên bản)" : isCancelled ? "Đã hủy" : "Đang mở lịch"}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900">{m.title}</h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <Clock className="h-3.5 w-3.5 text-blue-600" />
                        Họp lúc: {formatVnDateTime(m.scheduledAt)}
                      </span>
                      <span>Chủ trì / Tạo lịch: {m.creatorName}</span>
                      <span>Hạn biên bản: {formatVnDateTime(m.minutesDueAt)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {m.meetingUrl && isScheduled && (
                      <a
                        href={m.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Video className="h-3.5 w-3.5" /> Vào phòng họp
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {m.canCancel && (
                      <button
                        type="button"
                        disabled={busyActionId === m.id}
                        onClick={() => void handleCancelMeeting(m.id, m.code)}
                        className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        Hủy lịch
                      </button>
                    )}
                  </div>
                </div>

                {m.agenda && (
                  <p className="mt-3 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-justify text-xs leading-relaxed text-slate-700">{m.agenda}</p>
                )}

                {/* Tài liệu đính kèm & Tài liệu trình HĐĐH */}
                {(m.attachments.length > 0 || m.linkedCouncilItems.length > 0) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {m.attachments.map((f) => (
                      <a
                        key={f.id}
                        href={`/api/v1/files/${f.id}/download`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        <FileDown className="h-3.5 w-3.5" /> {f.originalName}
                      </a>
                    ))}
                    {m.linkedCouncilItems.map((c) => (
                      <Link
                        key={c.id}
                        href="/council"
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                      >
                        <FileText className="h-3.5 w-3.5" /> HĐĐH {c.code}: {c.title}
                      </Link>
                    ))}
                  </div>
                )}

                {/* Xác nhận tham gia (RSVP) */}
                {isScheduled && m.myRsvp && (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-xs">
                        <span className="font-semibold text-slate-700">Xác nhận của bạn: </span>
                        <span className={`font-bold ${RSVP_TONE[m.myRsvp.status]}`}>
                          {MEETING_RSVP_LABELS[m.myRsvp.status]}
                        </span>
                        {m.myRsvp.status === "DECLINED" && m.myRsvp.declineReason && (
                          <span className="ml-1 text-slate-600">(Lý do: {m.myRsvp.declineReason})</span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyActionId === m.id}
                          onClick={() => void handleRsvp(m.id, "ATTENDING")}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            m.myRsvp.status === "ATTENDING"
                              ? "bg-emerald-600 text-white"
                              : "border border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50"
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Tham gia
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === m.id}
                          onClick={() => {
                            setDecliningId(decliningId === m.id ? null : m.id);
                            setDeclineReason(m.myRsvp?.declineReason ?? "");
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            m.myRsvp.status === "DECLINED"
                              ? "bg-red-600 text-white"
                              : "border border-red-300 bg-white text-red-700 hover:bg-red-50"
                          }`}
                        >
                          <XCircle className="h-3.5 w-3.5" /> Không tham gia
                        </button>
                      </div>
                    </div>

                    {decliningId === m.id && (
                      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={declineReason}
                          onChange={(e) => setDeclineReason(e.target.value)}
                          placeholder="Nhập bắt buộc lý do không thể tham gia cuộc họp..."
                          className="flex-1 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={busyActionId === m.id || declineReason.trim().length < 3}
                          onClick={() => void handleRsvp(m.id, "DECLINED", declineReason)}
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          Gửi lý do vắng
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Biên bản PDF cuộc họp */}
                {m.minutesFile ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-emerald-900">Biên bản cuộc họp (PDF): {m.minutesFile.originalName}</div>
                      <div className="text-emerald-800">
                        Thư ký nộp: {m.minutesFile.uploadedByName} · {formatVnDateTime(m.minutesFile.uploadedAt)} ·{" "}
                        {m.minutesFile.onTime ? (
                          <span className="font-bold text-emerald-700">Đúng hạn (+1 điểm KPI)</span>
                        ) : (
                          <span className="font-semibold text-amber-700">Nộp sau hạn</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/v1/files/${m.minutesFile.id}/download`}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                      >
                        <FileDown className="h-3.5 w-3.5" /> Tải biên bản PDF
                      </a>
                      <Link
                        href="/archive"
                        className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Xem Kho tài liệu
                      </Link>
                    </div>
                  </div>
                ) : (
                  m.canUploadMinutes && (
                    <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-indigo-900">
                          Nhiệm vụ Thư ký cuộc họp: Nộp biên bản PDF để hoàn thành &amp; tự động lưu Kho tài liệu
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMinutesMeetingId(minutesMeetingId === m.id ? null : m.id);
                            setMinutesFile(null);
                            setMinutesNote("");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <Upload className="h-3.5 w-3.5" /> Cập nhật biên bản PDF
                        </button>
                      </div>

                      {minutesMeetingId === m.id && (
                        <div className="mt-3 space-y-2.5 border-t border-indigo-200 pt-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">
                              <Upload className="h-3.5 w-3.5" /> {uploadingPdf ? "Đang tải PDF..." : "Chọn tệp .pdf"}
                              <input
                                type="file"
                                accept="application/pdf,.pdf"
                                className="hidden"
                                disabled={uploadingPdf}
                                onChange={(e) => void handleUploadMinutesPdf(e.target.files)}
                              />
                            </label>
                            {minutesFile && (
                              <span className="rounded bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700">
                                ✓ {minutesFile.originalName}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={minutesNote}
                            onChange={(e) => setMinutesNote(e.target.value)}
                            placeholder="Ghi chú tóm tắt kết luận cuộc họp (tùy chọn)..."
                            className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setMinutesMeetingId(null)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                            >
                              Đóng
                            </button>
                            <button
                              type="button"
                              disabled={!minutesFile || busyActionId === m.id}
                              onClick={() => void handleSubmitMinutes(m.id)}
                              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              Xác nhận nộp biên bản &amp; Hoàn thành họp
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                )}

                {/* Thống kê thành phần tham dự */}
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-slate-600">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                      <Users className="h-3.5 w-3.5" /> {m.rsvpSummary.total} thành phần:
                    </span>
                    <span className="font-semibold text-emerald-700">{m.rsvpSummary.attending} tham gia</span>
                    <span className="font-semibold text-red-700">{m.rsvpSummary.declined} báo vắng</span>
                    <span className="text-amber-700">{m.rsvpSummary.pending} chưa phản hồi</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : m.id)}
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                  >
                    {isExpanded ? (
                      <>
                        Thu gọn <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Chi tiết danh sách <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {isExpanded && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {m.participants.map((p) => (
                      <div key={p.memberId} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-slate-900">{p.displayName}</span>
                          <RoleBadge role={p.role as MemberRole} />
                        </div>
                        <div className={`mt-1 font-semibold ${RSVP_TONE[p.rsvpStatus]}`}>
                          {MEETING_RSVP_LABELS[p.rsvpStatus]}
                        </div>
                        {p.rsvpStatus === "DECLINED" && p.declineReason && (
                          <div className="mt-0.5 text-[11px] text-slate-600">Lý do: {p.declineReason}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function MeetingsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Đang tải lịch họp...</div>}>
      <MeetingsContent />
    </Suspense>
  );
}

"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRightLeft, Download, FileSpreadsheet, FolderPlus, Plus, Search, Upload, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/components/app-shell";
import { ConfidentialityBadge, ImportanceBadge, StatusBadge, UrgencyBadge } from "@/components/badges";
import { formatVnDateTime } from "@/lib/date";
import type { ConfidentialityLevel, ImportanceLevel, MissionStatus, UrgencyLevel } from "@/lib/constants";

interface MissionRow {
  id: string;
  code: string;
  groupId: string;
  groupName: string;
  title: string;
  status: MissionStatus;
  importance: ImportanceLevel;
  urgency: UrgencyLevel;
  confidentiality?: ConfidentialityLevel;
  directiveAuthorities?: string[];
  deadlineOriginal: string;
  deadlineCurrent: string;
  isOverdue: boolean;
  ownerName: string;
  teamNames: string;
  progress: { completed: number; total: number };
}

interface OptionItem {
  id: string;
  name: string;
}

interface ExcelPreviewRow {
  rowNumber: number;
  groupName: string;
  title: string;
  teams: string[];
  ownerName: string;
  assigneeNames: string[];
  deadline: string;
  status: MissionStatus;
  importance: ImportanceLevel;
  confidentiality: ConfidentialityLevel;
  linkCount: number;
  warning?: string;
}

interface ExcelPreviewResponse {
  dryRun: true;
  validCount: number;
  errorCount: number;
  newGroupNames: string[];
  errors: Array<{ rowNumber: number; message: string }>;
  preview: ExcelPreviewRow[];
}

interface ExcelImportConfirmResponse {
  dryRun: false;
  createdCount: number;
  groupsCreated: number;
  errorCount: number;
  errors: Array<{ rowNumber: number; message: string }>;
}

function MissionsContent() {
  const { actor, capabilities } = useAuth();
  const isObserver = actor?.role === "OBSERVER";
  const canManageGroups = Boolean(capabilities?.canManageGroups);
  const searchParams = useSearchParams();

  const [missions, setMissions] = useState<MissionRow[]>([]);
  const [groups, setGroups] = useState<OptionItem[]>([]);
  const [teams, setTeams] = useState<OptionItem[]>([]);
  const [search, setSearch] = useState("");
  const [groupId, setGroupId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [urgency, setUrgency] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(searchParams.get("overdueOnly") === "true");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Chọn nhiều nhiệm vụ để chuyển / tách thành khối mới
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moveMode, setMoveMode] = useState<"existing" | "new">("new");
  const [moveTargetGroupId, setMoveTargetGroupId] = useState("");
  const [moveNewGroupName, setMoveNewGroupName] = useState("");
  const [movingGroup, setMovingGroup] = useState(false);

  // Modal nạp nhiệm vụ cũ từ Excel (.xlsx)
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ExcelPreviewResponse | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const reloadGroups = useCallback(async () => {
    try {
      const gs = await apiFetch<OptionItem[]>("/api/v1/groups");
      setGroups(gs);
    } catch {
      // ignore
    }
  }, []);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (trimmed.length < 2) {
      setError("Tên khối nhiệm vụ tối thiểu 2 ký tự.");
      return;
    }
    setCreatingGroup(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<{ id: string; code: string; name: string }>("/api/v1/groups", {
        method: "POST",
        body: JSON.stringify({ name: trimmed }),
      });
      setGroups((prev) => [...prev, { id: created.id, name: created.name }]);
      setNewGroupName("");
      setShowAddGroup(false);
      setNotice(`Đã thêm khối nhiệm vụ "${created.name}" (${created.code}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể thêm khối nhiệm vụ.");
    } finally {
      setCreatingGroup(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("q", search.trim());
      if (groupId) qs.set("groupId", groupId);
      if (teamId) qs.set("teamId", teamId);
      if (status) qs.set("status", status);
      if (urgency) qs.set("urgency", urgency);
      if (overdueOnly) qs.set("overdueOnly", "true");
      const data = await apiFetch<MissionRow[]>(`/api/v1/missions?${qs.toString()}`);
      setMissions(data);
      setSelectedIds((prev) => prev.filter((id) => data.some((m) => m.id === id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách nhiệm vụ.");
    } finally {
      setLoading(false);
    }
  }, [search, groupId, teamId, status, urgency, overdueOnly]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectGroup = (items: MissionRow[]) => {
    const ids = items.map((m) => m.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...ids])]);
    }
  };

  const handleMoveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    if (moveMode === "new" && moveNewGroupName.trim().length < 2) {
      setError("Vui lòng nhập tên khối nhiệm vụ mới (tối thiểu 2 ký tự).");
      return;
    }
    if (moveMode === "existing" && !moveTargetGroupId) {
      setError("Vui lòng chọn khối nhiệm vụ đích.");
      return;
    }
    setMovingGroup(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        groupId: string;
        groupName: string;
        createdNewGroup: boolean;
        movedCount: number;
      }>("/api/v1/missions/move-group", {
        method: "POST",
        body: JSON.stringify({
          missionIds: selectedIds,
          targetGroupId: moveMode === "existing" ? moveTargetGroupId : null,
          newGroupName: moveMode === "new" ? moveNewGroupName.trim() : null,
        }),
      });
      setSelectedIds([]);
      setMoveNewGroupName("");
      await Promise.all([reloadGroups(), load()]);
      setNotice(
        res.createdNewGroup
          ? `Đã tách ${res.movedCount} nhiệm vụ sang khối mới "${res.groupName}".`
          : `Đã chuyển ${res.movedCount} nhiệm vụ sang khối "${res.groupName}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể chuyển khối nhiệm vụ.");
    } finally {
      setMovingGroup(false);
    }
  };

  const handleExcelFileSelected = async (file: File | null) => {
    setImportFile(file);
    setImportPreview(null);
    setImportError(null);
    if (!file) return;
    setImportLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("dryRun", "true");
      const preview = await apiFetch<ExcelPreviewResponse>("/api/v1/missions/import", {
        method: "POST",
        body: fd,
      });
      setImportPreview(preview);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Không đọc được tệp Excel.");
    } finally {
      setImportLoading(false);
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!importFile) return;
    setImportLoading(true);
    setImportError(null);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("dryRun", "false");
      const res = await apiFetch<ExcelImportConfirmResponse>("/api/v1/missions/import", {
        method: "POST",
        body: fd,
      });
      setShowImportModal(false);
      setImportFile(null);
      setImportPreview(null);
      await Promise.all([reloadGroups(), load()]);
      setNotice(
        `Đã nạp thành công ${res.createdCount} nhiệm vụ từ Excel${res.groupsCreated > 0 ? ` (tạo mới ${res.groupsCreated} khối nhiệm vụ)` : ""}${res.errorCount > 0 ? ` · Bỏ qua ${res.errorCount} dòng lỗi` : ""}.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Không thể nạp dữ liệu từ Excel.");
    } finally {
      setImportLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([
      apiFetch<OptionItem[]>("/api/v1/groups").then(setGroups),
      apiFetch<OptionItem[]>("/api/v1/teams").then(setTeams),
    ]).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  // Nhóm liên tiếp theo Khối nhiệm vụ (mục 2.2)
  const grouped = useMemo(() => {
    const map = new Map<string, { groupName: string; items: MissionRow[] }>();
    for (const m of missions) {
      const cur = map.get(m.groupId) ?? { groupName: m.groupName, items: [] };
      cur.items.push(m);
      map.set(m.groupId, cur);
    }
    return [...map.entries()];
  }, [missions]);

  const exportQs = new URLSearchParams({ allTime: "true" });
  if (groupId) exportQs.set("groupId", groupId);
  if (teamId) exportQs.set("teamId", teamId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isObserver ? "Kết quả nhiệm vụ đã hoàn thành" : "Bảng nhiệm vụ theo khối"}
          </h1>
          <p className="text-sm text-slate-500">
            {isObserver
              ? "Tài khoản Ngoại lệ (Bậc 06) — Chỉ hiển thị sản phẩm đã hoàn thành và phê duyệt cuối cùng của Ban Biên tập"
              : "Nhóm liên tiếp theo khối nhiệm vụ · Ưu tiên việc chưa hoàn thành và sắp đến hạn"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageGroups && (
            <button
              type="button"
              onClick={() => setShowAddGroup((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
            >
              <FolderPlus className="h-4 w-4" />
              Thêm khối nhiệm vụ
            </button>
          )}
          {canManageGroups && (
            <button
              type="button"
              onClick={() => {
                setShowImportModal(true);
                setImportError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-100"
            >
              <Upload className="h-4 w-4" />
              Nhập từ Excel
            </button>
          )}
          {!isObserver && (
            <a
              href={`/api/v1/reports/export?${exportQs.toString()}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Xuất Excel
            </a>
          )}
          {capabilities?.canCreateMission && (
            <Link
              href="/missions/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Tạo &amp; giao nhiệm vụ
            </Link>
          )}
        </div>
      </div>

      {showAddGroup && capabilities?.canManageGroups && (
        <form
          onSubmit={(e) => void handleCreateGroup(e)}
          className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:flex-row sm:items-center"
        >
          <input
            type="text"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Nhập tên khối nhiệm vụ mới (vd: Truyền thông Tháng Thanh niên, Sự kiện tháng 12...)"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={creatingGroup || newGroupName.trim().length < 2}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {creatingGroup ? "Đang lưu..." : "Lưu khối"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddGroup(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Đóng
            </button>
          </div>
        </form>
      )}

      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

      {/* Bộ lọc */}
      <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã hoặc tên nhiệm vụ..."
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={groupId}
          onChange={(e) => setGroupId(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Tất cả khối nhiệm vụ</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Tất cả tổ</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="DRAFT">Nháp</option>
          <option value="ASSIGNED">Đã giao, chưa thực hiện</option>
          <option value="IN_PROGRESS">Đang thực hiện</option>
          <option value="AWAITING_REVIEW">Chờ nghiệm thu</option>
          <option value="AWAITING_PUBLICATION">Chờ đăng tải</option>
          <option value="COMPLETED">Đã hoàn thành</option>
          <option value="ON_HOLD">Tạm hoãn</option>
          <option value="CANCELLED">Đã hủy</option>
        </select>
        <div className="flex items-center gap-2">
          <select
            value={urgency}
            onChange={(e) => setUrgency(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm"
          >
            <option value="">Độ khẩn</option>
            <option value="FLASH">Hỏa tốc</option>
            <option value="VERY_URGENT">Thượng khẩn</option>
            <option value="URGENT">Khẩn</option>
            <option value="NORMAL">Thông thường</option>
          </select>
          <label className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-red-700">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            Trễ hạn
          </label>
        </div>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}

      {/* Thanh tách / chuyển khối hàng loạt */}
      {canManageGroups && selectedIds.length > 0 && (
        <form
          onSubmit={(e) => void handleMoveGroup(e)}
          className="flex flex-col gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-indigo-950">
            <ArrowRightLeft className="h-4 w-4 text-indigo-700" />
            <span>Đã chọn {selectedIds.length} nhiệm vụ</span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Bỏ chọn
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMoveMode("new")}
                className={`rounded-md px-2.5 py-1 transition ${
                  moveMode === "new" ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Tách sang khối mới
              </button>
              <button
                type="button"
                onClick={() => setMoveMode("existing")}
                className={`rounded-md px-2.5 py-1 transition ${
                  moveMode === "existing" ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Chuyển sang khối có sẵn
              </button>
            </div>

            {moveMode === "new" ? (
              <input
                type="text"
                value={moveNewGroupName}
                onChange={(e) => setMoveNewGroupName(e.target.value)}
                placeholder="Nhập tên khối nhiệm vụ mới..."
                className="w-64 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            ) : (
              <select
                value={moveTargetGroupId}
                onChange={(e) => setMoveTargetGroupId(e.target.value)}
                className="w-64 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="">-- Chọn khối nhiệm vụ đích --</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="submit"
              disabled={
                movingGroup ||
                (moveMode === "new" ? moveNewGroupName.trim().length < 2 : !moveTargetGroupId)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              {movingGroup ? "Đang chuyển..." : moveMode === "new" ? "Tách thành khối mới" : "Chuyển khối"}
            </button>
          </div>
        </form>
      )}

      {/* Bảng dạng Excel */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="excel-table">
            <thead>
              <tr>
                {canManageGroups && (
                  <th className="w-9 text-center" title="Chọn nhiệm vụ để chuyển hoặc tách khối">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả nhiệm vụ đang hiển thị"
                      checked={missions.length > 0 && missions.every((m) => selectedIds.includes(m.id))}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? missions.map((m) => m.id) : [])
                      }
                      className="rounded border-slate-300"
                    />
                  </th>
                )}
                <th>Mã</th>
                <th>Tên nhiệm vụ</th>
                <th>Tổ phụ trách</th>
                <th>Chủ trì</th>
                <th>Deadline (giờ VN)</th>
                <th>Độ khẩn / Nội dung</th>
                <th>Tiến độ task</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={canManageGroups ? 10 : 9} className="py-10 text-center text-slate-500">
                    Đang tải danh sách nhiệm vụ...
                  </td>
                </tr>
              ) : grouped.length === 0 ? (
                <tr>
                  <td colSpan={canManageGroups ? 10 : 9} className="py-10 text-center text-slate-500">
                    Chưa có nhiệm vụ nào phù hợp bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                grouped.map(([gId, grp]) => (
                  <GroupRows
                    key={gId}
                    groupName={grp.groupName}
                    items={grp.items}
                    canSelect={canManageGroups}
                    selectedIds={selectedIds}
                    onToggleSelect={toggleSelect}
                    onToggleSelectGroup={toggleSelectGroup}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal nạp dữ liệu nhiệm vụ cũ bằng Excel */}
      {showImportModal && canManageGroups && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Nạp nhiệm vụ cũ từ tệp Excel (.xlsx)</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Tải tệp Excel mẫu chuẩn, điền danh sách nhiệm vụ cũ rồi tải lên để xem trước và nạp hàng loạt vào hệ thống.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setImportFile(null);
                  setImportPreview(null);
                  setImportError(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3.5">
                <div className="text-xs text-blue-950">
                  <p className="font-semibold">Bước 1: Tải tệp mẫu chuẩn (có sẵn hướng dẫn từng cột)</p>
                  <p className="mt-0.5 text-blue-800/80">
                    Hệ thống tự động tạo khối nhiệm vụ mới nếu tên khối chưa có, khớp tên tổ và thành viên theo họ tên/mã TV.
                  </p>
                </div>
                <a
                  href="/api/v1/missions/import?download=1"
                  download
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Tải file Excel mẫu (.xlsx)
                </a>
              </div>

              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
                <p className="text-xs font-semibold text-slate-800">Bước 2: Chọn tệp Excel (.xlsx) để kiểm tra &amp; xem trước</p>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <input
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      void handleExcelFileSelected(f);
                    }}
                    className="block text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700"
                  />
                  {importLoading && <span className="text-xs font-medium text-indigo-700">Đang xử lý tệp Excel...</span>}
                </div>
              </div>

              {importError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{importError}</div>
              )}

              {importPreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                      Hợp lệ: {importPreview.validCount} nhiệm vụ
                    </span>
                    {importPreview.errorCount > 0 && (
                      <span className="rounded-full bg-red-100 px-2.5 py-1 font-semibold text-red-800">
                        Lỗi bỏ qua: {importPreview.errorCount} dòng
                      </span>
                    )}
                    {importPreview.newGroupNames.length > 0 && (
                      <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-800">
                        Sẽ tự tạo {importPreview.newGroupNames.length} khối mới: {importPreview.newGroupNames.join(", ")}
                      </span>
                    )}
                  </div>

                  {importPreview.errors.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <p className="font-semibold">Các dòng có lỗi (sẽ bỏ qua khi nạp):</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {importPreview.errors.map((er, idx) => (
                          <li key={idx}>
                            Dòng {er.rowNumber}: {er.message}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {importPreview.preview.length > 0 && (
                    <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-100 text-slate-700">
                          <tr>
                            <th className="px-2.5 py-2">Dòng</th>
                            <th className="px-2.5 py-2">Khối nhiệm vụ</th>
                            <th className="px-2.5 py-2">Tên nhiệm vụ</th>
                            <th className="px-2.5 py-2">Tổ</th>
                            <th className="px-2.5 py-2">Chủ trì</th>
                            <th className="px-2.5 py-2">Deadline</th>
                            <th className="px-2.5 py-2">Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.preview.map((row) => (
                            <tr key={row.rowNumber} className="hover:bg-slate-50">
                              <td className="px-2.5 py-1.5 font-mono text-slate-500">{row.rowNumber}</td>
                              <td className="px-2.5 py-1.5 font-medium text-blue-800">{row.groupName}</td>
                              <td className="px-2.5 py-1.5">
                                <div className="font-medium text-slate-900">{row.title}</div>
                                {row.warning && <div className="text-[11px] text-amber-700">Lưu ý: {row.warning}</div>}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-600">{row.teams.join(", ")}</td>
                              <td className="px-2.5 py-1.5 text-slate-700">{row.ownerName}</td>
                              <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-600">{formatVnDateTime(row.deadline)}</td>
                              <td className="px-2.5 py-1.5">
                                <StatusBadge status={row.status} kind="mission" />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportModal(false);
                        setImportFile(null);
                        setImportPreview(null);
                        setImportError(null);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={importLoading || importPreview.validCount === 0}
                      onClick={() => void handleConfirmExcelImport()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {importLoading ? "Đang nạp dữ liệu..." : `Xác nhận nạp ${importPreview.validCount} nhiệm vụ`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GroupRows({
  groupName,
  items,
  canSelect,
  selectedIds,
  onToggleSelect,
  onToggleSelectGroup,
}: {
  groupName: string;
  items: MissionRow[];
  canSelect: boolean;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectGroup: (items: MissionRow[]) => void;
}) {
  const allGroupSelected = items.length > 0 && items.every((m) => selectedIds.includes(m.id));
  return (
    <>
      <tr className="bg-blue-50/70">
        {canSelect && (
          <td className="text-center">
            <input
              type="checkbox"
              aria-label={`Chọn tất cả nhiệm vụ trong khối ${groupName}`}
              checked={allGroupSelected}
              onChange={() => onToggleSelectGroup(items)}
              className="rounded border-slate-300"
            />
          </td>
        )}
        <td colSpan={9} className="font-bold text-blue-950">
          Khối: {groupName} ({items.length} nhiệm vụ)
        </td>
      </tr>
      {items.map((m) => (
        <tr key={m.id} className={selectedIds.includes(m.id) ? "bg-indigo-50/40" : undefined}>
          {canSelect && (
            <td className="text-center">
              <input
                type="checkbox"
                aria-label={`Chọn nhiệm vụ ${m.code}`}
                checked={selectedIds.includes(m.id)}
                onChange={() => onToggleSelect(m.id)}
                className="rounded border-slate-300"
              />
            </td>
          )}
          <td className="whitespace-nowrap font-mono text-xs font-semibold text-blue-700">
            <Link href={`/missions/${m.id}`} className="hover:underline">
              {m.code}
            </Link>
          </td>
          <td className="min-w-[220px] font-medium text-slate-900">
            <Link href={`/missions/${m.id}`} className="hover:text-blue-700 hover:underline">
              {m.title}
            </Link>
          </td>
          <td className="text-xs text-slate-600">{m.teamNames || "—"}</td>
          <td className="whitespace-nowrap text-xs text-slate-700">{m.ownerName}</td>
          <td className={`whitespace-nowrap text-xs font-medium ${m.isOverdue ? "text-red-700" : "text-slate-700"}`}>
            {formatVnDateTime(m.deadlineCurrent)}
            {m.isOverdue && <div className="text-[11px] font-bold text-red-600">QUÁ HẠN</div>}
          </td>
          <td>
            <div className="flex flex-wrap gap-1">
              <UrgencyBadge urgency={m.urgency} />
              <ImportanceBadge importance={m.importance} />
              <ConfidentialityBadge level={m.confidentiality} />
            </div>
          </td>
          <td className="whitespace-nowrap text-xs font-semibold text-slate-800">
            {m.progress.total > 0 ? `${m.progress.completed}/${m.progress.total} task` : "Chưa có task"}
          </td>
          <td>
            <StatusBadge status={m.status} kind="mission" />
          </td>
          <td className="whitespace-nowrap">
            <Link
              href={`/missions/${m.id}`}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
            >
              Chi tiết
            </Link>
          </td>
        </tr>
      ))}
    </>
  );
}

export default function MissionsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Đang tải...</div>}>
      <MissionsContent />
    </Suspense>
  );
}

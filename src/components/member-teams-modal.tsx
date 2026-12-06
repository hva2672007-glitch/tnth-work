"use client";

import { useState } from "react";
import { ArrowRightLeft, Plus, Save, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  isTeamOptionalForRole,
  ROLE_LABELS,
  TEAM_TITLE_LABELS,
  type MemberRole,
  type TeamTitle,
} from "@/lib/constants";

export interface TeamOptionLite {
  id: string;
  code?: string;
  name: string;
  active?: boolean;
}

export interface MemberForTeamModal {
  id: string;
  memberCode: string;
  displayName: string;
  role: MemberRole;
  teams: { id: string; code?: string; name: string; isPrimary: boolean; title: TeamTitle }[];
}

function defaultTitleForRole(role: MemberRole): TeamTitle {
  if (role === "TEAM_LEAD" || role === "DEPUTY_INSPECTOR") return "LEADER";
  if (role === "TEAM_DEPUTY") return "DEPUTY_LEADER";
  return "MEMBER";
}

export function MemberTeamsModal({
  member,
  teams,
  onClose,
  onSaved,
}: {
  member: MemberForTeamModal;
  teams: TeamOptionLite[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}) {
  const activeTeams = teams.filter((t) => t.active !== false);
  const optionalTeam = isTeamOptionalForRole(member.role);

  const initialPrimary = member.teams.find((t) => t.isPrimary) ?? null;
  const initialSecondaries = member.teams
    .filter((t) => !t.isPrimary)
    .reduce<Record<string, TeamTitle>>((acc, t) => {
      acc[t.id] = t.title;
      return acc;
    }, {});

  const [primaryTeamId, setPrimaryTeamId] = useState<string>(
    initialPrimary?.id ?? (optionalTeam ? "" : activeTeams[0]?.id ?? ""),
  );
  const [primaryTitle, setPrimaryTitle] = useState<TeamTitle>(
    initialPrimary?.title ?? defaultTitleForRole(member.role),
  );
  const [secondaryMap, setSecondaryMap] = useState<Record<string, TeamTitle>>(initialSecondaries);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPrimaryTeam = activeTeams.find((t) => t.id === primaryTeamId);
  const isMemberInThamTra = member.role === "MEMBER" && selectedPrimaryTeam?.code === "THAM_TRA";

  const handlePrimaryChange = (nextTeamId: string) => {
    setPrimaryTeamId(nextTeamId);
    const nextTeam = activeTeams.find((t) => t.id === nextTeamId);
    if (member.role === "MEMBER" && nextTeam?.code === "THAM_TRA") {
      // Quy tắc V3: Thành viên (Bậc 04) Tổ Thẩm tra - Giám sát chỉ thuộc duy nhất tổ này
      setSecondaryMap({});
      return;
    }
    if (nextTeamId && secondaryMap[nextTeamId]) {
      // Nếu tổ đó đang là tổ phụ thì tự động bỏ khỏi danh sách tổ phụ để tránh trùng
      setSecondaryMap((prev) => {
        const copy = { ...prev };
        delete copy[nextTeamId];
        return copy;
      });
    }
    if (nextTeamId && !initialPrimary) {
      setPrimaryTitle(defaultTitleForRole(member.role));
    }
  };

  const toggleSecondary = (teamId: string) => {
    setSecondaryMap((prev) => {
      const copy = { ...prev };
      if (copy[teamId]) {
        delete copy[teamId];
      } else {
        copy[teamId] = "MEMBER";
      }
      return copy;
    });
  };

  const updateSecondaryTitle = (teamId: string, title: TeamTitle) => {
    setSecondaryMap((prev) => ({ ...prev, [teamId]: title }));
  };

  const handleSave = async () => {
    if (!optionalTeam && !primaryTeamId) {
      setError("Thành viên cấp bậc này bắt buộc chọn 01 Tổ chuyên môn chính.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const memberships: Array<{ teamId: string; isPrimary: boolean; teamTitle: TeamTitle }> = [];
      if (primaryTeamId) {
        memberships.push({
          teamId: primaryTeamId,
          isPrimary: true,
          teamTitle: primaryTitle,
        });
      }
      for (const [teamId, teamTitle] of Object.entries(secondaryMap)) {
        if (teamId === primaryTeamId) continue;
        memberships.push({
          teamId,
          isPrimary: false,
          teamTitle,
        });
      }

      await apiFetch(`/api/v1/members/${member.id}/teams`, {
        method: "POST",
        body: JSON.stringify({ memberships }),
      });

      const primaryName = activeTeams.find((t) => t.id === primaryTeamId)?.name;
      const secCount = Object.keys(secondaryMap).filter((id) => id !== primaryTeamId).length;
      const summary = primaryName
        ? `Tổ chính: ${primaryName}${secCount > 0 ? ` · ${secCount} tổ phụ` : ""}`
        : secCount > 0
          ? `Cấp Ban (không tổ chính) · ${secCount} tổ phụ`
          : "Cấp Ban (không thuộc tổ chuyên môn)";

      await onSaved(`Đã cập nhật phân tổ cho ${member.displayName} (${summary}).`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật phân tổ cho thành viên.");
    } finally {
      setSaving(false);
    }
  };

  const secondaryCandidates = activeTeams.filter(
    (t) => t.id !== primaryTeamId && !(member.role === "MEMBER" && t.code === "THAM_TRA"),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Chuyển tổ &amp; Quản lý tổ phụ
            </div>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">
              {member.displayName} <span className="font-mono text-xs font-medium text-slate-500">({member.memberCode})</span>
            </h2>
            <p className="text-xs text-slate-500">{ROLE_LABELS[member.role].full}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="mt-4 space-y-4">
          {/* 1. Tổ chính */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label className="text-xs font-bold text-slate-800">
                ★ Tổ chuyên môn chính {optionalTeam ? "(tuỳ chọn — cấp Ban)" : "*"}
              </label>
              {optionalTeam && (
                <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                  Bậc {ROLE_LABELS[member.role].code.replace("Bậc ", "")} không bắt buộc thuộc tổ
                </span>
              )}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Chọn tổ chính (hoặc chuyển sang tổ khác)</label>
                <select
                  value={primaryTeamId}
                  onChange={(e) => handlePrimaryChange(e.target.value)}
                  className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {optionalTeam && <option value="">Không thuộc tổ (Cấp Ban / Ngoại lệ)</option>}
                  {activeTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              {primaryTeamId && (
                <div className="min-w-0">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">Chức danh tại tổ chính</label>
                  <select
                    value={primaryTitle}
                    onChange={(e) => setPrimaryTitle(e.target.value as TeamTitle)}
                    className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="MEMBER">{TEAM_TITLE_LABELS.MEMBER}</option>
                    <option value="DEPUTY_LEADER">{TEAM_TITLE_LABELS.DEPUTY_LEADER}</option>
                    <option value="LEADER">{TEAM_TITLE_LABELS.LEADER}</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* 2. Tổ phụ */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Plus className="h-3.5 w-3.5 text-blue-600" />
                Tổ chuyên môn phụ / Kiêm nhiệm ({isMemberInThamTra ? 0 : Object.keys(secondaryMap).filter((id) => id !== primaryTeamId).length} đã chọn)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isMemberInThamTra
                  ? "Theo cơ cấu Ban Biên tập, Thành viên (Bậc 04) thuộc Tổ Thẩm tra – Giám sát chỉ thuộc duy nhất tổ này, không tham gia thêm các tổ khác."
                  : "Tích chọn thêm các tổ phụ mà thành viên cùng tham gia phối hợp (có thể chọn nhiều tổ)."}
              </p>
            </div>

            {!isMemberInThamTra && <div className="space-y-1.5">
              {secondaryCandidates.map((t) => {
                const checked = Boolean(secondaryMap[t.id]);
                return (
                  <div
                    key={t.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                      checked ? "border-blue-300 bg-blue-50/50" : "border-slate-200 bg-slate-50/40 hover:bg-slate-50"
                    }`}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSecondary(t.id)}
                      />
                      <span className="truncate font-medium text-slate-800">{t.name}</span>
                    </label>
                    {checked && (
                      <select
                        value={secondaryMap[t.id]}
                        onChange={(e) => updateSecondaryTitle(t.id, e.target.value as TeamTitle)}
                        className="rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                      >
                        <option value="MEMBER">{TEAM_TITLE_LABELS.MEMBER}</option>
                        <option value="DEPUTY_LEADER">{TEAM_TITLE_LABELS.DEPUTY_LEADER}</option>
                        <option value="LEADER">{TEAM_TITLE_LABELS.LEADER}</option>
                      </select>
                    )}
                  </div>
                );
              })}
            </div>}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving || (!optionalTeam && !primaryTeamId)}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Đang lưu..." : "Lưu phân tổ"}
          </button>
        </div>
      </div>
    </div>
  );
}

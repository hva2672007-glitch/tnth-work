"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRightLeft, Pencil, Save, Upload, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/components/app-shell";
import { RoleBadge, StatusBadge } from "@/components/badges";
import { MemberTeamsModal, type TeamOptionLite } from "@/components/member-teams-modal";
import {
  ProfileQualificationsSection,
  type ForeignLanguageEntry,
  type ItCertificateEntry,
  type TrainingCertificateEntry,
} from "@/components/profile-qualifications-fields";
import {
  AcademicAchievementsField,
  EducationTimelineField,
  SocialLinksField,
  YouthAchievementsField,
} from "@/components/profile-structured-fields";
import {
  isTeamOptionalForRole,
  ROLE_LABELS,
  TEAM_TITLE_LABELS,
  type ActivityStatus,
  type MemberRole,
  type TeamTitle,
} from "@/lib/constants";
import { formatVnDateTime } from "@/lib/date";
import {
  parseAchievementLines,
  parseEducationRecord,
  parseSocialRecord,
  serializeAchievementLines,
  serializeEducationEntry,
  type EducationEntry,
  type SocialEntry,
} from "@/lib/profile-formatters";

interface MemberDetailData {
  id: string;
  memberCode: string;
  provider?: string;
  externalAccountId: string;
  username: string;
  displayName: string;
  role: MemberRole;
  accessEnabled: boolean;
  activityStatus: ActivityStatus;
  teams: { id: string; code: string; name: string; isPrimary: boolean; title: TeamTitle }[];
  profile: {
    fullName: string;
    avatarFileId: string | null;
    dob: string;
    birthplace: string;
    hometown: string;
    email: string;
    phone: string;
    socialLinks: { platform: string; handle: string }[];
    currentOrg: string;
    education: { period: string; school: string; major?: string }[];
    academicAchievements: string;
    youthAchievements: string;
    joinedOn: string;
    isUnionMember?: boolean;
    unionJoinedOn?: string;
    isPartyMember?: boolean;
    partyProbationaryOn?: string;
    partyOfficialOn?: string;
    youthUnionPosition?: string;
    generalEducationLevel?: string;
    professionalQualification?: string;
    politicalTheoryLevel?: string;
    foreignLanguages?: Partial<ForeignLanguageEntry>[];
    itCertificates?: Partial<ItCertificateEntry>[];
    trainingCertificates?: Partial<TrainingCertificateEntry>[];
  } | null;
  roleHistory: { id: string; oldRole: string | null; newRole: string; reason: string; changedByName: string | null; createdAt: string }[];
  openAssignments: { id: string; taskTitle: string; missionId: string; missionCode: string; status: string; deadline: string }[];
  permissions: { canEdit: boolean; canRevoke: boolean; canChangeStatus: boolean };
}

export default function MemberDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { actor, capabilities, refreshAuth } = useAuth();
  const [data, setData] = useState<MemberDetailData | null>(null);
  const [allTeams, setAllTeams] = useState<TeamOptionLite[]>([]);
  const [showTeamsModal, setShowTeamsModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable form state (đủ 100% trường hồ sơ + nhập liệu trực quan theo mẫu cú pháp chuẩn)
  const [fullName, setFullName] = useState("");
  const [avatarFileId, setAvatarFileId] = useState<string | null>(null);
  const [dob, setDob] = useState("");
  const [birthplace, setBirthplace] = useState("");
  const [hometown, setHometown] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [socialEntries, setSocialEntries] = useState<SocialEntry[]>([]);
  const [currentOrg, setCurrentOrg] = useState("");
  const [educationEntries, setEducationEntries] = useState<EducationEntry[]>([]);
  const [academicItems, setAcademicItems] = useState<string[]>([]);
  const [youthItems, setYouthItems] = useState<string[]>([]);
  const [joinedOn, setJoinedOn] = useState("");
  const [isUnionMember, setIsUnionMember] = useState(false);
  const [unionJoinedOn, setUnionJoinedOn] = useState("");
  const [isPartyMember, setIsPartyMember] = useState(false);
  const [partyProbationaryOn, setPartyProbationaryOn] = useState("");
  const [partyOfficialOn, setPartyOfficialOn] = useState("");
  const [youthUnionPosition, setYouthUnionPosition] = useState("");
  const [generalEducationLevel, setGeneralEducationLevel] = useState("");
  const [professionalQualification, setProfessionalQualification] = useState("");
  const [politicalTheoryLevel, setPoliticalTheoryLevel] = useState("");
  const [foreignLanguages, setForeignLanguages] = useState<ForeignLanguageEntry[]>([]);
  const [itCertificates, setItCertificates] = useState<ItCertificateEntry[]>([]);
  const [trainingCertificates, setTrainingCertificates] = useState<TrainingCertificateEntry[]>([]);

  const applyLoadedMember = useCallback((res: MemberDetailData) => {
    setData(res);
    if (res.profile) {
      setFullName(res.profile.fullName);
      setAvatarFileId(res.profile.avatarFileId);
      setDob(res.profile.dob);
      setBirthplace(res.profile.birthplace);
      setHometown(res.profile.hometown);
      setEmail(res.profile.email);
      setPhone(res.profile.phone);
      setSocialEntries((res.profile.socialLinks ?? []).map(parseSocialRecord));
      setCurrentOrg(res.profile.currentOrg);
      setEducationEntries((res.profile.education ?? []).map(parseEducationRecord));
      setAcademicItems(parseAchievementLines(res.profile.academicAchievements));
      setYouthItems(parseAchievementLines(res.profile.youthAchievements));
      setJoinedOn(res.profile.joinedOn);
      setIsUnionMember(Boolean(res.profile.isUnionMember));
      setUnionJoinedOn(res.profile.unionJoinedOn ?? "");
      setIsPartyMember(Boolean(res.profile.isPartyMember));
      setPartyProbationaryOn(res.profile.partyProbationaryOn ?? "");
      setPartyOfficialOn(res.profile.partyOfficialOn ?? "");
      setYouthUnionPosition(res.profile.youthUnionPosition ?? "");
      setGeneralEducationLevel(res.profile.generalEducationLevel ?? "");
      setProfessionalQualification(res.profile.professionalQualification ?? "");
      setPoliticalTheoryLevel(res.profile.politicalTheoryLevel ?? "");
      setForeignLanguages(
        (res.profile.foreignLanguages ?? []).map((f) => ({
          kind: f.kind === "DEGREE" ? "DEGREE" : "CERTIFICATE",
          language: f.language ?? "",
          certificateType: f.certificateType ?? "",
          score: f.score ?? "",
          level: f.level ?? "",
          issuedPlace: f.issuedPlace ?? "",
          issuedDate: f.issuedDate ?? "",
          certificateNumber: f.certificateNumber ?? "",
        })),
      );
      setItCertificates(
        (res.profile.itCertificates ?? []).map((c) => ({
          certificateType: c.certificateType ?? "",
          score: c.score ?? "",
          issuedPlace: c.issuedPlace ?? "",
          issuedDate: c.issuedDate ?? "",
          certificateNumber: c.certificateNumber ?? "",
        })),
      );
      setTrainingCertificates(
        (res.profile.trainingCertificates ?? []).map((t) => ({
          kind: t.kind === "CHUNG_CHI" ? "CHUNG_CHI" : "CHUNG_NHAN",
          courseName: t.courseName ?? "",
          issuer: t.issuer ?? "",
          issuedPlace: t.issuedPlace ?? "",
          issuedDate: t.issuedDate ?? "",
          certificateNumber: t.certificateNumber ?? "",
        })),
      );
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const [res, teamList] = await Promise.all([
        apiFetch<MemberDetailData>(`/api/v1/members/${id}`),
        apiFetch<TeamOptionLite[]>("/api/v1/teams").catch(() => []),
      ]);
      applyLoadedMember(res);
      setAllTeams(teamList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được hồ sơ thành viên.");
    } finally {
      setLoading(false);
    }
  }, [id, applyLoadedMember]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("purpose", "AVATAR");
      form.append("file", file);
      const res = await apiFetch<{ files: Array<{ id: string }> }>("/api/v1/files", { method: "POST", body: form });
      if (res.files[0]) {
        const newFileId = res.files[0].id;
        setAvatarFileId(newFileId);
        // Lưu ảnh đại diện ngay vào hồ sơ & cập nhật ảnh góc trên thanh header
        await apiFetch<MemberDetailData>(`/api/v1/members/${id}/profile`, {
          method: "PATCH",
          body: JSON.stringify({ avatarFileId: newFileId }),
        });
        if (actor?.memberId === id) {
          await refreshAuth();
        }
        setNotice("Đã cập nhật ảnh đại diện cá nhân.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tải ảnh đại diện thất bại.");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const socialLinks = socialEntries
        .filter((s) => s.handle.trim())
        .map((s) => ({
          platform: s.platform === "Khác" ? s.customPlatform.trim() || "Khác" : s.platform,
          handle: s.handle.trim(),
        }));

      const education = educationEntries
        .filter((e) => e.fromYear.trim() || e.toYear.trim() || e.place.trim())
        .map(serializeEducationEntry);

      const updated = await apiFetch<MemberDetailData>(`/api/v1/members/${id}/profile`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName,
          avatarFileId,
          dob: dob || null,
          birthplace,
          hometown,
          email,
          phone,
          socialLinks,
          currentOrg,
          education,
          academicAchievements: serializeAchievementLines(academicItems),
          youthAchievements: serializeAchievementLines(youthItems),
          joinedOn: joinedOn || null,
          isUnionMember,
          unionJoinedOn: isUnionMember ? (unionJoinedOn || null) : null,
          isPartyMember,
          partyProbationaryOn: isPartyMember ? (partyProbationaryOn || null) : null,
          partyOfficialOn: isPartyMember ? (partyOfficialOn || null) : null,
          youthUnionPosition,
          generalEducationLevel,
          professionalQualification,
          politicalTheoryLevel,
          foreignLanguages: foreignLanguages.filter((f) => f.language.trim()),
          itCertificates: itCertificates.filter((c) => c.certificateType.trim()),
          trainingCertificates: trainingCertificates.filter((t) => t.courseName.trim()),
        }),
      });
      applyLoadedMember(updated);
      setIsEditing(false);
      if (actor?.memberId === id) {
        await refreshAuth();
      }
      setNotice("Đã lưu cập nhật hồ sơ thành viên.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu hồ sơ thất bại.");
    } finally {
      setSaving(false);
    }
  };

  const changeActivity = async (activityStatus: ActivityStatus) => {
    const reason = window.prompt("Nhập lý do thay đổi tình trạng hoạt động (bắt buộc):");
    if (!reason) return;
    setError(null);
    try {
      await apiFetch(`/api/v1/members/${id}/activity`, {
        method: "POST",
        body: JSON.stringify({ activityStatus, reason }),
      });
      setNotice("Đã cập nhật tình trạng hoạt động.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cập nhật tình trạng thất bại.");
    }
  };

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Đang tải hồ sơ...</div>;
  if (!data) return <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">{error}</div>;

  const canEdit = data.permissions.canEdit;
  const readOnly = !canEdit || !isEditing;

  const fmtDate = (iso: string) => {
    if (!iso) return "—";
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/members" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-600">
            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại danh bạ
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">{data.displayName}</h1>
            <RoleBadge role={data.role} />
            <StatusBadge status={data.activityStatus} kind="activity" />
          </div>
          <p className="text-xs text-slate-500">
            {data.memberCode} · {data.provider === "local" ? "Tài khoản nội bộ" : "Tài khoản nguồn"}: @{data.username} ·{" "}
            {ROLE_LABELS[data.role].name}
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Pencil className="h-4 w-4" /> Chỉnh sửa hồ sơ
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    applyLoadedMember(data);
                    setIsEditing(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <X className="h-4 w-4" /> Hủy
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" /> {saving ? "Đang lưu..." : "Lưu hồ sơ"}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

      {/* Ảnh đại diện nội bộ + Tổ + Tình trạng */}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          {avatarFileId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/v1/files/${avatarFileId}/download?inline=1`}
              alt={data.displayName}
              className="h-20 w-20 rounded-xl border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-blue-100 text-2xl font-bold text-blue-700">
              {data.displayName.split(" ").slice(-1)[0]?.[0] ?? "U"}
            </div>
          )}
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-slate-900">Ảnh cá nhân rõ mặt (lưu kho nội bộ private)</div>
            <div className="text-slate-500">Không bắt buộc phông nền chuẩn. Hỗ trợ PNG/JPG/WebP ≤ 5MB.</div>
            {canEdit && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" /> Đổi ảnh cá nhân
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void handleAvatarUpload(e.target.files?.[0])} />
              </label>
            )}
          </div>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-700">Tổ chuyên môn:</div>
            {capabilities?.canManageTeams && (
              <button
                type="button"
                onClick={() => setShowTeamsModal(true)}
                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
              >
                <ArrowRightLeft className="h-3 w-3" /> Chuyển tổ / Thêm tổ phụ
              </button>
            )}
          </div>
          {data.teams.length === 0 ? (
            <div className={isTeamOptionalForRole(data.role) ? "font-medium text-blue-700" : "text-slate-400"}>
              {isTeamOptionalForRole(data.role) ? "Cấp Ban (không thuộc tổ chuyên môn)" : "Chưa phân tổ"}
            </div>
          ) : (
            data.teams.map((t) => (
              <div key={t.id} className="text-slate-800">
                {t.isPrimary ? "★ Tổ chính: " : "· Tổ phụ: "}
                <strong>{t.name}</strong> ({TEAM_TITLE_LABELS[t.title]})
              </div>
            ))
          )}
          {data.permissions.canChangeStatus && (
            <div className="flex flex-wrap gap-1 pt-2">
              {(["ACTIVE", "ON_LEAVE", "INACTIVE"] as ActivityStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  disabled={data.activityStatus === st}
                  onClick={() => void changeActivity(st)}
                  className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-100 disabled:opacity-40"
                >
                  Đặt {st === "ACTIVE" ? "Hoạt động" : st === "ON_LEAVE" ? "Tạm nghỉ" : "Đã dừng"}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Thông tin cá nhân cơ bản */}
      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h2 className="text-sm font-bold text-slate-900">Thông tin cá nhân &amp; liên hệ</h2>
        </div>

        {readOnly ? (
          <>
            {[
              { label: "Họ và tên", value: fullName || "—" },
              { label: "Ngày tháng năm sinh", value: fmtDate(dob) },
              { label: "Nơi sinh", value: birthplace || "—" },
              { label: "Quê quán", value: hometown || "—" },
              { label: "Email liên hệ", value: email || "—" },
              { label: "Số điện thoại", value: phone || "—" },
              { label: "Đơn vị học tập / công tác hiện tại", value: currentOrg || "—" },
              { label: "Ngày bắt đầu công tác tại Ban", value: fmtDate(joinedOn) },
            ].map((row) => (
              <div key={row.label} className="rounded-lg bg-slate-50/70 px-3 py-2">
                <div className="text-[11px] font-medium text-slate-500">{row.label}</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">{row.value}</div>
              </div>
            ))}

            <div className="grid gap-3 border-t border-slate-100 pt-4 sm:col-span-2 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800">
                  Thông tin Đoàn – Đảng &amp; Chức vụ Đoàn – Hội – Đội
                </h3>
              </div>
              <div className="rounded-lg bg-slate-50/70 px-3 py-2">
                <div className="text-[11px] font-medium text-slate-500">Đoàn viên TNCS Hồ Chí Minh</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {isUnionMember
                    ? `Có${unionJoinedOn ? ` (Ngày vào Đoàn: ${fmtDate(unionJoinedOn)})` : ""}`
                    : "Chưa / Không khai báo"}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50/70 px-3 py-2">
                <div className="text-[11px] font-medium text-slate-500">Đảng viên Đảng Cộng sản Việt Nam</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                  {isPartyMember
                    ? `Có${partyProbationaryOn ? ` · Dự bị: ${fmtDate(partyProbationaryOn)}` : ""}${partyOfficialOn ? ` · Chính thức: ${fmtDate(partyOfficialOn)}` : ""}`
                    : "Chưa / Không khai báo"}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50/70 px-3 py-2 sm:col-span-2">
                <div className="text-[11px] font-medium text-slate-500">Chức vụ Đoàn – Hội – Đội hiện nay</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-900">{youthUnionPosition || "—"}</div>
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Họ và tên *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ngày tháng năm sinh</label>
              <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nơi sinh</label>
              <input value={birthplace} onChange={(e) => setBirthplace(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Quê quán</label>
              <input value={hometown} onChange={(e) => setHometown(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email liên hệ</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Số điện thoại</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Đơn vị học tập / công tác hiện tại</label>
              <input value={currentOrg} onChange={(e) => setCurrentOrg(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ngày bắt đầu công tác tại Ban</label>
              <input type="date" value={joinedOn} onChange={(e) => setJoinedOn(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>

            {/* Thông tin Đoàn viên, Đảng viên & Chức vụ Đoàn - Hội - Đội */}
            <div className="border-t border-slate-100 pt-4 sm:col-span-2 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800">Thông tin Đoàn – Đảng &amp; Chức vụ Đoàn – Hội – Đội</h3>
              </div>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isUnionMember}
                    onChange={(e) => setIsUnionMember(e.target.checked)}
                  />
                  Là Đoàn viên TNCS Hồ Chí Minh
                </label>
                {isUnionMember && (
                  <div>
                    <label className="mb-1 block text-xs text-slate-600">Ngày vào Đoàn</label>
                    <input
                      type="date"
                      value={unionJoinedOn}
                      onChange={(e) => setUnionJoinedOn(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isPartyMember}
                    onChange={(e) => setIsPartyMember(e.target.checked)}
                  />
                  Là Đảng viên Đảng Cộng sản Việt Nam
                </label>
                {isPartyMember && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-600">Ngày vào Đảng (dự bị)</label>
                      <input
                        type="date"
                        value={partyProbationaryOn}
                        onChange={(e) => setPartyProbationaryOn(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-slate-600">Ngày vào Đảng (chính thức)</label>
                      <input
                        type="date"
                        value={partyOfficialOn}
                        onChange={(e) => setPartyOfficialOn(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Chức vụ Đoàn – Hội – Đội hiện nay</label>
                <input
                  value={youthUnionPosition}
                  onChange={(e) => setYouthUnionPosition(e.target.value)}
                  placeholder="VD: Ủy viên Ban Chấp hành Đoàn trường, Chủ tịch Hội Sinh viên trường..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </>
        )}

        <div className="border-t border-slate-100 pt-4 sm:col-span-2">
          <SocialLinksField items={socialEntries} onChange={setSocialEntries} disabled={readOnly} />
        </div>
      </section>

      {/* Trình độ phổ thông, chuyên môn, lý luận chính trị, ngoại ngữ, tin học & bồi dưỡng nghiệp vụ */}
      <ProfileQualificationsSection
        generalEducationLevel={generalEducationLevel}
        onGeneralEducationLevelChange={setGeneralEducationLevel}
        professionalQualification={professionalQualification}
        onProfessionalQualificationChange={setProfessionalQualification}
        politicalTheoryLevel={politicalTheoryLevel}
        onPoliticalTheoryLevelChange={setPoliticalTheoryLevel}
        foreignLanguages={foreignLanguages}
        onForeignLanguagesChange={setForeignLanguages}
        itCertificates={itCertificates}
        onItCertificatesChange={setItCertificates}
        trainingCertificates={trainingCertificates}
        onTrainingCertificatesChange={setTrainingCertificates}
        disabled={readOnly}
      />

      {/* Quá trình học tập, công tác (dạng từng giai đoạn) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <EducationTimelineField items={educationEntries} onChange={setEducationEntries} disabled={readOnly} />
      </section>

      {/* Thành tích học tập / NCKH & Thành tích công tác Đoàn (theo mẫu cú pháp chuẩn) */}
      <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-5">
        <AcademicAchievementsField items={academicItems} onChange={setAcademicItems} disabled={readOnly} />
        <div className="border-t border-slate-100 pt-5">
          <YouthAchievementsField items={youthItems} onChange={setYouthItems} disabled={readOnly} />
        </div>
        {canEdit && isEditing && (
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                applyLoadedMember(data);
                setIsEditing(false);
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" /> {saving ? "Đang lưu..." : "Lưu toàn bộ hồ sơ"}
            </button>
          </div>
        )}
      </section>

      {/* Việc đang mở & lịch sử chức vụ */}
      <div className="grid gap-6 sm:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900">Phân công đang mở ({data.openAssignments.length})</h2>
          <div className="mt-2 space-y-2 text-xs">
            {data.openAssignments.length === 0 ? (
              <p className="text-slate-400">Không có phân công nào đang mở.</p>
            ) : (
              data.openAssignments.map((a) => (
                <Link key={a.id} href={`/missions/${a.missionId}`} className="block rounded border border-slate-100 p-2 hover:bg-slate-50">
                  <div className="font-semibold text-blue-700">{a.missionCode} — {a.taskTitle}</div>
                  <div className="text-slate-500">Hạn: {formatVnDateTime(a.deadline)}</div>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900">Lịch sử thay đổi chức vụ</h2>
          <div className="mt-2 space-y-2 text-xs">
            {data.roleHistory.length === 0 ? (
              <p className="text-slate-400">Chưa có lịch sử thay đổi.</p>
            ) : (
              data.roleHistory.map((h) => (
                <div key={h.id} className="border-b border-slate-100 pb-1.5">
                  <span className="font-semibold">{h.oldRole ?? "Mới"} → {h.newRole}</span>
                  <div className="text-slate-500">{h.reason} · {formatVnDateTime(h.createdAt)}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {showTeamsModal && (
        <MemberTeamsModal
          member={{
            id: data.id,
            memberCode: data.memberCode,
            displayName: data.displayName,
            role: data.role,
            teams: data.teams,
          }}
          teams={allTeams}
          onClose={() => setShowTeamsModal(false)}
          onSaved={async (msg) => {
            setNotice(msg);
            setError(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

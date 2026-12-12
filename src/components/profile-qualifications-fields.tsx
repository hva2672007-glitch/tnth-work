"use client";

import { BookOpen, GraduationCap, Languages, Laptop, Plus, Trash2 } from "lucide-react";

export interface ForeignLanguageEntry {
  kind: "CERTIFICATE" | "DEGREE";
  language: string;
  certificateType: string;
  score: string;
  level: string;
  issuedPlace: string;
  issuedDate: string;
  certificateNumber: string;
}

export interface ItCertificateEntry {
  certificateType: string;
  score: string;
  issuedPlace: string;
  issuedDate: string;
  certificateNumber: string;
}

export interface TrainingCertificateEntry {
  kind: "CHUNG_CHI" | "CHUNG_NHAN";
  courseName: string;
  issuer: string;
  issuedPlace: string;
  issuedDate: string;
  certificateNumber: string;
}

const LANGUAGE_LEVEL_OPTIONS = [
  "",
  "A2 (Bậc 2)",
  "B1 (Bậc 3)",
  "B2 (Bậc 4)",
  "C1 (Bậc 5)",
  "C2 (Bậc 6)",
];

const POLITICAL_THEORY_OPTIONS = [
  "",
  "Chưa qua đào tạo",
  "Sơ cấp",
  "Trung cấp",
  "Cao cấp",
  "Cử nhân",
];

export function ProfileQualificationsSection({
  generalEducationLevel,
  onGeneralEducationLevelChange,
  professionalQualification,
  onProfessionalQualificationChange,
  politicalTheoryLevel,
  onPoliticalTheoryLevelChange,
  foreignLanguages,
  onForeignLanguagesChange,
  itCertificates,
  onItCertificatesChange,
  trainingCertificates,
  onTrainingCertificatesChange,
  disabled,
}: {
  generalEducationLevel: string;
  onGeneralEducationLevelChange: (v: string) => void;
  professionalQualification: string;
  onProfessionalQualificationChange: (v: string) => void;
  politicalTheoryLevel: string;
  onPoliticalTheoryLevelChange: (v: string) => void;
  foreignLanguages: ForeignLanguageEntry[];
  onForeignLanguagesChange: (next: ForeignLanguageEntry[]) => void;
  itCertificates: ItCertificateEntry[];
  onItCertificatesChange: (next: ItCertificateEntry[]) => void;
  trainingCertificates: TrainingCertificateEntry[];
  onTrainingCertificatesChange: (next: TrainingCertificateEntry[]) => void;
  disabled: boolean;
}) {
  const fmtDate = (iso: string) => {
    if (!iso) return "";
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };

  if (disabled) {
    return (
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
          <GraduationCap className="h-4 w-4 text-blue-600" />
          Trình độ học vấn, chuyên môn, lý luận chính trị, ngoại ngữ, tin học &amp; bồi dưỡng nghiệp vụ
        </h2>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Giáo dục phổ thông</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900">{generalEducationLevel || "—"}</div>
          </div>
          <div className="rounded-lg bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Trình độ chuyên môn</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900">{professionalQualification || "—"}</div>
          </div>
          <div className="rounded-lg bg-slate-50/70 px-3 py-2">
            <div className="text-[11px] font-medium text-slate-500">Lý luận chính trị</div>
            <div className="mt-0.5 text-sm font-semibold text-slate-900">{politicalTheoryLevel || "—"}</div>
          </div>
        </div>

        {/* Ngoại ngữ (View Mode) */}
        <div className="space-y-1.5 border-t border-slate-100 pt-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Languages className="h-3.5 w-3.5 text-blue-600" /> Trình độ ngoại ngữ
          </div>
          {foreignLanguages.length === 0 ? (
            <p className="text-xs text-slate-400">Chưa khai báo.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-slate-800">
              {foreignLanguages.map((item, idx) => {
                const details = [
                  item.kind === "DEGREE" ? "Bằng cử nhân ngôn ngữ" : item.certificateType || "Chứng chỉ ngoại ngữ",
                  item.score ? `Điểm: ${item.score}` : "",
                  item.level ? `Bậc: ${item.level}` : "",
                  item.issuedPlace ? `Nơi cấp: ${item.issuedPlace}` : "",
                  item.issuedDate ? `Ngày cấp: ${fmtDate(item.issuedDate)}` : "",
                  item.certificateNumber ? `Số hiệu: ${item.certificateNumber}` : "",
                ].filter(Boolean);
                return (
                  <li key={idx} className="rounded-lg bg-slate-50/70 px-3 py-2 leading-relaxed">
                    <span className="font-bold text-slate-900">{item.language || "Ngoại ngữ"}</span>
                    {details.length > 0 && <span className="text-slate-700"> — {details.join(" · ")}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Tin học (View Mode) */}
        <div className="space-y-1.5 border-t border-slate-100 pt-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Laptop className="h-3.5 w-3.5 text-indigo-600" /> Trình độ tin học
          </div>
          {itCertificates.length === 0 ? (
            <p className="text-xs text-slate-400">Chưa khai báo.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-slate-800">
              {itCertificates.map((item, idx) => {
                const details = [
                  item.score ? `Điểm: ${item.score}` : "",
                  item.issuedPlace ? `Nơi cấp: ${item.issuedPlace}` : "",
                  item.issuedDate ? `Ngày cấp: ${fmtDate(item.issuedDate)}` : "",
                  item.certificateNumber ? `Số hiệu: ${item.certificateNumber}` : "",
                ].filter(Boolean);
                return (
                  <li key={idx} className="rounded-lg bg-slate-50/70 px-3 py-2 leading-relaxed">
                    <span className="font-bold text-slate-900">{item.certificateType || "Chứng chỉ tin học"}</span>
                    {details.length > 0 && <span className="text-slate-700"> — {details.join(" · ")}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Bồi dưỡng nghiệp vụ (View Mode) */}
        <div className="space-y-1.5 border-t border-slate-100 pt-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <BookOpen className="h-3.5 w-3.5 text-emerald-600" /> Chứng chỉ, chứng nhận bồi dưỡng kiến thức, nghiệp vụ
          </div>
          {trainingCertificates.length === 0 ? (
            <p className="text-xs text-slate-400">Chưa khai báo.</p>
          ) : (
            <ul className="space-y-1.5 text-xs text-slate-800">
              {trainingCertificates.map((item, idx) => {
                const details = [
                  item.issuer ? `Đơn vị cấp: ${item.issuer}` : "",
                  item.issuedPlace ? `Nơi cấp: ${item.issuedPlace}` : "",
                  item.issuedDate ? `Ngày cấp: ${fmtDate(item.issuedDate)}` : "",
                  item.certificateNumber ? `Số hiệu: ${item.certificateNumber}` : "",
                ].filter(Boolean);
                return (
                  <li key={idx} className="rounded-lg bg-slate-50/70 px-3 py-2 leading-relaxed">
                    <span className="font-bold text-slate-900">
                      [{item.kind === "CHUNG_CHI" ? "Chứng chỉ" : "Chứng nhận"}] {item.courseName || "Khóa bồi dưỡng"}
                    </span>
                    {details.length > 0 && <span className="text-slate-700"> — {details.join(" · ")}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900">
          <GraduationCap className="h-4 w-4 text-blue-600" />
          Trình độ học vấn, chuyên môn, lý luận chính trị, ngoại ngữ, tin học &amp; bồi dưỡng nghiệp vụ
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Khai báo đầy đủ theo chuẩn hồ sơ Ban Biên tập Thanh niên Trường học.
        </p>
      </div>

      {/* 1. Giáo dục phổ thông, Chuyên môn, Lý luận chính trị */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Trình độ giáo dục phổ thông (…/12)
          </label>
          <input
            disabled={disabled}
            type="text"
            value={generalEducationLevel}
            onChange={(e) => onGeneralEducationLevelChange(e.target.value)}
            placeholder="VD: 12/12 hoặc 11/12"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Trình độ chuyên môn hiện nay
          </label>
          <input
            disabled={disabled}
            type="text"
            value={professionalQualification}
            onChange={(e) => onProfessionalQualificationChange(e.target.value)}
            placeholder="VD: Sinh viên Đại học / Cử nhân Báo chí / Thạc sĩ..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div className="min-w-0">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Trình độ lý luận chính trị
          </label>
          <select
            disabled={disabled}
            value={POLITICAL_THEORY_OPTIONS.includes(politicalTheoryLevel) ? politicalTheoryLevel : ""}
            onChange={(e) => onPoliticalTheoryLevelChange(e.target.value)}
            className="w-full max-w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          >
            <option value="">-- Chọn trình độ --</option>
            {POLITICAL_THEORY_OPTIONS.filter(Boolean).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 2. Trình độ ngoại ngữ */}
      <div className="space-y-2.5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Languages className="h-3.5 w-3.5 text-blue-600" /> Trình độ ngoại ngữ
            </div>
            <p className="text-[11px] text-slate-500">
              Hỗ trợ cả 2 loại: Chứng chỉ ngoại ngữ (A2–C2 / Bậc 2–6) và Bằng cử nhân ngôn ngữ.
            </p>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() =>
                onForeignLanguagesChange([
                  ...foreignLanguages,
                  {
                    kind: "CERTIFICATE",
                    language: "Tiếng Anh",
                    certificateType: "",
                    score: "",
                    level: "",
                    issuedPlace: "",
                    issuedDate: "",
                    certificateNumber: "",
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm ngoại ngữ
            </button>
          )}
        </div>

        {foreignLanguages.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-400">
            Chưa khai báo trình độ ngoại ngữ.
          </div>
        ) : (
          <div className="space-y-2.5">
            {foreignLanguages.map((item, idx) => (
              <div key={idx} className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, kind: "CERTIFICATE" } : x)),
                        )
                      }
                      className={`rounded-md px-2.5 py-1 font-semibold ${
                        item.kind === "CERTIFICATE" ? "bg-blue-600 text-white" : "text-slate-600"
                      }`}
                    >
                      Chứng chỉ ngoại ngữ
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, kind: "DEGREE" } : x)),
                        )
                      }
                      className={`rounded-md px-2.5 py-1 font-semibold ${
                        item.kind === "DEGREE" ? "bg-blue-600 text-white" : "text-slate-600"
                      }`}
                    >
                      Bằng cử nhân ngôn ngữ
                    </button>
                  </div>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => onForeignLanguagesChange(foreignLanguages.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      {item.kind === "DEGREE" ? "Cử nhân ngôn ngữ *" : "Loại ngôn ngữ *"}
                    </label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.language}
                      onChange={(e) =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, language: e.target.value } : x)),
                        )
                      }
                      placeholder={item.kind === "DEGREE" ? "VD: Ngôn ngữ Anh" : "VD: Tiếng Anh / Tiếng Trung / Tiếng Nhật"}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  {item.kind === "CERTIFICATE" && (
                    <>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">Loại chứng chỉ</label>
                        <input
                          disabled={disabled}
                          type="text"
                          value={item.certificateType}
                          onChange={(e) =>
                            onForeignLanguagesChange(
                              foreignLanguages.map((x, i) => (i === idx ? { ...x, certificateType: e.target.value } : x)),
                            )
                          }
                          placeholder="VD: IELTS / TOEIC / VSTEP / HSK"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">Tổng điểm số</label>
                        <input
                          disabled={disabled}
                          type="text"
                          value={item.score}
                          onChange={(e) =>
                            onForeignLanguagesChange(
                              foreignLanguages.map((x, i) => (i === idx ? { ...x, score: e.target.value } : x)),
                            )
                          }
                          placeholder="VD: 7.0 / 850"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">Bậc chứng chỉ</label>
                        <select
                          disabled={disabled}
                          value={item.level}
                          onChange={(e) =>
                            onForeignLanguagesChange(
                              foreignLanguages.map((x, i) => (i === idx ? { ...x, level: e.target.value } : x)),
                            )
                          }
                          className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        >
                          <option value="">-- Chọn bậc --</option>
                          {LANGUAGE_LEVEL_OPTIONS.filter(Boolean).map((lv) => (
                            <option key={lv} value={lv}>
                              {lv}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Nơi cấp</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.issuedPlace}
                      onChange={(e) =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, issuedPlace: e.target.value } : x)),
                        )
                      }
                      placeholder="Đơn vị / Trường cấp"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Ngày cấp</label>
                    <input
                      disabled={disabled}
                      type="date"
                      value={item.issuedDate}
                      onChange={(e) =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, issuedDate: e.target.value } : x)),
                        )
                      }
                      className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Số hiệu văn bằng / chứng chỉ</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.certificateNumber}
                      onChange={(e) =>
                        onForeignLanguagesChange(
                          foreignLanguages.map((x, i) => (i === idx ? { ...x, certificateNumber: e.target.value } : x)),
                        )
                      }
                      placeholder="Nhập số hiệu văn bằng..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Trình độ tin học */}
      <div className="space-y-2.5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Laptop className="h-3.5 w-3.5 text-indigo-600" /> Trình độ tin học
            </div>
            <p className="text-[11px] text-slate-500">
              Loại chứng chỉ (IC3, MOS, Ứng dụng CNTT cơ bản/nâng cao...), tổng điểm, nơi cấp, ngày cấp, số hiệu văn bằng.
            </p>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() =>
                onItCertificatesChange([
                  ...itCertificates,
                  { certificateType: "", score: "", issuedPlace: "", issuedDate: "", certificateNumber: "" },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm chứng chỉ tin học
            </button>
          )}
        </div>

        {itCertificates.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-400">
            Chưa khai báo chứng chỉ tin học.
          </div>
        ) : (
          <div className="space-y-2.5">
            {itCertificates.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-indigo-800">Chứng chỉ tin học #{idx + 1}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => onItCertificatesChange(itCertificates.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Loại chứng chỉ *</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.certificateType}
                      onChange={(e) =>
                        onItCertificatesChange(
                          itCertificates.map((x, i) => (i === idx ? { ...x, certificateType: e.target.value } : x)),
                        )
                      }
                      placeholder="VD: MOS / IC3 / CNTT Cơ bản"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Tổng điểm số</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.score}
                      onChange={(e) =>
                        onItCertificatesChange(
                          itCertificates.map((x, i) => (i === idx ? { ...x, score: e.target.value } : x)),
                        )
                      }
                      placeholder="VD: 920/1000"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Nơi cấp</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.issuedPlace}
                      onChange={(e) =>
                        onItCertificatesChange(
                          itCertificates.map((x, i) => (i === idx ? { ...x, issuedPlace: e.target.value } : x)),
                        )
                      }
                      placeholder="Đơn vị cấp"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Ngày cấp</label>
                    <input
                      disabled={disabled}
                      type="date"
                      value={item.issuedDate}
                      onChange={(e) =>
                        onItCertificatesChange(
                          itCertificates.map((x, i) => (i === idx ? { ...x, issuedDate: e.target.value } : x)),
                        )
                      }
                      className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Số hiệu văn bằng</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.certificateNumber}
                      onChange={(e) =>
                        onItCertificatesChange(
                          itCertificates.map((x, i) => (i === idx ? { ...x, certificateNumber: e.target.value } : x)),
                        )
                      }
                      placeholder="Số hiệu..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Chứng chỉ, chứng nhận bồi dưỡng kiến thức, nghiệp vụ */}
      <div className="space-y-2.5 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <BookOpen className="h-3.5 w-3.5 text-emerald-600" /> Chứng chỉ, chứng nhận bồi dưỡng kiến thức, nghiệp vụ
            </div>
            <p className="text-[11px] text-slate-500">
              Phân loại Chứng chỉ / Chứng nhận, tên khóa bồi dưỡng, đơn vị cấp, nơi cấp, ngày cấp và số hiệu.
            </p>
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() =>
                onTrainingCertificatesChange([
                  ...trainingCertificates,
                  {
                    kind: "CHUNG_NHAN",
                    courseName: "",
                    issuer: "",
                    issuedPlace: "",
                    issuedDate: "",
                    certificateNumber: "",
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm khóa bồi dưỡng
            </button>
          )}
        </div>

        {trainingCertificates.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-400">
            Chưa khai báo chứng chỉ / chứng nhận bồi dưỡng nghiệp vụ.
          </div>
        ) : (
          <div className="space-y-2.5">
            {trainingCertificates.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-800">Khóa bồi dưỡng #{idx + 1}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => onTrainingCertificatesChange(trainingCertificates.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Loại văn bản</label>
                    <select
                      disabled={disabled}
                      value={item.kind}
                      onChange={(e) =>
                        onTrainingCertificatesChange(
                          trainingCertificates.map((x, i) =>
                            i === idx ? { ...x, kind: e.target.value as "CHUNG_CHI" | "CHUNG_NHAN" } : x,
                          ),
                        )
                      }
                      className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      <option value="CHUNG_NHAN">Chứng nhận</option>
                      <option value="CHUNG_CHI">Chứng chỉ</option>
                    </select>
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Tên khóa bồi dưỡng kiến thức, nghiệp vụ *
                    </label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.courseName}
                      onChange={(e) =>
                        onTrainingCertificatesChange(
                          trainingCertificates.map((x, i) => (i === idx ? { ...x, courseName: e.target.value } : x)),
                        )
                      }
                      placeholder="VD: Tập huấn nghiệp vụ báo chí, truyền thông số..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Đơn vị cấp</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.issuer}
                      onChange={(e) =>
                        onTrainingCertificatesChange(
                          trainingCertificates.map((x, i) => (i === idx ? { ...x, issuer: e.target.value } : x)),
                        )
                      }
                      placeholder="VD: Trung ương Đoàn / Học viện TTN"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Nơi cấp</label>
                    <input
                      disabled={disabled}
                      type="text"
                      value={item.issuedPlace}
                      onChange={(e) =>
                        onTrainingCertificatesChange(
                          trainingCertificates.map((x, i) => (i === idx ? { ...x, issuedPlace: e.target.value } : x)),
                        )
                      }
                      placeholder="VD: Hà Nội"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Ngày cấp</label>
                      <input
                        disabled={disabled}
                        type="date"
                        value={item.issuedDate}
                        onChange={(e) =>
                          onTrainingCertificatesChange(
                            trainingCertificates.map((x, i) => (i === idx ? { ...x, issuedDate: e.target.value } : x)),
                          )
                        }
                        className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">Số hiệu</label>
                      <input
                        disabled={disabled}
                        type="text"
                        value={item.certificateNumber}
                        onChange={(e) =>
                          onTrainingCertificatesChange(
                            trainingCertificates.map((x, i) =>
                              i === idx ? { ...x, certificateNumber: e.target.value } : x,
                            ),
                          )
                        }
                        placeholder="Số hiệu..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

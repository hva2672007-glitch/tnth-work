"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  ExternalLink,
  FileDown,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/components/app-shell";
import { ConfidentialityBadge } from "@/components/badges";
import { ARCHIVE_BLOCK_LABELS, type ArchiveBlock, type ConfidentialityLevel } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/date";

interface ArchiveItem {
  id: string;
  code: string;
  block: ArchiveBlock;
  title: string;
  description: string;
  securityStamp: ConfidentialityLevel;
  sourceType: "MANUAL" | "COUNCIL_ITEM" | "MEETING_MINUTES" | "MISSION";
  sourceId: string | null;
  links: Array<{ label: string; url: string }>;
  files: Array<{ id: string; originalName: string; sizeBytes: number; safeMime: string }>;
  creatorName: string;
  archivedAt: string;
  canDelete: boolean;
}

const SOURCE_LABELS: Record<ArchiveItem["sourceType"], string> = {
  MANUAL: "Lưu trực tiếp",
  COUNCIL_ITEM: "Từ Hội đồng điều hành",
  MEETING_MINUTES: "Biên bản họp",
  MISSION: "Sản phẩm nhiệm vụ",
};

export default function ArchivePage() {
  const { capabilities } = useAuth();
  const [allowedBlocks, setAllowedBlocks] = useState<ArchiveBlock[]>([]);
  const [activeBlock, setActiveBlock] = useState<ArchiveBlock | "ALL">("ALL");
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Form thêm tài liệu mới vào kho
  const [showCreate, setShowCreate] = useState(false);
  const [newBlock, setNewBlock] = useState<ArchiveBlock>("GENERAL_MINUTES");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newStamp, setNewStamp] = useState<ConfidentialityLevel>("NORMAL");
  const [newLinks, setNewLinks] = useState<Array<{ label: string; url: string }>>([{ label: "", url: "" }]);
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ id: string; originalName: string }>>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeBlock !== "ALL") qs.set("block", activeBlock);
      if (search.trim()) qs.set("q", search.trim());
      const res = await apiFetch<{ allowedBlocks: ArchiveBlock[]; items: ArchiveItem[] }>(
        `/api/v1/archive?${qs.toString()}`,
      );
      setAllowedBlocks(res.allowedBlocks);
      setItems(res.items);
      if (res.allowedBlocks.length > 0 && !res.allowedBlocks.includes(newBlock)) {
        setNewBlock(res.allowedBlocks[0]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được Kho tài liệu.");
    } finally {
      setLoading(false);
    }
  }, [activeBlock, search, newBlock]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("purpose", "DOCUMENT_ARCHIVE");
      for (const f of Array.from(files)) form.append("files", f);
      const res = await apiFetch<{ files: Array<{ id: string; originalName: string }> }>("/api/v1/files", {
        method: "POST",
        body: form,
      });
      setUploadedFiles((prev) => [...prev, ...res.files]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tải tệp tài liệu thất bại.");
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async () => {
    if (newTitle.trim().length < 3) {
      setError("Tên tài liệu tối thiểu 3 ký tự.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/archive", {
        method: "POST",
        body: JSON.stringify({
          block: newBlock,
          title: newTitle.trim(),
          description: newDesc.trim(),
          securityStamp: newStamp,
          links: newLinks
            .filter((l) => l.url.trim())
            .map((l) => ({ label: l.label.trim() || "Tài liệu liên kết", url: l.url.trim() })),
          fileIds: uploadedFiles.map((f) => f.id),
        }),
      });
      setNewTitle("");
      setNewDesc("");
      setNewLinks([{ label: "", url: "" }]);
      setUploadedFiles([]);
      setShowCreate(false);
      setNotice("Đã lưu tài liệu mới vào Kho lưu trữ nội bộ.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể lưu tài liệu.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (doc: ArchiveItem) => {
    if (!window.confirm(`Gỡ tài liệu "${doc.title}" (${doc.code}) khỏi Kho tài liệu?`)) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/archive/${doc.id}`, { method: "DELETE" });
      setNotice(`Đã gỡ tài liệu ${doc.code}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể gỡ tài liệu.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Archive className="h-6 w-6 text-blue-600" />
            Kho tài liệu lưu trữ nội bộ
          </h1>
          <p className="text-sm text-slate-500">
            4 khối lưu trữ phân quyền chặt chẽ · Tài liệu mật/tuyệt mật, biên bản Hội đồng điều hành và biên bản họp toàn Ban
          </p>
        </div>
        {capabilities?.canManageArchive && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            {showCreate ? "Đóng form lưu trữ" : "Lưu tài liệu mới"}
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

      {/* Form thêm tài liệu mới */}
      {showCreate && capabilities?.canManageArchive && (
        <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4 sm:p-5">
          <div className="text-sm font-bold text-blue-950">Lưu trữ tài liệu mới vào Kho nội bộ</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Khối tài liệu *</label>
              <select
                value={newBlock}
                onChange={(e) => {
                  const b = e.target.value as ArchiveBlock;
                  setNewBlock(b);
                  if (b === "TOP_SECRET") setNewStamp("TOP_SECRET");
                  else if (b === "CONFIDENTIAL") setNewStamp("CONFIDENTIAL");
                  else setNewStamp("NORMAL");
                }}
                className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {allowedBlocks.map((b) => (
                  <option key={b} value={b}>
                    {ARCHIVE_BLOCK_LABELS[b].name}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Đóng dấu bảo mật</label>
              <select
                value={newStamp}
                onChange={(e) => setNewStamp(e.target.value as ConfidentialityLevel)}
                className="w-full max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="NORMAL">Thông thường</option>
                <option value="CONFIDENTIAL">Mật</option>
                <option value="TOP_SECRET">Tuyệt mật</option>
              </select>
            </div>
            <div className="min-w-0 sm:col-span-2 lg:col-span-1">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Tiêu đề tài liệu *</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="VD: Báo cáo dư luận xã hội tháng 12..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="min-w-0 sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Mô tả / Trích yếu nội dung</label>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Tóm tắt nội dung tài liệu lưu trữ..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="min-w-0 sm:col-span-2 lg:col-span-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">Liên kết tài liệu đính kèm (tuỳ chọn — có thể thêm nhiều link)</label>
                <button
                  type="button"
                  onClick={() => setNewLinks((prev) => [...prev, { label: "", url: "" }])}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  + Thêm liên kết
                </button>
              </div>
              {newLinks.map((lnk, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    value={lnk.label}
                    onChange={(e) =>
                      setNewLinks((prev) => prev.map((it, i) => (i === idx ? { ...it, label: e.target.value } : it)))
                    }
                    placeholder="VD: Google Drive / Docs"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex gap-1.5 sm:col-span-2">
                    <input
                      type="url"
                      value={lnk.url}
                      onChange={(e) =>
                        setNewLinks((prev) => prev.map((it, i) => (i === idx ? { ...it, url: e.target.value } : it)))
                      }
                      placeholder="https://..."
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    {newLinks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setNewLinks((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-red-600 hover:bg-red-50"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50">
                <Upload className="h-3.5 w-3.5" />
                {uploading
                  ? "Đang tải lên..."
                  : `Chọn nhiều tệp (PDF/Office/Ảnh)${uploadedFiles.length > 0 ? ` — Đã chọn ${uploadedFiles.length}` : ""}`}
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = e.target.files;
                    void handleUpload(files);
                    e.target.value = "";
                  }}
                />
              </label>
              <span className="text-[11px] text-slate-500">(Giữ Ctrl/Shift để chọn cùng lúc nhiều file hoặc bấm thêm nhiều lượt)</span>
              {uploadedFiles.map((f) => (
                <span key={f.id} className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-xs text-slate-700 ring-1 ring-slate-200">
                  {f.originalName}
                  <button
                    type="button"
                    onClick={() => setUploadedFiles((prev) => prev.filter((x) => x.id !== f.id))}
                    className="text-red-500 hover:text-red-700"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <button
              type="button"
              disabled={saving || uploading || newTitle.trim().length < 3}
              onClick={() => void handleCreate()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? "Đang lưu..." : "Lưu vào Kho"}
            </button>
          </div>
        </section>
      )}

      {/* Bộ chọn 4 khối tài liệu (chỉ hiển thị các khối người dùng được phép xem) */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {(["CONFIDENTIAL", "TOP_SECRET", "COUNCIL_MINUTES", "GENERAL_MINUTES"] as ArchiveBlock[]).map((block) => {
          const allowed = allowedBlocks.includes(block);
          const meta = ARCHIVE_BLOCK_LABELS[block];
          const selected = activeBlock === block;
          return (
            <button
              key={block}
              type="button"
              disabled={!allowed}
              onClick={() => setActiveBlock(selected ? "ALL" : block)}
              className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                !allowed
                  ? "cursor-not-allowed border-slate-200 bg-slate-100/70 opacity-60"
                  : selected
                    ? "border-blue-500 bg-blue-50/70 shadow-xs"
                    : "border-slate-200 bg-white hover:border-blue-300"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">{meta.name}</span>
                  {!allowed ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  ) : block === "TOP_SECRET" || block === "CONFIDENTIAL" ? (
                    <ShieldAlert className={`h-3.5 w-3.5 shrink-0 ${block === "TOP_SECRET" ? "text-red-600" : "text-amber-600"}`} />
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{meta.description}</p>
              </div>
              <div className="mt-2 text-[10px] font-semibold text-blue-700">
                Quyền truy cập: {meta.accessHint}
              </div>
            </button>
          );
        })}
      </div>

      {/* Tìm kiếm */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo mã tài liệu, tiêu đề hoặc trích yếu..."
            className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        {activeBlock !== "ALL" && (
          <button
            type="button"
            onClick={() => setActiveBlock("ALL")}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Xem tất cả khối được phép
          </button>
        )}
      </div>

      {/* Danh sách tài liệu */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Đang tải Kho tài liệu...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Chưa có tài liệu nào trong khối này.
          </div>
        ) : (
          items.map((doc) => (
            <div key={doc.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-blue-700">{doc.code}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {ARCHIVE_BLOCK_LABELS[doc.block].name}
                    </span>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                      {SOURCE_LABELS[doc.sourceType]}
                    </span>
                    <ConfidentialityBadge level={doc.securityStamp} />
                  </div>
                  <h3 className="mt-1.5 text-sm font-bold text-slate-900">{doc.title}</h3>
                  {doc.description && (
                    <p className="mt-1 whitespace-pre-line text-justify text-xs leading-relaxed text-slate-600">{doc.description}</p>
                  )}
                  <div className="mt-2 text-[11px] text-slate-400">
                    Lưu bởi <strong>{doc.creatorName}</strong> · {formatVnDateTime(doc.archivedAt)}
                  </div>
                </div>
                {doc.canDelete && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(doc)}
                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Gỡ
                  </button>
                )}
              </div>

              {(doc.files.length > 0 || doc.links.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2.5">
                  {doc.files.map((f) => (
                    <a
                      key={f.id}
                      href={`/api/v1/files/${f.id}/download`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                    >
                      <FileDown className="h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-[240px] truncate">{f.originalName}</span>
                    </a>
                  ))}
                  {doc.links.map((l, idx) => (
                    <a
                      key={idx}
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      {l.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

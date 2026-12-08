"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  FileDown,
  MessageCircle,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAuth } from "@/components/app-shell";
import { RoleBadge } from "@/components/badges";
import { CHAT_REACTION_META, type ChatReactionType, type MemberRole } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/date";

interface ChatGroup {
  id: string;
  name: string;
  description: string;
  creatorName: string;
  isAdmin: boolean;
  unreadCount: number;
  memberCount: number;
  members: Array<{
    memberId: string;
    memberCode: string;
    displayName: string;
    role: MemberRole;
    isAdmin: boolean;
  }>;
  lastMessage: {
    body: string;
    senderName: string;
    createdAt: string;
  } | null;
  updatedAt: string;
}

interface ChatCandidate {
  id: string;
  memberCode: string;
  displayName: string;
  role: MemberRole;
  primaryTeamName: string;
}

interface ChatMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderCode: string;
  senderRole: MemberRole;
  isMine: boolean;
  body: string;
  attachments: Array<{ id: string; originalName: string; safeMime: string; sizeBytes: number }>;
  replyTo: { id: string; senderName: string; body: string } | null;
  reactions: Array<{
    type: ChatReactionType;
    emoji: string;
    label: string;
    count: number;
    reactedByMe: boolean;
    names: string[];
  }>;
  createdAt: string;
}

const REACTION_ORDER: ChatReactionType[] = ["HEART", "LIKE", "HAHA", "SAD", "ANGRY"];

function ChatContent() {
  const { actor, capabilities } = useAuth();
  const searchParams = useSearchParams();
  const initialGroupId = searchParams.get("groupId");

  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [candidates, setCandidates] = useState<ChatCandidate[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(initialGroupId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [securityWarning, setSecurityWarning] = useState<string | null>(null);
  const [isObscured, setIsObscured] = useState(false);

  // Tìm kiếm nhóm
  const [groupQuery, setGroupQuery] = useState("");

  // Modal tạo nhóm mới
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);

  // Modal quản lý thành viên nhóm đang mở
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [addSearch, setAddSearch] = useState("");
  const [updatingMembers, setUpdatingMembers] = useState(false);

  // Soạn tin nhắn
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [pendingFiles, setPendingFiles] = useState<Array<{ id: string; originalName: string }>>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [sending, setSending] = useState(false);
  const [openReactionForId, setOpenReactionForId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef(0);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? null,
    [groups, activeGroupId],
  );

  const filteredGroups = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q));
  }, [groups, groupQuery]);

  const loadGroups = useCallback(async (silent = false) => {
    if (!silent) setLoadingGroups(true);
    try {
      const res = await apiFetch<{ groups: ChatGroup[]; candidates: ChatCandidate[] }>("/api/v1/chat/groups");
      setGroups(res.groups);
      setCandidates(res.candidates);
      setActiveGroupId((cur) => {
        if (cur && res.groups.some((g) => g.id === cur)) return cur;
        if (initialGroupId && res.groups.some((g) => g.id === initialGroupId)) return initialGroupId;
        return res.groups[0]?.id ?? null;
      });
      if (!silent) setError(null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Không tải được danh sách nhóm chat.");
    } finally {
      if (!silent) setLoadingGroups(false);
    }
  }, [initialGroupId]);

  const loadMessages = useCallback(async (groupId: string, silent = false) => {
    if (!silent) setLoadingMessages(true);
    try {
      const list = await apiFetch<ChatMessage[]>(`/api/v1/chat/groups/${groupId}/messages`);
      setMessages(list);
      if (list.length > prevMsgCountRef.current || !silent) {
        prevMsgCountRef.current = list.length;
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: silent ? "smooth" : "auto" }), 50);
      }
      setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, unreadCount: 0 } : g)));
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : "Không tải được tin nhắn.");
    } finally {
      if (!silent) setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadGroups();
    });
    return () => {
      active = false;
    };
  }, [loadGroups]);

  useEffect(() => {
    let active = true;
    if (!activeGroupId) {
      Promise.resolve().then(() => {
        if (active) setMessages([]);
      });
      return () => {
        active = false;
      };
    }
    prevMsgCountRef.current = 0;
    Promise.resolve().then(() => {
      if (active) void loadMessages(activeGroupId, false);
    });
    return () => {
      active = false;
    };
  }, [activeGroupId, loadMessages]);

  // Polling 4 giây khi tab đang hiển thị
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadGroups(true);
      if (activeGroupId) void loadMessages(activeGroupId, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [activeGroupId, loadGroups, loadMessages]);

  // Lớp bảo mật chống chụp/in/sao chép ở mức trình duyệt
  useEffect(() => {
    const reportCaptureAttempt = (eventType: string) => {
      setIsObscured(true);
      setSecurityWarning("Phát hiện thao tác chụp/in màn hình — Nội dung nhóm chat nội bộ nghiêm cấm chụp ảnh, lưu hoặc chia sẻ ra ngoài.");
      if (activeGroupId) {
        void apiFetch(`/api/v1/chat/groups/${activeGroupId}/security-event`, {
          method: "POST",
          body: JSON.stringify({ eventType }),
        }).catch(() => {});
      }
      window.setTimeout(() => setSecurityWarning(null), 6000);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.key === "PrintScreen") {
        e.preventDefault();
        reportCaptureAttempt("PRINT_SCREEN");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === "p" || key === "s")) {
        e.preventDefault();
        reportCaptureAttempt(key === "p" ? "PRINT_SHORTCUT" : "SAVE_SHORTCUT");
        return;
      }
      if (e.metaKey && e.shiftKey && ["3", "4", "5"].includes(e.key)) {
        reportCaptureAttempt(`MAC_SCREENSHOT_CMD_SHIFT_${e.key}`);
      }
    };

    const onBlur = () => setIsObscured(true);
    const onFocus = () => setIsObscured(false);
    const onVisibility = () => {
      if (document.visibilityState !== "visible") setIsObscured(true);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeGroupId]);

  const watermarkText = useMemo(() => {
    const stamp = formatVnDateTime(new Date());
    return `${actor?.displayName ?? "BBT"} · ${actor?.memberCode ?? ""} · NỘI BỘ BBT · ${stamp}`;
  }, [actor?.displayName, actor?.memberCode]);

  const handleCreateGroup = async () => {
    if (newGroupName.trim().length < 2) {
      setError("Tên nhóm chat tối thiểu 2 ký tự.");
      return;
    }
    setCreatingGroup(true);
    setError(null);
    try {
      const created = await apiFetch<{ id: string; name: string }>("/api/v1/chat/groups", {
        method: "POST",
        body: JSON.stringify({
          name: newGroupName.trim(),
          description: newGroupDesc.trim(),
          memberIds: selectedMemberIds,
        }),
      });
      setNewGroupName("");
      setNewGroupDesc("");
      setSelectedMemberIds([]);
      setShowCreateModal(false);
      await loadGroups();
      setActiveGroupId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tạo nhóm chat.");
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleUpdateMembers = async (addId?: string, removeId?: string) => {
    if (!activeGroup) return;
    setUpdatingMembers(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/chat/groups/${activeGroup.id}/members`, {
        method: "POST",
        body: JSON.stringify({
          addMemberIds: addId ? [addId] : [],
          removeMemberIds: removeId ? [removeId] : [],
        }),
      });
      await loadGroups(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật thành viên nhóm.");
    } finally {
      setUpdatingMembers(false);
    }
  };

  const handleUploadAttachment = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingFile(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("purpose", "CHAT_ATTACHMENT");
      for (const f of Array.from(files)) form.append("files", f);
      const res = await apiFetch<{ files: Array<{ id: string; originalName: string }> }>("/api/v1/files", {
        method: "POST",
        body: form,
      });
      setPendingFiles((prev) => [...prev, ...res.files]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tải tệp đính kèm thất bại.");
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSendMessage = async () => {
    if (!activeGroupId) return;
    if (!draft.trim() && pendingFiles.length === 0) return;
    setSending(true);
    setError(null);
    try {
      await apiFetch(`/api/v1/chat/groups/${activeGroupId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          body: draft.trim(),
          fileIds: pendingFiles.map((f) => f.id),
          replyToId: replyTo?.id ?? null,
        }),
      });
      setDraft("");
      setPendingFiles([]);
      setReplyTo(null);
      await loadMessages(activeGroupId, true);
      await loadGroups(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gửi tin nhắn thất bại.");
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (messageId: string, reaction: ChatReactionType) => {
    setOpenReactionForId(null);
    try {
      await apiFetch(`/api/v1/chat/messages/${messageId}/reactions`, {
        method: "POST",
        body: JSON.stringify({ reaction }),
      });
      if (activeGroupId) await loadMessages(activeGroupId, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật biểu cảm.");
    }
  };

  const filteredCreateCandidates = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return candidates
      .filter((c) => c.id !== actor?.memberId)
      .filter((c) => !q || c.displayName.toLowerCase().includes(q) || c.memberCode.toLowerCase().includes(q));
  }, [candidates, actor?.memberId, memberSearch]);

  const addableMembers = useMemo(() => {
    if (!activeGroup) return [];
    const existing = new Set(activeGroup.members.map((m) => m.memberId));
    const q = addSearch.trim().toLowerCase();
    return candidates
      .filter((c) => !existing.has(c.id))
      .filter((c) => !q || c.displayName.toLowerCase().includes(q) || c.memberCode.toLowerCase().includes(q));
  }, [candidates, activeGroup, addSearch]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <MessageCircle className="h-6 w-6 text-blue-600" /> Nhóm chat công việc nội bộ
          </h1>
          <p className="text-xs text-slate-500">
            Trao đổi công việc bảo mật trong Ban Biên tập · Hỗ trợ 5 biểu cảm · Có watermark định danh &amp; khóa in/sao chép
          </p>
        </div>
        {capabilities?.canCreateChatGroup && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> Tạo nhóm chat
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {securityWarning && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{securityWarning}</span>
        </div>
      )}

      {/* Khung chat 2 cột kiểu Zalo */}
      <div className="chat-protected grid h-[calc(100vh-14rem)] min-h-[520px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs md:grid-cols-[300px_1fr]">
        {/* Cột trái: Danh sách nhóm */}
        <aside
          className={`flex flex-col border-r border-slate-200 bg-slate-50/60 ${
            activeGroup ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="border-b border-slate-200 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={groupQuery}
                onChange={(e) => setGroupQuery(e.target.value)}
                placeholder="Tìm nhóm chat..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loadingGroups ? (
              <div className="p-6 text-center text-xs text-slate-500">Đang tải nhóm chat...</div>
            ) : filteredGroups.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Bạn chưa tham gia nhóm chat công việc nào.
                {capabilities?.canCreateChatGroup && " Nhấn “Tạo nhóm chat” để bắt đầu."}
              </div>
            ) : (
              filteredGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setActiveGroupId(g.id)}
                  className={`flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition ${
                    activeGroupId === g.id ? "bg-blue-50" : "hover:bg-white"
                  }`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white">
                    {g.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">{g.name}</span>
                      {g.unreadCount > 0 && (
                        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {g.unreadCount}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">
                      {g.lastMessage
                        ? `${g.lastMessage.senderName}: ${g.lastMessage.body}`
                        : `${g.memberCount} thành viên · Chưa có tin nhắn`}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Cột phải: Nội dung nhóm chat đang mở */}
        <section
          className={`relative flex flex-col overflow-hidden bg-slate-50/40 ${
            activeGroup ? "flex" : "hidden md:flex"
          }`}
          onContextMenu={(e) => e.preventDefault()}
          onCopy={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
        >
          {!activeGroup ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-500">
              <MessageCircle className="mb-3 h-10 w-10 text-slate-300" />
              <div className="text-sm font-semibold text-slate-700">Chọn một nhóm chat để trao đổi công việc</div>
              <div className="mt-1 text-xs">Mọi trao đổi đều được bảo vệ nội bộ và gắn watermark định danh người xem.</div>
            </div>
          ) : (
            <>
              {/* Header nhóm */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveGroupId(null)}
                    className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden"
                    aria-label="Quay lại danh sách nhóm"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-bold text-slate-900">{activeGroup.name}</h2>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span>{activeGroup.memberCount} thành viên</span>
                      {activeGroup.description && <span className="truncate">· {activeGroup.description}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    title="Đang bật lớp bảo vệ nội dung (Watermark định danh, chặn in/sao chép, ẩn khi rời cửa sổ)"
                    className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 sm:inline-flex"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> Chế độ bảo mật
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowMembersModal(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Users className="h-3.5 w-3.5" /> Thành viên
                  </button>
                </div>
              </div>

              {/* Khu vực tin nhắn + Watermark chéo + Che mờ khi mất focus */}
              <div className="relative flex-1 overflow-y-auto px-4 py-4">
                {/* Watermark chéo định danh người xem */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed inset-0 z-10 overflow-hidden opacity-[0.045] select-none"
                  style={{ position: "absolute" }}
                >
                  <div className="grid h-full w-full -rotate-12 scale-125 grid-cols-2 gap-12 p-8">
                    {Array.from({ length: 10 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-center text-xs font-bold tracking-wider text-slate-900">
                        {watermarkText}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Lớp che mờ khi cửa sổ mất focus */}
                {isObscured && (
                  <button
                    type="button"
                    onClick={() => setIsObscured(false)}
                    className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-900/75 p-6 text-center text-white backdrop-blur-md"
                  >
                    <ShieldAlert className="mb-2 h-9 w-9 text-amber-300" />
                    <div className="text-sm font-bold">Đã tạm ẩn nội dung chat bảo mật</div>
                    <div className="mt-1 text-xs text-slate-200">Nhấn vào đây để tiếp tục xem cuộc trò chuyện</div>
                  </button>
                )}

                {loadingMessages ? (
                  <div className="py-10 text-center text-xs text-slate-500">Đang tải tin nhắn...</div>
                ) : messages.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Chưa có tin nhắn nào trong nhóm. Hãy gửi tin nhắn đầu tiên!
                  </div>
                ) : (
                  <div className={`relative z-20 space-y-3 ${isObscured ? "blur-md" : ""}`}>
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${msg.isMine ? "items-end" : "items-start"}`}
                      >
                        {!msg.isMine && (
                          <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-slate-800">{msg.senderName}</span>
                            <RoleBadge role={msg.senderRole} />
                          </div>
                        )}

                        <div
                          className={`group relative max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs sm:max-w-[70%] ${
                            msg.isMine
                              ? "rounded-br-xs bg-blue-600 text-white"
                              : "rounded-bl-xs border border-slate-200 bg-white text-slate-900"
                          }`}
                        >
                          {msg.replyTo && (
                            <div
                              className={`mb-2 rounded-lg border-l-2 px-2.5 py-1 text-xs ${
                                msg.isMine
                                  ? "border-blue-200 bg-blue-700/60 text-blue-100"
                                  : "border-blue-500 bg-slate-100 text-slate-600"
                              }`}
                            >
                              <div className="font-semibold">{msg.replyTo.senderName}</div>
                              <div className="truncate">{msg.replyTo.body}</div>
                            </div>
                          )}

                          {msg.body && <div className="whitespace-pre-wrap break-words">{msg.body}</div>}

                          {msg.attachments.length > 0 && (
                            <div className="mt-2 space-y-1.5">
                              {msg.attachments.map((att) =>
                                att.safeMime.startsWith("image/") ? (
                                  <a
                                    key={att.id}
                                    href={`/api/v1/files/${att.id}/download`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block overflow-hidden rounded-lg border border-white/20"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={`/api/v1/files/${att.id}/download?inline=1`}
                                      alt={att.originalName}
                                      className="max-h-56 w-auto rounded-lg object-contain"
                                      draggable={false}
                                    />
                                  </a>
                                ) : (
                                  <a
                                    key={att.id}
                                    href={`/api/v1/files/${att.id}/download`}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                                      msg.isMine
                                        ? "bg-blue-700 text-white hover:bg-blue-800"
                                        : "border border-slate-200 bg-slate-50 text-blue-700 hover:bg-blue-50"
                                    }`}
                                  >
                                    <FileDown className="h-3.5 w-3.5" /> {att.originalName}
                                  </a>
                                ),
                              )}
                            </div>
                          )}

                          <div
                            className={`mt-1 flex items-center justify-end gap-2 text-[10px] ${
                              msg.isMine ? "text-blue-100" : "text-slate-400"
                            }`}
                          >
                            <span>{formatVnDateTime(msg.createdAt)}</span>
                          </div>
                        </div>

                        {/* Thanh biểu cảm đã thả + nút Trả lời / Thả biểu cảm */}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {msg.reactions.map((r) => (
                            <button
                              key={r.type}
                              type="button"
                              title={`${r.label}: ${r.names.join(", ")}`}
                              onClick={() => void handleToggleReaction(msg.id, r.type)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition ${
                                r.reactedByMe
                                  ? "border-blue-400 bg-blue-50 font-bold text-blue-800"
                                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              <span>{r.emoji}</span>
                              <span className="text-[11px]">{r.count}</span>
                            </button>
                          ))}

                          <button
                            type="button"
                            onClick={() =>
                              setOpenReactionForId((cur) => (cur === msg.id ? null : msg.id))
                            }
                            className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                            title="Thả biểu cảm"
                          >
                            ☺+
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                            title="Trả lời tin nhắn"
                          >
                            <Reply className="h-3 w-3" /> Trả lời
                          </button>
                        </div>

                        {openReactionForId === msg.id && (
                          <div className="mt-1 flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-md">
                            {REACTION_ORDER.map((rType) => (
                              <button
                                key={rType}
                                type="button"
                                title={CHAT_REACTION_META[rType].label}
                                onClick={() => void handleToggleReaction(msg.id, rType)}
                                className="rounded-full px-1.5 py-0.5 text-base transition hover:scale-125 hover:bg-slate-100"
                              >
                                {CHAT_REACTION_META[rType].emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              {/* Thanh soạn tin nhắn */}
              <div className="border-t border-slate-200 bg-white p-3">
                {replyTo && (
                  <div className="mb-2 flex items-center justify-between rounded-lg border-l-2 border-blue-500 bg-blue-50 px-3 py-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-blue-900">Đang trả lời {replyTo.senderName}: </span>
                      <span className="truncate text-slate-700">{replyTo.body || "[Tệp đính kèm]"}</span>
                    </div>
                    <button type="button" onClick={() => setReplyTo(null)} className="text-slate-500 hover:text-slate-800">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {pendingFiles.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {pendingFiles.map((f) => (
                      <span
                        key={f.id}
                        className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800"
                      >
                        {f.originalName}
                        <button
                          type="button"
                          onClick={() => setPendingFiles((prev) => prev.filter((x) => x.id !== f.id))}
                          className="text-blue-600 hover:text-red-600"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <label
                    className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-600 hover:bg-slate-100"
                    title="Đính kèm tệp / hình ảnh"
                  >
                    <Paperclip className="h-4 w-4" />
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      disabled={uploadingFile}
                      onChange={(e) => void handleUploadAttachment(e.target.files)}
                    />
                  </label>
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    placeholder={uploadingFile ? "Đang tải tệp..." : "Nhập tin nhắn công việc... (Enter để gửi)"}
                    className="max-h-28 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm select-text"
                  />
                  <button
                    type="button"
                    disabled={sending || uploadingFile || (!draft.trim() && pendingFiles.length === 0)}
                    onClick={() => void handleSendMessage()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" /> Gửi
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal tạo nhóm chat mới */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tạo nhóm chat công việc mới</h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Tên nhóm chat *</label>
                <input
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="VD: Nhóm điều phối bài tuyên truyền tháng 12"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Mô tả ngắn</label>
                <input
                  type="text"
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder="Mục tiêu trao đổi của nhóm..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Thêm thành viên ({selectedMemberIds.length} đã chọn — hỗ trợ tất cả 11 cấp bậc)
                </label>
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Tìm theo họ tên hoặc mã thành viên..."
                  className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {filteredCreateCandidates.map((c) => {
                    const checked = selectedMemberIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedMemberIds((prev) =>
                                checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                              )
                            }
                          />
                          <span className="font-semibold text-slate-800">{c.displayName}</span>
                          <span className="text-slate-400">({c.memberCode})</span>
                        </div>
                        <RoleBadge role={c.role} />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={creatingGroup}
                onClick={() => void handleCreateGroup()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {creatingGroup ? "Đang tạo..." : "Tạo nhóm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal quản lý thành viên nhóm */}
      {showMembersModal && activeGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Thành viên nhóm “{activeGroup.name}” ({activeGroup.memberCount})
              </h3>
              <button type="button" onClick={() => setShowMembersModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              {activeGroup.members.map((m) => (
                <div
                  key={m.memberId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{m.displayName}</span>
                    <RoleBadge role={m.role} />
                    {m.isAdmin && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                        Quản trị nhóm
                      </span>
                    )}
                  </div>
                  {activeGroup.isAdmin && m.memberId !== actor?.memberId && (
                    <button
                      type="button"
                      disabled={updatingMembers}
                      onClick={() => void handleUpdateMembers(undefined, m.memberId)}
                      className="text-xs font-semibold text-red-600 hover:underline"
                    >
                      Gỡ
                    </button>
                  )}
                </div>
              ))}
            </div>

            {activeGroup.isAdmin && candidates.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <UserPlus className="h-3.5 w-3.5 text-blue-600" /> Thêm thành viên vào nhóm
                </div>
                <input
                  type="text"
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                  placeholder="Tìm thành viên cần thêm..."
                  className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {addableMembers.length === 0 ? (
                    <div className="py-3 text-center text-xs text-slate-400">Không còn thành viên phù hợp để thêm.</div>
                  ) : (
                    addableMembers.slice(0, 30).map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-slate-50">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-800">{c.displayName}</span>
                          <RoleBadge role={c.role} />
                        </div>
                        <button
                          type="button"
                          disabled={updatingMembers}
                          onClick={() => void handleUpdateMembers(c.id, undefined)}
                          className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                        >
                          + Thêm
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-slate-500">Đang mở nhóm chat...</div>}>
      <ChatContent />
    </Suspense>
  );
}

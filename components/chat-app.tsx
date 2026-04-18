"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import type {
  AppSettingsDto,
  ChatMessageDto,
  ConversationSummaryDto,
  SseChatEvent,
} from "@/lib/api/types";

type ChatAppProps = {
  initialSettings: AppSettingsDto;
  initialConversations: ConversationSummaryDto[];
  initialConversationId: string | null;
  initialMessages: ChatMessageDto[];
};

type MessageCache = Record<string, ChatMessageDto[]>;

type SettingsFormState = {
  agentKind: AppSettingsDto["agentKind"];
  baseUrl: string;
  apiKey: string;
  clearApiKey: boolean;
  model: string;
  workspacePath: string;
};

type PasswordFormState = {
  currentPassword: string;
  newPassword: string;
};

export function ChatApp({
  initialSettings,
  initialConversations,
  initialConversationId,
  initialMessages,
}: ChatAppProps) {
  const [settings, setSettings] = useState(initialSettings);
  const [settingsForm, setSettingsForm] = useState<SettingsFormState>(() =>
    createSettingsFormState(initialSettings),
  );
  const [passwordForm, setPasswordForm] = useState<PasswordFormState>({
    currentPassword: "",
    newPassword: "",
  });
  const [conversations, setConversations] = useState(initialConversations);
  const [selectedConversationId, setSelectedConversationId] = useState(initialConversationId);
  const [messageCache, setMessageCache] = useState<MessageCache>(() =>
    initialConversationId
      ? {
          [initialConversationId]: initialMessages,
        }
      : {},
  );
  const [draft, setDraft] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isLoadingConversation, setIsLoadingConversation] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);

  const activeMessages = selectedConversationId
    ? messageCache[selectedConversationId] ?? []
    : [];
  const lastActiveMessage = activeMessages[activeMessages.length - 1];
  const activeMessageSignature = `${activeMessages.length}:${lastActiveMessage?.id ?? ""}:${lastActiveMessage?.content.length ?? 0}`;
  const selectedConversation = selectedConversationId
    ? conversations.find((item) => item.id === selectedConversationId) ?? null
    : null;
  const configurationReady = settings.hasApiKey &&
    settings.baseUrl.length > 0 &&
    settings.model.length > 0 &&
    settings.workspacePath.length > 0;

  useEffect(() => {
    const node = messagesScrollRef.current;
    if (!node) {
      return;
    }

    node.scrollTo({
      top: node.scrollHeight,
      behavior: "smooth",
    });
  }, [activeMessageSignature]);

  async function handleSelectConversation(conversationId: string) {
    setErrorMessage("");
    setFeedbackMessage("");
    setSelectedConversationId(conversationId);

    if (messageCache[conversationId]) {
      return;
    }

    setIsLoadingConversation(true);
    try {
      const payload = await requestJson<{
        conversation: ConversationSummaryDto;
        messages: ChatMessageDto[];
      }>(`/api/conversations/${conversationId}/messages`);

      startTransition(() => {
        setMessageCache((currentCache) => ({
          ...currentCache,
          [conversationId]: payload.messages,
        }));
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "加载会话失败。");
    } finally {
      setIsLoadingConversation(false);
    }
  }

  async function refreshConversations() {
    const payload = await requestJson<{
      conversations: ConversationSummaryDto[];
    }>("/api/conversations");

    startTransition(() => {
      setConversations(payload.conversations);
    });
  }

  async function refreshConversationMessages(conversationId: string) {
    const payload = await requestJson<{
      conversation: ConversationSummaryDto;
      messages: ChatMessageDto[];
    }>(`/api/conversations/${conversationId}/messages`);

    startTransition(() => {
      setMessageCache((currentCache) => ({
        ...currentCache,
        [conversationId]: payload.messages,
      }));
    });
  }

  async function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSending) {
      return;
    }

    const nextPrompt = draft.trim();
    if (!nextPrompt) {
      return;
    }

    setDraft("");
    setErrorMessage("");
    setFeedbackMessage("");
    setIsSending(true);

    const optimisticConversationId = selectedConversationId ?? `draft-${Date.now()}`;
    const optimisticUserMessage = createOptimisticUserMessage(
      optimisticConversationId,
      nextPrompt,
    );

    startTransition(() => {
      setSelectedConversationId((currentConversationId) => currentConversationId ?? optimisticConversationId);
      setMessageCache((currentCache) => ({
        ...currentCache,
        [optimisticConversationId]: [
          ...(currentCache[optimisticConversationId] ?? []),
          optimisticUserMessage,
        ],
      }));
    });

    let activeConversationId = selectedConversationId;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          conversationId: selectedConversationId ?? undefined,
          message: nextPrompt,
        }),
      });

      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error ?? "发送消息失败。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), {
          stream: !done,
        });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          if (!frame.trim()) {
            continue;
          }

          const parsedEvent = parseSseFrame(frame);
          if (!parsedEvent) {
            continue;
          }

          const event = parsedEvent.data as SseChatEvent;

          if (event.type === "conversation_created") {
            activeConversationId = event.conversation.id;
            startTransition(() => {
              setSelectedConversationId(event.conversation.id);
              setConversations((currentConversations) => [
                event.conversation,
                ...currentConversations,
              ]);
              setMessageCache((currentCache) => {
                const optimisticMessages = currentCache[optimisticConversationId] ?? [];
                return {
                  ...currentCache,
                  [event.conversation.id]: optimisticMessages.map((message) => ({
                    ...message,
                    conversationId: event.conversation.id,
                  })),
                };
              });
            });
            continue;
          }

          if (event.type === "assistant_started") {
            activeConversationId = event.conversationId;
            startTransition(() => {
              setMessageCache((currentCache) => ({
                ...currentCache,
                [event.conversationId]: [
                  ...(currentCache[event.conversationId] ?? []),
                  event.message,
                ],
              }));
            });
            continue;
          }

          if (event.type === "assistant_delta") {
            activeConversationId = event.conversationId;
            startTransition(() => {
              setMessageCache((currentCache) => ({
                ...currentCache,
                [event.conversationId]: appendAssistantDelta(
                  currentCache[event.conversationId] ?? [],
                  event.messageId,
                  event.text,
                ),
              }));
            });
            continue;
          }

          if (event.type === "assistant_done" || event.type === "assistant_error") {
            activeConversationId = event.conversationId;
            startTransition(() => {
              setMessageCache((currentCache) => ({
                ...currentCache,
                [event.conversationId]: replaceMessage(
                  currentCache[event.conversationId] ?? [],
                  event.message,
                ),
              }));
            });
          }
        }

        if (done) {
          break;
        }
      }

      if (activeConversationId) {
        await refreshConversationMessages(activeConversationId);
      }
      await refreshConversations();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "发送消息失败。");
      if (!selectedConversationId) {
        startTransition(() => {
          setSelectedConversationId(null);
          setMessageCache((currentCache) => {
            const nextCache = { ...currentCache };
            delete nextCache[optimisticConversationId];
            return nextCache;
          });
        });
      }
    } finally {
      setIsSending(false);
    }
  }

  async function handleSaveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingSettings(true);
    setErrorMessage("");
    setFeedbackMessage("");

    try {
      const payload = await requestJson<{ settings: AppSettingsDto }>("/api/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(settingsForm),
      });

      startTransition(() => {
        setSettings(payload.settings);
        setSettingsForm(createSettingsFormState(payload.settings));
      });
      setFeedbackMessage("设置已保存。");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "保存设置失败。");
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsChangingPassword(true);
    setErrorMessage("");
    setFeedbackMessage("");

    try {
      await requestJson("/api/auth/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(passwordForm),
      });

      startTransition(() => {
        setPasswordForm({
          currentPassword: "",
          newPassword: "",
        });
      });
      setFeedbackMessage("密码已更新。");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "修改密码失败。");
    } finally {
      setIsChangingPassword(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
    });
    window.location.assign("/login");
  }

  return (
    <main className="chat-shell">
      <aside className="sidebar">
        <section className="brand-card">
          <span className="eyebrow">Workspace Chat</span>
          <h1 className="title">Code Agent Chat</h1>
          <p className="subtitle">
            当前功能只接入 <span className="mono">{settings.agentLabel}</span>，
            但产品名和数据结构已经按多 agent 方向留好扩展位。
          </p>
          <div className="brand-meta">
            <span className="pill">Agent: {settings.agentLabel}</span>
            <span className="pill mono">{settings.workspacePath}</span>
          </div>
        </section>

        <section className="stack-lg">
          <div className="sidebar-header">
            <strong>历史会话</strong>
            <button
              className="button-secondary"
              disabled={isSending}
              onClick={() => {
                setSelectedConversationId(null);
                setErrorMessage("");
                setFeedbackMessage("");
              }}
              type="button"
            >
              新对话
            </button>
          </div>
          <div className="sidebar-list">
            {conversations.length === 0 ? (
              <p className="message-inline">还没有历史会话。</p>
            ) : (
              conversations.map((conversation) => (
                <button
                  className={`conversation-card${conversation.id === selectedConversationId ? " active" : ""}`}
                  key={conversation.id}
                  onClick={() => void handleSelectConversation(conversation.id)}
                  type="button"
                >
                  <p className="conversation-title">{conversation.title}</p>
                  <div className="conversation-meta">
                    <span className="mono">{formatTime(conversation.updatedAt)}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </aside>

      <section className="main-panel">
        <header className="panel-frame topbar">
          <div>
            <h2 className="topbar-title">
              {selectedConversation?.title ?? "新的项目问答"}
            </h2>
            <p className="topbar-subtitle">
              仅回答当前工作区相关问题，敏感信息会被阻断或脱敏。
            </p>
          </div>
          <div className="button-row">
            <button
              className="button-secondary"
              onClick={() => {
                setSettingsOpen(true);
                setFeedbackMessage("");
                setErrorMessage("");
              }}
              type="button"
            >
              设置
            </button>
            <button className="button-ghost" onClick={() => void handleLogout()} type="button">
              退出
            </button>
          </div>
        </header>

        <section className="panel-frame messages-panel">
          <div className="messages-scroll" ref={messagesScrollRef}>
            {!configurationReady ? (
              <p className="message-inline">
                Base URL、API Key 或 Model 还未配置完整，先去设置页补齐。
              </p>
            ) : null}
            {feedbackMessage ? <p className="message-inline">{feedbackMessage}</p> : null}
            {errorMessage ? <p className="message-inline error">{errorMessage}</p> : null}
            {isLoadingConversation ? <p className="message-inline">正在加载会话...</p> : null}
            {activeMessages.length === 0 ? (
              <div className="empty-state">
                <div>
                  <p className="eyebrow">Prompt</p>
                  <h3 className="section-title">从一个代码问题开始</h3>
                  <p className="subtitle">
                    例如：这个项目的启动流程是什么、某个模块是怎么组织的、最近这个报错可能来自哪里。
                  </p>
                </div>
              </div>
            ) : (
              activeMessages.map((message) => (
                <div
                  className={`message-row ${message.role}`}
                  key={message.id}
                >
                  <article className={`message-card${message.status === "error" ? " error" : ""}`}>
                    <div className="message-head">
                      <span className="message-role">
                        {message.role === "user" ? "User" : settings.agentLabel}
                      </span>
                      <span className="mono">{formatTime(message.createdAt)}</span>
                    </div>
                    <div className="message-body">{message.content || "..."}</div>
                    {message.errorMessage ? (
                      <p className="message-inline error">{message.errorMessage}</p>
                    ) : null}
                  </article>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel-frame composer-panel">
          <div className="composer-card">
            <form className="composer-form" onSubmit={handleSend}>
              <textarea
                className="composer-textarea"
                disabled={isSending}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="问当前工作区里的代码问题。比如：这个项目的鉴权流程在哪一层处理？"
                value={draft}
              />
              <div className="composer-footer">
                <p className="composer-meta">
                  当前只开放只读工作区能力，不会直接改代码或执行命令。
                </p>
                <button className="button" disabled={isSending || draft.trim().length === 0} type="submit">
                  {isSending ? "回答中..." : "发送"}
                </button>
              </div>
            </form>
          </div>
        </section>
      </section>

      {settingsOpen ? (
        <div
          className="modal-backdrop"
          onClick={() => setSettingsOpen(false)}
          role="presentation"
        >
          <section
            className="modal-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="panel-header">
              <div>
                <h3 className="section-title">系统设置</h3>
                <p className="section-subtitle">
                  这里配置当前默认 code agent、模型接入信息和 Qwen 工作区路径。
                </p>
              </div>
              <button
                className="button-ghost"
                onClick={() => setSettingsOpen(false)}
                type="button"
              >
                关闭
              </button>
            </div>

            <div className="stack-lg">
              <section className="section-card">
                <h4 className="section-title">运行参数</h4>
                <p className="section-subtitle">
                  目前实际执行器只有 Qwen，后续可以在同一套界面继续扩展更多 agent。
                </p>
                <form className="settings-form" onSubmit={handleSaveSettings}>
                  <div className="field-row">
                    <label className="field-group">
                      <span className="field-label">当前 Agent</span>
                      <select
                        className="field-select"
                        disabled={isSavingSettings}
                        onChange={(event) =>
                          setSettingsForm((currentState) => ({
                            ...currentState,
                            agentKind: event.target.value as AppSettingsDto["agentKind"],
                          }))}
                        value={settingsForm.agentKind}
                      >
                        {settings.availableAgents.map((agentKind) => (
                          <option key={agentKind} value={agentKind}>
                            {agentKind === "qwen" ? "Qwen" : agentKind}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field-group">
                      <span className="field-label">Model</span>
                      <input
                        className="field-input mono"
                        disabled={isSavingSettings}
                        onChange={(event) =>
                          setSettingsForm((currentState) => ({
                            ...currentState,
                            model: event.target.value,
                          }))}
                        placeholder="glm-5"
                        value={settingsForm.model}
                      />
                    </label>
                  </div>

                  <label className="field-group">
                    <span className="field-label">Base URL</span>
                    <input
                      className="field-input mono"
                      disabled={isSavingSettings}
                      onChange={(event) =>
                        setSettingsForm((currentState) => ({
                          ...currentState,
                          baseUrl: event.target.value,
                        }))}
                      placeholder="https://example.com/v1"
                      value={settingsForm.baseUrl}
                    />
                  </label>

                  <label className="field-group">
                    <span className="field-label">API Key</span>
                    <input
                      className="field-input mono"
                      disabled={isSavingSettings}
                      onChange={(event) =>
                        setSettingsForm((currentState) => ({
                          ...currentState,
                          apiKey: event.target.value,
                          clearApiKey: false,
                        }))}
                      placeholder={settings.apiKeyPreview ?? "输入新 API Key，留空则保持不变"}
                      value={settingsForm.apiKey}
                    />
                    <span className="field-hint">
                      当前保存状态：
                      {" "}
                      {settings.hasApiKey
                        ? `已保存（${settings.apiKeyPreview ?? "已隐藏"}）`
                        : "未保存"}
                    </span>
                  </label>

                  <label className="field-group">
                    <span className="field-label">Qwen 工作区路径</span>
                    <input
                      className="field-input mono"
                      disabled={isSavingSettings}
                      onChange={(event) =>
                        setSettingsForm((currentState) => ({
                          ...currentState,
                          workspacePath: event.target.value,
                        }))}
                      placeholder="/path/to/workspace"
                      value={settingsForm.workspacePath}
                    />
                  </label>

                  <label className="field-group">
                    <span className="field-label">API Key 管理</span>
                    <button
                      className="button-ghost"
                      onClick={() =>
                        setSettingsForm((currentState) => ({
                          ...currentState,
                          apiKey: "",
                          clearApiKey: !currentState.clearApiKey,
                        }))}
                      type="button"
                    >
                      {settingsForm.clearApiKey ? "取消清空 API Key" : "清空已保存 API Key"}
                    </button>
                  </label>

                  <div className="button-row">
                    <button className="button" disabled={isSavingSettings} type="submit">
                      {isSavingSettings ? "保存中..." : "保存设置"}
                    </button>
                  </div>
                </form>
              </section>

              <section className="section-card">
                <h4 className="section-title">登录密码</h4>
                <p className="section-subtitle">
                  修改后当前会话会自动续签，新旧密码不会明文暴露在页面或接口返回里。
                </p>
                <form className="password-form" onSubmit={handleChangePassword}>
                  <div className="field-row">
                    <label className="field-group">
                      <span className="field-label">当前密码</span>
                      <input
                        autoComplete="current-password"
                        className="field-input mono"
                        disabled={isChangingPassword}
                        onChange={(event) =>
                          setPasswordForm((currentState) => ({
                            ...currentState,
                            currentPassword: event.target.value,
                          }))}
                        type="password"
                        value={passwordForm.currentPassword}
                      />
                    </label>
                    <label className="field-group">
                      <span className="field-label">新密码</span>
                      <input
                        autoComplete="new-password"
                        className="field-input mono"
                        disabled={isChangingPassword}
                        onChange={(event) =>
                          setPasswordForm((currentState) => ({
                            ...currentState,
                            newPassword: event.target.value,
                          }))}
                        type="password"
                        value={passwordForm.newPassword}
                      />
                    </label>
                  </div>
                  <div className="button-row">
                    <button className="button-secondary" disabled={isChangingPassword} type="submit">
                      {isChangingPassword ? "更新中..." : "更新密码"}
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

async function requestJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(input, init);

  if (response.status === 401) {
    window.location.assign("/login");
    throw new Error("登录状态已失效。");
  }

  const payload = await response.json().catch(() => null) as T & { error?: string } | null;
  if (!response.ok) {
    throw new Error(payload?.error ?? "请求失败。");
  }

  return payload as T;
}

function parseSseFrame(frame: string): { event: string; data: unknown } | null {
  const lines = frame.split("\n");
  let eventName = "";
  let data = "";

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      data += line.slice(5).trim();
    }
  }

  if (!eventName || !data) {
    return null;
  }

  return {
    event: eventName,
    data: JSON.parse(data),
  };
}

function appendAssistantDelta(
  messages: ChatMessageDto[],
  messageId: string,
  delta: string,
): ChatMessageDto[] {
  return messages.map((message) =>
    message.id === messageId
      ? {
          ...message,
          content: `${message.content}${delta}`,
        }
      : message,
  );
}

function replaceMessage(
  messages: ChatMessageDto[],
  nextMessage: ChatMessageDto,
): ChatMessageDto[] {
  return messages.map((message) =>
    message.id === nextMessage.id ? nextMessage : message,
  );
}

function createOptimisticUserMessage(
  conversationId: string,
  content: string,
): ChatMessageDto {
  const now = Date.now();
  return {
    id: `optimistic-user-${now}`,
    conversationId,
    role: "user",
    content,
    status: "completed",
    errorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
}

function createSettingsFormState(settings: AppSettingsDto): SettingsFormState {
  return {
    agentKind: settings.agentKind,
    baseUrl: settings.baseUrl,
    apiKey: "",
    clearApiKey: false,
    model: settings.model,
    workspacePath: settings.workspacePath,
  };
}

function formatTime(value: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

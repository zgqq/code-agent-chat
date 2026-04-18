"use client";

import { useState } from "react";

export function LoginForm() {
  const [password, setPassword] = useState("areyouok");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          password,
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error ?? "登录失败。");
      }

      window.location.assign("/");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "登录失败。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <span className="eyebrow">Code Agent Chat</span>
        <h1 className="title">代码工作区问答面板</h1>
        <p className="subtitle">
          当前产品名保持通用化，便于后续接入更多 code agent。
          <br />
          默认密码是 <span className="mono">areyouok</span>，登录后可修改。
        </p>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field-group">
            <span className="field-label">访问密码</span>
            <input
              autoComplete="current-password"
              className="field-input mono"
              disabled={isSubmitting}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              value={password}
            />
          </label>
          {errorMessage ? <p className="message-inline error">{errorMessage}</p> : null}
          <button className="button" disabled={isSubmitting} type="submit">
            {isSubmitting ? "登录中..." : "进入工作台"}
          </button>
        </form>
      </section>
    </main>
  );
}

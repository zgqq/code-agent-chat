# Code Agent Chat

一个面向本地代码工作区的 Web 问答面板。

当前版本只接入 `Qwen Code`，但项目命名、数据结构和设置页都按“后续支持更多 code agent”保留了扩展位。

## 当前能力

- Web 登录，默认密码 `areyouok`
- SQLite 持久化设置、会话和消息历史
- 可配置 `Base URL`、`API Key`、`Model`
- 可配置 Qwen 工作区路径
- 聊天历史侧栏
- 类 ChatGPT 的流式回复
- 提问前敏感词拦截
- 输出中的常见密钥/令牌/私钥模式脱敏

## 技术栈

- Next.js 16
- React 19
- TypeScript
- SQLite3 via `better-sqlite3`
- Drizzle ORM
- Vitest

## 启动

先准备环境变量：

```bash
cp .env.example .env.local
```

至少设置：

```bash
SESSION_SECRET=replace-this-with-a-long-random-string
```

然后安装并启动：

```bash
npm install
npm run dev
```

后台启动生产服务：

```bash
npm run start:bg
```

后台脚本会：

- 先执行一次生产构建
- 在后台启动 `next start`
- 写入 PID 文件到 `.runtime/code-agent-chat.pid`
- 写入日志到 `.runtime/code-agent-chat.log`

默认监听：

```text
http://0.0.0.0:3000
```

## 默认行为

- 默认登录密码：`areyouok`
- 默认数据库路径：`./data/app.db`
- 默认工作区路径：项目父目录
- 当前唯一可选 agent：`Qwen`
- 默认会监听 `0.0.0.0`
- 后台启动日志目录：`./.runtime`

## Qwen 运行方式

后端通过本机 `qwen` CLI 调用问答能力，要求系统里已经能直接执行：

```bash
qwen --help
```

当前封装会：

- 使用 `--approval-mode plan`
- 使用 `--output-format stream-json`
- 关闭 `--chat-recording`
- 仅允许只读项目分析相关工具
- 禁用 web/MCP/记忆/代理类工具

## 安全边界

- 页面和接口不会回显完整 API Key
- 登录密码以哈希形式保存在 SQLite
- 按你的需求，模型 API Key 明文保存在 SQLite
- 服务默认监听 `0.0.0.0`，意味着同网段设备可以访问它；如果不是内网受控环境，不建议直接裸跑
- 这不是绝对防泄露系统，只是做了显式拦截和脱敏
- 如果工作区本身包含普通文本密钥，模型理论上仍可能读到，需要你自己控制工作区内容

## 验证

本地已验证：

- `npm run test:run`
- `npm run typecheck`
- `npm run lint`
- `SESSION_SECRET=test-session-secret npm run build`

以及最小运行验收：

- 未登录访问 `/` 会重定向到 `/login`
- `POST /api/auth/login` 可用默认密码登录
- 登录后主页可以正常返回 HTML

## 后续扩展

后续如果要接更多 code agent，现有结构可以直接扩：

- `lib/agents/types.ts`
- `lib/agents/runtime.ts`
- `lib/settings/store.ts`
- 设置页 agent 选择器

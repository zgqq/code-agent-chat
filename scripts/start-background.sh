#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${RUNTIME_DIR:-$ROOT_DIR/.runtime}"
PID_FILE="${PID_FILE:-$RUNTIME_DIR/code-agent-chat.pid}"
LOG_FILE="${LOG_FILE:-$RUNTIME_DIR/code-agent-chat.log}"
HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-3000}"

mkdir -p "$RUNTIME_DIR"

if [[ -f "$PID_FILE" ]]; then
  EXISTING_PID="$(cat "$PID_FILE")"
  if [[ -n "$EXISTING_PID" ]] && kill -0 "$EXISTING_PID" 2>/dev/null; then
    echo "code-agent-chat is already running."
    echo "pid: $EXISTING_PID"
    echo "log: $LOG_FILE"
    exit 0
  fi

  rm -f "$PID_FILE"
fi

cd "$ROOT_DIR"

echo "Building production bundle..."
npm run build

echo "Starting code-agent-chat in background..."
APP_PID="$(
  ROOT_DIR="$ROOT_DIR" LOG_FILE="$LOG_FILE" HOST="$HOST" PORT="$PORT" node <<'NODE'
const path = require("node:path");
const { openSync } = require("node:fs");
const { spawn } = require("node:child_process");

const rootDir = process.env.ROOT_DIR;
const logFile = process.env.LOG_FILE;
const host = process.env.HOST;
const port = process.env.PORT;

const nextCliPath = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");
const logFd = openSync(logFile, "a");
const child = spawn(process.execPath, [nextCliPath, "start", "--hostname", host, "--port", port], {
  cwd: rootDir,
  detached: true,
  stdio: ["ignore", logFd, logFd],
  env: process.env,
});

child.unref();
process.stdout.write(String(child.pid));
NODE
)"
echo "$APP_PID" >"$PID_FILE"

sleep 2

if kill -0 "$APP_PID" 2>/dev/null; then
  echo "code-agent-chat started."
  echo "pid: $APP_PID"
  echo "host: $HOST"
  echo "port: $PORT"
  echo "pid file: $PID_FILE"
  echo "log: $LOG_FILE"
  exit 0
fi

rm -f "$PID_FILE"
echo "Background start failed. Recent log:"
tail -n 40 "$LOG_FILE" || true
exit 1

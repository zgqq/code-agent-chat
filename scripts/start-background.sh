#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="${RUNTIME_DIR:-$ROOT_DIR/.runtime}"
PID_FILE="${PID_FILE:-$RUNTIME_DIR/code-agent-chat.pid}"
LOG_FILE="${LOG_FILE:-$RUNTIME_DIR/code-agent-chat.log}"
HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-3000}"
STARTUP_TIMEOUT="${STARTUP_TIMEOUT:-30}"
STOP_TIMEOUT="${STOP_TIMEOUT:-10}"
LOG_MAX_BYTES="${LOG_MAX_BYTES:-10485760}"

mkdir -p "$RUNTIME_DIR"

read_pid() {
  [[ -f "$PID_FILE" ]] || return 1
  local p
  p="$(cat "$PID_FILE" 2>/dev/null || true)"
  [[ -n "$p" ]] || return 1
  printf '%s' "$p"
}

# Alive + cmdline contains "next" → avoids acting on a reused PID.
is_our_process() {
  local pid="$1"
  kill -0 "$pid" 2>/dev/null || return 1
  if [[ -r "/proc/$pid/cmdline" ]]; then
    tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q "next" || return 1
  fi
  return 0
}

tcp_ready() {
  (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null || return 1
  exec 3<&- 3>&-
  return 0
}

check_port_free() {
  tcp_ready && return 1 || return 0
}

wait_http_ready() {
  local pid="$1"
  local deadline=$((SECONDS + STARTUP_TIMEOUT))
  while (( SECONDS < deadline )); do
    if ! kill -0 "$pid" 2>/dev/null; then
      return 1
    fi
    if tcp_ready; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

rotate_log() {
  [[ -f "$LOG_FILE" ]] || return 0
  local size
  size="$(stat -c%s "$LOG_FILE" 2>/dev/null || stat -f%z "$LOG_FILE" 2>/dev/null || echo 0)"
  if [[ "$size" -gt "$LOG_MAX_BYTES" ]]; then
    mv -f "$LOG_FILE" "$LOG_FILE.1"
  fi
}

status_server() {
  local pid
  if ! pid="$(read_pid)"; then
    echo "stopped."
    return 1
  fi
  if is_our_process "$pid"; then
    echo "running (pid $pid, port $PORT)."
    return 0
  fi
  echo "stale pid file ($pid)."
  return 1
}

stop_server() {
  local pid
  if ! pid="$(read_pid)"; then
    echo "not running (no pid file)."
    return 0
  fi
  if ! is_our_process "$pid"; then
    echo "not running (stale pid $pid)."
    rm -f "$PID_FILE"
    return 0
  fi

  echo "stopping pid $pid..."
  kill "$pid" 2>/dev/null || true

  local deadline=$((SECONDS + STOP_TIMEOUT))
  while (( SECONDS < deadline )); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done

  if kill -0 "$pid" 2>/dev/null; then
    echo "force killing pid $pid..."
    kill -9 "$pid" 2>/dev/null || true
    sleep 0.5
  fi

  rm -f "$PID_FILE"
  echo "stopped."
}

start_server() {
  local existing_pid
  if existing_pid="$(read_pid)" && is_our_process "$existing_pid"; then
    echo "already running (pid $existing_pid)."
    return 0
  fi
  rm -f "$PID_FILE"

  if ! check_port_free; then
    echo "port $PORT is already in use by another process." >&2
    return 1
  fi

  rotate_log

  cd "$ROOT_DIR"
  echo "Building production bundle..."
  npm run build

  echo "Starting code-agent-chat in background..."
  local app_pid
  app_pid="$(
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
  echo "$app_pid" >"$PID_FILE"

  if wait_http_ready "$app_pid"; then
    echo "code-agent-chat started."
    echo "pid: $app_pid"
    echo "host: $HOST"
    echo "port: $PORT"
    echo "pid file: $PID_FILE"
    echo "log: $LOG_FILE"
    return 0
  fi

  echo "Background start failed (not ready within ${STARTUP_TIMEOUT}s). Recent log:" >&2
  tail -n 40 "$LOG_FILE" 2>/dev/null || true
  if kill -0 "$app_pid" 2>/dev/null; then
    kill "$app_pid" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
  return 1
}

cmd="${1:-start}"
case "$cmd" in
  start) start_server ;;
  stop) stop_server ;;
  restart) stop_server; start_server ;;
  status) status_server ;;
  *)
    echo "usage: $(basename "$0") {start|stop|restart|status}" >&2
    exit 2
    ;;
esac

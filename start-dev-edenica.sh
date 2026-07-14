#!/bin/bash

SESSION_NAME="edenica"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if tmux has-session -t "$SESSION_NAME" 2>/dev/null; then
    echo "Session '$SESSION_NAME' already exists. Attaching..."
    tmux attach -t "$SESSION_NAME"
    exit 0
fi

tmux new-session -d -s "$SESSION_NAME" -n "server" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:0" "npm run dev" C-m

tmux new-window -t "$SESSION_NAME" -n "vi" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:1" "vi" C-m

tmux new-window -t "$SESSION_NAME" -n "ai" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:2" "codex" C-m

tmux new-window -t "$SESSION_NAME" -n "ngrok" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:3" "npx ngrok http --scheme=https 5173" C-m

tmux attach -t "$SESSION_NAME"

#!/bin/bash

# Define paths
SESSION_NAME="flower"
ROOT_DIR="$HOME/flowercraft"

# Check if the tmux session already exists
if tmux has-session -t "$SESSION_NAME" 2>/dev/null; then
    echo "Session '$SESSION_NAME' already exists. Attaching..."
    tmux attach -t "$SESSION_NAME"
    exit 0
fi

# Start a new tmux session with named window
tmux new-session -d -s "$SESSION_NAME" -n "server" -c "$ROOT_DIR"

# Start server in the first window
tmux send-keys -t "$SESSION_NAME:0" "npm run dev" C-m

# Create a window for nvim
tmux new-window -t "$SESSION_NAME" -n "vi" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:1" "vi" C-m
#
# Create a window for copilot
tmux new-window -t "$SESSION_NAME" -n "ai" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:2" "copilot --allow-all-tools" C-m

# Start new ngrok https tunnel for vite port
tmux new-window -t "$SESSION_NAME" -n "ngrok" -c "$ROOT_DIR"
tmux send-keys -t "$SESSION_NAME:3" "npx ngrok http --scheme=https 5173" C-m

# Attach to the tmux session
tmux attach -t "$SESSION_NAME"

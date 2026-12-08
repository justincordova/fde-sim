#!/bin/sh
# Starts as root, works out the runtime uid:gid, fixes CLI home ownership, then drops privileges.
set -eu

mkdir -p "$FDE_SIM_DATA_DIR"
set -- $(node --disable-warning=ExperimentalWarning /opt/fde-sim/detect-uid.ts)
RUNTIME_UID=$1
RUNTIME_GID=$2
UID_SOURCE=$3

mkdir -p /run/fde-sim
cat > /run/fde-sim/runtime.env <<EOF
FDE_SIM_RUNTIME_UID=$RUNTIME_UID
FDE_SIM_RUNTIME_GID=$RUNTIME_GID
FDE_SIM_UID_SOURCE=$UID_SOURCE
EOF

mkdir -p "$HOME" "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"
chown "$RUNTIME_UID:$RUNTIME_GID" "$HOME"
chown -R "$RUNTIME_UID:$RUNTIME_GID" "$CLAUDE_CONFIG_DIR" "$CODEX_HOME"

export FDE_SIM_RUNTIME_UID="$RUNTIME_UID" FDE_SIM_RUNTIME_GID="$RUNTIME_GID" FDE_SIM_UID_SOURCE="$UID_SOURCE"
exec setpriv --reuid="$RUNTIME_UID" --regid="$RUNTIME_GID" --clear-groups node server.js

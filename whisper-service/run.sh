#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Dynamically add NVIDIA cuBLAS / cuDNN library paths if installed in venv.
for lib_dir in "$SCRIPT_DIR"/venv/lib/python*/site-packages/nvidia/*/lib; do
  if [ -d "$lib_dir" ]; then
    export LD_LIBRARY_PATH="$lib_dir:${LD_LIBRARY_PATH:-}"
  fi
done

cd "$SCRIPT_DIR"
exec "$SCRIPT_DIR/venv/bin/uvicorn" main:app --host 127.0.0.1 --port 8001

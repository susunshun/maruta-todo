#!/bin/sh
set -eu
script_dir="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
exec env ELECTRON_RUN_AS_NODE=1 "$script_dir/../../../MacOS/Maruta" "$script_dir/maruta-mcp.cjs" --packaged

#!/usr/bin/env bash
# Registered light-mode guard and its isolated regression contract.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
node "$ROOT_DIR/scripts/test/light-mode-config.test.mjs"
exec bash "$ROOT_DIR/scripts/check-light-mode-config-core.sh"

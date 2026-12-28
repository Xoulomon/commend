#!/usr/bin/env bash
# Everything CI runs, for use before a push. The app and the contract are checked side by side.
set -euo pipefail
cd "$(dirname "$0")/.."
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"

contract() {
  cd contracts/tipjar
  cargo fmt --check
  cargo clippy --all-targets -- -D warnings
  cargo test
  stellar contract build
  # The demo deploys the committed file, so it must be this code.
  cmp target/wasm32v1-none/release/tipjar.wasm tipjar.wasm
}

log=$(mktemp)
trap 'rm -f "$log"' EXIT
(set -e; contract) >"$log" 2>&1 &
contract_job=$!

failed=0
pnpm install --frozen-lockfile && pnpm check && pnpm test && pnpm build || failed=1
wait "$contract_job" || failed=1
cat "$log"
exit "$failed"

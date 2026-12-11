#!/bin/sh
set -eu

run_dir=$1
cd "$(dirname "$0")/../.."
export CARDANO_NETWORK=yaci CARDANO_PROVIDER=yaci NEXT_TELEMETRY_DISABLED=1
export NEXUM_APP_ORIGIN=http://localhost:3000 NEXUM_BROWSER_ORIGIN=http://localhost:3000
export NEXUM_EMBED_ORIGINS=http://localhost:4174,http://127.0.0.1:4174
export NEXUM_DATA_DIR="$run_dir/application"
export NEXUM_LIVE_FIXTURE="$run_dir/live-fixture.json"
app="" widget=""
mkdir -p frontend/.nexum
evidence_log="frontend/.nexum/yaci-verification.log"
: >"$evidence_log"

record() {
  printf '%s\n' "$1" >>"$evidence_log"
}

cleanup() {
  result=$?
  trap - EXIT INT TERM
  for pid in $app $widget; do kill -TERM "-$pid" 2>/dev/null || true; done
  for pid in $app $widget; do wait "$pid" 2>/dev/null || true; done
  record "Application verification exit code $result" || true
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_app() {
  (
    cd frontend
    exec setsid node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000
  ) >>"$run_dir/application.log" 2>&1 &
  app=$!
}

start_app
setsid python3 -m http.server 4174 --bind 127.0.0.1 --directory examples/widget-host >"$run_dir/widget.log" 2>&1 &
widget=$!

wait_ready() {
node --input-type=module - <<'JS'
import { setTimeout as wait } from "node:timers/promises";
const end = Date.now() + 60_000;
while (Date.now() < end) {
  try {
    const [response, ready, widget] = await Promise.all([
      fetch("http://localhost:3000/api/health", { signal: AbortSignal.timeout(2500) }),
      fetch("http://localhost:3000/api/ready", { signal: AbortSignal.timeout(2500) }),
      fetch("http://localhost:4174/", { signal: AbortSignal.timeout(2500) }),
    ]);
    const [health, chain] = await Promise.all([response.json(), ready.json()]);
    if (response.ok && ready.ok && widget.ok && health.network === "yaci" && health.providerConfigured &&
        chain.network === "yaci" && Number.isSafeInteger(chain.observedAt)) process.exit(0);
  } catch {}
  await wait(1000);
}
throw new Error("The production application, Yaci read, or widget host did not become ready");
JS
}

wait_ready
record "Production application, Yaci provider read, and external widget host ready"
NEXUM_VESTING_EVIDENCE="$PWD/frontend/.nexum/yaci-vesting-evidence.json" npm --prefix frontend run test:yaci -- --long-vesting
record "Production Portfolio followed 17 indexed partial vesting claims"
kill -TERM "-$app"
wait "$app" 2>/dev/null || true
app=""
start_app
wait_ready
npm --prefix frontend run test:yaci
record "Yaci application transaction fixture passed"
kill -TERM "-$app"
wait "$app" 2>/dev/null || true
app=""
start_app
wait_ready
npm --prefix frontend run test:yaci -- --after-restart
record "Production restart preserved buyer outcomes and public fixture"
cp "$NEXUM_LIVE_FIXTURE" frontend/.nexum/yaci-evidence.json
npm --prefix frontend run test:browser
record "Browser journeys passed, including the local Yaci wallet bridge"
kill -TERM "-$app"
wait "$app" 2>/dev/null || true
app=""
NEXUM_CRASH_EVIDENCE="$PWD/frontend/.nexum/yaci-crash-evidence.json" npm --prefix frontend run test:yaci -- --crash-restart
record "Production application recovered a provider-accepted transaction after SIGKILL"

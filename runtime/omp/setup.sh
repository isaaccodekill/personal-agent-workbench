#!/bin/sh
set -eu
workbench_root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
omp_source="$workbench_root/.runtime/omp-source"
omp_revision=9058ab9d229663e229e2867824ba6df6f21e9e59
omp_bun=${OMP_BUN:-"$workbench_root/.runtime/bun"}
if [ ! -x "$omp_bun" ]; then omp_bun=bun; fi
"$omp_bun" -e 'const [a,b,c]=Bun.version.split(".").map(Number); if(a<1 || (a===1 && (b<4 || (b===4 && c<4)))) throw new Error("Bun 1.4.4 or newer is required")'
mkdir -p "$workbench_root/.runtime"
if [ ! -d "$omp_source" ]; then
  git clone --depth 1 --branch v18.18.6 https://github.com/can1357/oh-my-pi.git "$omp_source"
fi
[ "$(git -C "$omp_source" rev-parse HEAD)" = "$omp_revision" ] || { echo 'OMP checkout does not match the pinned revision.' >&2; exit 1; }
if git -C "$omp_source" apply --reverse --check "$workbench_root/runtime/omp/desktop.patch" 2>/dev/null; then
  :
else
  git -C "$omp_source" apply --check "$workbench_root/runtime/omp/desktop.patch"
  git -C "$omp_source" apply "$workbench_root/runtime/omp/desktop.patch"
fi
cd "$omp_source"
"$omp_bun" install --frozen-lockfile --ignore-scripts
"$omp_bun" scripts/bazel-natives.ts host
"$omp_bun" packages/coding-agent/src/cli.ts --version

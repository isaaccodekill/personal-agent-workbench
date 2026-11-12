#!/bin/sh
set -eu
workbench_root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
omp_source=${OMP_WORKBENCH_SOURCE:-"$workbench_root/.runtime/omp-source"}
omp_bun=${OMP_BUN:-"$workbench_root/.runtime/bun"}
if [ ! -x "$omp_bun" ]; then omp_bun=bun; fi
if [ ! -f "$omp_source/packages/coding-agent/src/cli.ts" ]; then
  echo 'Patched OMP is not built. Run runtime/omp/setup.sh first.' >&2
  exit 1
fi
exec "$omp_bun" "$omp_source/packages/coding-agent/src/cli.ts" "$@"

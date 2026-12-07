#!/usr/bin/env bash
# Fork checks for VLSI Studio: upstream's own suites plus the fork's open-PDK deck test.
# The open-PDK test is run here rather than from package.json, so package.json stays
# identical to upstream and upstream merges do not conflict on it.
set -euo pipefail
cd "$(dirname "$0")/../../labs/vlsi-studio"
npm ci --no-audit --no-fund
npm run verify:all
npx esbuild tests/openPdkDecks.test.ts --bundle --platform=node --format=esm --jsx=automatic \
    --outfile=node_modules/.cache/openPdkDecks.test.mjs
node node_modules/.cache/openPdkDecks.test.mjs
npx tsc --noEmit
npx vite build

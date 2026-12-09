#!/usr/bin/env bash
set -euo pipefail

# 沙箱本地编译发布脚本
# ---------------------------------------------------------------------------
# 服务器零编译：编译 / 打包 / 校验全部在云电脑（WorkBuddy 沙箱）完成，
# 服务器只接收产物、起服务，不跑 npm / pnpm / mvn。
#
# 编译链路与 CI (.github/workflows/ci-cd.yml) 完全一致，复用同一批脚本，
# 只是把 runner 换成沙箱。产物结构、RELEASE-METADATA、deployment-plan、
# release-check 与 CI 产物等价，服务器发布脚本无需任何改动。
#
# 用法：
#   BASE_SHA=<服务器当前运行 commit> bash scripts/sandbox-build.sh
#
# BASE_SHA 必须是服务器 /opt/amazon-ad-bulk-current/RELEASE.json 里的 commit：
# server-artifact-release.sh 会强校验 plan.baseSha == 服务器 running commit，
# 且 plan.requiresDeploy == true，否则 fail-closed 拒绝切换。
# 因此编译前必须先 commit 本地改动（HEAD 前进），BASE_SHA 仍指向服务器旧版本。

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# 沙箱 Node 22（与 CI node-version: 22 一致）
export PATH="/root/.nvm/versions/node/v22.22.3/bin:$PATH"

BASE_SHA="${BASE_SHA:-}"
if [ -z "$BASE_SHA" ]; then
  echo "BASE_SHA is required (服务器当前运行 commit)." >&2
  exit 1
fi

# deployment-plan.mjs 要求工作区干净，先 commit 再编译
if [ -n "$(git status --porcelain)" ]; then
  echo "Working tree must be clean before sandbox build. Commit first." >&2
  git status --short >&2
  exit 1
fi

SOURCE_COMMIT="$(git rev-parse HEAD)"
SOURCE_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "== sandbox build: branch=$SOURCE_BRANCH commit=$SOURCE_COMMIT base=$BASE_SHA =="

echo "[1/6] prisma generate (sandbox)"
npm run db:generate
echo "[2/6] unit tests (sandbox)"
npm run test
echo "[3/6] lint (sandbox)"
npm run lint
echo "[4/6] build (sandbox) -> .next-build"
npm run build
echo "[5/6] deployment plan (base=$BASE_SHA)"
BASE_SHA="$BASE_SHA" node scripts/deployment-plan.mjs >/dev/null
echo "[6/6] package artifact + release-check (sandbox)"
SOURCE_COMMIT="$SOURCE_COMMIT" SOURCE_BRANCH="$SOURCE_BRANCH" \
  RELEASE_LINT_STATUS=passed RELEASE_TEST_STATUS=passed RELEASE_BUILD_STATUS=passed \
  bash scripts/package-ci-artifact.sh
SOURCE_COMMIT="$SOURCE_COMMIT" bash scripts/release-check.sh dist/amazon-ad-bulk-operation-release.tar.gz

echo "== sandbox build done =="
ls -la dist/
python3.11 -c "import json;d=json.load(open('dist/release-check.json'));print('status:',d['status']);print('commit:',d['commit']);print('artifactSha256:',d['artifactSha256'])"

#!/usr/bin/env bash
set -euo pipefail

# 沙箱部署编排脚本（新部署方式）
# ---------------------------------------------------------------------------
# 流程（全部在云电脑 / WorkBuddy 沙箱执行）：
#   1. git fetch + 合并远端（保留双方修改，不 rebase / 不 reset / 不新建分支）
#   2. commit 本地改动 + push main（TLS 不稳，带重试）
#   3. 沙箱本地编译 + 打包 + 校验（scripts/sandbox-build.sh，服务器零编译）
#   4. 直传产物到服务器 + 原子切换（server-artifact-release.sh，带 SHA256 校验
#      与失败回滚）
#
# 用法：
#   SERVER_PASSWORD='<pwd>' bash scripts/sandbox-deploy.sh "<commit message>"
#
# 服务器凭据只从环境变量读取，绝不写入仓库。HOST/USER 可用环境变量覆盖。

COMMIT_MESSAGE="${1:-}"
SERVER_PASSWORD="${SERVER_PASSWORD:-}"
SERVER_HOST="${SERVER_HOST:-159.75.203.221}"
SERVER_USER="${SERVER_USER:-ubuntu}"

if [ -z "$COMMIT_MESSAGE" ]; then
  echo "usage: SERVER_PASSWORD=<pwd> $0 <commit-message>" >&2
  exit 1
fi
if [ -z "$SERVER_PASSWORD" ]; then
  echo "SERVER_PASSWORD is required (never store it in the repo)." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
export PATH="/root/.nvm/versions/node/v22.22.3/bin:$PATH"
export SERVER_PASSWORD SERVER_HOST SERVER_USER

echo "===== [1/5] fetch + merge origin/main (保留双方修改) ====="
fetch_ok="false"
for i in 1 2 3 4 5; do
  echo "--- fetch attempt $i ---"
  if timeout 90 git -c http.version=HTTP/1.1 fetch origin main 2>&1 | tail -4; then
    fetch_ok="true"
    break
  fi
  sleep 3
done
if [ "$fetch_ok" != "true" ]; then
  echo "fetch failed after retries" >&2
  exit 1
fi
git merge --no-edit origin/main

echo "===== [2/5] commit + push main ====="
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "$COMMIT_MESSAGE"
fi
push_ok="false"
for i in 1 2 3 4 5; do
  echo "--- push attempt $i ---"
  if timeout 240 git -c http.version=HTTP/1.1 -c http.postBuffer=104857600 push origin main 2>&1 | tail -6; then
    push_ok="true"
    break
  fi
  sleep 3
done
if [ "$push_ok" != "true" ]; then
  echo "push failed after retries" >&2
  exit 1
fi

SOURCE_COMMIT="$(git rev-parse HEAD)"
echo "部署 commit: $SOURCE_COMMIT"

echo "===== [3/5] 读取服务器当前运行 commit 作为 BASE_SHA ====="
BASE_SHA="$(python3.11 - <<'PY'
import os, paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect(os.environ['SERVER_HOST'], username=os.environ['SERVER_USER'],
          password=os.environ['SERVER_PASSWORD'], timeout=30)
i, o, e = c.exec_command(
    "node -e 'const fs=require(\"fs\");const j=JSON.parse(fs.readFileSync(\"/opt/amazon-ad-bulk-current/RELEASE.json\",\"utf8\"));process.stdout.write(j.commit||\"\")'",
    timeout=30)
print(o.read().decode().strip())
c.close()
PY
)"
if [ -z "$BASE_SHA" ]; then
  echo "failed to read BASE_SHA from server" >&2
  exit 1
fi
echo "BASE_SHA (服务器当前运行): $BASE_SHA"

echo "===== [4/5] 沙箱本地编译 + 打包 + 校验 ====="
BASE_SHA="$BASE_SHA" bash scripts/sandbox-build.sh

echo "===== [5/5] 直传服务器 + 原子切换 ====="
ART="dist/amazon-ad-bulk-operation-release.tar.gz"
ART_SHA="$(sha256sum "$ART" | awk '{print $1}')"
python3.11 - "$SOURCE_COMMIT" "$ART_SHA" "$ART" <<'PY'
import os, sys, paramiko
source_commit, art_sha, art = sys.argv[1], sys.argv[2], sys.argv[3]
host, user, pwd = os.environ['SERVER_HOST'], os.environ['SERVER_USER'], os.environ['SERVER_PASSWORD']
remote_art = f"/tmp/sandbox-release-{source_commit[:12]}.tar.gz"
remote_script = f"/tmp/sandbox-release-script-{source_commit[:12]}.sh"
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect(host, username=user, password=pwd, timeout=30)
sftp = c.open_sftp()
print("uploading artifact...")
sftp.put(art, remote_art)
print("uploading release script...")
sftp.put("scripts/server-artifact-release.sh", remote_script)
c.exec_command(f"chmod +x {remote_script}", timeout=30)[1].read()
cmd = (f"cd /opt/amazon-ad-bulk-operation && sudo -n env "
       f"SOURCE_BRANCH=main SOURCE_COMMIT={source_commit} "
       f"EXPECTED_ARTIFACT_SHA256={art_sha} "
       f"INSTALL_DEPS_ON_SERVER=false RUN_BOOTSTRAP_SEED=false INITIAL_DEPLOYMENT=false "
       f"bash {remote_script} {remote_art}")
print("running atomic release on server...")
i, o, e = c.exec_command(cmd, timeout=420)
out = o.read().decode('utf-8', 'replace')
err = e.read().decode('utf-8', 'replace')
print("=== RELEASE STDOUT (tail) ===")
print("\n".join(out.splitlines()[-45:]))
print("=== RELEASE STDERR (tail) ===")
print("\n".join(err.splitlines()[-15:]))
c.close()
PY

echo "===== 部署完成: $SOURCE_COMMIT ====="

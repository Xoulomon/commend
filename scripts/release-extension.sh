#!/usr/bin/env bash
# Builds the extension's release files in apps/extension/.output: a zip for Chrome, one for Firefox,
# SHA256SUMS and the release notes.
#
#   EXTENSION_APP_URL=https://… TEST_PULL_URL=https://github.com/… scripts/release-extension.sh
set -euo pipefail
cd "$(dirname "$0")/../apps/extension"

case "${EXTENSION_APP_URL:-}" in
  https://localhost* | https://127.* | https://*.local | https://*.ngrok*)
    echo "EXTENSION_APP_URL is a local or temporary address: $EXTENSION_APP_URL" >&2; exit 1 ;;
  https://*.*) ;;
  *) echo "Set EXTENSION_APP_URL to the https address of the live site" >&2; exit 1 ;;
esac
case "${TEST_PULL_URL:-}" in
  https://github.com/*/pull/*) ;;
  *) echo "Set TEST_PULL_URL to the sample pull request" >&2; exit 1 ;;
esac

version=$(node -p "require('../../packages/core/extension.ts').EXTENSION_VERSION")
if [ "${GITHUB_REF_TYPE:-}" = tag ] && [ "$GITHUB_REF_NAME" != "extension-v$version" ]; then
  echo "The tag is $GITHUB_REF_NAME but the extension is version $version" >&2; exit 1
fi

rm -rf .output
pnpm exec wxt zip
pnpm exec wxt zip --browser firefox --mv3
cd .output
# The files must say where they send tips, and ask for nothing else.
for browser in chrome firefox; do
  unzip -p "commend-extension-$version-$browser.zip" manifest.json |
    node -e '
      const manifest = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const wanted = ["storage", "https://github.com/*", new URL(process.env.EXTENSION_APP_URL).origin + "/*"];
      const asked = [...manifest.permissions, ...manifest.host_permissions];
      if (asked.join() !== wanted.join()) throw new Error("Unexpected permissions: " + asked);
      console.log(process.argv[1], asked.join(" "));
    ' "$browser"
done
sha256sum commend-extension-*.zip | tee SHA256SUMS
sed -e "s#APP_URL#${EXTENSION_APP_URL%/}#g" -e "s#TEST_PULL_URL#$TEST_PULL_URL#g" ../RELEASE.md >notes.md

#!/usr/bin/env bash
set -euo pipefail

: "${NETLIFY_AUTH_TOKEN:?Configure NETLIFY_AUTH_TOKEN nos segredos do Actions.}"
: "${NETLIFY_SITE_ID:?Configure NETLIFY_SITE_ID nas variáveis do Actions.}"

api=https://api.netlify.com/api/v1
auth=(-H "Authorization: Bearer $NETLIFY_AUTH_TOKEN")
site=$(curl -fsS "${auth[@]}" "$api/sites/$NETLIFY_SITE_ID")
account=$(jq -er '.account_id' <<<"$site")
url=$(jq -er '.ssl_url | select(startswith("https://"))' <<<"$site")
plan=$(curl -fsS "${auth[@]}" "$api/accounts/$account")
if ! jq -e '[.type_name, .type] | any(.[]; type == "string" and test("(^|[^a-z])free([^a-z]|$)"; "i"))' <<<"$plan" >/dev/null; then
  echo "::error::O Netlify não confirmou o plano Free do time proprietário."
  exit 1
fi

archive="$RUNNER_TEMP/tua-site.zip"
(cd dist && zip -qr "$archive" .)
deploy=$(curl -fsS "${auth[@]}" -H 'Content-Type: application/zip' \
  --data-binary "@$archive" "$api/sites/$NETLIFY_SITE_ID/deploys?production=true&branch=main&title=$GITHUB_SHA")
deploy_id=$(jq -er '.id' <<<"$deploy")
for attempt in {1..45}; do
  state=$(curl -fsS --retry 2 "${auth[@]}" "$api/deploys/$deploy_id" | jq -er '.state')
  case "$state" in
    error|rejected) echo "::error::O Netlify recusou a publicação ($state)."; exit 1 ;;
    ready)
      if [[ "$(curl -fsS "$url/revision.txt?sha=$GITHUB_SHA" || true)" == "$GITHUB_SHA" ]]; then
        for path in / /plataforma /primeiro-acesso; do
          curl -fsS "$url$path" | grep -F '<title>Plataforma Tua</title>' >/dev/null
        done
        echo "Produção verificada em [Plataforma TUA]($url) no commit \`$GITHUB_SHA\`." >> "$GITHUB_STEP_SUMMARY"
        exit 0
      fi ;;
  esac
  sleep 4
done
echo "::error::A revisão da main ainda não está disponível no endereço público."
exit 1

echo "Writing Jasper Config"

echo "$JASPER_VERSION"
echo "$TIMESTAMP"

echo "$JASPER_VERSION"
if [[ $JASPER_VERSION = master || $JASPER_VERSION = latest ]]; then
    JASPER_VERSION=
fi
echo "$JASPER_VERSION"

config="
{
  \"title\": \"$JASPER_TITLE\",
  \"version\": \"${JASPER_VERSION:-Build: $(cat /build-timestamp)}\",
  \"api\": \"${JASPER_API-.}\",
  \"logout\": \"$JASPER_LOGOUT\",
  \"login\": \"$JASPER_LOGIN\",
  \"signup\": \"$JASPER_SIGNUP\",
  \"scim\": ${JASPER_SCIM-false},
  \"websockets\": ${JASPER_WEBSOCKETS-true},
  \"support\": \"${JASPER_SUPPORT-"+support"}\",
  \"allowedSchemes\": ${JASPER_ALLOWED_SCHEMES-[\"http:\", \"https:\", \"ftp:\", \"tel:\", \"mailto:\", \"magnet:\"]},
  \"modSeals\": ${JASPER_MOD_SEALS-[\"seal\", \"+seal\", \"seal\", \"_moderated\"]},
  \"editorSeals\": ${JASPER_EDITOR_SEALS-[\"plugin/qc\"]},
  \"maxPlugins\": ${JASPER_MAX_PLUGINS-0},
  \"maxTemplates\": ${JASPER_MAX_TEMPLATES-0},
  \"maxOrigins\": ${JASPER_MAX_ORIGINS-0},
  \"maxEmbedNesting\": ${JASPER_MAX_EMBED-0},
  \"fetchBatch\": ${JASPER_FETCH_BATCH-0},
  \"token\": \"${JASPER_TOKEN}\",
  \"prefetch\": ${JASPER_PREFETCH:-false},
  \"pwa\": ${JASPER_PWA:-false},
  \"installDefaults\": ${JASPER_INSTALL_DEFAULTS:-true}
}
"
echo "$config"
echo "$config" > /usr/share/nginx/html/assets/config.json
echo "Wrote to /usr/share/nginx/html/assets/config.json"

# Preload whoami in index.html unless the client will send an Authorization header
api="${JASPER_API-.}"
if [ -n "$api" ] && [ -z "$JASPER_TOKEN" ]; then
  whoami=$(printf '%s' "$api/api/v1/user/whoami" | sed -e 's/&/\&amp;/g' -e 's/"/\&quot;/g' -e 's/[\\|&]/\\&/g')
  sed -i "s|<meta name=\"jasper-whoami\"[^>]*>|<meta name=\"jasper-whoami\" content=\"$whoami\">|" /usr/share/nginx/html/index.html
  echo "Preloading $api/api/v1/user/whoami"
fi

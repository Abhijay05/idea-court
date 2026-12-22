#!/bin/zsh
# Copies GEMINI_API_KEY and GROQ_API_KEY from .env into encrypted Forge variables.
# Run it yourself: ./scripts/set-keys.sh            (development)
#                  ./scripts/set-keys.sh production (production)
# It never prints the keys.
set -e
cd "$(dirname "$0")/.."
ENVIRONMENT="${1:-development}"
FORGE="${FORGE:-/opt/homebrew/bin/forge}"
export PATH="$HOME/.nvm/versions/node/v24.24.0/bin:$PATH"   # Forge CLI needs Node 22/24
[ -x "$FORGE" ] || { echo "Atlassian Forge CLI not found. Run: npm install -g @forge/cli"; exit 1; }
[ -f .env ] || { echo "No .env file here. Create one with GEMINI_API_KEY=... and GROQ_API_KEY=..."; exit 1; }
for NAME in GEMINI_API_KEY GROQ_API_KEY; do
  VALUE="$(grep -E "^${NAME}=" .env | head -1 | cut -d= -f2- | tr -d '"'"'"' \r')"
  if [ -z "$VALUE" ]; then echo "Skipped $NAME (not in .env)"; continue; fi
  # The value goes in through stdin, so it never appears in the process list or the output.
  printf '%s' "$VALUE" | ATL_FORGE_ATTRIBUTION_SKILL_NAME=forge-app-builder "$FORGE" variables set --encrypt --read-secret-value --non-interactive -e "$ENVIRONMENT" "$NAME" >/dev/null 2>&1 \
    && echo "Set $NAME for $ENVIRONMENT" || echo "FAILED to set $NAME for $ENVIRONMENT"
done
echo "Done. Run '$FORGE deploy -e $ENVIRONMENT' so the app picks them up."

#!/usr/bin/env bash
# ==============================================================================
# Health-On (MedBrief) Minimal Setup Script (Linux & macOS)
#
# Does ONLY the basic steps needed to get the core web app + API ready:
#   1. Checks Node.js (>= 20), npm, and Git.
#   2. Creates server/.env and client/.env from templates (never overwrites).
#   3. Installs npm dependencies for server/ and client/.
#   4. Generates a 4096-bit RSA keypair for storage encryption if missing.
#
# Optional add-ons (PaddleOCR via Docker, Whisper STT, Ollama, Flutter mobile)
# are documented independently in SETUP.md.
# ==============================================================================

set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

echo -e "\n${BOLD}${CYAN}================================================================${NC}"
echo -e "${BOLD}${CYAN}      Health-On (MedBrief) Minimal Setup (Linux / macOS)       ${NC}"
echo -e "${BOLD}${CYAN}================================================================${NC}\n"

# 1. Check prerequisites
echo -e "${BOLD}[1/4] Checking prerequisites...${NC}"

if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  nvm use 24 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1 || true
fi

NODE_BIN="$(command -v node || true)"
NPM_BIN="$(command -v npm || true)"
GIT_BIN="$(command -v git || true)"

if [ -z "$NODE_BIN" ]; then
  echo -e "${RED}[ERROR] Node.js is not installed or not in PATH.${NC}"
  echo -e "Install Node.js 20+ (recommended: v24): https://nodejs.org/"
  exit 1
fi

NODE_VERSION="$("$NODE_BIN" -v | sed 's/v//')"
NODE_MAJOR="$(echo "$NODE_VERSION" | cut -d'.' -f1)"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo -e "${RED}[ERROR] Node.js v${NODE_VERSION} detected. Version >= 20 is required.${NC}"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} Node.js v${NODE_VERSION}"

if [ -z "$NPM_BIN" ]; then
  echo -e "${RED}[ERROR] npm is not installed.${NC}"
  exit 1
fi
echo -e "  ${GREEN}✓${NC} npm v$("$NPM_BIN" -v)"

if [ -n "$GIT_BIN" ]; then
  echo -e "  ${GREEN}✓${NC} Git detected"
else
  echo -e "  ${YELLOW}ℹ${NC} Git not found (optional after cloning)"
fi

# 2. Copy env templates
echo -e "\n${BOLD}[2/4] Creating environment files from templates...${NC}"

if [ ! -f "server/.env" ] && [ -f "server/.env.example" ]; then
  cp "server/.env.example" "server/.env"
  echo -e "  ${GREEN}✓${NC} Created server/.env"
else
  echo -e "  ${BLUE}ℹ${NC} server/.env already exists (kept)"
fi

if [ ! -f "client/.env" ] && [ -f "client/.env.example" ]; then
  cp "client/.env.example" "client/.env"
  echo -e "  ${GREEN}✓${NC} Created client/.env"
else
  echo -e "  ${BLUE}ℹ${NC} client/.env already exists (kept)"
fi

# 3. Install core Node.js dependencies
echo -e "\n${BOLD}[3/4] Installing Node.js dependencies (server & client)...${NC}"

echo -e "${CYAN}--> server/${NC}"
(cd "$ROOT_DIR/server" && "$NPM_BIN" install --no-audit --prefer-offline) || {
  echo -e "${RED}[ERROR] Failed to install server dependencies.${NC}"
  exit 1
}

echo -e "${CYAN}--> client/${NC}"
(cd "$ROOT_DIR/client" && "$NPM_BIN" install --no-audit --prefer-offline) || {
  echo -e "${RED}[ERROR] Failed to install client dependencies.${NC}"
  exit 1
}
echo -e "  ${GREEN}✓${NC} Core dependencies installed"

# 4. Generate 4096-bit RSA keypair if missing
echo -e "\n${BOLD}[4/4] Checking storage encryption keys (RSA 4096-bit)...${NC}"
if grep -qE '^STORAGE_ENCRYPTION_RSA_PUBLIC_KEY="?[^"[:space:]]' "server/.env" 2>/dev/null; then
  echo -e "  ${GREEN}✓${NC} Storage encryption keys already present in server/.env"
else
  KEY_OUTPUT="$("$NODE_BIN" "$ROOT_DIR/server/scripts/generateEncryptionKeys.js" --bits 4096 2>&1)"
  PUB_KEY="$(echo "$KEY_OUTPUT" | grep '^STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=' | cut -d'=' -f2- | tr -d '"')"
  PRIV_KEY="$(echo "$KEY_OUTPUT" | grep '^STORAGE_ENCRYPTION_RSA_PRIVATE_KEY=' | cut -d'=' -f2- | tr -d '"')"

  if [ -n "$PUB_KEY" ] && [ -n "$PRIV_KEY" ]; then
    sed -i.bak '/^STORAGE_ENCRYPTION_KEY_ID=/d;/^STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=/d;/^STORAGE_ENCRYPTION_RSA_PRIVATE_KEY=/d' "server/.env"
    rm -f "server/.env.bak"
    {
      echo ""
      echo "STORAGE_ENCRYPTION_KEY_ID=\"v1\""
      echo "STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=\"$PUB_KEY\""
      echo "STORAGE_ENCRYPTION_RSA_PRIVATE_KEY=\"$PRIV_KEY\""
    } >> "server/.env"
    echo -e "  ${GREEN}✓${NC} Generated 4096-bit RSA keys and saved to server/.env"
  else
    echo -e "  ${YELLOW}Warning: Could not auto-generate keys. Run: cd server && npm run generate-keys${NC}"
  fi
fi

chmod +x "$ROOT_DIR/start-all.sh" "$ROOT_DIR/setup.sh" "$ROOT_DIR/whisper-service/run.sh" 2>/dev/null || true

echo -e "\n${BOLD}${GREEN}================================================================${NC}"
echo -e "${BOLD}${GREEN}                  Minimal Setup Complete!                       ${NC}"
echo -e "${BOLD}${GREEN}================================================================${NC}\n"
echo -e "Next steps:"
echo -e "  1. Create your own Supabase project and apply ${CYAN}supabase/migrations/${NC}."
echo -e "  2. Add your Supabase URL and keys to ${CYAN}server/.env${NC} and ${CYAN}client/.env${NC}."
echo -e "  3. Start the core app:"
echo -e "       ${BOLD}./start-all.sh --core-only${NC}"
echo -e "  4. For PaddleOCR (Docker), Whisper STT, Ollama, Community, and Mobile,"
echo -e "     follow the step-by-step guides in ${CYAN}SETUP.md${NC}.\n"

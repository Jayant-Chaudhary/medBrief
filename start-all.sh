#!/usr/bin/env bash
# ==============================================================================
# Health-On (MedBrief) Local Development Launcher (Linux / macOS)
#
# Single-Node architecture: the Community Identity (4101), Safety (4102), and
# background sweeper run automatically inside the main Node.js API process
# when configured in server/.env.
#
# Usage:
#   ./start-all.sh              # API (4000), Client (5173), Whisper (8001 if present), OCR (if running/.venv)
#   ./start-all.sh --core-only  # Only API (4000) and React Client (5173)
#   ./start-all.sh --with-ocr   # Also start PaddleOCR (Docker preferred, or .venv)
#   ./start-all.sh --with-redis # Also start Redis cache via Docker Compose
#   ./start-all.sh --ollama     # Disable dev bypass; use local Ollama for Community moderation
#   ./start-all.sh --gemini     # Disable dev bypass; use Gemini API for Community moderation
#   ./start-all.sh --status     # Check ports and health endpoints
#   ./start-all.sh --stop       # Stop processes started by this script
# ==============================================================================

set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$ROOT_DIR/.logs"
mkdir -p "$LOG_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

# Load NVM if present
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  nvm use 24 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1 || true
fi

NODE_BIN="$(command -v node || true)"
NPM_BIN="$(command -v npm || true)"

if [ -z "$NODE_BIN" ] || [ -z "$NPM_BIN" ]; then
  echo -e "${RED}[ERROR] Node.js / npm not found in PATH. Run ./setup.sh first.${NC}"
  exit 1
fi

CORE_ONLY=false
START_OCR=false
START_REDIS=false
COMMUNITY_MODE="bypass" # bypass (default dev) | ollama | gemini
ACTION="start"

for arg in "$@"; do
  case "$arg" in
    --core-only) CORE_ONLY=true ;;
    --with-ocr) START_OCR=true ;;
    --with-redis) START_REDIS=true ;;
    --ollama|--full-safety) COMMUNITY_MODE="ollama" ;;
    --gemini) COMMUNITY_MODE="gemini" ;;
    --stop) ACTION="stop" ;;
    --status) ACTION="status" ;;
    --help|-h)
      sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
  esac
done

is_port_in_use() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | grep -qE ":${port}[[:space:]]"
  elif command -v lsof >/dev/null 2>&1; then
    lsof -i tcp:"$port" -sTCP:LISTEN >/dev/null 2>&1
  else
    return 1
  fi
}

check_status() {
  echo -e "\n${BOLD}=== Health-On (MedBrief) Service Status ===${NC}"
  printf "%-34s %-8s %-10s %s\n" "SERVICE" "PORT" "STATE" "HEALTH / NOTES"
  printf "%-34s %-8s %-10s %s\n" "-------" "----" "-----" "--------------"

  if is_port_in_use 4000; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "Public Node API (single process)" "4000" "RUNNING" "$(curl -s --max-time 2 http://localhost:4000/health || echo "listening")"
  else
    printf "%-34s %-8s ${RED}%-10s${NC} %s\n" "Public Node API (single process)" "4000" "STOPPED" "-"
  fi

  if is_port_in_use 5173; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "React Doctor Dashboard" "5173" "RUNNING" "http://localhost:5173"
  else
    printf "%-34s %-8s ${RED}%-10s${NC} %s\n" "React Doctor Dashboard" "5173" "STOPPED" "-"
  fi

  if is_port_in_use 8000; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "PaddleOCR FastAPI" "8000" "RUNNING" "$(curl -s --max-time 2 http://127.0.0.1:8000/health || echo "listening")"
  else
    printf "%-34s %-8s ${YELLOW}%-10s${NC} %s\n" "PaddleOCR FastAPI" "8000" "STOPPED" "Optional (--with-ocr)"
  fi

  if is_port_in_use 8001; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "Whisper STT Service" "8001" "RUNNING" "$(curl -s --max-time 2 http://127.0.0.1:8001/health || echo "listening")"
  else
    printf "%-34s %-8s ${YELLOW}%-10s${NC} %s\n" "Whisper STT Service" "8001" "STOPPED" "Optional (local STT)"
  fi

  if is_port_in_use 6379; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "Redis Audio Cache" "6379" "RUNNING" "127.0.0.1:6379"
  else
    printf "%-34s %-8s ${YELLOW}%-10s${NC} %s\n" "Redis Audio Cache" "6379" "STOPPED" "Optional (--with-redis)"
  fi

  if is_port_in_use 4101; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "Community Identity (in-process)" "4101" "RUNNING" "127.0.0.1:4101"
  else
    printf "%-34s %-8s ${YELLOW}%-10s${NC} %s\n" "Community Identity (in-process)" "4101" "STOPPED" "Starts inside API if DB URLs set"
  fi

  if is_port_in_use 4102; then
    printf "%-34s %-8s ${GREEN}%-10s${NC} %s\n" "Community Safety (in-process)" "4102" "RUNNING" "127.0.0.1:4102"
  else
    printf "%-34s %-8s ${YELLOW}%-10s${NC} %s\n" "Community Safety (in-process)" "4102" "STOPPED" "Starts inside API if DB URLs set"
  fi
  echo ""
}

stop_existing() {
  echo -e "${YELLOW}Stopping running Health-On processes...${NC}"
  if [ -f "$LOG_DIR/pids.txt" ]; then
    while read -r pid; do
      [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && kill "$pid" 2>/dev/null || true
    done < "$LOG_DIR/pids.txt"
    rm -f "$LOG_DIR/pids.txt"
  fi

  for port in 4000 5173 8001; do
    if command -v lsof >/dev/null 2>&1; then
      pids="$(lsof -ti tcp:"$port" 2>/dev/null || true)"
      if [ -n "$pids" ]; then
        echo -e "  Stopping port ${port} (PID: ${pids})"
        # shellcheck disable=SC2086
        kill $pids 2>/dev/null || true
      fi
    fi
  done
  echo -e "${GREEN}Done.${NC}"
}

[ "$ACTION" = "status" ] && { check_status; exit 0; }
[ "$ACTION" = "stop" ] && { stop_existing; exit 0; }

if [ ! -f "$ROOT_DIR/server/.env" ] || [ ! -f "$ROOT_DIR/client/.env" ]; then
  echo -e "${YELLOW}Missing .env file(s). Run ./setup.sh first.${NC}"
  exit 1
fi

declare -a PIDS=()
: > "$LOG_DIR/pids.txt"

cleanup() {
  echo -e "\n${YELLOW}Shutting down services started by this script...${NC}"
  for pid in "${PIDS[@]}"; do
    kill -0 "$pid" 2>/dev/null && kill "$pid" 2>/dev/null || true
  done
  rm -f "$LOG_DIR/pids.txt"
  echo -e "${GREEN}All foreground services stopped.${NC}"
  exit 0
}
trap cleanup SIGINT SIGTERM

start_bg() {
  local name="$1"
  local color="$2"
  local logfile="$3"
  shift 3

  : > "$logfile"
  (
    "$@" 2>&1 | while IFS= read -r line; do
      printf "${color}[%-12s]${NC} %s\n" "$name" "$line"
      printf "%s\n" "$line" >> "$logfile"
    done
  ) &
  local pid=$!
  PIDS+=("$pid")
  echo "$pid" >> "$LOG_DIR/pids.txt"
}

echo -e "${BOLD}==============================================================${NC}"
echo -e "${BOLD}  Starting Health-On (MedBrief) Local Development             ${NC}"
echo -e "${BOLD}  Node: $($NODE_BIN --version) | Community mode: ${COMMUNITY_MODE}${NC}"
echo -e "${BOLD}==============================================================${NC}"

# Optional Redis cache
if [ "$START_REDIS" = true ]; then
  if is_port_in_use 6379; then
    echo -e "${GREEN}[Redis]${NC} Already running on 6379."
  elif command -v docker >/dev/null 2>&1; then
    echo -e "${CYAN}[Redis]${NC} Starting via Docker Compose..."
    (cd "$ROOT_DIR/server" && docker compose -f docker-compose.redis.yml up -d) || \
      echo -e "${YELLOW}[Redis] Failed to start container.${NC}"
  fi
fi

# Optional PaddleOCR (Docker recommended)
if [ "$START_OCR" = true ] && ! is_port_in_use 8000; then
  if command -v docker >/dev/null 2>&1; then
    echo -e "${CYAN}[OCR]${NC} Starting PaddleOCR via Docker Compose (port 8000)..."
    docker compose -f "$ROOT_DIR/PaddleOCRFastAPI/docker-compose.yml" up -d || \
      echo -e "${YELLOW}[OCR] Failed to start Docker container.${NC}"
  elif [ -x "$ROOT_DIR/PaddleOCRFastAPI/.venv/bin/python" ]; then
    echo -e "${CYAN}[OCR]${NC} Starting PaddleOCR from .venv (port 8000)..."
    start_bg "OCR:8000" "$CYAN" "$LOG_DIR/ocr.log" \
      bash -c "cd '$ROOT_DIR/PaddleOCRFastAPI' && exec .venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1"
  else
    echo -e "${YELLOW}[OCR] Neither Docker nor PaddleOCRFastAPI/.venv found. See SETUP.md.${NC}"
  fi
fi

# Optional local Whisper STT
if [ "$CORE_ONLY" = false ] && ! is_port_in_use 8001; then
  if [ -x "$ROOT_DIR/whisper-service/venv/bin/uvicorn" ]; then
    echo -e "${CYAN}[Whisper]${NC} Starting local Whisper STT (port 8001)..."
    start_bg "Whisper:8001" "$CYAN" "$LOG_DIR/whisper.log" \
      bash "$ROOT_DIR/whisper-service/run.sh"
  else
    echo -e "${YELLOW}[Whisper] Not set up (whisper-service/venv missing). Skipping.${NC}"
  fi
fi

# Community screening env for single-Node API
case "$COMMUNITY_MODE" in
  bypass)
    COMMUNITY_ENV="NODE_ENV=development COMMUNITY_LLM_BYPASS=true"
    ;;
  ollama)
    COMMUNITY_ENV="NODE_ENV=development COMMUNITY_LLM_BYPASS=false COMMUNITY_LLM_PROVIDER=ollama"
    ;;
  gemini)
    COMMUNITY_ENV="NODE_ENV=development COMMUNITY_LLM_BYPASS=false COMMUNITY_LLM_PROVIDER=gemini"
    ;;
esac

# Core Backend API (includes in-process Community Identity, Safety & Sweeper)
if is_port_in_use 4000; then
  echo -e "${GREEN}[API:4000]${NC} Already running."
else
  echo -e "${GREEN}[API:4000]${NC} Starting single-Node Express API..."
  start_bg "API:4000" "$GREEN" "$LOG_DIR/server.log" \
    bash -c "cd '$ROOT_DIR/server' && env $COMMUNITY_ENV exec '$NPM_BIN' run dev"
fi

# Core React Doctor Dashboard
if is_port_in_use 5173; then
  echo -e "${GREEN}[Client:5173]${NC} Already running."
else
  echo -e "${BLUE}[Client:5173]${NC} Starting React Doctor Dashboard..."
  start_bg "Client:5173" "$BLUE" "$LOG_DIR/client.log" \
    bash -c "cd '$ROOT_DIR/client' && exec '$NPM_BIN' run dev"
fi

sleep 3
check_status

if [ "${#PIDS[@]}" -eq 0 ]; then
  echo -e "${GREEN}All requested services were already running.${NC}"
  exit 0
fi

echo -e "${BOLD}Logs are streaming below (saved in ${LOG_DIR}/). Press Ctrl+C to stop.${NC}\n"
wait

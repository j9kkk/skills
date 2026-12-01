#!/usr/bin/env bash
# Symlink active skills from this repo into local AI agent skill directories.
#
# Usage:
#   bash scripts/link-skills.sh              # auto-detect existing agent dirs
#   bash scripts/link-skills.sh --hermes     # link into ~/.hermes/skills/<category>/<skill>
#   bash scripts/link-skills.sh --claude     # link into ~/.claude/skills/<skill>
#   bash scripts/link-skills.sh --agents     # link into ~/.agents/skills/<skill>
#   bash scripts/link-skills.sh --all        # link into all three
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

LINK_HERMES=0
LINK_CLAUDE=0
LINK_AGENTS=0

if [ "$#" -eq 0 ]; then
  [ -d "$HOME/.hermes/skills" ] && LINK_HERMES=1
  [ -d "$HOME/.claude" ] && LINK_CLAUDE=1
  [ -d "$HOME/.agents" ] && LINK_AGENTS=1
  if [ "$LINK_HERMES" -eq 0 ] && [ "$LINK_CLAUDE" -eq 0 ] && [ "$LINK_AGENTS" -eq 0 ]; then
    LINK_CLAUDE=1
    LINK_AGENTS=1
  fi
else
  for arg in "$@"; do
    case "$arg" in
      --hermes) LINK_HERMES=1 ;;
      --claude) LINK_CLAUDE=1 ;;
      --agents) LINK_AGENTS=1 ;;
      --all)    LINK_HERMES=1; LINK_CLAUDE=1; LINK_AGENTS=1 ;;
      -h|--help)
        echo "Usage: bash scripts/link-skills.sh [--hermes] [--claude] [--agents] [--all]"
        exit 0
        ;;
      *)
        echo "Unknown option: $arg" >&2
        exit 1
        ;;
    esac
  done
fi

guard_dest() {
  local dest="$1"
  if [ -L "$dest" ]; then
    local resolved
    resolved="$(readlink -f "$dest")"
    case "$resolved" in
      "$REPO"|"$REPO"/*)
        echo "error: $dest is a symlink pointing into this repo ($resolved)." >&2
        exit 1
        ;;
    esac
  fi
}

link_one() {
  local src="$1"
  local dest_dir="$2"
  local name="$3"
  guard_dest "$dest_dir"
  mkdir -p "$dest_dir"
  local target="$dest_dir/$name"
  if [ -e "$target" ] && [ ! -L "$target" ]; then
    echo "skip (real directory exists): $target" >&2
    return 0
  fi
  ln -sfn "$src" "$target"
  echo "linked $name -> $src ($dest_dir)"
}

while IFS= read -r -d '' skill_md; do
  src="$(dirname "$skill_md")"
  name="$(basename "$src")"
  bucket="$(basename "$(dirname "$src")")"

  if [ "$LINK_HERMES" -eq 1 ]; then
    case "$bucket" in
      engineering)  hermes_cat="software-development" ;;
      productivity) hermes_cat="productivity" ;;
      *)            hermes_cat="$bucket" ;;
    esac
    link_one "$src" "$HOME/.hermes/skills/$hermes_cat" "$name"
  fi
  if [ "$LINK_CLAUDE" -eq 1 ]; then
    link_one "$src" "$HOME/.claude/skills" "$name"
  fi
  if [ "$LINK_AGENTS" -eq 1 ]; then
    link_one "$src" "$HOME/.agents/skills" "$name"
  fi
done < <(find "$REPO/skills" -mindepth 3 -maxdepth 3 -name SKILL.md -not -path '*/deprecated/*' -print0 | sort -z)

#!/usr/bin/env bash
# Points every job in .github/workflows/ci.yml at a GitHub-hosted runner. Upstream uses Blacksmith
# runners, which this fork doesn't have: a job that asks for one waits forever and never fails.
# Run it after every upstream merge, because a new upstream job merges without a conflict.
#
#   scripts/fork/use-github-runners.sh            rewrite the runner labels (safe to rerun)
#   scripts/fork/use-github-runners.sh --check    change nothing; fail if a Blacksmith runner remains
#
# A Blacksmith label with no mapping below stops the script before it writes anything.
set -euo pipefail

check=0
case "${1:-}" in
  "") ;;
  --check) check=1 ;;
  -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Unknown option: $1 (see --help)" >&2; exit 1 ;;
esac

cd "$(dirname "$0")/../.."
WORKFLOW=.github/workflows/ci.yml
[[ -f "$WORKFLOW" ]] || { echo "No $WORKFLOW in $PWD." >&2; exit 1; }

# Skips comments. The apt mirror list at /etc/apt/blacksmith-ubuntu-mirrors.txt is a file that
# setup-apt-mirrors writes, not a runner, so a match can't follow a slash.
remaining() {
  perl -ne 'print "$ARGV:$.: $_" if !/^\s*#/ && m{(?<![\w/-])blacksmith\b}i' "$1"
}

if (( check )); then
  found="$(remaining "$WORKFLOW")"
  [[ -z "$found" ]] && exit 0
  printf 'Blacksmith runners this fork does not have (run %s to replace them):\n%s\n' "$0" "$found" >&2
  exit 1
fi

# macOS jobs run on Intel: GitHub rarely has an arm64 machine free for us, and a job that never gets
# one fails Check. Branches from before that choice still say macos-26, so that is mapped too.
rewritten="$(mktemp)"
trap 'rm -f "$rewritten"' EXIT
perl -pe '
  next if /^\s*#/;
  s{(?<![\w/-])blacksmith-\d+vcpu-ubuntu-2404(?![\w-])}{ubuntu-24.04}gi;
  s{(?<![\w/-])(?:blacksmith-\d+vcpu-macos-(?:26|27)|macos-26)(?![\w-])}{macos-26-intel}gi;
' "$WORKFLOW" > "$rewritten"

unmapped="$(remaining "$rewritten")"
if [[ -n "$unmapped" ]]; then
  printf 'No GitHub-hosted equivalent known for these runners; add a mapping to %s. Nothing was changed.\n%s\n' \
    "$0" "${unmapped//$rewritten/$WORKFLOW}" >&2
  exit 1
fi

if cmp -s "$WORKFLOW" "$rewritten"; then
  echo "$WORKFLOW already uses GitHub-hosted runners."
else
  cat "$rewritten" > "$WORKFLOW"
  echo "$WORKFLOW now uses GitHub-hosted runners."
fi

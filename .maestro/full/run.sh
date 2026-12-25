#!/usr/bin/env bash
# Runs the full test on a simulated iPhone, one test at a time, against the
# pretend server next to this script. It goes on after a test fails, and says
# at the end which ones did. Pictures, Maestro's own logs and the server's log
# land in maestro-out/.
#
# Usage: .maestro/full/run.sh path/to/TheApp.app "iPhone 12 Pro" [test number ...]
# Without numbers it runs them all.
set -euo pipefail

app="$1"
model="$2"
shift 2
root="$(pwd)"
full="$root/.maestro/full"
out="$root/maestro-out"
mkdir -p "$out"

export MAESTRO_CLI_NO_ANALYTICS=1
# Maestro's iPhone driver can be slow to start on a freshly booted simulator
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-300000}"

node "$full/pretend-server.js" >"$out/server.txt" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
curl --silent --show-error --fail --retry 20 --retry-delay 1 --retry-connrefused \
  --data '{}' http://localhost:54999/t/reset >/dev/null

udid="$(bash "$root/.maestro/new-simulator.sh" "$model")"
# Without this the keyboard first shows a page about sliding to type
xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true || true
# On GitHub's Macs the simulated phone's push service retries Apple's test server
# about 26 times a second and never pauses. That slowed everything else so much
# that taps reached the app up to a minute late. These tests send the phone no
# notifications (.maestro/notifications does), so the service is switched off. If
# that ever stops working, the tests still run.
for order in disable bootout; do
  perl -e 'alarm shift; exec @ARGV' 30 \
    xcrun simctl spawn "$udid" launchctl "$order" system/com.apple.apsd || true
done
if xcrun simctl spawn "$udid" launchctl list | grep com.apple.apsd; then
  echo "::warning::The simulated phone's push service is still on"
else
  echo "The simulated phone's push service is off"
fi
xcrun simctl install "$udid" "$app"

tests=()
if [ $# -eq 0 ]; then
  while IFS= read -r file; do tests+=("$file"); done < <(ls "$full"/tests/*.yaml | sort -V)
else
  for number in "$@"; do tests+=("$(ls "$full"/tests/"$number"-*.yaml)"); done
fi

# Runs one test, for a quarter of an hour at most: GitHub's Macs can take ten
# minutes over the longest ones. Pictures are saved where Maestro runs.
run_test() {
  local file="$1" folder="$2"
  mkdir -p "$folder"
  (cd "$folder" && perl -e 'alarm shift; exec @ARGV' 900 \
    maestro --device "$udid" test "$file" --test-output-dir "$folder/debug")
}

results=()
failed=0
for file in "${tests[@]}"; do
  name="$(basename "$file" .yaml)"
  echo "::group::$name"
  echo "==== $name" >>"$out/server.txt"

  if run_test "$file" "$out/$name"; then
    results+=("passed   $name")
  else
    # What was on the screen, and how Maestro reads it
    xcrun simctl io "$udid" screenshot "$out/$name/stopped-here.png" || true
    perl -e 'alarm shift; exec @ARGV' 120 maestro --device "$udid" hierarchy >"$out/$name/stopped-here.txt" 2>&1 || true

    # Once more, because Maestro's driver sometimes hangs on GitHub's Macs. A
    # real problem in the app fails both times.
    echo "::warning::$name stopped, so it runs once more"
    echo "==== $name, second try" >>"$out/server.txt"
    if run_test "$file" "$out/$name-second-try"; then
      results+=("passed on the second try   $name")
    else
      xcrun simctl io "$udid" screenshot "$out/$name-second-try/stopped-here.png" || true
      echo "::error::$name failed"
      results+=("FAILED   $name")
      failed=1
    fi
  fi
  echo "::endgroup::"
done

printf '%s\n' "${results[@]}" | tee "$out/results.txt"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "### $model"; printf -- '- %s\n' "${results[@]}"; } >>"$GITHUB_STEP_SUMMARY"
fi
exit "$failed"

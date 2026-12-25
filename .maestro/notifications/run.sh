#!/usr/bin/env bash
# Sends the app notifications on a new simulated iPhone and taps them, against
# the full test's pretend server. The steps are in notifications.yaml, and
# phone.js does what Maestro can't. Pictures, logs and notes.txt land in the
# folder given.
#
# Usage: .maestro/notifications/run.sh path/to/TheApp.app "iPhone 12 Pro" path/to/pictures
set -euo pipefail

app="$1"
model="$2"
out="$3"
root="$(pwd)"
here="$root/.maestro/notifications"
mkdir -p "$out"
exec > >(tee "$out/run.txt") 2>&1

export MAESTRO_CLI_NO_ANALYTICS=1
# Maestro's iPhone driver can be slow to start on a freshly booted simulator
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-300000}"

# Runs something for so many seconds at most
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }

bundle="$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")"
program="$(plutil -extract CFBundleExecutable raw "$app/Info.plist")"
echo "$bundle ($program), $(sw_vers -productVersion), $(xcodebuild -version | tr '\n' ' '), Maestro $(maestro --version 2>/dev/null | tail -1)"

# What an earlier go left behind
pkill -f pretend-server.js || true
pkill -f notifications/phone.js || true
killall Simulator || true
xcrun simctl shutdown all || true

node "$root/.maestro/full/pretend-server.js" >"$out/server.txt" 2>&1 &
servers="$!"
trap 'kill $servers 2>/dev/null || true' EXIT
curl --silent --show-error --fail --retry 20 --retry-delay 1 --retry-connrefused \
  --data '{}' http://localhost:54999/t/reset >/dev/null

udid="$(bash "$root/.maestro/new-simulator.sh" "$model")"
# Without this the keyboard first shows a page about sliding to type
xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true || true
# The simulated phone's push service never reaches Apple from here, and keeps
# the Mac so busy trying that taps come late (see .maestro/full/run.sh). phone.js
# switches it on again if notifications turn out to need it.
for order in disable bootout; do
  within 30 xcrun simctl spawn "$udid" launchctl "$order" system/com.apple.apsd || true
done
if xcrun simctl spawn "$udid" launchctl list | grep com.apple.apsd; then
  echo "The simulated phone's push service is still on" | tee -a "$out/notes.txt"
fi
xcrun simctl install "$udid" "$app"

UDID="$udid" BUNDLE="$bundle" OUT="$out" node "$here/phone.js" >"$out/phone.txt" 2>&1 &
servers="$servers $!"

failed=0
(cd "$out" && within 1320 maestro --device "$udid" test "$here/notifications.yaml" --test-output-dir "$out/debug") || failed=1

if [ "$failed" = 1 ]; then
  # What was on the screen, and how Maestro reads it
  xcrun simctl io "$udid" screenshot "$out/stopped-here.png" || true
  within 120 maestro --device "$udid" hierarchy >"$out/stopped-here.txt" 2>&1 || true
fi

# What the phone itself wrote about notifications, such as whether the app got
# an address to send them to. On a simulator it may not, which doesn't matter
# here: simctl push doesn't need one.
within 180 xcrun simctl spawn "$udid" log show --last 30m --info --debug --style compact --predicate "
  (process == \"$program\" AND (subsystem BEGINSWITH \"com.apple.UserNotifications\"
    OR eventMessage CONTAINS[c] \"remote notification\" OR eventMessage CONTAINS[c] \"aps-environment\"))
  OR (subsystem BEGINSWITH \"com.apple.UserNotifications\" AND eventMessage CONTAINS \"$bundle\")
  OR process == \"CoreSimulatorBridge\"" >"$out/phone-log.txt" 2>&1 || true
echo "The app sent the pretend server its address: $(grep -c push_token "$out/server.txt" || true) time(s)" | tee -a "$out/notes.txt"
grep -iE "aps-environment|registration (failed|succeeded)|fail.*regist|device token" "$out/phone-log.txt" | cut -c1-400 | sort -u -k 6 | head -8 | tee -a "$out/notes.txt" || true

rm -f "$out"/look*.bmp "$out"/look.png
echo "==== notes"
cat "$out/notes.txt"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "### $([ "$failed" = 0 ] && echo Passed || echo Failed)"; sed 's/^/- /' "$out/notes.txt"; } >>"$GITHUB_STEP_SUMMARY"
fi
exit "$failed"

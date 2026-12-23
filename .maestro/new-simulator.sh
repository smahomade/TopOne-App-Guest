#!/usr/bin/env bash
# Makes a simulator of the iPhone or iPad model named, on the newest iOS this
# Mac has for it, starts it, and prints its id. Everything else it has to say
# goes to stderr. It stops with an error if the Mac doesn't have that model.
#
# Usage: udid="$(bash .maestro/new-simulator.sh "iPhone 12 Pro")"
set -euo pipefail

model="$1"

type_id="$(xcrun simctl list devicetypes --json |
  jq -r --arg n "$model" '.devicetypes[] | select(.name == $n) | .identifier' | head -1)"
runtime_id="$(xcrun simctl list runtimes --json | jq -r --arg n "$model" '
  [.runtimes[] | select(.platform == "iOS" and .isAvailable and any(.supportedDeviceTypes[]; .name == $n))]
  | sort_by(.version | split(".") | map(tonumber)) | last | .identifier // empty')"

if [ -z "$type_id" ] || [ -z "$runtime_id" ]; then
  echo "::error::This Mac has no simulator for $model" >&2
  exit 1
fi

echo "Creating $model on $runtime_id" >&2
udid="$(xcrun simctl create "$model check" "$type_id" "$runtime_id")"

{
  # Show the on-screen keyboard like a real iPhone, instead of acting as if the
  # Mac's keyboard is plugged in (which hides it). The Simulator app reads this
  # both as a default and per device.
  plist="$HOME/Library/Preferences/com.apple.iphonesimulator.plist"
  defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
  /usr/libexec/PlistBuddy -c "Add :DevicePreferences dict" "$plist" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :DevicePreferences:$udid dict" "$plist" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :DevicePreferences:$udid:ConnectHardwareKeyboard bool false" "$plist" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Set :DevicePreferences:$udid:ConnectHardwareKeyboard false" "$plist" || true

  xcrun simctl boot "$udid"
  xcrun simctl bootstatus "$udid" -b
  # The keyboard setting only applies with the Simulator app open on this device
  open -a Simulator --args -CurrentDeviceUDID "$udid" || true
  # A fixed clock and full bars, so screenshots compare cleanly between runs
  xcrun simctl status_bar "$udid" override --time 9:41 --batteryState charged --batteryLevel 100 || true
} >&2

echo "$udid"

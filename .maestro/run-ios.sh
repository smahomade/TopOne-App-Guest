#!/usr/bin/env bash
# Runs .maestro/ios-check.yaml on simulators of the iPhone or iPad models
# named, each on the newest iOS the Mac has for that model. iPads then also run
# .maestro/ipad-sideways.yaml. Screenshots land in maestro-out/<model>/ (the
# sideways ones in a "sideways" folder there), with Maestro's own logs in a
# debug folder.
#
# Usage: .maestro/run-ios.sh path/to/TopOne.app "iPhone 12 Pro" ["iPad Pro 13-inch (M5)" ...]
set -euo pipefail

app="$1"
shift
root="$(pwd)"
flow="$root/.maestro/ios-check.yaml"

# Maestro's iPhone driver can be slow to start on a freshly booted simulator
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-300000}"

status=0
for model in "$@"; do
  echo "::group::$model"
  out="$root/maestro-out/${model//[ ()]/-}"
  mkdir -p "$out"

  if ! udid="$(bash "$root/.maestro/new-simulator.sh" "$model")"; then
    status=1
    echo "::endgroup::"
    continue
  fi
  xcrun simctl install "$udid" "$app"

  # takeScreenshot saves next to where Maestro runs, so run it from $out.
  # One retry, because Maestro's driver sometimes hangs on GitHub's Macs; a
  # real problem in the app fails both times.
  if ! (cd "$out" && maestro --device "$udid" test "$flow" --test-output-dir "$out/debug"); then
    echo "::warning::The check stopped on $model, so it runs once more"
    if ! (cd "$out" && maestro --device "$udid" test "$flow" --test-output-dir "$out/debug-retry"); then
      echo "::error::The check failed on $model"
      status=1
    fi
  fi

  # On iPads the app turns with the screen, so it's also checked sideways
  if [[ "$model" == iPad* ]]; then
    sideways="$out/sideways"
    mkdir -p "$sideways"
    if ! (cd "$sideways" && maestro --device "$udid" test "$root/.maestro/ipad-sideways.yaml" --test-output-dir "$sideways/debug"); then
      echo "::warning::The sideways check stopped on $model, so it runs once more"
      if ! (cd "$sideways" && maestro --device "$udid" test "$root/.maestro/ipad-sideways.yaml" --test-output-dir "$sideways/debug-retry"); then
        echo "::error::The sideways check failed on $model"
        status=1
      fi
    fi
  fi

  xcrun simctl shutdown "$udid" || true
  echo "::endgroup::"
done

exit "$status"

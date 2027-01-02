#!/bin/bash
set -euo pipefail
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
bt=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d |sort -V|tail -1)
jarfile="$ANDROID_HOME/platforms/android-35/android.jar"
test -f "$jarfile"
tmp=$(mktemp -d)
trap 'adb -s emulator-5554 emu kill >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
cd a11y/android
mkdir -p "$tmp/classes" "$tmp/dex"
javac --release 11 -classpath "$jarfile" -d "$tmp/classes" Table.java Speech.java
"$bt/d8" --min-api 29 --lib "$jarfile" --output "$tmp/dex" "$tmp"/classes/pt/bisca/trial/*.class
"$bt/aapt2" compile --dir res -o "$tmp/res.zip"
"$bt/aapt2" link "$tmp/res.zip" -I "$jarfile" --manifest AndroidManifest.xml -o "$tmp/base.apk"
(cd "$tmp/dex"; zip -q "$tmp/base.apk" classes.dex)
"$bt/zipalign" -f 4 "$tmp/base.apk" "$tmp/ready.apk"
keytool -genkeypair -keystore "$tmp/local.jks" -dname "CN=Bisca temporary test" -alias local -storepass android -keypass android -keyalg RSA -validity 2
"$bt/apksigner" sign --ks "$tmp/local.jks" --ks-pass pass:android --out "$tmp/test.apk" "$tmp/ready.apk"
cd ../..
echo 'ANDROID: local WebView test host built'
image='system-images;android-35;google_apis_playstore;x86_64'
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then sudo setfacl -m "u:$(id -un):rw" /dev/kvm; fi
# Use only the hosted SDK's existing licences. No new agreements, accounts or store sign-in.
sdkmanager --install "$image" </dev/null > "$tmp/sdk.log" 2>&1 || { tail -c 700 "$tmp/sdk.log"; exit 1; }
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd -n isolated -k "$image" -d pixel_6 --force
if ! test -s "$ANDROID_AVD_HOME/isolated.ini"; then
 found=$(find "$HOME" -type f -name isolated.ini -print -quit)
 test -s "$found"
 cp "$found" "$ANDROID_AVD_HOME/isolated.ini"
fi
emulator -list-avds | grep -x isolated
adb start-server
emulator -avd isolated -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics -gpu swiftshader -feature -Vulkan -cores 2 -memory 4096 >"$tmp/device.log" 2>&1 &
export EMULATOR_PID=$!
export ANDROID_SERIAL=emulator-5554
timeout 150 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null|tr -d "\r")" = 1 ]; do kill -0 "$EMULATOR_PID" || exit 1; sleep 2; done' || { tail -25 "$tmp/device.log";exit 1; }
adb shell svc power stayon true
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell settings put secure immersive_mode_confirmations confirmed
adb shell settings put system screen_off_timeout 600000
adb shell pm list packages | grep -iE 'talkback|marvin|webview|accessibility' || true
adb shell dumpsys webviewupdate | grep -i 'Current WebView package' || true
adb install "$tmp/test.apk"
if test -f "$RUNNER_TEMP/reader.apk"; then adb install "$RUNNER_TEMP/reader.apk"; fi
node "a11y/android/${TRIAL:-table}.cjs" || { tail -80 "$tmp/device.log"; exit 1; }

#!/usr/bin/env bash
# 시뮬레이터 하나를 만들어 켠다(한국어 · 서울 시각 · 한글 자판). 쓰는 법: simulator.sh iPhone-17
set -euo pipefail
sudo systemsetup -settimezone Asia/Seoul >/dev/null 2>&1 || true
xcodebuild -version
UDID=$(xcrun simctl create dana "com.apple.CoreSimulator.SimDeviceType.$1")
echo "$UDID" > "$RUNNER_TEMP/udid"
sim() { xcrun simctl "$1" "$UDID" "${@:2}"; }
sim boot && sim bootstatus -b
sim spawn defaults write .GlobalPreferences AppleLanguages -array ko-KR
sim spawn defaults write .GlobalPreferences AppleLocale ko_KR
sim spawn defaults write .GlobalPreferences AppleKeyboards -array 'ko_KR@sw=Korean;hw=Automatic' 'emoji@sw=Emoji'
sim spawn defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
sim shutdown && sim boot && sim bootstatus -b
sim status_bar override --time 9:30 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4

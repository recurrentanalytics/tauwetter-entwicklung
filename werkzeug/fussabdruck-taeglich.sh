#!/bin/zsh
# Täglicher Lauf am Mac (launchd, siehe unten): zählt den Fußabdruck neu und pusht nur daten/fussabdruck.json.
# Abschalten: launchctl bootout gui/$(id -u)/com.recurrentanalytics.tauwetter.fussabdruck
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
echo "== $(date '+%F %T')"
git pull --rebase --autostash -q
node werkzeug/fussabdruck.mjs
if git diff --quiet -- daten/fussabdruck.json; then echo "keine Änderung"; exit 0; fi
git commit -q -m "Fußabdruck erneuert" -- daten/fussabdruck.json
git pull --rebase --autostash -q
git push -q
echo "gepusht: $(git log -1 --format=%h)"

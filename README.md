# Tauwetter-Werkstatt

Die Entwicklungsseite von **Tauwetter – Das Hockeyherz von Hannover**: Chronik aller Commits, Galerie der freigegebenen Grafiken, Roadmap, Entscheidungen und wie das Spiel gebaut wird.

- Spiel: https://recurrentanalytics.github.io/Hockey/welt.html · Quellcode: https://github.com/recurrentanalytics/Hockey
- Die Seite ist reines HTML ohne Build-Schritt (`index.html`), die Daten liegen in `daten/` und `bilder/`.

## Aktualisierung

`werkzeug/aktualisieren.mjs` liest einen Checkout des Spiel-Repos (nur lesend) und schreibt `daten/chronik.json`, `daten/galerie.json`, `daten/roadmap.md`, `daten/entscheidungen.md` und die Bilder. Die GitHub Action `.github/workflows/aktualisieren.yml` macht das stündlich.

```bash
node werkzeug/aktualisieren.mjs --spiel ../Hockey
```

## Themen der Chronik

`daten/themen.json` ordnet die Commits bis zum 30.11.2026 den 16 Themen des Linear-Protokolls zu (KRA-9 bis KRA-24). Neuere Commits landen im Thema des Issues, das ihr Text nennt (`KRA-NN`), sonst in der Bahn „Neu, noch keinem Thema zugeordnet“.

## Was nicht auf die Seite kommt

Nur freigegebene Grafiken; Figuren der eigenen Familie (Kind A/B, Eltern, Porträts) sind ausgenommen (`PRIVAT` im Skript). Keine echten Namen, keine Inhalte aus privaten Quellen.

Gepflegt vom Governance-Thread; das Spiel-Repo wird von hier aus nie verändert.

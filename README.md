# Pixelpet – dein Taschen-Haustier im Browser

Ein virtuelles Haustier mit eigenen Figuren, das in Echtzeit lebt – auch wenn die Seite zu ist.
Läuft auf GitHub Pages unter <https://yezun.de/pixelpet/> und nutzt das gemeinsame yezun.de-Konto
([`@yezun/konto`](https://github.com/Yezun-hikari/konto)): angemeldet ist das Haustier auf allen Geräten dabei
und kann Freunde besuchen.

## Was man machen kann

**Wie beim Handheld**
- Ei ausbrüten, Namen geben, großziehen: Baby → Kind → Teenager → Erwachsen → Senior
- 13 Formen: welche dein Haustier wird, hängt von Pflegefehlern und Disziplin ab (plus zwei geheime Formen)
- Füttern (Mahlzeit, Snack), Licht aus zum Schlafen, Putzen, Medizin, Erziehen (Schimpfen bei Launen, Loben)
- Statusseiten: Hunger, Laune, Disziplin, Gesundheit, Alter, Gewicht
- Häufchen, Krankheiten (1–3 Dosen Medizin), Übergewicht, Bauchweh vom Naschen, Schlafenszeiten, Rufe –
  unbeantwortete Rufe sind Pflegefehler; Alter in Jahren (1 Tag = 1 Jahr), Gewicht in Gramm
- Uhr (Taste C, wenn kein Symbol gewählt ist)
- Vier Minispiele: *Wohin?*, *Hoch oder tief*, *Sternenfang*, *Hüpfen*
- Im hohen Alter reist es zu den Sternen und hinterlässt ein Erbe für die nächste Generation

**Mehr als beim Handheld** (damit es nicht nach einer Stunde langweilig wird)
- Münzen aus Spielen, Tagesbonus mit Serie, Erfolgen und Besuchen
- Laden: Essen mit eigenen Wirkungen, Spielzeug, Hüte, Hintergründe
- Lexikon aller entdeckten Formen, 19 Erfolge, Tagebuch und Ahnengalerie
- Tagesstätte: Zeit anhalten, z. B. im Urlaub
- Spielstand herunterladen / laden, installierbar als App (PWA), offline spielbar, Benachrichtigungen, solange die
  Seite geöffnet ist

**Online** (mit bestätigtem yezun.de-Konto)
- Spielstand im Konto, auf allen Geräten synchron (zwei Geräte überschreiben sich nicht gegenseitig)
- Freunde per Benutzername hinzufügen und sie besuchen, wenn sie zu Hause sind: das Haustier geht live hinüber, mit Grüßen, Geschenken und Duellen (einmal am Tag gibt es Münzen und gute Laune – für beide)
- Essen mit einer kleinen Nachricht verschenken
- Freundschaftsstufen (Bekannte → Freunde → Gute Freunde → Beste Freunde) durch Besuche und Geschenke
- Heirat: zwei erwachsene Haustiere befreundeter Spieler ziehen zusammen aus, beide bekommen ein Ei der nächsten Generation
- Benachrichtigungen aufs Handy oder den Rechner, auch wenn Pixelpet geschlossen ist (Hunger, Krankheit, Schlafenszeit,
  Entwicklung, Freundschaftsanfragen, Heiratsanträge); in den Optionen für jedes Gerät einzeln einschaltbar
- Bestenlisten: ältestes Haustier, Generationen, Lexikon, Münzen
- Sichtbarkeit abschaltbar (Optionen)

Ohne Konto läuft alles außer den Online-Funktionen im Browser. Beim ersten Anmelden zieht das Haustier ins Konto um;
gibt es dort schon eins, wird gefragt, welches bleibt.

## Steuerung

| | |
|---|---|
| **A** (oder ←, 1) | nächstes Symbol / nächster Menüpunkt / im Spiel: links |
| **B** (oder →, 2, Enter) | OK / im Spiel: rechts |
| **C** (oder Esc, 3) | zurück |

Symbole und Menüzeilen lassen sich auch direkt antippen; in Spielen die linke bzw. rechte Bildschirmhälfte.

## Benachrichtigungen bei geschlossener Seite

GitHub Pages liefert nur Dateien aus; das Verschicken übernimmt das Supabase-Backend per Web Push:

1. Die Simulation ist deterministisch. Bei jedem Speichern im Konto spielt der Browser eine Kopie des Spiels bis zu sieben
   Tage voraus (`src/game/plan.ts`) und legt die nächsten höchstens 24 Meldungen mit Uhrzeit im Spielstand ab (`state.push`).
   Der Plan gilt nur für genau diese Revision des Spielstands und wird mit der nächsten Aktion ersetzt.
2. Der Schalter in den Optionen fragt nach der Erlaubnis und meldet das Gerät beim Konto an (`src/online/push.ts`, Edge
   Function `tamagotchi-push`). Die Wahl gilt pro Gerät; wird Pixelpet ohne Anmeldung geöffnet, meldet sich das Gerät ab.
   Wer den früheren Schalter (nur bei geöffneter Seite) an hatte, wird nicht von selbst angemeldet, sondern erst nach
   erneutem Einschalten.
3. Der Server verschickt, was fällig ist (`tamagotchi-push-send`); der Service Worker (`public/sw.js`) zeigt es an.

Ohne bestätigtes Konto oder wenn das Backend nicht erreichbar ist, meldet sich nur die geöffnete Seite selbst.
Auf iPhone und iPad muss Pixelpet auf dem Home-Bildschirm liegen und von dort geöffnet werden (ab iOS 16.4).

## Entwicklung

```sh
npm install
cp .env.example .env.local   # optional: URL + anon key des konto-Projekts (öffentliche Werte)
npm run dev                  # http://localhost:5173/pixelpet/
npm test                     # vitest: Simulation, Aktionen, Sync
npm run build                # Typprüfung + Build nach dist/
```

Ohne `.env.local` läuft das Spiel im Offline-Modus (nur Browser).

| Ordner | Inhalt |
|---|---|
| `src/game/` | Regeln und Echtzeit-Simulation (rein, deterministisch, getestet) |
| `src/art/` | Pixelgrafik (eigene Figuren), LCD-Renderer, Szene |
| `src/minigames/` | die vier Minispiele |
| `src/online/` | Konto, Cloud-Spielstand, Push, Freunde/Besuche/Geschenke/Bestenliste |
| `src/ui/` | Gerät, Panel, Dialoge |
| `supabase/README.md` | Beschreibung des Backends; Migrationen und Edge Function selbst liegen im [`konto`-Repo](https://github.com/Yezun-hikari/konto) |

## Deployment

1. Das Backend liegt im `konto`-Repo (siehe [`supabase/README.md`](supabase/README.md)); dessen Workflow
   `supabase.yml` spielt Migrationen und Edge Function ein.
2. Dieses Repo: Settings → Pages → Source **GitHub Actions**.
3. Settings → Secrets and variables → Actions → **Variables**: `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY`
   (dieselben öffentlichen Werte wie im `konto`- und `handwriting`-Repo).
4. Push auf `main` → `.github/workflows/deploy.yml` testet, baut und veröffentlicht unter `https://yezun.de/pixelpet/`.

Das Repo muss öffentlich sein (oder ein Plan mit Pages für private Repos), damit GitHub Pages es ausliefert.

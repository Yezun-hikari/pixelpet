# Backend für Pixelpet – gehört ins `konto`-Repo

Alle Seiten auf yezun.de teilen **ein** Supabase-Projekt, und dessen Migrationen und Edge Functions liegen laut
Konvention im Repo [`Yezun-hikari/konto`](https://github.com/Yezun-hikari/konto) (dessen `supabase.yml` deployt sie).
Die Dateien hier sind deshalb nur die Vorlage zum Übernehmen:

| Datei hier | Ziel im `konto`-Repo |
|---|---|
| `migrations/20261209000000_tamagotchi.sql` | `supabase/migrations/20261209000000_tamagotchi.sql` |
| `functions/tamagotchi-profile/index.ts` | `supabase/functions/tamagotchi-profile/index.ts` |

Zusätzlich in `supabase/config.toml` des `konto`-Repos:

```toml
# Tamagotchi (yezun.de/tamagotchi): publishes the pet profile (confirmed accounts only, name filter).
[functions.tamagotchi-profile]
verify_jwt = true
```

Die Edge Function benutzt `../_server/http.ts` (CORS nur für `https://yezun.de` und localhost) und
`../_shared/profanity.ts` (`checkNickname`) aus dem `konto`-Repo.

## Was die Migration anlegt

| Tabelle / Funktion | Zweck | Zugriff |
|---|---|---|
| `tamagotchi_saves` | ganzer Spielstand (jsonb ≤ 64 KB), `rev` gegen gleichzeitiges Überschreiben von zwei Geräten | eigene Zeile, nur bestätigte Konten |
| `tamagotchi_profiles` | öffentliche Kurzinfo zum Haustier (Freunde, Bestenliste) | alle mit Sitzung lesen (auch Gäste); schreiben nur die Edge Function |
| `tamagotchi_friends` | Freundesliste (einseitig, max. 100) | eigene lesen/löschen; hinzufügen über `tamagotchi_add_friend(username)` |
| `tamagotchi_visits` | ein Besuch pro Besucher, Gastgeber und Tag | nur über `tamagotchi_visit(host)` / `tamagotchi_collect_visits()` |
| `tamagotchi_gifts` | Essen verschenken, max. 5 pro Tag, Briefkasten max. 50 | nur über `tamagotchi_send_gift(...)` / `tamagotchi_claim_gifts()` |

„Bestätigt“ heißt wie bei `handwriting_*`: nicht anonym und `app_metadata.email_verified = true`.
Konto löschen entfernt alles per `ON DELETE CASCADE`.

Getestet gegen PostgreSQL 16 mit nachgebauten Supabase-Rollen (`anon`, `authenticated`, `service_role`) und
`auth.uid()` / `auth.jwt()`: eigene/fremde Spielstände, veraltete Revision, Profil nicht direkt beschreibbar,
Freunde/Besuche/Geschenke inkl. Limits, Gäste und unbestätigte Konten abgewiesen, verborgene Profile, Cascade.

## Grenzen

Der Spielstand wird im Browser berechnet. Wer es darauf anlegt, kann Münzen oder Alter seines eigenen Haustiers
fälschen – das betrifft nur die Bestenliste, nie die Daten anderer. Geschenke sind serverseitig begrenzt.

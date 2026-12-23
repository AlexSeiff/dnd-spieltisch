# Würfelwerk

Ein D&D-Spieltisch mit deutscher Oberfläche: lokal im Browser oder gemeinsam an einem Online-Tisch. React, TypeScript und Vite, Server auf Cloudflare Workers.

## Lokal starten

Voraussetzung: Node.js 24 LTS und npm.

```powershell
cd C:\dev\dnd-spieltisch
npm.cmd ci
npm.cmd run dev
```

Öffne http://127.0.0.1:5173. Der Server lauscht nur auf diesem Gerät. Falls der Port bereits belegt ist, den betreffenden Prozess beenden oder den Port in vite.config.ts ändern.

## Bereits benutzbar

- Übersicht mit eigener Beispielkampagne, drei Helden und drei Höhlengoblins.
- Charaktere anlegen/bearbeiten: Attribute, Übung in Fertigkeiten, RK, Bewegung, TP, temporäre TP und Notizen.
- Attribute und Fertigkeiten direkt würfeln.
- W4 bis W100, freie Formeln wie 2d6+3, Vorteil/Nachteil für W20, geheimer SL-Wurf und Ergebnisverlauf.
- Inventar je Charakter: Suche, Kategorien, eigene Items, Mengen, Ausrüsten, Gewicht und Gold.
- Kampf: Initiative, Runden, aktiver Zug, eigene Monster, Schaden/Heilung, Zustände und Ereignisverlauf.
- Trefferpunkte zwischen Kampf und Charakterbogen synchronisiert.
- Letzte 30 Änderungen je Teilnehmer während der aktuellen Browser-Sitzung rückgängig machen. Spieler nehmen nur eigene Schritte zurück, der Spielleiter den jeweils letzten Schritt am Tisch. Würfe sind endgültig.
- Rasterkarte mit eigenen SVG-Beispielgrafiken, Bildimport (PNG/JPEG/WebP bis 8 MB) und Figuren. Figur auswählen, dann Zielfeld anklicken; alternativ Pfeiltasten.
- Kampagnenname, Kapitel, Sitzung, Begegnungsname und SL-Notizen bearbeiten.
- Automatisches lokales Speichern, JSON-Export und validierter Import mit Vorschau.

## Online spielen

Der Online-Tisch läuft als Cloudflare Worker mit einem Durable Object je Tisch. Er liefert App und Server unter einer Adresse aus. Die GitHub-Pages-Version bleibt rein lokal.

**Einmalig einrichten** (kostenloses Cloudflare-Konto genügt):

```powershell
npx.cmd wrangler login
npm.cmd run deploy
npx.cmd wrangler secret put HOST_KEY
```

`HOST_KEY` ist der Eröffnungscode: Nur wer ihn kennt, kann Tische auf deinem Konto eröffnen. Nimm einen langen, zufälligen Wert. Spieler brauchen ihn nicht. Spätere Versionen veröffentlicht `npm.cmd run deploy`.

**Eine Runde starten**

1. Kampagne lokal vorbereiten oder importieren, dann oben **Online spielen** wählen und den Eröffnungscode eingeben.
2. Unter **Am Tisch** für jeden Helden den Einladungslink kopieren und verschicken. Der Link legt Rolle und Held fest; eine Anmeldung gibt es nicht. Wer den Link hat, spielt den Helden. **Link erneuern** sperrt den alten.
3. Gegner, Karten und Orte zeigst du mit **Alle zeigen** und **Spielern zeigen**. Neue Monster sind vor Kampfbeginn verborgen.

Der Server prüft jede Aktion, würfelt selbst und schickt Spielern nur, was sie wissen dürfen. Nach einem Abbruch verbindet sich die App von selbst. Der Tisch ist eine Kopie der lokalen Kampagne; mit **Exportieren** holst du den Stand zurück. **Tisch auflösen** löscht alle Daten auf dem Server.

**Lokal ausprobieren:** `npm.cmd run dev:online`, dann http://127.0.0.1:8787 mit dem Eröffnungscode `lokal`.

**Daten:** Tische laufen und speichern nur in der EU (Durable-Objects-Jurisdiktion `eu`). Die Tisch-Kennung kann Cloudflare außerhalb protokollieren. Texte und Orte der mitgelieferten Beispielkarten stehen im öffentlichen Quellcode und sind deshalb nur in der Oberfläche verborgen.

## Datenspeicherung und Rollen

Dieser Abschnitt beschreibt die lokale Version.

Alle Daten liegen im localStorage dieses Browsers unter wuerfelwerk.campaign.v1. Keine Anmeldung, kein Backend, keine Live-Synchronisierung. Browserdaten löschen oder ein anderer Browser/Host/Port ergibt einen anderen Spielstand. Regelmäßig als JSON exportieren.

Rückgängig ist auf 30 Schritte begrenzt und wird nicht über Neuladen hinweg gespeichert. Importe überschreiben erst nach Bestätigung den aktuellen Stand; sie sind ebenfalls rückgängig machbar. Importdateien sind auf 16 MB begrenzt.

Die Rollenumschaltung ist eine lokale Bedienvorschau. Spieler können nur ihren eigenen Helden verändern. Die Ansicht blendet SL-Funktionen und geheime Würfe in der Spieleransicht aus, bietet aber keine Sicherheitsgrenze. Spielerdaten liegen weiterhin im gleichen Browser. Ein Wechsel des eigenen Charakters simuliert verschiedene Spieler.

Mehrere Tabs desselben Browsers zeigen denselben Spielstand und übernehmen Änderungen voneinander, zum Beispiel ein Tab als Spielleiter und einer als Spieler. Verschiedene Browser und Geräte werden noch nicht verbunden. Rolle, eigener Charakter, geöffnete Karte und Kampfraster sind persönliche Einstellungen des Tabs und nicht Teil des Spielstands.

Ein nicht lesbarer Spielstand wird zur Seite gelegt und lässt sich über den Hinweis am Seitenanfang herunterladen.

Würfelergebnisse werden lokal über Web Crypto erzeugt.

## Noch geplant

Mehrere eigene Begegnungen und Karten, verborgene Kartenbereiche, Entfernungsmessung, Zauber/Ressourcen, Rettungswürfe, Todesrettungswürfe, Rasten und Levelaufstieg. Zustände sind aktuell Markierungen; Dauer und Regelwirkungen werden manuell verwaltet. Ausrüsten verändert die RK nicht automatisch. Regelbasis und Automatisierungsgrad sind noch festzulegen.

Den vollständigen Entwicklungsplan findest du in [PLAN.md](PLAN.md).

## Prüfen und bauen

```powershell
npm.cmd test
npm.cmd run build:online
npm.cmd run test:online
npm.cmd run build
npm.cmd run preview
```

Die Tests prüfen Würfelformeln und Grenzen, Vorteil/Nachteil, TP-Regeln und Synchronisation, Initiative, Runden und Importvalidierung. Build führt zusätzlich die TypeScript-Prüfung aus. Die statische Ausgabe entsteht in dist/.

## GitHub und GitHub Pages

- Quellcode: https://github.com/AlexSeiff/dnd-spieltisch
- Online spielen: https://alexseiff.github.io/dnd-spieltisch/

1. Jeder Push auf main startet .github/workflows/pages.yml: testen, bauen und dist/ auf GitHub Pages veröffentlichen.
2. Pages ist unter Settings → Pages auf **GitHub Actions** eingestellt.
3. Die Online-Version speichert ihren Spielstand getrennt von localhost im jeweiligen Browser.
4. Pull Requests laufen durch .github/workflows/ci.yml; sie veröffentlichen nichts.

Vite verwendet relative Assetpfade (base: './'). Die App benötigt keine Server-Routen; Pages-Unterverzeichnisse funktionieren. Workflow basiert auf der [offiziellen Vite-Anleitung](https://vite.dev/guide/static-deploy.html#github-pages).

## Projektstruktur

- src/domain/: Datenmodell, Würfel-/Kampflogik, Speicherung und Beispieldaten.
  - actions.ts: alle Spielaktionen, ihre Berechtigungen und Prüfungen. Jede Änderung am Spielstand läuft über applyAction.
  - table.ts und patch.ts: Rückgängig je Teilnehmer.
  - view.ts: was ein Teilnehmer sehen darf. Geheimes wird hier entfernt, nicht in der Oberfläche.
- server/: Cloudflare Worker und Durable Object des Online-Tischs.
- src/online/: Einladungslinks und Verbindung.
- src/hooks/: lokaler Tisch (useLocalTable), Online-Tisch (useOnlineTable) und persönliche Einstellungen (usePrefs).
- src/components/: gemeinsame UI und Rasterkarte.
- src/views/: Übersicht, Charakterbogen, Würfelraum, Inventar und Kampf.
- tests/: Domänentests mit dem eingebauten Node-Test-Runner; tests/online/ spielt eine Runde gegen den lokal gestarteten Server.
- PLAN.md: Produktplan und weitere Etappen.

## Inhalte und Lizenzen

Kampagne, Charaktere, Gegenstandsbeschreibungen und Kartenillustration sind eigene Beispieldaten. Keine offiziellen Logos, Regelbuchtexte oder gekauften Karten enthalten. Fremdinhalte erst nach Prüfung der jeweiligen Lizenz ergänzen. Bibliothekslizenzen stehen in den installierten Paketen; Lucide-Symbole unter ISC. Der eigene Anwendungscode steht unter der [MIT-Lizenz](LICENSE).

## Neue Gestaltung und Karten

- Räumlich gerenderte W4, W6, W8, W10, W12 und W20 rollen mit Drehung, Sprüngen und Schatten über einen Würfelteller. Das Ergebnis wird erst danach angezeigt und gespeichert.
- W100 erscheinen als zwei W10 für Zehner und Einer; 00 + 0 bedeutet 100. Bei großen Würfen werden bis zu sechs Ergebnisse räumlich dargestellt; alle Ergebnisse gehen in die Summe und den Verlauf ein. Freie andere Seitenzahlen nutzen einen beschrifteten Polyeder.
- Auch Würfe aus dem Charakterbogen erhalten eine kleine Würfelanimation. Die Systempräferenz für reduzierte Bewegung wird berücksichtigt.
- Charakterbögen sind als Pergamentrollen mit Holzstäben und Tintenschrift gestaltet.
- Sitzungsnotizen und Charakternotizen verwenden ein Papier-/Notizbuchdesign. Die Handschrift Caveat liegt lokal in public/fonts; die SIL-OFL-Lizenz liegt daneben. Quelle: https://github.com/google/fonts/tree/main/ofl/caveat.
- Der Atlas enthält Weltkarte, Stadtplan, Dungeon und Kampfkarte. Markierte Orte zeigen Beschreibungen; einige führen direkt zur passenden anderen Karte.
- Welt-/Stadt-/Dungeon-Karten lassen sich bis 250 % vergrößern und mit Maus oder Scrollen verschieben. Ein optionales Raster unterstützt die Orientierung.
- Eigene Bilder können die drei Atlaskarten ersetzen (PNG/JPEG/WebP bis 8 MB, lokal auf maximal 2000 Pixel und höchstens 1 Million Zeichen als JPEG umgerechnet, damit vier Karten in den Browser-Speicher passen). Beispielmarkierungen werden dabei ausgeblendet; mit Zurücksetzen kommt die Beispielkarte zurück. Die Kampfkarte verwendet denselben Bildimport.
- Eigene Bilder werden gespeichert und exportiert. Alte Spielstände ohne Atlas bleiben kompatibel; das JSON-Importlimit beträgt jetzt 16 MB. Die verfügbare Kapazität des Browser-Speichers kann früher erreicht sein; Speicherfehler bleiben sichtbar, ein Export ist weiterhin möglich.

Die Karten sind selbst erstellte schematische Beispiele. Eine vollständige Kartenbearbeitung, eigene Ortsmarkierungen, Entfernungsmessung und Sichtfreigabe sind weitere Ausbauschritte.

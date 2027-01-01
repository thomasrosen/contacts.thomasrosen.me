# iPhone: Kontakte, Kalender und Erinnerungen

Für Benutzer: [iPhone und Mac](../connect/iphone.de-DE.md).

## Kontakte (CardDAV)

Personen und Organisationen erscheinen als normales Kontakte-Konto auf dem iPhone (und am Mac) und lassen sich dort bearbeiten.
In der App: Einstellungen → Exportieren → „Kontakte abonnieren…“ (`src/components/AppleSync.tsx`: Erklärung und Profil zum Installieren, das `src/server/profiles.ts` unter `/api/profil/` ausliefert).

- Server `contacts.thomasrosen.me` (`/.well-known/carddav` → `/dav/`), Benutzername = E-Mail-Adresse einer Person im Adressbuch, Passwort = das von ihrem Konto. Änderungen werden dieser Person zugeordnet.
- vCard 3.0 im Apple-Format (bei 4.0 zeigt das iPhone Umlaute falsch an). Lesen und schreiben: Namen, Spitzname, Telefon, E-Mail, Webseite, Adresse, Daten, Online-Profile, erste Notiz, Foto. Nur lesen: Firma/Position (aus der aktuellen Organisation) und alle Verbindungen als „Verwandte Namen“.
- Vom iPhone wird nur der Unterschied zur Version übernommen, die das iPhone hatte (`card_versions`), mit den normalen Operationen aus `ops.ts`.
- Nur, was gerade gilt (`propEnded`, Von und Bis am Eintrag): Alte Nummern, E-Mail-Adressen, Webseiten und Profile stehen als Text am Ende der Notiz, ebenso je Label die Städte aller Adressen außer der, wo jemand jetzt wohnt, und der, wo jemand jetzt arbeitet (`src/model/cardNote.ts`). Organisationen behalten alle Standorte, die es noch gibt.
- Was so angehängt wurde, steht in der gespeicherten Karte noch einmal als `X-CONTACTS-ADDED`. Kommt die Notiz geändert zurück, bleibt es draußen, auch wenn es dort geändert oder gelöscht wurde; nur eigener Text wird übernommen (`ownNote`).
- Löschen am iPhone ist ausgeschaltet (`CARDDAV_DELETES` in `src/server/iphone.ts`): der Kontakt kommt beim nächsten Abgleich zurück.
- Kein Push: das iPhone fragt selbst nach (beim Öffnen der Kontakte-App und alle paar Minuten bis stündlich).

## Termine (CalDAV)

Termine mit einem genauen Tag erscheinen als Kalender „Termine“ in Apples Kalender-App und lassen sich dort bearbeiten, verschieben und anlegen.
In der App: Einstellungen → Exportieren → „Termine und Tasks abonnieren…“. Anmeldung wie bei den Kontakten.

- Server `/.well-known/caldav` → `/caldav/principal/` (ohne diese Weiterleitung lässt sich der Account gar nicht einrichten). `src/server/caldav.ts` spricht das Protokoll, `src/model/caldav.ts` übersetzt in beide Richtungen, `src/server/iphone.ts` speichert (`events`, `event_versions`, `event_extras`).
- Wie bei den Kontakten wird nur der Unterschied zur Version übernommen, die das iPhone hatte.
- Zeiten sind die Uhrzeit am Ort und gehen ohne Zeitzone raus. Ohne Ende ist ein Termin auf dem iPhone eine Stunde lang; in der App bleibt das Ende offen, auch wenn er verschoben wird. „≈“ kennt der Kalender nicht.
- Subtermine sind eigene Termine: „Einlass (Winterfest)“. Ort und Leute kommen vom Haupttermin, solange sie keine eigenen haben. Wird der Haupttermin auf dem iPhone verschoben, bleiben sie stehen.
- Teilnehmer = wer dabei war. Der Server verschickt nie etwas. Wer keine E-Mail-Adresse hat, bekommt eine Ersatzadresse `vorname.nachname+<id>@contacts.thomasrosen.me`, die nur die Teilnehmersuche des Kalenders kennt. Adressen, die niemandem gehören, bleiben am Termin (`guestEmail`) und lassen sich dort zuordnen; bekommt ein Kontakt die Adresse, passiert das von selbst.
- Organisator ist in Apples Kalender immer, wem der Kalender gehört, sonst sperrt das iPhone den Termin. Der Veranstalter aus der App steht dort nicht. Wer einen Termin auf dem iPhone anlegt, war auch dabei (in der App entfernbar).
- Was die App nicht kennt (Hinweise, Wegzeit, Link, Apples Kartenverweis), hebt der Server auf und gibt es zurück, Hinweise nur an die Person, die sie gesetzt hat.
- Serientermine bleiben auf dem iPhone eine Serie, in der App hat der Termin nur sein erstes Datum (`rrule`), die Kalenderansichten zeigen alle.
- Löschen ganzer Termine auf dem iPhone ist ausgeschaltet: der Termin kommt beim nächsten Abgleich zurück. Einzelne Daten einer Serie lassen sich löschen.

## Tasks (CalDAV, Apples Erinnerungen)

Alle [Tasks](tasks.md) stehen im selben Account als zweite Sammlung `/caldav/kalender/tasks/`, die nur `VTODO` annimmt. Daran erkennt das iPhone, dass sie in die Erinnerungen gehört. Übersetzt wird in `src/model/reminders.ts`, gespeichert wie die Termine (`Shelf` in `src/server/iphone.ts`: `tasks`, `task_versions`, `task_extras`).

- Hin und zurück: Titel, Beschreibung (die erste Notiz), „Fällig“, erledigt. Auch hier zählt nur der Unterschied zur Version, die das iPhone hatte
- Ein Datum ohne genauen Tag geht nicht hin. Es bleibt in der App, solange dort nichts eingetragen wird
- Unter-Tasks zeigt die Erinnerungen-App bei CalDAV nur nebeneinander. Deshalb „Teig kneten (Kuchen backen)“; `RELATED-TO` sagt es Programmen, die es verstehen
- Mit Uhrzeit bekommen die Verantwortlichen einen Hinweis zu dieser Zeit, ohne Verantwortliche alle. Die Tasks selbst sehen immer alle. Wer dort etwas anderes einstellt, bekommt das zurück, solange „Fällig“ gleich bleibt (`OwnAlarms`)
- Kategorien und Termine kommen nicht mit. Priorität, Link und Wiederholung hebt der Server auf und gibt sie zurück; die App selbst wiederholt nichts
- Löschen ist ausgeschaltet wie bei den Terminen
- Auf einem echten iPhone noch nicht getestet

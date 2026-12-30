# Desktop-App für Mac und Windows

Electron: ein Fenster mit der Webseite selbst (offline wie im Browser durch den Service Worker), ein Symbol in der Menüleiste und das [Archiv](archive.md) als eigener Prozess. Ohne Fenster läuft sie weiter und ist nicht im Dock. Alles wird in der Webversion eingestellt („Server“, `src/components/ServerSettings.tsx`, die Seite dieses Computers in `DesktopSettings.tsx`), auch alles aus der YAML-Datei, beim ersten Start als Erstes: zuerst dieser Computer, dann beliebig viele weitere Server. Bei ihrem eigenen Server meldet sie sich ohne Passwort an, mit einem Schlüssel, der bei jedem Start neu ist.

- **Selten neu gebaut:** Fest in der App stehen nur Electron, `desktop/shell.cjs` und ein kleines Swift-Programm für Vorschauen (HEIC, RAW, Filme, PDF), Apples KI-Modell und das Auswerfen von Festplatten (`desktop/mac`). Menüs, Fenster und Server (`src/desktop`, `src/archive`) sind drei Dateien, die `scripts/desktop.ts` bei jedem Bauen der Webseite nach `/desktop/` legt.
- **Neue Versionen:** `src/desktop/updates.ts` sieht beim Start, alle 6 Stunden und immer, wenn auch die App nach ihrer sucht, in `/desktop/latest.json` nach. Geladen, mit den Prüfsummen verglichen und gestartet wird erst, wenn jemand unter „Benachrichtigungen“ oder im Hinweis auf „Aktualisieren“ drückt. App und Server sind dabei ein Update mit einem Knopf (`takeUpdate` in `appUpdate.ts`). Erst lädt der Server, dann startet alles neu, auch mit der neuen Seite. Lädt er nicht, kommt trotzdem die neue Seite, und er steht weiter als Update da. Startet eine Version zweimal nicht, nimmt `shell.cjs` wieder die davor.
- Braucht eine neue Version mehr, als ältere Apps können, `SHELL` in `desktop/shell.cjs` und `scripts/desktop.ts` erhöhen: Dann bittet die App, sie neu zu laden.
- `npm run build:desktop` baut sie nach `dist-app`. `deploy.yml` tut das nur, wenn sich etwas ändert, das sie nicht selbst laden kann (`scripts/appKey.ts`: Electron, `desktop/shell.cjs`, `desktop/build.mjs`, `desktop/mac`, das Icon). Dann wartet die Website etwa 3 Minuten darauf, und beides erscheint zusammen: erst die App als Release (`mac-app`, `windows-app`), gleich danach die Website. Ältere Apps gehen weiter und sagen, dass es eine neue gibt
- Vorher probiert GitHub sie im Pull Request auf einem Mac aus (Actions, „Mac“), auch nur dann. Nach Änderungen an `src/desktop` reicht `desktop/test.mjs` auf dem eigenen Rechner oder „Mac“ von Hand
- Ihre Einstellungen liegen weiter unter „Contacts Archiv“, wie sie in Version 1.1.0 hieß
- Sie ist nicht bei Apple beglaubigt: Beim ersten Öffnen in den Systemeinstellungen unter „Datenschutz & Sicherheit“ auf „Dennoch öffnen“.

In der App stehen unter „Server“ immer beide zum Herunterladen, je als Link zu ihrem eigenen Release auf GitHub.

**Windows** (64 Bit): dieselbe App, `npm run build:windows` baut sie auf einem Windows-Rechner mit [NSIS](https://nsis.sourceforge.io) nach `dist-app`, mit dem Installer `dist-installer/Contacts.exe`.

- Der Installer (`desktop/windows/installer.nsi`) fragt nichts und braucht keine Adminrechte: Die App liegt danach unter `%LOCALAPPDATA%\Programs\Contacts`, mit Eintrag im Startmenü und auf dem Desktop. Eine laufende App bittet er vorher, sich zu beenden (`Contacts.exe --quit`). Einstellungen und Adressbuch liegen unter `%APPDATA%\Contacts Archiv` und bleiben auch beim Deinstallieren.
- Mac und Windows haben je einen eigenen Schlüssel (`node scripts/appKey.ts . win32`): Was nur in `desktop/windows` oder nur in `desktop/mac` steht, baut die andere App nicht neu. `desktop/build.mjs` weiß deshalb nichts von Windows, Icon und Schlüssel setzt `desktop/windows/build.mjs` danach.
- Das Symbol steht neben der Uhr (farbig, `tray-color.png`), ein Klick öffnet das Fenster, die rechte Maustaste das Menü. „Beim Anmelden öffnen“ startet sie mit `--quiet` ohne Fenster.
- Windows hat kein `openssl`: Das Zertifikat für HTTPS schreibt `selfSigned` in `src/archive/certificate.ts` selbst, mit demselben Inhalt.
- Was es dort nicht gibt: Vorschauen von HEIC, RAW und Filmen macht nicht der Server, sondern wie im Browser das Gerät. Eine Festplatte lässt sich erst auswerfen, wenn der Server pausiert oder die App beendet ist. „Safari den Zugriff erlauben“ braucht es dort nicht.
- GitHub probiert sie im Pull Request auf Windows aus (Actions, „Windows“), samt Installer (NSIS kommt dort mit `choco install nsis`); der Installer liegt dort 7 Tage zum Ausprobieren. Icon und Symbol zeichnet `npm run app-icon`.
- Sie ist nicht signiert: Beim ersten Start des Installers auf „Weitere Informationen“ und „Trotzdem ausführen“.

Geprüft in `tests/model/archive.test.ts` und `desktop/test.mjs` (die fertige App), immer gegen eine eigene Cloud auf demselben Rechner.

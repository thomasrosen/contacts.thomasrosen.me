# Tasks

Für Benutzer: [Tasks](../basics/tasks.de-DE.md).

## Daten (`src/model/tasks.ts`)

- Ein Eintrag der Art `task`, mit den üblichen Props: `title`, `note` (die Beschreibung, dieselbe wie Notizen und Texte, deshalb auch ein Dokument), `date` mit den Bezeichnungen „Erstellt“ und „Fällig“ (`approx` wie überall), `orgCategory` (Kategorien mit `usedFor` `task`), `event` je Termin
- `assignee` je verantwortlicher Person. Ein Unter-Task ohne eigene gehört denen des nächsten Tasks darüber, der welche hat (`responsibleFor`); angezeigt und geändert werden nur die eigenen (`assigneesOf`)
- `done` ist der Zeitpunkt des Abhakens (ISO, UTC). Fehlt er, ist der Task offen
- `partOf` macht ihn zum Unter-Task. Ein Kreis kann nur entstehen, wenn zwei Geräte gleichzeitig ändern: Dann gilt der mit der ersten ID als der obere (`mainTaskOf`)
- Abhaken nimmt offene Unter-Tasks mit demselben Zeitpunkt mit. Nur die mit genau diesem Zeitpunkt gehen beim Öffnen wieder auf
- Löschen nimmt Unter-Tasks mit, Zurückholen bringt die zurück, die in derselben Sekunde gelöscht wurden
- „Überfällig“ heißt: Der letzte Moment, den das Datum meinen kann, ist vorbei (`dueBy`), mit „≈“ später
- Ein neuer Task ohne Inhalt verschwindet beim Verlassen (`isEmptyTask`)

## Oberfläche (`src/components/tasks`)

- `src/components/tasks/TasksView.tsx`: die Ansicht, als Liste nach `TASK_TIMES` oder in Spalten. Ein Unter-Task steht unter seinem Task, in den Spalten nur mit eigener Kategorie einzeln (`ownTasks`)
- Ziehen zwischen Spalten tauscht genau die Kategorie der Spalte, aus der er kommt (`moveTaskLabel`), alle anderen bleiben
- Abgehaktes bleibt gut zwei Sekunden stehen, damit man es zurücknehmen kann (`useJustTicked` in `src/components/tasks/parts.tsx`)
- `src/components/tasks/TaskPage.tsx`: die Seite. `src/components/tasks/TasksGroup.tsx`: die Tasks eines Termins und die einer Person

## API und iPhone

- `create_task` und `change_task` in `src/api/actions/tasks.ts`. Die Rechte sind die der Termine (`events`): Bestehende Schlüssel dürfen damit dasselbe wie bei Terminen
- Abgleich mit Apples Erinnerungen: [iPhone](iphone.md)

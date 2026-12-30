# Organisationen

Für Benutzer: [Organigramme](../basics/org-charts.de-DE.md), [Personen und Organisationen](../basics/people.de-DE.md).

## Unterorganisationen und Abteilungen

„Stadtchor Nord gehört zu Stadtchor“ ist eine Verbindung wie jede andere, mit einer Kategorie der Art `part-of` (von der anderen Seite gelesen `umbrella`). Sie wird einmal gespeichert und steht bei beiden (`src/components/OrgStructure.tsx`, Modell in `src/model/orgTree.ts`).

- Was die untere ist („Landesverband“, „Tochterfirma“), ist die Rolle der Verbindung. Von und Bis gehen auch
- Für alles Lose gibt es „gehört zusammen mit“ (Art `together`), hinzugefügt über „Feld hinzufügen“
- Eine Abteilung ist eine Organisation mit `orgKind: department`, die zu einer anderen gehört. Was von beidem es ist, stellt man an der Verbindung oder an der Organisation unter „Art“ ein
- Wer mit einer Unterorganisation verbunden wird, bekommt die Organisationen darüber zum Antippen angeboten, nie still eingetragen
- Rollen werden in dieser Reihenfolge vorgeschlagen: aus derselben Organisation, aus denen darüber und darunter, dann alle anderen
- Bekommt eine Organisation ein Datum „Aufgelöst“, fragt die App, ob die laufenden Rollen dort am selben Tag enden sollen. Verbindungen zu anderen Organisationen bleiben
- „Experience“ einer Person (`src/components/Experience.tsx`, `src/model/experience.ts`): oben, was zuletzt angefangen hat. Unterorganisationen und Abteilungen stehen als Zeitstrahl unter der Organisation darüber, sobald die Person mit mindestens zwei davon verbunden ist

## Rollen

Die Rolle einer Verbindung ist freier Text. Was dahintersteckt, sagt die Art der Rolle: ein Ding der Art `role` mit `label` und `roleType` (`src/model/roles.ts`), zugeordnet über den Namen, Groß- und Kleinschreibung egal. Sie gilt für alle, die die Rolle haben.

- Die Arten sind fest (`ROLE_TYPE_GROUPS`: Leitung, Kontakt, Aufgaben, Beauftragte, Gremien und Ämter). Die unter „Leitung“ stehen in der Organisation und im Organigramm oben
- Einstellungen > Kategorien > „Rollen“ (`src/components/Roles.tsx`): umbenennen (überall), Art, löschen, neue anlegen. Dieselbe Auswahl steht an der Verbindung unter der Rolle
- Die Kategorie sagt nichts über Leitung. Die frühere Kategorie „leitet“ wurde einmalig in „ist Mitglied von“ mit der Rolle „Leitung“ umgewandelt (`src/model/leadRoles.ts`)

## Organigramm

`src/components/OrgChart.tsx`, Aufbau und Positionen in `src/model/orgChart.ts`. Für jede Organisation ohne eine darüber gibt es eines, sobald sie eine Unterorganisation, eine Abteilung oder jemanden in der Leitung hat.

- Jede Organisation ist eine Karte mit ihren Personen, die Leitung oben in einem eigenen Abschnitt. Sind es mehr als sechs, stehen die übrigen unter „weitere Personen“. Wer keine eigene Rolle hat und auch in etwas darunter ist, steht erst dort
- Es geht immer von oben nach unten: Abteilungen und Unterorganisationen stehen nebeneinander unter ihrer Organisation, mehr als sechs ohne etwas darunter in mehreren Reihen
- Andere Verbindungen zwischen zwei Organisationen darin sind gestrichelte Linien. Alle Linien halten zueinander und zu den Karten denselben Mindestabstand, dafür rücken die Reihen auseinander
- Gehört eine Organisation zu mehreren, steht sie einmal da, mit „auch bei …“
- „Ansicht“: Personen, Frühere (Aufgelöstes und vergangene Rollen, blass und gestrichelt), lose Verbindungen
- „Mich finden“ zeigt alle Stellen, an denen man vorkommt. Verschieben und Zoomen wie im Stammbaum (`src/hooks/usePanZoom.ts`)

## Rechtsform

`src/components/OrgDetails.tsx`: Rechtsform und gemeinnützig (ja, nein, unbekannt).

- Die Rechtsform ist ein ELF-Code nach ISO 20275 (Liste der GLEIF, Version 1.6), etwa `2HBR` für die deutsche GmbH. Angeboten werden alle deutschen und die üblichen aus 32 weiteren europäischen Ländern und acht US-Bundesstaaten (`src/model/legalForms.ts`). Eigenes bleibt als Text stehen
- „Keine Rechtsform“ ist `9999`, leer heißt unbekannt
- Gemeinnützig ist in Deutschland ein Steuerstatus: Eine gGmbH ist als GmbH und gemeinnützig gespeichert, nur unter dem Namen steht „gGmbH“

## Aufräumen

Benachrichtigungen > „Organisationen“ (`src/components/OrgCleanup.tsx`, `src/model/orgCleanup.ts`): unklare Verbindungen zwischen Organisationen genauer machen (gehört zu, in welche Richtung, oder gehört zusammen mit), doppelte Verbindungen entfernen (auch „Berlin gehört zu Europa“, wenn das schon über Deutschland gilt) und Organisationen mit gleichem Namen zusammenführen (Rechtsform, Groß- und Kleinschreibung und Punkte zählen nicht).

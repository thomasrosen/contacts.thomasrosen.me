---
about: Comment s’écrit une transcription, avec le temps et qui parle.
words: transcription, transcrire, écrire, format, voix, temps, horodatage, sous-titres, audio, compte rendu, interview
tools: add_transcript, add_file, change_media, name_speaker
see: recordings, markdown, mentions
---
# Transcriptions

Une transcription est un [document](help:markdown) à part qui appartient à un enregistrement ou une vidéo. C’est une liste. Devant chaque entrée se trouve l’endroit dans l’enregistrement, puis en gras qui parle :

```
- 0:04 **Mira:** Quel plaisir de vous voir ici.
- 0:09 **@{k7Rm2xP|Jonas}:** Merci pour l'invitation.
- 1:02:15 **Voix 3:** Encore du thé pour quelqu'un ?
```

- **Temps :** minutes et secondes, à partir d’une heure `1:02:15`. Le toucher fait écouter cet endroit
- **Nom :** en gras avec deux-points. Il peut être [associé](help:mentions) à une personne
- Temps ou nom peuvent manquer
- Le texte intermédiaire qui n’est pas une liste reste un texte à part
- Les lignes suivantes d’une entrée sont en retrait de deux espaces

Commence une nouvelle ligne quand une autre personne parle, sinon toutes les 30 secondes environ.

Qui est mentionné par son nom complet dans une nouvelle transcription y est [associé](help:mentions) aussitôt. Dans les anciennes, « Associer tous les sûrs » aide.

## Suivre mot à mot

Si un modèle sur un [serveur à soi](help:servers) a écrit la transcription, le mot en train d’être dit s’allume à l’écoute. Cela marche encore quand des mots ont été corrigés. Dans celles écrites à la main, seule l’entrée est marquée.

## Voix inconnues

« Voix 1 » et « Voix 2 » sont des voix sans nom. Au-dessus de la transcription, l’app demande qui c’est et change ensuite le nom partout.

## Ancien format

Avant, c’étaient des paragraphes comme `[1:12 Mira] Texte`. Ils valent toujours et n’ont pas à être changés.

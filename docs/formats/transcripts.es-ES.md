---
about: Cómo se escribe una transcripción, con la hora y quién habla.
words: transcripción, transcribir, escribir, formato, hablante, tiempo, marca de tiempo, subtítulos, audio, acta, entrevista
tools: add_transcript, add_file, change_media, name_speaker
see: recordings, markdown, mentions
---
# Transcripciones

Una transcripción es un [documento](help:markdown) propio que pertenece a una grabación o un vídeo. Es una lista. Delante de cada entrada está el momento de la grabación, luego en negrita quién habla:

```
- 0:04 **Mira:** Qué bien que estéis aquí.
- 0:09 **@{k7Rm2xP|Jonas}:** Gracias por la invitación.
- 1:02:15 **Hablante 3:** ¿Alguien quiere más té?
```

- **Tiempo:** minutos y segundos, a partir de una hora `1:02:15`. Un toque reproduce ese momento
- **Nombre:** en negrita con dos puntos. Se puede [vincular](help:mentions) con una persona
- El tiempo o el nombre pueden faltar
- El texto intermedio que no es lista queda como texto propio
- Las demás líneas de una entrada van sangradas con dos espacios

Empieza una línea nueva cuando habla otra persona, si no, cada 30 segundos más o menos.

A quien una transcripción nueva menciona con su nombre completo se le [vincula](help:mentions) al momento. En las antiguas ayuda “Vincular todos los seguros”.

## Leer palabra por palabra

Si un modelo en un [servidor propio](help:servers) escribió la transcripción, al reproducir se ilumina la palabra que se dice. Sigue funcionando aunque se corrijan palabras. En las escritas a mano solo se marca la entrada.

## Hablantes desconocidos

“Hablante 1” y “Hablante 2” son voces sin nombre. Encima de la transcripción la app pregunta quiénes son y cambia entonces el nombre en todas partes.

## Formato antiguo

Antes eran párrafos como `[1:12 Mira] Texto`. Siguen valiendo y no hay que cambiarlos.

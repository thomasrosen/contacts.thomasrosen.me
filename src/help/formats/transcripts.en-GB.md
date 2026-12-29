---
about: How a transcript is written, with the time and who is speaking.
words: transcript, write, format, speaker, time, timestamp, subtitles, audio, minutes, interview
tools: add_transcript, add_file, change_media, name_speaker
see: recordings, markdown, mentions
---
# Transcripts

A transcript is a [document](help:markdown) of its own that belongs to a recording or video. It is a list. Before each entry is the spot in the recording, then in bold who is speaking:

```
- 0:04 **Mira:** Lovely that you are here.
- 0:09 **@{k7Rm2xP|Jonas}:** Thank you for having me.
- 1:02:15 **Speaker 3:** Anyone for more tea?
```

- **Time:** minutes and seconds, from an hour on `1:02:15`. A tap plays that spot
- **Name:** bold with a colon. It can be [linked](help:mentions) to a person
- Time or name can be missing
- Text in between that is no list stays text of its own
- Further lines of an entry are indented by two spaces

Start a new line when somebody else speaks, otherwise about every 30 seconds.

Whoever a new transcript mentions by their whole name is [linked](help:mentions) in it right away. In older ones use “Link All Sure Ones”.

## Reading along word by word

If a model on a [server of your own](help:servers) wrote the transcript, the word that is being said lights up while playing. This still works after words were corrected. In transcripts written by hand, only the entry is marked.

## Unknown speakers

“Speaker 1” and “Speaker 2” are voices without a name. Above the transcript the app asks who they are and then changes the name everywhere.

## Older format

It used to be paragraphs like `[1:12 Mira] Text`. They still count and don’t have to be changed.

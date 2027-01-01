---
about: Which files the app shows, reads and searches.
words: syntax, colours, file, document, PDF, Excel, Word, ZIP, JSON, YAML, XML, HTML, log, code, file type, format, upload, size, file extension
tools: add_file, get_media, list_media, write_text, replace_text, get_mentions
see: views, stacks, markdown, tables, transcripts, mentions
---
# Files

The [view](help:views) “Files” shows everything in the library, also photos, videos and recipes. They lie on [stacks](help:stacks). Add files with the plus or drag them into the window. Every type of file can be kept. What the app can do with it:

| Type of file | View | Search inside | Change |
| --- | --- | --- | --- |
| Text, Markdown | yes | yes | yes |
| JSON, YAML, XML, HTML, logs, code | as text with colours | yes | no |
| CSV, TSV | as a table | yes | yes |
| Excel (.xlsx) | first sheet as a table | no | no |
| PDF | yes | yes, scanned ones too | no |
| Word (.docx), OpenDocument (.odt) | only the text | yes | no |
| Photo, video | yes | text in the picture | turn |
| Recording | play | its transcript | no |
| anything else | download and open | no | no |

More about: [texts](help:markdown), [tables](help:tables), [recordings](help:recordings).

## Good to know

- Large files are shown and searched completely: up to 200 MB are shown, the first 12 million characters are searched
- Text files over 1 MB can only be viewed, not changed
- A file with an unknown ending shows its text if it holds only text
- People whose whole name is in a document are linked with it by themselves. Others are under “Mentioned in the Text” to confirm
- Below every text is what it belongs to, who wrote it and when, and which [area](help:areas) it is in
- If a document mentions another, you can [link](help:mentions) them. The one mentioned then shows “Appears In”
- Several people can edit texts and CSV tables at once. Earlier versions stay
- A file can be the [source](help:sources) of a detail
- A connected AI can add files of up to 5 MB

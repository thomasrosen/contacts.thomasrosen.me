import { tr } from '@/i18n'
import { useRef } from 'react'
import { removeMark } from '@/model/comments'
import { isCode, isNote, type Media } from '@/model/media'
import { languageOf } from '@/model/codeInks'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { MAX_WRITTEN } from '@/model/writtenText'
import { useComments } from '../comments/spots'
import { useUi } from '@/state/ui'
import { showPhoto } from '../photo/open'
import { newComment, showComments } from '../comments/commenting'
import { timeText } from './format'
import { PlainFile } from './PlainFile'
import { seedOf, TextEditor } from './TextEditor'
import { WavePlayer, type Player } from './WavePlayer'

/** A text document: written in right away. The recording it is the transcript of plays above it. JSON, YAML, logs and code stand there as they are. */
export function TextView({ m, side }: { m: Media; /** in the side pane */ side?: boolean }) {
  useMediaVersion()
  const recording = m.props.transcriptOf ? mediaOf(m.props.transcriptOf) : undefined, there = recording && !recording.deletedAt ? recording : undefined
  const heard = there?.mime.startsWith('audio/') ? there : undefined
  const player = useRef<Player>(null), comments = useComments(m.id)
  const code = isCode(m)
  // also what is too long to be written in
  if (!m.props.written && (code || m.size > MAX_WRITTEN)) return <PlainFile m={m} side={side} />
  return (
    <>
      {heard && (
        <div className="mx-auto mb-4 max-w-3xl">
          <WavePlayer m={heard} ref={player} small />
        </div>
      )}
      <TextEditor
        id={m.id}
        plain={side}
        note={isNote(m)}
        raw={code}
        language={code ? languageOf(m) : undefined}
        placeholder={tr('common.text')}
        seed={m.props.written ? undefined : seedOf(m)}
        transcript={!!m.props.transcriptOf}
        {...(there && !heard ? { onPlay: (start: number) => (useUi.getState().set({ docSpot: { media: there.id, start, play: true } }), showPhoto(there.id, { list: [there.id] })) } : {})}
        {...(heard ? { onPlay: (s: number) => player.current?.play(s), stamp: () => timeText(player.current?.now() ?? 0) } : {})}
        // the sign of a note would break the file
        onMark={code ? undefined : (mark, at, isNew) => {
          const ids = comments.filter((c) => c.at.mark === mark).map((c) => c.m.id)
          if (isNew || !ids.length) newComment({ on: m.id, mark }, at, () => void removeMark(m.id, mark))
          else showComments(ids, at)
        }}
      />
    </>
  )
}

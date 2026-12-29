import { CircleUser, Sparkles } from '@/components/icons'
import { MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { tr } from '@/i18n'
import { hasPicture, type Media } from '@/model/media'
import { getThing, kindOf } from '@/model/ops'
import { choosePhotoAlone, isPinned, profileMedia, setProfilePhoto } from '@/model/profilePhoto'
import { KIND } from '@/model/schema'

/** In every menu about somebody on a photo: makes it their profile picture, or lets go of it when it was chosen before. */
export function ProfilePhotoItem({ m, id, onFail }: { m: Media; id: string; onFail: (message: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const t = getThing(doc, id), kind = kindOf(t)
  if (kind === KIND.person && isPinned(t) && profileMedia(t) === m.id)
    return (
      <MenuItem onClick={() => void choosePhotoAlone(doc, id)}>
        <Sparkles /> {tr('photoViewer.profile-automatic')}
      </MenuItem>
    )
  if (!hasPicture(m) || (kind !== KIND.person && kind !== KIND.org)) return null
  return (
    <MenuItem
      onClick={() => {
        onFail('')
        void setProfilePhoto(doc, user, id, m.id).catch((err: Error) => onFail(err.message))
      }}
    >
      <CircleUser /> {tr('common.use-as-profile')}
    </MenuItem>
  )
}

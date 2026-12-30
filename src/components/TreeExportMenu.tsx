import { GlassButton } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { Contrast, Download, FileText, Loader, Moon, Sun } from '@/components/icons'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import type { TreeLayout } from '@/model/familyTree'
import { download, fileSafe } from '@/lib/download'
import { floatPill } from './MainViewSwitch'
import { MenuHelp } from './Help'

/** What there is to save, and what the file is called after the name of the family. */
const FILES = {
  pdf: { label: 'PDF', Icon: FileText, end: '.pdf' },
  contrast: { label: tr('treeExport.high-contrast'), Icon: Contrast, end: `-${tr('treeExport.end-contrast')}.pdf` },
  light: { label: tr('treeExport.light'), Icon: Sun, end: `-${tr('treeExport.end-light')}.jpg` },
  dark: { label: tr('treeExport.dark'), Icon: Moon, end: `-${tr('treeExport.end-dark')}.jpg` },
}

/** Save the family tree as it is drawn (all of it) as a file. */
export function TreeExportMenu({ layout }: { layout: TreeLayout }) {
  const { doc, compact } = useApp()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const save = async (as: keyof typeof FILES) => {
    setBusy(true)
    setFailed('')
    try {
      // only loaded when somebody wants a file
      const { sceneOf } = await import('@/treeExport/scene')
      const scene = sceneOf(doc, layout)
      const file = as === 'light' || as === 'dark' ? await (await import('@/treeExport/image')).treeJpeg(scene, as) : await (await import('@/treeExport/pdf')).treePdf(scene, as === 'pdf' ? 'light' : 'contrast')
      download(fileSafe(scene.title) + FILES[as].end, file, file.type)
    } catch (e) {
      console.error(e)
      setFailed(tr('treeExport.failed'))
    }
    setBusy(false)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<GlassButton className={cn(floatPill, compact && 'w-12 shrink-0 px-0')} title={failed || tr('common.export')} disabled={busy} />}>
        {busy ? <Loader className="animate-spin" /> : <Download />}
        {!compact && (failed || tr('common.export'))}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {(Object.keys(FILES) as (keyof typeof FILES)[]).map((as) => {
          const { label, Icon } = FILES[as]
          return (
            <MenuItem key={as} onClick={() => save(as)}>
              <Icon /> {label}
            </MenuItem>
          )
        })}
        <MenuHelp id="family" />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

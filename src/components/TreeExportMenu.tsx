import { Download, FileText, Loader2, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import type { TreeLayout } from '@/model/familyTree'
import { download, fileSafe } from '@/model/vcard'
import { floatPill } from './MainViewSwitch'

/** Save the family tree as it is drawn (all of it) as a file. */
export function TreeExportMenu({ layout }: { layout: TreeLayout }) {
  const { doc, compact } = useApp()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const save = async (as: 'pdf' | 'light' | 'dark') => {
    setBusy(true)
    setFailed('')
    try {
      // only loaded when somebody wants a file
      const { sceneOf } = await import('@/treeExport/scene')
      const scene = sceneOf(doc, layout)
      const file = as === 'pdf' ? await (await import('@/treeExport/pdf')).treePdf(scene) : await (await import('@/treeExport/image')).treeJpeg(scene, as)
      const name = `${fileSafe(scene.title)}${as === 'pdf' ? '' : as === 'dark' ? '-dunkel' : '-hell'}`
      download(`${name}.${as === 'pdf' ? 'pdf' : 'jpg'}`, file, file.type)
    } catch (e) {
      console.error(e)
      setFailed('Export fehlgeschlagen')
    }
    setBusy(false)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="secondary" className={cn(floatPill, compact && 'w-12 shrink-0 px-0')} title={failed || 'Exportieren'} disabled={busy} />}>
        {busy ? <Loader2 className="animate-spin" /> : <Download />}
        {!compact && (failed || 'Exportieren')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        <DropdownMenuItem onClick={() => save('pdf')}>
          <FileText /> PDF (A4)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => save('light')}>
          <Sun /> JPG hell
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => save('dark')}>
          <Moon /> JPG dunkel
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

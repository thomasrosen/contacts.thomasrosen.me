import { tr } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/** Asks once more before something is done. */
export function ConfirmDialog({ open, title, text, action, onConfirm, onClose }: { open: boolean; title: string; text?: string; action: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} className="max-w-72 gap-5 rounded-3xl p-5 text-center sm:max-w-72">
        <div className="space-y-1.5">
          <DialogTitle className="font-semibold">{title}</DialogTitle>
          {text && <DialogDescription>{text}</DialogDescription>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="h-11 rounded-full" onClick={onClose}>
            {tr('common.cancel')}
          </Button>
          <Button
            className="h-11 rounded-full bg-destructive text-white hover:bg-destructive/90"
            onClick={() => {
              onClose()
              onConfirm()
            }}
          >
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

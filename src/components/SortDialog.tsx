import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { tr } from '@/i18n'

/** Before the folders somebody made are replaced: it only goes on with a yes. */
export const SortDialog = ({ open, onNo, onYes }: { open: boolean; onNo: () => void; onYes: () => void }) => (
  <Dialog open={open} onOpenChange={(o) => o || onNo()}>
    <DialogContent className="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>{tr('desktop.sort-title')}</DialogTitle>
        <DialogDescription>{tr('archive.sort-about')}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onNo}>
          {tr('common.no')}
        </Button>
        <Button type="button" onClick={onYes}>
          {tr('desktop.sort-yes')}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
)

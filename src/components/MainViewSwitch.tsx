import { Check, ChevronDown, Globe2, Network } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp, type MainView } from '@/context'
import { cn } from '@/lib/utils'

export const MAIN_VIEWS: { key: MainView; title: string; hint: string; icon: typeof Network }[] = [
  { key: 'graph', title: 'Graph', hint: 'Wer mit wem verbunden ist', icon: Network },
  { key: 'map', title: 'Karte', hint: 'Wer wo wohnt und arbeitet', icon: Globe2 },
]

/**
 * Graph or map: a dropdown. In the list it also hides the list (as the old "Graph" button did),
 * so the chosen view gets the whole window.
 */
export function MainViewSwitch({ hideList, className }: { hideList?: boolean; className?: string }) {
  const { mainView, setMainView, setListOpen } = useApp()
  const cur = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="secondary" className={cn('h-10 gap-1.5 px-3', className)} title="Graph oder Karte anzeigen" />}>
        <cur.icon className="size-4" /> {cur.title}
        <ChevronDown className="size-3.5 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {MAIN_VIEWS.map((v) => (
          <DropdownMenuItem
            key={v.key}
            className="py-2"
            onClick={() => {
              setMainView(v.key)
              if (hideList) setListOpen(false)
            }}
          >
            <v.icon />
            <span className="flex-1">
              <span className="block">{v.title}</span>
              <span className="block text-xs text-muted-foreground">{v.hint}</span>
            </span>
            {mainView === v.key && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

import * as React from "react"
import { useSyncExternalStore } from "react"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { cn } from "cn"
import { GlassPane, glassMenu } from "@/components/glass/Glass"
import { useCollisionPadding } from "@/lib/safeArea"
import { useMenuHome } from "@/lib/topLayer"
import { Curtain } from "@/lib/curtain"
import { hasKeys, onKeys } from "@/lib/seen"

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 6,
  anchor,
  plain,
  children,
  ...props
}: PopoverPrimitive.Popup.Props & { /** nothing is seen of the window itself, only what is in it */ plain?: boolean } &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "anchor"
  >) {
  // While one types in it, what it was opened from matters less than room: it takes all there is above the
  // keyboard, even over its button, which the keyboard may cover. Not where one types beside it (@ in a text).
  const typing = useSyncExternalStore(onKeys, hasKeys, () => false) && props.initialFocus !== false
  return (
    <PopoverPrimitive.Portal container={useMenuHome()}>
      {/* not where one types beside it: the text goes on */}
      {props.initialFocus !== false && <PopoverPrimitive.Backdrop render={(p, { open }) => <Curtain {...p} open={open} />} />}
      <PopoverPrimitive.Positioner
        collisionPadding={useCollisionPadding()}
        collisionAvoidance={typing ? { side: "shift" } : undefined}
        sticky={typing}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        anchor={anchor}
        className="isolate z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn("z-50 origin-(--transform-origin)", plain ? cn("flex flex-col text-sm outline-none", className) : glassMenu)}
          {...props}
        >
          {/* never higher than there is room, or it would reach under the status bar; lists in it shrink first */}
          {plain ? children : <GlassPane className={cn("flex max-h-(--available-height) w-72 flex-col gap-2.5 overflow-y-auto overscroll-contain p-2.5 *:data-[slot=input]:shrink-0", className)}>{children}</GlassPane>}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 text-sm", className)}
      {...props}
    />
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}

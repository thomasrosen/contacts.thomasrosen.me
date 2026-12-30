"use client"

import * as React from "react"
import { Autocomplete as AutocompletePrimitive } from "@base-ui/react/autocomplete"
import { cn } from "cn"
import { menuLabel, menuRow } from "./surface"
import { GlassPane, glassMenu } from "@/components/glass/Glass"
import { useCollisionPadding } from "@/lib/safeArea"
import { useMenuHome } from "@/lib/topLayer"

/*
 * Free-text input with suggestions (Base UI Autocomplete), styled like shadcn's Combobox
 * (components/ui/combobox.tsx). Unlike the Combobox, the value is whatever is typed: picking a
 * suggestion only fills it in.
 */

const Autocomplete = AutocompletePrimitive.Root

function AutocompleteInput({ className, ...props }: AutocompletePrimitive.Input.Props) {
  return <AutocompletePrimitive.Input data-slot="autocomplete-input" className={cn(className)} {...props} />
}

function AutocompleteContent({
  className,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  alignOffset = 0,
  anchor,
  children,
  ...props
}: AutocompletePrimitive.Popup.Props &
  Pick<AutocompletePrimitive.Positioner.Props, "side" | "align" | "sideOffset" | "alignOffset" | "anchor">) {
  return (
    <AutocompletePrimitive.Portal container={useMenuHome()}>
      <AutocompletePrimitive.Positioner
        collisionPadding={useCollisionPadding()} side={side} sideOffset={sideOffset} align={align} alignOffset={alignOffset} anchor={anchor} className="isolate z-50">
        <AutocompletePrimitive.Popup
          data-slot="autocomplete-content"
          className={cn(glassMenu, "group/autocomplete-content relative origin-(--transform-origin) [--glass-from:0.94]")}
          {...props}
        >
          <GlassPane className={cn("max-h-(--available-height) max-w-(--available-width) min-w-[max(var(--anchor-width),--spacing(40))] overflow-hidden", className)}>{children}</GlassPane>
        </AutocompletePrimitive.Popup>
      </AutocompletePrimitive.Positioner>
    </AutocompletePrimitive.Portal>
  )
}

function AutocompleteList({ className, ...props }: AutocompletePrimitive.List.Props) {
  return (
    <AutocompletePrimitive.List
      data-slot="autocomplete-list"
      className={cn(
        "no-scrollbar max-h-[min(--spacing(72),var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0",
        className
      )}
      {...props}
    />
  )
}

const AutocompleteGroup = AutocompletePrimitive.Group
const AutocompleteCollection = AutocompletePrimitive.Collection

function AutocompleteLabel({ className, ...props }: AutocompletePrimitive.GroupLabel.Props) {
  return <AutocompletePrimitive.GroupLabel data-slot="autocomplete-label" className={cn(menuLabel, className)} {...props} />
}

function AutocompleteItem({ className, ...props }: AutocompletePrimitive.Item.Props) {
  return (
    <AutocompletePrimitive.Item
      data-slot="autocomplete-item"
      className={cn(
        menuRow,
        className
      )}
      {...props}
    />
  )
}

function AutocompleteEmpty({ className, ...props }: AutocompletePrimitive.Empty.Props) {
  return (
    <AutocompletePrimitive.Empty
      data-slot="autocomplete-empty"
      className={cn("hidden w-full justify-center py-2 text-center text-sm text-muted-foreground group-data-empty/autocomplete-content:flex", className)}
      {...props}
    />
  )
}

export { Autocomplete, AutocompleteInput, AutocompleteContent, AutocompleteList, AutocompleteItem, AutocompleteEmpty, AutocompleteGroup, AutocompleteCollection, AutocompleteLabel }
export type AutocompleteRootProps = React.ComponentProps<typeof AutocompletePrimitive.Root>

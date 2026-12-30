"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { X } from "@/components/icons"
import { dialogOpen, OnTop } from "@/lib/topLayer"

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/20 duration-100 supports-backdrop-filter:backdrop-blur-[1.5px] data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

/** Lets the search close it, which stands over it (lib/topLayer.tsx). */
function Closes() {
  const button = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => dialogOpen(() => button.current?.click()), [])
  return <DialogPrimitive.Close ref={button} hidden tabIndex={-1} />
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  full,
  over,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  /** a lot is in it: fills the screen of a phone, behind the keyboard too (index.css, data-full) */
  full?: boolean
  /** stands over everything there is, also over menus and the search */
  over?: boolean
}) {
  return (
    <DialogPortal>
      <OnTop on={false}>
      <DialogOverlay className={over ? "z-115" : undefined} data-above={over || undefined} />
      <Closes />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        data-above={over || undefined}
        data-full={full ? "phone" : undefined}
        className={cn(
          // in the middle of what is free, never higher than that: status bar and keyboard are not (index.css)
          "fixed top-(--free-y) left-1/2 z-50 grid max-h-(--free-h) w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          over && "z-115",
          full && "max-sm:top-(--seen-t) max-sm:bottom-0 max-sm:left-0 max-sm:max-h-none max-sm:max-w-none max-sm:translate-0 max-sm:content-start max-sm:rounded-none max-sm:pt-(--full-t) max-sm:pb-(--full-b) max-sm:ring-0",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className={cn("absolute top-2 right-2", full && "max-sm:top-[calc(var(--safe-t)+0.5rem)]")}
                size="icon-sm"
              />
            }
          >
            <X
            />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
      </OnTop>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-none font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}

import { useEffect, useId, useRef, type ReactNode } from 'react';

interface Point {
  target: EventTarget;
  clientX: number;
  clientY: number;
}

function isOutside(dialog: HTMLDialogElement, event: Point) {
  if (event.target !== dialog) return false;
  // The dialog's own box takes clicks on its scrollbar; only a point outside it is the backdrop.
  const box = dialog.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

function focusStart(element: HTMLDialogElement, title: HTMLElement | null) {
  (element.querySelector<HTMLElement>('[data-autofocus]') ?? title)?.focus();
}

// A modal on the native <dialog>: a bottom sheet on phones, a centred dialog on wider screens.
// Mount it to open it and unmount it to close it. It never closes itself: Escape and a tap
// outside call onClose, and the parent decides, so it can keep the sheet open while saving.
// Focus goes to the element marked data-autofocus, or else the title, and on close back to
// whatever had focus before it opened, or to returnFocus() when that is gone or was nothing.
export function Sheet({
  title,
  description,
  onClose,
  returnFocus,
  children,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null | undefined;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const mounted = useRef(false);
  const pressedOutside = useRef(false);
  const latestReturnFocus = useRef(returnFocus);
  latestReturnFocus.current = returnFocus;

  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    mounted.current = true;
    element.showModal();
    focusStart(element, titleRef.current);
    return () => {
      mounted.current = false;
      element.close();
      const target =
        opener && opener !== document.body && opener.isConnected
          ? opener
          : latestReturnFocus.current?.();
      target?.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Chrome skips the cancel event on a second Escape with no click in between and closes
      // the dialog anyway; reopen it so only the parent's state decides.
      onClose={() => {
        const element = dialog.current;
        if (!mounted.current || !element || element.open) return;
        // The sheet is still on screen, so reopening must not replay the entry animation. The
        // attribute stays until the sheet unmounts: removing it would start the animation again.
        element.dataset.reopened = '';
        element.showModal();
        focusStart(element, titleRef.current);
        onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = isOutside(event.currentTarget, event);
      }}
      onClick={(event) => {
        // A text selection dragged out of the sheet ends with a click on the backdrop.
        const outside =
          pressedOutside.current && isOutside(event.currentTarget, event);
        pressedOutside.current = false;
        if (outside) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-handle" aria-hidden="true" />
        <h2 ref={titleRef} id={titleId} className="sheet-title" tabIndex={-1}>
          {title}
        </h2>
        {description && (
          <p id={descriptionId} className="sheet-description">
            {description}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}

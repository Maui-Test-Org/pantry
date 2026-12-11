import { useEffect, useId, useRef, type ReactNode } from 'react';

// A modal on the native <dialog>: a bottom sheet on phones, a centred dialog on wider screens.
// Mount it to open it and unmount it to close it; focus goes to the element marked
// data-autofocus inside it, and back to whatever had focus before it opened.
export function Sheet({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement as HTMLElement | null;
    element.showModal();
    element.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      element.close();
      opener?.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      // Escape closes the dialog itself; this keeps the page's state in step. A close the
      // dialog is still open for is the one queued by a remount, not a real close.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-handle" aria-hidden="true" />
        <h2 id={titleId} className="sheet-title">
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

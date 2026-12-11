import { useEffect } from 'react';

export interface ToastMessage {
  id: number;
  text: string;
}

const SHOWN_FOR_MS = 3000;

// The live region stays in the page so screen readers hear each new message.
export function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, SHOWN_FOR_MS);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="toast-region" role="status" aria-live="polite">
      {message && (
        <div key={message.id} className="toast">
          {message.text}
        </div>
      )}
    </div>
  );
}

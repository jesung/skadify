import { useEffect, useState } from 'preact/hooks';
import { ACCEPT, DROP_OVERLAY } from '../app/strings';

const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false;

/**
 * The whole window is the drop target (DESIGN §9.2 A): without preventDefault the browser would
 * open the file. While files are dragged over the window, a full-window outline shows.
 */
export function DropZone({ onFile }: { onFile: (file: File) => void }) {
  const [over, setOver] = useState(false);

  useEffect(() => {
    // dragenter and dragleave fire for every element crossed, so the outline follows a depth count.
    let depth = 0;
    const onDragEnter = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth++;
      setOver(true);
    };
    const onDragOver = (event: DragEvent): void => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const onDrop = (event: DragEvent): void => {
      event.preventDefault();
      depth = 0;
      setOver(false);
      const file = event.dataTransfer?.files[0];
      if (file) onFile(file);
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [onFile]);

  if (!over) return null;
  return (
    <div class="drag-overlay" data-testid="drag-overlay" aria-hidden="true">
      <p>{DROP_OVERLAY}</p>
    </div>
  );
}

let lastPicker: HTMLInputElement | null = null;

/**
 * Opens the browser's file chooser. A fresh input per call needs no reset. It is appended to
 * the document because some WebKit versions drop `change` on a detached input; one whose chooser
 * was cancelled stays, hidden, until the next call removes it.
 */
export function openFilePicker(onFile: (file: File) => void): void {
  lastPicker?.remove();
  const input = document.createElement('input');
  lastPicker = input;
  input.type = 'file';
  input.accept = ACCEPT;
  input.hidden = true;
  input.addEventListener(
    'change',
    () => {
      const file = input.files?.[0];
      input.remove();
      if (file) onFile(file);
    },
    { once: true },
  );
  document.body.append(input);
  input.click();
}

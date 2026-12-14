import type { StockItem } from '../StockPage';
import { useRef } from 'react';
import { Button } from './Button';

export function ItemPhoto({ item }: { item: StockItem }) {
  if (!item.photoId) return null;
  return (
    <img
      key={item.photoId}
      className="item-photo"
      loading="lazy"
      alt=""
      src={`/api/stock/${item.id}/photo?v=${item.photoId}`}
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
    />
  );
}

export function PhotoPicker({
  disabled,
  label,
  onPick,
}: {
  disabled: boolean;
  label: string;
  onPick: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  function pick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onPick(file);
  }
  return (
    <div className="photo-actions">
      <input
        hidden
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Item photo"
        disabled={disabled}
        onChange={pick}
      />
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Camera"
        disabled={disabled}
        onChange={pick}
      />
      <Button disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <Button
        className="photo-camera"
        disabled={disabled}
        onClick={() => camera.current?.click()}
      >
        Take photo
      </Button>
    </div>
  );
}

export async function encodePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(
      1,
      640 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
    if (!data) throw new Error();
    return data;
  } catch {
    throw new Error('Could not read that photo. Try a JPEG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

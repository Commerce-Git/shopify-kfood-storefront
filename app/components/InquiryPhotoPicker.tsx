'use client';
import { useEffect, useRef, useState } from 'react';

export interface DraftPhoto { key: string; file: File }

export function messageBody(payload: object, photo?: DraftPhoto | null): RequestInit {
  if (!photo) return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
  const form = new FormData();
  form.append('payload', JSON.stringify(payload));
  form.append('photo', photo.file);
  return { body: form };
}

export function InquiryPhotoPicker({ photo, onChange, onError, disabled }: {
  photo: DraftPhoto | null; onChange: (photo: DraftPhoto | null) => void;
  onError: (message: string) => void; disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!photo) { setPreview(''); return; }
    const url = URL.createObjectURL(photo.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  return <div className="flex shrink-0 items-center gap-1">
    <input hidden ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif"
      disabled={disabled} aria-label="Attach photo" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file) return;
        if (!file.size || file.size > 3 * 1024 * 1024 || !['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)) {
          onError('Choose a JPEG, PNG, WebP or GIF image up to 3 MB.'); return;
        }
        onError('');
        onChange({ file, key: crypto.randomUUID() });
      }} />
    {photo ? <><img src={preview || undefined} hidden={!preview} alt="Photo to send" className="h-11 w-11 rounded-lg object-cover" />
      <button type="button" title="Remove photo" aria-label="Remove photo" disabled={disabled} onClick={() => onChange(null)} className="min-h-11 px-2">×</button></>
      : <button type="button" title="Attach photo" aria-label="Attach photo" disabled={disabled} onClick={() => input.current?.click()} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/></svg>
      </button>}
  </div>;
}

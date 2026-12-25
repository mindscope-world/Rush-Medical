import { useRef, useState, type DragEvent } from 'react';
import { Image as ImageIcon, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { MediaAsset } from '../types.ts';

const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_CLOUD_DATA_URL_CHARS = 680000;

interface ImagePickerProps {
  value: string;
  onChange: (nextUrl: string) => void;
  assets: MediaAsset[];
  onUploadFile: (dataUrl: string, label?: string) => Promise<string>;
  onDeleteAsset?: (filename: string) => Promise<void>;
  resetLabel?: string;
  resetValue?: string;
  urlPlaceholder?: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageForCloud(file: File): Promise<string> {
  const originalDataUrl = await readFileAsDataUrl(file);
  // Preserve small PNG/JPEG/WebP/GIF directly when already well under Firestore doc budget
  if (file.type === 'image/gif') {
    if (originalDataUrl.length <= MAX_CLOUD_DATA_URL_CHARS) return originalDataUrl;
    throw new Error('GIF is too large for permanent cloud storage (max ~480 KB). Convert to PNG, JPEG, or WebP.');
  }
  if (originalDataUrl.length <= 280000) {
    return originalDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode selected image.'));
    el.src = originalDataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return originalDataUrl;

  const dimensionSteps = [1000, 820, 640];
  const qualitySteps = [0.85, 0.72, 0.58, 0.45];

  for (const maxEdge of dimensionSteps) {
    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Use white fill when falling back to JPEG so transparent PNGs never turn black
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const q of qualitySteps) {
      const webpUrl = canvas.toDataURL('image/webp', q);
      if (webpUrl.startsWith('data:image/webp;') && webpUrl.length <= MAX_CLOUD_DATA_URL_CHARS) {
        return webpUrl;
      }
      const jpegUrl = canvas.toDataURL('image/jpeg', q);
      if (jpegUrl.length <= MAX_CLOUD_DATA_URL_CHARS) {
        return jpegUrl;
      }
    }
  }

  throw new Error('Image is still too large after compression. Choose a simpler or smaller photo.');
}

export function ImagePicker({
  value,
  onChange,
  assets,
  onUploadFile,
  onDeleteAsset,
  resetLabel = 'Remove image',
  resetValue = '',
  urlPlaceholder = 'Paste an image URL (https://... or /...)',
}: ImagePickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function processFile(file: File | undefined) {
    if (!file) return;
    setError(null);

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError('Choose a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError('Image must be 10 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const optimizedDataUrl = await compressImageForCloud(file);
      const cleanLabel = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Uploaded image';
      const uploadedUrl = await onUploadFile(optimizedDataUrl, cleanLabel);
      onChange(uploadedUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    processFile(e.dataTransfer.files?.[0]);
  }

  async function handleDelete(filename: string) {
    if (!onDeleteAsset) return;
    setError(null);
    setDeletingFile(filename);
    try {
      await onDeleteAsset(filename);
      if (value === `/api/uploads/${filename}` || value === `/api/media/${filename}`) {
        onChange(resetValue);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete image.');
    } finally {
      setDeletingFile(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2.5 transition-colors ${
          dragging
            ? 'border-[#092035] bg-[#e6eef7]'
            : 'border-[#c5d4e4] bg-[#f8fbff]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => processFile(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-[#092035] px-3 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#143656] disabled:opacity-60 sm:h-8"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Uploading…' : 'Upload image'}</span>
          </button>

          <button
            type="button"
            onClick={() => setGalleryOpen((prev) => !prev)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-[#cddbe8] bg-white px-3 text-xs font-semibold text-[#092035] whitespace-nowrap hover:bg-[#edf3f9] sm:h-8"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{galleryOpen ? 'Hide gallery' : 'Choose from gallery'}</span>
          </button>
        </div>

        {value !== resetValue && (
          <button
            type="button"
            onClick={() => onChange(resetValue)}
            className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-[#52687c] whitespace-nowrap hover:bg-[#edf3f9] hover:text-[#092035] sm:h-8"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{resetLabel}</span>
          </button>
        )}
      </div>

      <input
        type="text"
        value={value}
        onChange={(e) => {
          setError(null);
          onChange(e.target.value);
        }}
        placeholder={urlPlaceholder}
        className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none sm:h-9 sm:text-xs"
      />

      {error && (
        <p className="rounded-md bg-[#fee2e2] px-2.5 py-1.5 text-xs font-medium text-[#991b1b]">
          {error}
        </p>
      )}

      {galleryOpen && (
        <div className="max-h-52 overflow-y-auto rounded-lg border border-[#dce6f0] bg-[#f8fbff] p-2.5">
          {assets.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#52687c]">
              No saved images yet. Upload one above.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {assets.map((asset) => {
                const selected = value === asset.url;
                return (
                  <div
                    key={asset.url}
                    className={`group relative overflow-hidden rounded-md border bg-white transition-colors ${
                      selected
                        ? 'border-[#092035] ring-2 ring-[#092035]/20'
                        : 'border-[#dce6f0] hover:border-[#7a95ae]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChange(asset.url)}
                      className="block w-full cursor-pointer text-left"
                    >
                      <div className="aspect-[4/3] w-full bg-[#edf3f9]">
                        <img
                          src={asset.url}
                          alt={asset.label}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover object-center"
                        />
                      </div>
                      <p className="truncate px-1.5 py-1 text-[10.5px] font-medium text-[#092035]">
                        {asset.label}
                      </p>
                    </button>
                    {asset.source === 'upload' && asset.filename && onDeleteAsset && (
                      <button
                        type="button"
                        aria-label={`Delete ${asset.label}`}
                        disabled={deletingFile === asset.filename}
                        onClick={() => handleDelete(asset.filename!)}
                        className="absolute top-1 right-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded bg-white/95 text-[#991b1b] opacity-100 shadow-sm transition-opacity sm:h-6 sm:w-6 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

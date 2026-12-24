import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Square,
  Upload,
  X,
} from 'lucide-react';
import type {
  PdfImageCandidate,
  PdfImageSource,
  PdfImportedProduct,
} from '../types.ts';
import { bulkImportProducts } from '../lib/storeService.ts';

interface PdfImportModalProps {
  open: boolean;
  onClose: () => void;
  authFetch: (url: string, options?: RequestInit) => Promise<unknown>;
  onImported: (count: number) => void | Promise<void>;
}

interface ExtractedRow {
  name: string;
  badge: string;
  sub: string;
  label: string;
  price: number;
  stock: number;
  cap_color: string;
}

const MAX_PDF_BYTES = 10 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected file.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function PdfImportModal({
  open,
  onClose,
  authFetch,
  onImported,
}: PdfImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stopSourcingRef = useRef(false);

  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [items, setItems] = useState<PdfImportedProduct[]>([]);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [batchSourcing, setBatchSourcing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0 });
  const [importing, setImporting] = useState(false);

  const selectedItems = useMemo(() => items.filter((item) => item.selected), [items]);
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const sourcedCount = useMemo(
    () => items.filter((item) => Boolean(item.image_url.trim())).length,
    [items],
  );

  if (!open) return null;

  function resetAll() {
    stopSourcingRef.current = true;
    setStep('upload');
    setSelectedFile(null);
    setDragActive(false);
    setExtracting(false);
    setBatchSourcing(false);
    setBatchProgress({ done: 0, total: 0 });
    setImporting(false);
    setItems([]);
    setBrokenUrls({});
    setError(null);
  }

  function handleClose() {
    if (extracting || importing) return;
    stopSourcingRef.current = true;
    onClose();
  }

  function validateAndSetFile(file: File | null) {
    setError(null);
    if (!file) return;
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setError('Please select a PDF price list file (.pdf).');
      return;
    }
    if (file.size === 0 || file.size > MAX_PDF_BYTES) {
      setError('PDF file must be 10 MB or smaller.');
      return;
    }
    setSelectedFile(file);
  }

  function onFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    validateAndSetFile(e.target.files?.[0] || null);
    e.target.value = '';
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    validateAndSetFile(e.dataTransfer.files?.[0] || null);
  }

  async function handleExtractPdf() {
    if (!selectedFile) {
      setError('Choose a PDF price list first.');
      return;
    }
    setError(null);
    setExtracting(true);
    try {
      const dataUrl = await readFileAsDataUrl(selectedFile);
      const res = (await authFetch('/api/admin/import-pdf', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      })) as { products?: ExtractedRow[] };

      const extracted = Array.isArray(res.products) ? res.products : [];
      if (extracted.length === 0) {
        setError(
          'No products with valid prices were found in that PDF. Try another price list file.',
        );
        return;
      }

      const mapped: PdfImportedProduct[] = extracted.map((row, idx) => ({
        tempId: `pdf-${Date.now()}-${idx}`,
        selected: true,
        name: row.name,
        badge: row.badge,
        sub: row.sub,
        label: row.label,
        cap_color: row.cap_color || '#143d66',
        price: Number(row.price),
        stock: Number(row.stock),
        image_url: '',
        imageCandidates: [],
        imageCandidateIndex: 0,
        imageSources: [],
        imageStatus: 'idle',
      }));

      setItems(mapped);
      setBrokenUrls({});
      setStep('review');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to extract products from this PDF.',
      );
    } finally {
      setExtracting(false);
    }
  }

  function updateItem(
    tempId: string,
    patch: Partial<PdfImportedProduct> | ((prev: PdfImportedProduct) => PdfImportedProduct),
  ) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        return typeof patch === 'function' ? patch(item) : { ...item, ...patch };
      }),
    );
  }

  async function sourceImageForItem(target: PdfImportedProduct) {
    updateItem(target.tempId, { imageStatus: 'loading', imageError: undefined });
    try {
      const res = (await authFetch('/api/admin/source-image', {
        method: 'POST',
        body: JSON.stringify({
          productName: target.name,
          context: `${target.badge} ${target.sub}`.trim(),
        }),
      })) as {
        imageUrl?: string | null;
        candidates?: PdfImageCandidate[];
        sources?: PdfImageSource[];
      };

      const candidates = Array.isArray(res.candidates) ? res.candidates : [];
      const sources = Array.isArray(res.sources) ? res.sources : [];
      const firstUrl = (res.imageUrl || candidates[0]?.url || '').trim();

      updateItem(target.tempId, {
        image_url: firstUrl,
        imageCandidates: candidates,
        imageCandidateIndex: 0,
        imageSources: sources,
        imageStatus: firstUrl ? 'found' : 'missing',
        imageError: firstUrl ? undefined : 'No direct image found — paste a URL manually.',
      });
    } catch (err) {
      updateItem(target.tempId, {
        imageStatus: 'error',
        imageError:
          err instanceof Error ? err.message : 'Failed to search online for this image.',
      });
    }
  }

  async function handleFindImagesForSelected() {
    const queue = items.filter((item) => item.selected);
    if (queue.length === 0) return;

    stopSourcingRef.current = false;
    setBatchSourcing(true);
    setBatchProgress({ done: 0, total: queue.length });
    setError(null);

    let completed = 0;
    for (const row of queue) {
      if (stopSourcingRef.current) break;
      await sourceImageForItem(row);
      completed += 1;
      setBatchProgress({ done: completed, total: queue.length });
    }

    setBatchSourcing(false);
  }

  function cycleCandidate(item: PdfImportedProduct) {
    if (item.imageCandidates.length < 2) return;
    const nextIdx = (item.imageCandidateIndex + 1) % item.imageCandidates.length;
    const nextUrl = item.imageCandidates[nextIdx].url;
    setBrokenUrls((prev) => {
      const copy = { ...prev };
      delete copy[nextUrl];
      return copy;
    });
    updateItem(item.tempId, {
      imageCandidateIndex: nextIdx,
      image_url: nextUrl,
      imageStatus: 'found',
      imageError: undefined,
    });
  }

  function toggleSelectAll() {
    const next = !allSelected;
    setItems((prev) => prev.map((item) => ({ ...item, selected: next })));
  }

  async function handleImportSelected() {
    if (selectedItems.length === 0) {
      setError('Select at least one product to import.');
      return;
    }
    setError(null);
    setImporting(true);
    try {
      const count = await bulkImportProducts(
        selectedItems.map((item) => ({
          name: item.name,
          badge: item.badge,
          sub: item.sub,
          label: item.label,
          cap_color: item.cap_color,
          price: Number(item.price),
          stock: Math.round(Number(item.stock)),
          image_url: item.image_url.trim() || null,
        })),
      );
      resetAll();
      await onImported(count);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to import selected products.';
      setError(
        message.startsWith('{')
          ? 'Could not save imported products to the database. Check your admin access and try again.'
          : message,
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/55 p-3 backdrop-blur-[2px] sm:p-5"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import products from price list PDF"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#dce6f0] bg-white shadow-[0_24px_56px_rgba(9,32,53,0.24)]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e4ecf4] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#092035] sm:text-lg">
              Import Price List PDF
            </h2>
            <p className="text-xs text-[#52687c]">
              {step === 'upload'
                ? 'Upload a supplier or catalog PDF to extract products automatically.'
                : 'Review extracted items, source online product photos, and import to your catalog.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={extracting || importing}
            aria-label="Close PDF import modal"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035] disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {error && (
            <div className="mb-4 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs leading-relaxed font-medium text-[#991b1b]">
              {error}
            </div>
          )}

          {step === 'upload' ? (
            <div className="mx-auto max-w-xl py-2 sm:py-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                  dragActive
                    ? 'border-[#092035] bg-[#e9f1f9]'
                    : selectedFile
                      ? 'border-[#166534]/50 bg-[#f4fbf6]'
                      : 'border-[#cbd9e8] bg-[#f8fbff] hover:border-[#092035]/45 hover:bg-[#f1f6fc]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={onFileInputChange}
                  className="hidden"
                />

                {selectedFile ? (
                  <>
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#166534] text-white">
                      <FileText className="h-6 w-6" />
                    </div>
                    <p className="mb-1 break-all text-sm font-semibold text-[#092035]">
                      {selectedFile.name}
                    </p>
                    <p className="mb-4 font-mono text-xs text-[#355a44]">
                      {formatBytes(selectedFile.size)} · Ready to extract
                    </p>
                    <span className="text-xs font-semibold text-[#143656] underline underline-offset-4">
                      Choose a different PDF
                    </span>
                  </>
                ) : (
                  <>
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#e4edf7] text-[#092035]">
                      <Upload className="h-6 w-6" />
                    </div>
                    <p className="mb-1 text-sm font-semibold text-[#092035]">
                      Drop your price list PDF here, or click to browse
                    </p>
                    <p className="text-xs text-[#52687c]">
                      Supports PDF catalogs and tables up to 10 MB
                    </p>
                  </>
                )}
              </div>

              <div className="mt-5 rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-4 text-xs leading-relaxed text-[#52687c]">
                <p className="mb-1.5 font-semibold text-[#092035]">How it works</p>
                <ol className="list-decimal space-y-1 pl-4">
                  <li>Products, prices, highlights, and quantities are read from your PDF.</li>
                  <li>
                    Use <strong className="text-[#092035]">Find Images Online</strong> to pull
                    product photos with clickable source links for review.
                  </li>
                  <li>
                    Edit any title, price, or image link before importing to your live store.
                  </li>
                </ol>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Review Toolbar */}
              <div className="flex flex-col gap-3 rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#cbd9e8] bg-white px-3 py-1.5 font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded border ${
                        allSelected
                          ? 'border-[#092035] bg-[#092035] text-white'
                          : 'border-[#94a8bc] bg-white'
                      }`}
                    >
                      {allSelected && <Check className="h-3 w-3" />}
                    </span>
                    <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
                  </button>
                  <span className="font-medium text-[#3b5268]">
                    <strong className="font-mono text-[#092035] tabular-nums">
                      {selectedItems.length}
                    </strong>{' '}
                    of{' '}
                    <span className="font-mono tabular-nums">{items.length}</span> selected
                  </span>
                  <span className="text-[#cbd5e1]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-[#3b5268]">
                    <strong className="font-mono text-[#092035] tabular-nums">
                      {sourcedCount}
                    </strong>{' '}
                    with photos
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {batchSourcing ? (
                    <button
                      type="button"
                      onClick={() => {
                        stopSourcingRef.current = true;
                      }}
                      className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 text-xs font-semibold text-[#991b1b] hover:bg-[#fee2e2]"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>
                        Stop ({batchProgress.done}/{batchProgress.total})
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={selectedItems.length === 0 || importing}
                      onClick={() => void handleFindImagesForSelected()}
                      className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0284c7] px-3.5 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Find Images Online ({selectedItems.length})</span>
                    </button>
                  )}
                </div>
              </div>

              {batchSourcing && (
                <div className="overflow-hidden rounded-lg border border-[#bae6fd] bg-[#f0f9ff] px-3.5 py-2 text-xs font-medium text-[#0c4a6e]">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Searching online for product images…
                    </span>
                    <span className="font-mono tabular-nums">
                      {batchProgress.done} / {batchProgress.total}
                    </span>
                  </div>
                  <progress
                    max={Math.max(1, batchProgress.total)}
                    value={batchProgress.done}
                    aria-label="Image sourcing progress"
                    className="h-1.5 w-full overflow-hidden rounded-full accent-[#0284c7] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-[#bae6fd] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[#0284c7]"
                  />
                </div>
              )}

              {/* Product review cards */}
              <div className="space-y-3">
                {items.map((item) => {
                  const trimmedUrl = item.image_url.trim();
                  const isBroken = Boolean(trimmedUrl && brokenUrls[trimmedUrl]);
                  const hasMultiple = item.imageCandidates.length > 1;

                  return (
                    <div
                      key={item.tempId}
                      className={`rounded-xl border p-3 transition-colors sm:p-4 ${
                        item.selected
                          ? 'border-[#cbd9e8] bg-white'
                          : 'border-[#e8eef4] bg-[#f8fbff]/70 opacity-70'
                      }`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-4">
                        {/* Checkbox + Thumbnail */}
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              updateItem(item.tempId, { selected: e.target.checked })
                            }
                            aria-label={`Select ${item.name}`}
                            className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[#cbd9e8] accent-[#092035]"
                          />
                          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#dce6f0] bg-[#f4f7fb] sm:h-24 sm:w-24">
                            {item.imageStatus === 'loading' ? (
                              <Loader2 className="h-5 w-5 animate-spin text-[#0284c7]" />
                            ) : trimmedUrl && !isBroken ? (
                              <img
                                src={trimmedUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setBrokenUrls((prev) => ({ ...prev, [trimmedUrl]: true }))
                                }
                                className="h-full w-full object-cover object-center"
                              />
                            ) : (
                              <div className="flex flex-col items-center gap-1 px-1 text-center text-[#7c90a4]">
                                <ImageIcon className="h-5 w-5" />
                                <span className="text-[9.5px] leading-tight font-medium">
                                  {isBroken ? 'Blocked' : 'No image'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Fields */}
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-5">
                              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                Product Name
                              </label>
                              <input
                                type="text"
                                maxLength={80}
                                value={item.name}
                                onChange={(e) =>
                                  updateItem(item.tempId, { name: e.target.value })
                                }
                                className="h-9 w-full rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-sm font-medium text-[#092035] focus:border-[#143656] focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                Highlight
                              </label>
                              <input
                                type="text"
                                maxLength={40}
                                value={item.badge}
                                onChange={(e) =>
                                  updateItem(item.tempId, { badge: e.target.value })
                                }
                                className="h-9 w-full rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs text-[#092035] focus:border-[#143656] focus:outline-none"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2 sm:col-span-4">
                              <div>
                                <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                  Price ($)
                                </label>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={item.price}
                                  onChange={(e) =>
                                    updateItem(item.tempId, {
                                      price: Number(e.target.value),
                                    })
                                  }
                                  className="h-9 w-full rounded-lg border border-[#cbd9e8] bg-white px-2 font-mono text-xs tabular-nums text-[#092035] focus:border-[#143656] focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                  Stock
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={item.stock}
                                  onChange={(e) =>
                                    updateItem(item.tempId, {
                                      stock: Number(e.target.value),
                                    })
                                  }
                                  className="h-9 w-full rounded-lg border border-[#cbd9e8] bg-white px-2 font-mono text-xs tabular-nums text-[#092035] focus:border-[#143656] focus:outline-none"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-8">
                              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                Subtitle / Variant Info
                              </label>
                              <input
                                type="text"
                                maxLength={80}
                                value={item.sub}
                                onChange={(e) =>
                                  updateItem(item.tempId, { sub: e.target.value })
                                }
                                className="h-8.5 w-full rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs text-[#3b5268] focus:border-[#143656] focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="mb-0.5 block text-[10.5px] font-semibold text-[#52687c]">
                                Label Code
                              </label>
                              <input
                                type="text"
                                maxLength={12}
                                value={item.label}
                                onChange={(e) =>
                                  updateItem(item.tempId, {
                                    label: e.target.value.toUpperCase(),
                                  })
                                }
                                className="h-8.5 w-full rounded-lg border border-[#cbd9e8] bg-white px-2.5 font-mono text-xs uppercase text-[#092035] focus:border-[#143656] focus:outline-none"
                              />
                            </div>
                          </div>

                          {/* Online image URL + controls */}
                          <div className="space-y-1.5">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                type="url"
                                value={item.image_url}
                                onChange={(e) => {
                                  const next = e.target.value;
                                  updateItem(item.tempId, {
                                    image_url: next,
                                    imageStatus: next.trim() ? 'found' : 'idle',
                                    imageError: undefined,
                                  });
                                }}
                                placeholder="Online image URL (auto-filled by Find Image or paste manually)"
                                className="h-8.5 min-w-0 flex-1 rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-2.5 font-mono text-[11.5px] text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none"
                              />
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={item.imageStatus === 'loading' || batchSourcing}
                                  onClick={() => void sourceImageForItem(item)}
                                  className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-[11.5px] font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-55"
                                >
                                  <RefreshCw
                                    className={`h-3 w-3 ${
                                      item.imageStatus === 'loading' ? 'animate-spin' : ''
                                    }`}
                                  />
                                  <span>{trimmedUrl ? 'Retry' : 'Find'}</span>
                                </button>
                                {hasMultiple && (
                                  <button
                                    type="button"
                                    onClick={() => cycleCandidate(item)}
                                    className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-[11.5px] font-semibold text-[#092035] hover:bg-[#edf3f9]"
                                  >
                                    <span>
                                      Next ({item.imageCandidateIndex + 1}/
                                      {item.imageCandidates.length})
                                    </span>
                                    <ChevronRight className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {isBroken && (
                              <p className="text-[11px] font-medium text-[#b45309]">
                                This image host blocked previewing — try Next candidate, Retry, or paste a direct image URL.
                              </p>
                            )}
                            {item.imageError && (
                              <p className="text-[11px] font-medium text-[#991b1b]">
                                {item.imageError}
                              </p>
                            )}
                            {item.imageSources.length > 0 && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52687c]">
                                <span className="font-medium">Sources:</span>
                                {item.imageSources.slice(0, 3).map((src) => {
                                  let host = src.url;
                                  try {
                                    host = new URL(src.url).hostname.replace(/^www\./, '');
                                  } catch {
                                    // Keep raw url text
                                  }
                                  return (
                                    <a
                                      key={src.url}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[#0284c7] hover:underline"
                                    >
                                      <span className="max-w-[160px] truncate">
                                        {src.title || host}
                                      </span>
                                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                    </a>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[#e4ecf4] bg-[#f8fbff] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            {step === 'review' && (
              <button
                type="button"
                disabled={batchSourcing || importing}
                onClick={resetAll}
                className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-55 sm:h-9 sm:w-auto"
              >
                Upload Different PDF
              </button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={extracting || importing}
              className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-55 sm:h-9 sm:w-auto"
            >
              Cancel
            </button>
            {step === 'upload' ? (
              <button
                type="button"
                disabled={!selectedFile || extracting}
                onClick={() => void handleExtractPdf()}
                className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:w-auto"
              >
                {extracting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Reading PDF…</span>
                  </>
                ) : (
                  <>
                    <FileText className="h-4 w-4" />
                    <span>Extract Products</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={selectedItems.length === 0 || importing || batchSourcing}
                onClick={() => void handleImportSelected()}
                className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:w-auto"
              >
                {importing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Importing…</span>
                  </>
                ) : (
                  <span>Import Selected ({selectedItems.length})</span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CertificateOfAnalysis, Product } from '../types.ts';
import { createCoa, removeCoa, updateCoaMeta } from '../lib/storeService.ts';

interface CoaAdminPanelProps {
  coas: CertificateOfAnalysis[];
  products: Product[];
  adminEmail: string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_INPUT_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function prepareCoaDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const nameLower = file.name.toLowerCase();
  const resolvedMime =
    file.type === 'application/pdf' || nameLower.endsWith('.pdf')
      ? 'application/pdf'
      : file.type === 'image/png' || nameLower.endsWith('.png')
        ? 'image/png'
        : file.type === 'image/jpeg' ||
            nameLower.endsWith('.jpg') ||
            nameLower.endsWith('.jpeg')
          ? 'image/jpeg'
          : '';

  if (!ALLOWED_MIME_TYPES.includes(resolvedMime)) {
    throw new Error('Only PDF, JPEG, and PNG files are allowed for Certificates of Analysis.');
  }

  if (resolvedMime === 'application/pdf') {
    if (file.size === 0 || file.size > MAX_PDF_BYTES) {
      throw new Error('PDF Certificate of Analysis must be 4 MB or smaller.');
    }
    const raw = await readAsDataUrl(file);
    const normalized = raw.replace(/^data:[^;]*;base64,/, 'data:application/pdf;base64,');
    return { dataUrl: normalized, mimeType: 'application/pdf' };
  }

  if (file.size === 0 || file.size > MAX_IMAGE_INPUT_BYTES) {
    throw new Error('Image must be 10 MB or smaller.');
  }

  const rawDataUrl = await readAsDataUrl(file);
  // Keep small images crisp and unchanged when already well under 1.2 MB
  if (rawDataUrl.length <= 1500000) {
    const normalized = rawDataUrl.replace(
      /^data:[^;]*;base64,/,
      `data:${resolvedMime};base64,`,
    );
    return { dataUrl: normalized, mimeType: resolvedMime };
  }

  // Downscale very large photos cleanly to stay fast & within cloud limits
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image file.'));
    el.src = rawDataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not process image in this browser.');
  }

  const maxEdge = 1600;
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.88, 0.78, 0.68]) {
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= 2800000) {
      return { dataUrl: out, mimeType: 'image/jpeg' };
    }
  }
  throw new Error('Image is still too large after compression. Try a smaller scan or PDF.');
}

function fileBadgeLabel(mime: CertificateOfAnalysis['mimeType']): string {
  if (mime === 'application/pdf') return 'PDF';
  if (mime === 'image/png') return 'PNG';
  return 'JPEG';
}

export function CoaAdminPanel({
  coas,
  products,
  adminEmail,
  onNotice,
  onError,
}: CoaAdminPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CertificateOfAnalysis | null>(null);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [title, setTitle] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [labName, setLabName] = useState('');
  const [testDate, setTestDate] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CertificateOfAnalysis | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredCoas = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return coas;
    return coas.filter((c) =>
      `${c.title} ${c.productName} ${c.batchNumber} ${c.labName} ${c.fileName}`
        .toLowerCase()
        .includes(q),
    );
  }, [coas, query]);

  function openAddModal() {
    setEditing(null);
    setSelectedProductId('');
    setProductName('');
    setTitle('');
    setBatchNumber('');
    setLabName('');
    setTestDate('');
    setSelectedFile(null);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(coa: CertificateOfAnalysis) {
    setEditing(coa);
    setSelectedProductId(coa.productId || '');
    setProductName(coa.productName);
    setTitle(coa.title);
    setBatchNumber(coa.batchNumber);
    setLabName(coa.labName);
    setTestDate(coa.testDate);
    setSelectedFile(null);
    setFormError(null);
    setModalOpen(true);
  }

  function handleSelectProduct(nextId: string) {
    setSelectedProductId(nextId);
    const matched = products.find((p) => p.id === nextId);
    if (matched) {
      setProductName(matched.name);
      if (!title.trim()) {
        setTitle(`${matched.name} — Certificate of Analysis`);
      }
    }
  }

  function handlePickFile(file: File | null) {
    setFormError(null);
    if (!file) return;
    const nameLower = file.name.toLowerCase();
    const isAllowed =
      file.type === 'application/pdf' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/png' ||
      nameLower.endsWith('.pdf') ||
      nameLower.endsWith('.jpg') ||
      nameLower.endsWith('.jpeg') ||
      nameLower.endsWith('.png');
    if (!isAllowed) {
      setFormError('Choose a PDF, JPEG, or PNG file.');
      return;
    }
    if (file.type === 'application/pdf' && file.size > MAX_PDF_BYTES) {
      setFormError('PDF files must be 4 MB or smaller.');
      return;
    }
    if (file.size > MAX_IMAGE_INPUT_BYTES) {
      setFormError('File must be 10 MB or smaller.');
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (base) setTitle(base.slice(0, 120));
    }
  }

  function onFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    handlePickFile(e.target.files?.[0] || null);
    e.target.value = '';
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    handlePickFile(e.dataTransfer.files?.[0] || null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!productName.trim()) {
      setFormError('Select a product or enter a product name.');
      return;
    }
    if (!title.trim()) {
      setFormError('Enter a report title.');
      return;
    }
    if (!editing && !selectedFile) {
      setFormError('Attach a PDF, JPEG, or PNG Certificate of Analysis file.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateCoaMeta(editing.id, {
          title,
          productId: selectedProductId || null,
          productName,
          batchNumber,
          labName,
          testDate,
        });
        onNotice(`Updated COA "${title.trim()}".`);
      } else if (selectedFile) {
        const prepared = await prepareCoaDataUrl(selectedFile);
        const ext =
          prepared.mimeType === 'application/pdf'
            ? '.pdf'
            : prepared.mimeType === 'image/png'
              ? '.png'
              : '.jpg';
        const safeName =
          selectedFile.name.toLowerCase().endsWith(ext)
            ? selectedFile.name
            : `${selectedFile.name.replace(/\.[^.]+$/, '')}${ext}`;

        await createCoa({
          title,
          productId: selectedProductId || null,
          productName,
          batchNumber,
          labName,
          testDate,
          fileName: safeName,
          dataUrl: prepared.dataUrl,
          createdByEmail: adminEmail,
        });
        onNotice(`Uploaded Certificate of Analysis for ${productName.trim()}.`);
      }
      setModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Certificate of Analysis.';
      setFormError(
        msg.startsWith('{')
          ? 'Could not save COA to the database. Verify your admin access and try again.'
          : msg,
      );
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeCoa(deleteTarget);
      onNotice(`Removed COA "${deleteTarget.title}".`);
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete COA.';
      onError(msg.startsWith('{') ? 'Could not delete COA. Please try again.' : msg);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white">
      <div className="flex flex-col justify-between gap-3 border-b border-[#e4ecf4] p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-[#092035]" />
            <h2 className="text-base font-bold text-[#092035]">
              Certificates of Analysis (COA)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#52687c]">
            Upload third-party lab reports (PDF, JPEG, or PNG). Published reports appear on
            the storefront&apos;s <strong>Certificate of Analysis</strong> page permanently.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#647b91]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter COAs..."
              className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-3 pl-9 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:h-9 sm:text-sm"
            />
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-4 text-sm font-semibold text-white whitespace-nowrap hover:bg-[#143656] sm:h-9 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            <span>Add COA</span>
          </button>
        </div>
      </div>

      {/* Mobile card list */}
      <div className="divide-y divide-[#edf2f7] md:hidden">
        {filteredCoas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-[#52687c]">
            {query.trim()
              ? `No certificates match "${query.trim()}".`
              : 'No Certificates of Analysis uploaded yet. Tap Add COA to upload a PDF, JPEG, or PNG report.'}
          </p>
        ) : (
          filteredCoas.map((coa) => {
            const isPdf = coa.mimeType === 'application/pdf';
            return (
              <div key={coa.id} className="space-y-3 p-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${
                      isPdf
                        ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                        : 'border-[#bae6fd] bg-[#f0f9ff] text-[#0369a1]'
                    }`}
                  >
                    {isPdf ? (
                      <FileText className="h-5 w-5" />
                    ) : (
                      <ImageIcon className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[#092035]">{coa.title}</p>
                    <p className="text-xs font-medium text-[#3b5268]">{coa.productName}</p>
                    <p className="mt-0.5 text-[11.5px] text-[#647b91]">
                      <span className="font-mono font-semibold text-[#092035]">
                        {fileBadgeLabel(coa.mimeType)}
                      </span>
                      {' · '}
                      <span className="font-mono tabular-nums">
                        {formatBytes(coa.sizeBytes)}
                      </span>
                      {coa.batchNumber ? ` · Lot ${coa.batchNumber}` : ''}
                      {coa.labName ? ` · ${coa.labName}` : ''}
                      {coa.testDate ? ` · ${coa.testDate}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={coa.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>View</span>
                  </a>
                  <a
                    href={`${coa.fileUrl}?download=1`}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => openEditModal(coa)}
                    className="inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(coa)}
                    aria-label={`Delete ${coa.title}`}
                    className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg bg-[#fee2e2] px-3 text-xs font-semibold text-[#991b1b] hover:bg-[#fecaca]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#e4ecf4] bg-[#f8fbff] text-xs font-semibold text-[#52687c]">
              <th className="px-5 py-3">Certificate</th>
              <th className="px-4 py-3">Product</th>
              <th className="px-4 py-3">Batch / Lab</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">File</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#edf2f7]">
            {filteredCoas.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#52687c]">
                  {query.trim()
                    ? `No certificates match "${query.trim()}".`
                    : 'No Certificates of Analysis uploaded yet. Click Add COA to upload a PDF, JPEG, or PNG report.'}
                </td>
              </tr>
            ) : (
              filteredCoas.map((coa) => {
                const isPdf = coa.mimeType === 'application/pdf';
                return (
                  <tr key={coa.id} className="hover:bg-[#f8fbff]">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                            isPdf
                              ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                              : 'border-[#bae6fd] bg-[#f0f9ff] text-[#0369a1]'
                          }`}
                        >
                          {isPdf ? (
                            <FileText className="h-4 w-4" />
                          ) : (
                            <ImageIcon className="h-4 w-4" />
                          )}
                        </div>
                        <span className="font-semibold text-[#092035]">{coa.title}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#3b5268]">{coa.productName}</td>
                    <td className="px-4 py-3 text-xs text-[#52687c]">
                      {coa.batchNumber ? (
                        <span className="block font-mono text-[#092035]">
                          Lot: {coa.batchNumber}
                        </span>
                      ) : null}
                      {coa.labName ? (
                        <span className="block">{coa.labName}</span>
                      ) : !coa.batchNumber ? (
                        '—'
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-[#52687c] tabular-nums">
                      {coa.testDate || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-[#52687c]">
                      <span className="font-mono font-semibold text-[#092035]">
                        {fileBadgeLabel(coa.mimeType)}
                      </span>{' '}
                      <span className="font-mono tabular-nums">
                        ({formatBytes(coa.sizeBytes)})
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <a
                          href={coa.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d2dfec] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>View</span>
                        </a>
                        <a
                          href={`${coa.fileUrl}?download=1`}
                          aria-label={`Download ${coa.title}`}
                          title="Download"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#d2dfec] bg-white text-[#092035] hover:bg-[#edf3f9]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => openEditModal(coa)}
                          aria-label={`Edit ${coa.title}`}
                          title="Edit details"
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#d2dfec] bg-white text-[#092035] hover:bg-[#edf3f9]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(coa)}
                          aria-label={`Delete ${coa.title}`}
                          title="Delete"
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-[#fee2e2] text-[#991b1b] hover:bg-[#fecaca]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => !saving && setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#dce6f0] bg-white p-4 shadow-[0_24px_48px_rgba(9,32,53,0.22)] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#092035]">
                {editing ? 'Edit Certificate Details' : 'Add Certificate of Analysis'}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Link to Store Product (optional)
                </label>
                <select
                  value={selectedProductId}
                  onChange={(e) => handleSelectProduct(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
                >
                  <option value="">Custom / General product</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Product Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="e.g. Retatrutide 10mg"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Report Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Retatrutide 10mg — Purity Lab Report"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Batch / Lot #
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    placeholder="e.g. LOT-042"
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-xs focus:border-[#143656] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Testing Lab
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={labName}
                    onChange={(e) => setLabName(e.target.value)}
                    placeholder="e.g. Janoshik"
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-xs focus:border-[#143656] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Test Date
                  </label>
                  <input
                    type="date"
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-2.5 text-xs focus:border-[#143656] focus:outline-none"
                  />
                </div>
              </div>

              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Certificate File (PDF, JPEG, or PNG)
                  </label>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={onDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                      dragActive
                        ? 'border-[#092035] bg-[#e9f1f9]'
                        : selectedFile
                          ? 'border-[#166534]/50 bg-[#f4fbf6]'
                          : 'border-[#cbd9e8] bg-[#f8fbff] hover:border-[#092035]/45'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png"
                      onChange={onFileInputChange}
                      className="hidden"
                    />
                    {selectedFile ? (
                      <>
                        <FileCheck2 className="mb-2 h-7 w-7 text-[#166534]" />
                        <p className="max-w-full truncate text-xs font-semibold text-[#092035]">
                          {selectedFile.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#355a44]">
                          {formatBytes(selectedFile.size)} · Click to replace
                        </p>
                      </>
                    ) : (
                      <>
                        <Upload className="mb-2 h-7 w-7 text-[#52687c]" />
                        <p className="text-xs font-semibold text-[#092035]">
                          Drop PDF, JPEG, or PNG here, or click to browse
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#647b91]">
                          PDF up to 4 MB · Images auto-optimized for fast loading
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {formError && (
              <p className="mt-3 rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
                {formError}
              </p>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] sm:h-9 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-9 sm:w-auto"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Upload COA'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#dce6f0] bg-white p-5 shadow-xl sm:p-6"
          >
            <h3 className="mb-2 text-lg font-bold text-[#092035]">Delete Certificate?</h3>
            <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
              Remove <strong className="text-[#092035]">{deleteTarget.title}</strong> from
              the storefront Certificate of Analysis page?
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] sm:h-9 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="h-10 w-full cursor-pointer rounded-lg bg-[#991b1b] px-4 text-sm font-semibold text-white hover:bg-[#7f1d1d] disabled:opacity-60 sm:h-9 sm:w-auto"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

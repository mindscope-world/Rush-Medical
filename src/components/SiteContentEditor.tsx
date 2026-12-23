import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { DEFAULT_SITE_CONTENT, type SiteContent } from '../lib/siteContent.ts';

type ContentSection =
  | 'brand'
  | 'hero'
  | 'trust'
  | 'catalog'
  | 'science'
  | 'banner'
  | 'faq'
  | 'footer';

const SECTIONS: Array<{ id: ContentSection; label: string }> = [
  { id: 'brand', label: 'Brand & Shipping' },
  { id: 'hero', label: 'Hero Section' },
  { id: 'trust', label: 'Trust Strip' },
  { id: 'catalog', label: 'Catalog Header' },
  { id: 'science', label: 'Science Section' },
  { id: 'banner', label: 'Lab Banner' },
  { id: 'faq', label: 'FAQ Items' },
  { id: 'footer', label: 'Footer' },
];

interface SiteContentEditorProps {
  value: SiteContent;
  onChange: (next: SiteContent) => void;
  onSave: (content: SiteContent) => Promise<void>;
  saving: boolean;
  dirty: boolean;
}

const INPUT_CLASS =
  'h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm';
const TEXTAREA_CLASS =
  'w-full rounded-lg border border-[#cbd9e8] bg-white px-3 py-2.5 text-base leading-relaxed text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm';
const LABEL_CLASS = 'mb-1.5 block text-xs font-semibold text-[#092035]';

export function SiteContentEditor({
  value,
  onChange,
  onSave,
  saving,
  dirty,
}: SiteContentEditorProps) {
  const [section, setSection] = useState<ContentSection>('brand');
  const [confirmReset, setConfirmReset] = useState(false);

  function updateField<K extends keyof SiteContent>(key: K, nextValue: SiteContent[K]) {
    onChange({ ...value, [key]: nextValue });
  }

  function updateTrustItem(index: number, next: string) {
    const copy = [...value.trust_items];
    copy[index] = next;
    updateField('trust_items', copy);
  }

  function addTrustItem() {
    if (value.trust_items.length >= 6) return;
    updateField('trust_items', [...value.trust_items, 'New highlight']);
  }

  function removeTrustItem(index: number) {
    if (value.trust_items.length <= 1) return;
    updateField(
      'trust_items',
      value.trust_items.filter((_, i) => i !== index),
    );
  }

  function updateScienceStat(
    index: number,
    patch: Partial<{ value: string; title: string; desc: string }>,
  ) {
    const copy = value.science_stats.map((item, i) =>
      i === index ? { ...item, ...patch } : item,
    );
    updateField('science_stats', copy);
  }

  function addScienceStat() {
    if (value.science_stats.length >= 6) return;
    updateField('science_stats', [
      ...value.science_stats,
      { value: '100%', title: 'New Metric', desc: 'Short supporting detail.' },
    ]);
  }

  function removeScienceStat(index: number) {
    if (value.science_stats.length <= 1) return;
    updateField(
      'science_stats',
      value.science_stats.filter((_, i) => i !== index),
    );
  }

  function updateFaq(index: number, patch: Partial<{ q: string; a: string }>) {
    const copy = value.faqs.map((item, i) =>
      i === index ? { ...item, ...patch } : item,
    );
    updateField('faqs', copy);
  }

  function addFaq() {
    if (value.faqs.length >= 20) return;
    updateField('faqs', [
      ...value.faqs,
      { q: 'New question', a: 'Write a clear answer for customers.' },
    ]);
  }

  function moveFaq(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= value.faqs.length) return;
    const copy = [...value.faqs];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    updateField('faqs', copy);
  }

  function removeFaq(index: number) {
    updateField(
      'faqs',
      value.faqs.filter((_, i) => i !== index),
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Section selector */}
        <nav
          aria-label="Content sections"
          className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1 lg:col-span-3 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {SECTIONS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`shrink-0 cursor-pointer rounded-lg px-3.5 py-2.5 text-left text-sm font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#092035] text-white'
                    : 'bg-white text-[#496075] hover:bg-[#e5eef7] hover:text-[#092035]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Active section editor */}
        <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6 lg:col-span-9">
          {section === 'brand' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Brand &amp; Shipping</h2>
                <p className="text-xs text-[#52687c]">
                  Updates the store name across the header, footer, browser tab, and shipping
                  notice inside the cart drawer.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Website Name</label>
                  <input
                    type="text"
                    maxLength={48}
                    value={value.site_name}
                    onChange={(e) => updateField('site_name', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Free Delivery Threshold ($)</label>
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    value={value.free_shipping_threshold}
                    onChange={(e) =>
                      updateField('free_shipping_threshold', Number(e.target.value) || 0)
                    }
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                  <p className="mt-1 text-[11.5px] text-[#647b91]">
                    Set to 0 to offer free delivery on every order.
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'hero' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Hero Section</h2>
                <p className="text-xs text-[#52687c]">
                  Main headline and call-to-action displayed at the top of the landing page.
                  To swap the hero photo, use the Storefront Images tab.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Eyebrow Line</label>
                <input
                  type="text"
                  maxLength={80}
                  value={value.hero_kicker}
                  onChange={(e) => updateField('hero_kicker', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Headline Line 1 (Regular)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.hero_title_line1}
                    onChange={(e) => updateField('hero_title_line1', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Headline Line 2 (Bold)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.hero_title_line2}
                    onChange={(e) => updateField('hero_title_line2', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS}>Description</label>
                <textarea
                  rows={3}
                  maxLength={320}
                  value={value.hero_description}
                  onChange={(e) => updateField('hero_description', e.target.value)}
                  className={TEXTAREA_CLASS}
                />
              </div>
              <div className="sm:max-w-xs">
                <label className={LABEL_CLASS}>Primary Button Label</label>
                <input
                  type="text"
                  maxLength={40}
                  value={value.hero_cta_label}
                  onChange={(e) => updateField('hero_cta_label', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          )}

          {section === 'trust' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#092035]">Trust Strip</h2>
                  <p className="text-xs text-[#52687c]">
                    Short proof statements in the navy bar directly beneath the hero.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={value.trust_items.length >= 6}
                  onClick={addTrustItem}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[#cddbe8] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add item</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {value.trust_items.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={item}
                      onChange={(e) => updateTrustItem(idx, e.target.value)}
                      className={INPUT_CLASS}
                    />
                    <button
                      type="button"
                      disabled={value.trust_items.length <= 1}
                      aria-label={`Remove trust item ${idx + 1}`}
                      onClick={() => removeTrustItem(idx)}
                      className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#e4ecf4] text-[#6b8197] hover:bg-[#fee2e2] hover:text-[#991b1b] disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'catalog' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Catalog Header</h2>
                <p className="text-xs text-[#52687c]">
                  Heading shown above the product grid on the homepage. Manage individual
                  products in the Products Inventory tab.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Eyebrow Line</label>
                <input
                  type="text"
                  maxLength={80}
                  value={value.products_eyebrow}
                  onChange={(e) => updateField('products_eyebrow', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Heading Prefix (Regular)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.products_title_prefix}
                    onChange={(e) => updateField('products_title_prefix', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Heading Accent (Bold)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.products_title_accent}
                    onChange={(e) => updateField('products_title_accent', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'science' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Science / Why Us</h2>
                <p className="text-xs text-[#52687c]">
                  Editorial story copy and highlight stat cards below the product catalog.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Eyebrow Line</label>
                <input
                  type="text"
                  maxLength={80}
                  value={value.science_eyebrow}
                  onChange={(e) => updateField('science_eyebrow', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Heading Line 1 (Regular)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.science_title_line1}
                    onChange={(e) => updateField('science_title_line1', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Heading Line 2 (Bold)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.science_title_line2}
                    onChange={(e) => updateField('science_title_line2', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS}>Description</label>
                <textarea
                  rows={3}
                  maxLength={360}
                  value={value.science_description}
                  onChange={(e) => updateField('science_description', e.target.value)}
                  className={TEXTAREA_CLASS}
                />
              </div>

              <div className="border-t border-[#e4ecf4] pt-4">
                <div className="mb-3 flex items-center justify-between gap-4">
                  <p className="text-xs font-semibold text-[#092035]">Highlight Cards</p>
                  <button
                    type="button"
                    disabled={value.science_stats.length >= 6}
                    onClick={addScienceStat}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[#cddbe8] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add card</span>
                  </button>
                </div>
                <div className="space-y-3">
                  {value.science_stats.map((stat, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2.5 rounded-lg border border-[#e4ecf4] bg-[#f8fbff] p-3 md:grid-cols-12"
                    >
                      <input
                        type="text"
                        maxLength={24}
                        value={stat.value}
                        onChange={(e) => updateScienceStat(idx, { value: e.target.value })}
                        placeholder="Value"
                        className={`${INPUT_CLASS} font-mono md:col-span-3`}
                      />
                      <input
                        type="text"
                        maxLength={60}
                        value={stat.title}
                        onChange={(e) => updateScienceStat(idx, { title: e.target.value })}
                        placeholder="Card title"
                        className={`${INPUT_CLASS} md:col-span-4`}
                      />
                      <div className="flex gap-2 md:col-span-5">
                        <input
                          type="text"
                          maxLength={180}
                          value={stat.desc}
                          onChange={(e) => updateScienceStat(idx, { desc: e.target.value })}
                          placeholder="Short description"
                          className={INPUT_CLASS}
                        />
                        <button
                          type="button"
                          disabled={value.science_stats.length <= 1}
                          aria-label={`Remove highlight card ${idx + 1}`}
                          onClick={() => removeScienceStat(idx)}
                          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#e4ecf4] bg-white text-[#6b8197] hover:bg-[#fee2e2] hover:text-[#991b1b] disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'banner' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Lab Quality Banner</h2>
                <p className="text-xs text-[#52687c]">
                  Copy displayed inside the dark navy banner. Swap the banner photo in the
                  Storefront Images tab.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Eyebrow Line</label>
                <input
                  type="text"
                  maxLength={80}
                  value={value.banner_eyebrow}
                  onChange={(e) => updateField('banner_eyebrow', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Headline Line 1 (Regular)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.banner_title_line1}
                    onChange={(e) => updateField('banner_title_line1', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Headline Line 2 (Bold)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.banner_title_line2}
                    onChange={(e) => updateField('banner_title_line2', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
              <div>
                <label className={LABEL_CLASS}>Description</label>
                <textarea
                  rows={3}
                  maxLength={360}
                  value={value.banner_description}
                  onChange={(e) => updateField('banner_description', e.target.value)}
                  className={TEXTAREA_CLASS}
                />
              </div>
              <div className="sm:max-w-xs">
                <label className={LABEL_CLASS}>Button Label</label>
                <input
                  type="text"
                  maxLength={40}
                  value={value.banner_cta_label}
                  onChange={(e) => updateField('banner_cta_label', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          )}

          {section === 'faq' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#092035]">FAQ Section</h2>
                  <p className="text-xs text-[#52687c]">
                    Edit the section heading and manage customer questions and answers.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={value.faqs.length >= 20}
                  onClick={addFaq}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#092035] px-3 text-xs font-semibold text-white hover:bg-[#143656] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add FAQ</span>
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={LABEL_CLASS}>Heading Prefix (Regular)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.faq_title_prefix}
                    onChange={(e) => updateField('faq_title_prefix', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className={LABEL_CLASS}>Heading Accent (Bold)</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={value.faq_title_accent}
                    onChange={(e) => updateField('faq_title_accent', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-[#e4ecf4] pt-4">
                {value.faqs.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#52687c]">
                    No FAQ items yet. Click &ldquo;Add FAQ&rdquo; to create one.
                  </p>
                ) : (
                  value.faqs.map((item, idx) => (
                    <div
                      key={idx}
                      className="space-y-2.5 rounded-lg border border-[#e4ecf4] bg-[#f8fbff] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#52687c]">
                          Question {idx + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label={`Move question ${idx + 1} up`}
                            onClick={() => moveFaq(idx, -1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-[#dce6f0] bg-white text-[#52687c] hover:text-[#092035] disabled:opacity-40 sm:h-7 sm:w-7"
                          >
                            <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === value.faqs.length - 1}
                            aria-label={`Move question ${idx + 1} down`}
                            onClick={() => moveFaq(idx, 1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-[#dce6f0] bg-white text-[#52687c] hover:text-[#092035] disabled:opacity-40 sm:h-7 sm:w-7"
                          >
                            <ArrowDown className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete question ${idx + 1}`}
                            onClick={() => removeFaq(idx)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-[#dce6f0] bg-white text-[#6b8197] hover:bg-[#fee2e2] hover:text-[#991b1b] sm:h-7 sm:w-7"
                          >
                            <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        maxLength={200}
                        value={item.q}
                        onChange={(e) => updateFaq(idx, { q: e.target.value })}
                        placeholder="Question"
                        className={INPUT_CLASS}
                      />
                      <textarea
                        rows={2}
                        maxLength={800}
                        value={item.a}
                        onChange={(e) => updateFaq(idx, { a: e.target.value })}
                        placeholder="Answer"
                        className={TEXTAREA_CLASS}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {section === 'footer' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#092035]">Footer Content</h2>
                <p className="text-xs text-[#52687c]">
                  Description and copyright line shown at the bottom of the storefront.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS}>Brand Tagline</label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={value.footer_tagline}
                  onChange={(e) => updateField('footer_tagline', e.target.value)}
                  className={TEXTAREA_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Copyright Text</label>
                <input
                  type="text"
                  maxLength={120}
                  value={value.copyright_text}
                  onChange={(e) => updateField('copyright_text', e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Save / Reset bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#dce6f0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-start">
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d2dfec] bg-white px-3.5 text-xs font-semibold text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset defaults</span>
          </button>
          {dirty && (
            <span className="text-xs font-medium text-[#b45309]">Unsaved changes</span>
          )}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(value)}
          className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] px-6 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-10 sm:w-auto"
        >
          {saving ? 'Saving…' : 'Save Site Content'}
        </button>
      </div>

      {confirmReset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => setConfirmReset(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#dce6f0] bg-white p-6 shadow-xl"
          >
            <h3 className="mb-2 text-lg font-bold text-[#092035]">Reset site content?</h3>
            <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
              This restores every heading, description, trust item, stat card, and FAQ to the
              default text. Click Save Site Content afterward to apply it live.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] sm:h-9 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(DEFAULT_SITE_CONTENT);
                  setConfirmReset(false);
                }}
                className="h-10 w-full cursor-pointer rounded-lg bg-[#092035] px-4 text-sm font-semibold text-white hover:bg-[#143656] sm:h-9 sm:w-auto"
              >
                Restore Defaults
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { Check, ExternalLink, MessageCircle, Phone, Send } from 'lucide-react';
import {
  buildTelUrl,
  buildTelegramUrl,
  buildWhatsAppUrl,
  type SiteContent,
} from '../lib/siteContent.ts';

interface ContactSettingsPanelProps {
  value: SiteContent;
  onChange: (next: SiteContent) => void;
  onSave: (next: SiteContent) => Promise<void>;
  saving: boolean;
  dirty: boolean;
}

const INPUT_CLASS =
  'h-11 w-full rounded-lg border border-[#cbd9e8] bg-white px-3.5 font-mono text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:h-10 sm:text-sm';

export function ContactSettingsPanel({
  value,
  onChange,
  onSave,
  saving,
  dirty,
}: ContactSettingsPanelProps) {
  const effectiveWhatsApp = value.whatsapp_number || '';
  const effectiveTelegram = value.telegram_contact || '';

  const telUrl = buildTelUrl(value.contact_phone);
  const waUrl = buildWhatsAppUrl(
    effectiveWhatsApp,
    `Hi ${value.site_name}, I would like to place an order.`,
  );
  const tgUrl = buildTelegramUrl(
    effectiveTelegram,
    `Hi ${value.site_name}, I would like to place an order.`,
  );

  function updateField<K extends keyof SiteContent>(key: K, nextValue: SiteContent[K]) {
    onChange({ ...value, [key]: nextValue });
  }

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6 lg:col-span-8">
          <div>
            <h2 className="text-base font-bold text-[#092035]">
              Customer Contact &amp; Messaging
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#52687c]">
              Set the mobile number customers can call or message on WhatsApp and Telegram
              when they want to buy. Leave a field blank to hide that button on the
              storefront.
            </p>
          </div>

          {/* Mobile Phone */}
          <div className="rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-4">
            <div className="mb-2 flex items-center gap-2">
              <Phone className="h-4 w-4 text-[#092035]" />
              <label htmlFor="contact-phone" className="text-sm font-semibold text-[#092035]">
                Mobile Number
              </label>
            </div>
            <input
              id="contact-phone"
              type="tel"
              maxLength={24}
              value={value.contact_phone}
              onChange={(e) => updateField('contact_phone', e.target.value)}
              placeholder="+1 555 123 4567"
              className={INPUT_CLASS}
            />
            <p className="mt-1.5 text-[11.5px] text-[#647b91]">
              Include your country code (for example <span className="font-mono">+1</span>,{' '}
              <span className="font-mono">+44</span>, or <span className="font-mono">+254</span>
              ). Shown in the storefront footer as a tap-to-call link.
            </p>
            {value.contact_phone.trim() && !telUrl && (
              <p className="mt-1.5 text-xs font-medium text-[#b45309]">
                Enter 7–15 digits for a valid phone number.
              </p>
            )}
          </div>

          {/* WhatsApp */}
          <div className="rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-[#16a34a]" />
                <label
                  htmlFor="whatsapp-number"
                  className="text-sm font-semibold text-[#092035]"
                >
                  WhatsApp Number
                </label>
              </div>
              {value.contact_phone.trim() &&
                value.whatsapp_number.trim() !== value.contact_phone.trim() && (
                  <button
                    type="button"
                    onClick={() => updateField('whatsapp_number', value.contact_phone.trim())}
                    className="cursor-pointer rounded-md border border-[#cddbe8] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    Use mobile number
                  </button>
                )}
            </div>
            <input
              id="whatsapp-number"
              type="tel"
              maxLength={24}
              value={value.whatsapp_number}
              onChange={(e) => updateField('whatsapp_number', e.target.value)}
              placeholder="+1 555 123 4567"
              className={INPUT_CLASS}
            />
            <p className="mt-1.5 text-[11.5px] text-[#647b91]">
              Opens a pre-filled WhatsApp chat with the customer&apos;s cart items or order
              number.
            </p>
            {value.whatsapp_number.trim() && !waUrl && (
              <p className="mt-1.5 text-xs font-medium text-[#b45309]">
                Enter 7–15 digits including country code so WhatsApp can open this number.
              </p>
            )}
          </div>

          {/* Telegram */}
          <div className="rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-[#0284c7]" />
                <label
                  htmlFor="telegram-contact"
                  className="text-sm font-semibold text-[#092035]"
                >
                  Telegram Number or Username
                </label>
              </div>
              {value.contact_phone.trim() &&
                value.telegram_contact.trim() !== value.contact_phone.trim() && (
                  <button
                    type="button"
                    onClick={() => updateField('telegram_contact', value.contact_phone.trim())}
                    className="cursor-pointer rounded-md border border-[#cddbe8] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#092035] hover:bg-[#edf3f9]"
                  >
                    Use mobile number
                  </button>
                )}
            </div>
            <input
              id="telegram-contact"
              type="text"
              maxLength={40}
              value={value.telegram_contact}
              onChange={(e) => updateField('telegram_contact', e.target.value)}
              placeholder="+1 555 123 4567 or @rushmoda"
              className={INPUT_CLASS}
            />
            <p className="mt-1.5 text-[11.5px] text-[#647b91]">
              Accepts a mobile number with country code (for example{' '}
              <span className="font-mono">+15551234567</span>) or a public Telegram username
              (for example <span className="font-mono">@rushmoda</span>).
            </p>
            {value.telegram_contact.trim() && !tgUrl && (
              <p className="mt-1.5 text-xs font-medium text-[#b45309]">
                Enter a valid phone number (7–15 digits) or Telegram username (4–32 letters,
                numbers, or underscores).
              </p>
            )}
          </div>
        </div>

        {/* Live storefront preview */}
        <aside className="flex flex-col rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6 lg:col-span-4">
          <h3 className="mb-1 text-sm font-bold text-[#092035]">Live Link Preview</h3>
          <p className="mb-4 text-xs text-[#52687c]">
            These buttons appear in the cart drawer, order confirmation, footer, and
            floating quick-contact bar.
          </p>

          <div className="space-y-2.5">
            {telUrl ? (
              <a
                href={telUrl}
                className="flex h-11 items-center justify-between gap-2 rounded-lg border border-[#d2dfec] bg-[#f8fbff] px-3.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
              >
                <span className="flex items-center gap-2 truncate">
                  <Phone className="h-4 w-4 shrink-0" />
                  <span className="truncate font-mono">{value.contact_phone}</span>
                </span>
                <Check className="h-3.5 w-3.5 shrink-0 text-[#166534]" />
              </a>
            ) : (
              <div className="flex h-11 items-center rounded-lg border border-dashed border-[#d2dfec] px-3.5 text-xs text-[#647b91]">
                Mobile call link hidden
              </div>
            )}

            {waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-11 items-center justify-between gap-2 rounded-lg bg-[#16a34a] px-3.5 text-xs font-semibold text-white hover:bg-[#15803d]"
              >
                <span className="flex items-center gap-2">
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <span>Test WhatsApp Link</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ) : (
              <div className="flex h-11 items-center rounded-lg border border-dashed border-[#d2dfec] px-3.5 text-xs text-[#647b91]">
                WhatsApp button hidden
              </div>
            )}

            {tgUrl ? (
              <a
                href={tgUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-11 items-center justify-between gap-2 rounded-lg bg-[#0284c7] px-3.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
              >
                <span className="flex items-center gap-2">
                  <Send className="h-4 w-4 shrink-0" />
                  <span>Test Telegram Link</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>
            ) : (
              <div className="flex h-11 items-center rounded-lg border border-dashed border-[#d2dfec] px-3.5 text-xs text-[#647b91]">
                Telegram button hidden
              </div>
            )}
          </div>

          <p className="mt-4 text-[11.5px] leading-relaxed text-[#647b91]">
            Tip: For Telegram, customers can always message a public username even if your
            account hides your phone number from strangers in Privacy settings.
          </p>
        </aside>
      </div>

      {/* Save bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#dce6f0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3.5">
        <div className="text-xs font-medium">
          {dirty ? (
            <span className="text-[#b45309]">Unsaved contact changes</span>
          ) : (
            <span className="text-[#52687c]">Contact details are up to date</span>
          )}
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave(value)}
          className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] px-6 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-10 sm:w-auto"
        >
          {saving ? 'Saving…' : 'Save Contact Numbers'}
        </button>
      </div>
    </section>
  );
}

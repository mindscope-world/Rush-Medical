import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Unlink,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import {
  buildWhatsAppUrl,
  isValidTelegramChatId,
  type SiteContent,
  type TelegramRoutingMode,
  type TelegramSalesRep,
} from '../lib/siteContent.ts';
import {
  createTelegramInviteDoc,
  deleteTelegramInviteDoc,
  markTelegramInviteUsed,
} from '../lib/storeService.ts';

interface TelegramSalesTeamPanelProps {
  value: SiteContent;
  adminEmail: string;
  onChange: (next: SiteContent) => void;
  onPersist: (next: SiteContent, successMessage?: string) => Promise<void>;
  authFetch: (url: string, options?: RequestInit) => Promise<unknown>;
}

type WebhookStatus = 'active' | 'pending' | 'error';

interface BotInfo {
  configured: boolean;
  botUsername?: string;
  botName?: string;
  webhookUrl?: string;
  webhookActive?: boolean;
  webhookStatus?: WebhookStatus;
  pendingUpdateCount?: number;
  maxConnections?: number | null;
  allowedUpdates?: string[];
  hasCustomCertificate?: boolean;
  lastErrorDate?: string | null;
  lastErrorMessage?: string | null;
  checkedAt?: string;
  error?: string;
}

interface ActiveInviteLink {
  repId: string;
  repName: string;
  repPhone: string;
  inviteUrl: string;
  expiresAt: string;
}

const ROUTING_OPTIONS: Array<{
  mode: TelegramRoutingMode;
  title: string;
  desc: string;
}> = [
  {
    mode: 'customer_choice',
    title: 'Customer Picks Rep',
    desc: 'Shoppers choose which salesperson assists them at checkout.',
  },
  {
    mode: 'round_robin',
    title: 'Auto-Rotate (Fair Split)',
    desc: 'Each new order automatically rotates to the next active rep.',
  },
  {
    mode: 'broadcast',
    title: 'Send to All Active',
    desc: 'Every active salesperson receives a copy of each new order.',
  },
];

function makeRepId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `rep-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function TelegramSalesTeamPanel({
  value,
  adminEmail,
  onChange,
  onPersist,
  authFetch,
}: TelegramSalesTeamPanelProps) {
  const reps = value.telegram_sales_reps || [];
  const pendingReps = useMemo(
    () => reps.filter((r) => r.connection_status === 'pending' && r.invite_token_hash),
    [reps],
  );
  const connectedCount = useMemo(
    () => reps.filter((r) => r.telegram_connected && r.active).length,
    [reps],
  );

  const [botInfo, setBotInfo] = useState<BotInfo | null>(null);
  const [checkingWebhook, setCheckingWebhook] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  // Add salesperson modal
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newTelegram, setNewTelegram] = useState('');
  const [newWhatsApp, setNewWhatsApp] = useState('');
  const [newActive, setNewActive] = useState(true);
  const [creating, setCreating] = useState(false);

  // Per-row state
  const [busyRepId, setBusyRepId] = useState<string | null>(null);
  const [testingRepId, setTestingRepId] = useState<string | null>(null);
  const [manualRepId, setManualRepId] = useState<string | null>(null);
  const [manualChatInput, setManualChatInput] = useState('');
  const [sessionInviteUrls, setSessionInviteUrls] = useState<Record<string, ActiveInviteLink>>({});
  const [highlightedInvite, setHighlightedInvite] = useState<ActiveInviteLink | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;
  const syncingRef = useRef(false);

  const loadBotInfo = useCallback(
    async (manual = false) => {
      if (manual) {
        setCheckingWebhook(true);
        setPanelError(null);
      }
      try {
        const info = (await authFetch('/api/admin/telegram/bot-info')) as BotInfo;
        setBotInfo(info);
      } catch (err) {
        setBotInfo((prev) =>
          prev?.configured
            ? {
                ...prev,
                webhookStatus: 'error',
                lastErrorMessage:
                  err instanceof Error
                    ? err.message
                    : 'Unable to check Telegram webhook status.',
                checkedAt: new Date().toISOString(),
              }
            : {
                configured: true,
                webhookStatus: 'error',
                lastErrorMessage:
                  err instanceof Error
                    ? err.message
                    : 'Unable to check Telegram webhook status.',
                checkedAt: new Date().toISOString(),
              },
        );
      } finally {
        if (manual) setCheckingWebhook(false);
      }
    },
    [authFetch],
  );

  useEffect(() => {
    void loadBotInfo(false);
  }, [loadBotInfo]);

  // Periodically check Telegram getWebhookInfo every 30s while tab is visible
  useEffect(() => {
    if (!botInfo?.configured) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBotInfo(false);
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [botInfo?.configured, loadBotInfo]);

  const syncPendingConnections = useCallback(
    async (silent = false) => {
      const current = valueRef.current;
      const currentReps = current.telegram_sales_reps || [];
      const pending = currentReps.filter(
        (r) => r.connection_status === 'pending' && r.invite_token_hash,
      );
      if (pending.length === 0 || syncingRef.current) return;

      syncingRef.current = true;
      if (!silent) {
        setSyncing(true);
        setPanelError(null);
      }

      try {
        const existingChatIds: Record<string, string> = {};
        for (const r of currentReps) {
          if (r.telegram_connected && r.chat_id) {
            existingChatIds[r.id] = r.chat_id;
          }
        }

        const res = (await authFetch('/api/admin/telegram/sync-connections', {
          method: 'POST',
          body: JSON.stringify({
            siteName: current.site_name,
            existingChatIds,
            pendingInvites: pending.map((r) => ({
              tokenHash: r.invite_token_hash,
              salespersonId: r.id,
              salespersonName: r.name || 'Sales Rep',
              expiresAt: r.invite_expires_at,
            })),
          }),
        })) as {
          matched?: Array<{
            salespersonId: string;
            tokenHash: string;
            chatId: string;
            username: string;
            firstName: string;
            connectedAt: string;
          }>;
          conflicts?: Array<{ salespersonId: string; message: string }>;
        };

        if (Array.isArray(res.conflicts) && res.conflicts.length > 0) {
          setPanelError(res.conflicts.map((c) => c.message).join(' '));
        }

        const matched = Array.isArray(res.matched) ? res.matched : [];
        if (matched.length > 0) {
          const matchByRepId = new Map(matched.map((m) => [m.salespersonId, m]));
          const nextReps: TelegramSalesRep[] = currentReps.map((rep) => {
            const m = matchByRepId.get(rep.id);
            if (!m) return rep;
            return {
              ...rep,
              chat_id: m.chatId,
              telegram_contact: m.username
                ? `@${m.username}`
                : rep.telegram_contact,
              telegram_connected: true,
              connection_status: 'connected',
              connected_at: m.connectedAt || new Date().toISOString(),
              invite_expires_at: '',
              invite_token_hash: '',
            };
          });

          const nextContent: SiteContent = {
            ...current,
            telegram_sales_reps: nextReps,
          };
          onChange(nextContent);
          await onPersist(
            nextContent,
            `Connected ${matched.length} ${
              matched.length === 1 ? 'salesperson' : 'salespeople'
            } on Telegram.`,
          );

          for (const m of matched) {
            await markTelegramInviteUsed({
              tokenHash: m.tokenHash,
              claimedChatId: m.chatId,
              claimedUsername: m.username || undefined,
            }).catch(() => {});
          }

          setSessionInviteUrls((prev) => {
            const copy = { ...prev };
            for (const m of matched) delete copy[m.salespersonId];
            return copy;
          });
          setHighlightedInvite((prev) =>
            prev && matchByRepId.has(prev.repId) ? null : prev,
          );
          setPanelNotice(
            `${matched.map((m) => (m.username ? `@${m.username}` : m.firstName || 'Rep')).join(', ')} connected automatically!`,
          );
        } else if (!silent) {
          setPanelNotice('Checked Telegram — no new activations yet.');
        }
      } catch (err) {
        if (!silent) {
          setPanelError(
            err instanceof Error ? err.message : 'Unable to check Telegram status.',
          );
        }
      } finally {
        syncingRef.current = false;
        if (!silent) setSyncing(false);
      }
    },
    [authFetch, onChange, onPersist],
  );

  // Quietly poll every 5s while waiting for any pending salesperson to click Start
  useEffect(() => {
    if (pendingReps.length === 0 || !botInfo?.configured) return;
    const timer = window.setInterval(() => {
      void syncPendingConnections(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pendingReps.length, botInfo?.configured, syncPendingConnections]);

  async function handleSetupWebhook() {
    setWebhookBusy(true);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const publicBaseUrl = window.location.origin;
      const res = (await authFetch('/api/admin/telegram/setup-webhook', {
        method: 'POST',
        body: JSON.stringify({ publicBaseUrl }),
      })) as { webhookUrl?: string };
      setPanelNotice(
        `Telegram webhook connected${res.webhookUrl ? ` to ${res.webhookUrl}` : ''}.`,
      );
      await loadBotInfo();
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Could not connect Telegram webhook.',
      );
    } finally {
      setWebhookBusy(false);
    }
  }

  async function issueInviteForRep(rep: TelegramSalesRep, baseReps: TelegramSalesRep[]) {
    const inviteRes = (await authFetch('/api/admin/telegram/create-invite', {
      method: 'POST',
    })) as {
      tokenHash: string;
      inviteUrl: string;
      expiresAt: string;
    };

    // Clean up old unused invite hash if regenerating
    if (rep.invite_token_hash) {
      await deleteTelegramInviteDoc(rep.invite_token_hash).catch(() => {});
    }

    await createTelegramInviteDoc({
      tokenHash: inviteRes.tokenHash,
      salespersonId: rep.id,
      salespersonName: rep.name || 'Sales Rep',
      expiresAtIso: inviteRes.expiresAt,
      createdByEmail: adminEmail,
    });

    const updatedReps: TelegramSalesRep[] = baseReps.map((r) =>
      r.id === rep.id
        ? {
            ...r,
            chat_id: '',
            telegram_connected: false,
            connection_status: 'pending',
            connected_at: '',
            invite_expires_at: inviteRes.expiresAt,
            invite_token_hash: inviteRes.tokenHash,
          }
        : r,
    );

    const nextContent: SiteContent = {
      ...valueRef.current,
      telegram_sales_reps: updatedReps,
    };
    onChange(nextContent);
    await onPersist(
      nextContent,
      `Invite link generated for ${rep.name || 'salesperson'}.`,
    );

    const linkObj: ActiveInviteLink = {
      repId: rep.id,
      repName: rep.name || 'Sales Rep',
      repPhone: rep.phone || rep.whatsapp_number || '',
      inviteUrl: inviteRes.inviteUrl,
      expiresAt: inviteRes.expiresAt,
    };
    setSessionInviteUrls((prev) => ({ ...prev, [rep.id]: linkObj }));
    setHighlightedInvite(linkObj);
  }

  async function handleCreateSalesperson(e: FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      setPanelError('Enter a salesperson name.');
      return;
    }
    if (reps.length >= 25) {
      setPanelError('Maximum of 25 salespeople reached.');
      return;
    }

    setCreating(true);
    setPanelError(null);
    setPanelNotice(null);

    const rep: TelegramSalesRep = {
      id: makeRepId(),
      name: cleanName.slice(0, 60),
      email: newEmail.trim().slice(0, 120),
      phone: newPhone.trim().slice(0, 24),
      chat_id: '',
      telegram_contact: newTelegram.trim().slice(0, 40),
      whatsapp_number: (newWhatsApp.trim() || newPhone.trim()).slice(0, 24),
      active: newActive,
      telegram_connected: false,
      connection_status: 'disconnected',
      connected_at: '',
      invite_expires_at: '',
      invite_token_hash: '',
    };

    const nextReps = [...reps, rep];
    try {
      if (botInfo?.configured) {
        await issueInviteForRep(rep, nextReps);
        setPanelNotice(`Created ${rep.name} and generated their Telegram invite link.`);
      } else {
        const nextContent: SiteContent = {
          ...value,
          telegram_sales_reps: nextReps,
        };
        onChange(nextContent);
        await onPersist(nextContent, `Added ${rep.name}.`);
        setPanelNotice(
          `Added ${rep.name}. Set TELEGRAM_BOT_TOKEN on your server to generate automatic Telegram invite links.`,
        );
      }

      setAddOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPhone('');
      setNewTelegram('');
      setNewWhatsApp('');
      setNewActive(true);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Unable to add salesperson.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleGenerateInvite(rep: TelegramSalesRep) {
    setBusyRepId(rep.id);
    setPanelError(null);
    setPanelNotice(null);
    try {
      await issueInviteForRep(rep, reps);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Unable to generate invite link.',
      );
    } finally {
      setBusyRepId(null);
    }
  }

  async function handleDisconnect(rep: TelegramSalesRep) {
    setBusyRepId(rep.id);
    setPanelError(null);
    setPanelNotice(null);
    try {
      if (rep.invite_token_hash) {
        await deleteTelegramInviteDoc(rep.invite_token_hash).catch(() => {});
      }
      const nextReps: TelegramSalesRep[] = reps.map((r) =>
        r.id === rep.id
          ? {
              ...r,
              chat_id: '',
              telegram_connected: false,
              connection_status: 'disconnected',
              connected_at: '',
              invite_expires_at: '',
              invite_token_hash: '',
            }
          : r,
      );
      const nextContent: SiteContent = { ...value, telegram_sales_reps: nextReps };
      onChange(nextContent);
      await onPersist(nextContent, `Disconnected Telegram for ${rep.name}.`);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Unable to disconnect salesperson.',
      );
    } finally {
      setBusyRepId(null);
    }
  }

  async function handleRemoveRep(rep: TelegramSalesRep) {
    setBusyRepId(rep.id);
    setPanelError(null);
    try {
      if (rep.invite_token_hash) {
        await deleteTelegramInviteDoc(rep.invite_token_hash).catch(() => {});
      }
      const nextReps = reps.filter((r) => r.id !== rep.id);
      const nextContent: SiteContent = { ...value, telegram_sales_reps: nextReps };
      onChange(nextContent);
      await onPersist(nextContent, `Removed ${rep.name || 'salesperson'}.`);
      if (highlightedInvite?.repId === rep.id) setHighlightedInvite(null);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Unable to remove salesperson.',
      );
    } finally {
      setBusyRepId(null);
    }
  }

  async function handleToggleActive(rep: TelegramSalesRep, active: boolean) {
    const nextReps = reps.map((r) => (r.id === rep.id ? { ...r, active } : r));
    const nextContent: SiteContent = { ...value, telegram_sales_reps: nextReps };
    onChange(nextContent);
    await onPersist(nextContent);
  }

  async function handleSaveManualChatId(rep: TelegramSalesRep) {
    const clean = manualChatInput.trim();
    if (!isValidTelegramChatId(clean)) {
      setPanelError('Enter a valid numeric Chat ID (e.g. 126098102 or -100...) or @channel.');
      return;
    }
    const duplicate = reps.find(
      (r) => r.id !== rep.id && r.telegram_connected && r.chat_id === clean,
    );
    if (duplicate) {
      setPanelError(
        `Chat ID ${clean} is already assigned to ${duplicate.name || 'another salesperson'}.`,
      );
      return;
    }

    setBusyRepId(rep.id);
    setPanelError(null);
    try {
      if (rep.invite_token_hash) {
        await deleteTelegramInviteDoc(rep.invite_token_hash).catch(() => {});
      }
      const nextReps: TelegramSalesRep[] = reps.map((r) =>
        r.id === rep.id
          ? {
              ...r,
              chat_id: clean,
              telegram_connected: true,
              connection_status: 'connected',
              connected_at: new Date().toISOString(),
              invite_expires_at: '',
              invite_token_hash: '',
            }
          : r,
      );
      const nextContent: SiteContent = { ...value, telegram_sales_reps: nextReps };
      onChange(nextContent);
      await onPersist(nextContent, `Connected ${rep.name} (${clean}).`);
      setManualRepId(null);
      setManualChatInput('');
    } finally {
      setBusyRepId(null);
    }
  }

  async function handleTestRep(rep: TelegramSalesRep) {
    setTestingRepId(rep.id);
    setPanelError(null);
    setPanelNotice(null);
    try {
      await authFetch('/api/admin/telegram/test', {
        method: 'POST',
        body: JSON.stringify({
          chatId: rep.chat_id,
          repName: rep.name || 'Sales Rep',
          siteName: value.site_name,
        }),
      });
      setPanelNotice(`Test message sent to ${rep.name} on Telegram!`);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Unable to send test message.',
      );
    } finally {
      setTestingRepId(null);
    }
  }

  async function copyLink(url: string, id: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      setPanelError('Could not copy link automatically. Select and copy it manually.');
    }
  }

  function renderStatusBadge(rep: TelegramSalesRep) {
    if (rep.telegram_connected && rep.chat_id) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-[#dcfce7] px-2.5 py-0.5 text-[11px] font-semibold text-[#166534]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#16a34a]" />
          Connected
        </span>
      );
    }
    if (rep.connection_status === 'pending') {
      const expired =
        Boolean(rep.invite_expires_at) && Date.now() > Date.parse(rep.invite_expires_at);
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
            expired
              ? 'bg-[#fee2e2] text-[#991b1b]'
              : 'bg-[#fef3c7] text-[#92400e]'
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              expired ? 'bg-[#dc2626]' : 'bg-[#d97706]'
            }`}
          />
          {expired ? 'Invite Expired' : 'Pending'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#e2e8f0] px-2.5 py-0.5 text-[11px] font-semibold text-[#475569]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#64748b]" />
        Disconnected
      </span>
    );
  }

  return (
    <div className="space-y-5 rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Users className="h-4 w-4 text-[#0284c7]" />
            <h2 className="text-base font-bold text-[#092035]">
              Telegram Sales Team Onboarding
            </h2>
            <span className="rounded-md bg-[#edf3f9] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#3b5268] tabular-nums">
              {connectedCount} connected
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#52687c]">
            Add a salesperson to generate a unique, single-use Telegram invite link. Once
            they tap <strong>Start</strong>, their Chat ID and username connect
            automatically—no manual lookups needed.
          </p>
        </div>

        <button
          type="button"
          disabled={reps.length >= 25}
          onClick={() => {
            setPanelError(null);
            setAddOpen(true);
          }}
          className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-4 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#143656] disabled:opacity-55 sm:h-9 sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Add Salesperson</span>
        </button>
      </div>

      {/* Bot & Webhook Connection Bar */}
      {(() => {
        const effectiveWebhookStatus: WebhookStatus =
          botInfo?.webhookStatus ||
          (botInfo?.lastErrorMessage
            ? 'error'
            : botInfo?.webhookUrl && !botInfo.pendingUpdateCount
              ? 'active'
              : 'pending');
        const pendingCount = Number(botInfo?.pendingUpdateCount || 0);
        const statusDotClass =
          effectiveWebhookStatus === 'active'
            ? 'bg-[#16a34a]'
            : effectiveWebhookStatus === 'error'
              ? 'bg-[#dc2626]'
              : 'bg-[#d97706]';
        const statusTextClass =
          effectiveWebhookStatus === 'active'
            ? 'font-semibold text-[#166534]'
            : effectiveWebhookStatus === 'error'
              ? 'font-semibold text-[#991b1b]'
              : 'font-semibold text-[#b45309]';
        const statusLabel =
          effectiveWebhookStatus === 'active'
            ? 'Webhook Active'
            : effectiveWebhookStatus === 'error'
              ? 'Webhook Error'
              : 'Webhook Pending';

        return (
          <div className="space-y-2 rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 text-xs leading-relaxed text-[#3b5268]">
                {botInfo === null ? (
                  <span>Checking Telegram bot &amp; webhook status…</span>
                ) : !botInfo.configured ? (
                  <span>
                    Set{' '}
                    <strong className="font-mono text-[#092035]">
                      TELEGRAM_BOT_TOKEN
                    </strong>{' '}
                    in your server environment variables (and redeploy on Render) to enable
                    automatic invite links, webhooks, and order alerts.
                  </span>
                ) : (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {botInfo.botUsername && (
                        <>
                          <span>
                            Bot:{' '}
                            <strong className="font-mono text-[#092035]">
                              @{botInfo.botUsername}
                            </strong>
                          </span>
                          <span aria-hidden="true" className="text-[#cbd5e1]">
                            ·
                          </span>
                        </>
                      )}
                      <span className={`inline-flex items-center gap-1.5 ${statusTextClass}`}>
                        <span
                          aria-hidden="true"
                          className={`inline-block h-2 w-2 rounded-full ${statusDotClass}`}
                        />
                        <span>{statusLabel}</span>
                      </span>
                      <span aria-hidden="true" className="text-[#cbd5e1]">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-[#52687c] tabular-nums">
                        {pendingCount} pending
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#647b91]">
                      {botInfo.webhookUrl ? (
                        <span className="truncate font-mono">{botInfo.webhookUrl}</span>
                      ) : (
                        <span>
                          No webhook registered yet — Auto-Sync active for onboarding links.
                        </span>
                      )}
                      {botInfo.allowedUpdates && botInfo.allowedUpdates.length > 0 && (
                        <span>({botInfo.allowedUpdates.join(', ')})</span>
                      )}
                      {botInfo.checkedAt && (
                        <span>
                          · Checked{' '}
                          {new Date(botInfo.checkedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {botInfo?.configured && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={checkingWebhook}
                    onClick={() => void loadBotInfo(true)}
                    className="flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-[#cbd9e8] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingWebhook ? 'animate-spin' : ''}`}
                    />
                    <span>Check Webhook</span>
                  </button>
                  {pendingReps.length > 0 && (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void syncPendingConnections(false)}
                      className="flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-[#cbd9e8] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                      />
                      <span>Sync Reps</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={webhookBusy}
                    onClick={() => void handleSetupWebhook()}
                    className="flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-[#0284c7]/30 bg-white px-3 text-xs font-semibold text-[#0284c7] hover:bg-[#f0f9ff] disabled:opacity-60"
                  >
                    {webhookBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Webhook className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {botInfo.webhookUrl ? 'Refresh Webhook' : 'Enable Webhook'}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {botInfo?.configured && botInfo.lastErrorMessage && (
              <p className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[11.5px] leading-snug text-[#991b1b]">
                <strong className="font-semibold">Last Telegram error:</strong>{' '}
                {botInfo.lastErrorMessage}
                {botInfo.lastErrorDate
                  ? ` (${new Date(botInfo.lastErrorDate).toLocaleString([], {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })})`
                  : ''}
              </p>
            )}
          </div>
        );
      })()}

      {/* Notices & Errors */}
      {panelError && (
        <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]">
          {panelError}
        </div>
      )}
      {panelNotice && (
        <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3.5 py-2.5 text-xs font-medium text-[#166534]">
          {panelNotice}
        </div>
      )}

      {/* Newly Generated Invite Link Highlight Card */}
      {highlightedInvite && (
        <div className="rounded-xl border border-[#bae6fd] bg-[#f0f9ff] p-4">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-[#0c4a6e]">
                Invite Link Ready for {highlightedInvite.repName}
              </p>
              <p className="text-xs text-[#0369a1]">
                Single-use link · expires{' '}
                {new Date(highlightedInvite.expiresAt).toLocaleString([], {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHighlightedInvite(null)}
              aria-label="Dismiss invite link"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#0369a1] hover:bg-[#e0f2fe]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              readOnly
              value={highlightedInvite.inviteUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="h-10 min-w-0 flex-1 rounded-lg border border-[#7dd3fc] bg-white px-3 font-mono text-xs text-[#092035] focus:outline-none"
            />
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void copyLink(highlightedInvite.inviteUrl, 'banner')}
                className="flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[#0284c7] px-3.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
              >
                {copiedId === 'banner' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              {(() => {
                const shareMsg = `Hi ${highlightedInvite.repName}, tap this link and press Start in Telegram to receive ${value.site_name} customer orders:\n${highlightedInvite.inviteUrl}`;
                const waShare = buildWhatsAppUrl(highlightedInvite.repPhone, shareMsg);
                return waShare ? (
                  <a
                    href={waShare}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-10 items-center gap-1.5 rounded-lg bg-[#16a34a] px-3.5 text-xs font-semibold text-white hover:bg-[#15803d]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Send via WhatsApp</span>
                  </a>
                ) : null;
              })()}
            </div>
          </div>
          <p className="mt-2 text-[11px] text-[#0369a1]">
            Waiting for {highlightedInvite.repName} to open Telegram and press{' '}
            <strong>Start</strong> — status updates automatically.
          </p>
        </div>
      )}

      {/* Routing Mode */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {ROUTING_OPTIONS.map((option) => {
          const active = value.telegram_routing_mode === option.mode;
          return (
            <button
              key={option.mode}
              type="button"
              onClick={() =>
                onChange({ ...value, telegram_routing_mode: option.mode })
              }
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${
                active
                  ? 'border-[#0284c7] bg-[#f0f9ff] ring-1 ring-[#0284c7]/30'
                  : 'border-[#dce6f0] bg-[#f8fbff] hover:bg-[#eef4fa]'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#092035]">{option.title}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#0284c7]" />}
              </div>
              <p className="text-[11.5px] leading-snug text-[#52687c]">{option.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Team Table (Desktop) / Cards (Mobile) */}
      {reps.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#cbd9e8] bg-[#f8fbff] px-5 py-8 text-center">
          <p className="mb-1 text-sm font-semibold text-[#092035]">
            No salespeople added yet
          </p>
          <p className="mb-4 text-xs text-[#52687c]">
            Create your first salesperson to generate a unique Telegram onboarding link.
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#092035]/20 bg-white px-4 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add First Salesperson</span>
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {reps.map((rep) => {
              const sessionLink = sessionInviteUrls[rep.id];
              const isBusy = busyRepId === rep.id;
              return (
                <div
                  key={rep.id}
                  className="space-y-3 rounded-xl border border-[#dce6f0] bg-[#f8fbff] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#092035]">
                        {rep.name || 'Sales Rep'}
                      </p>
                      {(rep.email || rep.phone) && (
                        <p className="truncate text-[11px] text-[#52687c]">
                          {[rep.email, rep.phone].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                    {renderStatusBadge(rep)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#3b5268]">
                    <span>
                      Username:{' '}
                      <strong className="font-mono text-[#092035]">
                        {rep.telegram_contact || '—'}
                      </strong>
                    </span>
                    <span>
                      Chat ID:{' '}
                      <strong className="font-mono text-[#092035]">
                        {rep.chat_id || '—'}
                      </strong>
                    </span>
                  </div>
                  <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-[#3b5268]">
                    <input
                      type="checkbox"
                      checked={rep.active}
                      onChange={(e) => void handleToggleActive(rep, e.target.checked)}
                      className="h-4 w-4 cursor-pointer accent-[#092035]"
                    />
                    <span>{rep.active ? 'Active (receives orders)' : 'Paused'}</span>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {rep.telegram_connected && (
                      <>
                        <button
                          type="button"
                          disabled={testingRepId === rep.id || isBusy}
                          onClick={() => void handleTestRep(rep)}
                          className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:opacity-55"
                        >
                          <Send className="h-3 w-3" />
                          <span>Test</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleGenerateInvite(rep)}
                          className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                        >
                          <Link2 className="h-3 w-3" />
                          <span>Reconnect</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDisconnect(rep)}
                          className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#52687c] hover:bg-[#edf3f9]"
                        >
                          <Unlink className="h-3 w-3" />
                          <span>Disconnect</span>
                        </button>
                      </>
                    )}
                    {!rep.telegram_connected && (
                      <>
                        {sessionLink && (
                          <button
                            type="button"
                            onClick={() => void copyLink(sessionLink.inviteUrl, rep.id)}
                            className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
                          >
                            {copiedId === rep.id ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedId === rep.id ? 'Copied' : 'Copy Link'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy || !botInfo?.configured}
                          onClick={() => void handleGenerateInvite(rep)}
                          className="flex h-8.5 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-55"
                        >
                          <Link2 className="h-3 w-3" />
                          <span>
                            {rep.connection_status === 'pending'
                              ? 'Resend Invite'
                              : 'Generate Invite'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setManualRepId(manualRepId === rep.id ? null : rep.id);
                            setManualChatInput(rep.chat_id || '');
                          }}
                          className="flex h-8.5 cursor-pointer items-center rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#52687c] hover:bg-[#edf3f9]"
                        >
                          Manual ID
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemoveRep(rep)}
                      aria-label={`Remove ${rep.name}`}
                      className="flex h-8.5 w-8.5 cursor-pointer items-center justify-center rounded-lg border border-[#fecaca] bg-white text-[#991b1b] hover:bg-[#fef2f2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {manualRepId === rep.id && (
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={manualChatInput}
                        onChange={(e) => setManualChatInput(e.target.value)}
                        placeholder="e.g. 126098102 or -100..."
                        className="h-9 min-w-0 flex-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 font-mono text-xs focus:border-[#143656] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveManualChatId(rep)}
                        className="h-9 shrink-0 cursor-pointer rounded-lg bg-[#092035] px-3 text-xs font-semibold text-white hover:bg-[#143656]"
                      >
                        Save ID
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#dce6f0] md:block">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e4ecf4] bg-[#f8fbff] text-xs font-semibold text-[#52687c]">
                  <th className="px-4 py-3">Salesperson</th>
                  <th className="px-4 py-3">Telegram</th>
                  <th className="px-4 py-3">Chat ID</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2f7]">
                {reps.map((rep) => {
                  const sessionLink = sessionInviteUrls[rep.id];
                  const isBusy = busyRepId === rep.id;
                  return (
                    <tr key={rep.id} className="align-middle hover:bg-[#f8fbff]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={rep.active}
                            onChange={(e) => void handleToggleActive(rep, e.target.checked)}
                            aria-label={`Toggle active status for ${rep.name}`}
                            className="h-4 w-4 cursor-pointer accent-[#092035]"
                          />
                          <div>
                            <p className="font-semibold text-[#092035]">
                              {rep.name || 'Sales Rep'}
                              {!rep.active && (
                                <span className="ml-2 text-[10.5px] font-medium text-[#64748b]">
                                  (Paused)
                                </span>
                              )}
                            </p>
                            {(rep.email || rep.phone) && (
                              <p className="text-[11px] text-[#52687c]">
                                {[rep.email, rep.phone].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                        {manualRepId === rep.id && (
                          <div className="mt-2 flex max-w-xs gap-1.5 pl-6">
                            <input
                              type="text"
                              value={manualChatInput}
                              onChange={(e) => setManualChatInput(e.target.value)}
                              placeholder="126098102 or -100..."
                              className="h-8 min-w-0 flex-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 font-mono text-xs focus:border-[#143656] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveManualChatId(rep)}
                              className="h-8 shrink-0 cursor-pointer rounded-lg bg-[#092035] px-2.5 text-xs font-semibold text-white hover:bg-[#143656]"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#3b5268]">
                        {rep.telegram_contact || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#092035] tabular-nums">
                        {rep.chat_id || '—'}
                      </td>
                      <td className="px-4 py-3">{renderStatusBadge(rep)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {rep.telegram_connected ? (
                            <>
                              <button
                                type="button"
                                disabled={testingRepId === rep.id || isBusy}
                                onClick={() => void handleTestRep(rep)}
                                className="flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:opacity-55"
                              >
                                <Send className="h-3 w-3" />
                                <span>Test</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleGenerateInvite(rep)}
                                title="Generate new onboarding link"
                                className="flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                              >
                                <Link2 className="h-3 w-3" />
                                <span>Reconnect</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDisconnect(rep)}
                                title="Disconnect Telegram account"
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#cbd9e8] bg-white text-[#52687c] hover:bg-[#edf3f9]"
                              >
                                <Unlink className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              {sessionLink && (
                                <button
                                  type="button"
                                  onClick={() => void copyLink(sessionLink.inviteUrl, rep.id)}
                                  className="flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
                                >
                                  {copiedId === rep.id ? (
                                    <Check className="h-3 w-3" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  <span>{copiedId === rep.id ? 'Copied' : 'Copy'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBusy || !botInfo?.configured}
                                onClick={() => void handleGenerateInvite(rep)}
                                className="flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] disabled:opacity-55"
                              >
                                <Link2 className="h-3 w-3" />
                                <span>
                                  {rep.connection_status === 'pending'
                                    ? 'Resend'
                                    : 'Invite Link'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setManualRepId(manualRepId === rep.id ? null : rep.id);
                                  setManualChatInput(rep.chat_id || '');
                                }}
                                title="Set a Telegram group or numeric Chat ID manually"
                                className="flex h-8 cursor-pointer items-center rounded-lg border border-[#cbd9e8] bg-white px-2 text-xs font-semibold text-[#52687c] hover:bg-[#edf3f9]"
                              >
                                Manual
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRemoveRep(rep)}
                            title="Remove salesperson"
                            aria-label={`Remove ${rep.name}`}
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#64748b] hover:bg-[#fee2e2] hover:text-[#991b1b]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Add Salesperson Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => !creating && setAddOpen(false)}
        >
          <form
            onSubmit={handleCreateSalesperson}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-[#dce6f0] bg-white p-5 shadow-[0_24px_48px_rgba(9,32,53,0.22)] sm:p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#092035]">Add Salesperson</h3>
              <button
                type="button"
                disabled={creating}
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#092035]">
                Salesperson Name *
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Ashavian"
                className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Email (optional)
                </label>
                <input
                  type="email"
                  maxLength={120}
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="rep@example.com"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Phone (optional)
                </label>
                <input
                  type="tel"
                  maxLength={24}
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+254 700 000 000"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-xs text-[#092035] focus:border-[#143656] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Telegram Username (optional)
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={newTelegram}
                  onChange={(e) => setNewTelegram(e.target.value)}
                  placeholder="@Ashavian"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-xs text-[#092035] focus:border-[#143656] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  WhatsApp (optional)
                </label>
                <input
                  type="tel"
                  maxLength={24}
                  value={newWhatsApp}
                  onChange={(e) => setNewWhatsApp(e.target.value)}
                  placeholder="Same as phone if blank"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-xs text-[#092035] focus:border-[#143656] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-[#3b5268]">
              <input
                type="checkbox"
                checked={newActive}
                onChange={(e) => setNewActive(e.target.checked)}
                className="h-4 w-4 cursor-pointer accent-[#092035]"
              />
              <span>Active (eligible to receive orders immediately once connected)</span>
            </label>

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={creating}
                onClick={() => setAddOpen(false)}
                className="h-10 cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-60"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Generating…</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-4 w-4" />
                    <span>
                      {botInfo?.configured ? 'Generate Invite Link' : 'Add Salesperson'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

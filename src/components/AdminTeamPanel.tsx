import { useState, type FormEvent } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { Mail, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { auth, OWNER_ADMIN_EMAIL } from '../lib/firebase.ts';
import { addAdminMember, removeAdminMember } from '../lib/storeService.ts';
import type { AdminMember } from '../types.ts';

interface AdminTeamPanelProps {
  admins: AdminMember[];
  currentEmail: string;
  onChanged: (notice: string) => Promise<void>;
}

export function AdminTeamPanel({
  admins,
  currentEmail,
  onChanged,
}: AdminTeamPanelProps) {
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setAdding(true);
    try {
      await addAdminMember({
        email: newEmail,
        displayName: newName,
        addedByEmail: currentEmail,
      });
      const addedEmail = newEmail.trim().toLowerCase();
      setNewEmail('');
      setNewName('');
      await onChanged(`Added ${addedEmail} as an admin.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add admin account.',
      );
    } finally {
      setAdding(false);
    }
  }

  async function handleRemove(email: string) {
    setError(null);
    setStatusMsg(null);
    setRemovingEmail(email);
    try {
      await removeAdminMember(email);
      await onChanged(`Removed ${email} from admin access.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove admin.');
    } finally {
      setRemovingEmail(null);
    }
  }

  async function handleSendReset(email: string) {
    setError(null);
    setStatusMsg(null);
    setSendingReset(email);
    try {
      await sendPasswordResetEmail(auth, email);
      setStatusMsg(`Password reset email sent to ${email}.`);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'To send password reset emails, enable Email/Password under Firebase Console → Authentication → Sign-in method. Google Sign-In already works immediately.',
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to send password reset email.',
        );
      }
    } finally {
      setSendingReset(null);
    }
  }

  return (
    <section className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Add Admin Form */}
        <form
          onSubmit={handleAdd}
          className="space-y-4 rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6 lg:col-span-5"
        >
          <div className="flex items-start gap-2.5">
            <UserPlus className="mt-0.5 h-5 w-5 shrink-0 text-[#092035]" />
            <div>
              <h2 className="text-base font-bold text-[#092035]">Add Admin Account</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[#52687c]">
                Add as many admins as you need (2, 3, or more). Authorized emails can sign
                in permanently with Google or a verified email and password.
              </p>
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
              {error}
            </p>
          )}
          {statusMsg && (
            <p className="rounded-lg bg-[#f0fdf4] px-3 py-2 text-xs font-medium text-[#166534]">
              {statusMsg}
            </p>
          )}

          <div>
            <label
              htmlFor="admin-email-input"
              className="mb-1.5 block text-xs font-semibold text-[#092035]"
            >
              Admin Email Address
            </label>
            <input
              id="admin-email-input"
              type="email"
              required
              maxLength={120}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teammate@example.com"
              className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-white px-3.5 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:h-10 sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="admin-name-input"
              className="mb-1.5 block text-xs font-semibold text-[#092035]"
            >
              Display Name
            </label>
            <input
              id="admin-name-input"
              type="text"
              maxLength={80}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Store Manager"
              className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-white px-3.5 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:h-10 sm:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={adding}
            className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-10"
          >
            {adding ? 'Adding admin…' : 'Add Admin'}
          </button>

          <p className="text-[11.5px] leading-relaxed text-[#647b91]">
            Admin access is saved in cloud storage, so accounts and passwords never reset
            when the server restarts. Each new admin simply signs in with their authorized
            email.
          </p>
        </form>

        {/* Current Admin Roster */}
        <div className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-[#e4ecf4] px-4 py-4 sm:px-6">
            <div>
              <h2 className="text-base font-bold text-[#092035]">
                Authorized Admins ({admins.length})
              </h2>
              <p className="text-xs text-[#52687c]">
                The store owner account stays protected and cannot be removed.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#166534]" />
          </div>

          <div className="divide-y divide-[#edf2f7]">
            {admins.map((member) => {
              const isOwner =
                member.role === 'owner' ||
                member.email.toLowerCase() === OWNER_ADMIN_EMAIL;
              const isSelf = member.email.toLowerCase() === currentEmail.toLowerCase();

              return (
                <div
                  key={member.email}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[#092035]">
                        {member.displayName}
                      </p>
                      <span
                        className={`text-[11px] font-semibold ${
                          isOwner ? 'text-[#143656]' : 'text-[#52687c]'
                        }`}
                      >
                        {isOwner ? 'Owner' : 'Admin'}
                      </span>
                      {isSelf && (
                        <span className="text-[11px] font-medium text-[#166534]">
                          (You)
                        </span>
                      )}
                    </div>
                    <p className="truncate font-mono text-xs text-[#52687c]">
                      {member.email}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={sendingReset === member.email}
                      onClick={() => handleSendReset(member.email)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] whitespace-nowrap hover:bg-[#edf3f9] disabled:opacity-60"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>
                        {sendingReset === member.email ? 'Sending…' : 'Send Reset Email'}
                      </span>
                    </button>

                    {!isOwner && !isSelf && (
                      <button
                        type="button"
                        disabled={removingEmail === member.email}
                        onClick={() => handleRemove(member.email)}
                        aria-label={`Remove admin ${member.email}`}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#fee2e2] px-3 text-xs font-semibold text-[#991b1b] whitespace-nowrap hover:bg-[#fecaca] disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>
                          {removingEmail === member.email ? 'Removing…' : 'Remove'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

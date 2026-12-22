import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { apiRequest } from './store'
import type { CallContext, CallLog, Customer, IncomingCallEvent } from './types'

export type ActiveIncomingCall = IncomingCallEvent & {
  context: CallContext | null
  contextError: string
  liveStatus?: CallLog['status']
  liveDuration?: number
}

function formatDuration(seconds: number) {
  if (!seconds) return '0s'
  const minutes = Math.floor(seconds / 60)
  const remaining = seconds % 60
  return minutes > 0 ? `${minutes}m ${remaining}s` : `${remaining}s`
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed. Try again.'
}

function statusBadgeTone(status: string) {
  if (status === 'ANSWERED' || status === 'COMPLETED') return 'bg-emerald-100 text-emerald-800'
  if (['MISSED', 'FAILED', 'BUSY', 'NO_ANSWER', 'REJECTED'].includes(status)) return 'bg-rose-100 text-rose-800'
  return 'bg-sky-100 text-sky-800'
}

export default function IncomingCallPanel({
  call,
  onDismiss,
  onOpenCallLog,
  onOpenCustomer,
  onCustomerAttached,
}: {
  call: ActiveIncomingCall
  onDismiss: () => void
  onOpenCallLog: (callId: number) => void
  onOpenCustomer: (customer: Customer) => void
  onCustomerAttached: (callSid: string, customer: Customer) => void
}) {
  const [submitting, setSubmitting] = useState(false)
  const [attachError, setAttachError] = useState('')
  const [showRegisterForm, setShowRegisterForm] = useState(true)

  const context = call.context
  const customer = context?.customer
  const isExisting = Boolean(context?.is_existing && customer)
  const isAmbiguous = Boolean(context && !customer && context.ambiguous)
  const isNew = Boolean(context && !customer && !context.ambiguous)
  const currentStatus = call.liveStatus ?? context?.call?.status ?? 'RINGING'
  const currentDuration = call.liveDuration ?? context?.call?.duration_seconds ?? 0
  const isRinging = currentStatus === 'RINGING'
  const isActive = currentStatus === 'ANSWERED'
  const isMissed = ['MISSED', 'FAILED', 'BUSY', 'NO_ANSWER', 'REJECTED'].includes(currentStatus)

  const panelTone = isExisting
    ? 'border-emerald-200 bg-emerald-50/90'
    : isAmbiguous
      ? 'border-amber-300 bg-amber-50/90'
      : 'border-indigo-200 bg-indigo-50/90'

  const iconBg = isMissed
    ? 'bg-rose-600 text-white'
    : isExisting
      ? 'bg-emerald-600 text-white'
      : isAmbiguous
        ? 'bg-amber-600 text-white'
        : 'bg-indigo-600 text-white'

  const rippleTone = isExisting
    ? 'bg-emerald-400/50'
    : isAmbiguous
      ? 'bg-amber-400/50'
      : 'bg-indigo-400/50'

  const glowColor = isExisting
    ? 'rgba(16, 185, 129, 0.35)'
    : isAmbiguous
      ? 'rgba(245, 158, 11, 0.35)'
      : 'rgba(99, 102, 241, 0.35)'

  const liveDotTone = isRinging
    ? 'bg-sky-600'
    : isActive
      ? 'bg-emerald-600'
      : ''

  const dividerTone = isExisting
    ? 'border-emerald-200'
    : isAmbiguous
      ? 'border-amber-200'
      : 'border-indigo-200'

  const badgeTone = isExisting
    ? 'bg-emerald-700 text-white'
    : isAmbiguous
      ? 'bg-amber-600 text-white'
      : 'bg-indigo-700 text-white'

  const badgeLabel = isExisting
    ? 'Existing customer'
    : isAmbiguous
      ? 'Multiple matches'
      : context
        ? 'New customer'
        : 'Incoming call'

  const linkExistingCustomer = async (customerId: number) => {
    setSubmitting(true)
    setAttachError('')
    try {
      const result = await apiRequest<{ customer: Customer; call: CallLog }>(
        `/telephony/calls/${encodeURIComponent(call.call_sid)}/attach-customer/`,
        { method: 'POST', body: JSON.stringify({ customer: customerId }) },
      )
      onCustomerAttached(call.call_sid, result.customer)
    } catch (caught) {
      setAttachError(errorText(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const registerNewCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setAttachError('')
    const data = new FormData(event.currentTarget)
    const customerData = {
      full_name: String(data.get('full_name') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(),
      college: String(data.get('college') ?? '').trim(),
      location: String(data.get('location') ?? '').trim(),
      father_name: String(data.get('father_name') ?? '').trim(),
      mother_name: String(data.get('mother_name') ?? '').trim(),
    }
    try {
      const result = await apiRequest<{ customer: Customer; call: CallLog }>(
        `/telephony/calls/${encodeURIComponent(call.call_sid)}/attach-customer/`,
        { method: 'POST', body: JSON.stringify({ customer_data: customerData }) },
      )
      onCustomerAttached(call.call_sid, result.customer)
    } catch (caught) {
      setAttachError(errorText(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const latestCall = context?.summary?.latest_call
  const leads = context?.leads ?? []
  const notes = context?.notes ?? []
  const followUps = context?.follow_ups ?? []
  const recentCalls = context?.recent_calls ?? []
  const lastInteraction = context?.last_interaction ?? null

  return (
    <section
      role="alert"
      aria-live="assertive"
      style={{ '--call-glow-color': glowColor } as CSSProperties}
      className={`rounded-2xl border p-5 shadow-md transition-colors duration-300 ${panelTone} ${isRinging ? 'call-panel-ringing' : 'call-panel-enter'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <div className="relative mt-0.5 flex size-10 shrink-0 items-center justify-center sm:size-12">
            {isRinging && (
              <>
                <span aria-hidden="true" className={`call-ring-ripple absolute inset-0 rounded-full ${rippleTone}`} />
                <span aria-hidden="true" className={`call-ring-ripple-delayed absolute inset-0 rounded-full ${rippleTone}`} />
              </>
            )}
            <span className={`relative grid size-10 place-items-center rounded-full shadow-sm sm:size-12 ${iconBg} ${isRinging ? 'call-phone-shake' : ''}`}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeTone}`}>
                {badgeLabel}
              </span>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusBadgeTone(currentStatus)}`}>
                {liveDotTone && (
                  <span aria-hidden="true" className={`size-1.5 rounded-full ${liveDotTone} ${isRinging ? 'animate-ping' : ''}`} />
                )}
                {currentStatus.replace('_', ' ')}
                {currentDuration > 0 ? ` · ${formatDuration(currentDuration)}` : ''}
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              {customer?.full_name ?? (isNew ? 'New Customer' : call.customer_name)}
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-700">{call.phone_number}</p>
            {isExisting && (
              <p className="mt-1 text-xs text-emerald-800">
                Returning caller matched by phone number — greet by name and review history below.
              </p>
            )}
            {isNew && (
              <p className="mt-1 text-xs text-indigo-800">
                No existing customer matches this phone number. Register them below to link this call.
              </p>
            )}
            {isAmbiguous && (
              <p className="mt-1 text-xs text-amber-900">
                Multiple customers share this phone number. Choose the right profile to attach this call.
              </p>
            )}
            {call.contextError && (
              <p className="mt-2 text-xs font-medium text-rose-700">Could not load customer record: {call.contextError}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {customer && (
            <button
              type="button"
              onClick={() => onOpenCustomer(customer)}
              className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              View full profile
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenCallLog(call.call_id)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Open call log
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss incoming call details"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Dismiss
          </button>
        </div>
      </div>

      {!context && !call.contextError && (
        <p className="mt-4 text-xs text-slate-600">Checking database for matching customer…</p>
      )}

      {attachError && (
        <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {attachError}
        </p>
      )}

      {isExisting && customer && context && (
        <div className={`mt-4 space-y-4 border-t pt-4 ${dividerTone}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <SummaryStat
              label="Previous calls"
              value={String(context.summary.call_count)}
              detail={latestCall ? `Last: ${new Date(latestCall.started_at).toLocaleDateString()}` : 'First call recorded'}
            />
            <SummaryStat
              label="Total talk time"
              value={formatDuration(context.summary.total_duration_seconds)}
              detail={latestCall?.handler_name ? `Last handled by ${latestCall.handler_name}` : 'No previous handler'}
            />
            <SummaryStat
              label="Open context"
              value={`${leads.length} leads · ${followUps.length} due`}
              detail={lastInteraction ? `Last: ${lastInteraction.type} (${new Date(lastInteraction.occurred_at).toLocaleDateString()})` : 'No prior interactions'}
            />
          </div>

          <div className="grid gap-3 rounded-xl border border-emerald-200/80 bg-white/80 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <DetailField label="Email" value={customer.email || 'Not provided'} />
            <DetailField label="College / company" value={customer.college || 'Not provided'} />
            <DetailField label="Location" value={customer.location || 'Not provided'} />
            <DetailField
              label="Phone numbers"
              value={
                customer.contacts
                  .filter((contact) => contact.contact_type === 'PHONE')
                  .map((contact) => contact.value)
                  .join(', ') || call.phone_number
              }
            />
            {(customer.father_name || customer.mother_name) && (
              <>
                <DetailField label="Father / guardian" value={customer.father_name || '—'} />
                <DetailField label="Mother / guardian" value={customer.mother_name || '—'} />
              </>
            )}
          </div>

          {lastInteraction && (
            <div className="rounded-xl border border-emerald-200/80 bg-white/80 px-4 py-3 text-xs text-slate-700">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                Last interaction · {lastInteraction.type} · {new Date(lastInteraction.occurred_at).toLocaleString()}
              </p>
              <p className="mt-1">{lastInteraction.summary || 'No summary recorded.'}</p>
            </div>
          )}

          <div className="grid gap-3 lg:grid-cols-3">
            <ContextCard title="Leads" empty="No leads for this customer.">
              {leads.map((lead, index) => (
                <li key={`${lead.title}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <p className="font-semibold text-slate-800">{lead.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {lead.pipeline} · {lead.stage}{lead.source ? ` · ${lead.source}` : ''}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Owner: {lead.owner} · {new Date(lead.updated_at).toLocaleDateString()}
                  </p>
                </li>
              ))}
            </ContextCard>

            <ContextCard title="Notes" empty="No notes saved yet.">
              {notes.map((note, index) => (
                <li key={`${note.created_at}-${index}`} className={`rounded-lg px-3 py-2 text-xs ${note.is_pinned ? 'border border-amber-200 bg-amber-50' : 'bg-slate-50'}`}>
                  {note.is_pinned && (
                    <span className="mb-1 inline-block rounded bg-amber-200/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-900">
                      Pinned
                    </span>
                  )}
                  <p className="text-slate-700">{note.content}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {note.created_by} · {new Date(note.created_at).toLocaleDateString()}
                  </p>
                </li>
              ))}
            </ContextCard>

            <ContextCard title="Pending follow-ups" empty="No pending follow-ups.">
              {followUps.map((item, index) => (
                <li key={`${item.title}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
                  <p className="font-semibold text-slate-800">{item.title}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Due {new Date(item.due_at).toLocaleString()} · {item.status}
                  </p>
                </li>
              ))}
            </ContextCard>
          </div>

          {recentCalls.length > 0 && (
            <div className="rounded-xl border border-emerald-200/80 bg-white/80 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Recent previous calls</p>
              <ul className="mt-2 divide-y divide-slate-100">
                {recentCalls.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs text-slate-700">
                    <span>
                      {row.direction} · {row.status.replace('_', ' ')} · {new Date(row.started_at).toLocaleString()}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {formatDuration(row.duration_seconds)} · {row.handler_name || 'Unassigned'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {isAmbiguous && context?.possible_customers && (
        <div className={`mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 ${dividerTone}`}>
          {context.possible_customers.map((candidate) => (
            <article key={candidate.id} className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-white p-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">{candidate.full_name}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {[candidate.email, candidate.college, candidate.location].filter(Boolean).join(' · ') || 'No extra details'}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {candidate.contacts.map((contact) => contact.value).join(', ')}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void linkExistingCustomer(candidate.id)}
                className="self-start rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {submitting ? 'Linking…' : 'Link this customer'}
              </button>
            </article>
          ))}
        </div>
      )}

      {isNew && (
        <div className={`mt-4 border-t pt-4 ${dividerTone}`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-800">
              Quick register new customer
            </h3>
            <button
              type="button"
              onClick={() => setShowRegisterForm((value) => !value)}
              className="text-xs font-semibold text-indigo-700"
            >
              {showRegisterForm ? 'Hide form' : 'Show form'}
            </button>
          </div>
          {showRegisterForm && (
            <form onSubmit={(event) => void registerNewCustomer(event)} className="mt-3 grid gap-3 rounded-xl border border-indigo-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="field-label">
                Full name *
                <input name="full_name" required placeholder="Caller name" className="field mt-1" />
              </label>
              <label className="field-label">
                Email
                <input name="email" type="email" placeholder="Optional" className="field mt-1" />
              </label>
              <label className="field-label">
                College / company
                <input name="college" placeholder="Optional" className="field mt-1" />
              </label>
              <label className="field-label">
                Location
                <input name="location" placeholder="Optional" className="field mt-1" />
              </label>
              <label className="field-label">
                Father / guardian
                <input name="father_name" placeholder="Optional" className="field mt-1" />
              </label>
              <label className="field-label">
                Mother / guardian
                <input name="mother_name" placeholder="Optional" className="field mt-1" />
              </label>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submitting ? 'Saving…' : 'Save & attach to call'}
                </button>
                <span className="text-[11px] text-slate-500">
                  Saves {call.phone_number} as their primary phone number.
                </span>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  )
}

function SummaryStat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-emerald-200/80 bg-white/80 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900">{value}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{detail}</p>
    </div>
  )
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-slate-800">{value}</p>
    </div>
  )
}

function ContextCard({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <div className="rounded-xl border border-emerald-200/80 bg-white/80 p-3">
      <h3 className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children.length > 0 ? (
        <ul className="mt-2 space-y-2">{children}</ul>
      ) : (
        <p className="mt-2 text-xs text-slate-400">{empty}</p>
      )}
    </div>
  )
}

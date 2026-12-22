import { useEffect, useState } from 'react'
import { API_BASE, apiList, apiRequest, type AuthUser } from './store'
import type { CallNotification, CallStatusEvent, IncomingCallEvent } from './types'

export default function NotificationCenter({ user, onOpenCall, onIncomingCall, onCallStatus }: {
  user: AuthUser
  onOpenCall: (callId: number) => void
  onIncomingCall: (call: IncomingCallEvent) => void
  onCallStatus?: (event: CallStatusEvent) => void
}) {
  const [items, setItems] = useState<CallNotification[]>([])
  const [open, setOpen] = useState(false)
  const [connection, setConnection] = useState<'connecting' | 'live' | 'offline'>('connecting')

  const load = async () => {
    try {
      const payload = await apiRequest<CallNotification[] | { results: CallNotification[] }>('/notifications/')
      setItems(apiList(payload))
    } catch {
      setConnection('offline')
    }
  }

  useEffect(() => {
    void load()
    let retryTimer = 0
    let socket: WebSocket | null = null
    let stopped = false
    const connect = () => {
      const api = new URL(API_BASE)
      api.protocol = api.protocol === 'https:' ? 'wss:' : 'ws:'
      api.pathname = '/ws/crm/'
      api.search = ''
      socket = new WebSocket(api)
      socket.onopen = () => { setConnection('live'); void load() }
      socket.onmessage = (message) => {
        void load()
        try {
          const event = JSON.parse(message.data) as Partial<IncomingCallEvent & CallStatusEvent> & { type?: string }
          if (event.type === 'incoming_call' && typeof event.call_id === 'number' && typeof event.call_sid === 'string') {
            onIncomingCall({
              call_id: event.call_id,
              call_sid: event.call_sid,
              phone_number: event.phone_number ?? '',
              customer_id: event.customer_id ?? null,
              customer_name: event.customer_name ?? 'New Customer',
            })
          } else if (event.type === 'call_status' && typeof event.call_id === 'number' && typeof event.status === 'string') {
            onCallStatus?.({
              call_id: event.call_id,
              status: event.status,
              direction: event.direction ?? 'INCOMING',
              duration_seconds: typeof event.duration_seconds === 'number' ? event.duration_seconds : 0,
            })
          }
        } catch { /* Ignore malformed WebSocket messages. */ }
      }
      socket.onclose = () => {
        if (!stopped) {
          setConnection('connecting')
          retryTimer = window.setTimeout(connect, 1800)
        }
      }
      socket.onerror = () => setConnection('offline')
    }
    connect()
    return () => {
      stopped = true
      window.clearTimeout(retryTimer)
      socket?.close()
    }
  }, [onCallStatus, onIncomingCall, user.id])

  const markRead = async (item: CallNotification) => {
    if (item.read_at) return
    try {
      const updated = await apiRequest<CallNotification>(`/notifications/${item.id}/read/`, { method: 'POST' })
      setItems((current) => current.map((row) => row.id === item.id ? updated : row))
    } catch { /* Keep the notification visible if the API is unavailable. */ }
  }

  const dismiss = async (event: React.MouseEvent, item: CallNotification) => {
    event.stopPropagation()
    try {
      await apiRequest(`/notifications/${item.id}/dismiss/`, { method: 'POST' })
      setItems((current) => current.filter((row) => row.id !== item.id))
    } catch { /* Keep the row for retry. */ }
  }

  const unread = items.filter((item) => !item.read_at).length
  return <div className="relative">
    <button type="button" onClick={() => setOpen((value) => !value)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} className="relative grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
      ♧{unread > 0 && <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
    </button>
    {open && <section className="absolute right-0 z-50 mt-2 w-[min(calc(100vw-2rem),390px)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
      <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h2 className="text-sm font-semibold">Notifications</h2><p className="text-[10px] text-slate-500">Realtime {connection === 'live' ? 'connected' : 'reconnecting'}</p></div><button type="button" onClick={() => void load()} className="text-xs font-medium text-indigo-600">Refresh</button></header>
      <div className="max-h-[420px] overflow-auto">{items.length === 0 ? <p className="px-4 py-8 text-center text-xs text-slate-500">No missed calls.</p> : items.map((item) => <article key={item.id} onClick={() => { void markRead(item); setOpen(false); onOpenCall(item.call) }} className={`cursor-pointer border-b border-slate-100 px-4 py-3 hover:bg-slate-50 ${item.read_at ? '' : 'bg-indigo-50/40'}`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-semibold text-slate-800">Missed call · {item.customer_name}</p><p className="mt-1 text-xs text-slate-500">{item.phone_number}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(item.started_at).toLocaleString()} · {item.call_status.replace('_', ' ')}</p></div><button type="button" aria-label="Dismiss notification" onClick={(event) => void dismiss(event, item)} className="rounded p-1 text-slate-400 hover:bg-slate-100">×</button></div>
      </article>)}</div>
    </section>}
  </div>
}

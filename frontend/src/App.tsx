import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import IncomingCallPanel, { type ActiveIncomingCall } from './IncomingCallPanel'
import NotificationCenter from './NotificationCenter'
import type { AppDispatch, RootState } from './store'
import { apiList, apiRequest, fetchCurrentUser, loginUser, logoutUser } from './store'
import type { CallContext, CallLog, CallStatusEvent, Campaign, Customer, CustomerContact, Dashboard, FollowUp, IncomingCallEvent, Lead, LeadSource, Pipeline, PipelineStage } from './types'

type Page = 'Dashboard' | 'Leads' | 'Pipelines' | 'Customers' | 'Call logs' | 'Follow-ups' | 'Campaigns' | 'Staff'
type ModalName = 'customer' | 'lead' | 'followup' | 'pipeline' | 'stage' | 'campaign' | null
const nav: Page[] = ['Dashboard', 'Leads', 'Pipelines', 'Customers', 'Call logs', 'Follow-ups', 'Campaigns']
type StaffRecord = { id: number; username: string; first_name: string; last_name: string; email: string; phone_number: string; role: string; is_active: boolean; is_superuser: boolean }
type StaffConfirmation = { member: StaffRecord; change: 'deactivate' | 'remove_superuser' }
type TeamRecord = { id: number; name: string; members: number[] }
const emptyDashboard: Dashboard = { total_leads: 0, total_customers: 0, pending_followups: 0, followups_due: 0, calls_today: 0, incoming_calls: 0, missed_calls: 0, new_leads: 0, active_leads: 0, conversion_rate: 0, won_leads: 0, pipelines: [], lead_sources: [], monthly_leads: [] }

function formError(error: unknown) {
  if (error instanceof Error) return error.message
  if (typeof error === 'string' && error.trim()) return error
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return 'Request failed. Try again.'
}

function App() {
  const dispatch = useDispatch<AppDispatch>()
  const auth = useSelector((state: RootState) => state.auth)
  const [page, setPage] = useState<Page>('Dashboard')
  const [dashboard, setDashboard] = useState<Dashboard>(emptyDashboard)
  const [leads, setLeads] = useState<Lead[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [calls, setCalls] = useState<CallLog[]>([])
  const [callCount, setCallCount] = useState(0)
  const [callPage, setCallPage] = useState(1)
  const [followUps, setFollowUps] = useState<FollowUp[]>([])
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  const [stages, setStages] = useState<PipelineStage[]>([])
  const [sources, setSources] = useState<LeadSource[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [staff, setStaff] = useState<StaffRecord[]>([])
  const [staffConfirmation, setStaffConfirmation] = useState<StaffConfirmation | null>(null)
  const [teams, setTeams] = useState<TeamRecord[]>([])
  const [teamToDelete, setTeamToDelete] = useState<TeamRecord | null>(null)
  const [deletingTeam, setDeletingTeam] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [pipelineFilter, setPipelineFilter] = useState('')
  const [newLeadPipeline, setNewLeadPipeline] = useState('')
  const [callStatus, setCallStatus] = useState('')
  const [callDirection, setCallDirection] = useState('')
  const [callSince, setCallSince] = useState('')
  const [callUntil, setCallUntil] = useState('')
  const [modal, setModal] = useState<ModalName>(null)
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null)
  const [incomingCall, setIncomingCall] = useState<ActiveIncomingCall | null>(null)
  const [saving, setSaving] = useState(false)
  const [formMessage, setFormMessage] = useState('')

  useEffect(() => { dispatch(fetchCurrentUser()) }, [dispatch])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const queryParams = new URLSearchParams()
      if (query) queryParams.set('search', query)
      if (page === 'Leads' && pipelineFilter) queryParams.set('pipeline', pipelineFilter)
      if (page === 'Call logs' && query) queryParams.set('search', query)
      if (page === 'Call logs' && callStatus) queryParams.set('status', callStatus)
      if (page === 'Call logs' && callDirection) queryParams.set('direction', callDirection)
      if (page === 'Call logs' && callSince) queryParams.set('since', callSince)
      if (page === 'Call logs' && callUntil) queryParams.set('until', callUntil)
      if (page === 'Call logs') queryParams.set('page', String(callPage))
      const suffix = queryParams.toString() ? `?${queryParams}` : ''
      const [dash, leadRows, customerRows, callRows, followUpRows, pipelineRows, stageRows, sourceRows, campaignRows] = await Promise.all([
        apiRequest<Dashboard>('/dashboard/'),
        apiRequest<Lead[] | { results: Lead[] }>(`/leads/${page === 'Leads' ? suffix : ''}`),
        apiRequest<Customer[] | { results: Customer[] }>(`/customers/${page === 'Customers' && query ? suffix : ''}`),
        apiRequest<CallLog[] | { count: number; results: CallLog[] }>(`/calls/${page === 'Call logs' ? suffix : ''}`),
        apiRequest<FollowUp[] | { results: FollowUp[] }>(`/follow-ups/${page === 'Follow-ups' && query ? suffix : ''}`),
        apiRequest<Pipeline[] | { results: Pipeline[] }>('/pipelines/'),
        apiRequest<PipelineStage[] | { results: PipelineStage[] }>('/pipeline-stages/'),
        apiRequest<LeadSource[] | { results: LeadSource[] }>('/lead-sources/'),
        apiRequest<Campaign[] | { results: Campaign[] }>('/campaigns/'),
      ])
      setDashboard(dash)
      setLeads(apiList(leadRows))
      setCustomers(apiList(customerRows))
      setCalls(apiList(callRows))
      setCallCount(Array.isArray(callRows) ? callRows.length : callRows.count)
      setFollowUps(apiList(followUpRows))
      setPipelines(apiList(pipelineRows))
      setStages(apiList(stageRows))
      setSources(apiList(sourceRows))
      setCampaigns(apiList(campaignRows))
    } catch (caught) {
      setError(formError(caught))
    } finally {
      setLoading(false)
    }
  }, [callDirection, callPage, callSince, callStatus, callUntil, page, pipelineFilter, query])

  useEffect(() => { if (auth.user && !auth.checking) void refresh() }, [auth.user, auth.checking, refresh])

  useEffect(() => {
    if (page !== 'Staff' || !auth.user?.is_superuser) return
    let active = true
    Promise.all([
      apiRequest<StaffRecord[] | { results: StaffRecord[] }>('/users/'),
      apiRequest<TeamRecord[] | { results: TeamRecord[] }>('/teams/'),
    ]).then(([users, rows]) => {
      if (active) { setStaff(apiList(users)); setTeams(apiList(rows)) }
    }).catch((caught: unknown) => { if (active) setError(formError(caught)) })
    return () => { active = false }
  }, [auth.user?.is_superuser, page])

  const openModal = (name: ModalName, customer: Customer | null = null) => {
    setFormMessage('')
    setEditingCustomer(customer)
    if (name === 'lead') setNewLeadPipeline(pipelineFilter || String(pipelines[0]?.id ?? ''))
    if (customer) setSelectedCustomer(null)
    setModal(name)
  }

  const saveCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true); setFormMessage('')
    const data = new FormData(event.currentTarget)
    const phoneInputs = [...event.currentTarget.querySelectorAll<HTMLInputElement>('[name="phone"]')]
      .map((input, index) => ({ contact_type: 'PHONE', value: input.value.trim(), label: index === 0 ? 'Primary' : `Alternate ${index}`, is_primary: index === 0 }))
      .filter((item) => item.value) as CustomerContact[]
    const payload = {
      full_name: String(data.get('full_name') ?? '').trim(), email: String(data.get('email') ?? '').trim(),
      location: String(data.get('location') ?? '').trim(), father_name: String(data.get('father_name') ?? '').trim(),
      mother_name: String(data.get('mother_name') ?? '').trim(), college: String(data.get('college') ?? '').trim(), contacts: phoneInputs,
    }
    try {
      const path = editingCustomer ? `/customers/${editingCustomer.id}/` : '/customers/'
      const customer = await apiRequest<Customer>(path, { method: editingCustomer ? 'PATCH' : 'POST', body: JSON.stringify(payload) })
      setModal(null); setSelectedCustomer(customer); setNotice(editingCustomer ? 'Customer updated.' : 'Customer created.')
      await refresh()
    } catch (caught) { setFormMessage(formError(caught)) }
    finally { setSaving(false) }
  }

  const saveLead = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setFormMessage('')
    const data = new FormData(event.currentTarget)
    const selectedSource = sources.find((row) => row.id === Number(data.get('source')))
    const selectedPipeline = selectedSource?.pipeline ?? Number(data.get('pipeline'))
    const selectedStage = stages.find((row) => row.id === Number(data.get('stage')))
    const stage = selectedStage?.pipeline === selectedPipeline
      ? selectedStage
      : stages.filter((row) => row.pipeline === selectedPipeline).sort((a, b) => a.order - b.order)[0]
    const payload: Record<string, unknown> = {
      title: String(data.get('title') ?? '').trim(), requirement: String(data.get('requirement') ?? '').trim(),
      first_contact_at: new Date().toISOString(), stage: stage?.id, pipeline: selectedPipeline,
      source: data.get('source') ? Number(data.get('source')) : null,
      campaign: data.get('campaign') ? Number(data.get('campaign')) : null,
    }
    const customerId = data.get('customer')
    if (customerId) payload.customer = Number(customerId)
    else payload.customer_data = { full_name: String(data.get('full_name') ?? '').trim(), email: String(data.get('email') ?? '').trim(), college: String(data.get('college') ?? '').trim() }
    if (!stage) { setFormMessage('Choose a stage from the selected pipeline.'); setSaving(false); return }
    try {
      await apiRequest('/leads/', { method: 'POST', body: JSON.stringify(payload) })
      setModal(null); setNotice('Lead created.'); await refresh()
    } catch (caught) { setFormMessage(formError(caught)) }
    finally { setSaving(false) }
  }

  const saveSimple = async (event: FormEvent<HTMLFormElement>, endpoint: string, method = 'POST') => {
    event.preventDefault(); setSaving(true); setFormMessage('')
    const data = new FormData(event.currentTarget)
    const body: Record<string, FormDataEntryValue | null> = Object.fromEntries(data.entries())
    for (const key of ['source', 'lead', 'starts_at', 'ends_at']) if (body[key] === '') body[key] = null
    try {
      await apiRequest(endpoint, { method, body: JSON.stringify(body) })
      setModal(null); setNotice('Saved.'); await refresh()
    } catch (caught) { setFormMessage(formError(caught)) }
    finally { setSaving(false) }
  }

  const createStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setFormMessage('')
    const form = event.currentTarget
    const data = new FormData(form)
    const body = Object.fromEntries(data.entries())
    try {
      const created = await apiRequest<StaffRecord>('/users/', { method: 'POST', body: JSON.stringify(body) })
      setStaff((rows) => [...rows, created].sort((a, b) => a.username.localeCompare(b.username)))
      form.reset()
      setNotice('Staff account created.')
    } catch (caught) { setFormMessage(formError(caught)) }
    finally { setSaving(false) }
  }

  const updateStaff = async (id: number, changes: Partial<StaffRecord>) => {
    try {
      const updated = await apiRequest<StaffRecord>(`/users/${id}/`, { method: 'PATCH', body: JSON.stringify(changes) })
      setStaff((rows) => rows.map((row) => row.id === id ? updated : row))
      setNotice('Staff account updated.')
    } catch (caught) { setError(formError(caught)) }
  }

  const updateSuperuserStatus = (member: StaffRecord, enabled: boolean) => {
    if (member.is_superuser && !enabled) {
      setStaffConfirmation({ member, change: 'remove_superuser' })
      return
    }
    void updateStaff(member.id, { is_superuser: enabled })
  }

  const updateActiveStatus = (member: StaffRecord, enabled: boolean) => {
    if (member.is_active && !enabled) {
      setStaffConfirmation({ member, change: 'deactivate' })
      return
    }
    void updateStaff(member.id, { is_active: enabled })
  }

  const confirmStaffChange = () => {
    if (!staffConfirmation) return
    const { member, change } = staffConfirmation
    setStaffConfirmation(null)
    void updateStaff(member.id, change === 'deactivate' ? { is_active: false } : { is_superuser: false })
  }

  const saveTeam = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setFormMessage('')
    const form = event.currentTarget
    const data = new FormData(form)
    const members = data.getAll('members').map(Number).filter((id) => Number.isFinite(id))
    try {
      const team = await apiRequest<TeamRecord>('/teams/', { method: 'POST', body: JSON.stringify({ name: data.get('name'), members }) })
      setTeams((rows) => [...rows, team].sort((a, b) => a.name.localeCompare(b.name)))
      form.reset()
      setNotice('Team created.')
    } catch (caught) { setFormMessage(formError(caught)) }
    finally { setSaving(false) }
  }

  const updateTeam = async (id: number, members: number[]) => {
    const team = teams.find((row) => row.id === id)
    if (!team) return
    try {
      const updated = await apiRequest<TeamRecord>(`/teams/${id}/`, { method: 'PATCH', body: JSON.stringify({ members }) })
      setTeams((rows) => rows.map((row) => row.id === id ? updated : row))
      setNotice('Team membership updated.')
    } catch (caught) { setError(formError(caught)) }
  }

  const confirmDeleteTeam = async () => {
    if (!teamToDelete) return
    setDeletingTeam(true)
    try {
      await apiRequest(`/teams/${teamToDelete.id}/`, { method: 'DELETE' })
      setTeams((rows) => rows.filter((row) => row.id !== teamToDelete.id))
      setTeamToDelete(null)
      setNotice('Team deleted.')
    } catch (caught) {
      setError(formError(caught))
      setTeamToDelete(null)
    } finally {
      setDeletingTeam(false)
    }
  }

  const changeStage = async (lead: Lead, stageId: number) => {
    try {
      await apiRequest(`/leads/${lead.id}/`, { method: 'PATCH', body: JSON.stringify({ stage: stageId }) })
      await refresh()
    } catch (caught) { setError(formError(caught)) }
  }

  const openCall = (_callId: number) => { setPage('Call logs'); setQuery(''); setCallPage(1); setCallStatus(''); setCallDirection(''); setCallSince(''); setCallUntil('') }

  const loadIncomingContext = useCallback((callSid: string) => {
    void apiRequest<CallContext>(`/telephony/calls/${encodeURIComponent(callSid)}/context/`)
      .then((context) => setIncomingCall((current) => current?.call_sid === callSid ? { ...current, context, contextError: '' } : current))
      .catch((caught: unknown) => setIncomingCall((current) => current?.call_sid === callSid
        ? { ...current, contextError: formError(caught) }
        : current))
  }, [])

  const handleIncomingCall = useCallback((call: IncomingCallEvent) => {
    setIncomingCall({ ...call, context: null, contextError: '' })
    loadIncomingContext(call.call_sid)
  }, [loadIncomingContext])

  const handleCallStatus = useCallback((event: CallStatusEvent) => {
    setIncomingCall((current) => current?.call_id === event.call_id
      ? { ...current, liveStatus: event.status, liveDuration: event.duration_seconds }
      : current)
  }, [])

  const handleIncomingCustomerAttached = useCallback((callSid: string, customer: Customer) => {
    setNotice(`Linked call to ${customer.full_name}.`)
    loadIncomingContext(callSid)
    void refresh()
  }, [loadIncomingContext, refresh])

  if (auth.checking) return <CenterMessage text="Checking sign-in…" />
  if (!auth.user) return <LoginScreen error={auth.error} />

  const metricCards = [
    ['Total leads', dashboard.total_leads, `${dashboard.new_leads} new today`],
    ['Active leads', dashboard.active_leads, `${dashboard.won_leads} won`],
    ['Follow-ups due', dashboard.followups_due, `${dashboard.pending_followups} pending`],
    ['Calls today', dashboard.calls_today, `${dashboard.missed_calls} missed`],
  ] as const
  const shownLeads = page === 'Leads' ? leads.filter((lead) => !query || `${lead.customer_name} ${lead.title} ${lead.source_name}`.toLowerCase().includes(query.toLowerCase())) : leads.slice(0, 6)

  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-slate-200 bg-white lg:flex">
      <div className="flex h-[72px] items-center gap-3 border-b border-slate-100 px-5"><span className="grid size-9 place-items-center rounded-xl bg-indigo-600 font-bold text-white">T</span><div><p className="text-sm font-semibold">TaskFlow CRM</p><p className="text-[10px] text-slate-400">Sales workspace</p></div></div>
      <nav aria-label="CRM navigation" className="space-y-1 px-3 py-5">{[...nav, ...(auth.user.is_superuser ? ['Staff' as const] : [])].map((item) => <button key={item} onClick={() => { setPage(item); setQuery('') }} className={`w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium ${page === item ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-50'}`}>{item}</button>)}</nav>
      <div className="mt-auto border-t border-slate-100 px-4 py-4"><p className="truncate text-xs font-semibold">{auth.user.first_name || auth.user.username}</p><p className="mt-1 text-[10px] text-slate-500">{userRoleLabel(auth.user)}</p></div>
    </aside>
    <main className="min-h-screen lg:pl-60">
      <header className="sticky top-0 z-10 flex min-h-[68px] items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-7">
        <div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-xs font-bold text-white lg:hidden">T</span><div><p className="text-[10px] text-slate-400">TaskFlow CRM /</p><h1 className="text-sm font-semibold">{page}</h1></div></div>
        <div className="flex items-center gap-2"><NotificationCenter user={auth.user} onOpenCall={openCall} onIncomingCall={handleIncomingCall} onCallStatus={handleCallStatus} /><span className="hidden text-xs text-slate-500 sm:inline">{auth.user.username}</span><button onClick={() => dispatch(logoutUser())} disabled={auth.loggingOut} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-50">{auth.loggingOut ? 'Signing out…' : 'Sign out'}</button></div>
      </header>
      <nav aria-label="Mobile CRM navigation" className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 lg:hidden">{[...nav, ...(auth.user.is_superuser ? ['Staff' as const] : [])].map((item) => <button key={item} onClick={() => { setPage(item); setQuery('') }} className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium ${page === item ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600'}`}>{item}</button>)}</nav>
      <div className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-7 lg:px-10 lg:py-9">
        {error && <Alert text={error} onClose={() => setError('')} />}
        {auth.error && <Alert text={`Sign out failed: ${auth.error}`} />}
        {incomingCall && (
          <IncomingCallPanel
            key={incomingCall.call_sid}
            call={incomingCall}
            onDismiss={() => setIncomingCall(null)}
            onOpenCallLog={(callId) => { openCall(callId); setIncomingCall(null) }}
            onOpenCustomer={(customer) => setSelectedCustomer(customer)}
            onCustomerAttached={handleIncomingCustomerAttached}
          />
        )}
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-medium text-slate-400">{page === 'Dashboard' ? 'Your sales workspace' : 'Manage CRM records'}</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">{page === 'Dashboard' ? `Welcome, ${auth.user.first_name || auth.user.username}` : page}</h2></div><div className="flex flex-wrap gap-2">{page === 'Customers' && <ActionButton onClick={() => openModal('customer')}>+ Add customer</ActionButton>}{page === 'Leads' && <ActionButton onClick={() => openModal('lead')}>+ Add lead</ActionButton>}{page === 'Pipelines' && isManager(auth.user) && <ActionButton onClick={() => openModal('pipeline')}>+ Add pipeline</ActionButton>}{page === 'Follow-ups' && <ActionButton onClick={() => openModal('followup')}>+ Add follow-up</ActionButton>}{page === 'Campaigns' && isManager(auth.user) && <ActionButton onClick={() => openModal('campaign')}>+ Add campaign</ActionButton>}{page !== 'Dashboard' && <button onClick={() => void refresh()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">Refresh</button>}</div></div>
        {loading && <p role="status" className="text-xs text-slate-500">Loading CRM data…</p>}

        {page === 'Dashboard' && <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metricCards.map(([title, value, detail]) => <Metric key={title} title={title} value={value} detail={detail} />)}</section>
          <div className="grid gap-5 xl:grid-cols-2"><section className="panel"><PanelHeading title="Pipelines" subtitle="Lead volume by independent pipeline" action={<button onClick={() => setPage('Pipelines')} className="text-xs font-semibold text-indigo-600">Open pipelines</button>} />{dashboard.pipelines.length ? <div className="mt-4 space-y-3">{dashboard.pipelines.map((pipeline) => <button key={pipeline.id} onClick={() => { setPipelineFilter(String(pipeline.id)); setPage('Leads') }} className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-3 text-left hover:bg-indigo-50"><span className="text-xs font-medium">{pipeline.name}</span><span className="text-xs text-slate-500">{pipeline.lead_count} leads · {pipeline.stage_count} stages</span></button>)}</div> : <Empty text="No pipelines configured." />}</section><section className="panel"><PanelHeading title="Lead sources" subtitle="Acquisition channel totals" />{dashboard.lead_sources.length ? <div className="mt-4 divide-y divide-slate-100">{dashboard.lead_sources.map((source) => <div key={source.id} className="flex justify-between py-2.5 text-xs"><span>{source.name}</span><span className="font-semibold">{source.lead_count}</span></div>)}</div> : <Empty text="No lead sources yet." />}</section></div>
          <div className="grid gap-5 xl:grid-cols-2"><section className="panel"><PanelHeading title="Recent leads" subtitle="Latest assigned opportunities" action={<button onClick={() => setPage('Leads')} className="text-xs font-semibold text-indigo-600">View all</button>} /><LeadTable rows={shownLeads} stages={stages} onStage={changeStage} onCustomer={(id) => setSelectedCustomer(customers.find((row) => row.id === id) ?? null)} /></section><section className="panel"><PanelHeading title="Recent calls" subtitle="Latest call activity" action={<button onClick={() => setPage('Call logs')} className="text-xs font-semibold text-indigo-600">Open call log</button>} />{calls.slice(0, 5).map((call) => <div key={call.id} className="flex items-center justify-between border-b border-slate-100 py-3 text-xs"><div><p className="font-semibold">{call.customer_name || 'New Customer'}</p><p className="mt-1 text-[10px] text-slate-500">{call.phone_number} · {call.direction}</p></div><StatusPill value={call.status} /></div>)}{calls.length === 0 && <Empty text="No calls recorded yet." />}</section></div>
        </>}

        {page === 'Leads' && <section className="panel"><PanelHeading title="Lead pipeline" subtitle="Filter within a pipeline; stage updates stay in that pipeline" /><div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search leads or customers" className="field sm:max-w-sm" /><select value={pipelineFilter} onChange={(event) => setPipelineFilter(event.target.value)} className="field sm:max-w-xs"><option value="">All pipelines</option>{pipelines.map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}</select></div><LeadTable rows={shownLeads} stages={stages} onStage={changeStage} onCustomer={(id) => setSelectedCustomer(customers.find((row) => row.id === id) ?? null)} /></section>}

        {page === 'Pipelines' && <section className="grid gap-4 md:grid-cols-2">{pipelines.map((pipeline) => <article key={pipeline.id} className="panel"><PanelHeading title={pipeline.name} subtitle={`${pipeline.lead_count} leads`} action={isManager(auth.user) ? <button onClick={() => { setNewLeadPipeline(String(pipeline.id)); setFormMessage(''); setModal('stage') }} className="text-xs font-semibold text-indigo-600">+ Stage</button> : undefined} /><div className="mt-4 space-y-2">{stages.filter((stage) => stage.pipeline === pipeline.id).sort((a, b) => a.order - b.order).map((stage) => <div key={stage.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"><span>{stage.order + 1}. {stage.name}</span><span className="text-slate-500">{stage.lead_count ?? leads.filter((lead) => lead.stage === stage.id).length}</span></div>)}</div><h3 className="mt-5 text-xs font-semibold">Sources assigned here</h3><div className="mt-2 space-y-2">{sources.map((source) => <label key={source.id} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate">{source.name}</span>{isManager(auth.user) ? <select value={source.pipeline ?? ''} onChange={async (event) => { try { await apiRequest(`/lead-sources/${source.id}/`, { method: 'PATCH', body: JSON.stringify({ pipeline: event.target.value ? Number(event.target.value) : null }) }); await refresh() } catch (caught) { setError(formError(caught)) } }} className="field w-full max-w-44 shrink-0"><option value="">Unassigned</option>{pipelines.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select> : <span className="text-slate-500">{source.pipeline === pipeline.id ? pipeline.name : 'Unassigned'}</span>}</label>)}</div></article>)}{pipelines.length === 0 && <Empty text="No pipelines found. Managers can create one." />}</section>}

        {page === 'Customers' && <section className="panel"><PanelHeading title="Customers" subtitle="Customer profiles, primary and alternate contacts" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search customers" className="field mb-4 max-w-sm" /><div className="overflow-x-auto"><table className="w-full min-w-[740px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2">Customer</th><th>Email</th><th>Phone contacts</th><th>College / company</th><th>Location</th><th /></tr></thead><tbody>{customers.filter((customer) => !query || `${customer.full_name} ${customer.email} ${customer.college}`.toLowerCase().includes(query.toLowerCase())).map((customer) => <tr key={customer.id} className="border-b border-slate-50"><td className="py-3 font-semibold">{customer.full_name}</td><td>{customer.email || '—'}</td><td>{customer.contacts.filter((item) => item.contact_type === 'PHONE').map((item) => `${item.value}${item.is_primary ? ' (primary)' : ''}`).join(', ') || '—'}</td><td>{customer.college || '—'}</td><td>{customer.location || '—'}</td><td className="space-x-2 text-right"><button onClick={() => setSelectedCustomer(customer)} className="text-indigo-600">View</button><button onClick={() => openModal('customer', customer)} className="text-slate-600">Edit</button></td></tr>)}</tbody></table>{!customers.length && <Empty text="No customers found." />}</div></section>}

        {page === 'Call logs' && <section className="panel"><PanelHeading title="Call history" subtitle="Records visible to your role and assigned teams" /><div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"><label className="field-label sm:col-span-2 lg:col-span-1">Search<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Caller or customer" className="field mt-1" /></label><label className="field-label">Direction<select value={callDirection} onChange={(event) => setCallDirection(event.target.value)} className="field mt-1"><option value="">All directions</option><option value="INCOMING">Incoming</option><option value="OUTGOING">Outgoing</option></select></label><label className="field-label">Status<select value={callStatus} onChange={(event) => setCallStatus(event.target.value)} className="field mt-1"><option value="">All statuses</option>{['RINGING', 'ANSWERED', 'MISSED', 'COMPLETED', 'BUSY', 'NO_ANSWER', 'FAILED', 'REJECTED'].map((status) => <option key={status}>{status}</option>)}</select></label><label className="field-label">From<input type="date" value={callSince} onChange={(event) => setCallSince(event.target.value)} className="field mt-1" /></label><label className="field-label">To<input type="date" value={callUntil} onChange={(event) => setCallUntil(event.target.value)} className="field mt-1" /></label></div><div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2">Customer / caller</th><th>Direction</th><th>Status</th><th>Started</th><th>Duration</th><th>Staff</th><th /></tr></thead><tbody>{calls.filter((row) => !query || `${row.customer_name} ${row.phone_number} ${row.id}`.toLowerCase().includes(query.toLowerCase())).map((call) => <tr key={call.id} className="border-b border-slate-50"><td className="py-3"><button onClick={() => call.customer && setSelectedCustomer(customers.find((row) => row.id === call.customer) ?? null)} className="font-semibold text-indigo-700">{call.customer_name || 'New Customer'}</button><p className="mt-1 text-[10px] text-slate-500">{call.phone_number}</p></td><td>{call.direction}</td><td><StatusPill value={call.status} /></td><td>{new Date(call.started_at).toLocaleString()}</td><td>{call.duration_seconds}s</td><td>{call.handler_name || 'Unassigned'}</td><td className="text-right"></td></tr>)}</tbody></table>{!calls.length && <Empty text="No call records match these filters." />}</div></section>}
        {page === 'Call logs' && callCount > 25 && <div className="flex items-center justify-between px-1 text-xs text-slate-500"><span>{callCount} matching calls</span><div className="flex gap-2"><button disabled={callPage <= 1} onClick={() => setCallPage((value) => Math.max(1, value - 1))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">Previous</button><span className="px-2 py-2">Page {callPage} of {Math.ceil(callCount / 25)}</span><button disabled={callPage >= Math.ceil(callCount / 25)} onClick={() => setCallPage((value) => value + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">Next</button></div></div>}

        {page === 'Follow-ups' && <section className="panel"><PanelHeading title="Follow-ups" subtitle="Tasks assigned to you or your team" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search follow-ups" className="field mb-4 max-w-sm" /><div className="divide-y divide-slate-100">{followUps.filter((row) => !query || `${row.title} ${row.description}`.toLowerCase().includes(query.toLowerCase())).map((row) => <article key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-xs font-semibold">{row.title}</p><p className="mt-1 text-[10px] text-slate-500">Due {new Date(row.due_at).toLocaleString()} · {row.priority} · Customer #{row.customer}</p></div><select value={row.status} onChange={async (event) => { await apiRequest(`/follow-ups/${row.id}/`, { method: 'PATCH', body: JSON.stringify({ status: event.target.value }) }); await refresh() }} className="field w-full shrink-0 sm:w-36"><option>PENDING</option><option>COMPLETED</option><option>CANCELLED</option></select></article>)}</div>{!followUps.length && <Empty text="No follow-ups found." />}</section>}

        {page === 'Campaigns' && <section className="panel"><PanelHeading title="Campaigns and sources" subtitle="Campaign attribution follows the configured source pipeline" /><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="py-2">Campaign</th><th>Source</th><th>External ID</th><th>Starts</th><th>Ends</th><th>Status</th></tr></thead><tbody>{campaigns.map((campaign) => <tr key={campaign.id} className="border-b border-slate-50"><td className="py-3 font-semibold">{campaign.name}</td><td>{sources.find((source) => source.id === campaign.source)?.name ?? '—'}</td><td>{campaign.external_id || '—'}</td><td>{campaign.starts_at ? new Date(campaign.starts_at).toLocaleDateString() : '—'}</td><td>{campaign.ends_at ? new Date(campaign.ends_at).toLocaleDateString() : '—'}</td><td>{campaign.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody></table>{!campaigns.length && <Empty text="No campaigns yet." />}</div></section>}

        {page === 'Staff' && auth.user.is_superuser && <div className="space-y-5">
          <section className="panel"><PanelHeading title="Staff accounts" subtitle="Django superuser controls for user roles and access" /><form onSubmit={(event) => void createStaff(event)} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <TextInput name="username" label="Username" required /><TextInput name="email" label="Email" type="email" required /><TextInput name="first_name" label="First name" /><TextInput name="last_name" label="Last name" /><TextInput name="phone_number" label="Phone" type="tel" /><TextInput name="password" label="Initial password" type="password" required />
            <label className="field-label">Role<select name="role" className="field mt-1"><option value="SALES_REP">Sales representative</option><option value="MANAGER">Manager</option><option value="ADMIN">Administrator</option></select></label>
            <label className="flex items-center gap-2 text-xs"><input name="is_superuser" type="checkbox" value="true" /> Django superuser</label>
            <div className="sm:col-span-2 lg:col-span-4"><FormMessage text={formMessage} /><button disabled={saving} className="mt-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Creating…' : 'Create staff account'}</button></div>
          </form><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="py-2">Staff member</th><th>Role</th><th>Active</th><th>Django superuser</th></tr></thead><tbody>{staff.map((member) => <tr key={member.id} className="border-b border-slate-50"><td className="py-3"><span className="font-semibold">{member.first_name || member.username} {member.last_name}</span><span className="mt-1 block text-[10px] text-slate-500">{member.username} · {member.email}</span></td><td><select aria-label={`Role for ${member.username}`} value={member.role} onChange={(event) => void updateStaff(member.id, { role: event.target.value })} className="field"><option value="SALES_REP">Sales representative</option><option value="MANAGER">Manager</option><option value="ADMIN">Administrator</option></select></td><td><input aria-label={`Active status for ${member.username}`} type="checkbox" checked={member.is_active} onChange={(event) => updateActiveStatus(member, event.target.checked)} /></td><td><input aria-label={`Superuser status for ${member.username}`} type="checkbox" checked={member.is_superuser} onChange={(event) => updateSuperuserStatus(member, event.target.checked)} /></td></tr>)}</tbody></table>{!staff.length && <Empty text="No staff accounts found." />}</div></section>
          <section className="panel">
            <PanelHeading title="Sales teams" subtitle="Assign staff to teams used for CRM visibility and call routing" />
            <form onSubmit={(event) => void saveTeam(event)} className="mt-4 space-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <TextInput name="name" label="Team name" required />
                <button disabled={saving} className="h-10 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                  {saving ? 'Creating…' : 'Create team'}
                </button>
              </div>
              <fieldset>
                <legend className="text-xs font-medium text-slate-700">Initial members (optional)</legend>
                {staff.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {staff.map((member) => (
                      <label key={member.id} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:border-indigo-300">
                        <input type="checkbox" name="members" value={member.id} />
                        <span>{member.first_name || member.username}</span>
                        <span className="text-[10px] text-slate-400">{userRoleLabel(member)}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-400">No staff accounts available.</p>
                )}
              </fieldset>
              <FormMessage text={formMessage} />
            </form>
            <div className="mt-4 space-y-3">
              {teams.map((team) => (
                <TeamCard
                  key={team.id}
                  team={team}
                  staff={staff}
                  onUpdateMembers={(members) => updateTeam(team.id, members)}
                  onDelete={() => setTeamToDelete(team)}
                />
              ))}
              {!teams.length && <Empty text="No teams configured." />}
            </div>
          </section>
        </div>}
      </div>
    </main>

    {modal === 'customer' && <Modal title={editingCustomer ? 'Edit customer' : 'Add customer'} onClose={() => setModal(null)}><form onSubmit={saveCustomer} className="space-y-3"><TextInput name="full_name" label="Full name" required defaultValue={editingCustomer?.full_name} /><TextInput name="email" label="Email" type="email" defaultValue={editingCustomer?.email} /><TextInput name="college" label="College / company" defaultValue={editingCustomer?.college} /><TextInput name="location" label="Location" defaultValue={editingCustomer?.location} /><div className="grid gap-3 sm:grid-cols-2"><TextInput name="father_name" label="Father / guardian name" defaultValue={editingCustomer?.father_name} /><TextInput name="mother_name" label="Mother / guardian name" defaultValue={editingCustomer?.mother_name} /></div><ContactInputs existing={editingCustomer?.contacts ?? []} /><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {modal === 'lead' && <Modal title="Add lead" onClose={() => setModal(null)}><form onSubmit={saveLead} className="space-y-3"><TextInput name="title" label="Lead title" required /><label className="field-label">Existing customer<select name="customer" className="field mt-1"><option value="">Create a new customer with this lead</option>{customers.map((row) => <option value={row.id} key={row.id}>{row.full_name || `Customer #${row.id}`}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-2"><TextInput name="full_name" label="New customer name" /><TextInput name="email" label="New customer email" type="email" /><TextInput name="college" label="College / company" /></div><label className="field-label">Pipeline<select name="pipeline" required value={newLeadPipeline} onChange={(event) => setNewLeadPipeline(event.target.value)} className="field mt-1">{pipelines.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field-label">Stage<select name="stage" required className="field mt-1">{stages.filter((stage) => stage.pipeline === Number(newLeadPipeline)).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field-label">Source<select name="source" className="field mt-1"><option value="">No source</option>{sources.map((row) => <option key={row.id} value={row.id}>{row.name}{row.pipeline ? ` · ${pipelines.find((pipeline) => pipeline.id === row.pipeline)?.name ?? ''}` : ''}</option>)}</select></label><label className="field-label">Campaign<select name="campaign" className="field mt-1"><option value="">No campaign</option>{campaigns.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field-label">Requirement<textarea name="requirement" rows={3} className="field mt-1" /></label><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {modal === 'pipeline' && <Modal title="Add pipeline" onClose={() => setModal(null)}><form onSubmit={(event) => void saveSimple(event, '/pipelines/')} className="space-y-3"><TextInput name="name" label="Pipeline name" required /><label className="field-label">Description<textarea name="description" className="field mt-1" rows={3} /></label><input type="hidden" name="is_active" value="true" /><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {modal === 'stage' && <Modal title="Add pipeline stage" onClose={() => setModal(null)}><form onSubmit={(event) => void saveSimple(event, '/pipeline-stages/')} className="space-y-3"><label className="field-label">Pipeline<select name="pipeline" required value={newLeadPipeline} onChange={(event) => setNewLeadPipeline(event.target.value)} className="field mt-1">{pipelines.map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label><TextInput name="name" label="Stage name" required /><TextInput name="order" label="Order (0 is first)" type="number" defaultValue="0" /><label className="field-label">Description<textarea name="description" className="field mt-1" rows={2} /></label><input type="hidden" name="is_active" value="true" /><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {modal === 'campaign' && <Modal title="Add campaign" onClose={() => setModal(null)}><form onSubmit={(event) => void saveSimple(event, '/campaigns/')} className="space-y-3"><TextInput name="name" label="Campaign name" required /><label className="field-label">Source<select name="source" className="field mt-1"><option value="">No source</option>{sources.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><TextInput name="external_id" label="External ID" /><label className="field-label">Start date<input name="starts_at" type="datetime-local" className="field mt-1" /></label><label className="field-label">End date<input name="ends_at" type="datetime-local" className="field mt-1" /></label><input type="hidden" name="is_active" value="true" /><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {modal === 'followup' && <Modal title="Add follow-up" onClose={() => setModal(null)}><form onSubmit={(event) => void saveSimple(event, '/follow-ups/')} className="space-y-3"><TextInput name="title" label="Title" required /><label className="field-label">Customer<select name="customer" required defaultValue="" className="field mt-1"><option value="">{customers.length ? 'Select a customer' : 'No customers available — add a customer first'}</option>{customers.map((row) => <option value={row.id} key={row.id}>{row.full_name || `Customer #${row.id}`}</option>)}</select></label>{customers.length === 0 && <p className="text-[11px] text-amber-700">No customers found. Create a customer from the Customers page first.</p>}<label className="field-label">Related lead<select name="lead" className="field mt-1"><option value="">None</option>{leads.map((row) => <option value={row.id} key={row.id}>{row.title || row.customer_name}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-2"><label className="field-label">Due at<input name="due_at" type="datetime-local" required className="field mt-1" /></label><label className="field-label">Priority<select name="priority" className="field mt-1"><option>NORMAL</option><option>HIGH</option><option>LOW</option></select></label></div><label className="field-label">Details<textarea name="description" rows={3} className="field mt-1" /></label><FormMessage text={formMessage} /><ModalActions onCancel={() => setModal(null)} saving={saving} /></form></Modal>}

    {selectedCustomer && <CustomerDetails customer={selectedCustomer} onClose={() => setSelectedCustomer(null)} onEdit={() => openModal('customer', selectedCustomer)} />}
    {staffConfirmation && <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm" onClick={() => setStaffConfirmation(null)}><section role="dialog" aria-modal="true" aria-labelledby="staff-confirm-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-6 shadow-2xl"><div className="mb-4 grid size-11 place-items-center rounded-xl bg-amber-50 text-lg text-amber-700">!</div><h2 id="staff-confirm-title" className="text-lg font-semibold text-slate-900">{staffConfirmation.change === 'deactivate' ? 'Deactivate staff account?' : 'Remove superuser access?'}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{staffConfirmation.change === 'deactivate' ? <>Are you sure you want to deactivate <strong>{staffConfirmation.member.username}</strong>? They will no longer be able to sign in.</> : <>Are you sure you want to remove Django superuser access from <strong>{staffConfirmation.member.username}</strong>? They will lose full access to the app.</>}</p><div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setStaffConfirmation(null)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button><button type="button" onClick={confirmStaffChange} className="rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-700">{staffConfirmation.change === 'deactivate' ? 'Yes, deactivate' : 'Remove superuser access'}</button></div></section></div>}
    {teamToDelete && (
      <div className="fixed inset-0 z-[80] flex min-h-full items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" onClick={() => !deletingTeam && setTeamToDelete(null)}>
        <section role="dialog" aria-modal="true" aria-labelledby="team-delete-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-6 shadow-2xl">
          <div className="mb-4 grid size-11 place-items-center rounded-xl bg-rose-50 text-lg text-rose-700">!</div>
          <h2 id="team-delete-title" className="text-lg font-semibold text-slate-900">Delete group?</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Do you want to delete <strong>{teamToDelete.name}</strong>? Staff accounts will stay active, and leads assigned to this group will lose their team assignment.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={deletingTeam} onClick={() => setTeamToDelete(null)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
            <button type="button" disabled={deletingTeam} onClick={() => void confirmDeleteTeam()} className="rounded-lg bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50">{deletingTeam ? 'Deleting…' : 'Yes, delete group'}</button>
          </div>
        </section>
      </div>
    )}
    {notice && (
      <div
        key={notice}
        role="status"
        className="toast-fade fixed bottom-4 right-4 z-[70] flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl"
      >
        <span>{notice}</span>
        <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notification" className="text-slate-400 hover:text-white">×</button>
      </div>
    )}
  </div>
}

function isManager(user: { role: string; is_superuser?: boolean } | null) { return Boolean(user && (user.is_superuser || user.role === 'ADMIN' || user.role === 'MANAGER')) }
function userRoleLabel(user: { role: string; is_superuser?: boolean }) {
  if (user.is_superuser || user.role === 'ADMIN') return 'Admin'
  if (user.role === 'MANAGER') return 'Sales Manager'
  if (user.role === 'SALES_REP') return 'Sales Representative'
  return user.role.replace('_', ' ')
}

function TeamCard({
  team,
  staff,
  onUpdateMembers,
  onDelete,
}: {
  team: TeamRecord
  staff: StaffRecord[]
  onUpdateMembers: (members: number[]) => Promise<void>
  onDelete: () => void
}) {
  const [selectedId, setSelectedId] = useState('')
  const [updating, setUpdating] = useState(false)

  const currentMembers = team.members.map((id) => {
    const member = staff.find((item) => item.id === id)
    return {
      id,
      name: member ? `${member.first_name || member.username}${member.last_name ? ` ${member.last_name}` : ''}` : `Staff #${id}`,
      role: member ? userRoleLabel(member) : '',
    }
  })

  const availableStaff = staff.filter((member) => !team.members.includes(member.id))

  const addMember = async () => {
    const memberId = Number(selectedId)
    if (!memberId || team.members.includes(memberId)) return
    setUpdating(true)
    try {
      await onUpdateMembers([...team.members, memberId])
      setSelectedId('')
    } finally {
      setUpdating(false)
    }
  }

  const removeMember = async (memberId: number) => {
    setUpdating(true)
    try {
      await onUpdateMembers(team.members.filter((id) => id !== memberId))
    } finally {
      setUpdating(false)
    }
  }

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{team.name}</h3>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
            {team.members.length} {team.members.length === 1 ? 'member' : 'members'}
          </span>
          <button
            type="button"
            disabled={updating}
            onClick={onDelete}
            aria-label={`Delete group ${team.name}`}
            className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
          >
            Delete
          </button>
        </div>
      </div>

      <div className="mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Members</p>
        {currentMembers.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {currentMembers.map((member) => (
              <li
                key={member.id}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1.5 text-xs text-slate-700"
              >
                <span className="font-medium">{member.name}</span>
                {member.role && <span className="text-[10px] text-slate-400">{member.role}</span>}
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => void removeMember(member.id)}
                  aria-label={`Remove ${member.name} from ${team.name}`}
                  className="grid size-5 place-items-center rounded-full text-slate-400 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-40"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-xs text-slate-400">No members in this team yet.</p>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center">
        <select
          aria-label={`Add member to ${team.name}`}
          value={selectedId}
          disabled={updating || availableStaff.length === 0}
          onChange={(event) => setSelectedId(event.target.value)}
          className="field sm:max-w-xs"
        >
          <option value="">
            {availableStaff.length > 0 ? 'Select staff to add' : 'All staff already in this team'}
          </option>
          {availableStaff.map((member) => (
            <option key={member.id} value={member.id}>
              {member.first_name || member.username}{member.last_name ? ` ${member.last_name}` : ''} · {userRoleLabel(member)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={updating || !selectedId}
          onClick={() => void addMember()}
          className="h-10 shrink-0 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
        >
          {updating ? 'Saving…' : '+ Add member'}
        </button>
      </div>
    </article>
  )
}
function CenterMessage({ text }: { text: string }) { return <div className="grid min-h-screen place-items-center text-sm text-slate-500">{text}</div> }
function Alert({ text, onClose }: { text: string; onClose?: () => void }) { return <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"><span>{text}</span>{onClose && <button onClick={onClose} aria-label="Dismiss error">×</button>}</div> }
function Empty({ text }: { text: string }) { return <p className="py-8 text-center text-xs text-slate-500">{text}</p> }
function ActionButton({ children, onClick }: { children: string; onClick: () => void }) { return <button onClick={onClick} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700">{children}</button> }
function Metric({ title, value, detail }: { title: string; value: number; detail: string }) { return <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-xs font-medium text-slate-500">{title}</p><p className="mt-3 text-3xl font-semibold tracking-tight">{value.toLocaleString()}</p><p className="mt-1 text-[10px] text-slate-400">{detail}</p></article> }
function PanelHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) { return <div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold">{title}</h2>{subtitle && <p className="mt-1 text-[10px] text-slate-500">{subtitle}</p>}</div>{action}</div> }
function StatusPill({ value }: { value: string }) { const tone = value === 'ANSWERED' || value === 'COMPLETED' ? 'bg-emerald-50 text-emerald-700' : ['MISSED', 'FAILED', 'BUSY', 'NO_ANSWER'].includes(value) ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'; return <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${tone}`}>{value.replace('_', ' ')}</span> }

function LeadTable({ rows, stages, onStage, onCustomer }: { rows: Lead[]; stages: PipelineStage[]; onStage: (lead: Lead, stageId: number) => void; onCustomer: (id: number) => void }) {
  return <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[860px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-400"><th className="py-2">Lead / customer</th><th>Pipeline</th><th>Source / campaign</th><th>Stage</th><th>Owner</th><th>Updated</th></tr></thead><tbody>{rows.map((lead) => <tr key={lead.id} className="border-b border-slate-50"><td className="py-3"><button onClick={() => onCustomer(lead.customer)} className="font-semibold text-slate-800 hover:text-indigo-700">{lead.title || lead.customer_name}</button><p className="mt-1 text-[10px] text-slate-500">{lead.customer_name} · {lead.customer_email || 'No email'}</p></td><td>{lead.pipeline_name}</td><td>{lead.source_name || 'Direct'}{lead.campaign ? <p className="mt-1 text-[10px] text-slate-400">Campaign #{lead.campaign}</p> : null}</td><td><select aria-label={`Stage for ${lead.title || lead.customer_name}`} value={lead.stage} onChange={(event) => onStage(lead, Number(event.target.value))} className="field w-36">{stages.filter((stage) => stage.pipeline === lead.pipeline).sort((a, b) => a.order - b.order).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></td><td>{lead.assigned_to_name || 'Unassigned'}</td><td>{new Date(lead.updated_at).toLocaleDateString()}</td></tr>)}</tbody></table>{rows.length === 0 && <Empty text="No leads found." />}</div>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) { return <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/40 p-3 sm:p-4" onClick={onClose}><div className="flex min-h-full items-start justify-center sm:items-center"><section role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()} className="my-4 w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7"><div className="mb-5 flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="text-lg font-semibold">{title}</h2><p className="mt-1 text-xs text-slate-500">Fields follow the Django CRM model.</p></div><button type="button" onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg px-2 py-1 text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-600">×</button></div>{children}</section></div></div> }
function TextInput({ name, label, type = 'text', required = false, defaultValue = '' }: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | null }) { return <label className="field-label">{label}<input name={name} type={type} required={required} defaultValue={defaultValue ?? ''} className="field mt-1" /></label> }
function FormMessage({ text }: { text: string }) { return text ? <Alert text={text} /> : null }
function ModalActions({ onCancel, saving }: { onCancel: () => void; saving: boolean }) { return <div className="flex justify-end gap-2 pt-3"><button type="button" onClick={onCancel} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600">Cancel</button><button disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button></div> }
function ContactInputs({ existing }: { existing: CustomerContact[] }) { const initial = existing.filter((item) => item.contact_type === 'PHONE'); const [count, setCount] = useState(Math.max(1, initial.length)); return <fieldset className="space-y-2"><legend className="text-xs font-semibold text-slate-700">Phone contacts</legend>{Array.from({ length: count }, (_, index) => <label key={index} className="field-label">{index === 0 ? 'Primary phone' : `Alternate phone ${index}`}<input name="phone" type="tel" defaultValue={initial[index]?.value ?? ''} className="field mt-1" /></label>)}<button type="button" onClick={() => setCount((value) => value + 1)} className="text-xs font-semibold text-indigo-600">+ Add alternate number</button></fieldset> }

function CustomerDetails({ customer, onClose, onEdit }: { customer: Customer; onClose: () => void; onEdit: () => void }) {
  const [related, setRelated] = useState<{ leads: Lead[]; calls: CallLog[]; followUps: FollowUp[]; notes: { content: string; created_at: string; is_pinned: boolean }[]; interactions: { interaction_type: string; summary: string; outcome: string; occurred_at: string }[] }>({ leads: [], calls: [], followUps: [], notes: [], interactions: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([
      apiRequest<Lead[] | { results: Lead[] }>(`/leads/?customer=${customer.id}`),
      apiRequest<CallLog[] | { results: CallLog[] }>(`/calls/?customer=${customer.id}`),
      apiRequest<FollowUp[] | { results: FollowUp[] }>(`/follow-ups/?customer=${customer.id}`),
      apiRequest<{ id: number; content: string; created_at: string; is_pinned: boolean }[] | { results: { id: number; content: string; created_at: string; is_pinned: boolean }[] }>(`/customer-notes/?customer=${customer.id}`),
      apiRequest<{ id: number; interaction_type: string; summary: string; outcome: string; occurred_at: string }[] | { results: { id: number; interaction_type: string; summary: string; outcome: string; occurred_at: string }[] }>(`/interactions/?customer=${customer.id}`),
    ]).then(([leads, calls, followUps, notes, interactions]) => {
      if (active) setRelated({ leads: apiList(leads), calls: apiList(calls), followUps: apiList(followUps), notes: apiList(notes), interactions: apiList(interactions) })
    }).catch((caught: unknown) => { if (active) setError(formError(caught)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [customer.id])
  return <Modal title={customer.full_name} onClose={onClose}><div className="flex flex-wrap gap-2"><button onClick={onEdit} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Edit profile</button></div><div className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2"><p>Email: {customer.email || '—'}</p><p>Location: {customer.location || '—'}</p><p>College / company: {customer.college || '—'}</p><p>Father / guardian: {customer.father_name || '—'}</p><p>Mother / guardian: {customer.mother_name || '—'}</p><p>Contacts: {customer.contacts.map((item) => item.value).join(', ') || '—'}</p></div>{loading && <p className="mt-4 text-xs text-slate-500">Loading history…</p>}{error && <Alert text={error} />}<SectionRows title="Leads and pipelines" empty="No leads" rows={related.leads.map((lead) => `${lead.title || 'Lead'} · ${lead.pipeline_name} · ${lead.stage_name} · ${lead.source_name || 'Direct'} · ${lead.assigned_to_name}`)} /><SectionRows title="Call history" empty="No calls" rows={related.calls.map((call) => `${call.direction} · ${call.status} · ${new Date(call.started_at).toLocaleString()} · ${call.duration_seconds}s`)} /><SectionRows title="Previous interactions" empty="No conversations recorded" rows={related.interactions.map((item) => `${item.interaction_type} · ${item.summary || item.outcome || 'No summary'} · ${new Date(item.occurred_at).toLocaleString()}`)} /><SectionRows title="Customer notes" empty="No notes" rows={related.notes.map((item) => `${item.is_pinned ? 'Pinned · ' : ''}${item.content} · ${new Date(item.created_at).toLocaleString()}`)} /><SectionRows title="Follow-ups" empty="No follow-ups" rows={related.followUps.map((row) => `${row.title} · ${row.status} · ${new Date(row.due_at).toLocaleString()}`)} /></Modal>
}
function SectionRows({ title, rows, empty }: { title: string; rows: string[]; empty: string }) { return <section className="mt-5"><h3 className="text-xs font-semibold">{title}</h3>{rows.length ? <ul className="mt-2 space-y-2">{rows.map((row, index) => <li key={`${row}-${index}`} className="rounded-lg border border-slate-100 px-3 py-2 text-[11px] text-slate-600">{row}</li>)}</ul> : <p className="mt-2 text-xs text-slate-400">{empty}</p>}</section> }

function LoginScreen({ error }: { error: string | null }) {
  const dispatch = useDispatch<AppDispatch>()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setSubmitting(true); try { await dispatch(loginUser({ username, password })).unwrap() } catch { /* Auth slice renders the API error. */ } finally { setSubmitting(false) } }
  return <main className="grid min-h-screen place-items-center bg-slate-50 px-4"><form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-sm"><h1 className="text-lg font-semibold">Sign in to TaskFlow CRM</h1><p className="mt-1 text-xs text-slate-500">Use your CRM staff account.</p>{error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}<label className="field-label mt-5">Username<input autoComplete="username" required value={username} onChange={(event) => setUsername(event.target.value)} className="field mt-1" /></label><label className="field-label mt-3">Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="field mt-1" /></label><button disabled={submitting} className="mt-5 w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{submitting ? 'Signing in…' : 'Sign in'}</button></form></main>
}

export default App

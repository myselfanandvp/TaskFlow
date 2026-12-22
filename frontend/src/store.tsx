import { configureStore, createAsyncThunk, createSlice } from '@reduxjs/toolkit'

export const API_BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000/api').replace(/\/$/, '')

export type AuthUser = {
  id: number
  username: string
  first_name: string
  last_name: string
  email: string
  role: string
  is_superuser?: boolean
}

export type Lead = {
  id: number
  name: string
  email: string
  company: string
  source: string
  stage: string
  stageId: number
  value: number
  owner: string
  initials: string
  color: string
  updated: string
}

export type PipelineStage = { id: number; name: string; order: number; lead_count?: number }
export type DashboardData = {
  total_leads: number
  total_customers: number
  pending_followups: number
  conversion_rate: number
  won_leads: number
  lead_sources: { id: number; name: string; lead_count: number }[]
  pipeline: PipelineStage[]
  monthly_leads: { month: string; count: number }[]
}
export type LeadDraft = { name: string; email: string; company: string }

type ApiLead = {
  id: number
  customer: number
  customer_name: string
  customer_email: string
  customer_college: string
  title: string
  source_name: string
  stage: number
  stage_name: string
  assigned_to_name: string
  updated_at: string
}

type LeadsState = {
  leads: Lead[]
  stages: PipelineStage[]
  dashboard: DashboardData | null
  loading: boolean
  saving: boolean
  error: string | null
}

type AuthState = {
  user: AuthUser | null
  checking: boolean
  loggingOut: boolean
  error: string | null
}

const avatarColors = [
  'bg-violet-100 text-violet-700',
  'bg-rose-100 text-rose-700',
  'bg-amber-100 text-amber-700',
  'bg-sky-100 text-sky-700',
  'bg-emerald-100 text-emerald-700',
  'bg-orange-100 text-orange-700',
]

function toLead(row: ApiLead): Lead {
  const name = row.customer_name || row.title || 'Unnamed lead'
  return {
    id: row.id,
    name,
    email: row.customer_email || 'No email added',
    company: row.customer_college || '—',
    source: row.source_name || 'Direct',
    stage: row.stage_name,
    stageId: row.stage,
    value: 0,
    owner: row.assigned_to_name || 'Unassigned',
    initials: name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase(),
    color: avatarColors[row.id % avatarColors.length],
    updated: row.updated_at ? new Date(row.updated_at).toLocaleDateString() : '—',
  }
}

function readCookie(name: string) {
  return document.cookie.split('; ').find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1) ?? ''
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, canRefresh = true): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const csrfToken = readCookie('csrftoken')
  const unsafe = !['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(method)
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(unsafe && csrfToken ? { 'X-CSRFToken': decodeURIComponent(csrfToken) } : {}),
      ...init.headers,
    },
  })
  if (response.status === 401 && canRefresh && !path.startsWith('/auth/')) {
    try {
      await apiRequest('/auth/refresh/', { method: 'POST' }, false)
      return apiRequest<T>(path, init, false)
    } catch {
      // Keep the original protected request error for the caller.
    }
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as Record<string, unknown>
    const first = Object.values(body).flatMap((value) => Array.isArray(value) ? value : [value]).find((value) => typeof value === 'string')
    throw new Error(typeof body.detail === 'string' ? body.detail : typeof first === 'string' ? first : `Request failed (${response.status})`)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function apiList<T>(payload: T[] | { results: T[] }): T[] {
  return Array.isArray(payload) ? payload : payload.results
}

const request = apiRequest

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Could not reach the CRM API.'
}

export const loginUser = createAsyncThunk<AuthUser, { username: string; password: string }, { rejectValue: string }>(
  'auth/login',
  async (credentials, { rejectWithValue }) => {
    try {
      const csrf = await request<{ csrf_token: string }>('/auth/csrf/')
      const result = await request<{ user: AuthUser }>('/auth/login/', {
        method: 'POST',
        headers: { 'X-CSRFToken': csrf.csrf_token },
        body: JSON.stringify(credentials),
      })
      return result.user
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const fetchCurrentUser = createAsyncThunk<AuthUser, void, { rejectValue: string }>(
  'auth/currentUser',
  async (_, { rejectWithValue }) => {
    try {
      const result = await request<{ user: AuthUser }>('/auth/me/')
      return result.user
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const logoutUser = createAsyncThunk<void, void, { rejectValue: string }>(
  'auth/logout',
  async (_, { rejectWithValue }) => {
    try {
      await request('/auth/logout/', { method: 'POST' })
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const fetchLeads = createAsyncThunk<Lead[], void, { rejectValue: string }>(
  'crm/fetchLeads',
  async (_, { rejectWithValue }) => {
    try {
      const rows = await request<ApiLead[]>('/leads/')
      return rows.map(toLead)
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const fetchStages = createAsyncThunk<PipelineStage[], void, { rejectValue: string }>(
  'crm/fetchStages',
  async (_, { rejectWithValue }) => {
    try {
      return await request<PipelineStage[]>('/pipeline-stages/')
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const fetchDashboard = createAsyncThunk<DashboardData, void, { rejectValue: string }>(
  'crm/fetchDashboard',
  async (_, { rejectWithValue }) => {
    try {
      return await request<DashboardData>('/dashboard/')
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const createLead = createAsyncThunk<Lead, LeadDraft, { rejectValue: string }>(
  'crm/createLead',
  async (draft, { rejectWithValue }) => {
    try {
      let stages = await request<PipelineStage[]>('/pipeline-stages/')
      if (stages.length === 0) {
        const stage = await request<PipelineStage>('/pipeline-stages/', {
          method: 'POST',
          body: JSON.stringify({ name: 'New', order: 0, is_active: true }),
        })
        stages = [stage]
      }
      const stage = [...stages].sort((a, b) => a.order - b.order)[0]
      const row = await request<ApiLead>('/leads/', {
        method: 'POST',
        body: JSON.stringify({
          customer_data: { full_name: draft.name, email: draft.email, college: draft.company },
          stage: stage.id,
          title: draft.company ? `${draft.company} enquiry` : `${draft.name} enquiry`,
          first_contact_at: new Date().toISOString(),
        }),
      })
      return toLead(row)
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

export const updateLeadStage = createAsyncThunk<Lead, { id: number; stageId: number }, { rejectValue: string }>(
  'crm/updateLeadStage',
  async ({ id, stageId }, { rejectWithValue }) => {
    try {
      const row = await request<ApiLead>(`/leads/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ stage: stageId }),
      })
      return toLead(row)
    } catch (error) {
      return rejectWithValue(errorMessage(error))
    }
  },
)

const initialState: LeadsState = {
  leads: [],
  stages: [],
  dashboard: null,
  loading: true,
  saving: false,
  error: null,
}

const crmSlice = createSlice({
  name: 'crm',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchLeads.pending, (state) => { state.loading = true; state.error = null })
      .addCase(fetchLeads.fulfilled, (state, action) => { state.loading = false; state.leads = action.payload })
      .addCase(fetchLeads.rejected, (state, action) => { state.loading = false; state.error = action.payload ?? 'Could not load leads.' })
      .addCase(fetchStages.fulfilled, (state, action) => { state.stages = action.payload })
      .addCase(fetchStages.rejected, (state, action) => { state.error = action.payload ?? 'Could not load pipeline stages.' })
      .addCase(fetchDashboard.fulfilled, (state, action) => { state.dashboard = action.payload })
      .addCase(fetchDashboard.rejected, (state, action) => { state.error = action.payload ?? 'Could not load dashboard.' })
      .addCase(createLead.pending, (state) => { state.saving = true; state.error = null })
      .addCase(createLead.fulfilled, (state, action) => { state.saving = false; state.leads.unshift(action.payload) })
      .addCase(createLead.rejected, (state, action) => { state.saving = false; state.error = action.payload ?? 'Could not create lead.' })
      .addCase(updateLeadStage.fulfilled, (state, action) => {
        const index = state.leads.findIndex((lead) => lead.id === action.payload.id)
        if (index >= 0) state.leads[index] = action.payload
      })
      .addCase(updateLeadStage.rejected, (state, action) => { state.error = action.payload ?? 'Could not update lead stage.' })
  },
})

const authSlice = createSlice({
  name: 'auth',
  initialState: { user: null, checking: true, loggingOut: false, error: null } as AuthState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentUser.pending, (state) => { state.checking = true })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => { state.checking = false; state.user = action.payload; state.error = null })
      .addCase(fetchCurrentUser.rejected, (state) => { state.checking = false; state.user = null })
      .addCase(loginUser.pending, (state) => { state.error = null })
      .addCase(loginUser.fulfilled, (state, action) => { state.user = action.payload; state.error = null })
      .addCase(loginUser.rejected, (state, action) => { state.error = action.payload ?? 'Sign-in failed.' })
      .addCase(logoutUser.pending, (state) => { state.loggingOut = true; state.error = null })
      .addCase(logoutUser.fulfilled, (state) => { state.loggingOut = false; state.user = null })
      .addCase(logoutUser.rejected, (state, action) => {
        state.loggingOut = false
        state.error = action.payload ?? 'Sign-out failed.'
      })
  },
})

export const store = configureStore({ reducer: { crm: crmSlice.reducer, auth: authSlice.reducer } })
export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

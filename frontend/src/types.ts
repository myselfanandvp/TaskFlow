export type CustomerContact = {
  id?: number
  customer?: number
  contact_type: 'PHONE' | 'EMAIL' | 'WHATSAPP' | 'OTHER'
  value: string
  normalized_value?: string
  label: string
  is_primary: boolean
  is_verified?: boolean
}

export type Customer = {
  id: number
  full_name: string
  email: string
  location: string
  father_name: string
  mother_name: string
  college: string
  contacts: CustomerContact[]
  created_at: string
  updated_at: string
}

export type Pipeline = {
  id: number
  name: string
  description: string
  is_active: boolean
  lead_count: number
  stage_count: number
}

export type PipelineStage = {
  id: number
  pipeline: number
  name: string
  description: string
  order: number
  is_active: boolean
  lead_count?: number
}

export type LeadSource = {
  id: number
  name: string
  description: string
  is_active: boolean
  pipeline: number | null
}

export type Campaign = {
  id: number
  name: string
  source: number | null
  external_id: string
  starts_at: string | null
  ends_at: string | null
  is_active: boolean
}

export type Lead = {
  id: number
  customer: number
  customer_name: string
  customer_email: string
  customer_college: string
  source: number | null
  source_name: string
  campaign: number | null
  stage: number
  stage_name: string
  pipeline: number
  pipeline_name: string
  assigned_to: number | null
  assigned_to_name: string
  team: number | null
  title: string
  requirement: string
  first_contact_at: string
  landing_page: string
  referral_details: string
  updated_at: string
}

export type CallLog = {
  id: number
  customer: number | null
  customer_name: string
  lead: number | null
  handled_by: number | null
  handler_name: string
  phone_number: string
  normalized_phone: string
  direction: 'INCOMING' | 'OUTGOING'
  status: 'RINGING' | 'ANSWERED' | 'MISSED' | 'REJECTED' | 'FAILED' | 'COMPLETED' | 'BUSY' | 'NO_ANSWER'
  started_at: string
  answered_at: string | null
  ended_at: string | null
  duration_seconds: number
  provider_call_id: string | null
}

export type CallNotification = {
  id: number
  call: number
  phone_number: string
  customer_id: number | null
  customer_name: string
  call_status: string
  started_at: string
  read_at: string | null
}

export type IncomingCallEvent = {
  call_id: number
  call_sid: string
  phone_number: string
  customer_id: number | null
  customer_name: string
}

export type CallStatusEvent = {
  call_id: number
  status: CallLog['status']
  direction: CallLog['direction']
  duration_seconds: number
}

export type CallContextSummary = {
  call_count: number
  total_duration_seconds: number
  latest_call: CallLog | null
}

export type CallContextNote = {
  content: string
  created_at: string
  is_pinned: boolean
  created_by: string
}

export type CallContextLead = {
  title: string
  stage: string
  pipeline: string
  source: string
  owner: string
  updated_at: string
}

export type CallContextFollowUp = {
  title: string
  due_at: string
  status: string
}

export type CallContextInteraction = {
  type: string
  summary: string
  occurred_at: string
}

export type CallContext = {
  is_existing: boolean
  ambiguous?: boolean
  customer?: Customer
  possible_customers?: Customer[]
  call: CallLog
  summary: CallContextSummary
  recent_calls: CallLog[]
  notes?: CallContextNote[]
  leads?: CallContextLead[]
  follow_ups?: CallContextFollowUp[]
  last_interaction?: CallContextInteraction | null
}

export type FollowUp = {
  id: number
  customer: number
  lead: number | null
  assigned_to: number | null
  title: string
  description: string
  due_at: string
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED'
  priority: 'LOW' | 'NORMAL' | 'HIGH'
  outcome: string
}

export type Dashboard = {
  total_leads: number
  total_customers: number
  pending_followups: number
  followups_due: number
  calls_today: number
  incoming_calls: number
  missed_calls: number
  new_leads: number
  active_leads: number
  conversion_rate: number
  won_leads: number
  pipelines: { id: number; name: string; lead_count: number; stage_count: number }[]
  lead_sources: { id: number; name: string; lead_count: number }[]
  monthly_leads: { month: string; count: number }[]
}

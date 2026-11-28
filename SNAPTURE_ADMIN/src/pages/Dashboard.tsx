import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BookOpen, CalendarDays, FileText } from 'lucide-react'
import { IconTile, PageHeading, Panel } from '../components/ui'
import { EmptyState } from '../components/ManagementUI'
import { api, localDate, message, prettyDate } from '../lib/api'
import type { MobileActivity, SavedRecord } from '../lib/api'
import ProjectCharts from '../components/ProjectCharts'
import type { ProjectAnalytics } from '../components/ProjectCharts'
import { ProjectModal, Rating } from './Community'
import type { CommunityProject } from './Community'

interface DashboardData {
  month: string; timezone: string; start: string; end: string
  counts: { policies: number; materials: number; schedules: number; drafts: number; announcements: number; resource_drafts: number }
  mobile_activity: MobileActivity
  unknown_publication_dates: number; unknown_completion_dates: number; analytics: ProjectAnalytics; community: CommunityProject[]; resource_drafts: SavedRecord[]
  drafts: SavedRecord[]; schedules: SavedRecord[]; policies: SavedRecord[]; materials: SavedRecord[]
}
const statistics = [
  { key: 'policies', label: 'Policies Published', icon: FileText, tone: 'blue' },
  { key: 'materials', label: 'Materials Published', icon: BookOpen, tone: 'amber' },
  { key: 'resource_drafts', label: 'Saved Drafts', icon: FileText, tone: 'purple' },
] as const

export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('month') || ''
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(selected) && selected >= '0001-01' && selected <= '9999-11' ? selected : localDate().slice(0, 7)
  const [result, setResult] = useState<{ month: string; data?: DashboardData; error?: string } | null>(null)
  const [project, setProject] = useState<number>()
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState(true)
  useEffect(() => {
    let active = true
    api<DashboardData>(`dashboard/?month=${month}`)
      .then((data) => { if (active) { setResult({ month, data }); setPending(false) } })
      .catch((error) => { if (active) { setResult({ month, error: message(error) }); setPending(false) } })
    return () => { active = false }
  }, [month, revision])
  const loading = pending || result?.month !== month
  const data = !loading ? result?.data : undefined
  const error = !loading ? result?.error : undefined
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))
  const empty = (label: string) => <EmptyState loading={loading} label={error ? 'Data could not be loaded.' : label} />
  return <div className="dashboard" aria-busy={loading}>
    <PageHeading title="Dashboard" description="Overview of published content and resident activity.">
      <div className="dashboard-period"><label className="date-range"><CalendarDays size={16} aria-hidden="true" /><span>Month</span><input aria-label="Dashboard month" type="month" min="0001-01" max="9999-11" value={month} onChange={(event) => { if (event.target.validity.valid && event.target.value && event.target.value !== month) { setPending(true); setParams({ month: event.target.value }) } }} /></label>
        <span className="dashboard-date-range">{data ? `${prettyDate(data.start)} – ${prettyDate(data.end)}` : loading ? 'Loading date range…' : 'Date range unavailable'}</span>
      </div>
    </PageHeading>
    {error && <p className="notice notice--error" role="alert">Dashboard could not be loaded. {error}<button className="text-link" onClick={() => { setPending(true); setRevision((v) => v + 1) }}>Retry</button></p>}
    <div className="statistics-grid summary-three" aria-label="Dashboard statistics">
      {statistics.map(({ key, label, icon, tone }) => <section className="stat-card" key={key} aria-label={label}><IconTile icon={icon} tone={tone} /><div><span>{label}</span><strong>{data ? data.counts[key].toLocaleString('en-US') : loading ? '…' : '—'}</strong>{key === 'resource_drafts' && <small>Updated this month</small>}</div></section>)}
    </div>

    {data && data.unknown_publication_dates > 0 && <p className="notice publication-note" role="note">{data.unknown_publication_dates} published record{data.unknown_publication_dates === 1 ? ' has' : 's have'} no historical publication date and {data.unknown_publication_dates === 1 ? 'is' : 'are'} excluded from publication totals. Future publications record this date automatically.</p>}
    {data && data.unknown_completion_dates > 0 && <p className="notice">{data.unknown_completion_dates} older finished projects have no recorded completion date and are excluded from date-based analytics.</p>}
    <ProjectCharts data={data?.analytics} loading={loading} reportLink={`/reports?start=${month}-01&end=${data?.end || month + '-01'}&tab=summary`} />
    <div className="dashboard-bottom">
      <Panel title="Drafts & Pending Work" action={{ label: 'View Resources', to: '/resources?status=Draft' }}>
        <p className="chart-caption">Resource drafts updated in the selected month</p>
        {data?.resource_drafts.length ? <div className="table-scroll"><table className="management-table dashboard-drafts"><thead><tr><th>Title</th><th>Type</th><th>Updated</th><th>Action</th></tr></thead><tbody>{data.resource_drafts.map(row => <tr key={`${row.type}-${row.id}`}><td><strong>{row.title}</strong></td><td>{row.type === 'materials' ? 'Learning Material' : row.category}</td><td>{prettyDate(row.updated_at)}</td><td><Link className="continue-editing" aria-label={`Continue Editing ${row.title}`} to={`/resources?type=${row.type}&edit=${row.id}`}>Continue editing</Link></td></tr>)}</tbody></table></div> : empty(`No saved drafts updated in ${monthLabel}.`)}
      </Panel>
      <Panel title="Recent Community Projects" action={{ label: 'View Community', to: '/community' }}>
        {data?.community.length ? <div className="recent-projects">{data.community.map(p => <article key={p.id}><img src={p.image_url} alt={`Finished product: ${p.title}`} /><div><h3>{p.title}</h3><p>{p.resident} · {p.barangay || 'Barangay not recorded'}</p><Rating project={p} /></div><button className="text-link" onClick={() => setProject(p.id)}>View project</button></article>)}</div> : empty('No resident projects have been shared yet.')}
      </Panel>
    </div>
    {project && <ProjectModal id={project} onClose={() => setProject(undefined)} />}
  </div>
}

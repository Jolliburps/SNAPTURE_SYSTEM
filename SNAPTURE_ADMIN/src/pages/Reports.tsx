import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Download, Search } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { Badge, EmptyState, Modal, Pagination } from '../components/ManagementUI'
import ProjectCharts from '../components/ProjectCharts'
import type { ProjectAnalytics } from '../components/ProjectCharts'
import { ProjectModal } from './Community'
import { api, localDate, message, prettyDate } from '../lib/api'
import type { Metadata, Page, SavedRecord } from '../lib/api'
interface Resident { id: number; resident: string; barangay: string; completed: number; shared: number; last_completed: string | null }
interface Guide { guide: string; started: number; completed: number }
interface Completion { id: number | string; title: string; guide: string; material: string; completed_at: string; community_id: number | null }
interface Report extends Page<Resident & Guide & SavedRecord> { counts: Record<string, number>; analytics?: ProjectAnalytics; unknown_completion_dates?: number; projects?: Completion[]; categories?: Record<string, number>; statuses?: Record<string, number> }
const tabs = [['residents', 'Projects by Resident'], ['summary', 'Project Summary'], ['resources', 'Resource Activity']]
export default function Reports() {
  const [params] = useSearchParams(), today = localDate()
  const [tab, setTab] = useState(tabs.some(([v]) => v === params.get('tab')) ? params.get('tab')! : 'residents')
  const [form, setForm] = useState({ start: params.get('start') || `${today.slice(0, 7)}-01`, end: params.get('end') || today, barangay: '' })
  const [scope, setScope] = useState(form), [search, setSearch] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0)
  const [data, setData] = useState<Report>(), [barangays, setBarangays] = useState<string[]>([])
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [validation, setValidation] = useState('')
  const [resident, setResident] = useState<Resident>(), [details, setDetails] = useState<Completion[]>(), [detailError, setDetailError] = useState(''), [project, setProject] = useState<number>()
  useEffect(() => { api<Metadata>('metadata/').then(v => setBarangays(v.barangays)).catch(e => setError(message(e))) }, [])
  const query = new URLSearchParams({ ...scope, tab, search: tab === 'resources' ? '' : search })
  useEffect(() => {
    let active = true
    setLoading(true); setData(undefined)
    const timer = setTimeout(() => api<Report>(`project-reports/?${new URLSearchParams({ ...scope, tab, search: tab === 'resources' ? '' : search, page: String(page) })}`).then(v => { if (active) { setData(v); setError('') } }).catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) }), 200)
    return () => { active = false; clearTimeout(timer) }
  }, [scope, tab, search, page, revision])
  useEffect(() => { if (!resident) return; let active = true; setDetails(undefined); setDetailError(''); api<Report>(`project-reports/?${new URLSearchParams({ ...scope, search, resident: String(resident.id) })}`).then(v => { if (active) setDetails(v.projects) }).catch(e => { if (active) setDetailError(message(e)) }); return () => { active = false } }, [resident, scope, search])
  function generate() { if (!form.start || !form.end || form.start > form.end) { setValidation('Choose a valid date range with From on or before To.'); return } setValidation(''); setScope({ ...form }); setPage(1); setRevision(v => v + 1) }
  const summary = tab === 'resources' ? [['policies', 'Policies Published'], ['materials', 'Materials Published'], ['records', 'Resources Published or Updated']] : [['completed', 'Completed Projects'], ['residents', 'Residents with Completions'], ['shared', 'Projects Shared in Community']]
  return <><PageHeading title="Reports" description="Review resident completions, project guides, and resource activity." /><div className="category-tabs report-tabs" aria-label="Report views">{tabs.map(([value, label]) => <button key={value} className={value === tab ? 'selected' : ''} aria-pressed={value === tab} onClick={() => { setTab(value); setPage(1) }}>{label}</button>)}</div>
    <div className="panel report-controls"><label>From<input type="date" value={form.start} onChange={e => setForm(v => ({ ...v, start: e.target.value }))} /></label><label>To<input type="date" value={form.end} onChange={e => setForm(v => ({ ...v, end: e.target.value }))} /></label>{tab !== 'resources' && <label>Barangay<select value={form.barangay} onChange={e => setForm(v => ({ ...v, barangay: e.target.value }))}><option value="">All barangays</option>{barangays.map(v => <option key={v}>{v}</option>)}</select></label>}<button className="primary-button" onClick={generate}>Generate Report</button><a className={`secondary-button ${loading || !data ? 'disabled-link' : ''}`} aria-disabled={loading || !data} href={`/api/cesd/project-reports/?${query}&format=csv`} onClick={e => { if (loading || !data) e.preventDefault() }}><Download size={17} />Export CSV</a></div>
    <p className="report-note">Reporting period: {prettyDate(scope.start)} – {prettyDate(scope.end)} · Bacoor local time. {tab === 'resources' ? 'Published uses publication date; updated uses last edit date. Unknown publication dates are excluded from publication totals.' : 'Projects counted once by completion date. Shared projects are a subset of completed projects.'}</p>
    {(error || validation) && <p role="alert" className="notice notice--error">{validation || error}{!validation && <button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button>}</p>}
    <div className="report-summary">{summary.map(([key, label]) => <section className="stat-card" key={key} aria-label={label}><div><strong>{data ? data.counts[key] : loading ? '…' : '—'}</strong><span>{label}</span></div></section>)}</div>
    {!!data?.unknown_completion_dates && <p className="notice">{data.unknown_completion_dates} older finished projects have no completion date and are excluded from period totals.</p>}
    {tab !== 'resources' && <label className="search-field report-search"><Search size={19} /><input aria-label="Search residents" placeholder="Search residents…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} /></label>}
    {tab === 'summary' && <><ProjectCharts data={data?.analytics} loading={loading} /><p className="report-note">Most-used guides: sorted by completions, then starts. Started counts use project creation date; completed counts use completion date. Projects can start in an earlier period.</p></>}
    {tab === 'resources' && data && <div className="breakdown-grid"><section className="panel"><h2>Categories</h2>{Object.entries(data.categories || {}).map(([key, count]) => <p key={key}>{key}: <strong>{count}</strong></p>)}</section><section className="panel"><h2>Current statuses of matching resources</h2>{Object.entries(data.statuses || {}).map(([key, count]) => <p key={key}>{key}: <strong>{count}</strong></p>)}</section></div>}
    <section className="panel table-panel" aria-busy={loading}><div className="table-scroll"><table className="management-table"><thead><tr>{(tab === 'residents' ? ['Resident', 'Barangay', 'Completed Projects', 'Shared in Community', 'Last Completed', 'Action'] : tab === 'summary' ? ['System-provided Guide', 'Started in Period', 'Completed in Period'] : ['Resource', 'Category', 'Published', 'Last Updated', 'Status']).map(v => <th key={v}>{v}</th>)}</tr></thead><tbody>{!loading && data?.results.map(row => <tr key={`${row.type || tab}-${row.id}`}>{tab === 'residents' ? <><td><strong>{row.resident}</strong></td><td>{row.barangay || 'Not recorded'}</td><td>{row.completed}</td><td>{row.shared}</td><td>{prettyDate(row.last_completed || undefined)}</td><td><button className="text-link" onClick={() => setResident(row)}>View Projects</button></td></> : tab === 'summary' ? <><td><strong>{row.guide}</strong></td><td>{row.started}</td><td>{row.completed}</td></> : <><td><strong>{row.title}</strong></td><td>{row.category}</td><td>{prettyDate(row.published_at || undefined)}</td><td>{prettyDate(row.updated_at)}</td><td><Badge status={row.status} /></td></>}</tr>)}</tbody>{tab === 'residents' && data && <tfoot><tr><th>Totals · all {data.count} matching residents</th><td /><td>{data.counts.completed}</td><td>{data.counts.shared}</td><td /><td /></tr></tfoot>}</table></div>{(loading || !data?.count) && !error && <EmptyState loading={loading} label="No matching records in this report." />}<Pagination page={data?.page || 1} pages={data?.pages || 1} count={data?.count || 0} onPage={setPage} /></section>
    {resident && <Modal title={`${resident.resident} · completed projects`} onClose={() => setResident(undefined)}><p className="dialog-copy">{prettyDate(scope.start)} – {prettyDate(scope.end)}</p>{detailError ? <p role="alert">{detailError}</p> : !details ? <EmptyState loading /> : details.length ? <ul className="resident-projects">{details.map(p => <li key={p.id}><strong>{p.title}</strong><p>Guide: {p.guide} · {p.material}</p><p>Completed {prettyDate(p.completed_at)} · {p.community_id ? 'Shared in Community' : 'Not shared in Community'}</p>{p.community_id && <button className="text-link" onClick={() => { setResident(undefined); setProject(p.community_id!) }}>View shared project</button>}</li>)}</ul> : <p>No completed projects in this period.</p>}</Modal>}
    {project && <ProjectModal id={project} onClose={() => setProject(undefined)} />}
  </>
}

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, Search } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { EmptyState, Modal, Pagination } from '../components/ManagementUI'
import { api, message, prettyDate } from '../lib/api'
import type { Page } from '../lib/api'
import CommunityEvents from './CommunityEvents'
import { materialLabel, weightedScore } from './communityUtils'
import './community.css'

export interface Criterion { name: string; description: string; weight: number }
export interface Recognition { id: number; title: string; creator: string; description: string; reward: string; recognition_date: string; status: string; event_name: string; image_url: string | null }
interface Assessment { rubric: Criterion[]; scores: (number | null)[]; reason: string; reward: string; evidence_reviewed: boolean; approved_at: string | null; weighted_score: number | null }
export interface EvidenceData {
  title: string; resident: string; barangay: string; image_url: string; description?: string
  materials?: (string | { name: string; quantity?: number })[]; guide_instructions?: string[]
  saved_steps?: { index: number; text: string }[]
  progress?: { id: number; step_index: number; image_url: string; submitted_at?: string }[]
}
export interface CommunityProject extends EvidenceData {
  id: number; material: string; guide: string; guide_id: string
  average_rating: number | null; rating_count: number; completed_at: string; published_at: string
  ratings?: { resident: string; score: number; updated_at: string }[]; verification_status?: string
  comments?: { resident: string; message: string; created_at: string }[]
  recognition_status: string; recognitions?: Recognition[]; assessment?: Assessment
}
export function Rating({ project }: { project: { average_rating: number | null; rating_count: number } }) {
  return <span className="project-rating">{project.rating_count ? `${project.average_rating?.toFixed(1)} (${project.rating_count} ratings)` : 'Unrated'}</span>
}
export function WorkflowBadge({ status }: { status: string }) {
  const tone = ['Recognized', 'Eligible', 'Open for entries', 'Voting open', 'Results published'].includes(status) ? 'green' : ['To review', 'In progress', 'Pending review', 'Correction requested'].includes(status) ? 'amber' : 'neutral'
  return <span className={`workflow-badge workflow-badge--${tone}`}>{status}</span>
}
export function ErrorNotice({ error, retry }: { error: string; retry?: () => void }) {
  return error ? <p className="notice notice--error" role="alert">{error}{retry && <button type="button" className="text-link" onClick={retry}>Retry</button>}</p> : null
}
export function Evidence({ data }: { data: EvidenceData }) {
  return <div className="project-detail">
    <img className="finished-photo" src={data.image_url} alt={`Finished product: ${data.title}`} />
    <p><strong>{data.resident}</strong> · {data.barangay || 'Barangay not recorded'}</p><p>{data.description || 'No project description recorded.'}</p>
    <section><h3>Materials used</h3>{data.materials?.length ? <ul>{data.materials.map((m, i) => <li key={i}>{typeof m === 'string' ? m : `${m.name}${m.quantity ? ` × ${m.quantity}` : ''}`}</li>)}</ul> : <p>No materials recorded.</p>}</section>
    <details><summary>View steps and progress photos</summary><section><h3>Resident procedure evidence</h3>
      {data.saved_steps?.length ? <ol>{data.saved_steps.map(step => <li key={step.index}>{step.text}</li>)}</ol> : <p>No saved steps recorded.</p>}
      {data.progress?.length ? <ol className="progress-photos">{data.progress.map(photo => <li key={photo.id}><strong>Step {photo.step_index + 1}</strong><img loading="lazy" src={photo.image_url} alt={`Resident progress at step ${photo.step_index + 1}`} />{photo.submitted_at && <span>Submitted {prettyDate(photo.submitted_at)}</span>}</li>)}</ol> : <p>No progress photos shared.</p>}
    </section><section><h3>System-provided guide</h3><p>These instructions do not verify that a resident performed a step.</p>{data.guide_instructions?.length ? <ol>{data.guide_instructions.map((step, i) => <li key={i}>{step}</li>)}</ol> : <p>No guide instructions recorded.</p>}</section></details>
  </div>
}
function CommunityFeedback({ project }: { project: CommunityProject }) {
  return <details className="community-feedback"><summary>Resident ratings and comments</summary>
    <section><h3>Resident ratings</h3>{project.ratings?.length ? <ul>{project.ratings.map((r, i) => <li key={i}>{r.resident}: {r.score}/5 · {prettyDate(r.updated_at)}</li>)}</ul> : <p>This project has no resident ratings yet.</p>}</section>
    <section><h3>Recent resident comments</h3>{project.comments?.length ? <ul>{project.comments.map((c, i) => <li key={i}><strong>{c.resident}</strong> · {prettyDate(c.created_at)}<p>{c.message}</p></li>)}</ul> : <p>This project has no comments yet.</p>}</section>
  </details>
}
export function ProjectModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [data, setData] = useState<CommunityProject>(), [error, setError] = useState(''), [revision, setRevision] = useState(0)
  useEffect(() => { let active = true; api<{ project: CommunityProject }>(`community/${id}/`).then(v => { if (active) { setData(v.project); setError('') } }).catch(e => { if (active) setError(message(e)) }); return () => { active = false } }, [id, revision])
  return <Modal title={data?.title || 'Community project'} onClose={onClose}><ErrorNotice error={error} retry={() => setRevision(v => v + 1)} />{!error && (!data ? <EmptyState loading /> : <><Evidence data={data} /><p>Community rating: <Rating project={data} /></p><CommunityFeedback project={data} /><Link className="primary-button" to={`/community?project=${id}`}>View project and recognition</Link></>)}</Modal>
}
export function ScoreInput({ label, value, onChange, disabled }: { label: string; value: number | null; onChange: (value: number | null) => void; disabled?: boolean }) {
  return <select aria-label={label} value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)} disabled={disabled}><option value="">Select score</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}</select>
}
export default function Community() {
  const [params] = useSearchParams()
  const events = params.get('section') === 'events'
  return <section className="community-management"><PageHeading title="Community" description="Resident projects and official CESD recognition." />
    <nav className="community-tabs" aria-label="Community sections"><Link className={!events ? 'primary-button' : 'secondary-button'} aria-current={!events ? 'page' : undefined} to="/community">Community Projects</Link><Link className={events ? 'primary-button' : 'secondary-button'} aria-current={events ? 'page' : undefined} to="/community?section=events">Events</Link></nav>
    {events ? <CommunityEvents /> : params.has('project') ? <ProjectView key={`${params.get('project')}:${params.get('assess')}`} id={Number(params.get('project'))} assess={params.has('assess')} /> : <CommunityProjects />}
  </section>
}

function ProjectView({ id, assess }: { id: number; assess: boolean }) {
  const [data, setData] = useState<CommunityProject>(), [assessment, setAssessment] = useState<Assessment>()
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0)
  useEffect(() => { let active = true; api<{ project: CommunityProject }>(`community/${id}/`).then(v => { if (active) { setData(v.project); setAssessment(v.project.assessment); setError('') } }).catch(e => { if (active) setError(message(e)) }); return () => { active = false } }, [id, revision])
  async function save(action: 'save' | 'approve') {
    setBusy(true); setError(''); setNotice('')
    try { const result = await api<{ assessment: Assessment }>(`community/${id}/assessment/`, { method: 'POST', body: JSON.stringify({ ...assessment, action }) }); setAssessment(result.assessment); setNotice(action === 'approve' ? 'Recognition approved. This project is now Recognized.' : 'Assessment saved in progress.'); setRevision(v => v + 1) }
    catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  return <><Link className="community-back" to="/community"><ArrowLeft size={16} />Community Projects</Link><ErrorNotice error={error} retry={() => setRevision(v => v + 1)} />
    {!data || !assessment ? !error && <EmptyState loading /> : <>
      <div className="section-toolbar"><h2>{assess ? 'Assess for recognition' : data.title}</h2><WorkflowBadge status={assessment.approved_at ? 'Recognized' : data.recognition_status} /></div>
      {notice && <p className="notice" role="status">{notice}</p>}
      <div className="community-columns project-assessment"><section className="panel community-panel"><h3>Project evidence</h3><Evidence data={data} /><p className="evidence-rating">Community rating: <Rating project={data} /></p><p className="muted">Completed {prettyDate(data.completed_at)} · {data.verification_status?.replaceAll('_', ' ')}</p><CommunityFeedback project={data} /></section>
        <section className="panel community-panel">{assess ? <><h3>CESD assessment</h3><fieldset className="assessment-fields" disabled={busy || !!assessment.approved_at}>
          <label className="check-label"><input type="checkbox" checked={assessment.evidence_reviewed} onChange={e => setAssessment({ ...assessment, evidence_reviewed: e.target.checked })} />Evidence reviewed</label>
          <div className="table-scroll"><table className="management-table score-table"><thead><tr><th>Criterion</th><th>Score (1–5)</th></tr></thead><tbody>{assessment.rubric.map((row, i) => <tr key={i}><th title={row.description}>{row.name} · {row.weight}%</th><td><ScoreInput label={`${row.name} score`} value={assessment.scores[i]} onChange={score => setAssessment({ ...assessment, scores: assessment.scores.map((s, index) => index === i ? score : s) })} /></td></tr>)}<tr className="weighted-row"><th>Weighted score</th><td>{weightedScore(assessment.scores, assessment.rubric)?.toFixed(0) ?? '—'} / 100</td></tr></tbody></table></div>
          <label>Reason for recognition<textarea rows={3} value={assessment.reason} onChange={e => setAssessment({ ...assessment, reason: e.target.value })} /></label><label>Reward (optional)<input maxLength={250} value={assessment.reward} onChange={e => setAssessment({ ...assessment, reward: e.target.value })} placeholder="Enter a reward, if any" /></label>
          <div className="form-actions"><button className="secondary-button" onClick={() => void save('save')}>Save assessment</button><button className="primary-button" onClick={() => void save('approve')}>Approve recognition</button></div>
        </fieldset>{assessment.approved_at && <p className="notice">Approved {prettyDate(assessment.approved_at)}</p>}</> : <><h3>Community recognition</h3><p><WorkflowBadge status={data.recognition_status} /></p><p>Community rating: <Rating project={data} /></p><Link className="primary-button" to={`/community?project=${id}&assess=1`}>{assessment.approved_at ? 'View assessment' : 'Assess for recognition'}</Link></>}
          {!!data.recognitions?.length && <section className="recognition-history"><h3>Recognition records</h3>{data.recognitions.map(r => <article key={r.id}><strong>{r.event_name}</strong><p>{r.description}</p><p>{prettyDate(r.recognition_date)} · {r.status}</p>{r.reward && <p>Reward: {r.reward}</p>}{r.image_url && <a className="text-link" href={r.image_url} target="_blank" rel="noreferrer">View recognition evidence</a>}</article>)}</section>}
        </section>
      </div>
    </>}
  </>
}

function CommunityProjects() {
  const [filters, setFilters] = useState({ search: '', material: '', barangay: '', recognition: '', sort: 'recent' })
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0)
  const [data, setData] = useState<Page<CommunityProject> & { materials: string[]; barangays: string[] }>()
  const [loading, setLoading] = useState(true), [error, setError] = useState('')
  useEffect(() => { let active = true; const timer = setTimeout(() => { setLoading(true); void api<NonNullable<typeof data>>(`community/?${new URLSearchParams({ ...filters, page: String(page) })}`).then(v => { if (active) { setData(v); setError('') } }).catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) }); }, 200); return () => { active = false; clearTimeout(timer) } }, [filters, page, revision])
  function filter(key: keyof typeof filters, value: string) { setFilters(v => ({ ...v, [key]: value })); setPage(1) }
  return <><div className="filter-bar community-filters"><label className="search-field"><Search size={18} /><input aria-label="Search projects or residents" placeholder="Search projects or residents" value={filters.search} onChange={e => filter('search', e.target.value)} /></label><select aria-label="Material" value={filters.material} onChange={e => filter('material', e.target.value)}><option value="">All materials</option>{data?.materials.map(v => <option key={v} value={v}>{materialLabel(v)}</option>)}</select><select aria-label="Barangay" value={filters.barangay} onChange={e => filter('barangay', e.target.value)}><option value="">All barangays</option>{data?.barangays.map(v => <option key={v}>{v}</option>)}</select><select aria-label="Recognition status" value={filters.recognition} onChange={e => filter('recognition', e.target.value)}><option value="">All recognition statuses</option>{['To review', 'In progress', 'Recognized'].map(v => <option key={v}>{v}</option>)}</select><select aria-label="Sort by" value={filters.sort} onChange={e => filter('sort', e.target.value)}><option value="recent">Most recent</option><option value="oldest">Oldest first</option><option value="rating">Highest rated</option></select></div>
    <ErrorNotice error={error} retry={() => setRevision(v => v + 1)} /><p className="community-count">{data?.count ?? '…'} shared projects</p>
    <div className="panel table-panel" aria-busy={loading}><div className="table-scroll"><table className="management-table community-projects-table"><thead><tr><th>Project</th><th>Resident</th><th>Barangay</th><th>Material</th><th>Community rating</th><th>Recognition</th><th>Action</th></tr></thead><tbody>{!loading && !error && data?.results.map(p => <tr key={p.id}><td><div className="community-project-title"><img src={p.image_url} alt={`Finished product: ${p.title}`} loading="lazy" /><strong>{p.title}</strong></div></td><td>{p.resident}</td><td>{p.barangay || 'Not recorded'}</td><td>{materialLabel(p.material)}</td><td><Rating project={p} /></td><td><WorkflowBadge status={p.recognition_status} /></td><td><Link className="text-link" to={`/community?project=${p.id}`}>View project</Link></td></tr>)}</tbody></table></div>
      {(loading || !data?.count) && !error && <EmptyState loading={loading} label="No shared completed projects match these filters." />}<Pagination page={data?.page || 1} pages={data?.pages || 1} count={data?.count || 0} onPage={setPage} />
    </div>
  </>
}

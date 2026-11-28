import { useEffect, useState } from 'react'
import { Search, Star } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { EmptyState, Modal, Pagination } from '../components/ManagementUI'
import { api, message, prettyDate } from '../lib/api'
import type { Page } from '../lib/api'
import CivicRecords from './CivicRecords'

export interface CommunityProject {
  id: number; title: string; resident: string; barangay: string; material: string; guide: string; guide_id: string
  image_url: string; average_rating: number | null; rating_count: number; completed_at: string; published_at: string
  description?: string; materials?: (string | { name: string; quantity?: number })[]; guide_instructions?: string[]
  progress?: { id: number; step_index: number; image_url: string; submitted_at: string }[]
  ratings?: { resident: string; score: number; updated_at: string }[]; verification_status?: string
  comments?: { resident: string; message: string; created_at: string }[]
}
export function Rating({ project }: { project: CommunityProject }) {
  return <span className="project-rating"><Star size={17} fill="#ffb400" color="#ffb400" />{project.rating_count ? <><strong>{project.average_rating?.toFixed(1)}</strong> ({project.rating_count} ratings)</> : 'No ratings yet'}</span>
}
export function ProjectModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [data, setData] = useState<CommunityProject>(), [error, setError] = useState(''), [revision, setRevision] = useState(0)
  useEffect(() => { let active = true; api<{ project: CommunityProject }>(`community/${id}/`).then(v => { if (active) { setData(v.project); setError('') } }).catch(e => { if (active) setError(message(e)) }); return () => { active = false } }, [id, revision])
  return <Modal title={data?.title || 'Community project'} onClose={onClose}>{error ? <p className="notice notice--error" role="alert">{error}<button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p> : !data ? <EmptyState loading /> : <div className="project-detail">
    <img className="finished-photo" src={data.image_url} alt={`Finished product: ${data.title}`} /><p><strong>{data.resident}</strong> · {data.barangay || 'Barangay not recorded'}</p><p>{data.description || 'No project description recorded.'}</p><Rating project={data} /><p>Completed {prettyDate(data.completed_at)} · {data.verification_status?.replaceAll('_', ' ')}</p>
    <section><h3>Materials used</h3>{data.materials?.length ? <ul>{data.materials.map((m, i) => <li key={i}>{typeof m === 'string' ? m : `${m.name}${m.quantity ? ` × ${m.quantity}` : ''}`}</li>)}</ul> : <p>No materials recorded.</p>}</section>
    <section><h3>Resident procedure evidence</h3><p>Shared progress photos are shown in step order. Guide instructions below are system guidance.</p>{data.progress?.length ? <ol className="progress-photos">{data.progress.map(photo => <li key={photo.id}><strong>Step {photo.step_index + 1}</strong><img loading="lazy" src={photo.image_url} alt={`Resident progress at step ${photo.step_index + 1}`} /><span>Submitted {prettyDate(photo.submitted_at)}</span></li>)}</ol> : <p>No progress photos or resident procedure information shared.</p>}</section>
    <section><h3>System-provided guide: {data.guide || 'Not recorded'}</h3><p>These instructions do not verify that a resident performed a step.</p>{data.guide_instructions?.length ? <ol>{data.guide_instructions.map((step, i) => <li key={i}>{step}</li>)}</ol> : <p>No guide instructions recorded.</p>}</section>
    <section><h3>Resident ratings</h3>{data.ratings?.length ? <ul>{data.ratings.map((r, i) => <li key={i}>{r.resident}: {r.score}/5 · {prettyDate(r.updated_at)}</li>)}</ul> : <p>This project has no resident ratings yet.</p>}</section>
    <section><h3>Recent resident comments</h3>{data.comments?.length ? <ul>{data.comments.map((comment, index) => <li key={index}><strong>{comment.resident}</strong> · {prettyDate(comment.created_at)}<p>{comment.message}</p></li>)}</ul> : <p>This project has no comments yet.</p>}</section>
  </div>}</Modal>
}
export default function Community() {
  const [rewarded, setRewarded] = useState(false)
  return <><PageHeading title="Community" description="Resident projects and official CESD recognition." />
    <div className="management-toolbar"><div className="toolbar-actions" aria-label="Community sections">
      <button className={rewarded ? 'secondary-button' : 'primary-button'} aria-pressed={!rewarded} onClick={() => setRewarded(false)}>Community Projects</button>
      <button className={rewarded ? 'primary-button' : 'secondary-button'} aria-pressed={rewarded} onClick={() => setRewarded(true)}>Rewarded Projects</button>
    </div></div>
    {rewarded ? <CivicRecords kind="recognitions" /> : <CommunityProjects />}
  </>
}

function CommunityProjects() {
  const [filters, setFilters] = useState({ search: '', material: '', barangay: '', sort: 'recent' })
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0), [selected, setSelected] = useState<number>()
  const [data, setData] = useState<Page<CommunityProject> & { materials: string[]; barangays: string[] }>()
  const [loading, setLoading] = useState(true), [error, setError] = useState('')
  useEffect(() => { let active = true; setLoading(true); const timer = setTimeout(() => api<typeof data>(`community/?${new URLSearchParams({ ...filters, page: String(page) })}`).then(v => { if (active) { setData(v); setError('') } }).catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) }), 200); return () => { active = false; clearTimeout(timer) } }, [filters, page, revision])
  function filter(key: keyof typeof filters, value: string) { setFilters(v => ({ ...v, [key]: value })); setPage(1) }
  return <><div className="filter-bar"><label className="search-field"><Search size={20} /><input aria-label="Search projects or residents" placeholder="Search projects or residents…" value={filters.search} onChange={e => filter('search', e.target.value)} /></label><label className="filter-label">Material<select value={filters.material} onChange={e => filter('material', e.target.value)}><option value="">All materials</option>{data?.materials.map(v => <option key={v}>{v}</option>)}</select></label><label className="filter-label">Barangay<select value={filters.barangay} onChange={e => filter('barangay', e.target.value)}><option value="">All barangays</option>{data?.barangays.map(v => <option key={v}>{v}</option>)}</select></label><label className="filter-label">Sort by<select value={filters.sort} onChange={e => filter('sort', e.target.value)}><option value="recent">Most recent</option><option value="oldest">Oldest first</option><option value="rating">Highest rated</option></select></label></div>
    {error && <p role="alert" className="notice notice--error">{error}<button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p>}
    <div className="section-toolbar"><h2>Completed projects <small>{data?.count ?? '…'} projects</small></h2><p className="muted">Select a project to view its procedures and progress photos.</p></div>
    <div className="project-grid" aria-busy={loading}>{!loading && !error && data?.results.map(project => <article className="project-card" key={project.id}><button className="project-photo-button" onClick={() => setSelected(project.id)} aria-label={`View ${project.title}`}><img loading="lazy" src={project.image_url} alt={`Finished product: ${project.title}`} /><span className="category-badge">{project.material}</span></button><div className="project-card-copy"><h3>{project.title}</h3><p><strong>{project.resident}</strong> · {project.barangay || 'Barangay not recorded'}</p><p>Based on: {project.guide || 'Guide not recorded'}</p><div className="project-card-footer"><Rating project={project} /><button className="text-link" onClick={() => setSelected(project.id)}>View project</button></div></div></article>)}</div>
    {(loading || !data?.count) && !error && <EmptyState loading={loading} label="No shared completed projects match these filters." />}<Pagination page={data?.page || 1} pages={data?.pages || 1} count={data?.count || 0} onPage={setPage} />{selected && <ProjectModal id={selected} onClose={() => setSelected(undefined)} />}
  </>
}

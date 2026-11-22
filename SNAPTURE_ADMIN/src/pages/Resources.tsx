import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { FileImage, FileText, Plus, Search } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { Badge, EmptyState, Pagination } from '../components/ManagementUI'
import { RecordPreview } from './ContentManager'
import ResourceEditor from './ResourceEditor'
import { DeleteRecord, RecordActions } from '../components/RecordActions'
import { api, message, prettyDate } from '../lib/api'
import type { Page, SavedRecord } from '../lib/api'

const tabs = [['', 'All Resources', 'all'], ['policies', 'Policies & Ordinances', 'policies'], ['materials', 'Learning Materials', 'materials']]
export default function Resources({ legacy }: { legacy?: 'policies' | 'materials' }) {
  const [params, setParams] = useSearchParams()
  const [group, setGroup] = useState(params.get('group') === 'guidelines' ? 'policies' : params.get('group') || legacy || '')
  const [search, setSearch] = useState(''), [format, setFormat] = useState(''), [status, setStatus] = useState(params.get('status') || '')
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0)
  const [data, setData] = useState<Page<SavedRecord> & { counts: Record<string, number> }>()
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [deleting, setDeleting] = useState<SavedRecord>()
  const [editor, setEditor] = useState<{ type: 'policies' | 'materials'; row: SavedRecord | null }>()
  const [preview, setPreview] = useState<SavedRecord>()
  useEffect(() => {
    let active = true
    setLoading(true)
    const timer = setTimeout(() => api<typeof data>(`resources/?${new URLSearchParams({ group, search, format, status, page: String(page) })}`).then(value => { if (active) { setData(value); setError('') } }).catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) }), 200)
    return () => { active = false; clearTimeout(timer) }
  }, [group, search, format, status, page, revision])
  useEffect(() => {
    const id = params.get('edit'), type = params.get('type') || legacy
    if (!id || !['policies', 'materials'].includes(type || '')) return
    let active = true
    api<{ record: SavedRecord }>(`${type}/${encodeURIComponent(id)}/`).then(({ record }) => { if (active) setEditor({ type: type as 'policies' | 'materials', row: record }) }).catch(e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [params, legacy])
  function close() { setEditor(undefined); const next = new URLSearchParams(params); next.delete('edit'); setParams(next, { replace: true }) }
  return <div className="resources-management"><PageHeading title="Resources" description="Manage policies, ordinances, and learning materials in one place." />
    <div className="management-toolbar"><div className="category-tabs" aria-label="Resource categories">{tabs.map(([value, label, count]) => <button key={value} className={group === value ? 'selected' : ''} aria-pressed={group === value} onClick={() => { setGroup(value); setPage(1) }}>{label}<span>{data ? data.counts[count] || 0 : '…'}</span></button>)}</div><button className="primary-button" onClick={() => setEditor({ type: 'policies', row: null })}><Plus size={18} />Add Resource</button></div>
    <div className="filter-bar"><label className="search-field"><Search size={20} /><input aria-label="Search resources" placeholder="Search resources…" value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} /></label><label className="filter-label">Format<select aria-label="Format" value={format} onChange={e => { setFormat(e.target.value); setPage(1) }}><option value="">All formats</option>{['PDF', 'DOCX', 'JPG', 'PNG'].map(v => <option key={v}>{v}</option>)}</select></label><label className="filter-label">Status<select aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}><option value="">All statuses</option><option>Published</option><option>Draft</option></select></label></div>
    {error && <p className="notice notice--error" role="alert">{error}<button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p>}{notice && <p className="notice" role="status">{notice}</p>}
    <section className="panel table-panel" aria-label="Resources" aria-busy={loading}><div className="table-scroll"><table className="management-table"><thead><tr>{['Resource', 'Category', 'Format', 'Last Updated', 'Status', 'Actions'].map(v => <th key={v}>{v}</th>)}</tr></thead><tbody>{!loading && !error && data?.results.map(row => {
      const Icon = ['PNG', 'JPG', 'WEBP'].includes(row.format || '') ? FileImage : FileText
      return <tr key={`${row.type}-${row.id}`}><td><div className="record-title"><span className={`small-tile small-tile--${row.format === 'PDF' ? 'red' : row.format === 'DOCX' ? 'blue' : 'green'}`}>{['PNG', 'JPG', 'WEBP'].includes(row.format || '') && row.file_url ? <img className="resource-thumbnail" src={row.file_url} alt="" /> : <span className="resource-file-icon"><Icon size={32} />{['PDF', 'DOCX'].includes(row.format || '') && <b><span>{row.format}</span></b>}</span>}</span><div><strong>{row.title}</strong><small>{row.description}</small></div></div></td><td><span className="resource-category">{row.type === 'materials' ? 'Learning Material' : row.category}{row.type === 'policies' && !['Policy', 'Ordinance'].includes(row.category || '') && ' (legacy)'}</span></td><td><span className="format-badge">{row.format}</span>{row.legacy_file && <small>Legacy file</small>}</td><td>{prettyDate(row.updated_at)}<small>by {row.updated_by}</small></td><td><Badge status={row.status} /></td><td><RecordActions label={row.title || 'Resource'} onView={() => setPreview(row)} onEdit={() => setEditor({ type: row.type as 'policies' | 'materials', row })} onDelete={() => setDeleting(row)} /></td></tr>
    })}</tbody></table></div>{(loading || !data?.results.length) && !error && <EmptyState loading={loading} />}<Pagination page={data?.page || 1} pages={data?.pages || 1} count={data?.count || 0} onPage={setPage} /></section>
    {editor && <ResourceEditor key={`${editor.type}-${editor.row?.id || 'new'}`} resource={editor.type} record={editor.row} onClose={close} onSaved={() => { close(); setNotice('Resource saved successfully.'); setRevision(v => v + 1) }} />}
    {deleting && <DeleteRecord record={deleting} resource={deleting.type as 'policies' | 'materials'} onClose={() => setDeleting(undefined)} onDeleted={() => { setDeleting(undefined); setNotice('Resource deleted successfully.'); setRevision(v => v + 1) }} />}
    {preview && <RecordPreview resource={preview.type!} record={preview} onClose={() => setPreview(undefined)} />}
  </div>
}

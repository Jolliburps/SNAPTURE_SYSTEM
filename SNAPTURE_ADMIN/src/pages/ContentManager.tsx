import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CalendarDays, FileText, Megaphone, Plus, Search, Truck } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { Badge, EmptyState, Modal, Pagination } from '../components/ManagementUI'
import { DeleteRecord, RecordActions, recordLabel } from '../components/RecordActions'
import { api, localDate, message, prettyDate, prettyTimestamp, timeLabel } from '../lib/api'
import type { Metadata, Page, Resource, SavedRecord } from '../lib/api'

type EntryType = 'announcements' | 'schedules'
const emptyPage: Page<SavedRecord> = { results: [], count: 0, pages: 1, page: 1 }
export function RecordPreview({ record, resource, onClose }: { record: SavedRecord; resource: Resource; onClose: () => void }) {
  const image = ['PNG', 'JPG', 'JPEG', 'WEBP'].includes(record.format || '')
  return <Modal title={resource === 'schedules' ? 'General Collection' : record.title || 'Record details'} onClose={onClose}><div className="record-preview"><Badge status={record.status} />
    {resource === 'schedules' ? <dl className="detail-grid"><div><dt>Collection</dt><dd>General Collection</dd></div><div><dt>Barangay</dt><dd>{record.barangay}</dd></div><div><dt>Collection Date</dt><dd>{prettyDate(record.collection_date, true)}</dd></div><div><dt>Time</dt><dd>{timeLabel(record.start_time)} – {timeLabel(record.end_time)}</dd></div><div><dt>Notes</dt><dd>{record.notes || 'No additional notes.'}</dd></div></dl> : <>
      <dl className="detail-grid"><div><dt>{resource === 'announcements' ? 'Audience' : 'Category'}</dt><dd>{resource === 'announcements' ? 'All residents' : resource === 'materials' ? 'Learning Material' : record.category}</dd></div><div><dt>{resource === 'announcements' ? 'Publish Date' : resource === 'policies' ? 'Effective Date' : 'Format'}</dt><dd>{resource === 'announcements' ? prettyDate(record.published_at || undefined) : resource === 'policies' ? prettyDate(record.effective_date) : record.format}</dd></div></dl>
      <p className="preserve-lines">{record.description || 'No description provided.'}</p>{record.content && <div className="policy-content preserve-lines">{record.content}</div>}
      {record.file_url && <div className="attachment-preview">{image ? <img src={record.file_url} alt={record.title} /> : record.format === 'PDF' ? <iframe src={record.file_url} title={`${record.title} PDF preview`} /> : <div className="file-preview-fallback"><FileText size={40} /><strong>{record.format} file</strong><p>{record.legacy_file ? 'This legacy file is preserved and can be opened using the link below.' : 'Download this document to view it in your document reader.'}</p></div>}<a className="secondary-button" href={record.file_url} target="_blank" rel="noreferrer">{record.format === 'DOCX' ? 'Download document' : 'Open attachment in a new tab'}</a></div>}
      {resource !== 'announcements' && !record.file_url && <p className="muted">This older resource has no attached file. Its recorded content is shown above.</p>}
    </>}
    <div className="record-attribution">Updated {prettyTimestamp(record.updated_at)} by {record.updated_by}<br />Created {prettyTimestamp(record.created_at)} · Bacoor local time</div></div></Modal>
}

function EntryEditor({ resource, record, metadata, onClose, onSaved }: { resource: EntryType; record: SavedRecord | null; metadata: Metadata; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [date, setDate] = useState(record?.collection_date || localDate())
  const singular = resource === 'schedules' ? 'Schedule' : 'Announcement'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true)
    try { await api(`${resource}/${record ? `${record.id}/` : ''}`, { method: 'POST', body: new FormData(event.currentTarget) }); onSaved() }
    catch (e) { setError(message(e)); setBusy(false) }
  }
  return <Modal title={`${record ? 'Edit' : 'Add'} ${singular}`} onClose={() => { if (!busy) onClose() }}><form className="record-form" onSubmit={submit}><fieldset disabled={busy}>
    {resource === 'schedules' ? <><p className="dialog-copy">Set a General Collection date, time, and barangay.</p><label>Barangay<select aria-label="Barangay" name="barangay" defaultValue={record?.barangay || ''} required><option value="" disabled>Select barangay</option>{metadata.barangays.map(v => <option key={v}>{v}</option>)}</select></label><label>Collection Date<input aria-label="Collection Date" aria-describedby="collection-date-help" name="collection_date" type="date" value={date} onChange={e => setDate(e.target.value)} required /><small id="collection-date-help">{date ? prettyDate(date, true) : 'Choose a collection date'}</small></label><div className="form-grid"><label>Start Time<input name="start_time" type="time" defaultValue={record?.start_time || '08:00'} required /></label><label>End Time<input name="end_time" type="time" defaultValue={record?.end_time || '12:00'} required /></label></div><label>Notes (optional)<textarea name="notes" defaultValue={record?.notes} rows={3} maxLength={10000} /></label></> : <><label>Title<input name="title" defaultValue={record?.title} maxLength={160} required /></label><label>Category<input name="category" defaultValue={record?.category || 'Announcement'} maxLength={120} required /></label><label>Description<textarea name="description" defaultValue={record?.description} maxLength={10000} rows={4} required /></label><p className="muted">Audience: All residents. Published announcements appear in resident Home updates.</p></>}
    <label>Status<select aria-label="Status" name="status" defaultValue={record?.status || (resource === 'schedules' ? 'Scheduled' : 'Draft')}>{(resource === 'schedules' ? ['Scheduled', 'Completed', 'Cancelled'] : ['Draft', 'Published']).map(v => <option key={v}>{v}</option>)}</select></label>{error && <p className="notice notice--error" role="alert">{error}</p>}<div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">{busy ? 'Saving…' : `Save ${singular}`}</button></div>
  </fieldset></form></Modal>
}

export default function ContentManager({ resource }: { resource: EntryType }) {
  const [params, setParams] = useSearchParams(), editId = params.get('edit')
  const [metadata, setMetadata] = useState<Metadata>({ barangays: [], categories: { policies: [], materials: [], announcements: [] } })
  const [data, setData] = useState(emptyPage), [totals, setTotals] = useState<{ announcements: number; schedules: number }>()
  const [filters, setFilters] = useState({ search: '', status: params.get('status') || '', barangay: '', month: resource === 'schedules' ? params.get('month') || localDate().slice(0, 7) : '' })
  const [search, setSearch] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<{ resource: EntryType; record: SavedRecord | null }>(), [chooser, setChooser] = useState(false)
  const [preview, setPreview] = useState<SavedRecord>(), [deleting, setDeleting] = useState<SavedRecord>()
  useEffect(() => { const timer = setTimeout(() => { setFilters(v => ({ ...v, search })); setPage(1) }, 250); return () => clearTimeout(timer) }, [search])
  useEffect(() => {
    let active = true; setLoading(true)
    const query = new URLSearchParams({ ...filters, page: String(page) })
    Promise.all([api<Page<SavedRecord>>(`${resource}/?${query}`), api<Metadata>('metadata/'), api<Page<SavedRecord>>('announcements/'), api<Page<SavedRecord>>('schedules/')])
      .then(([rows, meta, a, s]) => { if (active) { setData(rows); setMetadata(meta); setTotals({ announcements: a.count, schedules: s.count }); setError('') } })
      .catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [resource, filters, page, revision])
  useEffect(() => { if (!editId) return; let active = true; api<{ record: SavedRecord }>(`${resource}/${encodeURIComponent(editId)}/`).then(v => { if (active) setEditor({ resource, record: v.record }) }).catch(e => { if (active) setError(message(e)) }); return () => { active = false } }, [editId, resource])
  function closeEditor() { setEditor(undefined); if (editId) { const next = new URLSearchParams(params); next.delete('edit'); setParams(next, { replace: true }) } }
  function filter(name: keyof typeof filters, value: string) { setFilters(v => ({ ...v, [name]: value })); setPage(1) }
  const schedules = resource === 'schedules'
  return <div className="entry-management"><PageHeading title="Announcements & Schedules" description="Manage community announcements and collection schedules." />
    <div className="management-toolbar"><nav className="category-tabs" aria-label="Announcement and schedule views"><Link className={!schedules ? 'selected' : ''} to="/announcements" aria-current={!schedules ? 'page' : undefined}>Announcements <span>{totals?.announcements ?? '…'}</span></Link><Link className={schedules ? 'selected' : ''} to="/schedules" aria-current={schedules ? 'page' : undefined}>Collection Schedules <span>{totals?.schedules ?? '…'}</span></Link></nav><button className="primary-button add-entry-button" disabled={loading && !totals} onClick={() => setChooser(true)}><Plus size={20} />Add</button></div>
    <div className="filter-bar"><label className="search-field"><Search size={19} /><input aria-label={schedules ? 'Search schedules' : 'Search announcements'} placeholder={schedules ? 'Search schedules' : 'Search announcements'} value={search} onChange={e => setSearch(e.target.value)} /></label>{schedules && <><label className="filter-label">Barangay<select aria-label="Filter by barangay" value={filters.barangay} onChange={e => filter('barangay', e.target.value)}><option value="">All barangays</option>{metadata.barangays.map(v => <option key={v}>{v}</option>)}</select></label><label className="filter-label">Collection Month<input aria-label="Collection Month" type="month" value={filters.month} onChange={e => filter('month', e.target.value)} /></label></>}
      <label className="filter-label">Status<select aria-label="Filter by status" value={filters.status} onChange={e => filter('status', e.target.value)}><option value="">All statuses</option>{(schedules ? ['Scheduled', 'Completed', 'Cancelled'] : ['Draft', 'Published']).map(v => <option key={v}>{v}</option>)}</select></label>{!schedules && <label className="filter-label">Published month<input aria-label="Published month" type="month" value={filters.month} onChange={e => filter('month', e.target.value)} /></label>}
    </div>{error && <p className="notice notice--error" role="alert">{error}<button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p>}{notice && <p className="notice" role="status">{notice}</p>}
    <section className="panel table-panel" aria-label={schedules ? 'Collection Schedules' : 'Announcements'} aria-busy={loading}><div className="table-scroll"><table className="management-table"><thead><tr>{(schedules ? ['Collection', 'Barangay', 'Collection Date', 'Time', 'Last Updated', 'Status', 'Actions'] : ['Announcement', 'Audience', 'Publish Date', 'Last Updated', 'Status', 'Actions']).map(v => <th key={v}>{v}</th>)}</tr></thead><tbody>{!loading && !error && data.results.map(row => <tr key={row.id}>
      {schedules ? <><td><div className="record-title"><span className="small-tile small-tile--green"><Truck size={25} /></span><strong>General Collection</strong></div></td><td>{row.barangay}</td><td>{prettyDate(row.collection_date)}<small>{row.day}</small></td><td className="time-cell">{timeLabel(row.start_time)} – {timeLabel(row.end_time)}</td></> : <><td><div className="record-title"><span className="small-tile small-tile--green"><Megaphone size={25} /></span><div><strong>{row.title}</strong><small>{row.description}</small></div></div></td><td>All residents</td><td>{prettyDate(row.published_at || undefined)}</td></>}
      <td>{prettyDate(row.updated_at)}<small>by {row.updated_by}</small></td><td><Badge status={row.status} /></td><td><RecordActions label={recordLabel(row, resource)} onView={() => setPreview(row)} onEdit={() => setEditor({ resource, record: row })} onDelete={() => setDeleting(row)} /></td></tr>)}</tbody></table></div>{(loading || !data.results.length) && !error && <EmptyState loading={loading} />}<Pagination page={data.page} pages={data.pages} count={data.count} onPage={setPage} /></section>
    {chooser && <Modal title="What would you like to add?" onClose={() => setChooser(false)}><p className="dialog-copy">Choose the type of entry you want to create.</p><div className="entry-choices"><button className="entry-choice" onClick={() => { setChooser(false); setEditor({ resource: 'announcements', record: null }) }}><span className="small-tile small-tile--green"><Megaphone size={30} /></span><span><strong>Add Announcement</strong><small>Publish news, reminders, and community updates.</small></span></button><button className="entry-choice" onClick={() => { setChooser(false); setEditor({ resource: 'schedules', record: null }) }}><span className="small-tile small-tile--green"><CalendarDays size={30} /></span><span><strong>Add Schedule</strong><small>Set a general collection date, time, and barangay.</small></span></button></div><div className="form-actions"><button className="secondary-button" onClick={() => setChooser(false)}>Cancel</button></div></Modal>}
    {editor && <EntryEditor key={`${editor.resource}-${editor.record?.id || 'new'}`} resource={editor.resource} record={editor.record} metadata={metadata} onClose={closeEditor} onSaved={() => { closeEditor(); setNotice('Record saved successfully.'); setRevision(v => v + 1) }} />}
    {preview && <RecordPreview record={preview} resource={resource} onClose={() => setPreview(undefined)} />}
    {deleting && <DeleteRecord record={deleting} resource={resource} onClose={() => setDeleting(undefined)} onDeleted={() => { setDeleting(undefined); setNotice('Record deleted successfully.'); setRevision(v => v + 1) }} />}
  </div>
}

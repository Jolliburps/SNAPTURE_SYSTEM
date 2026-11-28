import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { FileText, Megaphone, Plus, Search } from 'lucide-react'
import { PageHeading } from '../components/ui'
import { Badge, EmptyState, Modal, Pagination } from '../components/ManagementUI'
import { DeleteRecord, RecordActions } from '../components/RecordActions'
import { DraftNote, useFormDraft } from '../components/FormDraft'
import { api, message, prettyDate, prettyTimestamp } from '../lib/api'
import type { Page, Resource, SavedRecord } from '../lib/api'
import CivicRecords from './CivicRecords'

const emptyPage: Page<SavedRecord> = { results: [], count: 0, pages: 1, page: 1 }
export function RecordPreview({ record, resource, onClose }: { record: SavedRecord; resource: Resource; onClose: () => void }) {
  const image = ['PNG', 'JPG', 'JPEG', 'WEBP'].includes(record.format || '')
  return <Modal title={record.title || 'Record details'} onClose={onClose}><div className="record-preview"><Badge status={record.status} />
      <dl className="detail-grid"><div><dt>{resource === 'announcements' ? 'Audience' : 'Category'}</dt><dd>{resource === 'announcements' ? 'All residents' : resource === 'materials' ? 'Learning Material' : record.category}</dd></div><div><dt>{resource === 'announcements' ? 'Publish Date' : resource === 'policies' ? 'Effective Date' : 'Format'}</dt><dd>{resource === 'announcements' ? prettyDate(record.published_at || undefined) : resource === 'policies' ? prettyDate(record.effective_date) : record.format}</dd></div></dl>
      <p className="preserve-lines">{record.description || 'No description provided.'}</p>{record.content && <div className="policy-content preserve-lines">{record.content}</div>}
      {record.file_url && <div className="attachment-preview">{image ? <img src={record.file_url} alt={record.title} /> : record.format === 'PDF' ? <iframe src={record.file_url} title={`${record.title} PDF preview`} /> : <div className="file-preview-fallback"><FileText size={40} /><strong>{record.format} file</strong><p>{record.legacy_file ? 'This legacy file is preserved and can be opened using the link below.' : 'Download this document to view it in your document reader.'}</p></div>}<a className="secondary-button" href={record.file_url} target="_blank" rel="noreferrer">{record.format === 'DOCX' ? 'Download document' : 'Open attachment in a new tab'}</a></div>}
      {resource !== 'announcements' && !record.file_url && <p className="muted">This older resource has no attached file. Its recorded content is shown above.</p>}
    <div className="record-attribution">Updated {prettyTimestamp(record.updated_at)} by {record.updated_by}<br />Created {prettyTimestamp(record.created_at)} · Bacoor local time</div></div></Modal>
}

const resource = 'announcements'
const statuses = ['Draft', 'Published']
const columns = ['Announcement', 'Audience', 'Publish Date', 'Last Updated', 'Status', 'Actions']

function EntryEditor({ record, onClose, onSaved }: { record: SavedRecord | null; onClose: () => void; onSaved: (record: SavedRecord) => void }) {
  const draft = useFormDraft(`announcement:${record?.id ?? 'new'}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState(draft.fields.status ?? record?.status ?? 'Draft')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.fileReady) return
    const body = new FormData(event.currentTarget)
    if (draft.attachment) {
      body.set('attachment', draft.attachment)
      body.delete('attachment-clear')
    }
    setError('')
    setBusy(true)
    try {
      const result = await api<{ record: SavedRecord }>(`announcements/${record ? `${record.id}/` : ''}`, { method: 'POST', body })
      draft.clear()
      onSaved(result.record)
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return <Modal title={record ? 'Edit Announcement' : 'Add Announcement'} onClose={() => { if (!busy) onClose() }}>
    <form className="record-form" onSubmit={submit} onChange={draft.save}><fieldset disabled={busy}>
      <label>Title<input name="title" defaultValue={draft.fields.title ?? record?.title} maxLength={160} required /></label>
      <label>Category<input name="category" defaultValue={draft.fields.category ?? record?.category ?? 'Announcement'} maxLength={120} required /></label>
      <label>Description<textarea name="description" defaultValue={draft.fields.description ?? record?.description} maxLength={10000} rows={4} required /></label>
      <label>Photo (optional)<input name="attachment" type="file" accept=".jpg,.jpeg,.png" />
        <small>JPG or PNG up to 10 MB.</small>
      </label>
      {record?.file_url && !draft.attachment && <div>
        <a className="text-link" href={record.file_url} target="_blank" rel="noreferrer">View current photo</a>
        <label className="announcement-photo-remove"><input type="checkbox" name="attachment-clear" defaultChecked={!!draft.fields['attachment-clear']} /> Remove current photo</label>
      </div>}
      <label>Status<select aria-label="Status" name="status" value={status} onChange={event => setStatus(event.target.value)}>
        {statuses.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <p className="muted">{status === 'Published'
        ? 'Residents will see this under Announcements on Home.'
        : 'Drafts are visible to staff. Select Published to share this update with residents.'}</p>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <DraftNote draft={draft} onDiscard={onClose} />
      <div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button">{busy ? 'Saving...' : 'Save Announcement'}</button></div>
    </fieldset></form>
  </Modal>
}

export default function ContentManager() {
  const [params, setParams] = useSearchParams(), editId = params.get('edit')
  const [data, setData] = useState(emptyPage)
  const [filters, setFilters] = useState({ search: '', status: params.get('status') || '', month: '' })
  const [search, setSearch] = useState(''), [page, setPage] = useState(1), [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<SavedRecord | null>()
  const [preview, setPreview] = useState<SavedRecord>(), [deleting, setDeleting] = useState<SavedRecord>()
  const [section, setSection] = useState<'announcements' | 'schedules' | 'events'>('announcements')
  const [showAdd, setShowAdd] = useState(false)
  const [createRequest, setCreateRequest] = useState(0)
  const sections = { announcements: 'Announcements', schedules: 'Collection Schedules', events: 'CESD Events' } as const
  useEffect(() => {
    const timer = setTimeout(() => { setFilters(v => v.search === search ? v : { ...v, search }); setPage(1) }, 250)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    let active = true
    setLoading(true)
    const query = new URLSearchParams({ ...filters, page: String(page) })
    api<Page<SavedRecord>>(`announcements/?${query}`)
      .then(rows => { if (active) { setData(rows); setError('') } })
      .catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [filters, page, revision])
  useEffect(() => {
    if (!editId) return
    let active = true
    api<{ record: SavedRecord }>(`announcements/${encodeURIComponent(editId)}/`)
      .then(result => { if (active) setEditor(result.record) }).catch(e => { if (active) setError(message(e)) })
    return () => { active = false }
  }, [editId])
  function closeEditor() {
    setEditor(undefined)
    if (editId) {
      const next = new URLSearchParams(params)
      next.delete('edit')
      setParams(next, { replace: true })
    }
  }
  function filter(name: 'status' | 'month', value: string) {
    setFilters(v => ({ ...v, [name]: value }))
    setPage(1)
  }
  return <div className="entry-management">
    <PageHeading title="Announcements" description="Publish updates for residents." />
    <div className="management-toolbar">
      <div className="toolbar-actions" aria-label="Announcement sections">
        {(Object.keys(sections) as Array<keyof typeof sections>).map(key => <button key={key}
          className={key === section ? 'primary-button' : 'secondary-button'} aria-pressed={key === section}
          onClick={() => { setSection(key); setCreateRequest(0) }}>{sections[key]}</button>)}
      </div>
      <button className="primary-button add-entry-button" onClick={() => setShowAdd(true)}><Plus size={20} />Add</button>
    </div>
    {showAdd && <Modal title="Add to Announcements" onClose={() => setShowAdd(false)}><div className="form-actions">
      {([{ key: 'announcements', label: 'Add Announcement' }, { key: 'schedules', label: 'Add Schedule' }, { key: 'events', label: 'Add CESD Event' }] as const).map(option =>
        <button key={option.key} className="secondary-button" onClick={() => {
          setShowAdd(false); setSection(option.key)
          if (option.key === 'announcements') setEditor(null)
          else setCreateRequest(value => value + 1)
        }}>{option.label}</button>)}
    </div></Modal>}
    {section !== 'announcements' ? <CivicRecords key={section} kind={section} createRequest={createRequest} /> : <>
    <div className="filter-bar">
      <label className="search-field"><Search size={19} /><input aria-label="Search announcements" placeholder="Search announcements" value={search} onChange={e => setSearch(e.target.value)} /></label>
      <label className="filter-label">Status<select aria-label="Filter by status" value={filters.status} onChange={e => filter('status', e.target.value)}><option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="filter-label">Published month<input type="month" value={filters.month} onChange={e => filter('month', e.target.value)} /></label>
    </div>
    {error && <p className="notice notice--error" role="alert">{error}<button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <section className="panel table-panel" aria-label="Announcements" aria-busy={loading}>
      <div className="table-scroll"><table className="management-table"><thead><tr>{columns.map(value => <th key={value}>{value}</th>)}</tr></thead>
        <tbody>{!loading && !error && data.results.map(row => <tr key={row.id}>
          <td><div className="record-title"><span className="small-tile small-tile--green"><Megaphone size={25} /></span><div><strong>{row.title}</strong><small>{row.description}</small></div></div></td>
          <td>All residents</td><td>{prettyDate(row.published_at || undefined)}</td>
          <td>{prettyDate(row.updated_at)}<small>by {row.updated_by}</small></td><td><Badge status={row.status} /></td>
          <td><RecordActions label={row.title || 'Announcement'} onView={() => setPreview(row)} onEdit={() => setEditor(row)} onDelete={() => setDeleting(row)} /></td>
        </tr>)}</tbody>
      </table></div>
      {(loading || !data.results.length) && !error && <EmptyState loading={loading} />}
      <Pagination page={data.page} pages={data.pages} count={data.count} onPage={setPage} />
    </section>
    {editor !== undefined && <EntryEditor key={editor?.id || 'new'} record={editor} onClose={closeEditor} onSaved={saved => {
      closeEditor()
      setNotice(saved.status === 'Published' ? 'Announcement published to resident Home updates.' : 'Announcement saved as a draft.')
      setRevision(v => v + 1)
    }} />}
    {preview && <RecordPreview record={preview} resource={resource} onClose={() => setPreview(undefined)} />}
    {deleting && <DeleteRecord record={deleting} resource={resource} onClose={() => setDeleting(undefined)} onDeleted={() => {
      setDeleting(undefined)
      setNotice('Announcement deleted.')
      setRevision(v => v + 1)
    }} />}
    </>}
  </div>
}

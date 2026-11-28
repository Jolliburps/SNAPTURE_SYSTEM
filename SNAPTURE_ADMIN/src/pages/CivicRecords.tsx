import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Badge, EmptyState, Modal, Pagination } from '../components/ManagementUI'
import { DeleteRecord, RecordActions } from '../components/RecordActions'
import { DraftNote, useFormDraft } from '../components/FormDraft'
import { api, message, prettyDate, timeLabel } from '../lib/api'
import type { Metadata, Page, SavedRecord } from '../lib/api'

type Kind = 'events' | 'schedules' | 'recognitions'
const names = { events: 'CESD Event', schedules: 'Schedule', recognitions: 'Recognition' }
type EventOption = { id: number; title: string; event_date: string; status: string }
type ProjectOption = { id: number; title: string; resident: string }

function RecordEditor({ kind, record, onClose, onSave }: {
  kind: Kind; record: SavedRecord | null; onClose: () => void; onSave: (record: SavedRecord) => void
}) {
  const draft = useFormDraft(`${kind}:${record?.id ?? 'new'}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [optionsError, setOptionsError] = useState('')
  const [retry, setRetry] = useState(0)
  const [barangays, setBarangays] = useState<string[]>([])
  const [events, setEvents] = useState<EventOption[]>([])
  const [eventId, setEventId] = useState(draft.fields.event ?? (record?.event_id ? String(record.event_id) : ''))
  const [projectQuery, setProjectQuery] = useState('')
  const [projectOptions, setProjectOptions] = useState<ProjectOption[]>([])
  const [projectSearch, setProjectSearch] = useState(false)
  const [selectedProject, setSelectedProject] = useState<ProjectOption>()
  const [title, setTitle] = useState(draft.fields.title ?? record?.title ?? '')
  const [creator, setCreator] = useState(draft.fields.creator ?? record?.creator ?? '')
  const barangay = draft.fields.barangay ?? record?.barangay ?? ''
  useEffect(() => {
    let active = true
    setOptionsError('')
    if (kind === 'schedules') api<Metadata>('metadata/').then(data => { if (active) setBarangays(data.barangays) })
      .catch(e => { if (active) setOptionsError(message(e)) })
    if (kind === 'recognitions') api<{ events: EventOption[] }>('recognition-events/').then(data => { if (active) setEvents(data.events) })
      .catch(e => { if (active) setOptionsError(message(e)) })
    return () => { active = false }
  }, [kind, retry])

  async function searchProjects() {
    setProjectSearch(true)
    setOptionsError('')
    try {
      const data = await api<Page<ProjectOption>>(`community/?${new URLSearchParams({ search: projectQuery })}`)
      setProjectOptions(data.results)
    } catch (e) { setOptionsError(message(e)) }
    finally { setProjectSearch(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.fileReady) return
    const body = new FormData(event.currentTarget)
    if (draft.attachment) body.set('attachment', draft.attachment)
    const sharedProject = selectedProject?.id ?? draft.fields.shared_project
    if (sharedProject) body.set('shared_project', String(sharedProject))
    setBusy(true)
    setError('')
    try {
      const data = await api<{ record: SavedRecord }>(`${kind}/${record ? `${record.id}/` : ''}`, { method: 'POST', body })
      draft.clear()
      onSave(data.record)
    } catch (e) { setError(message(e)) }
    finally { setBusy(false) }
  }

  return <Modal title={`${record ? 'Edit' : 'Add'} ${names[kind]}`} onClose={() => { if (!busy) onClose() }}>
    <form className="record-form" onSubmit={save} onChange={draft.save}><fieldset disabled={busy}>
      {kind === 'schedules' ? <>
        <label>Barangay<select name="barangay" defaultValue={barangay} required>
          <option value="">Select a barangay</option>{Array.from(new Set([...barangays, ...(barangay ? [barangay] : [])])).map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Collection date<input name="collection_date" type="date" defaultValue={draft.fields.collection_date ?? record?.collection_date} required /></label>
        <label>Start time<input name="start_time" type="time" defaultValue={draft.fields.start_time ?? record?.start_time} required /></label>
        <label>End time<input name="end_time" type="time" defaultValue={draft.fields.end_time ?? record?.end_time} required /></label>
        <label>Notes<textarea name="notes" defaultValue={draft.fields.notes ?? record?.notes} rows={3} /></label>
      </> : <>
        {kind === 'recognitions' && <>
          <label>CESD event<select name="event" value={eventId} onChange={event => setEventId(event.target.value)} required>
            <option value="">Select an event</option>{events.map(event => <option key={event.id} value={event.id}>{event.title} · {prettyDate(event.event_date)} · {event.status}</option>)}
          </select></label>
          {!events.length && <p className="muted">Create a CESD event in Announcements to associate with this recognition.</p>}
          <label>Find a shared resident project (optional)<input value={projectQuery} onChange={event => setProjectQuery(event.target.value)} placeholder="Project title or creator" /></label>
          <button type="button" className="secondary-button" onClick={() => void searchProjects()} disabled={projectSearch}>{projectSearch ? 'Searching…' : 'Find shared projects'}</button>
          {projectOptions.length > 0 && <label>Shared project<select name="shared_project" value={selectedProject?.id ?? draft.fields.shared_project ?? ''} onChange={event => {
            const selected = projectOptions.find(project => project.id === Number(event.target.value))
            setSelectedProject(selected)
            if (selected) { setTitle(selected.title); setCreator(selected.resident) }
          }}><option value="">Enter project details manually</option>
            {projectOptions.map(project => <option value={project.id} key={project.id}>{project.title} · {project.resident}</option>)}
          </select></label>}
          {selectedProject && <p className="muted">The shared project’s finished photo is used unless you upload a different photo.</p>}
          <label>Creator<input name="creator" value={creator} onChange={event => setCreator(event.target.value)} required maxLength={160} /></label>
        </>}
        <label>{kind === 'events' ? 'Event title' : 'Project title'}<input name="title" value={title} onChange={event => setTitle(event.target.value)} maxLength={160} required /></label>
        {kind === 'events' ? <>
          <label>Event date<input name="event_date" type="date" defaultValue={draft.fields.event_date ?? record?.event_date} required /></label>
          <label>Event time (Bacoor time)<input name="event_time" type="time" defaultValue={draft.fields.event_time ?? record?.event_time ?? ''} /></label>
          <label>Location<input name="location" defaultValue={draft.fields.location ?? record?.location} maxLength={200} required /></label>
        </> : <label>Recognition date<input name="recognition_date" type="date" defaultValue={draft.fields.recognition_date ?? record?.recognition_date} required /></label>}
        <label>{kind === 'events' ? 'Description' : 'Recognition or award description'}<textarea name="description" defaultValue={draft.fields.description ?? record?.description} rows={4} required /></label>
        {kind === 'events' && <label>Participation instructions<textarea name="participation_instructions" defaultValue={draft.fields.participation_instructions ?? record?.participation_instructions} rows={3} /></label>}
        <label>{kind === 'events' ? 'Event photo (optional)' : 'Finished product photo'}<input name="attachment" type="file" accept=".jpg,.jpeg,.png" /></label>
        {record?.image_url && <a className="text-link" href={record.image_url} target="_blank" rel="noreferrer">View current photo</a>}
      </>}
      <label>Status<select name="status" defaultValue={draft.fields.status ?? record?.status ?? (kind === 'schedules' ? 'Scheduled' : 'Draft')}>
        {(kind === 'schedules' ? ['Scheduled', 'Completed', 'Cancelled'] : ['Draft', 'Published']).map(value => <option key={value}>{value}</option>)}
      </select></label>
      {kind === 'recognitions' && <p className="muted">Publish this record only after CESD has confirmed the recognition.</p>}
      {optionsError && <p role="alert" className="notice notice--error">{optionsError} <button type="button" className="text-link" onClick={() => setRetry(v => v + 1)}>Retry</button></p>}
      {error && <p role="alert" className="notice notice--error">{error}</p>}
      <DraftNote draft={draft} onDiscard={onClose} />
      <div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button">{busy ? 'Saving…' : `Save ${names[kind]}`}</button></div>
    </fieldset></form>
  </Modal>
}

export default function CivicRecords({ kind, createRequest = 0 }: { kind: Kind; createRequest?: number }) {
  const [data, setData] = useState<Page<SavedRecord>>()
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<SavedRecord | null>()
  const [preview, setPreview] = useState<SavedRecord>()
  const [deleting, setDeleting] = useState<SavedRecord>()
  useEffect(() => { if (createRequest) setEditor(null) }, [createRequest])
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    api<Page<SavedRecord>>(`${kind}/?page=${page}`).then(rows => { if (active) setData(rows) })
      .catch(e => { if (active) setError(message(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [kind, page, revision])

  function label(row: SavedRecord) { return row.title || `General collection · ${row.barangay}` }
  function saved(text: string) { setNotice(text); setEditor(undefined); setDeleting(undefined); setRevision(v => v + 1) }
  return <section aria-label={`${names[kind]} records`}>
    {kind === 'recognitions' && <div className="management-toolbar"><button className="primary-button" onClick={() => setEditor(null)}>Add Recognition</button></div>}
    {error && <p className="notice notice--error" role="alert">{error} <button className="text-link" onClick={() => setRevision(v => v + 1)}>Retry</button></p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="panel table-panel" aria-busy={loading}><div className="table-scroll"><table className="management-table">
      <thead><tr><th>{names[kind]}</th><th>Date</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{!error && !loading && data?.results.map(row => <tr key={row.id}>
        <td><strong>{label(row)}</strong><small>{row.event_name || row.location}</small></td>
        <td>{prettyDate(row.event_date || row.collection_date || row.recognition_date)}</td>
        <td><Badge status={row.status} /></td>
        <td><RecordActions label={label(row)} onView={() => setPreview(row)} onEdit={() => setEditor(row)} onDelete={() => setDeleting(row)} /></td>
      </tr>)}</tbody></table></div>
      {!error && (loading || !data?.count) && <EmptyState loading={loading} label={`No ${kind === 'events' ? 'CESD events' : kind} have been added yet.`} />}
      <Pagination page={data?.page || 1} pages={data?.pages || 1} count={data?.count || 0} onPage={setPage} />
    </div>
    {editor !== undefined && <RecordEditor kind={kind} record={editor} onClose={() => setEditor(undefined)} onSave={row => saved(row.status === 'Published' ? `${names[kind]} published.` : `${names[kind]} saved.`)} />}
    {deleting && <DeleteRecord record={{ ...deleting, title: label(deleting) }} resource={kind} onClose={() => setDeleting(undefined)} onDeleted={() => saved(`${names[kind]} deleted.`)} />}
    {preview && <Modal title={label(preview)} onClose={() => setPreview(undefined)}><div className="record-preview">
      <Badge status={preview.status} />
      {preview.image_url && <div className="attachment-preview"><img src={preview.image_url} alt={label(preview)} /></div>}
      {preview.event_name && <p>CESD recognition · {preview.event_name} · {preview.creator}</p>}
      <p>{prettyDate(preview.event_date || preview.collection_date || preview.recognition_date)} {preview.event_time ? timeLabel(preview.event_time) : preview.start_time && `${timeLabel(preview.start_time)} – ${timeLabel(preview.end_time)}`}</p>
      {preview.location && <p>{preview.location}</p>}
      {preview.participation_instructions && <><h3>Participation instructions</h3><p className="preserve-lines">{preview.participation_instructions}</p></>}
      <p className="preserve-lines">{preview.description || preview.notes}</p>
    </div></Modal>}
  </section>
}

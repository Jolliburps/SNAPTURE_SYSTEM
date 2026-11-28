import { useRef, useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import { FileUp } from 'lucide-react'
import { Modal } from '../components/ManagementUI'
import { DraftNote, useFormDraft } from '../components/FormDraft'
import { api, message } from '../lib/api'
import type { SavedRecord } from '../lib/api'

const allowed = ['pdf', 'docx', 'jpg', 'jpeg', 'png']
async function validateFile(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (!allowed.includes(ext)) return 'Choose a PDF, DOCX, JPG/JPEG, or PNG file.'
  const limit = ['jpg', 'jpeg', 'png'].includes(ext) ? 10 : 20
  if (!file.size || file.size > limit * 1024 * 1024) return `Choose a nonempty file up to ${limit} MB.`
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const signature = ext === 'pdf' ? [37, 80, 68, 70, 45] : ext === 'docx' ? [80, 75, 3, 4] : ext === 'png' ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255]
  return signature.every((byte, i) => bytes[i] === byte) ? '' : 'The file content does not match its extension. Choose a valid document or image.'
}
export default function ResourceEditor({ resource = 'policies', record, onClose, onSaved }: { resource?: 'policies' | 'materials'; record: SavedRecord | null; onClose: () => void; onSaved: () => void }) {
  const draft = useFormDraft(`resource:${resource}:${record?.id ?? 'new'}`)
  const [category, setCategory] = useState(() => draft.fields.resource_category === 'materials' ? 'materials' : draft.fields.resource_category === 'policies' ? 'policies' : resource)
  const file = draft.attachment
  const [fileError, setFileError] = useState(''), [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const legacyCategory = record && category === 'policies' && !['Policy', 'Ordinance'].includes(record.category || '')
  const existingFile = !!record?.file_url
  async function choose(selected?: File) {
    if (!selected) return
    const problem = await validateFile(selected)
    setFileError(problem); draft.setAttachment(problem ? undefined : selected)
    if (problem && input.current) input.current.value = ''
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (fileError || !draft.fileReady) return
    if (!record && !file) { setFileError('Upload a document or image for this resource.'); return }
    const payload = new FormData(event.currentTarget)
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    payload.set('status', submitter?.value || 'Draft')
    payload.set('category', category === 'policies' ? String(payload.get('document_type') || 'Policy') : record?.category || 'Learning Material')
    payload.delete('resource_category'); payload.delete('document_type')
    if (file) payload.set('attachment', file)
    setBusy(true)
    try { await api(`${category}/${record ? `${record.id}/` : ''}`, { method: 'POST', body: payload }); draft.clear(); onSaved() }
    catch (e) { setError(message(e)); setBusy(false) }
  }
  function drop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setDragging(false); if (!busy) void choose(event.dataTransfer.files[0]) }
  return <Modal title={record ? 'Edit Resource' : 'Add Resource'} onClose={() => { if (!busy) onClose() }}><p className="resource-form-description">Upload a policy, ordinance, or learning material.</p><form className="record-form resource-form" onSubmit={submit} onChange={draft.save}>
    <fieldset disabled={busy}><div className="form-grid"><label>Category<select name="resource_category" aria-label="Resource category" value={category} disabled={!!record} onChange={e => setCategory(e.target.value as typeof category)}><option value="policies">Policies &amp; Ordinances</option><option value="materials">Learning Materials</option></select></label>{category === 'policies' && <label>Document Type<select aria-label="Document Type" name="document_type" defaultValue={draft.fields.document_type ?? record?.category ?? 'Policy'}>{legacyCategory && <option value={record.category}>{record.category} (legacy — retained)</option>}<option>Policy</option><option>Ordinance</option></select></label>}</div>
    {legacyCategory && <p className="notice">Existing category “{record.category}” is preserved. Choose Policy or Ordinance above to explicitly reclassify it.</p>}
    {record?.legacy_file && <p className="notice">This legacy {record.format || record.material_type} file is preserved. A replacement must be PDF, DOCX, JPG/JPEG, or PNG.</p>}
    <label>Title<input name="title" defaultValue={draft.fields.title ?? record?.title} maxLength={160} required /></label>
    <label>Description (optional)<textarea name="description" defaultValue={draft.fields.description ?? record?.description} rows={2} maxLength={10000} placeholder="Add a short description" /></label>
    <div className="upload-field"><label htmlFor="resource-upload">{existingFile ? 'Replace File (optional)' : 'Upload File'}</label><div className={`upload-dropzone ${dragging ? 'is-dragging' : ''}`} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={drop}><FileUp size={40} aria-hidden="true" /><strong>{file?.name || 'Drag and drop a file here'}</strong><span>or</span><button type="button" className="secondary-button" onClick={() => input.current?.click()}>Browse Files</button><input ref={input} tabIndex={-1} id="resource-upload" className="upload-native-input" aria-describedby="resource-file-help" type="file" accept=".pdf,.docx,.jpg,.jpeg,.png" onChange={e => { void choose(e.target.files?.[0]) }} /><small id="resource-file-help">Documents and images: PDF, DOCX, JPG/JPEG, PNG<br />Documents up to 20 MB · Images up to 10 MB{existingFile ? ' · Leave empty to retain the current file.' : ''}</small></div></div>
    {fileError && <p className="notice notice--error" role="alert">{fileError}</p>}
    {category === 'policies' && <details className="additional-policy-fields"><summary>Additional policy information (optional)</summary><label>Effective Date<input name="effective_date" type="date" defaultValue={draft.fields.effective_date ?? record?.effective_date ?? ''} /></label><label>Policy Content<textarea name="content" defaultValue={draft.fields.content ?? record?.content} rows={4} maxLength={100000} /></label></details>}
    {error && <p className="notice notice--error" role="alert">{error}</p>}
    <DraftNote draft={draft} onDiscard={onClose} />
    <div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" value="Draft" className="secondary-button">{busy ? 'Saving…' : 'Save Draft'}</button><button type="submit" value="Published" className="primary-button">{busy ? 'Saving…' : 'Publish'}</button></div></fieldset>
  </form></Modal>
}

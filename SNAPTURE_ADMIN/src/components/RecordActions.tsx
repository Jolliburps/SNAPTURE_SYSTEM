import { useState } from 'react'
import { Eye, Pencil, Trash2 } from 'lucide-react'
import { Modal } from './ManagementUI'
import { api, message, prettyDate, timeLabel } from '../lib/api'
import type { Resource, SavedRecord } from '../lib/api'

export function recordLabel(record: SavedRecord, resource: Resource) {
  return resource === 'schedules' ? `General Collection · ${record.barangay} · ${prettyDate(record.collection_date)} · ${timeLabel(record.start_time)}–${timeLabel(record.end_time)}` : record.title || 'Resource'
}
export function RecordActions({ label, onView, onEdit, onDelete }: { label: string; onView: () => void; onEdit: () => void; onDelete: () => void }) {
  return <div className="row-actions labeled-actions"><button className="row-button action-view" aria-label={`View ${label}`} onClick={onView}><Eye size={19} /><span>View</span></button><button className="row-button action-edit" aria-label={`Edit ${label}`} onClick={onEdit}><Pencil size={19} /><span>Edit</span></button><button className="row-button action-delete" aria-label={`Delete ${label}`} onClick={onDelete}><Trash2 size={19} /><span>Delete</span></button></div>
}
export function DeleteRecord({ record, resource, onClose, onDeleted }: { record: SavedRecord; resource: Resource; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  async function remove() {
    setBusy(true); setError('')
    try { await api(`${resource}/${record.id}/`, { method: 'DELETE' }); onDeleted() }
    catch (e) { setError(message(e)); setBusy(false) }
  }
  return <Modal title="Delete record?" onClose={() => { if (!busy) onClose() }}><p className="dialog-copy">Delete <strong>{recordLabel(record, resource)}</strong>? This removes the record from the website and resident listings.</p>{error && <p className="notice notice--error" role="alert">{error}</p>}<div className="form-actions"><button data-autofocus className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button className="danger-button" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete record'}</button></div></Modal>
}

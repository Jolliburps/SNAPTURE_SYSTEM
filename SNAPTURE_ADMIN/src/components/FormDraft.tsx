import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'

type Fields = Record<string, string>

function fileRequest<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('snapture-admin-draft-files', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('attachments')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction('attachments', mode)
      const request = operation(transaction.objectStore('attachments'))
      transaction.oncomplete = () => { db.close(); resolve(request.result) }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  })
}

export function useFormDraft(form: string) {
  const { user } = useAuth()
  const key = user ? `snapture:admin-draft:v1:${user.id}:${form}` : null
  const [fields, setFields] = useState<Fields>(() => {
    try { return key ? JSON.parse(localStorage.getItem(key) || '{}') : {} }
    catch { return {} }
  })
  const [available, setAvailable] = useState(true)
  const [attachment, setAttachmentState] = useState<File>()
  const [fileAvailable, setFileAvailable] = useState(true)
  const [fileReady, setFileReady] = useState(!key)
  const fileTouched = useRef(false)
  useEffect(() => {
    if (!key) return
    let active = true
    void fileRequest<File | undefined>('readonly', store => store.get(key))
      .then(file => { if (active && !fileTouched.current) setAttachmentState(file) })
      .catch(() => { if (active) setFileAvailable(false) })
      .finally(() => { if (active) setFileReady(true) })
    return () => { active = false }
  }, [key])
  function setAttachment(file?: File) {
    fileTouched.current = true
    setAttachmentState(file)
    if (key) {
      const stored = file
        ? fileRequest('readwrite', store => store.put(file, key))
        : fileRequest('readwrite', store => store.delete(key))
      void stored.then(() => setFileAvailable(true), () => setFileAvailable(false))
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    const next = { ...fields }
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string') next[name] = value
    }
    const target = event.target
    if (target instanceof HTMLInputElement && target.type === 'file' && target.name === 'attachment') {
      setAttachment(target.files?.[0])
    }
    if (target instanceof HTMLInputElement && target.type === 'checkbox' && target.name && !target.checked) {
      next[target.name] = ''
    }
    setFields(next)
    if (key) {
      try { localStorage.setItem(key, JSON.stringify(next)); setAvailable(true) }
      catch { setAvailable(false) }
    }
  }
  function clear() {
    if (key) {
      try { localStorage.removeItem(key) } catch { /* Browser storage may be disabled. */ }
    }
    setFields({})
    setAttachment()
  }
  return { fields, save, clear, attachment, setAttachment, fileReady, fileAvailable,
    hasDraft: Object.keys(fields).length > 0 || !!attachment, available }
}

export function DraftNote({ draft, onDiscard }: { draft: ReturnType<typeof useFormDraft>; onDiscard: () => void }) {
  if (!draft.hasDraft) return null
  return <p className="muted" role="status">
    {draft.available ? 'Draft saved in this browser.' : 'Browser storage is unavailable. Keep this form open to retain your changes.'}
    {draft.attachment && (draft.fileAvailable ? ` Attachment: ${draft.attachment.name}.` : ' The attachment could not be saved locally. Keep this form open or reselect it later.')}
    {' '}<button type="button" className="text-link" onClick={() => { draft.clear(); onDiscard() }}>Discard local draft</button>
  </p>
}

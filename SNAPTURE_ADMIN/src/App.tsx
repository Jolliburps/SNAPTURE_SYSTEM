import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router'
import AppShell from './components/AppShell'
import { lazy, Suspense } from 'react'
import ContentManager from './pages/ContentManager'
import Settings from './pages/Settings'
import AccountSetup from './pages/AccountSetup'
import NotFoundPage from './pages/NotFoundPage'
import LoginPage from './pages/LoginPage'
import AuthProvider from './auth/AuthProvider'
import RequireAuth from './auth/RequireAuth'
import Resources from './pages/Resources'
import Community from './pages/Community'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Reports = lazy(() => import('./pages/Reports'))

function LegacyResources({ type }: { type: 'policies' | 'materials' }) {
  const [params] = useSearchParams()
  const next = new URLSearchParams(params)
  next.set('type', type)
  if (type === 'materials') next.set('group', 'materials')
  return <Navigate replace to={`/resources?${next}`} />
}

export default function App() {
  return <BrowserRouter><AuthProvider><Routes>
    <Route path="login" element={<LoginPage />} />
    <Route path="account-setup" element={<AccountSetup />} />
    <Route element={<RequireAuth />}><Route element={<AppShell />}>
    <Route index element={<Navigate to="/dashboard" replace />} />
    <Route path="dashboard" element={<Suspense fallback={<div className="loading-state" role="status">Loading Dashboard…</div>}><Dashboard /></Suspense>} />
    <Route path="resources" element={<Resources />} />
    <Route path="policies" element={<LegacyResources type="policies" />} />
    <Route path="materials" element={<LegacyResources type="materials" />} />
    <Route path="community" element={<Community />} />
    <Route path="announcements" element={<ContentManager key="announcements" resource="announcements" />} />
    <Route path="schedules" element={<ContentManager key="schedules" resource="schedules" />} />
    <Route path="reports" element={<Suspense fallback={<div className="loading-state" role="status">Loading Reports…</div>}><Reports /></Suspense>} />
    <Route path="settings" element={<Settings />} />
    <Route path="users" element={<Navigate to="/settings" replace />} />
    <Route path="*" element={<NotFoundPage />} />
  </Route></Route></Routes></AuthProvider></BrowserRouter>
}

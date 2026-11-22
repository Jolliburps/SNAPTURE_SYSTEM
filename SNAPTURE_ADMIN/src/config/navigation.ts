import { BarChart3, CalendarDays, Layers, House, Users } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export interface NavigationItem {
  path: string
  label: string
  description: string
  icon: LucideIcon
}

export const navigation: NavigationItem[] = [
  { path: '/dashboard', label: 'Dashboard', description: 'Overview of system information and key statistics', icon: House },
  { path: '/resources', label: 'Resources', description: 'Manage policies, guidelines and learning materials', icon: Layers },
  { path: '/announcements', label: 'Announcements & Schedules', description: 'Manage community announcements and collection schedules', icon: CalendarDays },
  { path: '/community', label: 'Community', description: 'Explore shared resident projects', icon: Users },
  { path: '/reports', label: 'Reports', description: 'Report on saved content and collection schedules', icon: BarChart3 },
]

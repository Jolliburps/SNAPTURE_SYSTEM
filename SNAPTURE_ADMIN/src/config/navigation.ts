import { BarChart3, Megaphone, Layers, House, Users } from 'lucide-react'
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
  { path: '/announcements', label: 'Announcement', description: 'Manage announcements, collection schedules, and CESD events', icon: Megaphone },
  { path: '/community', label: 'Community', description: 'Explore shared resident projects', icon: Users },
  { path: '/reports', label: 'Report', description: 'Report on saved content and project activity', icon: BarChart3 },
]

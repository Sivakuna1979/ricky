// The dashboard menu — one list, used by the desktop sidebar and the phone
// menu, so a page can never be missing from one of them.
export type NavItem = { icon: string; label: string; href: string; group: string }

export const NAV_GROUPS = ['Every day', 'Customers', 'Running the business', 'Tools & settings']

export const NAV_ITEMS: NavItem[] = [
  { icon: '📊', label: 'Dashboard',  href: '/dashboard',           group: 'Every day' },
  { icon: '📦', label: 'Orders',     href: '/dashboard/orders',    group: 'Every day' },
  { icon: '🧾', label: 'POS',        href: '/dashboard/pos',       group: 'Every day' },
  { icon: '🍳', label: 'Kitchen',    href: '/dashboard/kitchen',   group: 'Every day' },
  { icon: '🗺️', label: 'Tracking',   href: '/dashboard/tracking',  group: 'Every day' },
  { icon: '📱', label: 'Driver screen', href: '/dashboard/driver', group: 'Every day' },
  { icon: '🗓️', label: 'Schedule',   href: '/dashboard/schedule',  group: 'Every day' },
  { icon: '🔴', label: 'Closures',   href: '/dashboard/closures',  group: 'Every day' },
  { icon: '↗️', label: 'Share',      href: '/dashboard/share',     group: 'Every day' },
  { icon: '📋', label: 'Menu',       href: '/dashboard/menu',      group: 'Every day' },
  { icon: '🚐', label: 'My Vans',    href: '/dashboard/vans',      group: 'Every day' },

  { icon: '👥', label: 'Customers',  href: '/dashboard/customers', group: 'Customers' },
  { icon: '📣', label: 'Marketing',  href: '/dashboard/marketing', group: 'Customers' },
  { icon: '💬', label: 'WhatsApp',   href: '/dashboard/whatsapp',  group: 'Customers' },
  { icon: '🎪', label: 'Events',     href: '/van/events',          group: 'Customers' },

  { icon: '📈', label: 'Analytics',  href: '/dashboard/analytics', group: 'Running the business' },
  { icon: '💰', label: 'Finance',    href: '/dashboard/finance',   group: 'Running the business' },
  { icon: '📦', label: 'Stock',      href: '/dashboard/stock',     group: 'Running the business' },
  { icon: '🚚', label: 'Suppliers',  href: '/dashboard/suppliers', group: 'Running the business' },
  { icon: '🧑‍🍳', label: 'Team',     href: '/dashboard/team',      group: 'Running the business' },
  { icon: '🔧', label: 'Fleet',      href: '/dashboard/fleet',     group: 'Running the business' },
  { icon: '🧼', label: 'Hygiene',    href: '/dashboard/hygiene',   group: 'Running the business' },
  { icon: '🛣️', label: 'Routes',     href: '/dashboard/routes',    group: 'Running the business' },

  { icon: '🎯', label: 'Command Centre', href: '/dashboard/command-centre', group: 'Tools & settings' },
  { icon: '🤖', label: 'FoodTaxi AI', href: '/dashboard/ai',        group: 'Tools & settings' },
  { icon: '🧠', label: 'Memory',     href: '/dashboard/memory',    group: 'Tools & settings' },
  { icon: '🔔', label: 'Notifications', href: '/dashboard/notifications', group: 'Tools & settings' },
  { icon: '⚡', label: 'Automations', href: '/dashboard/automations', group: 'Tools & settings' },
  { icon: '🔌', label: 'Integrations', href: '/dashboard/integrations', group: 'Tools & settings' },
  { icon: '🏢', label: 'Group',      href: '/dashboard/group',     group: 'Tools & settings' },
  { icon: '💳', label: 'My Plan',    href: '/dashboard/billing',   group: 'Tools & settings' },
  { icon: '⚙️', label: 'Settings',   href: '/dashboard/settings',  group: 'Tools & settings' },
]

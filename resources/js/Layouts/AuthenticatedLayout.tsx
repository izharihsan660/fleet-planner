import { Avatar, AvatarFallback } from '@/Components/ui/avatar';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/Components/ui/dropdown-menu';
import { ThemeProvider } from '@/Contexts/ThemeContext';
import { cn } from '@/lib/utils';
import { Notification, PageProps, UserRole } from '@/types';
import { Link, router, usePage } from '@inertiajs/react';
import {
    Bell,
    CalendarRange,
    ChevronDown,
    ClipboardCheck,
    ClipboardList,
    FileChartColumn,
    Gauge,
    History,
    LayoutDashboard,
    ListChecks,
    LogOut,
    LucideIcon,
    Map as MapIcon,
    MapPin,
    Menu,
    PanelLeftClose,
    PanelLeftOpen,
    Settings,
    SlidersHorizontal,
    SquareKanban,
    TrendingUp,
    Truck,
    Upload,
    UserRound,
    Users,
    Wrench,
} from 'lucide-react';
import { PropsWithChildren, ReactNode, useMemo, useState } from 'react';

type NotificationSharedProps = {
    features?: {
        high_usage?: boolean;
    };
    notifications?: {
        unread_count: number;
        latest: Notification[];
    };
};

type NavigationItem = {
    label: string;
    href: string;
    active: boolean;
    icon: LucideIcon;
};

type NavigationGroup = {
    label: string;
    items: NavigationItem[];
};

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'fleet-planner-sidebar-collapsed';

const roleLabels: Record<UserRole, string> = {
    superadmin: 'Superadmin',
    spv_ho: 'Spv HO',
    planner_area: 'Planner Area',
    mekanik: 'Mekanik',
};

const canAccess = (role: string, allowedRoles: string[]): boolean => allowedRoles.includes(role);

const initialsOf = (name: string): string =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') || '?';

const readCollapsedPreference = (): boolean => {
    if (typeof window === 'undefined') {
        return false;
    }

    try {
        return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
    } catch {
        return false;
    }
};

const writeCollapsedPreference = (collapsed: boolean): void => {
    try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
        // Browser storage tidak tersedia (mode privat); preferensi cukup berlaku di sesi ini.
    }
};

function useNavigationGroups(role: UserRole, highUsageEnabled: boolean): NavigationGroup[] {
    return useMemo<NavigationGroup[]>(() => {
        if (role === 'mekanik') {
            return [
                {
                    label: 'Pekerjaan',
                    items: [
                        { label: 'Tugas Saya', href: route('mechanic.tasks'), active: route().current('mechanic.tasks'), icon: ClipboardList },
                        { label: 'Input KM', href: route('inspections.create'), active: route().current('inspections.create'), icon: Gauge },
                        { label: 'Riwayat Inspeksi', href: route('inspections.index'), active: route().current('inspections.index'), icon: History },
                    ],
                },
            ];
        }

        const operationalItems: Array<NavigationItem | false> = [
            { label: 'Ringkasan', href: route('dashboard'), active: route().current('dashboard'), icon: LayoutDashboard },
            canAccess(role, ['superadmin', 'mekanik']) && {
                label: 'Input KM',
                href: route('inspections.create'),
                active: route().current('inspections.create'),
                icon: Gauge,
            },
            { label: 'Riwayat Inspeksi', href: route('inspections.index'), active: route().current('inspections.index'), icon: History },
            { label: 'Perintah Kerja (PK)', href: route('work-orders.index'), active: route().current('work-orders.*'), icon: SquareKanban },
            canAccess(role, ['superadmin', 'spv_ho', 'planner_area']) && {
                label: 'Daftar Kerja',
                href: route('work-list.index'),
                active: route().current('work-list.*'),
                icon: ListChecks,
            },
            canAccess(role, ['superadmin', 'spv_ho']) && {
                label: 'Antrian Persetujuan',
                href: route('approval-queue.index'),
                active: route().current('approval-queue.*'),
                icon: ClipboardCheck,
            },
            highUsageEnabled && canAccess(role, ['superadmin', 'spv_ho', 'planner_area']) && {
                label: 'Pemakaian Tinggi',
                href: route('high-usage.index'),
                active: route().current('high-usage.*'),
                icon: TrendingUp,
            },
            canAccess(role, ['superadmin', 'spv_ho', 'planner_area']) && {
                label: 'Proyeksi',
                href: route('projections.index'),
                active: route().current('projections.*'),
                icon: CalendarRange,
            },
            {
                label: 'Laporan',
                href: route('reports.index'),
                active: route().current('reports.*') || route().current('units.history'),
                icon: FileChartColumn,
            },
        ];

        const groups: NavigationGroup[] = [
            { label: 'Operasional', items: operationalItems.filter(Boolean) as NavigationItem[] },
        ];

        if (canAccess(role, ['superadmin', 'spv_ho'])) {
            groups.push({
                label: 'Master Data',
                items: [
                    { label: 'Lokasi', href: route('sites.index'), active: route().current('sites.*'), icon: MapPin },
                    { label: 'Wilayah', href: route('regions.index'), active: route().current('regions.*'), icon: MapIcon },
                    { label: 'Unit', href: route('units.index'), active: route().current('units.*') && !route().current('units.history'), icon: Truck },
                    { label: 'Item Perawatan', href: route('planning-items.index'), active: route().current('planning-items.*'), icon: Wrench },
                    {
                        label: 'Pengecualian Interval',
                        href: route('planning-item-overrides.index'),
                        active: route().current('planning-item-overrides.*'),
                        icon: SlidersHorizontal,
                    },
                    { label: 'Impor Data', href: route('maintenance-imports.index'), active: route().current('maintenance-imports.*'), icon: Upload },
                    { label: 'Pengaturan Sistem', href: route('system-thresholds.index'), active: route().current('system-thresholds.*'), icon: Settings },
                ],
            });
        }

        if (role === 'superadmin') {
            groups.push({
                label: 'Administrasi',
                items: [{ label: 'Manajemen Pengguna', href: route('users.index'), active: route().current('users.*'), icon: Users }],
            });
        }

        return groups;
    }, [role, highUsageEnabled]);
}

type SidebarProps = {
    groups: NavigationGroup[];
    collapsed: boolean;
    onNavigate: () => void;
    onToggleCollapsed?: () => void;
};

function Sidebar({ groups, collapsed, onNavigate, onToggleCollapsed }: SidebarProps) {
    const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

    return (
        <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
            <div className={cn('flex h-16 shrink-0 items-center border-b border-sidebar-border', collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4')}>
                <Link href={route('dashboard')} onClick={onNavigate} className="flex min-w-0 items-center gap-3" title="Fleet Planner">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground">
                        <Truck className="size-5" aria-hidden="true" />
                    </span>
                    {!collapsed && (
                        <span className="min-w-0 leading-tight">
                            <span className="block truncate text-sm font-semibold text-brand-soft-foreground dark:text-sidebar-foreground">Fleet Planner</span>
                            <span className="block truncate text-xs text-muted-foreground">PT NAJ</span>
                        </span>
                    )}
                </Link>
                {onToggleCollapsed && !collapsed && (
                    <button
                        type="button"
                        onClick={onToggleCollapsed}
                        className="rounded-md p-1.5 text-muted-foreground transition hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        aria-label="Ciutkan menu samping"
                        title="Ciutkan menu samping"
                    >
                        <CollapseIcon className="size-4" aria-hidden="true" />
                    </button>
                )}
            </div>

            <nav className={cn('flex-1 space-y-6 overflow-y-auto py-5', collapsed ? 'px-2' : 'px-3')} aria-label="Navigasi utama">
                {groups.map((group, groupIndex) => (
                    <div key={group.label}>
                        {collapsed ? (
                            groupIndex > 0 && <div className="mx-2 mb-3 border-t border-sidebar-border" aria-hidden="true" />
                        ) : (
                            <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</div>
                        )}
                        <ul className="space-y-0.5">
                            {group.items.map((item) => (
                                <li key={item.label}>
                                    <Link
                                        href={item.href}
                                        onClick={onNavigate}
                                        title={collapsed ? item.label : undefined}
                                        aria-current={item.active ? 'page' : undefined}
                                        className={cn(
                                            'group flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                            collapsed ? 'justify-center px-2' : 'px-3',
                                            item.active
                                                ? 'bg-brand-soft text-brand-soft-foreground'
                                                : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
                                        )}
                                    >
                                        <item.icon
                                            className={cn('size-[18px] shrink-0', item.active ? 'text-brand-soft-foreground' : 'text-muted-foreground group-hover:text-sidebar-foreground')}
                                            aria-hidden="true"
                                        />
                                        <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>

            {onToggleCollapsed && collapsed && (
                <div className="border-t border-sidebar-border p-2">
                    <button
                        type="button"
                        onClick={onToggleCollapsed}
                        className="flex w-full justify-center rounded-md p-2 text-muted-foreground transition hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        aria-label="Lebarkan menu samping"
                        title="Lebarkan menu samping"
                    >
                        <CollapseIcon className="size-4" aria-hidden="true" />
                    </button>
                </div>
            )}
        </div>
    );
}

export default function Authenticated({
    header,
    children,
}: PropsWithChildren<{ header?: ReactNode }>) {
    const page = usePage<PageProps & NotificationSharedProps>();
    const user = page.props.auth.user;
    const notifications = page.props.notifications ?? { unread_count: 0, latest: [] };
    const navigationGroups = useNavigationGroups(user.role, page.props.features?.high_usage ?? false);
    const [showingSidebar, setShowingSidebar] = useState(false);
    // Layout dipasang ulang di setiap kunjungan halaman, jadi preferensi dibaca
    // langsung saat inisialisasi supaya sidebar tidak berkedip lebar → ciut.
    const [sidebarCollapsed, setSidebarCollapsed] = useState(readCollapsedPreference);

    const toggleSidebarCollapsed = () => {
        setSidebarCollapsed((previous) => {
            writeCollapsedPreference(!previous);

            return !previous;
        });
    };

    const closeMobileSidebar = () => setShowingSidebar(false);

    const readNotification = (notification: Notification) => {
        router.post(route('notifications.read', notification.id), {
            redirect_to: notification.data?.url ?? route('dashboard'),
        });
    };

    const unreadLabel = notifications.unread_count > 99 ? '99+' : String(notifications.unread_count);

    return (
        <ThemeProvider>
            <div className="min-h-screen bg-background lg:flex">
                <aside
                    className={cn(
                        'hidden shrink-0 border-r border-sidebar-border transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen',
                        sidebarCollapsed ? 'w-[4.5rem]' : 'w-64',
                    )}
                >
                    <div className="w-full">
                        <Sidebar groups={navigationGroups} collapsed={sidebarCollapsed} onNavigate={closeMobileSidebar} onToggleCollapsed={toggleSidebarCollapsed} />
                    </div>
                </aside>

                {showingSidebar && (
                    <div className="fixed inset-0 z-40 lg:hidden">
                        <button type="button" aria-label="Tutup menu navigasi" className="absolute inset-0 bg-black/50" onClick={closeMobileSidebar} />
                        <aside className="relative h-full w-72 max-w-[85vw] shadow-xl">
                            <Sidebar groups={navigationGroups} collapsed={false} onNavigate={closeMobileSidebar} />
                        </aside>
                    </div>
                )}

                <div className="min-w-0 flex-1">
                    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
                        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-5 lg:px-6">
                            <div className="flex min-w-0 items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowingSidebar((previous) => !previous)}
                                    className="inline-flex items-center justify-center rounded-md p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none lg:hidden"
                                    aria-label="Buka menu navigasi"
                                >
                                    <Menu className="size-5" aria-hidden="true" />
                                </button>

                                <div className="min-w-0 truncate">
                                    {header ?? <h2 className="text-xl font-semibold leading-tight text-foreground">Ringkasan</h2>}
                                </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <button
                                            type="button"
                                            className="relative rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                            aria-label={notifications.unread_count > 0 ? `Notifikasi, ${notifications.unread_count} belum dibaca` : 'Notifikasi'}
                                        >
                                            <Bell className="size-5" aria-hidden="true" />
                                            {notifications.unread_count > 0 && (
                                                <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-destructive px-1 text-center text-[11px] font-semibold leading-5 text-white">
                                                    {unreadLabel}
                                                </span>
                                            )}
                                        </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-0">
                                        <DropdownMenuLabel className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notifikasi</DropdownMenuLabel>
                                        <DropdownMenuSeparator className="my-0" />
                                        {notifications.latest.length === 0 && <div className="px-4 py-6 text-center text-sm text-muted-foreground">Belum ada notifikasi.</div>}
                                        {notifications.latest.map((notification) => (
                                            <DropdownMenuItem
                                                key={notification.id}
                                                onSelect={() => readNotification(notification)}
                                                className="block cursor-pointer rounded-none px-4 py-3"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <span className="font-medium text-foreground">{notification.title}</span>
                                                    {!notification.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" aria-label="Belum dibaca" />}
                                                </div>
                                                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{notification.message}</p>
                                            </DropdownMenuItem>
                                        ))}
                                        <DropdownMenuSeparator className="my-0" />
                                        <DropdownMenuItem asChild className="justify-center rounded-none px-4 py-3 font-medium text-brand">
                                            <Link href={route('notifications.index')}>Lihat semua notifikasi</Link>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>

                                <div className="mx-1 hidden h-8 w-px bg-border sm:block" aria-hidden="true" />

                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <button
                                            type="button"
                                            className="flex items-center gap-2 rounded-lg p-1 text-left transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:pr-2"
                                            aria-label={`Menu akun ${user.name}`}
                                        >
                                            <Avatar>
                                                <AvatarFallback className="bg-brand-soft text-xs font-semibold text-brand-soft-foreground">{initialsOf(user.name)}</AvatarFallback>
                                            </Avatar>
                                            <span className="hidden min-w-0 leading-tight sm:block">
                                                <span className="block max-w-40 truncate text-sm font-medium text-foreground">{user.name}</span>
                                                <span className="block text-xs text-muted-foreground">{roleLabels[user.role]}</span>
                                            </span>
                                            <ChevronDown className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" />
                                        </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        <DropdownMenuLabel className="font-normal">
                                            <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>
                                            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
                                        </DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem asChild>
                                            <Link href={route('profile.edit')}>
                                                <UserRound aria-hidden="true" />
                                                Profil
                                            </Link>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem asChild variant="destructive">
                                            <Link href={route('logout')} method="post" as="button" className="w-full">
                                                <LogOut aria-hidden="true" />
                                                Keluar
                                            </Link>
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    </header>

                    <main className="[&>div]:py-8 [&>div>div.mx-auto]:px-4 [&>div>div.mx-auto]:sm:px-5 [&>div>div.mx-auto]:lg:px-4">{children}</main>
                </div>
            </div>
        </ThemeProvider>
    );
}

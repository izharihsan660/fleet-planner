import ConfirmDialog from '@/Components/ConfirmDialog';
import { ActiveFilter, ActiveFilterChips, useApplyOnChange, useDebouncedApply } from '@/Components/FilterControls';
import InputError from '@/Components/InputError';
import InputLabel from '@/Components/InputLabel';
import { BadgeRow, dueSummary, ItemHeading, ItemIcon, SelectionBar } from '@/Components/MaintenanceItemSummary';
import MaintenanceItemFilter from '@/Components/MaintenanceItemFilter';
import StatusBadge from '@/Components/StatusBadge';
import { ReplaceForm } from '@/Components/WorkOrderItemActionForms';
import { Button } from '@/Components/ui/button';
import { Checkbox } from '@/Components/ui/checkbox';
import { Input } from '@/Components/ui/input';
import { Textarea } from '@/Components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/Components/ui/table';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { cn } from '@/lib/utils';
import { BoardItemBadge, PageProps, PlanningItem, Site, User } from '@/types';
import { Head, router, useForm } from '@inertiajs/react';
import { Search, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';

type WorkListItem = {
    id: number;
    work_order_id: number;
    site_id: number;
    site_name: string;
    plate_number: string;
    current_odo: number;
    baseline_incomplete: boolean;
    item_name: string;
    is_priority: boolean;
    status: 'on_hold' | 'overdue' | 'in_progress';
    due_date: string | null;
    due_km: number | null;
    late_days: number;
    is_overdue: boolean;
    baseline_missing: boolean;
    assigned_mechanic_id: number | null;
    assigned_mechanic_name: string | null;
    scheduled_date: string | null;
    is_scheduled: boolean;
    status_label: string;
};

type SiteAction = {
    site_id: number;
    action: 'replace' | 'postpone' | 'blocked';
    assigned_mechanic_id: string;
    scheduled_date: string;
    reason: string;
    postpone_km: string;
};

type WorkListProps = PageProps<{
    items: WorkListItem[];
    baselineItems: WorkListItem[];
    sites: { data: Site[] };
    planningItems: PlanningItem[];
    mechanicsBySite: Record<string, Pick<User, 'id' | 'name' | 'site_id'>[]>;
    filters: {
        site_id: string;
        search: string;
        planning_item_ids: number[];
        include_incomplete_baseline: boolean;
        sort_by: 'priority' | 'due_date' | 'due_km';
    };
}>;

const actionLabels: Record<SiteAction['action'], string> = {
    replace: 'Ajukan Ganti',
    postpone: 'Tunda',
    blocked: 'Blokir',
};

const sortDescriptions = {
    priority: 'Item PM Check, Service A, dan Service B ditampilkan lebih dulu.',
    due_date: 'Item dengan tanggal jatuh tempo paling dekat ditampilkan lebih dulu.',
    due_km: 'Item dengan KM jatuh tempo paling dekat ditampilkan lebih dulu.',
};

const todayInputValue = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};

/**
 * Badge status untuk satu baris Daftar Kerja. Penugasan dipisah karena di tabel
 * desktop ia punya kolom sendiri, sedangkan di kartu mobile ikut di baris badge.
 */
function workListBadges(item: WorkListItem, includeAssignment: boolean): BoardItemBadge[] {
    const statusTone: BoardItemBadge['tone'] = item.baseline_missing
        ? 'neutral'
        : item.status === 'overdue'
            ? 'danger'
            : item.status === 'in_progress'
                ? 'info'
                : 'safe';

    return [
        { key: 'status', tone: statusTone, label: item.status_label },
        ...(item.is_overdue ? [{ key: 'overdue', tone: 'danger' as const, label: 'Terlambat' }] : []),
        ...(item.baseline_incomplete && !item.baseline_missing ? [{ key: 'baseline', tone: 'neutral' as const, label: 'Data awal unit belum lengkap' }] : []),
        ...(includeAssignment && item.is_scheduled ? [{ key: 'scheduled', tone: 'info' as const, label: `${item.assigned_mechanic_name ?? 'Mekanik'} — ${item.scheduled_date}` }] : []),
        ...(item.is_priority ? [{ key: 'priority', tone: 'priority' as const, label: 'Prioritas' }] : []),
    ];
}

export default function Index({ auth, items, baselineItems, sites, planningItems, mechanicsBySite, filters }: WorkListProps) {
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [filterSiteId, setFilterSiteId] = useState(filters.site_id ?? '');
    const [search, setSearch] = useState(filters.search ?? '');
    const [planningItemIds, setPlanningItemIds] = useState<number[]>(filters.planning_item_ids ?? []);
    const [includeIncompleteBaseline, setIncludeIncompleteBaseline] = useState(filters.include_incomplete_baseline ?? true);
    const [sortBy, setSortBy] = useState<'priority' | 'due_date' | 'due_km'>(filters.sort_by ?? 'priority');
    const [showConfirm, setShowConfirm] = useState(false);
    const [isActionPanelOpen, setIsActionPanelOpen] = useState(false);
    const [expandedItemSites, setExpandedItemSites] = useState<number[]>([]);
    const [bulkAction, setBulkAction] = useState<SiteAction['action']>('replace');
    const [bulkScheduledDate, setBulkScheduledDate] = useState(todayInputValue());
    const [activeBaselineItemId, setActiveBaselineItemId] = useState<number | null>(null);

    // Panel aksi berperilaku seperti modal: Escape menutupnya, kecuali saat dialog konfirmasi di atasnya sedang terbuka.
    useEffect(() => {
        if (!isActionPanelOpen || showConfirm) {
            return;
        }

        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsActionPanelOpen(false);
            }
        };

        window.addEventListener('keydown', closeOnEscape);

        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [isActionPanelOpen, showConfirm]);

    const selectedItems = useMemo(
        () => items.filter((item) => selectedIds.includes(item.id) && ! item.is_scheduled && item.status !== 'in_progress'),
        [items, selectedIds],
    );
    // Item yang sudah punya mekanik dan tanggal tetap ditampilkan supaya planner
    // melihat gambaran penuh, tapi tidak bisa dipilih: mengajukannya dari sini
    // akan menimpa jadwal yang sudah berjalan.
    const selectableItems = useMemo(() => items.filter((item) => !item.is_scheduled && item.status !== 'in_progress'), [items]);

    const selectedSiteIds = useMemo(
        () => Array.from(new Set(selectedItems.map((item) => item.site_id))),
        [selectedItems],
    );

    const [siteActions, setSiteActions] = useState<Record<number, SiteAction>>({});

    const form = useForm<{ groups: Array<{ site_id: number; action: SiteAction['action']; item_ids: number[]; assigned_mechanic_id: string | null; scheduled_date: string | null; reason: string | null; postpone_km: string | null }> }>({
        groups: [],
    });

    const canSubmit = ['superadmin', 'planner_area'].includes(auth.user.role);
    const groupError = (index: number, field: string): string | undefined => (form.errors as Record<string, string | undefined>)[`groups.${index}.${field}`];

    const defaultMechanicIdForSite = (siteId: number): string => {
        const mechanics = mechanicsBySite[String(siteId)] ?? [];

        return mechanics.length === 1 ? String(mechanics[0].id) : '';
    };

    const defaultSiteAction = (siteId: number): SiteAction => ({
        site_id: siteId,
        action: 'replace',
        assigned_mechanic_id: defaultMechanicIdForSite(siteId),
        scheduled_date: todayInputValue(),
        reason: '',
        postpone_km: '',
    });

    const selectedGroups = useMemo(() => selectedSiteIds.map((siteId) => {
        const siteItems = selectedItems.filter((item) => item.site_id === siteId);
        const defaultAction = siteActions[siteId] ?? defaultSiteAction(siteId);

        return {
            siteId,
            siteName: siteItems[0]?.site_name ?? 'Lokasi',
            items: siteItems,
            form: defaultAction,
        };
    }), [mechanicsBySite, selectedItems, selectedSiteIds, siteActions]);

    const updateSiteAction = (siteId: number, values: Partial<SiteAction>) => {
        setSiteActions((current) => ({
            ...current,
            [siteId]: {
                ...current[siteId],
                site_id: siteId,
                action: current[siteId]?.action ?? 'replace',
                assigned_mechanic_id: current[siteId]?.assigned_mechanic_id ?? defaultMechanicIdForSite(siteId),
                scheduled_date: current[siteId]?.scheduled_date ?? todayInputValue(),
                reason: current[siteId]?.reason ?? '',
                postpone_km: current[siteId]?.postpone_km ?? '',
                ...values,
            },
        }));
    };

    const applyBulkAction = () => {
        setSiteActions((current) => {
            const next = { ...current };

            selectedSiteIds.forEach((siteId) => {
                next[siteId] = {
                    ...defaultSiteAction(siteId),
                    ...current[siteId],
                    action: bulkAction,
                    scheduled_date: bulkScheduledDate,
                };
            });

            return next;
        });
    };

    const toggleItemSiteExpanded = (siteId: number) => {
        setExpandedItemSites((current) => current.includes(siteId) ? current.filter((id) => id !== siteId) : [...current, siteId]);
    };

    const selectedSummary = selectedSiteIds.length === 1
        ? `${selectedItems.length} item dipilih (${selectedGroups[0]?.siteName ?? 'Lokasi'})`
        : `${selectedItems.length} item dipilih dari ${selectedSiteIds.length} lokasi`;

    const toggleItem = (itemId: number) => {
        setSelectedIds((current) => current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]);
    };

    const toggleAll = () => {
        setSelectedIds((current) => current.length === selectableItems.length ? [] : selectableItems.map((item) => item.id));
    };

    const runFilters = () => {
        router.get(route('work-list.index'), {
            site_id: filterSiteId || undefined,
            search: search || undefined,
            planning_item_ids: planningItemIds.length > 0 ? planningItemIds : undefined,
            include_incomplete_baseline: includeIncompleteBaseline ? 1 : 0,
            sort_by: sortBy,
        }, { preserveState: true, preserveScroll: true, replace: true });
    };

    // Filter langsung berlaku saat diubah; pencarian menunggu pengguna berhenti mengetik.
    useDebouncedApply(runFilters, search);
    useApplyOnChange(runFilters, [filterSiteId, planningItemIds, includeIncompleteBaseline, sortBy]);

    const applyFilters = (event: FormEvent) => {
        event.preventDefault();
        runFilters();
    };

    const filterSiteName = sites.data.find((site) => String(site.id) === filterSiteId)?.name;
    const selectedItemNames = planningItems.filter((planningItem) => planningItemIds.includes(planningItem.id)).map((planningItem) => planningItem.name);
    const activeFilters: ActiveFilter[] = [
        ...(search ? [{ key: 'search', label: `Cari: "${search}"`, onRemove: () => setSearch('') }] : []),
        ...(filterSiteId ? [{ key: 'site', label: `Lokasi: ${filterSiteName ?? filterSiteId}`, onRemove: () => setFilterSiteId('') }] : []),
        ...(planningItemIds.length > 0 ? [{
            key: 'items',
            label: selectedItemNames.length <= 2 ? `Item: ${selectedItemNames.join(', ')}` : `${selectedItemNames.length} item perawatan`,
            onRemove: () => setPlanningItemIds([]),
        }] : []),
        ...(!includeIncompleteBaseline ? [{ key: 'baseline', label: 'Sembunyikan data awal belum lengkap', onRemove: () => setIncludeIncompleteBaseline(true) }] : []),
    ];
    const resetFilters = () => {
        setSearch('');
        setFilterSiteId('');
        setPlanningItemIds([]);
        setIncludeIncompleteBaseline(true);
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();

        if (selectedItems.length === 0) {
            return;
        }

        const groups = selectedGroups.map((group) => ({
            site_id: group.siteId,
            action: group.form.action,
            item_ids: group.items.map((item) => item.id),
            assigned_mechanic_id: group.form.action === 'replace' ? group.form.assigned_mechanic_id : null,
            scheduled_date: group.form.action === 'blocked' ? null : group.form.scheduled_date,
            reason: group.form.action === 'replace' ? null : group.form.reason,
            postpone_km: group.form.action === 'postpone' ? group.form.postpone_km : null,
        }));

        form.setData('groups', groups);
        setShowConfirm(true);
    };

    const confirmSubmit = () => {
        form.post(route('work-list.store'), {
            preserveScroll: true,
            // Tutup dialog supaya pesan validasi per lokasi di panel terlihat.
            onError: () => setShowConfirm(false),
            onSuccess: () => {
                setSelectedIds([]);
                setSiteActions({});
                setShowConfirm(false);
            },
        });
    };

    const confirmMessage = selectedGroups.map((group) => {
        const itemText = group.items.length === 1 ? '1 item' : `${group.items.length} item`;
        if (group.form.action === 'blocked') {
            return `${group.siteName}: ${itemText} — ${actionLabels.blocked}`;
        }

        const kmText = group.form.action === 'postpone' && group.form.postpone_km ? `, +${Number(group.form.postpone_km).toLocaleString('id-ID')} KM` : '';

        return `${group.siteName}: ${itemText} — ${actionLabels[group.form.action]} sampai ${group.form.scheduled_date || 'tanggal belum dipilih'}${kmText}`;
    }).join('\n');

    const isSelectable = (item: WorkListItem): boolean => !item.is_scheduled && item.status !== 'in_progress';
    const isSelected = (item: WorkListItem): boolean => selectedIds.includes(item.id) && isSelectable(item);
    const allSelected = selectableItems.length > 0 && selectedIds.length === selectableItems.length;

    return (
        <AuthenticatedLayout header={<h2 className="text-xl font-semibold leading-tight text-foreground">Daftar Kerja</h2>}>
            <Head title="Daftar Kerja" />

            <div className="py-8">
                <div className="mx-auto max-w-7xl space-y-6 sm:px-6 lg:px-8">
                    <section className="rounded-xl border bg-card p-5 shadow-xs">
                        <div className="space-y-1">
                            <h3 className="font-semibold text-foreground">Daftar Kerja Planner Area</h3>
                            <p className="text-sm text-muted-foreground">Pilih beberapa item dari satu atau beberapa lokasi, lalu kirim pengajuan sekaligus.</p>
                        </div>

                        <form onSubmit={applyFilters} className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
                            <div className="min-w-0">
                                <InputLabel htmlFor="site_id" value="Lokasi" className="text-xs text-muted-foreground" />
                                <Select value={filterSiteId || 'all'} onValueChange={(value) => setFilterSiteId(value === 'all' ? '' : value)}>
                                    <SelectTrigger id="site_id" className="mt-1 w-full min-w-0">
                                        <SelectValue placeholder="Semua Lokasi" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Semua Lokasi</SelectItem>
                                        {sites.data.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="min-w-0">
                                <InputLabel htmlFor="search" value="Cari plat atau nama item" className="text-xs text-muted-foreground" />
                                <div className="relative mt-1">
                                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                    <Input id="search" type="search" className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Contoh: KT 8994 atau Service B" />
                                </div>
                            </div>
                            <div className="min-w-0">
                                <InputLabel value="Item perawatan" className="text-xs text-muted-foreground" />
                                <MaintenanceItemFilter className="mt-1" items={planningItems} selectedIds={planningItemIds} onChange={setPlanningItemIds} />
                            </div>
                            <div className="min-w-0">
                                <InputLabel value="Urutkan berdasarkan" className="text-xs text-muted-foreground" />
                                <Select value={sortBy} onValueChange={(value) => setSortBy(value as 'priority' | 'due_date' | 'due_km')}>
                                    <SelectTrigger className="mt-1 w-full min-w-0">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="priority">Prioritas (PM Check/Service A/Service B dulu)</SelectItem>
                                        <SelectItem value="due_date">Tanggal jatuh tempo terdekat</SelectItem>
                                        <SelectItem value="due_km">KM jatuh tempo terdekat</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 md:col-span-2 xl:col-span-4">
                                <label className="flex items-center gap-2 text-sm text-foreground">
                                    <Checkbox checked={includeIncompleteBaseline} onCheckedChange={(checked) => setIncludeIncompleteBaseline(checked === true)} />
                                    <span>Tampilkan item dengan data awal belum lengkap</span>
                                </label>
                                <ActiveFilterChips filters={activeFilters} onReset={resetFilters} />
                            </div>
                        </form>
                    </section>

                    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                            <div>
                                <h3 className="font-semibold text-foreground">Tugas Otomatis <span className="font-normal tabular-nums text-muted-foreground">({items.length.toLocaleString('id-ID')})</span></h3>
                                <p className="text-xs text-muted-foreground">{sortDescriptions[sortBy]}</p>
                            </div>
                            <label className="flex items-center gap-2 text-sm text-muted-foreground md:hidden">
                                <Checkbox aria-label="Pilih semua item" checked={allSelected} disabled={selectableItems.length === 0} onCheckedChange={toggleAll} />
                                Pilih semua
                            </label>
                        </div>

                        <div className="hidden overflow-x-auto md:block">
                            <Table className="min-w-full text-left">
                                <TableHeader className="bg-muted/50">
                                    <TableRow>
                                        <TableHead className="w-12 px-4">
                                            <Checkbox aria-label="Pilih semua item" checked={allSelected} disabled={selectableItems.length === 0} onCheckedChange={toggleAll} />
                                        </TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Unit & Item</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jatuh Tempo</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Status</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Penugasan</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {items.map((item) => (
                                        <TableRow key={item.id} data-state={isSelected(item) ? 'selected' : undefined} className={cn(isSelected(item) && 'bg-brand-soft/60 hover:bg-brand-soft/60 data-[state=selected]:bg-brand-soft/60')}>
                                            <TableCell className="px-4 py-3 align-top">
                                                <Checkbox aria-label={`Pilih ${item.plate_number} ${item.item_name}`} checked={isSelected(item)} disabled={!isSelectable(item)} onCheckedChange={() => toggleItem(item.id)} />
                                            </TableCell>
                                            <TableCell className="px-3 py-3 align-top">
                                                <div className="flex items-start gap-3">
                                                    <ItemIcon itemName={item.item_name} />
                                                    <div className="min-w-0">
                                                        <p className="font-semibold leading-tight text-foreground">{item.plate_number}</p>
                                                        <p className="mt-0.5 text-sm text-foreground">{item.item_name}</p>
                                                        <p className="mt-0.5 text-xs text-muted-foreground">{item.site_name} · KM saat ini: {item.current_odo.toLocaleString('id-ID')}</p>
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap px-3 py-3 align-top text-sm text-muted-foreground">{item.baseline_missing ? '-' : dueSummary(item.due_date, item.due_km).replace(/^Jatuh tempo /, '')}</TableCell>
                                            <TableCell className="px-3 py-3 align-top"><BadgeRow badges={workListBadges(item, false)} /></TableCell>
                                            <TableCell className="px-3 py-3 align-top">
                                                {item.is_scheduled ? (
                                                    <>
                                                        <StatusBadge tone="info">{item.assigned_mechanic_name ?? 'Mekanik'} — {item.scheduled_date}</StatusBadge>
                                                        <p className="mt-1 text-xs text-muted-foreground">Ubah lewat Perintah Kerja.</p>
                                                    </>
                                                ) : (
                                                    <span className="text-sm text-muted-foreground">Belum ditugaskan</span>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                    {items.length === 0 && (
                                        <TableRow>
                                            <TableCell colSpan={5} className="px-4 py-12 text-center text-sm text-muted-foreground">Belum ada item aktif untuk filter ini.</TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        <ul className="divide-y md:hidden">
                            {items.map((item) => (
                                <li key={item.id} className={cn('space-y-3 p-4', isSelected(item) && 'bg-brand-soft/60')}>
                                    <ItemHeading
                                        itemName={item.item_name}
                                        plate={item.plate_number}
                                        subtitle={`${item.site_name} · KM saat ini: ${item.current_odo.toLocaleString('id-ID')}`}
                                        menu={<Checkbox className="mt-1" aria-label={`Pilih ${item.plate_number} ${item.item_name}`} checked={isSelected(item)} disabled={!isSelectable(item)} onCheckedChange={() => toggleItem(item.id)} />}
                                    />
                                    <div className="space-y-1 text-sm">
                                        <p className="font-medium text-foreground">{item.item_name}</p>
                                        {!item.baseline_missing && <p className="text-xs text-muted-foreground">{dueSummary(item.due_date, item.due_km)}</p>}
                                    </div>
                                    <BadgeRow badges={workListBadges(item, true)} />
                                    {item.is_scheduled && <p className="text-xs text-muted-foreground">Sudah dijadwalkan. Ubah lewat Perintah Kerja.</p>}
                                </li>
                            ))}
                            {items.length === 0 && <li className="px-4 py-12 text-center text-sm text-muted-foreground">Belum ada item aktif untuk filter ini.</li>}
                        </ul>
                    </section>

                    <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-5 shadow-xs dark:border-amber-500/40 dark:bg-amber-500/10">
                        <div>
                            <h3 className="font-semibold text-foreground">Data Awal Belum Diisi <span className="font-normal tabular-nums text-muted-foreground">({baselineItems.length.toLocaleString('id-ID')})</span></h3>
                            <p className="mt-1 text-sm text-muted-foreground">Item manual, terpisah dari tugas otomatis dan tidak dianggap jatuh tempo/terlambat. Tetap dikecualikan dari pemicu normal, Proyeksi, dan penjadwal sampai penggantian selesai.</p>
                        </div>

                        <div className="mt-4 grid gap-3 lg:grid-cols-2">
                            {baselineItems.map((item) => {
                                const mechanics = mechanicsBySite[String(item.site_id)] ?? [];
                                const defaultMechanic = mechanics.length === 1 ? mechanics[0] : null;

                                return (
                                    <article key={item.id} className="space-y-3 rounded-xl border bg-card p-4">
                                        <ItemHeading itemName={item.item_name} plate={item.plate_number} subtitle={`${item.site_name} · KM ${item.current_odo.toLocaleString('id-ID')}`} />
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <p className="text-sm font-medium text-foreground">{item.item_name}</p>
                                            <StatusBadge tone="neutral">Data awal belum diisi</StatusBadge>
                                        </div>

                                        {canSubmit && activeBaselineItemId !== item.id && (
                                            <div className="border-t pt-3">
                                                <Button type="button" variant="secondary" size="sm" className="w-full" onClick={() => setActiveBaselineItemId(item.id)}>Ajukan Penggantian</Button>
                                            </div>
                                        )}

                                        {activeBaselineItemId === item.id && (
                                            <ReplaceForm
                                                workOrderId={item.work_order_id}
                                                itemId={item.id}
                                                itemName={item.item_name}
                                                defaultReason={null}
                                                mechanics={mechanics}
                                                assignedMechanicId={defaultMechanic?.id ?? null}
                                                scheduledDate={defaultMechanic ? todayInputValue() : null}
                                                showPlannedDate={false}
                                                onCancel={() => setActiveBaselineItemId(null)}
                                                onSuccess={() => setActiveBaselineItemId(null)}
                                            />
                                        )}

                                        {!canSubmit && <p className="text-xs text-muted-foreground">Pengajuan dilakukan oleh Planner Area atau Superadmin.</p>}
                                    </article>
                                );
                            })}

                            {baselineItems.length === 0 && <p className="text-sm text-muted-foreground">Tidak ada item dengan data awal kosong untuk filter ini.</p>}
                        </div>
                    </section>

                    {selectedItems.length > 0 && !isActionPanelOpen && (
                        <SelectionBar
                            summary={selectedSummary}
                            hint="Pilihan kamu tetap aman sampai dikirim."
                            continueLabel="Lanjutkan →"
                            onContinue={() => setIsActionPanelOpen(true)}
                            onClear={() => setSelectedIds([])}
                        />
                    )}

                    {selectedItems.length > 0 && isActionPanelOpen && (
                        <>
                            <button type="button" aria-label="Tutup panel pengajuan" className="fixed inset-0 z-30 bg-black/40" onClick={() => setIsActionPanelOpen(false)} />
                            <form onSubmit={submit} className="fixed inset-x-0 bottom-0 z-40 max-h-[90vh] overflow-hidden rounded-t-2xl border bg-background shadow-2xl">
                                <div className="mx-auto max-w-5xl">
                                    <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
                                        <div className="space-y-2">
                                            <h3 className="text-lg font-semibold text-foreground">Kirim pengajuan</h3>
                                            {selectedSiteIds.length === 1 ? (
                                                <p className="text-sm text-muted-foreground">{selectedSummary}</p>
                                            ) : (
                                                <p className="text-sm font-medium text-foreground">{selectedItems.length} item dari {selectedSiteIds.length} lokasi berbeda — diproses terpisah per lokasi.</p>
                                            )}
                                            {selectedSiteIds.length > 8 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">Kamu memilih item dari {selectedSiteIds.length} lokasi. Pertimbangkan untuk memilih lebih sedikit lokasi sekaligus agar lebih mudah diperiksa sebelum kirim.</p>}
                                            {!canSubmit && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">Akun ini hanya untuk supervisi. Pengiriman pengajuan dilakukan oleh Planner Area atau Superadmin.</p>}
                                        </div>
                                        <Button type="button" variant="ghost" size="icon" aria-label="Tutup panel pengajuan" onClick={() => setIsActionPanelOpen(false)}><X /></Button>
                                    </div>

                                    <div className="max-h-[70vh] overflow-y-auto p-5">
                                        <div className="grid gap-4">
                                            {selectedSiteIds.length > 1 && (
                                                <div className="rounded-lg border border-brand/30 bg-brand-soft/50 p-4">
                                                    <div className="mb-3">
                                                        <h4 className="font-semibold text-foreground">Terapkan ke Semua Lokasi</h4>
                                                        <p className="text-sm text-muted-foreground">Isi aksi dan tanggal yang sama ke semua form di bawah. Mekanik, KM tunda, dan alasan tetap diisi per lokasi.</p>
                                                    </div>
                                                    <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
                                                        <div className="min-w-0">
                                                            <InputLabel value="Aksi" className="text-xs text-muted-foreground" />
                                                            <Select value={bulkAction} onValueChange={(value) => setBulkAction(value as SiteAction['action'])}>
                                                                <SelectTrigger className="mt-1 w-full min-w-0">
                                                                    <SelectValue />
                                                                </SelectTrigger>
                                                                <SelectContent>
                                                                    <SelectItem value="replace">Ajukan Ganti</SelectItem>
                                                                    <SelectItem value="postpone">Tunda</SelectItem>
                                                                    <SelectItem value="blocked">Blokir</SelectItem>
                                                                </SelectContent>
                                                            </Select>
                                                        </div>
                                                        <div className="min-w-0">
                                                            <InputLabel value={bulkAction === 'postpone' ? 'Jatuh tempo baru' : 'Tanggal rencana'} className="text-xs text-muted-foreground" />
                                                            <Input className="mt-1" type="date" disabled={bulkAction === 'blocked'} min={bulkAction === 'postpone' ? todayInputValue() : undefined} value={bulkScheduledDate} onChange={(event) => setBulkScheduledDate(event.target.value)} />
                                                        </div>
                                                        <Button type="button" variant="outline" onClick={applyBulkAction}>Terapkan ke semua</Button>
                                                    </div>
                                                </div>
                                            )}
                                            {selectedGroups.map((group, groupIndex) => {
                                                const isExpanded = expandedItemSites.includes(group.siteId);
                                                const visibleItems = isExpanded ? group.items : group.items.slice(0, 4);
                                                const hiddenCount = group.items.length - visibleItems.length;

                                                return (
                                                    <div key={group.siteId} className="rounded-lg border p-4">
                                                        <div className="mb-3 flex items-baseline gap-2">
                                                            <h4 className="font-semibold text-foreground">{group.siteName}</h4>
                                                            <span className="text-sm text-muted-foreground">({group.items.length} item)</span>
                                                        </div>

                                                        <div className="mb-4 rounded-lg bg-muted/40 p-3">
                                                            <p className="mb-2 text-sm font-medium text-foreground">Item yang dipilih:</p>
                                                            <ul className="space-y-1 text-sm text-muted-foreground">
                                                                {visibleItems.map((item) => <li key={item.id}>{item.plate_number} — {item.item_name}</li>)}
                                                            </ul>
                                                            {hiddenCount > 0 && (
                                                                <Button type="button" variant="link" className="mt-2 h-auto p-0 text-sm" onClick={() => toggleItemSiteExpanded(group.siteId)}>
                                                                    dan {hiddenCount} lainnya
                                                                </Button>
                                                            )}
                                                            {isExpanded && group.items.length > 4 && (
                                                                <Button type="button" variant="link" className="mt-2 h-auto p-0 text-sm" onClick={() => toggleItemSiteExpanded(group.siteId)}>
                                                                    Tampilkan lebih sedikit
                                                                </Button>
                                                            )}
                                                        </div>

                                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                                                            <div className="min-w-0">
                                                                <InputLabel value="Aksi" className="text-xs text-muted-foreground" />
                                                                <Select value={group.form.action} onValueChange={(value) => updateSiteAction(group.siteId, { action: value as SiteAction['action'] })}>
                                                                    <SelectTrigger className="mt-1 w-full min-w-0">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        <SelectItem value="replace">Ajukan Ganti</SelectItem>
                                                                        <SelectItem value="postpone">Tunda</SelectItem>
                                                                        <SelectItem value="blocked">Blokir</SelectItem>
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>
                                                            {group.form.action === 'replace' && (
                                                                <div className="min-w-0">
                                                                    <InputLabel value="Mekanik" className="text-xs text-muted-foreground" />
                                                                    <Select value={group.form.assigned_mechanic_id || 'none'} onValueChange={(value) => updateSiteAction(group.siteId, { assigned_mechanic_id: value === 'none' ? '' : value })}>
                                                                        <SelectTrigger className="mt-1 w-full min-w-0">
                                                                            <SelectValue placeholder="Pilih mekanik" />
                                                                        </SelectTrigger>
                                                                        <SelectContent>
                                                                            <SelectItem value="none">Pilih mekanik</SelectItem>
                                                                            {(mechanicsBySite[String(group.siteId)] ?? []).map((mechanic) => <SelectItem key={mechanic.id} value={String(mechanic.id)}>{mechanic.name}</SelectItem>)}
                                                                        </SelectContent>
                                                                    </Select>
                                                                </div>
                                                            )}
                                                            {group.form.action !== 'blocked' && (
                                                                <div className="min-w-0">
                                                                    <InputLabel value={group.form.action === 'replace' ? 'Tanggal rencana' : 'Jatuh tempo baru'} className="text-xs text-muted-foreground" />
                                                                    <Input className="mt-1" type="date" min={group.form.action === 'postpone' ? todayInputValue() : undefined} value={group.form.scheduled_date} onChange={(event) => updateSiteAction(group.siteId, { scheduled_date: event.target.value })} />
                                                                    <InputError className="mt-1" message={groupError(groupIndex, 'scheduled_date')} />
                                                                </div>
                                                            )}
                                                            {group.form.action === 'postpone' && (
                                                                <div className="min-w-0">
                                                                    <InputLabel value="Tunda berapa KM" className="text-xs text-muted-foreground" />
                                                                    <Input className="mt-1" type="number" min={1} inputMode="numeric" placeholder="mis. 2000" value={group.form.postpone_km} onChange={(event) => updateSiteAction(group.siteId, { postpone_km: event.target.value })} />
                                                                    <p className="mt-1 text-xs text-muted-foreground">Ditambahkan ke KM jatuh tempo, atau ke KM saat ini kalau unit sudah melewatinya.</p>
                                                                    <InputError className="mt-1" message={groupError(groupIndex, 'postpone_km')} />
                                                                </div>
                                                            )}
                                                            {group.form.action === 'replace' && <InputError className="md:col-span-3" message={groupError(groupIndex, 'assigned_mechanic_id')} />}
                                                        </div>
                                                        {group.form.action !== 'replace' && (
                                                            <div className="mt-3">
                                                                <InputLabel value={group.form.action === 'postpone' ? 'Alasan penundaan' : 'Alasan terhambat'} className="text-xs text-muted-foreground" />
                                                                <Textarea className="mt-1" rows={2} value={group.form.reason} onChange={(event) => updateSiteAction(group.siteId, { reason: event.target.value })} placeholder={group.form.action === 'postpone' ? 'mis. Unit sedang dipakai proyek sampai akhir bulan' : 'mis. Suku cadang belum tersedia'} />
                                                                <InputError className="mt-1" message={groupError(groupIndex, 'reason')} />
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <InputError className="mt-3" message={form.errors.groups} />
                                        <div className="mt-5 flex flex-wrap justify-end gap-2">
                                            <Button type="button" variant="outline" onClick={() => setSelectedIds([])}>Batal pilih</Button>
                                            <Button disabled={!canSubmit || form.processing} type="submit">{selectedSiteIds.length > 1 ? `Kirim ${selectedSiteIds.length} pengajuan` : 'Kirim pengajuan'}</Button>
                                        </div>
                                    </div>
                                </div>
                            </form>
                        </>
                    )}
                </div>
            </div>

            <ConfirmDialog
                show={showConfirm}
                title="Periksa pengajuan"
                message={confirmMessage || 'Kirim pengajuan yang dipilih?'}
                confirmLabel="Kirim sekarang"
                processing={form.processing}
                onCancel={() => setShowConfirm(false)}
                onConfirm={confirmSubmit}
            />
        </AuthenticatedLayout>
    );
}

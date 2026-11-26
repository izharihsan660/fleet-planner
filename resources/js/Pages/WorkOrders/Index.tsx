import ConfirmDialog from '@/Components/ConfirmDialog';
import { ActiveFilter, ActiveFilterChips, FilterToggleButton, useApplyOnChange, useDebouncedApply } from '@/Components/FilterControls';
import { BadgeRow, dueSummary, ItemFacts, ItemHeading } from '@/Components/MaintenanceItemSummary';
import MaintenanceItemFilter from '@/Components/MaintenanceItemFilter';
import PrimaryButton from '@/Components/PrimaryButton';
import SecondaryButton from '@/Components/SecondaryButton';
import UnitFilterCombobox from '@/Components/UnitFilterCombobox';
import { BlockedItemForm, CompleteItemForm, PostponeForm, ReplaceForm } from '@/Components/WorkOrderItemActionForms';
import { Button } from '@/Components/ui/button';
import { Card, CardContent } from '@/Components/ui/card';
import { Checkbox } from '@/Components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/Components/ui/dropdown-menu';
import { Input } from '@/Components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { cn } from '@/lib/utils';
import { BoardItemBadge, PageProps, PaginatedCollection, PlanningItem, Site, Unit, User, WorkOrderBoardItem, WorkOrderPreviewItem } from '@/types';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { ArrowUpRight, Ellipsis, Inbox, Layers, Search } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';

interface ResourceCollection<T> {
    data: T[];
}

/**
 * Warna aksen kolom mengikuti tone StatusBadge (lihat docs/UI-UX-Reference.md §9.2).
 * Merah sengaja tidak dipakai: merah khusus untuk badge Terlambat.
 */
const columns = [
    { key: 'upcoming', label: 'Akan Datang', accentClass: 'border-t-slate-400 dark:border-t-slate-500', dotClass: 'bg-slate-400' },
    { key: 'preparation', label: 'Ancang-ancang', accentClass: 'border-t-amber-400 dark:border-t-amber-500', dotClass: 'bg-amber-400' },
    { key: 'open', label: 'Menunggu', accentClass: 'border-t-sky-500', dotClass: 'bg-sky-500' },
    { key: 'in_progress', label: 'Sedang Dikerjakan', accentClass: 'border-t-brand', dotClass: 'bg-brand' },
    { key: 'complete', label: 'Selesai', accentClass: 'border-t-emerald-500', dotClass: 'bg-emerald-500' },
] as const;


type ColumnKey = (typeof columns)[number]['key'];

type EmptyColumnConfig = {
    title: string;
    description: string;
    action?: {
        label: string;
        targetColumn: ColumnKey;
    };
};

type BoardColumns = {
    upcoming: PaginatedCollection<WorkOrderPreviewItem>;
    preparation: PaginatedCollection<WorkOrderPreviewItem>;
    open: PaginatedCollection<WorkOrderBoardItem>;
    in_progress: PaginatedCollection<WorkOrderBoardItem>;
    complete: PaginatedCollection<WorkOrderBoardItem>;
};

const columnPageParam: Record<ColumnKey, string> = {
    upcoming: 'upcoming_page',
    preparation: 'preparation_page',
    open: 'open_page',
    in_progress: 'in_progress_page',
    complete: 'complete_page',
};

const emptyColumnConfig: Record<ColumnKey, EmptyColumnConfig> = {
    upcoming: {
        title: 'Belum ada tugas Akan Datang',
        description: 'Belum ada tugas perawatan yang masuk periode Akan Datang untuk filter ini.',
    },
    preparation: {
        title: 'Belum ada tugas Ancang-ancang',
        description: 'Tugas akan muncul saat jadwal atau KM memasuki batas ancang-ancang.',
    },
    open: {
        title: 'Belum ada pekerjaan yang perlu ditindak',
        description: 'Pekerjaan muncul di sini saat sudah waktunya dikerjakan, menunggu persetujuan, atau menunggu part.',
    },
    in_progress: {
        title: 'Belum ada pekerjaan yang sedang dikerjakan',
        description: 'Pekerjaan pindah ke sini saat mekanik sudah mulai mengerjakannya sesuai tanggal rencana.',
        action: {
            label: 'Lihat kolom Menunggu',
            targetColumn: 'open',
        },
    },
    complete: {
        title: 'Belum ada pekerjaan yang selesai',
        description: 'Pekerjaan yang sudah dituntaskan mekanik akan tercatat di sini.',
    },
};

function appendColumn<T extends { id: number }>(previous: PaginatedCollection<T>, next: PaginatedCollection<T>): PaginatedCollection<T> {
    const seenIds = new Set(previous.data.map((entry) => entry.id));

    return {
        ...next,
        data: [...previous.data, ...next.data.filter((entry) => !seenIds.has(entry.id))],
    };
}

const dueTone = {
    green: 'safe',
    yellow: 'warning',
    red: 'danger',
} as const;

function selectValue(value: string): string {
    return value || 'all';
}

function filterValue(value: string): string {
    return value === 'all' ? '' : value;
}

function AssignMechanicForm({ item, mechanics, onCancel }: { item: WorkOrderBoardItem; mechanics: User[]; onCancel: () => void }) {
    const form = useForm({
        assigned_mechanic_id: item.assigned_mechanic_id?.toString() ?? '',
        scheduled_date: item.scheduled_date ?? '',
    });
    const [showConfirm, setShowConfirm] = useState(false);
    const selectedMechanic = mechanics.find((mechanic) => mechanic.id.toString() === form.data.assigned_mechanic_id);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        setShowConfirm(true);
    };
    const confirm = () => form.post(route('work-orders.items.assign', [item.work_order_id, item.id]), { onSuccess: onCancel, onFinish: () => setShowConfirm(false), preserveScroll: true });

    return (
        <>
            <form onSubmit={submit} className="mt-3 space-y-3 rounded-lg border bg-muted/40 p-3">
                <Select value={selectValue(form.data.assigned_mechanic_id)} onValueChange={(value) => form.setData('assigned_mechanic_id', filterValue(value))}>
                    <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pilih mekanik" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Pilih mekanik</SelectItem>
                        {mechanics.map((mechanic) => (
                            <SelectItem key={mechanic.id} value={mechanic.id.toString()}>
                                {mechanic.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {form.errors.assigned_mechanic_id && <p className="text-xs text-destructive">{form.errors.assigned_mechanic_id}</p>}
                <Input type="date" value={form.data.scheduled_date} onChange={(event) => form.setData('scheduled_date', event.target.value)} />
                {form.errors.scheduled_date && <p className="text-xs text-destructive">{form.errors.scheduled_date}</p>}
                <div className="flex gap-2">
                    <PrimaryButton disabled={form.processing}>Simpan</PrimaryButton>
                    <SecondaryButton type="button" onClick={onCancel}>Batal</SecondaryButton>
                </div>
            </form>
            <ConfirmDialog show={showConfirm} message={`Jadwalkan ${item.item_name} (${item.unit_plate}) pada ${form.data.scheduled_date || '-'} dengan penanggung jawab ${selectedMechanic?.name ?? '-'}?`} processing={form.processing} onCancel={() => setShowConfirm(false)} onConfirm={confirm} />
        </>
    );
}

function PreviewCard({ item, mechanics, canCreate }: { item: WorkOrderPreviewItem; mechanics: User[]; canCreate: boolean }) {
    const form = useForm({ assigned_mechanic_id: '', scheduled_date: '' });
    const [showConfirm, setShowConfirm] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const siteMechanics = mechanics.filter((mechanic) => mechanic.site_id === item.site_id);
    const createTask = () => form.post(route('unit-plannings.create-work-order', item.id), { preserveScroll: true, onSuccess: () => { form.reset(); setShowForm(false); }, onFinish: () => setShowConfirm(false) });

    const badges: BoardItemBadge[] = [
        ...(item.due ? [{ key: 'due', tone: dueTone[item.due.level], label: item.due.label }] : []),
        ...(item.approval_status === 'pending_create' ? [{ key: 'waiting_approval', tone: 'info' as const, label: 'Menunggu Persetujuan' }] : []),
        ...(item.approval_status === 'rejected' ? [{ key: 'rejected', tone: 'rejected' as const, label: 'Ditolak' }] : []),
        ...(item.is_priority ? [{ key: 'priority', tone: 'priority' as const, label: 'Prioritas' }] : []),
    ];

    return (
        <Card className="gap-0 py-0 shadow-xs">
            <CardContent className="space-y-3 p-4">
                <ItemHeading itemName={item.planning_item_name} plate={item.unit_plate} subtitle={item.site_name ?? ''} />
                <ItemFacts itemName={item.planning_item_name} dueText={dueSummary(item.next_due_date, item.next_due_km)} />
                <BadgeRow badges={badges} />
                {canCreate && item.approval_status !== 'pending_create' && !showForm && (
                    <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setShowForm(true)}>Buat Tugas Sekarang</Button>
                )}
                {showForm && (
                    <form onSubmit={(event) => { event.preventDefault(); setShowConfirm(true); }} className="space-y-3 rounded-lg border bg-muted/40 p-3">
                        <select required value={form.data.assigned_mechanic_id} onChange={(event) => form.setData('assigned_mechanic_id', event.target.value)} className="w-full rounded-lg border-border bg-background p-2 text-sm shadow-xs focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring">
                            <option value="" disabled>Pilih mekanik penanggung jawab</option>
                            {siteMechanics.map((mechanic) => <option key={mechanic.id} value={mechanic.id}>{mechanic.name}</option>)}
                        </select>
                        {form.errors.assigned_mechanic_id && <p className="text-xs text-destructive">{form.errors.assigned_mechanic_id}</p>}
                        <Input type="date" required value={form.data.scheduled_date} onChange={(event) => form.setData('scheduled_date', event.target.value)} />
                        {form.errors.scheduled_date && <p className="text-xs text-destructive">{form.errors.scheduled_date}</p>}
                        <div className="flex gap-2">
                            <PrimaryButton disabled={form.processing}>Ajukan</PrimaryButton>
                            <SecondaryButton type="button" onClick={() => setShowForm(false)}>Batal</SecondaryButton>
                        </div>
                    </form>
                )}
            </CardContent>
            <ConfirmDialog show={showConfirm} message={`Buat Tugas Sekarang untuk ${item.unit_plate} - ${item.planning_item_name}?`} processing={form.processing} onCancel={() => setShowConfirm(false)} onConfirm={createTask} />
        </Card>
    );
}

type ItemFormType = 'replace' | 'postpone' | 'blocked' | 'complete' | 'assign';

function BoardItemCard({ item, mechanics, canAssign, canSubmitActions, canCondition, activeForm, setActiveForm }: { item: WorkOrderBoardItem; mechanics: User[]; canAssign: boolean; canSubmitActions: boolean; canCondition: boolean; activeForm: { itemId: number; type: ItemFormType } | null; setActiveForm: (form: { itemId: number; type: ItemFormType } | null) => void }) {
    const isOpenForm = (type: ItemFormType) => activeForm?.itemId === item.id && activeForm.type === type;
    const toggleForm = (type: ItemFormType) => setActiveForm(isOpenForm(type) ? null : { itemId: item.id, type });
    const closeForm = () => setActiveForm(null);
    const actionsLocked = item.unit_breakdown;
    const lockedMessage = 'Unit sedang rusak. Input KM baru dan isi part yang diganti sebelum melanjutkan.';
    const canSubmitNewAction = canSubmitActions && !item.baseline_missing && ['on_hold', 'blocked', 'overdue'].includes(item.status);
    const canResubmitRejected = canSubmitActions && !item.baseline_missing && item.status === 'rejected' && ['replace', 'postpone'].includes(item.action ?? '');
    const canMarkWaitingPart = canCondition && !item.baseline_missing && ['on_hold', 'in_progress', 'overdue'].includes(item.status);
    const canComplete = canCondition && !item.baseline_missing && item.phase === 'in_progress';
    const canSchedule = canAssign && item.can_schedule;

    const badges: BoardItemBadge[] = [
        ...item.badges,
        ...(item.is_priority ? [{ key: 'priority', tone: 'priority' as const, label: 'Prioritas' }] : []),
    ];

    /**
     * Satu aksi utama per kartu, dipilih menurut urutan tahap kerja. Aksi lain
     * yang sah untuk item ini dipindah ke menu ⋯ supaya kartu tidak penuh tombol.
     */
    type CardAction = { key: ItemFormType; label: string };
    const availableActions: CardAction[] = actionsLocked || item.baseline_missing
        ? []
        : [
            ...(canComplete ? [{ key: 'complete' as const, label: 'Selesaikan' }] : []),
            ...(canSubmitNewAction ? [{ key: 'replace' as const, label: 'Ajukan Penggantian' }, { key: 'postpone' as const, label: 'Ajukan Penundaan' }] : []),
            ...(canResubmitRejected && item.action === 'replace' ? [{ key: 'replace' as const, label: 'Ajukan Ulang Penggantian' }] : []),
            ...(canResubmitRejected && item.action === 'postpone' ? [{ key: 'postpone' as const, label: 'Ajukan Ulang Penundaan' }] : []),
            ...(canSchedule ? [{ key: 'assign' as const, label: item.scheduled_date ? 'Ubah Jadwal' : 'Jadwalkan' }] : []),
            ...(canMarkWaitingPart && item.status !== 'blocked' ? [{ key: 'blocked' as const, label: 'Tandai Menunggu Suku Cadang' }] : []),
        ];
    const [primaryAction, ...secondaryActions] = availableActions;
    const detailHref = route('work-orders.show', item.work_order_id);

    const menu = (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="-mr-1 -mt-1 shrink-0 text-muted-foreground" aria-label={`Aksi lain untuk ${item.unit_plate} - ${item.item_name}`}>
                    <Ellipsis />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
                {secondaryActions.map((action) => (
                    <DropdownMenuItem key={action.key + action.label} onSelect={() => toggleForm(action.key)}>{action.label}</DropdownMenuItem>
                ))}
                {secondaryActions.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem asChild>
                    <Link href={detailHref}>Rincian Perintah Kerja</Link>
                </DropdownMenuItem>
                {item.unit_id !== null && (
                    <DropdownMenuItem asChild>
                        <Link href={route('units.history', item.unit_id)}>Riwayat Unit</Link>
                    </DropdownMenuItem>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    return (
        <Card className="gap-0 py-0 shadow-xs transition hover:border-ring/40 hover:shadow-sm">
            <CardContent className="space-y-3 p-4">
                <ItemHeading itemName={item.item_name} plate={item.unit_plate} subtitle={item.site_name ?? ''} menu={menu} />
                <ItemFacts itemName={item.item_name} dueText={dueSummary(item.due_date, item.due_km)} />
                <BadgeRow badges={badges} />
                {item.other_active_items_count > 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>Unit ini juga punya {item.other_active_items_count} item lain yang perlu ditindak</span>
                    </p>
                )}
                {actionsLocked && (canSubmitNewAction || canResubmitRejected || canMarkWaitingPart || canComplete) && (
                    <p className="text-xs font-medium text-destructive">{lockedMessage}</p>
                )}
                <div className="flex items-center gap-2 border-t pt-3">
                    {item.baseline_missing && (
                        <Button asChild variant="secondary" size="sm" className="min-w-0 flex-1">
                            <Link href={detailHref}><span className="truncate">Isi data awal</span></Link>
                        </Button>
                    )}
                    {!item.baseline_missing && primaryAction && (
                        <Button type="button" variant={primaryAction.key === 'complete' ? 'default' : 'secondary'} size="sm" className="min-w-0 flex-1" onClick={() => toggleForm(primaryAction.key)} title={primaryAction.label}>
                            <span className="truncate">{primaryAction.label}</span>
                        </Button>
                    )}
                    {!item.baseline_missing && !primaryAction ? (
                        <Button asChild variant="outline" size="sm" className="flex-1">
                            <Link href={detailHref}>Rincian <ArrowUpRight data-icon="inline-end" /></Link>
                        </Button>
                    ) : (
                        <Button asChild variant="outline" size="icon-sm" title="Rincian">
                            <Link href={detailHref} aria-label={`Rincian ${item.unit_plate} - ${item.item_name}`}><ArrowUpRight /></Link>
                        </Button>
                    )}
                </div>
                {!actionsLocked && (
                    <>
                        {isOpenForm('replace') && <ReplaceForm workOrderId={item.work_order_id} itemId={item.id} itemName={item.item_name} defaultReason={item.reason} mechanics={mechanics.filter((mechanic) => mechanic.site_id === item.site_id)} assignedMechanicId={item.assigned_mechanic_id} scheduledDate={item.scheduled_date} stacked onCancel={closeForm} />}
                        {isOpenForm('postpone') && <PostponeForm workOrderId={item.work_order_id} itemId={item.id} itemName={item.item_name} defaultReason={item.reason} defaultDueKm={item.new_due_km ?? item.due_km} defaultDueDate={item.new_due_date ?? item.due_date} stacked onCancel={closeForm} />}
                        {isOpenForm('blocked') && <BlockedItemForm itemId={item.id} itemName={item.item_name} onCancel={closeForm} />}
                        {isOpenForm('complete') && <CompleteItemForm workOrderId={item.work_order_id} itemId={item.id} itemName={item.item_name} currentOdo={item.unit_current_odo} stacked onCancel={closeForm} onSuccess={closeForm} />}
                        {isOpenForm('assign') && <AssignMechanicForm item={item} mechanics={mechanics.filter((mechanic) => mechanic.site_id === item.site_id)} onCancel={closeForm} />}
                    </>
                )}
            </CardContent>
        </Card>
    );
}

function EmptyColumn({ config, onNavigate }: { config: EmptyColumnConfig; onNavigate: (column: ColumnKey) => void }) {
    const action = config.action;

    return (
        <div className="rounded-xl border border-dashed bg-background/60 p-6 text-center">
            <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted">
                <Inbox className="size-5 text-muted-foreground" />
            </div>
            <p className="mt-3 text-sm font-medium text-foreground">{config.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{config.description}</p>
            {action && (
                <Button type="button" variant="link" className="mt-3 h-auto p-0 text-xs" onClick={() => onNavigate(action.targetColumn)}>
                    {action.label}
                </Button>
            )}
        </div>
    );
}

export default function Index({ boardColumns, sites, units, mechanics, planningItems, filters, canCreateUpcomingTask, canAssignMechanic, canSubmitItemActions, canConditionItems }: PageProps<{ boardColumns: BoardColumns; sites: ResourceCollection<Site>; units: ResourceCollection<Unit>; mechanics: User[]; planningItems: PlanningItem[]; filters: { search: string; site_id: string; status: string; unit_id: string; assignee_id: string; planning_item_ids: number[]; include_incomplete_baseline: boolean; sort_by: 'priority' | 'due_date' | 'due_km' }; canCreateUpcomingTask: boolean; canAssignMechanic: boolean; canSubmitItemActions: boolean; canConditionItems: boolean }>) {
    const [visibleColumns, setVisibleColumns] = useState(boardColumns);
    const [search, setSearch] = useState(filters.search ?? '');
    const [siteId, setSiteId] = useState(filters.site_id ?? '');
    const [status, setStatus] = useState(filters.status ?? '');
    const [unitId, setUnitId] = useState(filters.unit_id ?? '');
    const [planningItemIds, setPlanningItemIds] = useState<number[]>(filters.planning_item_ids ?? []);
    const [assigneeId, setAssigneeId] = useState(filters.assignee_id ?? '');
    const [includeIncompleteBaseline, setIncludeIncompleteBaseline] = useState(filters.include_incomplete_baseline ?? true);
    const [sortBy, setSortBy] = useState<'priority' | 'due_date' | 'due_km'>(filters.sort_by ?? 'priority');
    const [activeForm, setActiveForm] = useState<{ itemId: number; type: ItemFormType } | null>(null);
    const [highlightedColumn, setHighlightedColumn] = useState<ColumnKey | null>(null);
    const [mobileColumn, setMobileColumn] = useState<ColumnKey>('open');
    const mobileColumnPicker = useRef<HTMLDivElement | null>(null);

    const isLoadingMore = useRef(false);
    const columnRefs = useRef<Partial<Record<ColumnKey, HTMLElement | null>>>({});
    const highlightTimer = useRef<number | null>(null);
    const appliedSearch = filters.search ?? '';

    useEffect(() => {
        if (isLoadingMore.current) {
            isLoadingMore.current = false;

            return;
        }

        setVisibleColumns(boardColumns);
    }, [boardColumns]);

    useEffect(() => {
        const picker = mobileColumnPicker.current;
        const selectedChip = picker?.querySelector<HTMLElement>('[aria-pressed="true"]');

        // Geser horizontal saja; scrollIntoView ikut menggulir halaman secara vertikal.
        if (picker && selectedChip) {
            picker.scrollLeft = selectedChip.offsetLeft - (picker.clientWidth - selectedChip.offsetWidth) / 2;
        }
    }, [mobileColumn]);

    useEffect(() => () => {
        if (highlightTimer.current !== null) {
            window.clearTimeout(highlightTimer.current);
        }
    }, []);

    const focusColumn = (column: ColumnKey) => {
        const element = columnRefs.current[column];

        if (!element) {
            return;
        }

        if (highlightTimer.current !== null) {
            window.clearTimeout(highlightTimer.current);
        }

        setMobileColumn(column);
        setHighlightedColumn(column);
        element.focus({ preventScroll: true });
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });

        highlightTimer.current = window.setTimeout(() => {
            setHighlightedColumn(null);
            highlightTimer.current = null;
        }, 2500);
    };

    const filterQuery = (overrides: Record<string, unknown> = {}) => ({
        search: search || undefined,
        site_id: siteId || undefined,
        status: status || undefined,
        unit_id: unitId || undefined,
        assignee_id: assigneeId || undefined,
        planning_item_ids: planningItemIds.length > 0 ? planningItemIds : undefined,
        include_incomplete_baseline: includeIncompleteBaseline ? 1 : 0,
        sort_by: sortBy,
        ...overrides,
    });

    const applyFilters = () => {
        router.get(route('work-orders.index'), filterQuery(), {
            only: ['boardColumns', 'filters'],
            preserveScroll: true,
            preserveState: true,
            replace: true,
        });
    };

    // Filter langsung berlaku saat diubah; pencarian menunggu pengguna berhenti mengetik.
    useDebouncedApply(applyFilters, search);
    useApplyOnChange(applyFilters, [siteId, status, unitId, assigneeId, planningItemIds, includeIncompleteBaseline, sortBy]);

    const filter = (event: FormEvent) => {
        event.preventDefault();
        applyFilters();
    };

    const resetFilters = () => {
        setSearch('');
        setSiteId('');
        setStatus('');
        setUnitId('');
        setAssigneeId('');
        setPlanningItemIds([]);
        setIncludeIncompleteBaseline(true);
    };

    const siteName = sites.data.find((site) => String(site.id) === siteId)?.name;
    const unitPlate = units.data.find((unit) => String(unit.id) === unitId)?.current_plate;
    const assigneeName = mechanics.find((mechanic) => String(mechanic.id) === assigneeId)?.name;
    const statusLabel = columns.find((column) => column.key === status)?.label;
    const selectedItemNames = planningItems.filter((planningItem) => planningItemIds.includes(planningItem.id)).map((planningItem) => planningItem.name);

    const panelFilters: ActiveFilter[] = [
        ...(status ? [{ key: 'status', label: `Status: ${statusLabel ?? status}`, onRemove: () => setStatus('') }] : []),
        ...(unitId ? [{ key: 'unit', label: `Unit: ${unitPlate ?? unitId}`, onRemove: () => setUnitId('') }] : []),
        ...(planningItemIds.length > 0 ? [{
            key: 'items',
            label: selectedItemNames.length <= 2 ? `Item: ${selectedItemNames.join(', ')}` : `${selectedItemNames.length} item perawatan`,
            onRemove: () => setPlanningItemIds([]),
        }] : []),
        ...(assigneeId ? [{ key: 'assignee', label: `Mekanik: ${assigneeName ?? assigneeId}`, onRemove: () => setAssigneeId('') }] : []),
        ...(!includeIncompleteBaseline ? [{ key: 'baseline', label: 'Sembunyikan data awal belum lengkap', onRemove: () => setIncludeIncompleteBaseline(true) }] : []),
    ];
    const activeFilters: ActiveFilter[] = [
        ...(search ? [{ key: 'search', label: `Cari: "${search}"`, onRemove: () => setSearch('') }] : []),
        ...(siteId ? [{ key: 'site', label: `Lokasi: ${siteName ?? siteId}`, onRemove: () => setSiteId('') }] : []),
        ...panelFilters,
    ];
    const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(panelFilters.length > 0);

    const loadMore = (column: ColumnKey) => {
        const currentColumn = visibleColumns[column];
        isLoadingMore.current = true;

        router.get(route('work-orders.index'), filterQuery({
            [columnPageParam[column]]: currentColumn.meta.current_page + 1,
        }), {
            only: ['boardColumns'],
            preserveScroll: true,
            preserveState: true,
            onSuccess: (page) => {
                const nextColumns = page.props.boardColumns as BoardColumns;

                setVisibleColumns((previousColumns) => ({
                    ...previousColumns,
                    [column]: appendColumn(
                        previousColumns[column] as PaginatedCollection<{ id: number }>,
                        nextColumns[column] as PaginatedCollection<{ id: number }>,
                    ),
                }) as BoardColumns);
            },
            onError: () => {
                isLoadingMore.current = false;
            },
        });
    };

    return (
        <AuthenticatedLayout header={<h2 className="text-xl font-semibold leading-tight text-foreground">Perintah Kerja (PK)</h2>}>
            <Head title="Perintah Kerja (PK)" />
            <div className="py-10">
                <div className="mx-auto max-w-[1600px] space-y-6 sm:px-6 lg:px-8">
                    <form onSubmit={filter} className="space-y-3 rounded-xl border bg-card p-4 shadow-xs">
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_200px_220px_auto]">
                            <div className="relative min-w-0">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                <Input
                                    type="search"
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    aria-label="Cari unit atau item"
                                    placeholder="Cari unit atau item, misal: KT 8473 atau Service B"
                                    maxLength={100}
                                    className="pl-8"
                                />
                            </div>
                            <Select value={selectValue(siteId)} onValueChange={(value) => setSiteId(filterValue(value))}>
                                <SelectTrigger className="w-full min-w-0" aria-label="Lokasi"><SelectValue placeholder="Semua Lokasi" /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Semua Lokasi</SelectItem>
                                    {sites.data.map((site) => <SelectItem key={site.id} value={site.id.toString()}>{site.name}</SelectItem>)}
                                </SelectContent>
                            </Select>
                            <Select value={sortBy} onValueChange={(value) => setSortBy(value as 'priority' | 'due_date' | 'due_km')}>
                                <SelectTrigger className="w-full min-w-0" aria-label="Urutkan"><SelectValue placeholder="Urutkan berdasarkan" /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="priority">Urut: Prioritas (PM Check/Service A/B dulu)</SelectItem>
                                    <SelectItem value="due_date">Urut: Tanggal jatuh tempo terdekat</SelectItem>
                                    <SelectItem value="due_km">Urut: KM jatuh tempo terdekat</SelectItem>
                                </SelectContent>
                            </Select>
                            <FilterToggleButton open={isFilterPanelOpen} activeCount={panelFilters.length} controls="work-order-filter-panel" onToggle={() => setIsFilterPanelOpen((open) => !open)} />
                        </div>

                        {isFilterPanelOpen && (
                            <div id="work-order-filter-panel" className="grid grid-cols-1 items-center gap-2 border-t pt-3 md:grid-cols-2 xl:grid-cols-5">
                                <Select value={selectValue(status)} onValueChange={(value) => setStatus(filterValue(value))}>
                                    <SelectTrigger className="w-full min-w-0" aria-label="Status"><SelectValue placeholder="Semua Status" /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Semua Status</SelectItem>
                                        {columns.filter((column) => !['upcoming', 'preparation'].includes(column.key)).map((column) => <SelectItem key={column.key} value={column.key}>{column.label}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                                <UnitFilterCombobox units={units.data} value={unitId} onChange={setUnitId} />
                                <MaintenanceItemFilter items={planningItems} selectedIds={planningItemIds} onChange={setPlanningItemIds} />
                                <Select value={selectValue(assigneeId)} onValueChange={(value) => setAssigneeId(filterValue(value))}>
                                    <SelectTrigger className="w-full min-w-0" aria-label="Mekanik"><SelectValue placeholder="Semua Mekanik" /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Semua Mekanik</SelectItem>
                                        {mechanics.map((mechanic) => <SelectItem key={mechanic.id} value={mechanic.id.toString()}>{mechanic.name}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                                <label className="flex min-h-8 items-center gap-2 rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm text-foreground">
                                    <Checkbox checked={includeIncompleteBaseline} onCheckedChange={(checked) => setIncludeIncompleteBaseline(checked === true)} />
                                    <span>Tampilkan data awal belum lengkap</span>
                                </label>
                            </div>
                        )}

                        <ActiveFilterChips filters={activeFilters} onReset={resetFilters} />
                    </form>

                    <div ref={mobileColumnPicker} className="relative -mx-4 overflow-x-auto px-4 md:hidden" role="group" aria-label="Pilih kolom Perintah Kerja">
                        <div className="flex w-max gap-2 pb-1">
                            {columns.map((column) => {
                                const isSelected = mobileColumn === column.key;

                                return (
                                    <button
                                        key={column.key}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() => setMobileColumn(column.key)}
                                        className={cn(
                                            'flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                            isSelected ? 'border-foreground bg-foreground text-background' : 'bg-background text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        <span className={cn('size-2 rounded-full', column.dotClass)} aria-hidden="true" />
                                        {column.label}
                                        <span className={cn('tabular-nums', isSelected ? 'text-background/70' : 'text-muted-foreground')}>{visibleColumns[column.key].meta.total.toLocaleString('id-ID')}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
                        <div className="flex items-start gap-4">
                            {columns.map((column) => {
                                const columnKey = column.key as ColumnKey;
                                const columnData = visibleColumns[columnKey];
                                const count = columnData.meta.total;
                                const hasMore = columnData.meta.current_page < columnData.meta.last_page;

                                return (
                                    <section
                                        key={column.key}
                                        ref={(element) => {
                                            columnRefs.current[columnKey] = element;
                                        }}
                                        tabIndex={-1}
                                        aria-labelledby={`work-order-column-${column.key}`}
                                        className={cn(
                                            'w-full shrink-0 scroll-mt-6 rounded-xl border border-t-4 bg-muted/40 outline-none transition duration-500 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:w-auto md:min-w-[280px] md:flex-1',
                                            column.accentClass,
                                            mobileColumn === columnKey ? 'block' : 'hidden md:block',
                                            highlightedColumn === columnKey && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
                                        )}
                                    >
                                        <header className="flex items-baseline gap-2 px-4 pb-3 pt-4">
                                            <h3 id={`work-order-column-${column.key}`} className="text-base font-semibold text-foreground">{column.label}</h3>
                                            <span className="text-sm tabular-nums text-muted-foreground">({count.toLocaleString('id-ID')})</span>
                                        </header>
                                        <div className="space-y-3 px-3 pb-3">
                                            {column.key === 'upcoming' && (columnData.data as WorkOrderPreviewItem[]).map((item) => <PreviewCard key={item.id} item={item} mechanics={mechanics} canCreate={canCreateUpcomingTask} />)}
                                            {column.key === 'preparation' && (columnData.data as WorkOrderPreviewItem[]).map((item) => <PreviewCard key={item.id} item={item} mechanics={mechanics} canCreate={canCreateUpcomingTask} />)}
                                            {!['upcoming', 'preparation'].includes(column.key) && (columnData.data as WorkOrderBoardItem[]).map((item) => <BoardItemCard key={item.id} item={item} mechanics={mechanics} canAssign={canAssignMechanic} canSubmitActions={canSubmitItemActions} canCondition={canConditionItems} activeForm={activeForm} setActiveForm={setActiveForm} />)}
                                            {count === 0 && appliedSearch !== '' && <EmptyColumn config={{ title: `Tidak ada hasil untuk '${appliedSearch}'`, description: 'Coba kata kunci lain, misal sebagian plat unit atau nama item perawatan.' }} onNavigate={focusColumn} />}
                                            {count === 0 && appliedSearch === '' && <EmptyColumn config={emptyColumnConfig[columnKey]} onNavigate={focusColumn} />}
                                            {hasMore && (
                                                <Button type="button" variant="outline" className="w-full" onClick={() => loadMore(columnKey)}>
                                                    Muat Lebih Banyak
                                                </Button>
                                            )}
                                        </div>
                                    </section>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </AuthenticatedLayout>
    );
}

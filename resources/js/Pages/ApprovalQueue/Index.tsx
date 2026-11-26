import ConfirmDialog from '@/Components/ConfirmDialog';
import { ActiveFilter, ActiveFilterChips, useApplyOnChange, useDebouncedApply } from '@/Components/FilterControls';
import InputError from '@/Components/InputError';
import InputLabel from '@/Components/InputLabel';
import { formatKm, ItemHeading, ItemIcon, SelectionBar } from '@/Components/MaintenanceItemSummary';
import StatusBadge from '@/Components/StatusBadge';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { cn } from '@/lib/utils';
import { BoardItemBadge, PageProps, Region } from '@/types';
import { Button } from '@/Components/ui/button';
import { Checkbox } from '@/Components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/Components/ui/dialog';
import { Input } from '@/Components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/Components/ui/table';
import { Textarea } from '@/Components/ui/textarea';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { Search, X } from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';

type ApprovalQueueAction = 'replace' | 'postpone' | 'blocked' | 'create_task';

type ApprovalQueueItem = {
    id: number;
    work_order_id: number;
    plate_number: string;
    current_odo: number;
    baseline_incomplete: boolean;
    baseline_missing: boolean;
    item_name: string;
    reason: string | null;
    site_name: string;
    region_name: string;
    submitted_by_name: string;
    submitted_at: string | null;
    submitted_date: string | null;
    due_date: string | null;
    new_due_date: string | null;
    due_km: number | null;
    new_due_km: number | null;
    assigned_mechanic_name: string | null;
    scheduled_date: string | null;
    waiting_hours: number;
    waiting_label: string;
    is_warning: boolean;
    action: ApprovalQueueAction | null;
    status: 'replace' | 'postpone' | 'pending_create';
};

type ApprovalQueueProps = PageProps<{
    items: ApprovalQueueItem[];
    regions: { data: Region[] };
    filters: {
        region_id: string;
        search: string;
    };
}>;

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
});

/** Jenis pengajuan memakai tone StatusBadge, bukan warna ad-hoc. */
const actionBadges: Record<ApprovalQueueAction, Pick<BoardItemBadge, 'tone' | 'label'>> = {
    replace: { tone: 'info', label: 'Penggantian' },
    postpone: { tone: 'warning', label: 'Penundaan' },
    blocked: { tone: 'blocked', label: 'Menunggu Suku Cadang' },
    create_task: { tone: 'neutral', label: 'Buat Tugas' },
};

const formatDate = (date: string | null): string => {
    if (!date) {
        return '-';
    }

    const [year, month, day] = date.slice(0, 10).split('-').map(Number);

    if (!year || !month || !day) {
        return date;
    }

    return dateFormatter.format(new Date(year, month - 1, day));
};

function QueueActionBadge({ item }: { item: ApprovalQueueItem }) {
    const badge = item.action ? actionBadges[item.action] : actionBadges.create_task;

    return <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>;
}

/** Lebih dari 48 jam menunggu ditandai server lewat is_warning. */
function BaselineMissingHint({ item }: { item: ApprovalQueueItem }) {
    return (
        <p className="text-xs text-muted-foreground">
            Tidak bisa diproses di antrean ini.{' '}
            <Link className="font-medium text-primary hover:underline" href={route('work-orders.show', item.work_order_id)}>Buka Rincian PK</Link>
        </p>
    );
}

function WaitingBadge({ item }: { item: ApprovalQueueItem }) {
    return <StatusBadge tone={item.is_warning ? 'warning' : 'neutral'}>{item.waiting_label}</StatusBadge>;
}

function DueDateValue({ item }: { item: ApprovalQueueItem }) {
    if (item.baseline_missing) {
        return <StatusBadge tone="neutral">Data Awal Belum Diisi</StatusBadge>;
    }

    if (item.action !== 'postpone') {
        return (
            <span className="flex flex-col">
                <span>{formatDate(item.due_date)}</span>
                {item.due_km !== null && <span className="text-xs text-muted-foreground">{formatKm(item.due_km)}</span>}
            </span>
        );
    }

    const kmChanged = item.new_due_km !== null && item.new_due_km !== item.due_km;

    return (
        <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted-foreground line-through decoration-destructive/70">{formatDate(item.due_date)}</span>
                <span aria-hidden="true" className="text-muted-foreground">→</span>
                <span className="font-semibold text-foreground">{formatDate(item.new_due_date)}</span>
            </span>
            {kmChanged ? (
                <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground line-through decoration-destructive/70">{formatKm(item.due_km)}</span>
                    <span aria-hidden="true" className="text-muted-foreground">→</span>
                    <span className="font-semibold text-foreground">{formatKm(item.new_due_km)}</span>
                </span>
            ) : item.due_km !== null && <span className="text-xs text-muted-foreground">{formatKm(item.due_km)} (KM tidak berubah)</span>}
        </span>
    );
}

function AssignmentValue({ item }: { item: ApprovalQueueItem }) {
    return (
        <div className="min-w-40 space-y-0.5 text-sm">
            <p className="text-foreground">{item.assigned_mechanic_name || 'Mekanik belum ditentukan'}</p>
            <p className="text-xs text-muted-foreground">{item.scheduled_date ? formatDate(item.scheduled_date) : 'Jadwal belum ditentukan'}</p>
        </div>
    );
}

export default function Index({ items, regions, filters }: ApprovalQueueProps) {
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [filterRegionId, setFilterRegionId] = useState(filters.region_id ?? '');
    const [search, setSearch] = useState(filters.search ?? '');
    const [isActionPanelOpen, setIsActionPanelOpen] = useState(false);
    const [showApproveConfirm, setShowApproveConfirm] = useState(false);
    const [showRejectConfirm, setShowRejectConfirm] = useState(false);
    const [isVerificationExpanded, setIsVerificationExpanded] = useState(false);

    // Panel aksi berperilaku seperti modal: Escape menutupnya, kecuali saat dialog konfirmasi di atasnya sedang terbuka.
    useEffect(() => {
        if (!isActionPanelOpen || showApproveConfirm || showRejectConfirm) {
            return;
        }

        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsActionPanelOpen(false);
            }
        };

        window.addEventListener('keydown', closeOnEscape);

        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [isActionPanelOpen, showApproveConfirm, showRejectConfirm]);

    const selectedItems = useMemo(() => items.filter((item) => selectedIds.includes(item.id)), [items, selectedIds]);
    const visibleVerificationItems = isVerificationExpanded ? selectedItems : selectedItems.slice(0, 4);
    const hiddenVerificationCount = selectedItems.length - visibleVerificationItems.length;

    const form = useForm<{ decision: 'approve' | 'reject'; item_ids: number[]; reason: string }>({
        decision: 'approve',
        item_ids: [],
        reason: '',
    });

    const selectedSummary = `${selectedItems.length} item dipilih`;

    const toggleItem = (itemId: number) => {
        setSelectedIds((current) => current.includes(itemId) ? current.filter((id) => id !== itemId) : [...current, itemId]);
    };

    // Item tanpa data awal tidak bisa diproses di antrean, jadi tidak ikut terpilih.
    const selectableItems = useMemo(() => items.filter((item) => !item.baseline_missing), [items]);
    const allSelected = selectableItems.length > 0 && selectedIds.length === selectableItems.length;
    const toggleAll = () => {
        setSelectedIds(allSelected ? [] : selectableItems.map((item) => item.id));
    };

    const runFilters = () => {
        router.get(route('approval-queue.index'), { region_id: filterRegionId || undefined, search: search || undefined }, { preserveState: true, preserveScroll: true, replace: true });
    };

    // Filter langsung berlaku saat diubah; pencarian menunggu pengguna berhenti mengetik.
    useDebouncedApply(runFilters, search);
    useApplyOnChange(runFilters, [filterRegionId]);

    const applyFilters = (event: FormEvent) => {
        event.preventDefault();
        runFilters();
    };

    const filterRegionName = regions.data.find((region) => String(region.id) === filterRegionId)?.name;
    const activeFilters: ActiveFilter[] = [
        ...(search ? [{ key: 'search', label: `Cari: "${search}"`, onRemove: () => setSearch('') }] : []),
        ...(filterRegionId ? [{ key: 'region', label: `Wilayah: ${filterRegionName ?? filterRegionId}`, onRemove: () => setFilterRegionId('') }] : []),
    ];
    const resetFilters = () => {
        setSearch('');
        setFilterRegionId('');
    };

    const openApproveConfirm = () => {
        form.setData({ decision: 'approve', item_ids: selectedIds, reason: '' });
        setShowApproveConfirm(true);
    };

    const openRejectConfirm = () => {
        form.setData({ decision: 'reject', item_ids: selectedIds, reason: form.data.reason });
        setShowRejectConfirm(true);
    };

    const submitDecision = () => {
        form.post(route('approval-queue.store'), {
            preserveScroll: true,
            onError: (errors) => {
                // Tutup dialog supaya pesan item bermasalah di atas tabel terlihat.
                if (errors.item_ids) {
                    setShowApproveConfirm(false);
                    setShowRejectConfirm(false);
                    setIsActionPanelOpen(false);
                }
            },
            onSuccess: () => {
                setSelectedIds([]);
                setIsActionPanelOpen(false);
                setShowApproveConfirm(false);
                setShowRejectConfirm(false);
                setIsVerificationExpanded(false);
                form.reset();
            },
        });
    };

    return (
        <AuthenticatedLayout header={<h2 className="text-xl font-semibold leading-tight text-foreground">Antrian Persetujuan</h2>}>
            <Head title="Antrian Persetujuan" />

            <div className="py-8">
                <div className="mx-auto max-w-7xl space-y-6 sm:px-6 lg:px-8">
                    <section className="rounded-xl border bg-card p-5 shadow-xs">
                        <div className="space-y-1">
                            <h3 className="font-semibold text-foreground">Antrian Persetujuan Spv HO</h3>
                            <p className="text-sm text-muted-foreground">Periksa pengajuan dari semua wilayah, lalu setujui atau tolak beberapa item sekaligus.</p>
                        </div>

                        <form onSubmit={applyFilters} className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[220px_minmax(0,1fr)] md:items-end">
                            <div className="min-w-0">
                                <InputLabel htmlFor="region_id" value="Wilayah" className="text-xs text-muted-foreground" />
                                <Select value={filterRegionId || 'all'} onValueChange={(value) => setFilterRegionId(value === 'all' ? '' : value)}>
                                    <SelectTrigger id="region_id" className="mt-1 w-full min-w-0">
                                        <SelectValue placeholder="Semua Wilayah" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Semua Wilayah</SelectItem>
                                        {regions.data.map((region) => <SelectItem key={region.id} value={String(region.id)}>{region.name}</SelectItem>)}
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
                            {activeFilters.length > 0 && (
                                <div className="md:col-span-2">
                                    <ActiveFilterChips filters={activeFilters} onReset={resetFilters} />
                                </div>
                            )}
                        </form>
                    </section>

                    {form.errors.item_ids && (
                        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-200">{form.errors.item_ids}</div>
                    )}
                    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                            <div>
                                <h3 className="font-semibold text-foreground">Menunggu keputusan <span className="font-normal tabular-nums text-muted-foreground">({items.length.toLocaleString('id-ID')})</span></h3>
                                <p className="text-xs text-muted-foreground">Paling lama menunggu ada di atas. Lebih dari 48 jam ditandai kuning.</p>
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
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Unit & Pengajuan</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Diajukan</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jatuh Tempo</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mekanik & Jadwal</TableHead>
                                        <TableHead className="px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Menunggu</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {items.map((item) => {
                                        const isSelected = selectedIds.includes(item.id);

                                        return (
                                            <TableRow key={item.id} data-state={isSelected ? 'selected' : undefined} className={cn(isSelected && 'bg-brand-soft/60 hover:bg-brand-soft/60 data-[state=selected]:bg-brand-soft/60')}>
                                                <TableCell className="px-4 py-3 align-top">
                                                    <Checkbox aria-label={`Pilih ${item.plate_number} ${item.item_name}`} checked={isSelected} disabled={item.baseline_missing} onCheckedChange={() => toggleItem(item.id)} />
                                                </TableCell>
                                                <TableCell className="max-w-md px-3 py-3 align-top">
                                                    <div className="flex items-start gap-3">
                                                        <ItemIcon itemName={item.item_name} />
                                                        <div className="min-w-0 space-y-1">
                                                            <p className="font-semibold leading-tight text-foreground">{item.plate_number} <span className="font-normal text-muted-foreground">· {item.site_name}, {item.region_name}</span></p>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <span className="text-sm text-foreground">{item.item_name}</span>
                                                                <QueueActionBadge item={item} />
                                                            </div>
                                                            <p className="whitespace-normal text-xs text-muted-foreground">{item.reason || 'Tidak ada alasan tambahan.'}</p>
                                                            {item.baseline_missing && <BaselineMissingHint item={item} />}
                                                            <p className="text-xs text-muted-foreground">KM saat ini: {item.current_odo.toLocaleString('id-ID')}{item.baseline_incomplete && ' (data awal belum lengkap)'}</p>
                                                        </div>
                                                    </div>
                                                </TableCell>
                                                <TableCell className="px-3 py-3 align-top text-sm">
                                                    <p className="text-foreground">{item.submitted_by_name}</p>
                                                    <p className="text-xs text-muted-foreground">{formatDate(item.submitted_date)}</p>
                                                </TableCell>
                                                <TableCell className="min-w-44 px-3 py-3 align-top text-sm text-foreground"><DueDateValue item={item} /></TableCell>
                                                <TableCell className="px-3 py-3 align-top"><AssignmentValue item={item} /></TableCell>
                                                <TableCell className="px-3 py-3 align-top"><WaitingBadge item={item} /></TableCell>
                                            </TableRow>
                                        );
                                    })}
                                    {items.length === 0 && (
                                        <TableRow>
                                            <TableCell colSpan={6} className="px-4 py-12 text-center text-sm text-muted-foreground">Belum ada item yang menunggu persetujuan.</TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        <ul className="divide-y md:hidden">
                            {items.map((item) => {
                                const isSelected = selectedIds.includes(item.id);

                                return (
                                    <li key={item.id} className={cn('space-y-3 p-4', isSelected && 'bg-brand-soft/60')}>
                                        <ItemHeading
                                            itemName={item.item_name}
                                            plate={item.plate_number}
                                            subtitle={`${item.site_name} · ${item.submitted_by_name}, ${formatDate(item.submitted_date)}`}
                                            menu={<Checkbox className="mt-1" aria-label={`Pilih ${item.plate_number} ${item.item_name}`} checked={isSelected} disabled={item.baseline_missing} onCheckedChange={() => toggleItem(item.id)} />}
                                        />
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-sm font-medium text-foreground">{item.item_name}</span>
                                            <QueueActionBadge item={item} />
                                            <WaitingBadge item={item} />
                                        </div>
                                        <p className="text-xs text-muted-foreground">{item.reason || 'Tidak ada alasan tambahan.'}</p>
                                        {item.baseline_missing && <BaselineMissingHint item={item} />}
                                        <p className="text-xs text-muted-foreground">KM saat ini: {item.current_odo.toLocaleString('id-ID')}{item.baseline_incomplete && ' (data awal belum lengkap)'}</p>
                                        <div className="grid grid-cols-2 gap-3 text-sm">
                                            <div>
                                                <p className="text-xs text-muted-foreground">Jatuh tempo</p>
                                                <div className="mt-0.5"><DueDateValue item={item} /></div>
                                            </div>
                                            <div>
                                                <p className="text-xs text-muted-foreground">Mekanik & jadwal</p>
                                                <div className="mt-0.5"><AssignmentValue item={item} /></div>
                                            </div>
                                        </div>
                                    </li>
                                );
                            })}
                            {items.length === 0 && <li className="px-4 py-12 text-center text-sm text-muted-foreground">Belum ada item yang menunggu persetujuan.</li>}
                        </ul>
                    </section>

                    {selectedItems.length > 0 && !isActionPanelOpen && (
                        <SelectionBar
                            summary={selectedSummary}
                            hint="Buka daftar verifikasi sebelum memutuskan."
                            continueLabel="Periksa & putuskan →"
                            onContinue={() => setIsActionPanelOpen(true)}
                            onClear={() => setSelectedIds([])}
                        />
                    )}

                    {selectedItems.length > 0 && isActionPanelOpen && (
                        <>
                            <button type="button" aria-label="Tutup panel persetujuan" className="fixed inset-0 z-30 bg-black/40" onClick={() => setIsActionPanelOpen(false)} />
                            <div className="fixed inset-x-0 bottom-0 z-40 max-h-[90vh] overflow-hidden rounded-t-2xl border bg-background shadow-2xl">
                                <div className="mx-auto max-w-4xl">
                                    <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
                                        <div>
                                            <h3 className="text-lg font-semibold text-foreground">Kirim keputusan</h3>
                                            <p className="text-sm text-muted-foreground">{selectedSummary}</p>
                                        </div>
                                        <Button type="button" variant="ghost" size="icon" aria-label="Tutup panel persetujuan" onClick={() => setIsActionPanelOpen(false)}><X /></Button>
                                    </div>

                                    <div className="max-h-[70vh] overflow-y-auto p-5">
                                        <p className="mb-2 text-sm font-medium text-foreground">Item yang dipilih:</p>
                                        <ul className="space-y-3">
                                            {visibleVerificationItems.map((item) => (
                                                <li key={item.id} className="space-y-3 rounded-xl border bg-card p-4">
                                                    <ItemHeading itemName={item.item_name} plate={item.plate_number} subtitle={`${item.site_name} · ${item.submitted_by_name}`} menu={<QueueActionBadge item={item} />} />
                                                    <p className="text-sm font-medium text-foreground">{item.item_name}</p>
                                                    <dl className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
                                                        <div>
                                                            <dt className="text-xs text-muted-foreground">Tanggal pengajuan</dt>
                                                            <dd className="mt-0.5 text-foreground">{formatDate(item.submitted_date)}</dd>
                                                        </div>
                                                        <div>
                                                            <dt className="text-xs text-muted-foreground">Jatuh tempo</dt>
                                                            <dd className="mt-0.5 text-foreground"><DueDateValue item={item} /></dd>
                                                        </div>
                                                        <div>
                                                            <dt className="text-xs text-muted-foreground">Mekanik</dt>
                                                            <dd className="mt-0.5 text-foreground">{item.assigned_mechanic_name || 'Belum ditentukan'}</dd>
                                                        </div>
                                                        <div>
                                                            <dt className="text-xs text-muted-foreground">Jadwal pengerjaan</dt>
                                                            <dd className="mt-0.5 text-foreground">{item.scheduled_date ? formatDate(item.scheduled_date) : 'Belum ditentukan'}</dd>
                                                        </div>
                                                    </dl>
                                                </li>
                                            ))}
                                        </ul>
                                        {hiddenVerificationCount > 0 && (
                                            <Button type="button" variant="link" className="mt-2 h-auto p-0 text-sm" onClick={() => setIsVerificationExpanded(true)}>
                                                dan {hiddenVerificationCount} lainnya
                                            </Button>
                                        )}
                                        {isVerificationExpanded && selectedItems.length > 4 && (
                                            <Button type="button" variant="link" className="mt-2 h-auto p-0 text-sm" onClick={() => setIsVerificationExpanded(false)}>
                                                Tampilkan lebih sedikit
                                            </Button>
                                        )}

                                        <div className="mt-5 grid grid-cols-2 gap-3">
                                            <Button type="button" size="lg" className="h-11 bg-success text-success-foreground hover:bg-success/90" onClick={openApproveConfirm}>Setuju</Button>
                                            <Button type="button" size="lg" variant="destructive" className="h-11" onClick={openRejectConfirm}>Tolak</Button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <ConfirmDialog
                show={showApproveConfirm}
                title="Setujui pengajuan"
                message={`Setujui ${selectedItems.length} item?`}
                confirmLabel="Setuju"
                processing={form.processing}
                onCancel={() => setShowApproveConfirm(false)}
                onConfirm={submitDecision}
            />

            <Dialog open={showRejectConfirm} onOpenChange={(open) => !open && setShowRejectConfirm(false)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Tolak pengajuan</DialogTitle>
                        <DialogDescription>Tolak {selectedItems.length} item? Tulis alasan singkat agar Planner Area tahu apa yang perlu diperbaiki.</DialogDescription>
                    </DialogHeader>
                    <div>
                        <InputLabel value="Alasan penolakan" />
                        <Textarea className="mt-1" rows={4} value={form.data.reason} onChange={(event) => form.setData('reason', event.target.value)} placeholder="Contoh: Jadwal belum sesuai, mohon lengkapi alasan." />
                        <InputError className="mt-2" message={form.errors.reason} />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={form.processing} onClick={() => setShowRejectConfirm(false)}>Batal</Button>
                        <Button type="button" variant="destructive" disabled={form.processing || form.data.reason.trim() === ''} onClick={submitDecision}>Tolak</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </AuthenticatedLayout>
    );
}

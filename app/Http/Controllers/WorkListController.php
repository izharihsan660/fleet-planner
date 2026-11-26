<?php

namespace App\Http\Controllers;

use App\Enums\UserRole;
use App\Http\Requests\SubmitWorkListRequest;
use App\Http\Requests\WorkListIndexRequest;
use App\Http\Resources\SiteResource;
use App\Models\PlanningItem;
use App\Models\Site;
use App\Models\Unit;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use App\Services\FleetNotificationService;
use App\Support\AccessScope;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class WorkListController extends Controller
{
    private const PRIORITY_PLANNING_ITEM_NAMES = [
        'PM Check / Reguler Services',
        'Service A',
        'Service B',
    ];

    /**
     * Isi Daftar Kerja ditentukan per item, bukan dari status WO induknya.
     * WO bisa berhenti di 'complete' sementara itemnya kembali applicable —
     * misalnya lewat jalur exclude → complete → un-exclude pada planning item —
     * dan item seperti itu tetap harus dikerjakan. Item in_progress juga
     * ditampilkan untuk pemantauan, tetapi bukan pilihan untuk aksi massal.
     *
     * @var array<int, string>
     */
    private const ACTIONABLE_ITEM_STATUSES = ['on_hold', 'overdue'];

    public function index(WorkListIndexRequest $request): Response
    {
        Gate::authorize('viewAny', WorkOrder::class);
        $user = $request->user();

        abort_unless($user->isOneOf([UserRole::Superadmin, UserRole::SpvHo, UserRole::PlannerArea]), 403);

        $filters = $request->validated();
        $planningItemIds = collect($filters['planning_item_ids'] ?? [])->map(fn (mixed $id): int => (int) $id)->values()->all();
        $includeIncompleteBaseline = ! array_key_exists('include_incomplete_baseline', $filters)
            || $request->boolean('include_incomplete_baseline');
        $sortBy = $filters['sort_by'] ?? 'priority';
        $today = CarbonImmutable::today();

        $items = WorkOrderItem::query()
            ->applicable()
            ->with([
                'planningItem:id,name',
                'unitPlanning:id,last_done_km,last_done_date,next_due_date,next_due_km',
                'workOrder.unit' => fn ($query) => $query
                    ->select(['id', 'current_plate', 'current_odo', 'has_odometer_reading', 'site_id'])
                    ->with('unitPlannings:id,unit_id,last_done_km'),
                'workOrder.site:id,name,region,region_id',
                'workOrder.assignedMechanic:id,name',
            ])
            ->whereIn('work_order_items.status', [...self::ACTIONABLE_ITEM_STATUSES, 'in_progress'])
            ->whereHas('workOrder.site', fn (Builder $query) => AccessScope::applySiteListScope($query, $user))
            ->when($filters['site_id'] ?? null, fn (Builder $query, string $siteId) => $query->whereHas('workOrder', fn (Builder $workOrderQuery) => $workOrderQuery->where('site_id', $siteId)))
            ->when($planningItemIds !== [], fn (Builder $query) => $query->whereIn('work_order_items.planning_item_id', $planningItemIds))
            ->when(! $includeIncompleteBaseline, fn (Builder $query): Builder => $query->where(fn (Builder $baselineQuery): Builder => $baselineQuery
                ->whereHas('workOrder.unit', fn (Builder $unitQuery): Builder => $this->applyCompleteUnitBaselineScope($unitQuery))
                ->orWhereHas('unitPlanning', fn (Builder $planningQuery): Builder => $planningQuery->missingBaseline()->dueByDate())))
            ->when($filters['search'] ?? null, function (Builder $query, string $search): void {
                $query->where(function (Builder $searchQuery) use ($search): void {
                    $searchQuery
                        ->whereHas('workOrder.unit', fn (Builder $unitQuery) => $unitQuery->where('current_plate', 'like', "%{$search}%"))
                        ->orWhereHas('planningItem', fn (Builder $planningQuery) => $planningQuery->where('name', 'like', "%{$search}%"));
                });
            })
            ->get()
            ->map(function (WorkOrderItem $item) use ($today): array {
                $dueDate = $item->unitPlanning?->next_due_date;
                $lateDays = $dueDate === null ? 0 : max(0, $today->diffInDays(CarbonImmutable::parse($dueDate), false) * -1);
                $baselineMissing = ! ($item->unitPlanning?->isDueEligible() ?? false);
                $unit = $item->workOrder->unit;
                $pastDue = ! $baselineMissing && ($lateDays > 0 || (($item->unitPlanning?->isDueByKm() ?? false)
                    && $unit !== null && $unit->current_odo >= $item->unitPlanning->next_due_km));
                $isOverdueInProgress = $item->status === 'in_progress' && $pastDue;

                return [
                    'id' => $item->id,
                    'work_order_id' => $item->work_order_id,
                    'site_id' => $item->workOrder->site_id,
                    'site_name' => $item->workOrder->site?->name ?? '-',
                    'plate_number' => $item->workOrder->unit?->current_plate ?? '-',
                    'current_odo' => $unit?->current_odo ?? 0,
                    'baseline_incomplete' => $baselineMissing && ($unit?->hasIncompletePlanningBaseline() ?? true),
                    'item_name' => $item->planningItem?->name ?? 'Item perawatan',
                    'is_priority' => in_array($item->planningItem?->name, self::PRIORITY_PLANNING_ITEM_NAMES, true),
                    'status' => $item->status,
                    'due_date' => $dueDate?->toDateString(),
                    'due_km' => $item->unitPlanning?->next_due_km,
                    'late_days' => $item->status === 'overdue' || $isOverdueInProgress ? $lateDays : 0,
                    'is_overdue' => $isOverdueInProgress,
                    'baseline_missing' => $baselineMissing,
                    // Penugasan ikut dikirim supaya item yang sudah punya mekanik
                    // dan tanggal tidak terlihat sama dengan item yang belum
                    // ditangani siapa pun — dan supaya pengajuan dari sini tidak
                    // menimpa jadwal yang sudah berjalan tanpa disadari planner.
                    'assigned_mechanic_id' => $item->workOrder?->assigned_mechanic_id,
                    'assigned_mechanic_name' => $item->workOrder?->assignedMechanic?->name,
                    'scheduled_date' => $item->scheduled_date?->toDateString(),
                    'is_scheduled' => $item->isScheduled(),
                    'status_label' => $baselineMissing
                        ? 'Data Awal Belum Diisi'
                        : ($item->status === 'overdue' ? $this->overdueLabel($lateDays, $item, $unit) : ($item->status === 'in_progress' ? 'Sedang dikerjakan' : 'Aman')),
                ];
            })
            ->pipe(fn (Collection $items): Collection => $this->sortItems($items, $sortBy));

        $siteIds = $items->pluck('site_id')->merge($filters['site_id'] ?? [])->filter()->unique()->values();

        return Inertia::render('WorkList/Index', [
            'items' => $items->where('baseline_missing', false)->values(),
            'baselineItems' => $items->where('baseline_missing', true)->whereIn('status', self::ACTIONABLE_ITEM_STATUSES)->values(),
            'sites' => SiteResource::collection(AccessScope::applySiteListScope(Site::query(), $user)->orderBy('name')->get()),
            'planningItems' => PlanningItem::query()->orderBy('name')->get(['id', 'name']),
            'mechanicsBySite' => User::query()
                ->where('role', UserRole::Mekanik->value)
                ->whereIn('site_id', $siteIds)
                ->orderBy('name')
                ->get(['id', 'name', 'site_id'])
                ->groupBy('site_id')
                ->map(fn ($mechanics) => $mechanics->values())
                ->all(),
            'filters' => [
                'site_id' => $filters['site_id'] ?? '',
                'search' => $filters['search'] ?? '',
                'planning_item_ids' => $planningItemIds,
                'include_incomplete_baseline' => $includeIncompleteBaseline,
                'sort_by' => $sortBy,
            ],
        ]);
    }

    /**
     * Item bisa terlambat karena tanggal atau karena KM. Kalau tanggalnya
     * belum lewat, tampilkan selisih KM, bukan "Telat 0 hari".
     */
    private function overdueLabel(int $lateDays, WorkOrderItem $item, ?Unit $unit): string
    {
        if ($lateDays > 0) {
            return 'Telat '.$lateDays.' hari';
        }

        $planning = $item->unitPlanning;
        $kmOver = $unit !== null && ($planning?->isDueByKm() ?? false)
            ? $unit->current_odo - (int) $planning->next_due_km
            : 0;

        return $kmOver > 0
            ? 'Lewat '.number_format($kmOver, 0, ',', '.').' KM'
            : 'Terlambat';
    }

    private function sortItems(Collection $items, string $sortBy): Collection
    {
        return $items->sort(function (array $left, array $right) use ($sortBy): int {
            if ($sortBy === 'due_date') {
                return $this->compareNullable($left['due_date'], $right['due_date'])
                    ?: $this->compareNullable($left['due_km'], $right['due_km'])
                    ?: ($left['id'] <=> $right['id']);
            }

            if ($sortBy === 'due_km') {
                return $this->compareNullable($left['due_km'], $right['due_km'])
                    ?: $this->compareNullable($left['due_date'], $right['due_date'])
                    ?: ($left['id'] <=> $right['id']);
            }

            return ($right['is_priority'] <=> $left['is_priority'])
                ?: ($right['late_days'] <=> $left['late_days'])
                ?: $this->compareNullable($left['due_date'], $right['due_date'])
                ?: ($left['id'] <=> $right['id']);
        })->values();
    }

    private function compareNullable(string|int|null $left, string|int|null $right): int
    {
        if ($left === null) {
            return $right === null ? 0 : 1;
        }

        if ($right === null) {
            return -1;
        }

        return $left <=> $right;
    }

    private function applyCompleteUnitBaselineScope(Builder $query): Builder
    {
        return $query
            ->where($query->qualifyColumn('has_odometer_reading'), true)
            ->whereHas('unitPlannings', fn (Builder $planningQuery): Builder => $planningQuery
                ->withBaseline());
    }

    public function store(SubmitWorkListRequest $request, FleetNotificationService $notifications): RedirectResponse
    {
        $payload = $request->validated();
        $user = $request->user();
        $submittedCount = 0;

        DB::transaction(function () use ($payload, $user, $notifications, &$submittedCount): void {
            foreach ($payload['groups'] as $group) {
                foreach ($group['item_ids'] as $itemId) {
                    $item = WorkOrderItem::query()
                        ->applicable()
                        ->with(['workOrder.site:id,region_id', 'workOrder.unit:id,status,current_odo', 'unitPlanning', 'planningItem'])
                        ->lockForUpdate()
                        ->findOrFail($itemId);

                    $workOrder = $item->workOrder;

                    abort_unless(AccessScope::canAccessSite($user, $workOrder->site_id, $workOrder->site?->region_id), 403);

                    if ((int) $group['site_id'] !== (int) $workOrder->site_id) {
                        abort(422, 'Item yang dipilih harus sesuai dengan lokasi formnya.');
                    }

                    if (! in_array($item->status, self::ACTIONABLE_ITEM_STATUSES, true)) {
                        abort(422, 'Ada item yang sudah berubah status. Muat ulang halaman lalu pilih ulang.');
                    }

                    // Pengajuan dari sini menimpa mekanik penanggung jawab dan
                    // tanggal pengerjaan. Item yang sudah dijadwalkan karena itu
                    // ditolak di server, bukan hanya disembunyikan di tampilan.
                    if ($item->isScheduled()) {
                        abort(422, 'Item ini sudah dijadwalkan ke mekanik. Ubah penugasannya lewat halaman Perintah Kerja.');
                    }

                    if (! ($item->unitPlanning?->isDueEligible() ?? false)) {
                        abort(422, 'Data awal item belum diisi. Isi data awal sebelum memproses tugas ini.');
                    }

                    if ($workOrder->unit?->status === 'breakdown') {
                        abort(422, 'Unit sedang rusak. Input KM baru dan isi suku cadang yang diganti sebelum melanjutkan aksi normal.');
                    }

                    match ($group['action']) {
                        'replace' => $this->submitReplace($item, $group, $user, $notifications),
                        'postpone' => $this->submitPostpone($item, $group, $user, $notifications),
                        'blocked' => $this->submitBlocked($item, $group, $user, $notifications),
                    };

                    $submittedCount++;
                }
            }
        });

        return redirect()->route('work-list.index')->with('status', $submittedCount.' item berhasil dikirim dari Daftar Kerja.');
    }

    /**
     * @param  array<string, mixed>  $group
     */
    private function submitReplace(WorkOrderItem $item, array $group, User $user, FleetNotificationService $notifications): void
    {
        $item->workOrder->update([
            'assigned_mechanic_id' => $group['assigned_mechanic_id'],
        ]);

        $item->update([
            'status' => 'replace',
            'action' => 'replace',
            'reason' => 'Diajukan dari Daftar Kerja.',
            'previous_due_km' => $item->unitPlanning?->next_due_km,
            'previous_due_date' => $item->unitPlanning?->next_due_date?->toDateString(),
            'scheduled_date' => $group['scheduled_date'],
            'submitted_by' => $user->id,
            'submitted_at' => now(),
        ]);

        $notifications->taskSubmitted($item->refresh(), 'replace');
    }

    /**
     * @param  array<string, mixed>  $group
     */
    private function submitPostpone(WorkOrderItem $item, array $group, User $user, FleetNotificationService $notifications): void
    {
        $item->update([
            'status' => 'postpone',
            'action' => 'postpone',
            'reason' => trim((string) $group['reason']),
            'previous_due_km' => $item->unitPlanning?->next_due_km,
            'previous_due_date' => $item->unitPlanning?->next_due_date?->toDateString(),
            'new_due_km' => $this->postponedDueKm($item, $group),
            'new_due_date' => $group['scheduled_date'],
            'submitted_by' => $user->id,
            'submitted_at' => now(),
        ]);

        $notifications->taskSubmitted($item->refresh(), 'postpone');
    }

    /**
     * KM jatuh tempo baru = titik awal + tambahan KM. Titik awalnya KM jatuh
     * tempo lama, atau KM unit saat ini kalau unit sudah melewatinya, supaya
     * hasil penundaan selalu di depan odometer. Item yang jatuh temponya hanya
     * dihitung dari tanggal tetap tanpa KM.
     *
     * @param  array<string, mixed>  $group
     */
    private function postponedDueKm(WorkOrderItem $item, array $group): ?int
    {
        $unitPlanning = $item->unitPlanning;

        if (! ($unitPlanning?->isDueByKm() ?? false)) {
            return $unitPlanning?->next_due_km;
        }

        $startKm = max((int) $unitPlanning->next_due_km, (int) ($item->workOrder->unit?->current_odo ?? 0));

        return $startKm + (int) $group['postpone_km'];
    }

    /**
     * @param  array<string, mixed>  $group
     */
    private function submitBlocked(WorkOrderItem $item, array $group, User $user, FleetNotificationService $notifications): void
    {
        $item->update([
            'status' => 'blocked',
            'action' => 'blocked',
            'reason' => trim((string) $group['reason']),
            'submitted_by' => $user->id,
            'submitted_at' => now(),
        ]);

        $notifications->taskSubmitted($item->refresh(), 'blocked');
    }
}

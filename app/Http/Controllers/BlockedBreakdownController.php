<?php

namespace App\Http\Controllers;

use App\Http\Requests\MarkConditionRequest;
use App\Http\Requests\StoreBreakdownInspectionRequest;
use App\Models\Site;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use App\Services\BlockedBreakdownService;
use App\Services\PlanningIntervalResolver;
use App\Services\WorkOrderProgressService;
use App\Support\AccessScope;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;

class BlockedBreakdownController extends Controller
{
    public function markBlocked(
        MarkConditionRequest $request,
        WorkOrderItem $item,
        BlockedBreakdownService $service,
        WorkOrderProgressService $workOrderProgressService,
    ): RedirectResponse {
        Gate::authorize('markBlocked', WorkOrder::class);

        $item->load('workOrder.unit');
        $this->abortIfCannotAccessSite($request->user(), $item->workOrder->site_id);

        if ($item->workOrder->unit?->status === 'breakdown') {
            return back()->withErrors(['action' => 'Unit sedang rusak. Input KM baru dan isi suku cadang yang diganti sebelum melanjutkan aksi normal.']);
        }

        if (! in_array($item->status, ['on_hold', 'in_progress', 'overdue'], true)) {
            return back()->withErrors(['action' => 'Hanya item Menunggu, Sedang Dikerjakan, atau Terlambat yang bisa ditandai Terhambat.']);
        }

        $service->markBlocked($item, $request->user(), $request->string('reason')->toString());
        $workOrderProgressService->sync($item->workOrder->refresh());

        return back()->with('status', 'Item perintah kerja berhasil ditandai Terhambat.');
    }

    public function resolveBlocked(WorkOrderItem $item, WorkOrderProgressService $workOrderProgressService): RedirectResponse
    {
        Gate::authorize('markBlocked', WorkOrder::class);

        $item->load('workOrder');
        $this->abortIfCannotAccessSite(request()->user(), $item->workOrder->site_id);

        if ($item->status !== 'blocked') {
            return back()->withErrors(['action' => 'Hanya item Terhambat yang bisa diselesaikan.']);
        }

        $item->update(['status' => 'on_hold']);
        $workOrderProgressService->sync($item->workOrder->refresh());

        return back()->with('status', 'Status Terhambat berhasil diselesaikan. Item kembali Menunggu.');
    }

    public function markBreakdown(MarkConditionRequest $request, Unit $unit, BlockedBreakdownService $service): RedirectResponse
    {
        Gate::authorize('markBreakdown', WorkOrder::class);
        $this->abortIfCannotAccessSite($request->user(), $unit->site_id);

        $service->markBreakdown($unit, $request->user(), $request->string('reason')->toString());

        return back()->with('status', 'Unit berhasil ditandai Rusak.');
    }

    public function storeInspection(
        StoreBreakdownInspectionRequest $request,
        Unit $unit,
        PlanningIntervalResolver $intervalResolver,
        WorkOrderProgressService $workOrderProgressService,
    ): RedirectResponse {
        Gate::authorize('markBreakdown', WorkOrder::class);
        $this->abortIfCannotAccessSite($request->user(), $unit->site_id);

        $unitPlanning = UnitPlanning::query()
            ->applicable()
            ->where('unit_id', $unit->id)
            ->findOrFail($request->integer('unit_planning_id'));

        $unitPlanning->load(['planningItem', 'unit']);
        $completedOdo = $request->integer('completed_odo');
        $interval = $intervalResolver->resolve($unitPlanning->planningItem, $unitPlanning->unit);

        $unitPlanning->update([
            'last_done_km' => $completedOdo,
            'last_done_date' => Carbon::today()->toDateString(),
            'next_due_km' => $completedOdo + $interval['interval_km'],
            'next_due_date' => Carbon::today()->addDays($interval['interval_days'])->toDateString(),
            'freeze_start' => null,
            'due_manually_set' => false,
        ]);

        $affectedWorkOrderIds = WorkOrderItem::query()
            ->applicable()
            ->where('unit_planning_id', $unitPlanning->id)
            ->where('status', 'breakdown')
            ->pluck('work_order_id');

        WorkOrderItem::query()
            ->whereIn('work_order_id', $affectedWorkOrderIds)
            ->where('unit_planning_id', $unitPlanning->id)
            ->where('status', 'breakdown')
            ->update([
                'status' => 'complete',
                'action' => 'breakdown',
                'completed_odo' => $completedOdo,
                'completed_date' => Carbon::today()->toDateString(),
                'freeze_end' => now(),
            ]);

        WorkOrder::query()
            ->whereKey($affectedWorkOrderIds)
            ->get()
            ->each(fn (WorkOrder $workOrder) => $workOrderProgressService->sync($workOrder));

        if (! WorkOrderItem::query()->applicable()->where('status', 'breakdown')->whereHas('workOrder', fn ($query) => $query->where('unit_id', $unit->id))->exists()) {
            $unit->update(['status' => 'active']);
        }

        return back()->with('status', 'Inspeksi unit rusak tersimpan, siklus berjalan normal kembali.');
    }

    private function abortIfCannotAccessSite(User $user, int $siteId): void
    {
        abort_unless(
            AccessScope::canAccessSite($user, $siteId, Site::query()->whereKey($siteId)->value('region_id')),
            403,
        );
    }
}

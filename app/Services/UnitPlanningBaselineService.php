<?php

namespace App\Services;

use App\Models\HighUsageFlag;
use App\Models\UnitPlanning;
use App\Models\WorkOrderItem;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class UnitPlanningBaselineService
{
    public function __construct(
        private PlanningIntervalResolver $intervalResolver,
        private MaintenanceTriggerService $maintenanceTriggerService,
        private HighUsageService $highUsageService,
    ) {}

    public function set(
        UnitPlanning $unitPlanning,
        ?int $lastDoneKm,
        ?CarbonImmutable $lastDoneDate,
        ?CarbonImmutable $targetDueDate = null,
    ): UnitPlanning {
        if ($lastDoneDate === null && $targetDueDate === null) {
            throw new InvalidArgumentException('Tanggal terakhir atau tanggal jatuh tempo wajib diisi.');
        }

        [$unitPlanning, $activeItemUpdated] = DB::transaction(function () use ($unitPlanning, $lastDoneKm, $lastDoneDate, $targetDueDate): array {
            $unitPlanning = UnitPlanning::query()
                ->whereKey($unitPlanning->id)
                ->lockForUpdate()
                ->firstOrFail();
            $unitPlanning->loadMissing(['unit', 'planningItem']);
            $interval = $this->intervalResolver->resolve($unitPlanning->planningItem, $unitPlanning->unit);
            $previousDueKm = $unitPlanning->next_due_km;
            $previousDueDate = $unitPlanning->next_due_date?->toDateString();
            $isEstimated = $lastDoneDate === null;
            $dueManuallySet = $lastDoneDate !== null && $targetDueDate !== null;

            if ($lastDoneDate === null) {
                if ($targetDueDate === null) {
                    throw new InvalidArgumentException('Tanggal jatuh tempo wajib diisi untuk data awal estimasi.');
                }

                $lastDoneDate = $targetDueDate->subDays($interval['interval_days']);
                $lastDoneKm = $this->estimateLastDoneKm(
                    $unitPlanning,
                    $lastDoneDate,
                    $interval['interval_days'],
                    $interval['interval_km'],
                );
            }

            $storedLastDoneKm = $lastDoneKm ?? 0;
            $nextDueKm = $isEstimated || $lastDoneKm === null
                ? null
                : $lastDoneKm + $interval['interval_km'];
            $nextDueDate = ($targetDueDate ?? $lastDoneDate->addDays($interval['interval_days']))->toDateString();

            $unitPlanning->update([
                'last_done_km' => $storedLastDoneKm,
                'last_done_date' => $lastDoneDate->toDateString(),
                'next_due_km' => $nextDueKm,
                'next_due_date' => $nextDueDate,
                'is_estimated' => $isEstimated,
                'due_manually_set' => $dueManuallySet,
            ]);

            $activeItem = WorkOrderItem::query()
                ->where('unit_planning_id', $unitPlanning->id)
                ->activeForBaselineUpdate()
                ->latest('id')
                ->lockForUpdate()
                ->first();

            if ($activeItem !== null) {
                $this->updateItemSnapshot($activeItem, $unitPlanning, $previousDueKm, $previousDueDate);
            }

            HighUsageFlag::query()
                ->where('unit_planning_id', $unitPlanning->id)
                ->whereNull('resolved_at')
                ->update(['resolved_at' => now(), 'updated_at' => now()]);

            return [$unitPlanning->refresh(), $activeItem !== null];
        });

        $this->maintenanceTriggerService->checkAndTrigger(
            $unitPlanning->unit->refresh(),
            $activeItemUpdated ? [$unitPlanning->id] : [],
        );
        $this->highUsageService->detect($unitPlanning->unit->refresh());

        return $unitPlanning->refresh();
    }

    public function updateItemSnapshot(WorkOrderItem $item, UnitPlanning $planning, ?int $previousDueKm, ?string $previousDueDate): void
    {
        $item->update([
            'baseline_last_done_km' => $planning->last_done_km,
            'baseline_last_done_date' => $planning->last_done_date?->toDateString(),
            'previous_due_km' => $previousDueKm,
            'previous_due_date' => $previousDueDate,
            'new_due_km' => $planning->next_due_km,
            'new_due_date' => $planning->next_due_date?->toDateString(),
        ]);
    }

    private function estimateLastDoneKm(
        UnitPlanning $unitPlanning,
        CarbonImmutable $lastDoneDate,
        int $intervalDays,
        int $intervalKm,
    ): int {
        if (! $unitPlanning->unit->has_odometer_reading || $unitPlanning->unit->current_odo === null) {
            return 1;
        }

        $elapsedDays = (int) $lastDoneDate->diffInDays(CarbonImmutable::today(), false);
        $clampedElapsedDays = max(0, min($elapsedDays, $intervalDays));
        $proportion = $intervalDays > 0 ? $clampedElapsedDays / $intervalDays : 0;
        $estimatedLastDoneKm = (int) round(
            (int) $unitPlanning->unit->current_odo - ($proportion * $intervalKm),
        );

        return max(1, $estimatedLastDoneKm);
    }
}

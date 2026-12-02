<?php

namespace App\Services;

use App\Models\InspectionLog;
use App\Models\SystemThreshold;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class InspectionService
{
    public function __construct(
        private MaintenanceTriggerService $maintenanceTriggerService,
        private BlockedBreakdownService $blockedBreakdownService,
        private HighUsageService $highUsageService,
        private PlanningIntervalResolver $intervalResolver,
    ) {}

    public function record(Unit $unit, int $odometer, User $mechanic, Carbon $date): InspectionLog
    {
        if ($odometer <= $unit->current_odo) {
            throw new InvalidArgumentException('Odometer baru harus lebih besar dari odometer unit saat ini.');
        }

        $isFirstOdometerReading = ! $unit->has_odometer_reading;

        return DB::transaction(function () use ($unit, $odometer, $mechanic, $date, $isFirstOdometerReading): InspectionLog {
            if ($unit->status === 'breakdown') {
                $this->blockedBreakdownService->unfreezeBreakdown($unit);
                $unit->refresh();
            }

            $inspectionDate = $date->copy()->startOfDay();

            $log = InspectionLog::query()->create([
                'unit_id' => $unit->id,
                'inspection_date' => $inspectionDate->toDateString(),
                'mechanic_id' => $mechanic->id,
                'odometer' => $odometer,
                'previous_odo' => $unit->current_odo,
            ]);

            $insufficientData = $this->refreshUnitAfterInspectionChange(
                $unit->refresh(),
                initializeMissingOdometerDueKm: $isFirstOdometerReading,
            );

            $log->setAttribute('insufficient_data', $insufficientData);

            return $log->refresh()->setAttribute('insufficient_data', $insufficientData);
        });
    }

    public function cancelToday(InspectionLog $log): void
    {
        DB::transaction(function () use ($log): void {
            $unit = $log->unit()->lockForUpdate()->firstOrFail();
            $fallbackOdometer = $log->previous_odo;

            $log->delete();

            $this->refreshUnitAfterInspectionChange($unit->refresh(), true, $fallbackOdometer);
        });
    }

    private function refreshUnitAfterInspectionChange(
        Unit $unit,
        bool $pruneStaleTriggers = false,
        ?int $fallbackOdometer = null,
        bool $initializeMissingOdometerDueKm = false,
    ): bool {
        $logs = InspectionLog::query()
            ->where('unit_id', $unit->id)
            ->orderBy('inspection_date')
            ->orderBy('id')
            ->get(['inspection_date', 'odometer']);

        $latestLog = $logs->last();
        $minimumInspectionData = (int) (SystemThreshold::query()
            ->where('key', 'min_inspection_data')
            ->value('value') ?? 3);

        $insufficientData = $logs->count() < $minimumInspectionData;
        $averageKmPerDay = null;

        if (! $insufficientData) {
            $firstLog = $logs->first();
            $days = max(1, Carbon::parse($firstLog->inspection_date)->diffInDays(Carbon::parse($latestLog->inspection_date)));
            $averageKmPerDay = (int) round(($latestLog->odometer - $firstLog->odometer) / $days);
        }

        $unit->forceFill([
            'current_odo' => $latestLog?->odometer ?? $fallbackOdometer ?? $unit->current_odo,
            'has_odometer_reading' => $latestLog !== null || $unit->has_odometer_reading,
            'avg_km_per_day' => $averageKmPerDay,
        ])->save();

        if ($initializeMissingOdometerDueKm && $latestLog !== null) {
            $this->initializeMissingOdometerDueKm($unit->refresh());
        }

        $this->repairImpossibleDueKm($unit);

        if ($pruneStaleTriggers) {
            $this->pruneStaleNormalTriggers($unit->refresh());
        }

        $this->maintenanceTriggerService->checkAndTrigger($unit->refresh());
        $this->highUsageService->detect($unit->refresh());

        return $insufficientData;
    }

    /**
     * Input KM hanya membetulkan due KM yang mustahil, bukan memaksakan interval.
     *
     * Syarat yang benar-benar harus dijaga cuma satu: due KM berada di depan KM
     * servis terakhir. Angka di bawah itu pasti rusak — misalnya 0 yang tertulis
     * saat pengajuan Tunda pada unit yang belum punya odometer. Selama masih di
     * depan last_done_km, angkanya dibiarkan apa adanya, termasuk yang sengaja
     * dimajukan lewat High Usage Window 2 atau dimundurkan lewat Tunda. Versi
     * sebelumnya memakai max(next_due_km, last_done_km + interval), sehingga
     * setiap pemajuan yang sudah disetujui SPV diam-diam dikembalikan ke jadwal
     * normal pada input KM berikutnya.
     */
    private function repairImpossibleDueKm(Unit $unit): void
    {
        $unit->unitPlannings()
            ->applicable()
            ->withBaseline()
            ->whereNotNull('next_due_km')
            ->whereColumn('next_due_km', '<=', 'last_done_km')
            ->with('planningItem:id,interval_km,interval_days')
            ->get()
            ->each(function (UnitPlanning $unitPlanning) use ($unit): void {
                $interval = $this->intervalResolver->resolve($unitPlanning->planningItem, $unit);

                $unitPlanning->update([
                    'next_due_km' => (int) $unitPlanning->last_done_km + $interval['interval_km'],
                    'due_manually_set' => false,
                ]);
            });
    }

    private function initializeMissingOdometerDueKm(Unit $unit): void
    {
        $unit->unitPlannings()
            ->applicable()
            ->withBaseline()
            ->whereNull('next_due_km')
            ->with('planningItem:id,interval_km,interval_days')
            ->get()
            ->each(function (UnitPlanning $unitPlanning) use ($unit): void {
                $interval = $this->intervalResolver->resolve($unitPlanning->planningItem, $unit);

                $unitPlanning->update([
                    'next_due_km' => $this->intervalResolver->nextDueKm(
                        (int) $unitPlanning->last_done_km,
                        (int) $unit->current_odo,
                        true,
                        $interval['interval_km'],
                    ),
                ]);
            });
    }

    private function pruneStaleNormalTriggers(Unit $unit): void
    {
        $warningKm = (int) (SystemThreshold::query()->where('key', 'warning_km')->value('value') ?? 500);
        $warningDays = (int) (SystemThreshold::query()->where('key', 'warning_days')->value('value') ?? 7);
        $today = CarbonImmutable::today();

        $staleItems = WorkOrderItem::query()
            ->applicable()
            ->where('status', 'on_hold')
            ->whereHas('workOrder', fn ($query) => $query
                ->where('unit_id', $unit->id)
                ->where('trigger_type', 'normal')
                ->where('status', 'open'))
            ->with(['unitPlanning.planningItem', 'unitPlanning.unit', 'workOrder'])
            ->get()
            ->filter(function (WorkOrderItem $item) use ($unit, $warningKm, $warningDays, $today): bool {
                $planning = $item->unitPlanning;

                if (! $planning) {
                    return false;
                }

                // Sama dengan pemicu: KM yang tidak lengkap tidak membuat tugas
                // usang selama tanggal jatuh temponya masih jadi acuan.
                if (! $planning->isDueEligible()) {
                    return true;
                }

                $kmDueSoon = $planning->isDueByKm()
                    && $unit->current_odo >= ($planning->next_due_km - $warningKm);
                $dateDueSoon = $planning->isDueByDate()
                    && $today->greaterThanOrEqualTo(CarbonImmutable::parse($planning->next_due_date)->subDays($warningDays));

                return ! ($kmDueSoon || $dateDueSoon);
            });

        $workOrderIds = $staleItems->pluck('work_order_id')->unique();

        $staleItems->each->delete();

        WorkOrder::query()
            ->whereIn('id', $workOrderIds)
            ->whereDoesntHave('items')
            ->delete();
    }
}

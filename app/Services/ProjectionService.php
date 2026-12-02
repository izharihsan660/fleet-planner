<?php

namespace App\Services;

use App\Models\ManualProjection;
use App\Models\SystemThreshold;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Models\WorkOrderItem;
use App\Support\AccessScope;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

class ProjectionService
{
    /**
     * Jendela proyeksi dihitung berbasis hari, bukan bulan kalender, supaya
     * basisnya sama dengan due date unit_plannings (next_due_date =
     * last_done_date + interval_days). 1 bulan = 30 hari, 2 bulan = 60 hari,
     * 3 bulan = 90 hari.
     *
     * Ini satu-satunya sumber angka basis periode. Semua tempat lain —
     * validasi request, response, sampai label di frontend — menurunkan
     * nilainya lewat periodDays()/periodOptions(), tidak menulis ulang
     * angkanya sendiri.
     */
    public const DAYS_PER_PERIOD_MONTH = 30;

    /**
     * Pilihan periode yang boleh diminta dari halaman Proyeksi.
     *
     * @var array<int, int>
     */
    public const SELECTABLE_PERIOD_MONTHS = [1, 2, 3];

    public function periodDays(int $months): int
    {
        return max(0, $months) * static::DAYS_PER_PERIOD_MONTH;
    }

    /**
     * Daftar pilihan periode beserta panjang harinya, untuk dipakai frontend
     * sebagai sumber label dropdown.
     *
     * @return array<int, array{months: int, days: int}>
     */
    public function periodOptions(): array
    {
        return array_map(
            fn (int $months): array => ['months' => $months, 'days' => $this->periodDays($months)],
            static::SELECTABLE_PERIOD_MONTHS,
        );
    }

    /**
     * @param  array<int, int>  $unitIds
     * @return Collection<int, Unit>
     */
    public function unitsForExport(array $unitIds): Collection
    {
        return Unit::query()
            ->with(['site:id,name,region,region_id', 'site.area:id,name'])
            ->whereKey($unitIds)
            ->get(['id', 'brand', 'type', 'site_id'])
            ->keyBy('id');
    }

    /**
     * @return array{period_months: int, period_days: int, period_end: string, excluded_date_without_source_count: int, by_unit: array<int, array<string, mixed>>, by_item: array<int, array<string, mixed>>, by_part: array<int, array<string, mixed>>, warnings: array<int, array<string, mixed>>}
     */
    public function calculate(int $months, ?int $siteId = null, ?int $regionId = null, ?User $manualScopeUser = null): array
    {
        $periodStart = CarbonImmutable::today();
        $remainingDays = $this->periodDays($months);
        $periodEnd = $periodStart->addDays($remainingDays);

        $thresholds = SystemThreshold::query()
            ->whereIn('key', ['min_inspection_data', 'rolling_window_days'])
            ->pluck('value', 'key');

        $minimumInspectionData = (int) ($thresholds->get('min_inspection_data') ?? 0);
        $rollingWindowDays = max(1, (int) ($thresholds->get('rolling_window_days') ?? 30));

        $units = Unit::query()
            ->with([
                'site:id,name,region',
                'inspectionLogs:id,unit_id,inspection_date,odometer,previous_odo',
                'unitPlannings' => fn ($query) => $query
                    ->applicable()
                    ->with('planningItem:id,name,interval_km,interval_days'),
            ])
            ->where('status', '!=', 'inactive')
            ->when($regionId !== null, fn ($query) => $query->whereHas('site', fn ($siteQuery) => $siteQuery->where('region_id', $regionId)))
            ->when($siteId !== null, fn ($query) => $query->where('site_id', $siteId))
            ->orderBy('current_plate')
            ->get();

        $manualByUnit = ManualProjection::query()->active()
            ->whereHas('workOrderItem', fn (Builder $query) => $query->whereNotNull('approved_at')
                ->whereNotIn('status', ['pending_create', 'replace', 'postpone', 'complete', 'cancelled', 'rejected'])
                ->whereHas('workOrder', fn (Builder $workOrderQuery) => $workOrderQuery->whereNotIn('status', ['complete', 'cancelled'])))
            ->whereIntegerInRaw('unit_id', $units->modelKeys())
            ->when($manualScopeUser !== null, fn (Builder $query) => $query->whereHas('unit', fn (Builder $query) => AccessScope::applySiteScope($query, $manualScopeUser)))
            ->whereDate('target_date', '<=', $periodEnd->toDateString())
            ->with(['planningItem:id,name', 'unitPlanning'])
            ->get()->groupBy('unit_id');

        $byUnit = [];
        $flatItems = collect();
        $warnings = [];
        $excludedDateWithoutSourceCount = 0;

        foreach ($units as $unit) {
            $inspectionCount = $unit->inspectionLogs->count();
            $hasProjectionOdometerData = $unit->has_odometer_reading && $inspectionCount >= $minimumInspectionData;
            $insufficientData = ! $hasProjectionOdometerData;
            $averageKmPerDay = $hasProjectionOdometerData ? $this->averageKmPerDayForProjection($unit->id, $unit->inspectionLogs, $rollingWindowDays) : 0.0;
            $estimatedPeriodOdometer = (int) round($unit->current_odo + ($averageKmPerDay * $remainingDays));
            $unitItems = collect();

            foreach ($unit->unitPlannings as $unitPlanning) {
                $baselineKmMissing = $unitPlanning->isBaselineMissing();
                $kmPathAllowed = $hasProjectionOdometerData && $unitPlanning->isDueByKm();
                $datePathAllowed = $unitPlanning->isDueByDate()
                    && (! $baselineKmMissing || $this->hasDateSource($unitPlanning));
                $dueByKm = $kmPathAllowed && $unitPlanning->next_due_km <= $estimatedPeriodOdometer;
                $dateDueInPeriod = $unitPlanning->isDueByDate()
                    && CarbonImmutable::parse($unitPlanning->next_due_date)->lessThanOrEqualTo($periodEnd);
                $dueByDate = $datePathAllowed && $dateDueInPeriod;

                if ($dateDueInPeriod && ! $datePathAllowed) {
                    $excludedDateWithoutSourceCount++;
                }

                if (! $dueByKm && ! $dueByDate) {
                    continue;
                }

                $estimatedDueDate = $this->estimatedDueDate($unitPlanning, $unit->current_odo, $averageKmPerDay, $periodEnd, $kmPathAllowed);
                $estimatedDueKm = $unitPlanning->next_due_km ?? $estimatedPeriodOdometer;

                $projectionItem = [
                    'unit_id' => $unit->id,
                    'unit_planning_id' => $unitPlanning->id,
                    'planning_item_id' => $unitPlanning->planning_item_id,
                    'planning_item_name' => $unitPlanning->planningItem?->name ?? '-',
                    'plate_number' => $unit->current_plate,
                    'site_id' => $unit->site_id,
                    'site_name' => $unit->site?->name ?? '-',
                    'estimated_due_date' => $estimatedDueDate,
                    'estimated_due_km' => $estimatedDueKm,
                    'estimated_quantity' => 1,
                    'trigger' => $dueByKm && $dueByDate ? 'both' : ($dueByKm ? 'km' : 'date'),
                    'has_manual' => false,
                    'manual_reason' => null,
                    'baseline_km_missing' => $baselineKmMissing,
                    'insufficient_data' => $insufficientData,
                    'data_status_message' => $insufficientData ? $this->insufficientDataMessage() : null,
                ];

                $unitItems->push($projectionItem);
            }

            $unitItems = $unitItems->keyBy('planning_item_id');

            foreach ($manualByUnit->get($unit->id, collect()) as $manual) {
                $existing = $unitItems->get($manual->planning_item_id);
                $targetDate = $manual->target_date->toDateString();

                if ($existing !== null) {
                    $existing['has_manual'] = true;

                    if ($existing['estimated_due_date'] === null || $targetDate < $existing['estimated_due_date']) {
                        $existing['estimated_due_date'] = $targetDate;
                        $existing['trigger'] = 'manual';
                        $existing['manual_reason'] = $manual->reason->label();
                    }

                    $unitItems->put($manual->planning_item_id, $existing);

                    continue;
                }

                $unitItems->put($manual->planning_item_id, [
                    'unit_id' => $unit->id,
                    'unit_planning_id' => $manual->unit_planning_id,
                    'planning_item_id' => $manual->planning_item_id,
                    'planning_item_name' => $manual->planningItem->name,
                    'plate_number' => $unit->current_plate,
                    'site_id' => $unit->site_id,
                    'site_name' => $unit->site?->name ?? '-',
                    'estimated_due_date' => $targetDate,
                    'estimated_due_km' => null,
                    'estimated_quantity' => 1,
                    'trigger' => 'manual',
                    'has_manual' => true,
                    'manual_reason' => $manual->reason->label(),
                    'baseline_km_missing' => $manual->unitPlanning?->isBaselineMissing() ?? true,
                    'insufficient_data' => $insufficientData,
                    'data_status_message' => $insufficientData ? $this->insufficientDataMessage() : null,
                ]);
            }

            $flatItems = $flatItems->concat($unitItems->values());

            if ($insufficientData) {
                $warnings[] = [
                    'unit_id' => $unit->id,
                    'plate_number' => $unit->current_plate,
                    'site_name' => $unit->site?->name ?? '-',
                    'inspection_count' => $inspectionCount,
                    'minimum_required' => $minimumInspectionData,
                    'has_odometer_reading' => $unit->has_odometer_reading,
                    'message' => $this->insufficientDataMessage(),
                ];
            }

            if ($unitItems->isNotEmpty()) {
                $byUnit[] = [
                    'unit_id' => $unit->id,
                    'plate_number' => $unit->current_plate,
                    'site_id' => $unit->site_id,
                    'site_name' => $unit->site?->name ?? '-',
                    'current_odo' => $unit->current_odo,
                    'avg_km_per_day' => $averageKmPerDay,
                    'estimated_period_odo' => $estimatedPeriodOdometer,
                    'insufficient_data' => $insufficientData,
                    'data_status_message' => $insufficientData ? $this->insufficientDataMessage() : null,
                    'items' => $unitItems->values()->all(),
                ];
            }
        }

        return [
            'period_months' => $months,
            'period_days' => $remainingDays,
            'period_end' => $periodEnd->toDateString(),
            'excluded_date_without_source_count' => $excludedDateWithoutSourceCount,
            'by_unit' => $byUnit,
            'by_item' => $this->groupByPlanningItem($flatItems),
            'by_part' => $this->groupByPlanningItem($flatItems),
            'warnings' => $warnings,
        ];
    }

    /**
     * @param  Collection<int, mixed>  $inspectionLogs
     */
    private function averageKmPerDayForProjection(int $unitId, Collection $inspectionLogs, int $windowDays): float
    {
        $logs = $inspectionLogs->sortBy('inspection_date')->values();

        if ($logs->count() < 2) {
            return 0.0;
        }

        $today = CarbonImmutable::today();
        $windowStart = $today->subDays($windowDays);

        $windowLogs = $logs->filter(
            fn ($log): bool => CarbonImmutable::parse($log->inspection_date)->greaterThanOrEqualTo($windowStart)
        )->values();

        if ($windowLogs->count() < 2) {
            $windowLogs = $logs;
        }

        if ($windowLogs->count() < 2) {
            return 0.0;
        }

        $first = $windowLogs->first();
        $last = $windowLogs->last();
        $totalKm = max(0, $last->odometer - $first->odometer);

        $firstDate = CarbonImmutable::parse($first->inspection_date);
        $lastDate = CarbonImmutable::parse($last->inspection_date);
        $totalDays = max(1, $firstDate->diffInDays($lastDate));

        $breakdownDays = $this->countBreakdownDays($unitId, $firstDate, $lastDate);
        $effectiveDays = max(1, $totalDays - $breakdownDays);

        return round($totalKm / $effectiveDays, 2);
    }

    private function countBreakdownDays(int $unitId, CarbonImmutable $from, CarbonImmutable $to): int
    {
        $items = WorkOrderItem::query()
            ->applicable()
            ->whereHas('workOrder', fn ($query) => $query->where('unit_id', $unitId))
            ->whereIn('status', ['breakdown', 'complete'])
            ->where('action', 'breakdown')
            ->whereNotNull('freeze_start')
            ->get(['freeze_start', 'freeze_end']);

        $intervals = [];

        foreach ($items as $item) {
            $freezeStart = CarbonImmutable::parse($item->freeze_start)->startOfDay();
            $freezeEnd = $item->freeze_end
                ? CarbonImmutable::parse($item->freeze_end)->startOfDay()
                : $to;

            $overlapStart = $freezeStart->max($from);
            $overlapEnd = $freezeEnd->min($to);

            if ($overlapStart->lessThan($overlapEnd)) {
                $intervals[] = [$overlapStart, $overlapEnd];
            }
        }

        if ($intervals === []) {
            return 0;
        }

        usort($intervals, fn (array $first, array $second): int => $first[0]->lessThan($second[0]) ? -1 : 1);

        $days = 0;
        [$currentStart, $currentEnd] = array_shift($intervals);

        foreach ($intervals as [$start, $end]) {
            if ($start->lessThanOrEqualTo($currentEnd)) {
                $currentEnd = $end->greaterThan($currentEnd) ? $end : $currentEnd;

                continue;
            }

            $days += (int) $currentStart->diffInDays($currentEnd);
            [$currentStart, $currentEnd] = [$start, $end];
        }

        $days += (int) $currentStart->diffInDays($currentEnd);

        return $days;
    }

    private function hasDateSource(UnitPlanning $unitPlanning): bool
    {
        return $unitPlanning->last_done_date !== null
            || $unitPlanning->due_manually_set === true
            || $unitPlanning->is_estimated === true;
    }

    private function estimatedDueDate(UnitPlanning $unitPlanning, int $currentOdometer, float $averageKmPerDay, CarbonImmutable $periodEnd, bool $kmPathAllowed): ?string
    {
        $dateByKm = null;

        if ($kmPathAllowed && $unitPlanning->next_due_km !== null && $averageKmPerDay > 0) {
            $remainingKm = max(0, $unitPlanning->next_due_km - $currentOdometer);
            $dateByKm = CarbonImmutable::today()->addDays((int) ceil($remainingKm / $averageKmPerDay));
        }

        $dateBySchedule = $unitPlanning->next_due_date !== null
            ? CarbonImmutable::parse($unitPlanning->next_due_date)
            : null;

        $dates = collect([$dateByKm, $dateBySchedule])
            ->filter(fn (?CarbonImmutable $date): bool => $date !== null)
            ->sort();

        return $dates->first()?->min($periodEnd)->toDateString();
    }

    /**
     * @param  Collection<int, array<string, mixed>>  $items
     * @return array<int, array<string, mixed>>
     */
    private function groupByPlanningItem(Collection $items): array
    {
        return $items
            ->groupBy('planning_item_id')
            ->map(fn (Collection $group): array => [
                'planning_item_id' => $group->first()['planning_item_id'],
                'planning_item_name' => $group->first()['planning_item_name'],
                'total_estimated_quantity' => $group->sum('estimated_quantity'),
                'items' => $group->values()->all(),
            ])
            ->sortBy('planning_item_name')
            ->values()
            ->all();
    }

    private function insufficientDataMessage(): string
    {
        return 'Data KM belum tersedia — menunggu input mekanik';
    }
}

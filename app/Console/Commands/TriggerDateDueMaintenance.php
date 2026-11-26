<?php

namespace App\Console\Commands;

use App\Models\SystemThreshold;
use App\Models\Unit;
use App\Services\MaintenanceTriggerService;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Builder;

/**
 * Pemicu otomatis biasanya berjalan saat input KM. Unit yang KM-nya tidak
 * lengkap atau jarang diinput tidak pernah dapat tugas walau tanggal jatuh
 * temponya sudah dekat/lewat. Command harian ini memakai tanggal sebagai
 * acuan, lewat pemicu yang sama dengan input KM (anti-duplikat, unit Tidak
 * Aktif dilewati, notifikasi tugas baru tetap terkirim).
 */
class TriggerDateDueMaintenance extends Command
{
    protected $signature = 'maintenance:trigger-date-due {--dry-run : Tampilkan unit yang akan diproses tanpa membuat tugas}';

    protected $description = 'Buat tugas perawatan dari tanggal jatuh tempo tanpa menunggu input KM.';

    public function handle(MaintenanceTriggerService $triggerService): int
    {
        $warningDays = (int) (SystemThreshold::query()->where('key', 'warning_days')->value('value') ?? 7);
        $cutoffDate = CarbonImmutable::today()->addDays($warningDays)->toDateString();

        $units = Unit::query()
            // Unit Rusak sedang dibekukan; unit Tidak Aktif tidak beroperasi.
            ->whereNotIn('status', ['breakdown', 'inactive'])
            ->whereHas('unitPlannings', fn (Builder $query): Builder => $query
                ->applicable()
                ->whereNotNull('next_due_date')
                ->whereDate('next_due_date', '<=', $cutoffDate)
                ->whereDoesntHave('workOrderItems', fn (Builder $itemQuery): Builder => $itemQuery->blocking()))
            ->orderBy('id')
            ->get();

        if ($this->option('dry-run')) {
            $this->info("{$units->count()} unit punya item yang jatuh tempo menurut tanggal (≤ {$cutoffDate}) tanpa tugas aktif.");
            $this->table(['Plat', 'Lokasi'], $units->load('site:id,name')->map(fn (Unit $unit): array => [$unit->current_plate, $unit->site?->name ?? '-'])->all());

            return self::SUCCESS;
        }

        $createdCount = $units->sum(fn (Unit $unit): int => count($triggerService->checkAndTrigger($unit)));

        $this->info("{$createdCount} tugas dibuat dari {$units->count()} unit.");

        return self::SUCCESS;
    }
}

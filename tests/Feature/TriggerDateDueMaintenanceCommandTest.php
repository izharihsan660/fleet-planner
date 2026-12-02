<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\PlanningItem;
use App\Models\Site;
use App\Models\SystemThreshold;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TriggerDateDueMaintenanceCommandTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        SystemThreshold::query()->updateOrCreate(['key' => 'warning_days'], ['value' => '7']);
        SystemThreshold::query()->updateOrCreate(['key' => 'warning_km'], ['value' => '500']);
    }

    public function test_creates_task_from_due_date_for_unit_without_km_data(): void
    {
        $site = Site::query()->create(['name' => 'Site Test', 'region' => 'Region Test']);
        User::factory()->create(['role' => UserRole::PlannerArea, 'site_id' => $site->id]);
        [$unit, $planning] = $this->unitWithDateOnlyPlanning($site, today()->subDays(3)->toDateString(), hasOdometer: false);

        $this->artisan('maintenance:trigger-date-due')->assertSuccessful();

        $this->assertDatabaseHas('work_order_items', ['unit_planning_id' => $planning->id, 'status' => 'on_hold']);
        $this->assertDatabaseHas('notifications', ['type' => 'task_auto_generated']);

        // Menjalankan ulang tidak membuat tugas ganda.
        $this->artisan('maintenance:trigger-date-due')->assertSuccessful();
        $this->assertSame(1, WorkOrderItem::query()->where('unit_planning_id', $planning->id)->count());
    }

    public function test_skips_plannings_outside_the_warning_window_and_without_any_due_reference(): void
    {
        $site = Site::query()->create(['name' => 'Site Test', 'region' => 'Region Test']);
        [, $farPlanning] = $this->unitWithDateOnlyPlanning($site, today()->addDays(30)->toDateString());
        [$unit, $noReference] = $this->unitWithDateOnlyPlanning($site, null);

        $this->artisan('maintenance:trigger-date-due')->assertSuccessful();

        $this->assertDatabaseMissing('work_order_items', ['unit_planning_id' => $farPlanning->id]);
        $this->assertDatabaseMissing('work_order_items', ['unit_planning_id' => $noReference->id]);
    }

    public function test_skips_broken_down_and_inactive_units(): void
    {
        $site = Site::query()->create(['name' => 'Site Test', 'region' => 'Region Test']);
        [$brokenUnit, $brokenPlanning] = $this->unitWithDateOnlyPlanning($site, today()->subDay()->toDateString());
        [$inactiveUnit, $inactivePlanning] = $this->unitWithDateOnlyPlanning($site, today()->subDay()->toDateString());
        $brokenUnit->update(['status' => 'breakdown']);
        $inactiveUnit->update(['status' => 'inactive']);

        $this->artisan('maintenance:trigger-date-due')->assertSuccessful();

        $this->assertDatabaseMissing('work_order_items', ['unit_planning_id' => $brokenPlanning->id]);
        $this->assertDatabaseMissing('work_order_items', ['unit_planning_id' => $inactivePlanning->id]);
    }

    public function test_dry_run_creates_nothing(): void
    {
        $site = Site::query()->create(['name' => 'Site Test', 'region' => 'Region Test']);
        [, $planning] = $this->unitWithDateOnlyPlanning($site, today()->subDays(3)->toDateString());

        $this->artisan('maintenance:trigger-date-due', ['--dry-run' => true])
            ->expectsOutputToContain('1 unit')
            ->assertSuccessful();

        $this->assertDatabaseMissing('work_order_items', ['unit_planning_id' => $planning->id]);
        $this->assertSame(0, WorkOrder::query()->count());
    }

    /**
     * @return array{Unit, UnitPlanning}
     */
    private function unitWithDateOnlyPlanning(Site $site, ?string $nextDueDate, bool $hasOdometer = true): array
    {
        $unit = Unit::query()->create([
            'site_id' => $site->id,
            'customer' => 'Customer Test',
            'current_plate' => 'KT '.fake()->unique()->numberBetween(1000, 9999).' AA',
            'type' => 'Pickup',
            'brand' => 'Toyota',
            'year' => 2024,
            'current_odo' => $hasOdometer ? 5000 : 0,
            'has_odometer_reading' => $hasOdometer,
            'status' => 'active',
        ]);
        $planningItem = PlanningItem::query()->create(['name' => 'Item '.$unit->id, 'interval_km' => 10000, 'interval_days' => 90]);
        $planning = UnitPlanning::query()->updateOrCreate(
            ['unit_id' => $unit->id, 'planning_item_id' => $planningItem->id],
            ['last_done_km' => 0, 'last_done_date' => null, 'next_due_km' => null, 'next_due_date' => $nextDueDate],
        );

        return [$unit, $planning];
    }
}

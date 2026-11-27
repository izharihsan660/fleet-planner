<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Enums\VehicleCategory;
use App\Models\PlanningItem;
use App\Models\Site;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Services\MaintenanceTriggerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class UnitStatusRulesTest extends TestCase
{
    use RefreshDatabase;

    public function test_master_data_form_cannot_set_breakdown_or_free_text_status(): void
    {
        $site = $this->createSite();
        $admin = User::factory()->create(['role' => UserRole::Superadmin]);

        $this->actingAs($admin)
            ->post(route('units.store'), $this->unitData($site, ['status' => 'breakdown']))
            ->assertSessionHasErrors('status');
        $this->actingAs($admin)
            ->post(route('units.store'), $this->unitData($site, ['status' => 'rusak berat']))
            ->assertSessionHasErrors('status');

        $unit = $this->createUnit($site);

        $this->actingAs($admin)
            ->put(route('units.update', $unit), $this->unitData($site, ['status' => 'breakdown']))
            ->assertSessionHasErrors('status');
        $this->assertSame('active', $unit->refresh()->status);

        $this->actingAs($admin)
            ->put(route('units.update', $unit), $this->unitData($site, ['status' => 'inactive']))
            ->assertSessionHasNoErrors();
        $this->assertSame('inactive', $unit->refresh()->status);
    }

    public function test_master_data_form_cannot_take_a_unit_out_of_breakdown(): void
    {
        $site = $this->createSite();
        $admin = User::factory()->create(['role' => UserRole::Superadmin]);
        $unit = $this->createUnit($site, ['status' => 'breakdown']);

        $this->actingAs($admin)
            ->put(route('units.update', $unit), $this->unitData($site, ['status' => 'active']))
            ->assertSessionHasErrors('status');
        $this->assertSame('breakdown', $unit->refresh()->status);

        $this->actingAs($admin)
            ->put(route('units.update', $unit), $this->unitData($site, ['status' => 'breakdown', 'customer' => 'PT Baru']))
            ->assertSessionHasNoErrors();
        $this->assertSame('PT Baru', $unit->refresh()->customer);
    }

    public function test_inactive_unit_gets_no_new_tasks(): void
    {
        $site = $this->createSite();
        $unit = $this->createUnit($site, ['status' => 'inactive', 'current_odo' => 9800]);
        $planningItem = PlanningItem::query()->create(['name' => 'Ganti Oli', 'interval_km' => 5000, 'interval_days' => 90]);
        UnitPlanning::query()->create([
            'unit_id' => $unit->id,
            'planning_item_id' => $planningItem->id,
            'last_done_km' => 5000,
            'last_done_date' => today()->subDays(80)->toDateString(),
            'next_due_km' => 10000,
            'next_due_date' => today()->addDays(2)->toDateString(),
        ]);

        $this->assertSame([], app(MaintenanceTriggerService::class)->checkAndTrigger($unit));
        $this->assertDatabaseCount('work_order_items', 0);

        $unit->update(['status' => 'active']);

        $this->assertCount(1, app(MaintenanceTriggerService::class)->checkAndTrigger($unit->refresh()));
    }

    public function test_inactive_unit_is_hidden_from_km_input_and_rejected_on_submit(): void
    {
        $site = $this->createSite();
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $site->id]);
        $activeUnit = $this->createUnit($site, ['current_plate' => 'KT 1111 AA']);
        $inactiveUnit = $this->createUnit($site, ['current_plate' => 'KT 2222 BB', 'status' => 'inactive']);

        $plates = collect($this->actingAs($mechanic)->get(route('inspections.create'))->assertOk()->inertiaProps('units.data'))
            ->pluck('current_plate');

        $this->assertTrue($plates->contains($activeUnit->current_plate));
        $this->assertFalse($plates->contains($inactiveUnit->current_plate));

        $this->actingAs($mechanic)->post(route('inspections.store'), [
            'unit_id' => $inactiveUnit->id,
            'inspection_date' => today()->toDateString(),
            'odometer' => 1500,
        ])->assertSessionHasErrors('unit_id');

        $this->assertSame(1000, $inactiveUnit->refresh()->current_odo);
    }

    public function test_unit_odometer_is_limited_to_six_digits(): void
    {
        $site = $this->createSite();
        $admin = User::factory()->create(['role' => UserRole::Superadmin]);

        $this->actingAs($admin)
            ->post(route('units.store'), $this->unitData($site, ['current_odo' => 1234567]))
            ->assertSessionHasErrors('current_odo');

        $unit = $this->createUnit($site);

        $this->actingAs($admin)
            ->put(route('units.update', $unit), $this->unitData($site, ['current_odo' => 1000000]))
            ->assertSessionHasErrors('current_odo');
        $this->assertSame(1000, $unit->refresh()->current_odo);
    }

    private function createSite(): Site
    {
        return Site::query()->create(['name' => 'Balikpapan', 'region' => 'Kalimantan']);
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function createUnit(Site $site, array $overrides = []): Unit
    {
        return Unit::query()->create(array_merge([
            'site_id' => $site->id,
            'customer' => 'PT Test',
            'current_plate' => 'KT 1234 AA',
            'type' => 'Hilux',
            'brand' => 'Toyota',
            'year' => 2024,
            'current_odo' => 1000,
            'status' => 'active',
        ], $overrides));
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function unitData(Site $site, array $overrides = []): array
    {
        return array_merge([
            'site_id' => $site->id,
            'customer' => 'PT Test',
            'current_plate' => 'KT 1234 AA',
            'type' => 'Hilux',
            'brand' => 'Toyota',
            'vehicle_category' => VehicleCategory::PickupSuv->value,
            'year' => 2024,
            'current_odo' => 1000,
            'status' => 'active',
        ], $overrides);
    }
}

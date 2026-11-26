<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Notification;
use App\Models\PlanningItem;
use App\Models\Region;
use App\Models\Site;
use App\Models\Unit;
use App\Models\UnitPlanning;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class WorkListTest extends TestCase
{
    use RefreshDatabase;

    public function test_daftar_kerja_shows_region_on_hold_and_overdue_items_ordered_by_late_days(): void
    {
        [$planner, $firstSite, $secondSite] = $this->createRegionUserAndSites();
        $lateItem = $this->createWorkListItem($firstSite, 'KT 1001 AA', 'Filter Oli', 'overdue', today()->subDays(12)->toDateString());
        $lessLateItem = $this->createWorkListItem($secondSite, 'KT 2002 BB', 'Brake Pad', 'overdue', today()->subDays(3)->toDateString());
        $safeItem = $this->createWorkListItem($firstSite, 'KT 3003 CC', 'Air Filter', 'on_hold', today()->addDays(5)->toDateString());
        $outsideSite = Site::query()->create(['name' => 'Site Luar', 'region' => 'Region Luar', 'region_id' => Region::query()->create(['name' => 'Region Luar'])->id]);
        $outsideItem = $this->createWorkListItem($outsideSite, 'KT 9999 ZZ', 'Outside Item', 'overdue', today()->subDays(30)->toDateString());

        $this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('WorkList/Index')
                ->has('items', 3)
                ->where('items.0.id', $lateItem->id)
                ->where('items.0.status_label', 'Telat 12 hari')
                ->where('items.1.id', $lessLateItem->id)
                ->where('items.2.id', $safeItem->id)
                ->missing('items.3')
            );

        $this->assertNotContains($outsideItem->id, collect($this->actingAs($planner)->get(route('work-list.index'))->viewData('page')['props']['items'])->pluck('id'));
    }

    /**
     * Regresi pola "visibility ikut status container": Daftar Kerja dulu memfilter
     * work_orders.status in ('open','in_progress'), jadi item yang kembali
     * applicable di bawah WO yang sudah terminal — misalnya lewat jalur
     * exclude → complete → un-exclude — hilang dari daftar padahal masih overdue.
     */
    public function test_daftar_kerja_shows_applicable_items_under_terminal_work_orders(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $completeWorkOrderItem = $this->createWorkListItem($site, 'KT 4004 DD', 'Filter Solar', 'overdue', today()->subDays(6)->toDateString());
        $completeWorkOrderItem->workOrder->update(['status' => 'complete']);

        $cancelledWorkOrderItem = $this->createWorkListItem($site, 'KT 5005 EE', 'Filter Udara', 'on_hold', today()->addDays(3)->toDateString());
        $cancelledWorkOrderItem->workOrder->update(['status' => 'cancelled']);

        $this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('items', 2)
                ->where('items.0.id', $completeWorkOrderItem->id)
                ->where('items.0.status_label', 'Telat 6 hari')
                ->where('items.1.id', $cancelledWorkOrderItem->id)
            );

        // Item yang benar-benar selesai tetap tidak boleh muncul — yang menentukan
        // status itemnya sendiri, bukan status WO induknya (ke dua arah).
        $completeWorkOrderItem->update(['status' => 'complete']);

        $this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('items', 1)
                ->where('items.0.id', $cancelledWorkOrderItem->id)
            );
    }

    public function test_item_under_terminal_work_order_can_still_be_submitted_from_daftar_kerja(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $item = $this->createWorkListItem($site, 'KT 6006 FF', 'Filter Oli', 'overdue', today()->subDays(4)->toDateString());
        $item->workOrder->update(['status' => 'complete']);
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $site->id]);
        User::factory()->create(['role' => UserRole::SpvHo]);

        $this->actingAs($planner)
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'replace',
                    'item_ids' => [$item->id],
                    'assigned_mechanic_id' => $mechanic->id,
                    'scheduled_date' => today()->addDay()->toDateString(),
                ]],
            ])
            ->assertRedirect(route('work-list.index'));

        $this->assertSame('replace', $item->refresh()->status);
    }

    public function test_daftar_kerja_filters_multiple_items_and_can_hide_incomplete_baselines(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $completeItem = $this->createWorkListItem($site, 'KT 1001 AA', 'PM Check / Reguler Services', 'overdue', today()->subDays(2)->toDateString());
        $completeItem->workOrder->unit->update(['has_odometer_reading' => true]);
        $completeItem->unitPlanning->update(['last_done_km' => 500]);

        $incompleteItem = $this->createWorkListItem($site, 'KT 1002 AA', 'Service A', 'overdue', today()->subDay()->toDateString());
        $incompleteItem->workOrder->unit->update(['has_odometer_reading' => false]);
        $otherItem = $this->createWorkListItem($site, 'KT 1003 AA', 'Brake Pad', 'overdue', today()->subDays(10)->toDateString());
        $selectedPlanningItemIds = [$completeItem->planning_item_id, $incompleteItem->planning_item_id];

        $this->actingAs($planner)
            ->get(route('work-list.index', ['planning_item_ids' => $selectedPlanningItemIds]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('items', 2)
                ->where('items.0.id', $completeItem->id)
                ->where('items.0.is_priority', true)
                ->where('filters.planning_item_ids', $selectedPlanningItemIds)
                ->where('filters.include_incomplete_baseline', true)
            );

        $this->actingAs($planner)
            ->get(route('work-list.index', [
                'planning_item_ids' => $selectedPlanningItemIds,
                'include_incomplete_baseline' => 0,
            ]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('items', 1)
                ->where('items.0.id', $completeItem->id)
                ->where('filters.include_incomplete_baseline', false)
            );

        $this->assertNotContains($otherItem->id, collect($this->actingAs($planner)
            ->get(route('work-list.index', ['planning_item_ids' => $selectedPlanningItemIds]))
            ->viewData('page')['props']['items'])->pluck('id'));
    }

    public function test_daftar_kerja_groups_missing_baseline_items_separately_from_trigger_tasks(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $triggerItem = $this->createWorkListItem($site, 'KT 1101 AA', 'Filter Oli', 'overdue', today()->subDay()->toDateString());
        $baselineItem = $this->createWorkListItem($site, 'KT 1102 AA', 'Brake Pad', 'overdue', today()->subDays(10)->toDateString());
        $baselineItem->unitPlanning->update([
            'last_done_km' => 0,
            'last_done_date' => today()->subMonth()->toDateString(),
            'next_due_km' => null,
            'next_due_date' => null,
        ]);

        $this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('items', 1)
                ->where('items.0.id', $triggerItem->id)
                ->has('baselineItems', 1)
                ->where('baselineItems.0.id', $baselineItem->id)
                ->where('baselineItems.0.status_label', 'Data Awal Belum Diisi')
                ->where('baselineItems.0.due_km', null)
                ->where('baselineItems.0.due_date', null)
            );
    }

    public function test_daftar_kerja_defaults_to_priority_and_supports_due_date_and_due_km_sorting(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $regularItem = $this->createWorkListItem($site, 'KT 2001 AA', 'Brake Shoe', 'overdue', today()->subDays(10)->toDateString());
        $regularItem->unitPlanning->update(['next_due_km' => 5000]);
        $priorityItem = $this->createWorkListItem($site, 'KT 2002 AA', 'Service B', 'on_hold', today()->addDays(5)->toDateString());
        $priorityItem->unitPlanning->update(['next_due_km' => 15000]);

        $this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('items.0.id', $priorityItem->id)
                ->where('items.0.is_priority', true)
                ->where('filters.sort_by', 'priority')
            );

        foreach (['due_date', 'due_km'] as $sortBy) {
            $this->actingAs($planner)
                ->get(route('work-list.index', ['sort_by' => $sortBy]))
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('items.0.id', $regularItem->id)
                    ->where('filters.sort_by', $sortBy)
                );
        }
    }

    public function test_filter_sources_keep_new_filter_state_in_the_query_string(): void
    {
        $pageSources = [
            file_get_contents(resource_path('js/Pages/WorkOrders/Index.tsx')),
            file_get_contents(resource_path('js/Pages/WorkList/Index.tsx')),
        ];

        foreach ($pageSources as $pageSource) {
            $this->assertStringContainsString('planning_item_ids:', $pageSource);
            $this->assertStringContainsString('include_incomplete_baseline:', $pageSource);
            $this->assertStringContainsString('sort_by:', $pageSource);
            $this->assertStringContainsString('Prioritas', $pageSource);
        }
    }

    public function test_daftar_kerja_props_allow_multi_site_action_bar_grouping(): void
    {
        [$planner, $firstSite, $secondSite] = $this->createRegionUserAndSites();
        $firstItem = $this->createWorkListItem($firstSite, 'KT 1001 AA', 'Filter Oli', 'on_hold', today()->addDays(5)->toDateString());
        $secondItem = $this->createWorkListItem($secondSite, 'KT 2002 BB', 'Brake Pad', 'overdue', today()->subDays(2)->toDateString());
        $firstMechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $firstSite->id]);
        $secondMechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $secondSite->id]);

        $response = $this->actingAs($planner)->get(route('work-list.index'))->assertOk();
        $props = $response->viewData('page')['props'];
        $siteIds = collect($props['items'])->whereIn('id', [$firstItem->id, $secondItem->id])->pluck('site_id')->unique()->values();

        $this->assertCount(2, $siteIds);
        $this->assertArrayHasKey((string) $firstSite->id, $props['mechanicsBySite']);
        $this->assertArrayHasKey((string) $secondSite->id, $props['mechanicsBySite']);
        $this->assertSame($firstMechanic->id, $props['mechanicsBySite'][$firstSite->id][0]['id']);
        $this->assertSame($secondMechanic->id, $props['mechanicsBySite'][$secondSite->id][0]['id']);
    }

    public function test_daftar_kerja_props_allow_single_site_action_bar_without_extra_grouping(): void
    {
        [$planner, $firstSite] = $this->createRegionUserAndSites();
        $firstItem = $this->createWorkListItem($firstSite, 'KT 1001 AA', 'Filter Oli', 'on_hold', today()->addDays(5)->toDateString());
        $secondItem = $this->createWorkListItem($firstSite, 'KT 1002 AA', 'Brake Pad', 'overdue', today()->subDays(1)->toDateString());
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $firstSite->id]);

        $response = $this->actingAs($planner)->get(route('work-list.index', ['site_id' => $firstSite->id]))->assertOk();
        $props = $response->viewData('page')['props'];
        $siteIds = collect($props['items'])->whereIn('id', [$firstItem->id, $secondItem->id])->pluck('site_id')->unique()->values();

        $this->assertCount(1, $siteIds);
        $this->assertSame($firstSite->id, $siteIds->first());
        $this->assertSame($mechanic->id, $props['mechanicsBySite'][$firstSite->id][0]['id']);
    }

    public function test_daftar_kerja_exposes_multiple_mechanics_without_forcing_a_default(): void
    {
        [$planner, $firstSite] = $this->createRegionUserAndSites();
        $this->createWorkListItem($firstSite, 'KT 1001 AA', 'Filter Oli', 'on_hold', today()->addDays(5)->toDateString());
        User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $firstSite->id]);
        User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $firstSite->id]);

        $response = $this->actingAs($planner)->get(route('work-list.index', ['site_id' => $firstSite->id]))->assertOk();
        $props = $response->viewData('page')['props'];

        $this->assertCount(2, $props['mechanicsBySite'][$firstSite->id]);
    }

    public function test_daftar_kerja_can_warn_when_more_than_eight_sites_are_selected(): void
    {
        [$planner, $firstSite] = $this->createRegionUserAndSites();
        $regionId = $firstSite->region_id;

        for ($index = 1; $index <= 9; $index++) {
            $site = Site::query()->create(['name' => 'Site Banyak '.$index, 'region' => 'Kalimantan', 'region_id' => $regionId]);
            $this->createWorkListItem($site, 'KT 90'.$index, 'Item '.$index, 'on_hold', today()->addDays(5)->toDateString());
        }

        $response = $this->actingAs($planner)->get(route('work-list.index'))->assertOk();
        $props = $response->viewData('page')['props'];

        $this->assertGreaterThan(8, collect($props['items'])->pluck('site_id')->unique()->count());
    }

    public function test_daftar_kerja_action_bar_copy_is_not_redundant(): void
    {
        $pageSource = file_get_contents(resource_path('js/Pages/WorkList/Index.tsx'));

        $this->assertStringContainsString('Terapkan ke Semua Lokasi', $pageSource);
        $this->assertStringContainsString('Pertimbangkan untuk memilih lebih sedikit lokasi sekaligus', $pageSource);
        $this->assertStringNotContainsString('item dipilih di lokasi ini', $pageSource);
        $this->assertStringNotContainsString('item dipilih dari satu lokasi', $pageSource);
    }

    public function test_daftar_kerja_uses_collapsible_bottom_drawer_with_internal_scroll(): void
    {
        $pageSource = file_get_contents(resource_path('js/Pages/WorkList/Index.tsx'));

        $this->assertStringContainsString('isActionPanelOpen', $pageSource);
        $this->assertStringContainsString('fixed inset-x-0 bottom-0', $pageSource);
        $this->assertStringContainsString('Lanjutkan →', $pageSource);
        $this->assertStringContainsString('max-h-[70vh] overflow-y-auto', $pageSource);
        $this->assertStringContainsString('Tutup', $pageSource);
    }

    public function test_daftar_kerja_form_source_lists_selected_plate_and_item_names(): void
    {
        $pageSource = file_get_contents(resource_path('js/Pages/WorkList/Index.tsx'));

        $this->assertStringContainsString('Item yang dipilih:', $pageSource);
        $this->assertStringContainsString('{item.plate_number} — {item.item_name}', $pageSource);
        $this->assertStringContainsString('dan {hiddenCount} lainnya', $pageSource);
        $this->assertStringContainsString('Tampilkan lebih sedikit', $pageSource);
    }

    public function test_baseline_replace_form_hides_redundant_planned_date_and_keeps_assignment_fields(): void
    {
        $pageSource = file_get_contents(resource_path('js/Pages/WorkList/Index.tsx'));
        $formSource = file_get_contents(resource_path('js/Components/WorkOrderItemActionForms.tsx'));

        $this->assertStringContainsString('showPlannedDate={false}', $pageSource);
        $this->assertStringContainsString('showPlannedDate = true', $formSource);
        $this->assertStringContainsString('{showPlannedDate && <div>', $formSource);
        $this->assertStringContainsString("...(showPlannedDate ? { planned_date: plannedDate ?? '' } : {}),", $formSource);
        $this->assertStringContainsString('Mekanik Penanggung Jawab', $formSource);
        $this->assertStringContainsString('Jadwal Mekanik — setelah disetujui', $formSource);
    }

    public function test_submit_from_daftar_kerja_updates_items_like_detail_actions(): void
    {
        [$planner, $firstSite, $secondSite] = $this->createRegionUserAndSites();
        $replaceItem = $this->createWorkListItem($firstSite, 'KT 1001 AA', 'Filter Oli', 'on_hold', today()->addDays(5)->toDateString());
        $blockedItem = $this->createWorkListItem($secondSite, 'KT 2002 BB', 'Brake Pad', 'overdue', today()->subDays(2)->toDateString());
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $firstSite->id]);
        User::factory()->create(['role' => UserRole::SpvHo]);

        $this->actingAs($planner)
            ->post(route('work-list.store'), [
                'groups' => [
                    [
                        'site_id' => $firstSite->id,
                        'action' => 'replace',
                        'item_ids' => [$replaceItem->id],
                        'assigned_mechanic_id' => $mechanic->id,
                        'scheduled_date' => today()->addDay()->toDateString(),
                    ],
                    [
                        'site_id' => $secondSite->id,
                        'action' => 'blocked',
                        'item_ids' => [$blockedItem->id],
                        'assigned_mechanic_id' => null,
                        'scheduled_date' => null,
                        'reason' => 'Suku cadang belum tersedia',
                    ],
                ],
            ])
            ->assertRedirect(route('work-list.index'));

        $this->assertSame('replace', $replaceItem->refresh()->status);
        $this->assertSame('replace', $replaceItem->action);
        $this->assertSame($mechanic->id, $replaceItem->workOrder->refresh()->assigned_mechanic_id);
        $this->assertSame('blocked', $blockedItem->refresh()->status);
        $this->assertSame('blocked', $blockedItem->action);
        $this->assertSame('Suku cadang belum tersedia', $blockedItem->reason);
        $this->assertSame(2, Notification::query()->where('type', 'task_submitted')->count());
    }

    public function test_km_overdue_item_shows_km_over_instead_of_zero_days_late(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $item = $this->createWorkListItem($site, 'KT 1001 AA', 'Filter Oli', 'overdue', today()->addDays(5)->toDateString());
        $item->workOrder->unit->update(['current_odo' => 12500]);

        $labels = collect($this->actingAs($planner)->get(route('work-list.index'))->assertOk()->inertiaProps('items'))
            ->pluck('status_label', 'plate_number');

        $this->assertSame('Lewat 2.500 KM', $labels['KT 1001 AA']);
    }

    public function test_postpone_from_daftar_kerja_moves_due_km_past_odometer_and_keeps_reason(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $notYetDue = $this->createWorkListItem($site, 'KT 1001 AA', 'Filter Oli', 'on_hold', today()->addDays(5)->toDateString());
        $kmOverdue = $this->createWorkListItem($site, 'KT 2002 BB', 'Brake Pad', 'overdue', today()->addDays(5)->toDateString());
        $kmOverdue->workOrder->unit->update(['current_odo' => 12000]);
        $newDueDate = today()->addDays(30)->toDateString();

        $this->actingAs($planner)
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'postpone',
                    'item_ids' => [$notYetDue->id, $kmOverdue->id],
                    'assigned_mechanic_id' => null,
                    'scheduled_date' => $newDueDate,
                    'reason' => 'Unit dipakai proyek sampai akhir bulan',
                    'postpone_km' => 2000,
                ]],
            ])
            ->assertRedirect(route('work-list.index'))
            ->assertSessionHasNoErrors();

        $this->assertSame('postpone', $notYetDue->refresh()->status);
        $this->assertSame(12000, $notYetDue->new_due_km, 'Belum lewat: ditambahkan ke KM jatuh tempo lama (10.000).');
        $this->assertSame($newDueDate, $notYetDue->new_due_date->toDateString());
        $this->assertSame('Unit dipakai proyek sampai akhir bulan', $notYetDue->reason);
        $this->assertSame(14000, $kmOverdue->refresh()->new_due_km, 'Sudah lewat KM: ditambahkan ke KM unit saat ini (12.000).');
    }

    public function test_postpone_from_daftar_kerja_requires_reason_extra_km_and_future_date(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $item = $this->createWorkListItem($site, 'KT 1001 AA', 'Filter Oli', 'overdue', today()->subDays(2)->toDateString());

        $this->actingAs($planner)
            ->from(route('work-list.index'))
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'postpone',
                    'item_ids' => [$item->id],
                    'assigned_mechanic_id' => null,
                    'scheduled_date' => today()->subDay()->toDateString(),
                    'reason' => '  ',
                    'postpone_km' => null,
                ]],
            ])
            ->assertRedirect(route('work-list.index'))
            ->assertSessionHasErrors(['groups.0.reason', 'groups.0.postpone_km', 'groups.0.scheduled_date']);

        $this->assertSame('overdue', $item->refresh()->status);
        $this->assertSame(0, Notification::query()->where('type', 'task_submitted')->count());
    }

    public function test_postpone_from_daftar_kerja_does_not_require_extra_km_for_date_only_items(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $item = $this->createWorkListItem($site, 'KT 1001 AA', 'Kalibrasi Tachograph', 'overdue', today()->subDays(2)->toDateString());
        // KM terakhir 0 = belum ada data KM, jadi jatuh tempo hanya dari tanggal.
        $item->unitPlanning->update(['last_done_km' => 0]);
        $newDueDate = today()->addDays(14)->toDateString();

        $this->actingAs($planner)
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'postpone',
                    'item_ids' => [$item->id],
                    'assigned_mechanic_id' => null,
                    'scheduled_date' => $newDueDate,
                    'reason' => 'Menunggu jadwal bengkel resmi',
                ]],
            ])
            ->assertRedirect(route('work-list.index'))
            ->assertSessionHasNoErrors();

        $this->assertSame('postpone', $item->refresh()->status);
        $this->assertSame(10000, $item->new_due_km, 'KM jatuh tempo tidak diubah untuk item berbasis tanggal.');
        $this->assertSame($newDueDate, $item->new_due_date->toDateString());
    }

    public function test_blocked_from_daftar_kerja_requires_reason(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $item = $this->createWorkListItem($site, 'KT 1001 AA', 'Filter Oli', 'overdue', today()->subDays(2)->toDateString());

        $this->actingAs($planner)
            ->from(route('work-list.index'))
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'blocked',
                    'item_ids' => [$item->id],
                    'assigned_mechanic_id' => null,
                ]],
            ])
            ->assertSessionHasErrors(['groups.0.reason']);

        $this->assertSame('overdue', $item->refresh()->status);
    }

    /**
     * Daftar Kerja tidak mengirim penugasan ke tampilan, jadi item yang sudah
     * dijadwalkan ke mekanik terlihat sama persis dengan item yang belum
     * ditangani siapa pun — dan pengajuan dari sini menimpa mekanik serta
     * tanggalnya tanpa planner sadar. Penugasannya sekarang ikut dikirim.
     */
    public function test_daftar_kerja_exposes_assignment_for_already_scheduled_items(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $site->id, 'name' => 'Budi']);
        $scheduledItem = $this->createWorkListItem($site, 'KT 1001 AA', 'Ganti Oli', 'overdue', today()->subDays(2)->toDateString());
        $this->scheduleItem($scheduledItem, $mechanic, today()->addDays(3)->toDateString());
        $this->createWorkListItem($site, 'KT 2002 BB', 'Filter Solar', 'overdue', today()->subDays(4)->toDateString());

        $items = collect($this->actingAs($planner)
            ->get(route('work-list.index'))
            ->assertOk()
            ->inertiaProps('items'))
            ->keyBy('plate_number');

        $this->assertTrue($items['KT 1001 AA']['is_scheduled']);
        $this->assertSame('Budi', $items['KT 1001 AA']['assigned_mechanic_name']);
        $this->assertSame($mechanic->id, $items['KT 1001 AA']['assigned_mechanic_id']);
        $this->assertSame(today()->addDays(3)->toDateString(), $items['KT 1001 AA']['scheduled_date']);

        $this->assertFalse($items['KT 2002 BB']['is_scheduled']);
        $this->assertNull($items['KT 2002 BB']['assigned_mechanic_name']);
        $this->assertNull($items['KT 2002 BB']['scheduled_date']);
    }

    public function test_submitting_an_already_scheduled_item_from_daftar_kerja_is_rejected(): void
    {
        [$planner, $site] = $this->createRegionUserAndSites();
        $mechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $site->id]);
        $otherMechanic = User::factory()->create(['role' => UserRole::Mekanik, 'site_id' => $site->id]);
        $item = $this->createWorkListItem($site, 'KT 1001 AA', 'Ganti Oli', 'overdue', today()->subDays(2)->toDateString());
        $this->scheduleItem($item, $mechanic, today()->addDays(3)->toDateString());

        $this->actingAs($planner)
            ->post(route('work-list.store'), [
                'groups' => [[
                    'site_id' => $site->id,
                    'action' => 'replace',
                    'item_ids' => [$item->id],
                    'assigned_mechanic_id' => $otherMechanic->id,
                    'scheduled_date' => today()->addDays(10)->toDateString(),
                ]],
            ])
            ->assertStatus(422);

        $this->assertSame('overdue', $item->refresh()->status);
        $this->assertSame(
            today()->addDays(3)->toDateString(),
            $item->scheduled_date?->toDateString(),
            'Jadwal yang sudah berjalan tidak boleh ditimpa dari Daftar Kerja.',
        );
        $this->assertSame($mechanic->id, $item->workOrder->refresh()->assigned_mechanic_id);
        $this->assertSame(0, Notification::query()->where('type', 'task_submitted')->count());
    }

    public function test_work_orders_kanban_still_uses_existing_page(): void
    {
        [$planner] = $this->createRegionUserAndSites();

        $this->actingAs($planner)
            ->get(route('work-orders.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('WorkOrders/Index')
                ->has('boardColumns')
            );
    }

    /**
     * @return array{0: User, 1: Site, 2: Site}
     */
    private function createRegionUserAndSites(): array
    {
        $region = Region::query()->create(['name' => 'Kalimantan']);
        $firstSite = Site::query()->create(['name' => 'Site Balikpapan', 'region' => 'Kalimantan', 'region_id' => $region->id]);
        $secondSite = Site::query()->create(['name' => 'Site Samarinda', 'region' => 'Kalimantan', 'region_id' => $region->id]);
        $planner = User::factory()->create(['role' => UserRole::PlannerArea, 'region_id' => $region->id, 'site_id' => null]);

        return [$planner, $firstSite, $secondSite];
    }

    private function scheduleItem(WorkOrderItem $item, User $mechanic, string $scheduledDate): void
    {
        $item->workOrder->update(['assigned_mechanic_id' => $mechanic->id]);
        $item->update(['scheduled_date' => $scheduledDate, 'approved_by' => $mechanic->id, 'approved_at' => now()]);
    }

    private function createWorkListItem(Site $site, string $plate, string $itemName, string $status, string $nextDueDate): WorkOrderItem
    {
        $unit = Unit::query()->create([
            'site_id' => $site->id,
            'customer' => 'Customer Test',
            'current_plate' => $plate,
            'type' => 'Truck',
            'brand' => 'Hino',
            'year' => 2024,
            'current_odo' => 1000,
            'status' => 'active',
        ]);
        $planningItem = PlanningItem::query()->create(['name' => $itemName, 'interval_km' => 10000, 'interval_days' => 90]);
        $planning = UnitPlanning::query()->create([
            'unit_id' => $unit->id,
            'planning_item_id' => $planningItem->id,
            'last_done_km' => 1000,
            'last_done_date' => today()->subDays(90)->toDateString(),
            'next_due_km' => 10000,
            'next_due_date' => $nextDueDate,
        ]);
        $workOrder = WorkOrder::query()->create([
            'unit_id' => $unit->id,
            'site_id' => $site->id,
            'trigger_type' => 'normal',
            'status' => 'open',
        ]);

        return WorkOrderItem::query()->create([
            'work_order_id' => $workOrder->id,
            'unit_planning_id' => $planning->id,
            'planning_item_id' => $planningItem->id,
            'status' => $status,
        ]);
    }
}

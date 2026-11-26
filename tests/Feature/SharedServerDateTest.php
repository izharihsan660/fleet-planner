<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SharedServerDateTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Form tanggal memakai props `today` sebagai nilai bawaan. Nilainya harus
     * mengikuti APP_TIMEZONE, bukan UTC, supaya dini hari WITA tidak jatuh ke
     * tanggal kemarin.
     */
    public function test_today_is_shared_in_the_application_timezone(): void
    {
        $originalTimezone = date_default_timezone_get();
        date_default_timezone_set('Asia/Makassar');

        try {
            $this->travelTo(CarbonImmutable::parse('2026-11-26 20:00:00', 'UTC'));
            $admin = User::factory()->create(['role' => UserRole::Superadmin]);

            $this->actingAs($admin)->get(route('dashboard'))
                ->assertInertia(fn ($page) => $page->where('today', '2026-11-27'));
        } finally {
            date_default_timezone_set($originalTimezone);
        }
    }
}

<?php

use App\Services\HighUsageService;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::call(fn () => app(HighUsageService::class)->checkPendingFlags())->daily();
// Urutan penting: tugas dari tanggal dibuat dulu, lalu ditandai Terlambat
// oleh check-overdue pada proses harian yang sama.
Schedule::command('maintenance:trigger-date-due')->daily()->withoutOverlapping();
Schedule::command('maintenance:check-overdue')->daily();
Schedule::command('notifications:send-km-input-summary')->daily()->withoutOverlapping();

<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Feature Flags
    |--------------------------------------------------------------------------
    |
    | Fitur yang bisa dimatikan sementara tanpa menghapus kode maupun datanya.
    |
    | high_usage: menu Pemakaian Tinggi, deteksi penanda baru, dan notifikasi
    | Periode 2. Saat mati, halaman dan aksinya mengembalikan 404 dan penanda
    | lama tetap tersimpan apa adanya.
    |
    */

    'high_usage' => (bool) env('FEATURE_HIGH_USAGE', false),

];

# Evaluasi penulisan bebas — 1 Desember 2026

Generator mengikuti permintaan pengguna dengan instruksi umum untuk membuat utas Threads yang kreatif dan menarik. Penerapan referensi gaya ditunda. Tidak ada rumus pelaku/tindakan, kelas atau kuota pembuka, kewajiban humor/punchline/penutup, maupun batas emoji dalam jalur generasi.

Demo sekarang menyatakan topik contohnya secara eksplisit dan tidak menerima topik bebas. Penulisan topik bebas menggunakan mode live. Pemilih gaya dan CSS yang tidak dipakai telah dihapus; pustaka serta analisis referensi tetap disimpan terpisah untuk pembahasan berikutnya.

## Hasil run baru

- **25 topik × 25 draf = 625/625 draf akhir lulus** dengan OpenAI asli; hasil demo/mock dan seluruh run dengan batasan lama tidak dihitung.
- Database khusus `utas_free625_test` dimulai dengan **0 draf**. Database fixture regresi, run lama, dan production terpisah.
- Model generatif `gpt-6-luna`; embedding `text-embedding-3-large`. Kode dan key pengujian berjalan lokal. Server hanya menyediakan container PostgreSQL uji terisolasi melalui tunnel loopback.
- Setiap draf diperiksa terhadap permintaan pengguna dengan bukti kutipan aktual, lalu setiap batch diaudit lagi dengan permintaan penilaian baru. Pemeriksaan ini menilai relevansi, bukan formula, selera gaya, akurasi faktual, atau potensi viral.
- **116 percobaan** ditolak selama generasi dan diperbaiki melalui retry slot. Draf yang sudah diterima dipertahankan. Angka 625/625 adalah hasil akhir, bukan klaim bahwa semua percobaan pertama lolos.
- Kalibrasi menolak tiga contoh topik tempelan, menerima keluhan serius/refleksi/informasi yang relevan, dan menerima empat tulisan berbeda dengan pembuka serupa. Kemiripan sintaks pembuka saja bukan alasan penolakan.
- Verifikasi akhir mencocokkan seluruh **625 teks** laporan dengan database, mode `live`, metadata generasi bebas, 25 slot unik per batch, kutipan persis, serta batas teknis 500 karakter.
- **775 permintaan API** tercatat dengan task, model, status, usage dan response ID jika tersedia. Estimasi skrip US$0,2374 memakai asumsi tarif dalam skrip; bukan tagihan provider.

[Bukti lengkap: 625 teks, penilaian, retry dan metadata API](free-writing-625.json).

Hash SHA-256 snapshot byte lokal TypeScript `src/` dan skrip evaluasi saat run (line ending checkout Windows; normalisasi line ending Git dapat mengubah hash byte tanpa mengubah kode):
`c670130285e3e3af15c9d8f49ea1d916808f0c23482eaaa2e44eb254638936e1`.
Hash SHA-256 berkas bukti JSON:
`c77e93fc48b731094c6bad101240993d93e3a562d3223b73e7ef3c6230c4ce19`.

## Contoh aktual

Demo lama yang diamati menempelkan input pada lelucon tetap:

> Hari pertama belajar Cari kerja susah. Langkah pertama cari ide. Langkah kedua cari camilan.

Hasil live baru, **cari kerja susah**, slot 13:

> Ongkos cari kerja sering luput dari hitungan: kuota buat buka lowongan, transport ke wawancara, cetak dokumen, sampai makan di perjalanan. Coba sisihkan “anggaran pencarian kerja” mingguan dan catat pengeluaran kecilnya. Kalau dana terbatas, prioritaskan lamaran yang paling cocok, gabungkan perjalanan, dan tanyakan apakah wawancara bisa daring. Mencari kerja itu sendiri butuh biaya—rencanakan tanpa menyalahkan diri.

Demo lama:

> Akhirnya nyoba One piece mau tamat. Uang bisa dicari. Struk ongkir entah ke mana.

Hasil live baru, **One Piece mau tamat**, slot 4:

> Di satu sisi, nggak sabar ingin tahu bagaimana Luffy menutup petualangannya. Di sisi lain, membayangkan nggak ada chapter baru tiap pekan rasanya… kok sepi. One Piece mau tamat, tapi hati pembacanya belum tentu siap. Kamu tim penasaran atau tim belum rela?

Hasil live baru, **koki**, slot 4:

> Sebelum restoran buka, dapur sudah sibuk dalam versi yang lebih sunyi. Sayur dicuci dan dipotong, stok dicek, saus disiapkan, pisau diasah. Semua tampak seperti pekerjaan kecil sampai layanan dimulai—lalu tiap menit persiapan itu terasa seperti punya tangan tambahan.

Contoh-contoh ini adalah keluaran evaluasi, tidak ditanam dalam prompt aplikasi. Seluruh topik dan draf akhir tersedia pada bukti JSON.

## Pemeriksaan repo

- Typecheck dan build produksi lulus.
- 21 regresi unit/integrasi lulus, termasuk PostgreSQL nyata dengan respons provider simulasi. Hasil simulasi ini tidak dihitung sebagai 625 draf live.
- Uji browser lokal pada composer lulus: 25 contoh demo, edit, salin, ganti, riwayat, dan tampilan batch parsial.
- Dua pemeriksaan deployment yang dapat berjalan di Windows lulus; 29 pemeriksaan Linux tetap dijalankan melalui required CI GitHub-hosted.
- Workflow CI/CD tidak diubah. Smoke container memakai topik demo yang sudah ditentukan. Pengujian berbayar tidak ditambahkan ke CI atau runner VPS.
- Key uji hanya berada pada file lokal privat yang diabaikan Git. Tidak ada perubahan konfigurasi key/mode production dalam perubahan ini.

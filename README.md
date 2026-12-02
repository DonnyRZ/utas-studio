# Utas Studio

Aplikasi lokal untuk membuat blueprint gaya dari contoh utas dan menyiapkan hingga 25 draf Threads per batch.

Pipeline production ke VPS, runner khusus, blue-green web/worker, backup/migrasi,
dan langkah domain dijelaskan pada [panduan deployment](docs/deployment.md).
Alurnya topic branch → PR `main` → CI → production; tidak ada staging.

## Mulai di komputer sendiri

Siapkan Node.js 24 dan Docker dengan Docker Compose. Dari folder proyek, jalankan:

```sh
npm ci
docker compose up -d --wait
npm run db:migrate
```

Jalankan web dan worker dari dua terminal terpisah di folder yang sama.

```sh
npm run worker
```

```sh
npm run dev
```

Buka **http://127.0.0.1:3000**. Tanpa kredensial, label **Mode demo** muncul. Demo memperlihatkan 25 contoh bertopik tetap **Hal-hal kecil dalam keseharian**. Kolom topik tetap dapat diketik; jika topik lain dikirim saat demo, aplikasi menjelaskan bahwa topik bebas memerlukan mode live dan mempertahankan ketikan Anda. Contoh tersebut tidak dibuat dari input bebas dan dapat muncul lagi pada batch demo lain. Demo dan live punya batch, antrean, dan blueprint terpisah di database yang sama. Pustaka contoh dipakai bersama agar bisa ditinjau ulang sebelum analisis live. Hasil demo lama dipertahankan sebagai riwayat, tetapi regenerasinya meminta batch contoh baru.

Pada Chrome, buka **Tampilan aplikasi** pada header untuk memulai pemasangan melalui dialog asli Chrome. Tombol **Pasang atau buka aplikasi** hanya muncul jika Web Install API tersedia atau Chrome sudah menawarkan `beforeinstallprompt`. Konfirmasi pemasangan di dialog Chrome, tutup jendela browser lama, lalu buka ikon Utas Studio. Jika Chrome belum menawarkan pemasangan, panel tersebut menyediakan petunjuk menu Chrome dan pemulihan ikon lama.

Manifest tetap meminta `standalone`. Aplikasi memeriksa mode jendela yang benar-benar berjalan melalui `display-mode` dan dukungan standalone iOS; menerima dialog pemasangan atau event `appinstalled` tidak dianggap sebagai bukti bahwa bilah URL pada jendela lama sudah hilang. Kontrol pemulihan tidak ditampilkan ketika aplikasi benar-benar berjalan sebagai standalone. Jika ikon lama tetap membuka bilah browser, hapus aplikasi/pintasan lama dan pasang kembali. Halaman web tidak dapat diam-diam mengubah jendela browser atau launcher Android yang sudah tersimpan. iOS memakai **Bagikan → Tambahkan ke Layar Utama**. Instalasi tidak mengubah mode demo/live dan tetap memerlukan koneksi server.

Untuk mode live, salin `.env.example` ke `.env.local` lalu isi `OPENAI_API_KEY` dari proyek yang memiliki akses ke model di `OPENAI_MODEL` dan `OPENAI_EMBEDDING_MODEL`. Ubah kedua nama model itu di `.env.local` sesuai kebutuhan. Model generatif harus mendukung Responses API, Structured Outputs, dan pengaturan reasoning yang digunakan aplikasi. Setelah menarik perubahan proyek, jalankan `npm run db:migrate` untuk mendukung dimensi asli model embedding. Restart **web dan worker** agar mode keduanya sama. Teks yang dianalisis atau dibandingkan akan dikirim ke OpenAI. Vektor disimpan per model di PostgreSQL untuk dipakai ulang. Beralih model embedding membuat vektor baru saat diperlukan. Simpan kunci di mesin lokal.

Untuk menjalankan build produksi lokal, gunakan `npm run build` lalu `npm start`. Worker tetap berjalan di terminal lain.

## Menggunakan aplikasi

1. Di **Buat Postingan**, isi permintaan Anda, pilih **Jumlah utas** dari 1 sampai 25, lalu buat draf dengan penulisan kreatif bebas. Tidak perlu membuat blueprint atau memilih gaya terlebih dahulu.
2. Edit, salin, atau ganti satu draf. Gunakan **Riwayat** untuk membuka batch lama. Jika jumlah hasil belum mencapai pilihan tersebut, **Lengkapi** hanya menjalankan slot yang belum terisi. Batch lama tetap memiliki target 25.

Fitur **Gaya Penulisan** tetap menyimpan pustaka dan analisis referensi secara terpisah; penerapannya pada pembuatan utas menunggu pembahasan berikutnya. Untuk mengelola pustaka tersebut, pilih **Tambah Contoh**, pisahkan teks dengan baris kosong atau `---`, lalu analisis setidaknya dua contoh. Hasil analisis dapat ditinjau dan disimpan tanpa memengaruhi generator penulisan bebas.

Di mode live, permintaan pengguna menjadi arah isi. Generator menyiapkan ide lalu menulis secara bebas: tidak ada rumus pembuka, kuota struktur, kewajiban humor, punchline, atau bentuk penutup. Profil referensi dan aturan gaya tidak dikirim ke penulis ataupun penilai isi. Keluhan, refleksi, pertanyaan, informasi, dialog, dan ekspresi lain dapat digunakan sesuai permintaan. Penilai memeriksa keterkaitan isi dengan bukti kutipan yang benar-benar ada pada draf. Slot yang tidak relevan dicoba ulang tanpa mengganti draf yang sudah lolos. Batas 500 karakter adalah batas penyimpanan postingan, bukan rubrik kreativitas.

Aturan tanda baca yang diminta pemilik berlaku pada teks utas. Titik dua (`:`), titik koma (`;`), dan em dash (`—`) tidak digunakan. Penulis diberi instruksi ini dan draf yang melanggar ditulis ulang sebelum disimpan, tanpa mengubah draf lain yang sudah lolos. Edit manual juga diperiksa. Tidak ada formula isi atau pembuka tambahan. Setelah memperbarui kode, jalankan migrasi untuk menyimpan jumlah pilihan per batch.

## Struktur proyek

- `src/features/` dan `src/components/` memuat UI React dan CSS Modules. PNG bernomor di akar proyek adalah acuan, dan aset yang dipakai berada di `public/assets/`.
- `src/server/ai/` memisahkan klien OpenAI, prompt, blueprint, rencana slot, evaluasi, embedding, dan orisinalitas.
- `src/server/jobs/` memproses pekerjaan lewat pg-boss. Status, progres, dan hasil disimpan di PostgreSQL.
- `src/server/db/` berisi skema Drizzle dan akses data. `drizzle/` berisi migrasi SQL yang dapat dijalankan ulang.

## Verifikasi

```sh
npm run check
npm test
npm run build
```

Untuk tes integrasi dengan PostgreSQL dan pgvector, buat database khusus berakhiran `_test`. Tes mengosongkan tabel aplikasi di database tersebut dan memakai respons OpenAI simulasi.

```sh
docker compose exec -T postgres createdb -U utas utas_test
UTAS_TEST_DATABASE_URL=postgresql://utas:utas-local@127.0.0.1:54326/utas_test npm test
```

Untuk Playwright, gunakan database demo baru yang kosong dan jalankan migrasi, web, serta worker dengan `DATABASE_URL` yang sama. Kemudian jalankan `npx playwright install chromium` dan `npm run test:e2e`. Set `UTAS_E2E_BASE_URL` jika URL web berbeda dari default.

Untuk pemeriksaan jendela aplikasi asli, jalankan build lokal pada port 3000 lalu `node scripts/check-installed-pwa.mjs` dengan Google Chrome terpasang. Tes membuat profil Chrome sementara, memasang aplikasi lokal, mengatur preferensi jendela Chrome ke standalone, meluncurkan PWA sungguhan, memeriksa mode aktual setelah navigasi, lalu menghapus instalasi uji. Hanya data API state yang disimulasikan; `matchMedia` dan jendela aplikasi tidak disimulasikan. Laporan tersimpan di `test-results/installed-pwa-result.json`. Tes desktop ini tidak membuktikan hasil instalasi pada HP Android pemilik. Tes callback dialog di `tests/e2e/install.spec.ts` memakai event simulasi untuk mencakup batal/gagal dan tidak dihitung sebagai bukti dialog Android fisik. Pengujian browser tetap lokal dan tidak menjadi persyaratan CI/deployment tambahan.

Uji mode live memakai permintaan Indonesia yang beragam. Periksa keterkaitan isi dan tinjau variasi penyampaiannya tanpa menetapkan bentuk tulisan yang wajib atau terlarang.

### Evaluasi penulisan bebas dengan API asli

`npm run eval:quality` adalah pengujian berbayar yang **hanya dijalankan secara eksplisit di lokal**, bukan bagian dari CI atau runner VPS. Simpan key privat pada `.env.test.local` (gitignored), gunakan `UTAS_MODE=live`, `OPENAI_MODEL=gpt-6-luna`, `OPENAI_EMBEDDING_MODEL=text-embedding-3-large`, dan `DATABASE_URL` untuk server PostgreSQL/pgvector uji pada `127.0.0.1:55436` dengan nama database berakhiran `_test`. Koneksi bisa memakai tunnel ke container database uji tersendiri. Key dan kode pengujian tetap lokal; jangan memakai database produksi. Akun uji perlu dapat membuat database khusus `utas_free625_test`, yang dipisahkan dari database fixture regresi dan seluruh hasil uji dengan batasan lama.

```sh
npm run eval:quality -- --calibrate
npm run eval:quality -- --limit 3
npm run eval:quality
```

Kalibrasi API asli menolak tiga contoh topik tempelan dan menerima keluhan emosional, refleksi, serta informasi yang relevan tanpa tuntutan gaya tertentu. Pembuka serupa saja bukan alasan penolakan. Evaluasi lengkap memakai 25 topik × 25 draf, termasuk cari kerja susah, One Piece mau tamat, dan koki. Draf baru dibuat melalui generator aplikasi dan disimpan dalam database uji nyata yang dimulai kosong. Setiap batch diaudit lagi untuk relevansi dan bukti kutipan, bukan dicocokkan ke rumus pembuka atau gaya. Audit yang gagal mencoba mengganti slot bermasalah sambil memverifikasi slot yang lolos tidak berubah.

Checkpoint, setiap draf beserta penilaiannya, kegagalan/retry, response ID, pemakaian token dan estimasi biaya ditulis ke `test-results/free-draft-quality/`. Manifest mencatat bahwa database dimulai dengan nol draf dan bahwa referensi gaya serta aturan pembuka tidak diterapkan. Hasil dari pengujian lama tidak dipakai. Menjalankan ulang setelah gangguan melanjutkan batch baru yang parsial dan mengaudit ulang hasilnya. `summary.json` hanya bernilai `complete: true` setelah 25 batch lengkap dan 625 draf baru lulus. Hasil demo/mock tidak dihitung. Guard biaya berhenti pada estimasi US$5 untuk direktori laporan yang sama; estimasi memakai tarif model yang tercantum dalam skrip dan tidak menggantikan tagihan provider. Periksa tarif sebelum mengubah model. Jangan menjalankan dua proses evaluasi pada database/laporan yang sama.

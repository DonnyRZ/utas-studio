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

Pada ponsel, pasang situs HTTPS melalui menu browser **Instal aplikasi/Tambahkan ke layar utama** lalu buka dari ikonnya. Manifest meminta tampilan standalone tanpa bilah URL browser. Jika sebelumnya memasang pintasan yang masih menampilkan bilah URL, hapus pintasan lama dan pasang kembali setelah pembaruan tersedia. iOS memakai **Bagikan → Tambahkan ke Layar Utama**. Instalasi tidak mengubah mode demo/live dan tetap memerlukan koneksi server.

Untuk mode live, salin `.env.example` ke `.env.local` lalu isi `OPENAI_API_KEY` dari proyek yang memiliki akses ke model di `OPENAI_MODEL` dan `OPENAI_EMBEDDING_MODEL`. Ubah kedua nama model itu di `.env.local` sesuai kebutuhan. Model generatif harus mendukung Responses API, Structured Outputs, dan pengaturan reasoning yang digunakan aplikasi. Setelah menarik perubahan proyek, jalankan `npm run db:migrate` untuk mendukung dimensi asli model embedding. Restart **web dan worker** agar mode keduanya sama. Teks yang dianalisis atau dibandingkan akan dikirim ke OpenAI. Vektor disimpan per model di PostgreSQL untuk dipakai ulang. Beralih model embedding membuat vektor baru saat diperlukan. Simpan kunci di mesin lokal.

Untuk menjalankan build produksi lokal, gunakan `npm run build` lalu `npm start`. Worker tetap berjalan di terminal lain.

## Menggunakan aplikasi

1. Di **Buat Postingan**, isi permintaan Anda, pilih **Jumlah utas** dari 1 sampai 25, lalu buat draf dengan penulisan kreatif bebas. Tidak perlu membuat blueprint atau memilih gaya terlebih dahulu.
2. Edit, salin, atau ganti satu draf. Gunakan **Riwayat** untuk membuka batch lama. Jika jumlah hasil belum mencapai pilihan tersebut, **Lengkapi** hanya menjalankan slot yang belum terisi. Batch lama tetap memiliki target 25.

Di **Gaya Penulisan**, buat gaya bernama lalu tambahkan referensinya satu per satu atau impor berkas `.txt`. Mode satu utas mempertahankan seluruh baris kosong. Untuk beberapa utas, gunakan baris `---` sebagai pemisah agar dialog tidak terpecah. Tinjau jumlah dan pratinjau sebelum menyimpan. Setiap gaya dapat menyimpan hingga 200 referensi. Analisis setidaknya dua contoh, tinjau blueprint beserta kutipan buktinya, lalu simpan versi gaya tersebut. Gaya yang siap dapat dipilih pada composer; **Kreatif bebas** tetap tersedia. Data lama dikelompokkan sebagai **Gaya sebelumnya**; perbarui blueprint lama untuk menyimpan sumber aslinya sebelum digunakan.

Menambah, mengedit, atau menghapus referensi belum mengubah versi gaya yang aktif, termasuk untuk postingan baru. Halaman gaya membedakan jumlah referensi dalam versi tersimpan dan pustaka saat ini, serta menandai perubahan meskipun jumlahnya tetap sama. Pilih **Perbarui Blueprint**, tinjau hasilnya, lalu **simpan versi baru** agar perubahan dipakai pada batch berikutnya. Versi sebelumnya tetap dapat digunakan selama proses ini.

Di mode live, permintaan pengguna menentukan isi. Jika gaya dipilih, versi blueprint dan sumbernya disimpan bersama batch. Penulis menerima pengamatan gaya dan beberapa contoh asli yang beragam, sehingga topik sumber boleh berbeda dari permintaan pengguna. Pengamatan memberi pilihan penyampaian tanpa rumus pembuka, kuota struktur, kewajiban humor, makian, emoji, atau bentuk penutup. Perubahan referensi dan blueprint berikutnya tidak mengubah batch yang sudah dibuat. Pemeriksaan relevansi tidak menerima referensi gaya; pemeriksaan transfer gaya terpisah dan memerlukan kutipan dari draf serta sumber. Pemeriksaan orisinalitas juga membandingkan dengan referensi. Slot yang gagal dicoba ulang tanpa mengganti draf yang sudah lolos. Batas 500 karakter tetap berlaku pada setiap postingan.

Aturan tanda baca yang diminta pemilik berlaku pada teks utas. Titik koma (`;`) dan em dash (`—`) tidak digunakan. Titik dua (`:`) boleh memisahkan pembicara dan gilirannya dalam dialog, termasuk petunjuk aksi, serta dipakai pada notasi waktu seperti `05:06`. Tidak ada kewajiban memakai petikan, nama pembicara tertentu, jumlah giliran, atau susunan baris. Penilaian makna memeriksa pemakaian titik dua secara terpisah dari relevansi isi pada generasi live dan edit live bertitik dua yang berubah. Titik dua pada judul, pengantar, daftar, rasio, dan URL tetap ditolak. Draf yang melanggar ditulis ulang sebelum disimpan. Demo memakai contoh tetap; edit yang ditulis sendiri dalam demo tidak memanggil OpenAI. Tidak ada formula isi atau pembuka tambahan. Setelah memperbarui kode, jalankan seluruh migrasi.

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

Uji mode live memakai permintaan Indonesia yang beragam. Periksa keterkaitan isi dan tinjau variasi penyampaiannya tanpa menetapkan bentuk tulisan yang wajib atau terlarang.

### Evaluasi gaya dengan API asli

`npm run eval:style` berjalan berbayar hanya secara eksplisit di lokal, tidak di CI atau VPS. Simpan key dalam `.env.test.local` yang diabaikan Git, dengan `UTAS_MODE=live`, `OPENAI_MODEL=gpt-6-luna`, dan `OPENAI_EMBEDDING_MODEL=text-embedding-3-large`. Referensi resmi pemilik disimpan privat pada `test-results/style-goal/owner-references.json`. Harness menerima PostgreSQL hanya pada `127.0.0.1` port `54326` (default) atau `15432`, dengan nama database berakhiran `_test`. Gunakan `UTAS_STYLE_EVAL_DATABASE_URL` untuk memilih endpoint uji tersebut. Setiap versi kode memakai database uji terpisah; database produksi dan endpoint lain ditolak.

```sh
npm run eval:style -- --run --limit 3
npm run eval:style -- --run --limit 100 --concurrency 3
```

Daftar tetap 100 prompt berada di `tests/fixtures/style-eval-prompts.json`, dengan 25 draf per prompt. Metode `native-output-consensus-v2` menjalankan satu pekerjaan generasi asli aplikasi untuk setiap prompt. Evaluator hanya membaca hasilnya, tanpa melengkapi slot gagal, mengganti tulisan, atau meneruskan masukan penilai ke generator. Semua 100 hasil pekerjaan asli harus tercatat; minimal 70 pekerjaan berstatus selesai harus memiliki 25/25 draf yang lolos penilaian independen untuk relevansi, transfer gaya, koherensi, orisinalitas, dan validitas. Pekerjaan asli yang gagal tetap dihitung sebagai batch gagal. Hasil demo, fixture, dan percobaan lama yang dibantu evaluator tidak dihitung. Penilaian gaya membandingkan dengan 20 referensi asli, menerima variasi sumber, dan tidak menganggap slang, emoji, atau makian sebagai bukti cukup. Opsi `--concurrency` menerima 1–3 tugas topik; hanya audit independen yang dapat tumpang tindih dengan pekerjaan lain. Generasi tetap satu per satu sesuai batas antrean aplikasi, dengan satu jurnal biaya bersama.

Audit lengkap pertama disimpan tetap pada `native/NNN.json` dan digunakan kembali saat proses dilanjutkan. Penilaian yang gagal tidak diulang untuk mencari hasil lebih baik. Perbaikan metadata kutipan tetap boleh dilakukan sekali tanpa mengubah tulisan, keputusan penilai, atau alasannya. Job yang terputus dapat dilanjutkan dengan ID asli dan catatan pemulihan; job yang sudah gagal tidak dijalankan ulang. Analisis referensi juga menyimpan ID job agar dapat dipulihkan tanpa mengulang pekerjaan yang telah selesai.

Checkpoint, draf, setiap kegagalan dan perbaikan, bukti kutipan, hash sumber/versi, response ID serta pemakaian token disimpan di `test-results/style-goal/`. Batas biaya pemilik US$10 berlaku bersama untuk seluruh percobaan dan versi kode. Jurnal biaya melakukan reservasi konservatif sebelum setiap request, mempertahankan biaya penggunaan yang tidak diketahui, dan mencegah proses evaluasi bersamaan. Jangan menghapus jurnal atau lock untuk mengulang batas biaya. Lock yang tertinggal hanya boleh dipulihkan setelah PID prosesnya terbukti berhenti. Hasil penilaian model merupakan bukti untuk ditinjau, bukan jaminan viral atau kesempurnaan universal.

Laporan 625 draf penulisan bebas terdahulu tetap disimpan sebagai bukti historis di `docs/quality/`; runner lamanya diganti oleh harness evaluasi yang menyimpan batas biaya secara tahan gangguan.

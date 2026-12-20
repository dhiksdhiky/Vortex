# Vortex Sniffer

**Vortex Sniffer** (`v2.8.0`) adalah ekstensi browser Chromium (Manifest V3) yang berjalan **100% mandiri di dalam browser** tanpa server lokal maupun database eksternal untuk mendeteksi/mengunduh media, menganalisis produk *worth-it* di Shopee & Tokopedia, membaca/tanya-jawab isi halaman (**Page AI Reader**), menangkap & OCR layar (**Visual AI**), serta mengekstrak tabel & list berulang (**Universal Scraper**) lengkap dengan **Auto Next Page**, **Garis Highlight Dataset**, **Scrape AI Pro Toolkit**, dan **Smart Token Optimizer**.

---

## Fitur Utama

- **100% Pure Chrome Extension:** Tidak memerlukan backend lokal, `.bat`, atau database SQLite. Seluruh ekstraksi stream, pengunduhan segmen HLS, dan defragmentasi fMP4 berjalan langsung di browser via `extension/muxer.js`.
- **Mode Default `OFF` per Domain (Ringan di Chrome):** Setiap domain baru otomatis `OFF` agar ikon hover tidak muncul, observer DOM tidak berjalan, dan sniffer jaringan tetap idle. Klik **`ON`** pada popup untuk mengaktifkan situs tertentu tanpa reload halaman.
- **Toolbar Terpadu & Pengaturan Lengkap:**
  - Baris kontrol sejajar: toggle **`ON/OFF`**, **`Scan`** (pindai ulang paksa), **`Clear`** (bersihkan daftar & cache tab), dan **`Settings`**.
  - **In-Popup Settings:** Atur subfolder download (`Downloads/<subfolder>/`, default `Vortex`), pemisahan folder `Video/` dan `Audio/` otomatis, prompt `Save As`, kualitas default tombol hover, koneksi paralel HLS (`1-16`), serta limit riwayat video per tab (`5-50`).
- **Standard MP4 Defragmenter & Audio Trimming:** Mengubah stream `fMP4` terfragmentasi menjadi MP4 standar (`[ftyp][moov][mdat]`) yang lancar di-seek, sekaligus memangkas durasi audio berlebih agar akhir video tidak *freeze*.
- **Ekstraktor Multi-Platform:**
  - **Instagram, Facebook & Threads:** Membaca React Fiber & manifest DASH, membersihkan parameter `bytestart`/`byteend`, mendekode metadata `efg=`, dan mengelompokkan varian resolusi tanpa duplikat kartu/kualitas.
  - **YouTube & Google Drive (Read-Only):** Membaca metadata player & sesi browser aktif.
  - **Web Umum:** Pendeteksi stream `.m3u8` (HLS dengan dekripsi AES-128), `.mp4`, dan perekam buffer `MediaSource` (`blob:`) *on-demand* (aktif hanya saat diminta agar hemat RAM).
- **AI Marketplace Value Analyzer (v2.4.0, Shopee & Tokopedia):**
  - Switcher tab **`Media` | `Analyzer`** (otomatis membuka tab `Analyzer` di `shopee.co.id` & `tokopedia.com`).
  - Mendukung **`1-Scan (Quick)`** dari halaman pencarian dan **`2-Scan (Deep)`** lewat *Sequential Single-Tab PDP Runner* untuk mengecek semua varian, deskripsi, estimasi ongkir (*landed cost*), info toko, dan review kritis bintang 1-3.
  - Ditenagai **Gemini API (`v1beta`)** dengan default `gemini-helium` + `thinkingLevel: high`, tombol **`Test Connection`** untuk menguji API Key, memuat daftar model live, dan menyesuaikan `thinkingLevel` yang didukung tiap model secara otomatis (serta mode offline bila API key belum diisi).
  - Ekspor hasil ke **Copy Markdown** dan **Export CSV**, plus badge overlay kompak di halaman pencarian.
- **Scrape AI Pro Toolkit & Green Dataset Highlight (v2.8.0):**
  - **In-Page Green Highlight (`Garis`):** Menyorot dataset terpilih langsung di tab dengan kotak hijau luar, border tiap item/kartu, dan label pill mengambang (`Produk Halaman · N items`).
  - **Toggle `AI: OFF / ON` (Default `OFF` = 0 token):** Tombol **`AI Rapihin`** tetap tersedia *on-demand* kapan saja untuk membersihkan kolom noise & menormalisasi angka/rating secara lokal dari sampel AI. Saat `AI: ON`: **AI Smart Next Fallback** (hanya jalan kalau detektor lokal gagal), **`Validasi`** (+ 1-klik hapus baris invalid), **`Filter & Sort Bahasa Natural`** (eksekusi lokal + `Reset`), dan **`Insight`** Markdown *on-demand*.
- **Auto Next Page & Smart Token Optimizer (v2.7.0):**
  - **Auto-Pagination (`Scrape`):** Deteksi otomatis tombol `Next` (`rel="next"`, `aria-label`, teks `Berikutnya`/`>`/`Load more`, atau angka halaman `N+1`) + fallback **`Pick Next`** point-and-click, mendukung halaman *reload* penuh maupun SPA/AJAX, `Max Pages` (`2-20`), *delay jitter*, auto-stop saat habis atau 2 halaman tanpa baris baru, dan tombol **`Stop`**.
  - **Smart Token Optimizer (Reader Full-Quality Preserved):** Auto Smart Thinking per task (`minimal` untuk ping & `AI Headers`, `low` untuk `Shop 1-Scan`, `OCR`, `Translate`, `medium` untuk `Ekstrak Tabel`, tetap **full `high`** untuk `Shop 2-Scan Deep`, `Visual Explain`, dan seluruh `Reader` agar analisis akademik 100% akurat), routing opsional model ringan (`gemini-3.5-flash-lite`) untuk `AI Headers`, payload compact *pipe-table* untuk `Shop 1-Scan`, pembersih noise SEO di deskripsi PDP, *smart resize* & WebP compression + cache preset `0 token` untuk `Visual AI`, serta breakdown **`In / Thk / Out`** + counter pemakaian harian.
- **Rich Markdown Viewer & Universal Table/List Scraper (v2.6.0):**
  - Navigasi 5 tab: **`Media` | `Shop` | `Reader` | `Visual` | `Scrape`**.
  - **Markdown Viewer (`md-renderer.js`):** Jawaban AI di tab `Reader` dan `Visual` dirender rapi sebagai heading, **bold**, *italic*, list, quote, tabel, blok kode dengan tombol `Copy`, dan link aman tanpa raw `innerHTML`.
  - **Universal Scraper (`table-scraper.js`):** Ekstraksi `<table>` (`colspan`/`rowspan`), *Sibling Cluster Detection* untuk kartu/list berulang, mode **`Pick List`** (*Point & Click*), **`+ Append`** / **`Scroll+`** dengan deduplikasi baris, **`AI Headers`** (Gemini menamai kolom otomatis), serta export **TSV** (paste Excel/Sheets), **CSV** (proteksi formula injection), **JSON**, dan **Markdown**.
- **Page AI Reader & Visual AI (v2.5.0, Popup + Side Panel + Context Menu):**
  - Dilengkapi tombol pop-out ke **Chrome Side Panel** agar tetap terbuka saat scroll atau *drag-crop* area.
  - **Reader (`page-reader.js`):** Ekstraksi Markdown bersih ala *Defuddle* (membuang nav/iklan, menjaga blok `<pre><code>` & tabel), preset `TL;DR` / `Outline` / `Translate ID` / `Cek Klaim`, chat multi-turn, dan klik kanan teks terpilih.
  - **Visual (`visual-snipper.js`):** *Drag-to-crop* area layar dengan crosshair overlay (atau *Full Screen*), crop via `OffscreenCanvas`, preset `OCR Teks` / `Ekstrak Tabel` / `Jelaskan / Debug` / `Translate ID`, simpan PNG, dan klik kanan gambar di halaman web.
- **Visual Preview & Timestamp Filename:** Menampilkan thumbnail/preview video, tombol **Lihat** untuk menyorot video di tab, dan penamaan file otomatis bertimestamp (`[Platform] @author - Judul_YYYYMMDD_HHMMSS.mp4`).

---

## Cara Memasang (Chrome / Edge / Brave)

1. Clone atau unduh repositori ini.
2. Buka halaman manajemen ekstensi browser:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Aktifkan **Developer mode** (Mode pengembang).
4. Klik **Load unpacked** dan pilih folder `extension/` di dalam repositori ini.
5. Pin ikon **Vortex Sniffer** di toolbar browser.

---

## Struktur Proyek

```text
Vortex/
├── extension/
│   ├── icons/           # Ikon ekstensi Vortex Blade (16/32/48/128 PNG)
│   ├── manifest.json    # Konfigurasi Manifest V3 (v2.8.0, Side Panel & Context Menu)
│   ├── background.js    # Network sniffer, download router, PDP runner & AI/Scraper handlers
│   ├── gemini-client.js # REST client Gemini v1beta (JSON & multimodal vision/chat)
│   ├── md-renderer.js   # Pure-DOM Markdown viewer aman untuk jawaban Reader & Visual AI
│   ├── table-scraper.js # Extractor tabel/list/marketplace, highlight hijau, picker & exporter
│   ├── scraper-ai.js    # Engine hybrid Scrape AI (Next fallback, Clean, Validate, Filter, Insight)
│   ├── price-parser.js  # Parser Rupiah/satuan, fallback offline & export MD/CSV
│   ├── price-analyzer.js# Extractor kartu pencarian Shopee/Tokopedia & badge overlay
│   ├── pdp-inspector.js # Inspector halaman detail produk (varian, ongkir, toko, review)
│   ├── page-reader.js   # Extractor konten bersih HTML -> Markdown ala Defuddle
│   ├── visual-snipper.js# Overlay crosshair drag-to-crop area layar
│   ├── mse-hook.js      # Ekstraktor React Fiber / Player API & perekam MSE on-demand
│   ├── muxer.js         # Defragmenter fMP4 -> MP4 standar, audio trimmer & HLS downloader
│   ├── content.js       # Floating hover button, smart filename & unified media cards
│   ├── popup.html       # UI Popup & Side Panel 5 tab (Media/Shop/Reader/Visual/Scrape)
│   ├── popup.js         # Logika popup Media Sniffer, toggle domain & Settings dasar
│   ├── analyzer-popup.js# Kontroler UI tab Shop & pengaturan AI Gemini
│   ├── ai-tools-popup.js# Kontroler UI tab Reader, Visual & Side Panel sync
│   └── scraper-popup.js # Kontroler UI tab Scrape, column manager & exporter
├── .gitignore
└── README.md
```

<p align="center">
  <img src="assets/icons/icon-128.png" width="76" height="76" alt="Nocturne icon" />
</p>

<h1 align="center">Nocturne — Adaptive Dark Mode</h1>

<p align="center">
  Extension browser Manifest V3 (Chrome, Edge, Brave, Arc, Opera, Vivaldi) yang otomatis mengubah website bertema putih terang (<em>whitescreen</em>) menjadi mode gelap yang rapi, nyaman di mata, dan tetap menjaga hirarki visual halaman.
</p>

---

## Kenapa Tidak Sekadar "Putih → Hitam"?

- **Menjaga hirarki visual (Elevation Ladder)**: Background putih (`#ffffff`), card abu-abu lembut (`#f8fafc`), dan panel/badge (`#e5e7eb`) dipetakan ke lapisan gelap bertingkat (`bgBase` → `bgSurface` → `bgElevated`) supaya halaman tidak menyatu jadi satu blok hitam datar.
- **Anti-Halation (Nyaman untuk mata)**: Default menggunakan palet charcoal lembut (`#121316` + teks `#E4E6EB`) agar teks tidak terasa "berpendar" tajam seperti hitam pekat `#000` + putih `#fff` (**True OLED** tetap tersedia jika diinginkan).
- **Auto-Detect Website yang Sudah Gelap**: Mengukur luminansi viewport & `color-scheme` halaman. Website yang sudah punya native dark mode (mis. GitHub Dark, YouTube Dark, Discord) otomatis dilewati agar tidak *double-darken*.
- **Zero White Flash (`document_start`)**: Shield ringan aktif sebelum *first paint* agar mata tidak kaget saat membuka halaman putih baru.
- **Warna Brand, Callout & Kontras WCAG AA**:
  - Tombol brand (biru, hijau, merah) tetap mempertahankan identitas warnanya.
  - Tombol terang seperti kuning `#facc15` dengan teks gelap otomatis diperdalam agar teks tetap kontras terbaca.
  - Box callout pastel (info biru, warning kuning, sukses hijau, error merah) berubah jadi *dark-tinted callout* yang rapi.
  - Teks warna/link otomatis dikalibrasi kontrasnya terhadap surface gelap.
- **Gradient, Foto, SVG, Tailwind v3/v4 & Shadow DOM**:
  - Gradient fade putih (`linear-gradient(transparent, #fff)`) otomatis mengikuti warna canvas gelap.
  - Foto & video tidak pernah di-invert — hanya diredupkan tipis (bisa diatur 65%–100%, otomatis kembali 100% saat hover).
  - Ikon SVG monokrom gelap otomatis diangkat agar tidak hilang di background gelap.
  - Mendukung `rgb(... / var(--tw-bg-opacity))` (Tailwind v3), `oklch()` / `oklab()` (Tailwind v4), stylesheet lintas domain (via Service Worker), inline styles, dan open Shadow DOM.

## 5 Palet Pilihan

| Palet | Karakter |
| --- | --- |
| **Obsidian** *(Default)* | Charcoal netral & bersih, tanpa glare |
| **Warm Dusk** | Espresso hangat dengan reduksi cahaya biru untuk baca malam |
| **Midnight** | Twilight biru-slate lembut |
| **True OLED** | Hitam pekat `#000000` dengan teks silver lembut |
| **Forest** | Hijau gelap botanikal yang adem untuk sesi kerja lama |

## Cara Pasang (Load Unpacked)

1. Clone atau download repository ini:
   ```bash
   git clone https://github.com/rrreol69/nocturne-dark.git
   ```
2. Buka halaman extensions di browser Chromium:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Aktifkan **Developer mode** (pojok kanan atas).
4. Klik **Load unpacked** lalu pilih folder `nocturne-dark`.
5. Pin ikon **Nocturne** di toolbar browser.

## Shortcut Keyboard

- `Alt + Shift + D` — Toggle aktif/pause di website saat ini
- `Alt + Shift + N` — Toggle Nocturne secara global

## Struktur Project

```text
nocturne-dark/
├── manifest.json                 # Manifest V3 config & keyboard shortcuts
├── assets/icons/                 # Extension icons (16, 32, 48, 128px)
├── src/
│   ├── shared/
│   │   ├── palettes.js           # 5 curated dark palettes & schedule helpers
│   │   └── color-engine.js       # Perceptual color math & dynamic CSS rewriter
│   ├── content/
│   │   ├── early-shield.js       # document_start anti-white-flash shield
│   │   ├── page-detector.js      # Native dark-mode luminance detector
│   │   └── content.js            # Dynamic CSS, inline/SVG/Shadow DOM orchestrator
│   ├── background/
│   │   └── service-worker.js     # Cross-origin CSS fetch cache, badge & alarms
│   └── popup/                    # Optical tuning popup UI
├── demo/test-bench.html          # Halaman uji coba interaktif (live preview)
└── tests/color-engine.test.mjs   # Unit test color engine (Node test runner)
```

## Unit Test & Demo

```bash
node --test tests/color-engine.test.mjs
```

Atau buka `demo/test-bench.html` langsung di browser untuk mencoba semua palet dan membandingkan tampilan sebelum/sesudah secara real-time.

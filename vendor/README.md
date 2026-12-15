# vendor/ — depoya alınmış dış kütüphaneler

Uygulama bu dosyaları CDN yerine kendi sunucusundan (GitHub Pages / ileride Capacitor paketi) yükler.
Dosyalar resmî dağıtımlardan **değiştirilmeden** kopyalanmıştır. Güncellerken: dosyaları değiştir,
bu tablodaki sürüm ve SHA-256 değerlerini yenile, `sw.js` içindeki `VENDOR_CACHE` adını bir artır.

| Klasör | Paket | Sürüm | Kaynak | Lisans |
|---|---|---|---|---|
| `xlsx/` | SheetJS Community Edition (`xlsx.full.min.js`) | 0.20.3 | https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz (resmî dağıtım; npm'deki 0.18.5 açıklı) | Apache-2.0 (`xlsx/LICENSE`) |
| `pdfjs/` | pdfjs-dist, `legacy/build` (`pdf.min.mjs`, `pdf.worker.min.mjs`) | 4.10.38 | npm `pdfjs-dist@4.10.38` | Apache-2.0 (`pdfjs/LICENSE`) |
| `tesseract/` | tesseract.js (`tesseract.min.js`, `worker.min.js`) | 5.1.1 | npm `tesseract.js@5.1.1` | Apache-2.0 (`tesseract/LICENSE.md`, üçüncü taraf notları `*.LICENSE.txt`) |
| `tesseract/core/` | tesseract.js-core, yalnızca LSTM çekirdekleri (SIMD'li ve SIMD'siz) | 5.1.1 | npm `tesseract.js-core@5.1.1` | Apache-2.0 (`tesseract/core/LICENSE`) |
| `tesseract/lang/` | Türkçe + İngilizce dil verisi (`4.0.0_best_int`) | 1.0.0 | npm `@tesseract.js-data/tur@1.0.0`, `@tesseract.js-data/eng@1.0.0` (tesseract-ocr/tessdata) | tessdata: Apache-2.0 (`tesseract/lang/LICENSE-tessdata-Apache-2.0`) |

Güvenlik notları:
- xlsx 0.20.3, CVE-2023-30533 (0.19.3'te kapatıldı) ve CVE-2024-22363 (0.20.2'de kapatıldı) açıklarını içermez.
- pdf.js 4.10.38, CVE-2024-4367 açığını (4.2.67'de kapatıldı) içermez; ayrıca `isEvalSupported:false` ile çağrılır.
- OCR dosyaları (~13 MB) yalnızca kullanıcı "Metin tanıma (OCR) · Beta" seçeneğini açıp taranmış bir PDF yüklediğinde indirilir.

## Dosyalar (SHA-256)

| Dosya | Bayt | SHA-256 |
|---|---:|---|
| `pdfjs/LICENSE` | 10174 | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |
| `pdfjs/pdf.min.mjs` | 398237 | `44ec6f011027ee77791386b66c14876a5fc29e20bf0433c07c6726fff7212b72` |
| `pdfjs/pdf.worker.min.mjs` | 1417586 | `bd88805178a26c729db8c0107a5b630cb900ec070f4d8c7529a3e45530afd41d` |
| `tesseract/LICENSE.md` | 11357 | `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1` |
| `tesseract/core/LICENSE` | 11358 | `c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08` |
| `tesseract/core/tesseract-core-lstm.wasm.js` | 3938277 | `8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa` |
| `tesseract/core/tesseract-core-simd-lstm.wasm.js` | 3938657 | `ce20eda9533cbed1e6c2b4276fbae1e0adc61b6754b5513084be601787b457cf` |
| `tesseract/lang/LICENSE-tessdata-Apache-2.0` | 11358 | `c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08` |
| `tesseract/lang/eng.traineddata.gz` | 2952873 | `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` |
| `tesseract/lang/tur.traineddata.gz` | 2141291 | `384ba0dc28040451b7818d7d60e0a88df0d3003fa5a01d713a468779bc3d8c04` |
| `tesseract/tesseract.min.js` | 66695 | `a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8` |
| `tesseract/tesseract.min.js.LICENSE.txt` | 149 | `cdf963ced7d25a0f98901a547647b4d6e2dbe0197fd78c87a059a87b0e542fe2` |
| `tesseract/worker.min.js` | 123724 | `aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc` |
| `tesseract/worker.min.js.LICENSE.txt` | 466 | `45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac` |
| `xlsx/LICENSE` | 11355 | `4d2a38ac35cda06a555c84074a819d413339cd3691b822cae50f8f322fe01f64` |
| `xlsx/xlsx.full.min.js` | 951904 | `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41` |

# Gemini TTS — dedektif seslendirmesi

`script.txt` metnini Gemini TTS (`gemini-3.8-flash-tts`, ses **Leda**, Türkçe) ile
seslendirip `voice.wav` (mono, 24 kHz, 16-bit) olarak kaydeder ve süresini yazdırır.

```bash
pip install -U "google-genai>=2.24.0"
export GEMINI_API_KEY=...        # anahtar koda yazılmaz
python /yol/tts/gemini_tts.py    # script.txt'nin bulunduğu klasörde çalıştırın
```

- `style.txt` (isteğe bağlı): okuma üslubu. Metne eklenmez, modelin stil alanına gider.
- **İmza kapanış:** metin `Büyüteç nerede?` ile bitiyorsa bu cümle TTS'e gönderilmez;
  yerine `buyutec_nerede.wav` (heyecanlı hâli) kısa bir duraktan sonra eklenir.
  Kapatmak için: `python gemini_tts.py --no-outro`

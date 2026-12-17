"""script.txt metnini Gemini TTS ile seslendirir, voice.wav olarak kaydeder.

Kurulum:  pip install -U "google-genai>=2.24.0"
Çalıştırma:
    export GEMINI_API_KEY=...      # anahtar koda yazılmaz
    python gemini_tts.py           # script.txt (+ isteğe bağlı style.txt) -> voice.wav
"""

import base64
import os
import sys
import wave

from google import genai

MODEL_ID = "gemini-3.8-flash-tts"
VOICE = "Leda"
LANGUAGE = "tr-TR"
INPUT_FILE = "script.txt"
OUTPUT_FILE = "voice.wav"
STYLE_FILE = "style.txt"

STYLE = (
    "Türkçe konuş. Genç, meraklı ve hafif esprili bir kadın dedektif gibi, "
    "samimi bir hikâye anlatıcısı tonunda oku. Orta hızda ve net konuş. "
    "Cümle sonlarında kısa duraklar bırak. 'Dosya açık.' ve 'Bilen yok.' "
    "öncesinde ve sonrasında belirgin bir duraklama yap. Son cümleyi hafif "
    "şaşkın, neredeyse kendi kendine konuşur gibi söyle."
)


def save_wav(path, audio, rate=24000, channels=1, sample_width=2):
    """Gelen ses ya hazır WAV ya da ham PCM'dir (24 kHz, mono, 16 bit)."""
    if audio[:4] == b"RIFF":
        with open(path, "wb") as f:
            f.write(audio)
        return
    with wave.open(path, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sample_width)
        wf.setframerate(rate)
        wf.writeframes(audio)


def wav_duration(path):
    with wave.open(path, "rb") as wf:
        return wf.getnframes() / wf.getframerate()


def main():
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        sys.exit("Hata: GEMINI_API_KEY ortam değişkeni tanımlı değil.")

    with open(INPUT_FILE, encoding="utf-8") as f:
        text = f.read().strip()
    if not text:
        sys.exit(f"Hata: {INPUT_FILE} boş.")

    # style.txt varsa üslup oradan okunur, yoksa varsayılan STYLE kullanılır.
    style = STYLE
    if os.path.exists(STYLE_FILE):
        with open(STYLE_FILE, encoding="utf-8") as f:
            style = f.read().strip() or STYLE

    # Gemini 3.8 TTS modelleri yalnızca v1beta üzerinde.
    client = genai.Client(api_key=api_key, http_options={"api_version": "v1beta"})

    # Metin olduğu gibi okunur; nasıl okunacağı speech_metadata.style ile verilir.
    interaction = client.interactions.create(
        model=MODEL_ID,
        input=[
            {
                "type": "text",
                "text": text,
                "annotations": [{"type": "speech_metadata", "style": style}],
            }
        ],
        response_format={"type": "audio"},
        generation_config={
            "speech_config": [{"voice": VOICE, "language": LANGUAGE}]
        },
    )

    if not interaction.output_audio or not interaction.output_audio.data:
        sys.exit("Hata: API ses döndürmedi.")

    audio = base64.b64decode(interaction.output_audio.data)
    save_wav(OUTPUT_FILE, audio)
    print(f"{OUTPUT_FILE} kaydedildi. Süre: {wav_duration(OUTPUT_FILE):.2f} sn")


if __name__ == "__main__":
    main()

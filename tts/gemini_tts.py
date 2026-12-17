"""script.txt metnini Gemini TTS ile seslendirir, voice.wav olarak kaydeder.

Kurulum:  pip install -U "google-genai>=2.24.0"
Çalıştırma:
    export GEMINI_API_KEY=...      # anahtar koda yazılmaz
    python gemini_tts.py           # script.txt (+ isteğe bağlı style.txt) -> voice.wav
    python gemini_tts.py --no-outro   # kapanış parçası eklenmeden, metnin tamamı TTS'e

Kapanış parçası: Metin "Büyüteç nerede?" ile bitiyorsa bu cümle TTS'e gönderilmez;
yerine bu klasördeki hazır, heyecanlı buyutec_nerede.wav kaydı doğal bir duraktan
sonra eklenir. Böylece her bölüm aynı imza kapanışla biter.
"""

import base64
import io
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

RATE = 24000          # mono, 16 bit PCM
SAMPLE_WIDTH = 2

OUTRO_TEXT = "Büyüteç nerede?"
OUTRO_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "buyutec_nerede.wav")
OUTRO_PAUSE_SEC = 0.45     # kapanıştan önceki durak
SILENCE_THRESHOLD = 400    # bu genliğin altı sessizlik sayılır

STYLE = (
    "Türkçe konuş. Genç, meraklı ve hafif esprili bir kadın dedektif gibi, "
    "samimi bir hikâye anlatıcısı tonunda oku. Orta hızda ve net konuş. "
    "Cümle sonlarında kısa duraklar bırak. 'Dosya açık.' ve 'Bilen yok.' "
    "öncesinde ve sonrasında belirgin bir duraklama yap. Son cümleyi hafif "
    "şaşkın, neredeyse kendi kendine konuşur gibi söyle."
)


def to_pcm(audio):
    """API'den gelen sesi ham PCM'e çevirir (WAV gelirse içinden çıkarır)."""
    if audio[:4] != b"RIFF":
        return audio
    with wave.open(io.BytesIO(audio), "rb") as wf:
        check_format(wf, "API sesi")
        return wf.readframes(wf.getnframes())


def check_format(wf, name):
    if (wf.getnchannels(), wf.getframerate(), wf.getsampwidth()) != (1, RATE, SAMPLE_WIDTH):
        sys.exit(f"Hata: {name} mono/{RATE} Hz/16 bit değil.")


def trim_trailing_silence(pcm):
    """Sondaki sessizliği atar; kapanıştan önceki durak sabit uzunlukta olsun."""
    end = len(pcm) // SAMPLE_WIDTH
    while end > 0:
        sample = int.from_bytes(pcm[(end - 1) * 2:end * 2], "little", signed=True)
        if abs(sample) >= SILENCE_THRESHOLD:
            break
        end -= 1
    return pcm[:end * SAMPLE_WIDTH]


def load_outro():
    with wave.open(OUTRO_FILE, "rb") as wf:
        check_format(wf, OUTRO_FILE)
        return wf.readframes(wf.getnframes())


def save_wav(path, pcm):
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(SAMPLE_WIDTH)
        wf.setframerate(RATE)
        wf.writeframes(pcm)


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

    use_outro = "--no-outro" not in sys.argv[1:] and text.endswith(OUTRO_TEXT)
    if use_outro:
        if not os.path.exists(OUTRO_FILE):
            sys.exit(f"Hata: kapanış parçası bulunamadı: {OUTRO_FILE}")
        text = text[: -len(OUTRO_TEXT)].rstrip()
        if not text:
            sys.exit("Hata: kapanış cümlesinden önce okunacak metin yok.")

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

    pcm = to_pcm(base64.b64decode(interaction.output_audio.data))
    if use_outro:
        pause = b"\x00" * (int(RATE * OUTRO_PAUSE_SEC) * SAMPLE_WIDTH)
        pcm = trim_trailing_silence(pcm) + pause + load_outro()

    save_wav(OUTPUT_FILE, pcm)
    duration = len(pcm) / SAMPLE_WIDTH / RATE
    note = " (kapanış: buyutec_nerede.wav)" if use_outro else ""
    print(f"{OUTPUT_FILE} kaydedildi. Süre: {duration:.2f} sn{note}")


if __name__ == "__main__":
    main()

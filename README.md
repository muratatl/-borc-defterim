# Borç Defterim

Sürüm etiketi tek yerde tutulur: `js/version.js` (`BD_VERSION`). Başlık, üst bilgi ve takvim dışa aktarımı buradan okur.

## GitHub Pages dağıtımı

Yayımlanacak kök dizine şu öğeleri yerleştirin:

- `index.html`
- `manifest.json`
- `sw.js`
- `icons/` klasörünün tamamı (maskable ikon dâhil)

Dosyaların aynı dizin yapısında bulunması gerekir. GitHub Pages HTTPS üzerinden yayımlandığında uygulama PWA olarak kurulabilir.

### Telefona kurulum

- **iPhone:** Safari'de yayımlanan adresi açın → Paylaş → Ana Ekrana Ekle.
- **Android:** Destekleyen tarayıcıda menü → Uygulamayı yükle / Ana ekrana ekle.

İlk kurulum ve ilk çevrimdışı önbellek için internet bağlantısı gerekir.

## Çevrimdışı kullanım sınırı

Service worker uygulama giriş sayfasını, manifesti ve ikonları önbelleğe alır. Daha önce çevrimiçi açılmış uygulama kabuğu internet yokken yeniden açılabilir. Cihazdaki yerel kayıtlar uygulama içinde kullanılmaya devam eder. Uygulama hiçbir sunucuya veri göndermez; tüm kayıtlar yalnızca cihazda (IndexedDB) tutulur. Ekstre okumada kullanılan SheetJS, PDF.js ve OCR (Tesseract.js + tur/eng dil verisi) depodaki `vendor/` klasöründen yüklenir; hiçbir CDN'e istek gitmez. Excel ve PDF okuyucular kurulumda önbelleğe alınır; OCR dosyaları (~13 MB) yalnızca OCR ilk kez kullanıldığında önbelleğe girer. Sürümler ve lisanslar: `vendor/README.md`.

Uygulama kabuğu veya çevrimdışı kaynaklar değiştiğinde `sw.js` içindeki `CACHE_NAME` sürümünü artırın. Yeni service worker kurulduğunda eski Borç Defterim önbelleği otomatik temizlenir; diğer sitelerin önbelleklerine dokunulmaz.

## Güvenlik notu

Bulut yedekleme (Supabase) Tur 5'te tamamen kaldırıldı: giriş/kayıt arayüzü, senkronizasyon, bulut kütüphanesi ve CSP izinleri yok. CSP `connect-src 'self'`; uygulama hiçbir dış alan adına istek göndermez (testle doğrulanır). Eski sürümden kalan bulut oturum anahtarı açılışta cihazdan silinir. Verilerin yedeği için düzenli olarak JSON yedeği indir.

## V8.1 – Takvim ve borç dağılımı
- Takvimde gün seçimi: seçilen tarihin ödemeleri, hatırlatmaları ve günlük ödeme toplamı gösterilir. Kart kesim/son ödeme hatırlatmaları tutarı bilinmediği için günlük ödeme toplamına katılmaz.
- Ana ekranda kalan borç pasta grafiği: kredi kartları, ihtiyaç kredileri, taşıt kredileri, konut kredileri ve diğer borçlar ayrı gösterilir. Kategori altındaki kayıtlar ve bakiyeleri listelenir.
- Düzenli kira aylık ödeme yükünde ve takvimde kalır; toplam borç, borç simülasyonu ve borç geçmişi hesabına dahil edilmez. Birikmiş kira borcu ayrı, tek seferlik borç kaydı olarak girilirse toplam borca dahil edilir.
- Yeni borç kayıtlarında ihtiyaç, taşıt ve konut kredisi kategorileri seçilebilir.
- Service worker önbellek sürümü `v8-shell-6` olarak artırıldı.

## V8.2 – Ödeme durumu ve kategori etkileşimi
- Takvim günleri, ilgili ayda kaydedilmiş borç ödemelerine göre ödendi, kısmen ödendi veya bekliyor şeklinde renklendirilir.
- Seçilen günün borç ödemelerinde durum etiketi ve o ay kaydedilen ödeme tutarı gösterilir. Kart kesim/son ödeme tarihleri ve abonelikler hatırlatma olarak kalır; borç ödeme durumu hesabına karıştırılmaz.
- Borç dağılımı grafiğinde kategori seçildiğinde yalnızca seçilen kategorinin kayıtları ve kalan bakiyeleri ayrıntı panelinde gösterilir.
- Ödeme durumu eşleştirmesi, ödeme kaydının tarihi ve borç kaydının ayı üzerinden yapılır. Aynı ay içindeki birden fazla ödeme toplanır; tutar planlanan ödemeyi karşılıyorsa ödendi, bir kısmını karşılıyorsa kısmen ödendi gösterilir.

## V8.3 – Kart bakiyesi ve ekstre harcama analizi
- Kartın toplam kullanılan bakiyesi, ekstre dönem borcundan ayrıldı. Ekstrede limit ve kullanılabilir limit birlikte okunursa toplam kullanım `limit - kullanılabilir limit` olarak kaydedilir; dönem borcu ayrı `statementAmount` alanında tutulur.
- Kart ödemesi toplam kullanılan bakiyeyi ödeme tutarı kadar azaltır ve bilinen kullanılabilir limiti aynı tutarda artırır. Örneğin 221.000 TL limit, 57.000 TL kullanılabilir limit ve 61.000 TL ödeme sonrası 118.000 TL kullanılabilir limit / 103.000 TL kullanım hesaplanır.
- Kart düzenleme ekranında kullanılabilir limit bankadaki güncel değere göre düzeltilebilir; kartın geçmiş ödeme kayıtları korunur.
- Ekstre sınıfları sağlık, market, akaryakıt, online alışveriş, giyim, yeme-içme, ulaşım, ev/faturalar, elektronik, abonelik, eğlence, kişisel bakım, eğitim, seyahat, nakit çekim ve diğer olarak genişletildi.
- Tanınmayan işlemler “Diğer” olarak işaretlenir ve kullanıcı kategori seçimini aktarım öncesinde düzeltebilir. Kullanıcının seçtiği işyeri-kategori eşleşmesi cihazdaki yerel ayarlarda öğrenilmiş kural olarak saklanır.
- Harcamalar ekranına aylık kategori pasta grafiği ve kategoriye dokununca ilgili işlemleri gösteren ayrıntı paneli eklendi.
- Ekstre dosyaları cihazda işlenir; sunucuya yüklenmez. Service worker önbellek sürümü `v8-shell-7` olarak artırıldı.


## V8.4 – Kredi kartı ödeme hesabı düzeltmesi (aday sürüm)
- Kartın kullanılan bakiyesi, limit ve kullanılabilir limit birlikte mevcutsa `limit - kullanılabilir limit` üzerinden esas alınır. Böylece ekstre dönem borcu (`statementAmount`) ile toplam kart kullanımı birbirine karıştırılmaz.
- Kart ödemesinde girilen gerçek tutar kaydedilir; ödeme tutarı ekstre borcunu aşsa bile toplam kullanılan bakiyeden düşülür. Kullanılabilir limit, ödeme tutarı kadar artırılır ve kart limitiyle sınırlandırılır.
- Ekstre borcu ayrı azaltılır; toplam kullanım sıfırlanmadıkça kartın tamamı ödenmiş sayılmaz. Kullanılan bakiyeyi aşan ödeme ayrıca `creditBalance` olarak izlenir.
- Son kart ödemesi düzenlenirken ödeme farkı kullanılabilir limite uygulanır; ödeme silinirken önceki kullanılabilir limit geri yüklenir.
- Kart hesabı için 30 ek aritmetik kontrol dahil toplam 42 test çalıştırıldı. Bunlar yardımcı fonksiyon ve mevcut özellik testleridir; gerçek iPhone arayüz testi, canlı banka ekstresiyle uçtan uca test ve bulut senkronizasyon testi (o sürümde) değildir.
- Service worker önbellek sürümü `v8-shell-8` olarak artırıldı.


## V8.5 – Aylık özet hesaplama motoru

- Aylık ödeme planı artık ayın ilk gününden son gününe kadar hesaplanır; ayın başında vadesi geçmiş ama henüz ödenmemiş düzenli/tek seferlik borçlar ay toplamından kaybolmaz.
- Borç planı, o ay kaydedilmiş borç ödemeleriyle karşılaştırılır. Kalan tutar sıfırın altına düşmez; fazla ödeme ayrıca gerçekleşen ödeme olarak korunur.
- Abonelikler aylık ortalama maliyet olarak değil, gerçek ödeme döngülerine göre seçilen ayın vadesine dahil edilir. Gelir-bütçe görünümünde ise aktif aboneliklerin aylık karşılığı ayrı gösterilmeye devam eder.
- Kart ekstresi dönem anahtarı olmayan eski kayıtlar tahmini olarak bir aya bağlanmaz; dönem eşleştirme uyarısı gösterilir. Ekstre Laboratuvarı kesim tarihini okuyabildiğinde `statementPeriodKey`, dönem tutarı ve son ödeme tarihi karta yazılır; kart ödemeleri de bu dönem anahtarını taşır.
- Hesaplamalar cihazda, yerel veriler üzerinden yapılır. Eski yedeklerde yeni alanların bulunması zorunlu değildir.
- Otomatik test paketi V8.5 aylık özet senaryolarıyla genişletildi; toplam 51/51 kontrol başarılı. Bu testler birim/aritmetik kontrolleridir; gerçek iPhone tarayıcısı, bulut senkronizasyonu (o sürümde) ve takvim uygulaması testi değildir.
- Service worker önbellek sürümü `v8-shell-9` olarak artırıldı.


## Ekstreler – elle giriş ve dosyadan okuma

- Ana yol elle giriştir: ekstre başlığı (kart, banka, son 4 hane, hesap kesim tarihi, son ödeme tarihi, ekstre toplamı, asgari ödeme) ve kalemler (tarih, açıklama, tutar, Harcama/İade, kategori, isteğe bağlı taksit). Kalemlerin net toplamı ekstre toplamından farklıysa "Fark: X TL" uyarısı çıkar; kaydetmeyi engellemez.
- Dosyadan okuma: CSV, Excel (XLS/XLSX), PDF (metin katmanı) ve OCR ile taranmış PDF/görsel (Beta). Şifreli PDF'te şifre sorulur; şifre yalnızca okuma süresince bellekte tutulur, saklanmaz. Okunan satırlar önizlemede düzeltilir, silinir ve onaylanmadan kaydedilmez. Aynı kalem ikinci kez eklenmez.
- Ayrıştırıcı mimarisi `js/parsers/`: `common.js` (Türkçe tarih/tutar/taksit/kuruş yardımcıları, banka modülü kaydı), `generic.js` (bankadan bağımsız okuma + güven göstergesi), `input.js` (dosya okuma). Banka modülü yalnızca genel okumanın başaramadığı ve gerçek örnekle doğrulanabilen düzenler için yazılır; şu an gerek kalmamıştır.
- Genel okuma, Türk ekstrelerinin ortak düzenlerini tanır:
  - Tablo başlığına göre tutar sütununun yeri ("TUTAR · KALAN TAKSİT · PUAN" ise ilk tutar, "… İŞLEM TUTARI" sonda ise son tutar).
  - Önde "+" ve sonda "(-)" alacak işareti; "Önceki Dönem/Hesap Bakiyesi/Borcu" devreden bakiye.
  - Yapışık alanlar ("394.04394.04x8"), parantez içindeki asıl işlem tutarı ve puan bölümleri (ParaPuan/Worldpuan) atlanır.
  - Yazı tipi kodlaması bozuk (EBCDIC) PDF metni OCR'sız çözülür; OCR çıktısındaki satır başı gürültüsü temizlenir.
  - Kullanıcının 6 gerçek ekstresinde (5 banka; 2'si OCR) ekstre toplamı kuruşu kuruşuna tuttu. Bu dosyalar depoda yoktur; depodaki testler aynı düzenleri taklit eden sentetik verilerdir.
- Tanınmayan düzende uygulama satırları yine okumaya çalışır; toplam tutmazsa "kontrol et" uyarısı verir ve onaysız kaydetmez.
- Ekstre içeriği hiçbir sunucuya gönderilmez, saklanmaz (yalnızca kaydettiğin kalemler) ve konsola yazılmaz.
- İadeler pozitif tutar ve `refund: true` ile saklanır; aylık toplam, kategori dağılımı ve bütçe limitlerinden düşülür.
- Kartlarda artık yalnızca son 4 hane (`last4`) saklanır; eski verilerdeki tam kart numarası şema 3 göçünde silinir.
- Gerçek ekstrelerle test: dosyaları `tests/private-fixtures/` klasörüne koy (git dışında, commit edilmez). İsteğe bağlı `<dosya>.expected.json` ile satır sayısı ve toplamlar doğrulanır; klasör yoksa bu testler "atlandı" olarak raporlanır.

## Hatırlatmalar (Tur 6)

- Ayarlar → Hatırlatma ayarları: ne kadar önce (3 gün, 1 gün, vade günü), saat (varsayılan 09:00), türler (borç/taksit, kart son ödeme, abonelik yenileme, gecikmiş ödeme) ve "Bildirimde tutarı gösterme" (varsayılan açık: kilit ekranında ve takvim alarmında tutar görünmez). Süreler `settings.r3/r1/r0`, diğerleri `settings.reminders` içinde saklanır ve yedeğe dahildir.
- Planlayıcı `js/reminders.js` saf ve deterministiktir: İstanbul takvim günüyle çalışır, iş günü/tatil kaydırması sonrası gerçek vade gününü esas alır, ödenmiş vadeleri ve geçmişte kalan zamanları atlar, gecikmiş borç/kart ödemeleri için vadeden 1 ve 3 gün sonra birer kez hatırlatır, varsayılan 45 gün ve en çok 60 hatırlatma üretir (fazlasında en yakınlar kalır).
- Bildirim servisi `js/notify.js` (adapter: `schedule`, `cancelAll`, `getPermission`, `requestPermission`). Web/PWA'da yerel bildirim yoktur; ekranda "Bildirimler yalnızca mobil uygulamada. Şimdilik takvime ekleyebilirsin." yazar. Mobil uygulama kendi adapter'ını `window.BDNotifyAdapter` olarak verecek. Bildirim izni yalnızca kullanıcı "Telefon bildirimleri"ni açınca istenir; açıkken uygulama açılışında ve her kayıt/ayar değişikliğinde önce tüm hatırlatmalar iptal edilip yeniden planlanır. "Açık" bilgisi yalnızca bu cihazda (`bd_notify_enabled`) tutulur.
- ICS takvim dosyasındaki her ödeme etkinliğinde seçili sürelere ve saate göre alarm (VALARM) vardır; iPhone Takvim bu alarmlarla hatırlatır. Tutarı gösterme kapalıysa açıklama ve alarm metninde tutar yoktur.
- Service worker ağ öncelikli isteklerde 3,5 sn bekler; ağ yanıt vermezse önbellekteki kopyayı kullanır. Önbellek sürümü `v8-shell-19`.

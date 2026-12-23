# Dizgi

**A local-first LaTeX workspace for Windows, desktop browsers, and mobile.**  
Created by [Ahmetcan Alaca](https://github.com/ahmetcanalaca) in December 2026.

[Türkçe](#türkçe) · [English](#english) · [Ekran görüntüleri / Screenshots](#screenshots)

## Türkçe

Dizgi, çok dosyalı LaTeX projelerini düzenler ve TeX Live 2026 tabanlı pdfLaTeX ile **cihazınızda gerçek PDF üretir**. Proje sekmeleri, dosya ağacı, açık/koyu tema, Türkçe/İngilizce arayüz ve isteğe bağlı AI desteği içerir.

### Ne gerekir, ne gerekmez?

| Kullanım | Gerekir | Gerekmez |
|---|---|---|
| Windows 10/11 x64 | Dizgi `.exe` ve Microsoft Edge WebView2 Runtime | TeX kurulumu, Node.js, AI hesabı veya derlemek için internet |
| GitHub Pages / mobil | Güncel WebAssembly destekli tarayıcı; siteyi ve derleme dosyalarını yüklemek için internet | LaTeX sunucusu, TeX/Node.js kurulumu, ziyaretçi GitHub hesabı veya API anahtarı |
| Tarayıcıda Qwen | Her yüklemede modele göre yaklaşık **1,28 GB** veya **430 MB** indirme; WASM SIMD destekli güncel tarayıcı | GPU, API anahtarı, yerel AI sunucusu veya Azure hesabı |
| Diğer AI sağlayıcıları (isteğe bağlı) | Seçilen model servisi; yalnız Microsoft Foundry için Azure dağıtımı ve kendi API anahtarınız | Dizgi hesabı; doğrudan erişimde Node.js |
| Kaynaktan derleme | Node.js 22+, npm, `curl`, `tar`; Windows EXE için ayrıca PowerShell, .NET Framework 4.x derleyicisi ve WebView2 SDK | Yerel bir TeX dağıtımı veya AI hesabı |

### Başlangıç ve PDF önizleme

1. Windows’ta `Dizgi-1.4-Windows-x64.exe`yi açın veya yayınlanmış siteye gidin. **Yeni proje** oluşturun ya da bir proje ZIP’i içe aktarın.
2. Ana `.tex` dosyanızı düzenleyin. Örneğin `bolumler/giris.tex` dosyasını `\input{bolumler/giris}` ile bağlayın. **Derle** veya **Ctrl+Enter** ile PDF alın.
3. PDF alanında yukarı/aşağı kaydırın. İşaretçi PDF’nin üzerindeyken **Ctrl+fare tekerleği** (macOS’ta **⌘+tekerlek**) yalnız çıktıyı büyütür. Telefonda **Kaynak / PDF önizleme** arasında geçin; PDF’yi iki parmakla yakınlaştırın veya `−` / `+` kullanın.

Projeler bu tarayıcı profiline kaydedilir; cihazlar arasında otomatik eşitlenmez. Yedeklemek veya taşımak için **Projeyi ZIP indir** seçeneğini kullanın. `tcolorbox`, `xcolor`, `titlesec`, `listings`, `siunitx`, `mathtools`, TikZ/PGFPlots ve [diğer paketler](tools/texlive-extras.json) hazır gelir. Eksik makro paketlerini derleme günlüğündeki **Paket ZIP’i ekle** ile ekleyebilirsiniz. `minted` ve harici programlar çalıştırılmaz.

### Yapay zekâ ve gizlilik

**AI asistanı** açıkken masaüstünde editör ve dosya ağacı kullanılabilir. Mobilde **Kaynak**, **PDF önizleme** ve **Asistan** arasında geçiş yapmak isteği kesmez. Sohbete dosya, editör seçimi veya satır aralığı ekleyebilir; görünen dosya yolundan kaynak satırlarına gidebilirsiniz.

**LaTeX dosyasını çevir** ile `.tex` dosyasını veya bir bölümünü ve hedef dili seçin. Örneğin, “main.tex'teki Türkçe yazıların hepsini İngilizce yap” isteği bu seçimi onaylamak için çeviri ekranını açar. Asistan desteklenen düz metni bölümler halinde çevirir; LaTeX komutlarını, denklemleri, etiketleri ve atıf anahtarlarını yeniden yazmaz. **Çeviri önizlemesi oluştur** ile sonucu inceleyin; kaynak değişmediyse **Çeviriyi uygula** ile düzenleyin. `\input` ile eklenen dosyaları ayrı seçin.

**Qwen (bu tarayıcıda)** altında yazım ve çeviri için varsayılan seçenek **Qwen3.5 2B**’dir (4 bit, yaklaşık 1,28 GB). İşlemciyle çalışır; yüklerken yaklaşık **4 GB boş RAM** bırakmanızı öneririz. CPU hızına göre uzun metinler birkaç dakika sürebilir. Bellek veya internet kotası kısıtlıysa daha hızlı ama daha çok hata yapabilen **Qwen2.5 0.5B**’yi (430 MB) seçin.

**Modeli yükle** yalnız seçili modeli Hugging Face’ten indirir. İstek ve belgeler tarayıcıda kalır; Dizgi modeli ve yanıtları kalıcı olarak saklamaz. **Durdur** işlemi kesip modeli bellekten kaldırır. Model değiştirmek için **Modeli kapat**’ı kullanın. **Model oturumunu sil** ayrıca paneldeki metin ve yanıtı temizler. Tekrar yüklediğinizde model yeniden indirilir. Editör ve PDF için AI şart değildir.

Her iki model de teknik terimlerde veya LaTeX komutlarında hata yapabilir. Uzun ya da teknik metinler için daha güçlü bir Foundry Local, Ollama, LM Studio veya Microsoft Foundry modeli seçebilirsiniz. Tarayıcı dışındaki bir sağlayıcıya eklenen proje kaynağı yalnız o istek için izin kutusunu işaretlerseniz gider. Görsel üretimi ayrı bir görsel modeli gerektirir. API anahtarları yalnız açık sekmede tutulur. Doğrudan bağlantı CORS nedeniyle çalışmıyorsa [kılavuzdaki](site/KULLANIM.html#ai) yerel köprü isteğe bağlıdır; Node.js 22+ gerektirir ve tarayıcı/kurum izinleri geçerlidir.

### Yayın ve kaynak kodu

- **Hazır site ZIP’i:** İçeriğini, `.nojekyll` dâhil, GitHub deponuzdaki `docs/` klasörüne çıkarın. **Settings → Pages → Deploy from a branch → `main` / `docs`** seçin. ZIP dosyasını yüklemek tek başına yeterli değildir.
- **Kaynak paketi:** Arşivi depo köküne çıkarın, **Settings → Pages → GitHub Actions** seçin ve `main` dalına gönderin. İş akışı statik siteyi derleyip yayınlar. Hiçbir GitHub Actions sırrı gerekmez.
- Yerelde çalıştırmak için aşağıdaki komutları kullanın. Windows `.exe` oluşturmak için web derlemesinden sonra PowerShell’de `.\desktop\build.ps1` çalıştırın.
- **Dağıtım güvenliği:** `site/deployment.json` izin verilen köken ve tam proje yolunu tanımlar. Yapılandırma eksikse, bozulmuşsa veya adres eşleşmezse Dizgi kalıcı tarayıcı depolamasına erişmez. Varsayılan GitHub Pages adresi paylaşılan `github.io` kökeninde olduğu için yalnız açık sekme belleği kullanır; kalıcı proje saklamak için Dizgi’yi özel, güvenilir bir kökene taşıyıp yapılandırmayı açıkça güncelleyin.

## English

Dizgi is a bilingual LaTeX editor with multi-file projects, dark and light themes, a vertical PDF preview, and optional AI. It produces **real PDFs on your device** using pdfLaTeX from TeX Live 2026.

### Requirements at a glance

| Use | Required | Not required |
|---|---|---|
| Windows 10/11 x64 | Dizgi `.exe` and Microsoft Edge WebView2 Runtime | TeX, Node.js, an AI account, or internet to compile |
| GitHub Pages / mobile | An up-to-date WebAssembly browser; internet to load the site and compiler assets | A LaTeX server, TeX/Node.js installation, a GitHub account for visitors, or an API key |
| In-browser Qwen | About **1.28 GB** or **430 MB** per load, depending on the model, and a current browser with WASM SIMD | GPU, API key, Azure account, or local AI server |
| Other AI providers (optional) | The chosen model service; your own Azure deployment and API key only for Microsoft Foundry | A Dizgi account; Node.js for direct connections |
| Build from source | Node.js 22+, npm, `curl`, `tar`; PowerShell, .NET Framework 4.x compiler, and WebView2 SDK for the Windows executable | A local TeX distribution or AI account |

### Open, compile, and read

1. Launch `Dizgi-1.4-Windows-x64.exe` or open the hosted site. Create a project or import a project ZIP.
2. Edit the main `.tex` file and connect sections with `\input{chapters/intro}`. Press **Compile** or **Ctrl+Enter**.
3. Scroll up and down in the PDF pane. **Ctrl+mouse wheel** (**⌘+wheel** on macOS) over the preview zooms the PDF, not the editor. On phones, switch between **Source** and **PDF preview**. Pinch the PDF or use `−` / `+`.

Projects stay in the current browser profile. Export a project ZIP for backups or to move between devices. The app comes with `tcolorbox`, `xcolor`, `titlesec`, `listings`, `siunitx`, `mathtools`, TikZ/PGFPlots, and [other packages](tools/texlive-extras.json). Use **Add package ZIP** in the compilation log for additional supported macros. External tools such as `minted` are not run.

### AI and privacy

The desktop editor and file tree stay usable while the **AI assistant** is open. On mobile, switching between **Source**, **PDF preview**, and **Assistant** does not cancel a request. Attach a file, editor selection, or line range in chat, and use the displayed reference to jump to those lines.

Choose **Translate LaTeX file**, confirm the `.tex` file or range and target language, then **Preview translation**. Requests such as “Translate all the Turkish text in main.tex to English” open this confirmation flow. Dizgi translates supported prose in sections without rewriting LaTeX commands, equations, labels, or citation keys. Review the preview before choosing **Apply translation**; changes to the source invalidate the preview. Select files included with `\input` separately.

Under **Qwen (in this browser)**, **Qwen3.5 2B** (4-bit, about 1.28 GB) is the default for writing and translation. It runs on the CPU. We recommend about **4 GB of free RAM** when loading it. Long passages can take minutes, depending on CPU speed. If memory or bandwidth is limited, choose **Qwen2.5 0.5B** (430 MB), a faster but less accurate alternative.

**Load model** downloads only the selected model from Hugging Face. Prompts and files stay in the browser. Dizgi does not persist model weights or answers. **Stop** interrupts work and unloads the model. Use **Turn off model** before switching models. **Clear model session** also clears the prompt and answer. Reloading an unloaded model downloads it again. AI is not needed to edit or compile.

Both models can get technical terms or LaTeX commands wrong. For long or technical text, consider a stronger model in Foundry Local, Ollama, LM Studio, or Microsoft Foundry. Attached project source is sent outside the browser only when you check the consent box for that request. Image generation needs an image-capable model. API keys stay in the open tab. If CORS prevents a direct API connection, the [user guide](site/GUIDE.html#ai) explains the optional Node.js 22+ loopback bridge; browser and organization network policies still apply.

### Deploy and build

- **Ready-to-deploy ZIP:** Extract the contents, including `.nojekyll`, into `docs/` on `main`. Select **Settings → Pages → Deploy from a branch → `main` / `docs`**. Do not upload the ZIP itself as the site.
- **Source archive:** Extract to the repository root, select **Settings → Pages → GitHub Actions**, and push to `main`. The included workflow builds and deploys a static site without secrets.
- For a local preview, run the commands below. To produce the Windows executable, run `.\desktop\build.ps1` in PowerShell after building the web app.
- **Deployment security:** `site/deployment.json` declares the allowed origin and exact project path. If the configuration is missing, invalid, or does not match the URL, Dizgi will not access persistent browser storage. The default GitHub Pages project URL uses the shared `github.io` origin, so it uses tab memory only; move Dizgi to a dedicated trusted origin and explicitly update the configuration before enabling persistent storage.

```shell
npm ci
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/dizgi/`. Do not launch the standalone HTML via `file:`.  
Tarayıcı kontrolleri / Browser checks: `npm run test:browser`, `npm run test:mobile`, `npm run test:ai`.  
Türkçe kılavuz: [KULLANIM.html](site/KULLANIM.html) · English guide: [GUIDE.html](site/GUIDE.html)

<a id="screenshots"></a>

## Ekran görüntüleri / Screenshots

**Açık tema / Light theme**

![Dizgi: file tree, LaTeX source editor, and PDF preview in the light theme](screenshots/desktop-light.png)

**Koyu tema / Dark theme**

![Dizgi: editor and PDF preview in the dark theme](screenshots/desktop-dark.png)

**Mobil PDF / Mobile PDF**

<img src="screenshots/mobile-preview.png" width="360" alt="Dizgi mobile PDF preview with the Source and PDF buttons">

## Lisans / License

Dizgi is independent of Overleaf. It is distributed under [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html). See [third-party notices](THIRD-PARTY.txt) for bundled components and model details.

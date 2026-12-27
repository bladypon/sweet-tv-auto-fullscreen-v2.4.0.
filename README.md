
# Wtyczka Google Chrome: Sweet.tv Auto-Fullscreen (Wersja 2.4.0)

Automatyzacja oglądania wybranego kanału na **sweet.tv**: wybór domyślnego kanału, automatyczne odświeżenie (usunięcie reklam), auto-odciszanie, pełny ekran oraz edycja czasów bezpośrednio z panelu wtyczki.

---

## ✨ Co nowego w wersji 2.4.0:
1. **Automatyczne wznowienie odtwarzania po wejściu na pełny ekran:**
   - Po przejściu w czysty pełny ekran (zarówno automatycznie, jak i ręcznie z popupu) wtyczka wykrywa zatrzymany strumień i wykonuje pojedynczy klik LPM na środku odtwarzacza (z awaryjnym `play()`), aby obraz od razu ruszył.
2. **Czysty pełny ekran BEZ listy kanałów:**
   - Odtwarzacz izoluje sam element `<video>` na `100vw x 100vh` i ukrywa boczną listę kanałów, pasek EPG, nagłówek oraz pozostałe nakładki Sweet.tv.
   - Ręczny przycisk **„Włącz/Wyłącz pełny ekran teraz”** w popupie również przełącza czysty pełny ekran bez listy kanałów.
   - Wyjście z pełnego ekranu: klawisz **ESC** lub fizyczny dwuklik myszą na obrazie.
3. **Zmiana domyślnego kanału w panelu rozwijanym wtyczki:**
   - Wbudowana lista gotowych kanałów:
- **TVN24 HD**: https://sweet.tv/pl-pl/tv/1191-tvn24-hd
- **TTV HD**: https://sweet.tv/pl-pl/tv/3966-ttv-hd
- **Polsat HD**: https://sweet.tv/pl-pl/tv/1554-polsat-hd
- **TVP 1 HD**: https://sweet.tv/pl-pl/tv/1502-tvp-1-hd
- **TV4 HD**: https://sweet.tv/pl-pl/tv/1555-tv4-hd
   - Możliwość ręcznego wpisania dowolnego adresu kanału z `sweet.tv`.
4. **Ustawienie kanału domyślnego po uruchomieniu:**
   - Opcja **„Otwieraj domyślny kanał po starcie Chrome”** otwiera wybrany kanał automatycznie w chwili uruchomienia przeglądarki.
   - Opcja **„Działaj tylko na domyślnym kanale”** pozwala ograniczyć automatyzację wyłącznie do wskazanego kanału (lub rozszerzyć na wszystkie kanały `/tv/`).
5. **Niezależna pamięć sesji, auto-odciszanie oraz regulacja czasów:**
   - Wszystkie ustawienia zapisują się w `chrome.storage.local` bez konieczności ręcznej edycji kodu.

---

## 🚀 Instrukcja instalacji / aktualizacji (30 sekund):

1. **Wypakuj pobrany plik ZIP** do folderu wtyczki (zastępując starsze pliki).
2. Otwórz Google Chrome i wpisz:
   ```
   chrome://extensions
   ```
3. Włącz **"Tryb programisty"** (*Developer mode*) w prawym górnym rogu.
4. Jeśli aktualizujesz starszą wersję, kliknij ikonę odświeżenia 🔄 na kafelku wtyczki (lub usuń ją i kliknij **"Załaduj rozpakowane"** / *Load unpacked* wskazując folder z `manifest.json`).
5. Kliknij ikonę wtyczki na pasku Chrome, wybierz domyślny kanał i zapisz!

## Screenshot

<img width="466" height="760" alt="210100" src="https://github.com/user-attachments/assets/8c1fbdc2-367e-420f-9658-168efd5c07db" />



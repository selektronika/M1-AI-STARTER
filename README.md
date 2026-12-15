# M1 AI STARTER — Pierwsza misja (PC)

Interaktywna, samodzielna strona edukacyjna pierwszej misji programu **M1 AI STARTER** — kursu dla osób, które chcą zacząć przygodę ze sztuczną inteligencją od zera (bez wcześniejszego doświadczenia z technologią komputerową).

## Co zawiera strona

- **Zadanie 0 — „Przygotuj komputer”**: 8 klikalnych kafelków wymagań (system, RAM, wirtualizacja, PowerShell, WSL 2, miejsce na dysku, konto administratora, menedżer haseł), każdy z wyskakującym oknem szczegółów i instrukcjami sprawdzenia,
- **10 misji** (Część A: podstawowa 1–6, Część B: opcjonalna 7–10) z krokami, komendami do skopiowania i linkami,
- **Słowniczek pojęć** — klikalne pigułki „?” przy trudnych terminach z definicjami,
- **Kompendium pojęć i narzędzi** — karty z logo (inline SVG), kategoriami, opisem „po co w kursie” i darmowym dostępem,
- **4 zasady bezpieczeństwa** (bez subskrypcji, klucze tylko w menedżerze haseł itd.),
- **Kartę kontaktową** (e-mail, Instagram, Facebook, formularz kontaktowy otwierający klienta poczty) i dane kontaktowe w stopce,
- zapis postępu w `localStorage` (checkboxy wymagań i misji, kulki postępu gotowości).

Strona jest w pełni statyczna — jeden plik `index.html` (HTML + CSS + JS, bez zewnętrznych zasobów oprócz fontów Google Fonts).

## Uruchomienie lokalnie

```bash
node server.mjs          # domyślnie http://127.0.0.1:3001
PORT=3002 node server.mjs
```

## Wersja na żywo

https://ai-starter.selektronika.pl/

## Źródło

Wewnętrzny workspace deweloperski: `/home/bux/wt/ai-layout` (branch `feat/ai-starter-intro-contact-2026-12-14`). Ten folder to publiczna kopia aktualnej wersji aplikacji.

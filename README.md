# M1 AI STARTER — Pierwsza misja (PC)

Interaktywna, samodzielna strona edukacyjna pierwszej misji programu **M1 AI STARTER** — kursu dla osób, które chcą zacząć przygodę ze sztuczną inteligencją od zera (bez wcześniejszego doświadczenia z technologią komputerową).

## ⚠️ ZASADA: jedno źródło prawdy

**Najnowsza wersja aplikacji kursu M1 AI STARTER istnieje WYŁĄCZNIE w tym folderze (`/home/bux/M1-AI-STARTER`).**

- Ten folder jest **jedynym miejscem**, w którym pracujemy nad aplikacją kursu. Każda zmiana powstaje tutaj i jest stąd wdrażana na serwer.
- **Nie kopiujemy plików kursu** do repo aplikacji panelu M1 (`M1-METACOGNITION-APP`) ani do żadnego worktree — panel M1 i kurs AI-STARTER to **dwie odrębne aplikacje**, które nie mogą się mieszać.
- Wersje starsze niż ta w tym folderze są archiwum (patrz `AI-STARTER-OLD-BACKUP/`), **nigdy źródłem do wdrożenia**.
- Przed wdrożeniem zawsze porównuj `md5sum index.html` z plikiem na serwerze — nie ufaj temu, co „powinno tam być".
- Serwer live: `https://ai-starter.selektronika.pl/` (plik `index.html`, port `3002` na `ECHOPYROSIS-LINUX-001`, katalog `~/ai-starter/pierwsza-misja-PC/`).

## Co zawiera strona

- **Zadanie 0 — „Przygotuj komputer”**: 8 klikalnych kafelków wymagań (system, RAM, wirtualizacja, PowerShell, WSL 2, miejsce na dysku, konto administratora, menedżer haseł), każdy z wyskakującym oknem szczegółów i instrukcjami sprawdzenia,
- **10 misji** (Część A: podstawowa 1–6, Część B: opcjonalna 7–10) z krokami, komendami do skopiowania i linkami,
- **Sekcję „Zanim zaczniesz”** — zasady bezpieczeństwa przed startem,
- **Modal nauki** (`#learn-modal`) z dodatkowymi wyjaśnieniami,
- **Słowniczek pojęć** — klikalne pigułki „?” przy trudnych terminach z definicjami,
- **Kompendium pojęć i narzędzi** — karty z logo (inline SVG), kategoriami, opisem „po co w kursie” i darmowym dostępem,
- **4 zasady bezpieczeństwa** (bez subskrypcji, klucze tylko w menedżerze haseł itd.),
- **Kartę kontaktową** (e-mail, Instagram, Facebook i działający formularz kontaktowy wysyłający wiadomość na serwer) i dane kontaktowe w stopce,
- **Licznik odwiedzin** w stopce strony głównej — liczbę zapisuje serwer w pliku `data/visits.json`, a strona pokazuje ją po załadowaniu,
- zapis postępu w `localStorage` (checkboxy wymagań i misji, kulki postępu gotowości).

Strona jest w pełni statyczna — jeden plik `index.html` (HTML + CSS + JS, bez zewnętrznych zasobów oprócz fontów Google Fonts).

## Podstrony kursu

Ten sam plik `index.html` jest serwowany pod pięcioma widokami, które klient przełącza po `location.pathname`:

| Ścieżka | Widok |
| --- | --- |
| `/` (strona główna) | pełna strona z licznikiem odwiedzin |
| `/slowownik` | słowniczek pojęć |
| `/kompendium` | kompendium narzędzi |
| `/providerzy` | providerzy AI |
| `/linki` | przydatne linki |
| `/dokumentacja` | poradnik czytania dokumentacji |

Serwer obsługuje też prefiksy `/zadanie-domowe-AI-1/<podstrona>` oraz `/AI-dla-poczatkujacych/pierwsza-misja-PC/<podstrona>`.

## Licznik odwiedzin

Odwiedziny zlicza serwer Node (`server.mjs`), a nie przeglądarka, więc liczba przeżywa restart i jest wspólna dla wszystkich odwiedzających.

| Endpoint | Działanie |
| --- | --- |
| `GET /api/visits` | zwraca aktualną liczbę, nie zmienia licznika |
| `POST /api/visits` | zwiększa liczbę o 1 i zwraca nową wartość |

- Licznik działa **tylko na stronie głównej** — podstrony mają własne widoki i nie odpytują API (endpoint odpowiada wyłącznie pod `/api/visits`).
- Jedna odwiedzina = jedna sesja karty przeglądarki (`sessionStorage`), więc odświeżenie strony nie nalicza drugiej wizyty.
- Dane zapisywane są w `data/visits.json` (zapis atomowy: plik tymczasowy + `rename`). Katalog `data/` jest ignorowany przez gita.
- Uszkodzony plik danych jest nadpisywany liczbą 0 zamiast wywracania serwera.
- Ścieżkę danych można nadpisać zmienną środowiskową `VISITS_FILE`.
- Zliczane są wyłącznie same wejścia na stronę — bez danych osobowych, bez identyfikacji odwiedzającego.

## Formularz kontaktowy — wysyłka e-maila

Formularz w modalu `#contact-form` wysyła wiadomości na własny serwer (`POST /api/contact`), a następnie serwer przekazuje je na skrzynkę e-mail. Strona nigdy nie ujawnia klucza API — komunikuje się tylko z własnym backendem.

| Endpoint | Działanie |
| --- | --- |
| `POST /api/contact` | przyjmuje JSON: `name`, `email`, `subject`, `message`, `company` |

Działanie endpointu:

1. waliduje dane (wymagane: imię, poprawny e-mail, temat, wiadomość; maks. 5000 znaków) — zwraca 400 z komunikatem po polsku,
2. odrzuca boty przez pole honeypot `company` — bot dostaje 200 OK, ale wiadomość nie jest zapisywana,
3. stosuje limit antyspamowy: 3 wiadomości z jednego IP na 10 minut (429 po przekroczeniu),
4. **zawsze zapisuje wiadomość** w `data/messages.jsonl` (zapis atomowy, odporny na uszkodzenie pliku),
5. jeśli skonfigurowano mailera — wysyła e-mail; przy błędzie wysyłki wiadomość i tak zostaje zapisana.

Wysyłka e-maila (domyślnie wyłączona — odpowiada wtedy `{"delivery":"stored"}`). Kolejność preferencji: **SMTP Brevo → API Resend → brak wysyłki**:

```bash
# Opcja 1 (aktualna na live): SMTP Brevo — hasło tylko w watchdog.sh, NIGDY w repo
BREVO_SMTP_USER=c91dfa001@smtp-brevo.com
BREVO_SMTP_PASS=...                  # klucz SMTP z panelu Brevo (15-znakowy, nie klucz API v3)
npm i nodemailer                     # wymagana zależność (host smtp-relay.brevo.com:587)

# Opcja 2 (alternatywa): API Resend
RESEND_API_KEY=re_...

# Wspólne dla obu opcji:
CONTACT_TO=info@selektronika.pl      # docelowa skrzynka (domyślnie info@selektronika.pl)
CONTACT_FROM=M1 AI STARTER <info@selektronika.pl>   # zweryfikowany nadawca (domyślnie ten sam)
```

Na live zmienne ustawione są w `/home/bux/ai-starter/watchdog.sh` (boxie `ECHOPYROSIS-LINUX-001`), a `nodemailer` zainstalowany jest w katalogu aplikacji. Odpowiedź `{"ok":true,"delivery":"sent"}` oznacza, że Brevo przyjął wiadomość; `stored` — wiadomość zapisana, ale wysyłka niedostępna.

Formularz nie otwiera już programu pocztowego użytkownika — wysyła przez `fetch('/api/contact')` i pokazuje status w modalu (sukces, błąd, w trakcie wysyłania).

## Uruchomienie lokalnie

```bash
node server.mjs          # domyślnie http://127.0.0.1:3001
PORT=3002 node server.mjs
```

## Testy

```bash
npm test                 # node --test tests/*.test.mjs
```

Testy obejmują licznik po stronie serwera (zapis, odporność na uszkodzone dane, zapis atomowy), endpointy HTTP, obsługę podstron oraz kod klienta odpowiedzialny za pobieranie i wyświetlanie liczby (w tym ograniczenie do strony głównej).

Testy formularza kontaktowego obejmują magazyn wiadomości (`contact-store.mjs`), endpoint `POST /api/contact` (walidacja, honeypot, limit antyspamowy, wiadomość o błędu mailera, 413/405) oraz kod klienta wysyłający dane z formularza przez `fetch`.

## Wersja na żywo

https://ai-starter.selektronika.pl/

## Wdrożenie na serwer live

Deploy na `ECHOPYROSIS-LINUX-001` (SSH po tailnecie nie działa — użyj `hivra-computers push`):

```bash
hivra-computers push ECHOPYROSIS-LINUX-001 \
  /home/bux/M1-AI-STARTER/index.html \
  /home/bux/ai-starter/pierwsza-misja-PC/index.html
hivra-computers push ECHOPYROSIS-LINUX-001 \
  /home/bux/M1-AI-STARTER/server.mjs \
  /home/bux/ai-starter/pierwsza-misja-PC/server.mjs
hivra-computers push ECHOPYROSIS-LINUX-001 \
  /home/bux/M1-AI-STARTER/visit-counter.mjs \
  /home/bux/ai-starter/pierwsza-misja-PC/visit-counter.mjs
hivra-computers push ECHOPYROSIS-LINUX-001 \
  /home/bux/M1-AI-STARTER/contact-store.mjs \
  /home/bux/ai-starter/pierwsza-misja-PC/contact-store.mjs
```

> Po wdrożeniu powyższych plików formularz kontaktowy na live od razu przyjmuje wiadomości. Faktyczna wysyłka e-mail wymaga jeszcze: `npm install nodemailer` w katalogu aplikacji na boxie, zmiennych `BREVO_SMTP_USER`/`BREVO_SMTP_PASS` w `watchdog.sh` oraz restartu watchdoga i serwera. Serwer startuje też bez `nodemailer` (import jest leniwy) — wiadomości wtedy lądują tylko w pliku (`delivery: stored`).

Potem restart procesu na porcie 3002 (watchdog podniesie go w ~30 s):

```bash
hivra-computers run ECHOPYROSIS-LINUX-001 \
  'PID=$(ss -ltnp | grep ":3002" | grep -oP "pid=\K[0-9]+" | head -1); kill $PID'
```

**Obowiązkowa weryfikacja po wdrożeniu** (md5 musi się zgadzać z lokalnym plikiem):

```bash
curl -s https://ai-starter.selektronika.pl/ | md5sum
md5sum /home/bux/M1-AI-STARTER/index.html
```

Limit `hivra-computers push` to ~400 KB na pojedynczy plik (550 KB → HTTP 413).

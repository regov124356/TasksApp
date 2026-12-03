# TasksApp (Taski)

Wspólna lista tasków dla małej grupy: dodajesz task, ustawiasz zakres dni, przypisujesz osobę, dodajesz dowolną liczbę zdjęć. Osoba przypisana odhacza task jako zrobiony.

- Web (iPhone, Safari): https://regov124356.github.io/TasksApp/
- Android: APK z releasu `apk` (`taski.apk`)

## Funkcje

- Logowanie Google, dostęp tylko dla e-maili z listy członków (Ustawienia)
- Task: nazwa, opis, dni od-do, osoba wykonująca, zdjęcia (kompresowane do ~1280 px, trzymane w Firestore)
- Zakładki: Moje, Wszystkie, Zrobione; statusy: Do zrobienia, Zaplanowane, Po terminie
- Odhaczanie: osoba przypisana albo autor
- Przypomnienia (Android): co godzinę 12:00-20:00 powiadomienie z listą niezrobionych tasków przypisanych do Ciebie, których zakres obejmuje dzisiejszy dzień. Działa w tle, bez otwierania aplikacji
- Aktualizacje: sprawdzanie `version.txt` przy otwarciu, po powrocie do apki i po "Odśwież"; raz dziennie (12:00) powiadomienie w tle z linkiem do nowego APK

## Konfiguracja Firebase (jednorazowo)

1. https://console.firebase.google.com: Dodaj projekt (plan Spark, bez karty).
2. Authentication: Rozpocznij, Metoda logowania: Google, włącz.
3. Authentication, Ustawienia, Autoryzowane domeny: dodaj `regov124356.github.io`.
4. Firestore Database: Utwórz bazę (np. `eur3`), tryb produkcyjny. W zakładce Reguły wklej zawartość `firestore.rules` i opublikuj.
5. Ustawienia projektu, Twoje aplikacje:
   - Aplikacja Web: zarejestruj, skopiuj `apiKey`, `authDomain`, `projectId`, `appId` do `src/firebase-config.js`.
   - Aplikacja Android: nazwa pakietu `pl.necek.taski`, odcisk SHA-1:
     `09:B3:D0:EF:3E:9D:3F:A7:99:C3:CB:90:DE:30:0B:BA:E4:B3:EF:EC`
     Pobierz `google-services.json` (dopiero po włączeniu logowania Google i dodaniu SHA-1) i wrzuć do `android/app/`.
6. GitHub, Settings, Pages, Source: **GitHub Actions**. Repo musi być publiczne (Pages, link do APK i sprawdzanie wersji działają bez logowania).

Pierwsza osoba, która się zaloguje, zostaje automatycznie członkiem. Kolejne osoby dodajesz w Ustawieniach apki (e-mail konta Google).

## Wydanie nowej wersji

Zwiększ liczbę w `version.txt` i wypchnij na `main`. Workflow zbuduje web (GitHub Pages) i APK (release `apk`).

## Lokalnie

```
npm install
npm run dev
npm run android
```

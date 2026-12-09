# Taski

Wspólna lista tasków dla małej grupy: dodajesz task, ustawiasz zakres dni, przypisujesz jedną, kilka albo wszystkie osoby, dodajesz dowolną liczbę zdjęć. Wystarczy, że jedna osoba odhaczy task.

- Web (iPhone, Safari): https://regov124356.github.io/TasksApp/
- Android: najnowsze APK w [Releases](https://github.com/regov124356/TasksApp/releases/latest)

## Funkcje

- Logowanie Google, dostęp tylko dla e-maili z listy osób w grupie (Ustawienia)
- Task: nazwa, opis, dni od-do, osoby albo „Ktokolwiek”, zdjęcia (kompresowane do ~1280 px, trzymane w Firestore)
- Zakładki: Moje, Wszystkie (filtr po osobie), Zlecone, Historia, Ustawienia
- „Nie dam rady”: przełożenie terminu z powodem albo oddanie tasku innym
- Powiadomienia push: nowy task (do przypisanych, przy „Ktokolwiek” do wszystkich, nigdy do autora), Twój zlecony task zrobiony, przełożenie albo oddanie, przypisanie do tasku. Android od razu, iPhone po dodaniu do ekranu początkowego i włączeniu w Ustawieniach
- Przypomnienie (Android): raz dziennie o 12:00 lista niezrobionych tasków na dziś dla Ciebie albo „Ktokolwiek”, w tle
- Aktualizacje (Android): okno „Nowa wersja” z listą zmian, pobieranie APK w apce z paskiem postępu, od razu instalator
- iPhone: podpowiedź, jak dodać Taski do ekranu początkowego

## Wydanie nowej wersji

1. Zmień numer w `version.txt` (postać `1.2.3`).
2. Dopisz sekcję `## 1.2.3` z listą zmian na górze `CHANGELOG.md`.
3. Wypchnij na `main`.

Workflow buduje web (GitHub Pages) przy każdym pushu. Gdy wydania `v1.2.3` jeszcze nie ma, buduje podpisane APK i publikuje wydanie „Taski 1.2.3” z plikiem `Taski-1.2.3.apk` i listą zmian z `CHANGELOG.md`. Apka sprawdza najnowsze wydanie przez API GitHuba.

Podpis APK: sekrety `KEYSTORE_B64` (plik PKCS12 w base64, alias `release`) i `KEYSTORE_PASSWORD` w Settings, Secrets and variables, Actions.

## Konfiguracja Firebase

- Authentication: logowanie Google, autoryzowana domena `regov124356.github.io`
- Firestore: reguły z `firestore.rules`
- Aplikacja Web: dane w `src/firebase-config.js`
- Aplikacja Android: pakiet `app.taski`, odcisk SHA-1 klucza wydań, plik `android/app/google-services.json`
- Plan Blaze (wymagany przez Cloud Functions, w tej skali w darmowym limicie)
- Cloud Messaging: w Ustawieniach projektu, Cloud Messaging, Web Push certificates wygeneruj klucz i wpisz go jako `vapidKey` w `src/firebase-config.js`

Funkcja wysyłająca powiadomienia (`functions/`) i reguły Firestore wdrażasz z komputera:

```
npx firebase-tools@15 login
npm run deploy:firebase
```

Skrypt sam dobiera region funkcji do lokalizacji bazy Firestore. Wdrożenie powtarzasz tylko po zmianach w `functions/` albo `firestore.rules`.

Pierwsza osoba, która się zaloguje, zostaje członkiem grupy. Kolejne osoby dodajesz w Ustawieniach apki (e-mail konta Google).

## Lokalnie

```
npm install
npm run dev
npm run android
```

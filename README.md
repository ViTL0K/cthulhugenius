# Поклик Ктулху · Cloudflare

Оригінальний інтерфейс порталу перенесено із ZIP: листи дослідників, дошка, матеріали, нотатки, чати, кидки, музика, правила та теми.

- Сайт: https://cthulhugenius.technobio-portalworkersdev.workers.dev/migration/
- `google-auth.mjs` — Google OAuth і сесії акаунтів.
- `rooms.mjs` — чинні кімнати, учасники та старі чати/карти.
- `migration-store.mjs` — API перенесеного інтерфейсу з перевіркою доступу.
- `public/migration/index.html` — оригінальний інтерфейс.
- `public/migration-client.js` — адаптер Google/D1 замість Supabase.

## Дані та розгортання

Прив’язка D1, ідентифікатор бази, секрети Google та URI перенаправлення збережені. API створює лише нові таблиці `migration_records` і `migration_file_chunks` через CREATE TABLE IF NOT EXISTS. Повторно виконувати `schema.sql` не потрібно. Наявні акаунти, ролі, кімнати, учасники, повідомлення і карти читаються з поточної бази. Старі повідомлення доступні в чаті, стара карта стає карткою дошки до першого редагування.

Листи, матеріали, нотатки, правила і дошка зберігаються в D1. Файли до 25 МБ зберігаються частинами; один матеріал/стан дошки обмежено 1,9 МБ. Синхронізація через опитування кожні 3,5 секунди. Обмеження доступу застосовуються на сервері; приховані матеріали і приватні кидки не надсилаються стороннім гравцям.

ZIP не містив даних сесій, матеріалів та акаунтів старого Supabase. Ці дані не імпортуються автоматично; дані чинної D1 залишаються на місці. Локальні чернетки попереднього тестового інтерфейсу лишаються в браузері.

Cloudflare Builds: deploy command `npx wrangler deploy`; наявні налаштування не змінюються.

## Перевірка

Node.js 24+: `npm test`. Перевіряє Google cookie, права, приватні дані, листи, чат, кидки і сумісність з D1.
`npm run dev -- --port 4173` запускає ізольований локальний сервер із тестовим адміністратором та базою в пам’яті; він не входить у Worker і не підключається до справжньої D1.

## Кабінет адміністратора (оновлення 95)

`/migration/admin/` — окрема сторінка для керування всіма кімнатами, листами, ролями, запитами ведучих, цитатами, правилами та зверненнями. Адміністратор визначається за відбитком підтвердженої Google-пошти в `site-account.mjs`; призначити іншого адміністратора через клієнтський API неможливо. Права надаються також для вже відкритої сесії після оновлення сторінки. Адміністратор переходить із кабінету до повного ігрового столу, де доступні оригінальні інструменти ведучого. Призначення адміністратора не змінює власників наявних пригод.

Нові кімнати мають короткі коди `CTH-A8DA`; старі коди з 20 символів продовжують працювати. Приєднання обмежене десятьма спробами за хвилину для одного акаунта. Облікові записи, активні сесії, існуючі кімнати та матеріали не очищаються. Вхід залишається через Google; відновлено вибір теми на екрані входу та розміри тексту оригінального інтерфейсу. Повідомлення про помилки зберігаються в D1 та доступні в кабінеті адміністратора.

## Структуровані матеріали (оновлення 97)

Центральну дошку замінено на бібліотеку вертикальних карток. Категорії можуть містити інші категорії та кінцеві картки з описом, зображенням і файлом із бібліотеки пригоди. Редактор підтримує кадрування обкладинки, масштабування, перетягування, базове форматування опису та доступ «приховано / всім / обраним». Переставлення й видалення доступні ведучому через налаштування поточної вкладки.

Дані зберігаються в D1: `room_material_cards` та `room_material_versions`. Права перевіряються на сервері для всього ланцюжка батьківських категорій, зокрема під час доступу до прикріплених файлів. Зміни синхронізуються під час відкритої кімнати приблизно кожні 3,5 секунди. Перевірка версій не дозволяє непомітно перезаписати новішу редакцію картки. Пагінація відображає по 48 карток; вкладеність — до 12 рівнів. Вбудовані зображення обробляються браузером до збереження.

На порожній бібліотеці є кнопка перенесення старих матеріалів. Вона створює приховану вкладку «Матеріали до оновлення» і копіює попередні матеріали та карти, включно з PDF. Початкові записи залишаються в базі. Для відкриття скопійованих матеріалів гравцям потрібно налаштувати доступ до цієї вкладки та потрібних дочірніх карток.


## Матеріали, екскурсія та вигляд (оновлення 99)

Категорії — власні текстові мітки матеріалів із фільтром у поточній вкладці. Сервер повертає гравцю тільки категорії відкритих для нього матеріалів. Порядок у режимі ⚙ змінюється перетягуванням; клавіатурна альтернатива — Alt + стрілки вліво/вправо. Номери показують видиму послідовність.

Вміст складається з впорядкованих блоків тексту й фото з розміром small/medium/large. Старі body/image читаються як блоки без потреби міграції. Додаткові таблиці `room_material_meta` і `room_material_blocks` створюються через CREATE TABLE IF NOT EXISTS; чинні таблиці й дані не очищаються. Захист ревізій охоплює вміст, категорію та зміну порядку. Один матеріал підтримує до 200 блоків і до 16 млн символів JSON; кожне фото перед збереженням зменшується. Для великих пригод варто розділяти матеріали на дочірні картки.

Останній валідний стан матеріалів зберігається в пам’яті та sessionStorage окремо для акаунта, кімнати, ролі й навігації (відновлення до 5 хвилин). Помилки мережі не очищають перегляд. Підтверджене відкликання доступу або відсутність членства очищає відповідний перегляд і кеш. Під час повної відсутності мережі раніше відкритий вміст лишається доступним до наступної успішної перевірки прав.

Екскурсія має п’ять кроків для кожної ролі й прапорець localStorage на акаунт/роль; кнопка ? повторює її. Шість кольорових карток заповнюють усі три кольори 60/30/10 та обидва прев’ю без збереження до натискання «Застосувати». Чати після входу/перезавантаження переходять до останніх повідомлень, зокрема після завантаження шрифтів.

## Вигляд та аудіо (оновлення 100)

Попередній перегляд містить мініатюрну кімнату: шапку, учасників, матеріал, інструменти та чат. Кольори, текстури й власні палітри застосовуються до її поверхонь одразу; збереження відбувається після «Застосувати». Залишено шість базових текстур і додано чотири атмосферні теми. SVG-маски щупалець, рун і хвиль забарвлюються поточним акцентом. Повільне освітлення зберігає перемикач у localStorage й поважає prefers-reduced-motion.

Таймлайн показує поточний час і тривалість; ведучий надсилає одну команду після завершення переміщення повзунка. Пауза зберігається під час seek. YouTube отримує позицію, індекс плейлиста та стан відтворення; Spotify iFrame API використовується для подкастів. Перемотування музичних треків Spotify залишається у вбудованому плеєрі через обмеження його API. Перший запуск аудіо в окремих браузерах може вимагати натискання користувача.

Поточний стан кімнатного аудіо зберігається окремим записом room_audio в наявній D1 migration_records. Тимчасові broadcasts можна очистити без втрати позиції: стан отримує учасник під час наступного опитування після входу або перепідключення. Сервер перевіряє роль ведучого, кімнату й параметри треку та ставить власний час команди. Google-авторизацію та чинні матеріали, повідомлення й листи не змінено.

## Виправлення порталу 102

Прозорі текстові поля листа та чорний текст, обробка автозаповнення, відновлена третя сторінка з оригінального PDF, відступи блоку коду кімнати та переклади вигляду через locale.js. Додані Neucha, Balsamiq Sans, Didact Gothic, Jura і Bellota з ліцензіями OFL; надані піднабори доповнені повними версіями. Bellota використовує системний шрифт для відсутніх українських літер.

Перевірка: 42 автоматизовані тести. Візуальну перевірку автозаповнення потрібно провести в браузері користувача. Повну ізоляцію листа від тем, окремий вигляд адмінкабінету й оформлення на рівні акаунтів відкладено.

## Матеріали гри · версія 104

«Картка з підкартками» має обкладинку з кадруванням, назву, категорію, вступ і власний доступ. Кнопка «+ Створити дод. матеріал» спочатку зберігає батьківську картку, потім відкриває окремий редактор кінцевої підкартки з прив’язкою parent_id. Після закриття редактора список підкарток оновлюється; з нього доступні редагування, видалення і зміна доступу. «Кінцева картка з матеріалом» має конструктор послідовних текстових і фото-блоків без створення дочірніх матеріалів.

Гравці бачать лише дозволені сервером картки. Усередині локації вступ розміщений по центру над сіткою доступних підкарток; прихована батьківська картка закриває всі дочірні. Для порожнього списку додано повідомлення про очікування зачіпок. Зміни використовують наявну схему даних — додаткова SQL-міграція не потрібна.

Старі блоки батьківських карток збережені й доступні в розділі «Матеріали попереднього формату». Кнопка перенесення відкриває їх як чернетку кінцевої підкартки. Попередній вміст забирається з батьківської картки тільки після успішного збереження підкартки; помилка мережі або конфлікт версій зберігає оригінал.

## Зображення та розташування матеріалів · версія 106

До типів матеріалу додано «Картинка з назвою»: одне зображення, назва, категорія й доступ, без текстових блоків та підкарток. Тип доступний також усередині батьківських карток. У перегляді відкривається повне зображення, а кадрування використовується для мініатюри. Службова таблиця типів створюється автоматично без перебудови наявних матеріалів.

Для фото у звичайній кінцевій картці можна вибрати «Фото справа, текст зліва» або «Фото зліва, текст справа». Фото й сусідні текстові блоки відображаються поруч; на вузькій картці чи телефоні — послідовно в одному стовпці. Попередні матеріали за замовчуванням мають фото справа; вибір зберігається окремо для кожного фото.

## Назви розділів і перегляд зображень · версія 107

У конструкторі кінцевої картки додано «+ Додати назву». Це окремий блок, який можна перемістити або прибрати. Назва відображається по центру на всю ширину та розділяє сусідні текстові/фото-розділи.

Натискання на зображення або Enter/пробіл відкриває перегляд на весь екран вікна. Доступні кнопки −/+, повзунок масштабу, колесо миші, перетягування, вписування у вікно, масштаб 100% та вихід через × або Escape. За підтримки браузера є також кнопка його повноекранного режиму. Масштабування не змінює оригінал. При втраті доступу до відкритого матеріалу перегляд закривається.

## Матеріали та інструменти кімнати (оновлення 108)

Додано тип «Назва і текст» без обов’язкових зображень. Поле «Текст на обкладинці» створює обкладинку без завантаження файлу або накладає напис на фото; напис зберігається для повторного редагування. Повернення з картки веде до списку її батьківської вкладки. Текст обтікає зображення з вибраного боку; на вузьких екранах блоки розташовуються послідовно.

Гравці можуть додавати музику й керувати спільним відтворенням. Кнопка «Карта» у верхній панелі відкриває спільне зображення з масштабуванням; ведучий завантажує його в налаштуваннях кімнати. Там само доступний аватар ведучого з кадруванням. Дані карти й аватара обмежені учасниками відповідної кімнати. Розширено динамічний переклад інтерфейсу українською, англійською й російською без перекладу авторських матеріалів та повідомлень.

Нові службові таблиці створюються автоматично, ручне виконання schema.sql не потрібне. Функцію банів, яка входила до цього оновлення, повністю вилучено в оновленні 113.

## Карта в центральній області (оновлення 109)

Кнопка «Карта» перенесена із заголовка кімнати в панель «Матеріали гри» та доступна обом ролям. Спільна карта відкривається поверх центральної області без блокування інструментів і чатів. Зберігаються масштабування, переміщення та вписування зображення; закриття кнопкою × або Escape повертає до попередніх матеріалів. Вихід із кімнати закриває перегляд.

## Редагування карти (оновлення 110)

У перегляді спільної карти ведучий має кнопку «Редагувати карту»: назва, заміна зображення або видалення. Після збереження перегляд показує оновлену карту; після видалення повертається до матеріалів. Гравцям редагування недоступне.

## Ресурси листа дослідника (оновлення 111)

Початковий глузд автоматично заповнюється від ВОЛ, базове «Ухиляння» — від округленої вниз половини СПР, із важким/екстремальним значеннями та копією в бойовому розділі. Автоматичні початкові значення слідують характеристиці до ручного редагування. Наявні збережені значення не перезаписуються. Порожні поточні глузд, здоров’я й магія ініціалізуються відповідними початковими значеннями; вже заповнені, включно з нулем, зберігаються.

Максимуми здоров’я та магії допускають ручне перевизначення, яке зберігається разом із листом. Очищення максимуму повертає формулу: floor((СТА + РОЗ) / 10) та floor(ВОЛ / 5). Поточні очки редагуються незалежно.

## Ручні ресурси й порожні навички (оновлення 112)

Виправлено регресію 111: важкі й екстремальні значення навичок обчислюються лише за явно заповненим основним значенням. Порожні рядки більше не заповнюються базовими половинками, п’ятими чи нулями; після очищення навички її похідні поля теж очищаються. Базове «Ухиляння» з попереднього запиту залишається половиною СПР.

Початковий глузд напряму дорівнює ВОЛ, включно з листами, що містили старе початкове значення. Поточний глузд автоматично ініціалізується, але після ручної зміни зберігає своє значення.

Максимальні й поточні здоров’я та магія тепер повністю ручні: автозаповнення та формули прибрані. Введені значення, нулі й порожні поля зберігаються без повторного заповнення. Попередній опис автоматичних максимумів у розділі 111 більше не застосовується.


## Вхід і вилучення банів (оновлення 113)

Вхід використовує простий UPSERT через run() і окреме читання ідентифікатора замість корельованого підзапиту з RETURNING. Таблиця додаткових профілів більше не створюється під час входу. Повторний вхід зберігає чинний ідентифікатор, ім’я користувача, ролі та зв’язки з кімнатами; перевірка Google і безпека сесій залишаються чинними. Діагностика окремо позначає запис акаунта, читання акаунта і створення сесії.

Бани повністю вилучені: немає API блокування, кнопок у кабінеті чи перевірок доступу за старими банами. Старі записи банів, якщо вони існують у базі, більше не читаються й не впливають на вхід. Акаунти та ігрові дані не видаляються. Раніше завершені сесії відновлюються звичайним повторним входом через Google.

## Звернення й вигляд кабінету (оновлення 114)

Звернення адміністратора розділені на «Нові», «Вирішується», «Зроблені» й «Архів» зі лічильниками. Архівування та повернення з архіву доступні лише адміністратору; текст, автор і поточний статус зберігаються. Нові звернення не включають архівні у лічильник меню. Використовуються чинні записи feedback, ручна міграція бази не потрібна.

Центральна область кабінету розширена до макета 1880 px, секції мають заокруглення, а кнопки й вкладки звернень адаптуються до телефона. Кнопка з аватаркою та назвою пригоди зберігає прозорий фон, зокрема у власних палітрах. Бани залишаються вилученими.

## Нотатки, навігація та наступна гра (оновлення 115)

Кнопка «+ Додати нотатку» розташована у закріпленій верхній панелі вікна нотаток. Записи згорнуті до назви, категорії залишаються доступними у фільтрі; відкриття показує текст, вкладення та керування. Оновлення списку зберігає розгорнуті записи. Баг-репорти використовують уже додані вкладки «Нові», «Вирішується», «Зроблено», «Архів» із серверним збереженням статусів і архівування.

Кнопки навігації в центральній області та адмінці збільшені й заокруглені. Прозорий блок аватарки/назви гри збережений. Логотип кабінету веде на /migration/?workspace=1&home=1: адміністратор потрапляє в лобі, без автоматичного повернення в кабінет чи останню кімнату.

У шапці кімнати є віджет «Наступна гра». Ведучий натискає на нього, задає локальні дату й час або скидає призначення. Сервер зберігає абсолютний час UTC та часовий пояс у migration_records із логічною назвою room_schedule. Учасники своєї кімнати можуть читати розклад; змінює лише ведучий кімнати. Після початку гри показується «Гра сьогодні!», наступного календарного дня в часовому поясі кімнати стара дата приховується. Синхронізація — через опитування, ручна міграція SQL не потрібна.

Чинне сховище — Cloudflare D1, а public/migration-client.js реалізує сумісний із Supabase клієнт. Для пакетного наповнення потрібно використовувати чинний API або D1 SQL: приватні нотатки зберігаються як private_notes у migration_records (game_id, user_id, title, body; body підтримує префікс [[cth-private-note-v1]] і JSON із text/category/attachment), центральні матеріали — у room_material_cards і допоміжних таблицях. Тип «Назва і текст» не потребує фото. PostgreSQL/Supabase SQL не можна виконувати в D1 без адаптації.

## Відповідність полів передісторії (оновлення 121)

Публічний перегляд персонажа читає «Важливі люди» з поля 277 (рядок під відповідним заголовком на другій сторінці бланку), а «Важливі місця» — з поля 279. Виправлено як серверне читання збережених листів для офлайн-власника, так і клієнтську проєкцію для обміну передісторією. Збережені тексти й розташування полів не змінюються, міграція даних не потрібна.

## Повторний вхід без запису існуючого акаунта (оновлення 122)

OAuth спочатку шукає наявний акаунт за підтвердженим Google subject. При збігу пошти запис акаунта не виконується взагалі: створюється лише нова сесія. Новий акаунт створюється простим INSERT без ON CONFLICT чи RETURNING; після конкурентного створення допускається повторний пошук тільки за тим самим Google subject, ніколи за поштою. Зміна підтвердженої пошти існуючого Google ID обробляється окремим UPDATE, зі збереженням ідентифікатора та імені.

Цей шлях не потребує унікального індексу google_subject для ON CONFLICT у старих схемах. Неоднозначність кількох акаунтів для одного subject забороняє створення сесії. Відповідь при помилці містить безпечний код класу причини та точний етап, без SQL, токенів або даних користувача. Схема бази й акаунти не видаляються та не мігрують автоматично.

## Денний ліміт D1 і зменшення читань (оновлення 123)

Діагностика живого /api/migration/entry підтвердила DATABASE_DAILY_READ_LIMIT із часом скидання 2026-12-07T00:00:00.000Z. Це ліміт Cloudflare D1 на акаунт; зміна SQL входу не скидає його. Дані не очищаються. /api/site-health перевіряє читання одного рядка без повернення полів акаунта, розрізняє ліміти/недоступність/помилки прив’язки. Google-вхід при денному ліміті повертає користувача на сторінку порталу з читабельним повідомленням і часом скидання замість технічного JSON.

Запити з явним game_id читають записи своєї кімнати через індекс. Синхронізація незмінюваних журналів game_events, room_messages і dice_rolls використовує курсори: стартовий зріз до 200 записів, потім лише нові записи з наступної позиції; історія в базі не видаляється. Додано індекс (table_name,game_id,seq). Розмежування доступу до приватних повідомлень збережене навіть під час пропуску невидимих записів. Тимчасові broadcasts/presence очищаються не частіше разу за хвилину на кімнату, замість глобального DELETE на кожному опитуванні. Клієнт припиняє повторні bridge-запити до часу скидання після отримання коду денного ліміту. Це зменшує навантаження, але не обходить уже вичерпану квоту провайдера.

### Room feedback and percentile house rule (126)

Target-based percentile checks (character sheet and quick checks) use a weighted house rule: regular 55%, hard 15%, extreme 4%, critical 0.5%, failure 25%, fumble 0.5%. Unavailable outcome ranges are excluded and the remaining weights normalized. Within the chosen range, 10% of samples receive a hidden reduction of 5 and 10% a reduction of 10, clamped to that range. Only the final number is displayed/saved. This is deliberately not a uniform 1D100 roll. Untargeted dice, including damage dice, keep the existing uniform crypto sampler; saved history is unchanged.

Private chat read markers are scoped to user and room in local storage. Folder child counts are keeper-only. New-material notices include only cards readable through every ancestor. Audio additions/deletion tombstones persist per room/track, independently of expiring broadcasts, so returning members reconcile missed playlist changes.

### Separate game-table layout (127)

The main portal now has an “Ігровий стіл” entry; the room header switches between the classic room and the VTT. The administrator's existing game-table link opens `/migration/?workspace=1&tabletop=1`. The choice is stored per user. Existing chat/composer, roster and dice elements are moved into the new layout and restored when leaving it, preserving draft values and attached listeners. The audio toolbox and its iframe hosts stay mounted in their original DOM location; compact players proxy the existing controls. The new stylesheet scopes layout overrides to the VTT and uses existing theme variables.

The original room map is the default scene. Keepers can add, rename, replace, activate and delete up to 30 additional scenes. Active scene metadata/images and token positions are persisted in `tabletop_rooms`, `tabletop_scenes`, and `tabletop_tokens`, created on first use. Keepers control scene activation and every participant token; players control their own token. Scene and token revisions reject stale writes. Token coordinates are normalized against the map, independent of local zoom/pan. Keyboard arrows also move focused owned tokens. Pings are temporary room broadcasts with server-stamped sender identity. Full-screen, grid, wheel zoom and pointer panning are local view controls.

The right roster exposes only participant/character names and HP/max HP/SAN summaries, not private sheet text. Player snapshots include only the active scene, while keepers can select all scene titles. Unchanged map images are omitted from subsequent responses; the VTT polls only while active and visible. Existing room audio/chat synchronization remains in charge of those features. Removing a room or participant cascades to its VTT records.

### VTT interface cleanup (128)

The VTT now shows a single dice panel in the right column, followed by a compact roll-only history. It reuses the original dice controls and authorized public/private roll renderers; ordinary chat messages are excluded. The VTT no longer displays public/private chat panes, the lower quick-dice dock, participant statistics or the duplicated center room code. Classic-room chat nodes remain parked while the VTT is active so existing synchronization and history are preserved. Materials open in the existing library dialog; the map/locations rail item is an inactive placeholder.

The rail has one explicit open state. Repeat toggle, section selection, outside click and Escape close it; pointer hover cannot override that close until the pointer leaves. The canvas toolbar retains scenes, full screen and token placement/removal. Canvas panning and zoom use dragging and the wheel; grid/ping and zoom/navigation buttons were removed. Top roster portraits are larger. Character sheets and room-settings forms are unchanged.

### Shared evidence board, single audio player and prepared sheets (129)

Scenes now support shared evidence cards and text notes. A Keeper can create a blank board with “+ Дошка доказів”; every room participant can add evidence, move/resize cards and connect two cards with a removable thread. Wheel zoom, panning and full screen apply to the whole board. Edits/deletion of card content are limited to its author or the Keeper; positions and connections are collaborative. Coordinates are normalized and revision checks reject stale edits. Evidence is restricted to the active scene and room members. Images are resized in the browser and fetched separately from polled metadata; a scene supports up to 40 items, each image up to 550 KB and note up to 12,000 characters. `evidence_objects` and `evidence_links` are created automatically; scene/room removal cleans up their objects and threads.

The VTT has one current-track mini player in the right corner, with a server-recorded starter, progress, seeking, pause and volume. The note icon opens the original mixer as a left drawer. The old header/footer players are removed; media iframe hosts remain mounted to preserve playback.

The left sheet manager contains only prepared sheets, collapsed to scenario/character names. Creation, assignment and editing remain available. A visibility switch preserves assignment while disabling player reads/edits, including profile summaries and live subscriptions. New prepared sheets start hidden; legacy sheets preserve existing visibility. Personal sheets remain accessible from player portraits.

The retired Keeper reference card is no longer returned by the rules API, including previously saved overrides. A blank editable “Створення свого героя” card replaces it. Existing stored rules and sheets are retained. New labels support Ukrainian, Russian and English.

### Compact room controls and bottom audio mixer (130)

The room code is now in the top-right controls. The VTT rail contains only its toggle, the inactive map placeholder, sheets, all materials and room settings. Repeat click, outside click, selection and Escape close the menu. The old tools drawer, its opener and the portal tour files/startup hook are removed. Audio engine hosts remain mounted offscreen for playback continuity; their form and playlist appear in a two-column upward popup from the single bottom audio bar. The bar shows track, starter, progress, volume and pause, with the browser audio retry button available when required. Playlist play/remove actions reuse existing room synchronization.

Roll history has a capped compact height, sorts oldest to newest and scrolls to the latest added result. Prepared sheet summaries include scenario, hero and assigned player, with access/edit/delete controls inside collapsed details. Evidence cards, notes, scaling and removable connections introduced in 129 are retained and regression-tested.

### Room ergonomics polish (131)

Scene administration is grouped in a collapsed native details control, preserving Keeper permissions, confirmation prompts and all scene actions. The empty audio bar has an explicit no-track state, hides inactive progress controls and disables play until a track is selected. Track titles have full-name tooltips; track form inputs now have persistent labels. Prepared sheet refreshes retain expanded cards, avoiding collapse after assignment changes. The desktop dice column is narrower, short screens can scroll their controls, small screens retain their stacked layout, and keyboard focus/accordion indicators are clearer. Existing palette, fonts, content and game rules are unchanged. Obsolete drawer/header-audio selectors were removed.

### Roll identity, extended canvas and pinned handouts (132)

Private rolls retain their server ID in immediate responses, reloads and realtime events; echoes update one row instead of appending a duplicate. Distinct rolls with identical values remain separate. Scene-dice actions wait for completion and cannot submit another action while saving. `record_dice_roll` accepts an event UUID for idempotent retries, with room/actor validation. VTT dice and sheet checks use separate chronological, auto-scrolling journals; source IDs and roll.check metadata determine identity and classification. Role badges are removed from the top Keeper portrait and VTT log copies. Admin access lives in room settings; opening the portal no longer automatically redirects an administrator to the cabinet.

Scene controls open as an absolute dropdown over the canvas. Scenes have a persistent canvas scale of 1–10 map sizes per axis (default 3), stored in `tabletop_canvas`; the Keeper edits it through the scene dialog, including the default room map. Map-relative coordinates remain unchanged. Evidence/tokens can have negative or greater-than-one coordinates inside the selected bounds, so existing objects keep their positions while the working area expands. Background fit still focuses on the map; panning/wheel zoom reveal the surrounding field.

Material list/detail controls pin a card reference to the active table. Clicking its open control shows a compact document/image preview without navigating away. Material content is fetched through the existing authorized API; pinned metadata and associated threads are filtered by the material and all ancestor permissions. Hidden/revoked cards never expose titles, IDs or contents to unauthorized players. References use `evidence_materials`, are created atomically and share normal evidence dragging/resizing/thread controls. Previews close when permissions are revoked or rooms change. The library has an explicit return-to-table button.

Audio controls use labeled Play/Pause/note icons and fixed-width playlist actions. The connection tool now announces two numbered selection steps and highlights the first selected card. No existing roll history, sheets, materials or image positions are deleted.

### Universal empty desks, compact journals and paperclip attachments (133)

The VTT no longer loads the room map or any saved scene background image; the classic room map and stored assets remain intact. Every scene is the same universal empty workspace for cards, notes, handout references and evidence threads. Scene creation has only title/canvas size, and scene selection lives inside the management dropdown. Token selection/placement/removal and the separate evidence-board creation shortcut are removed from the VTT; legacy stored positions are retained.

The result slot reserves 72 pixels even before the first roll. The normal and check journals show two fixed-height entries each and keep the rest scrollable. Check summaries use an explicit two-line value/thresholds + outcome format, with a tooltip for long labels; the full formatter remains available for other views.

Cards drag from their entire non-button body; simple clicks do not write a position or open editing. Editing uses the pencil action or double-click. Rope connections have layered dark edging, a thicker red core, dashed highlights and a light shadow using existing palette variables.

Each card has a paperclip action: select a child, then click the exact point on a different card. `evidence_attachments` stores the parent and relative 0–1 point. The attached child becomes a paperclip on its parent; clicking opens a preview with edit/open/detach actions. The clip and connected rope endpoints follow parent movement/resizing. Detaching restores the child near the current attachment point without discarding content. Parent deletion releases children; deleting a child cascades only its attachment. Nested/cyclic attachment chains are rejected. Snapshot/image reads enforce the visibility of parent and child, including handout ancestors. Tables are created automatically; no existing notes, sheets or assets are purged.

### Bureau dashboard and independent room/desk management (134)

The authenticated landing page is now “БЮРО ДОСЛІДЖЕНЬ”: a landing-scoped emerald/graphite and brass palette, CSS dot pattern, current-session strip with copy/open/join controls, a large schematic tabletop card and four navigation cards. Existing action routes, Google authentication, room codes, role checks and account settings are retained. The duplicate landing navigation row is removed. The five-card grid becomes a single column on mobile; the game room keeps its user-selected theme.

Room opening explicitly selects classic room or VTT after loading; a saved preference cannot override the requested destination. The classic room has notes, player/prepared sheets, uploaded files, announcements, game info, materials, rules and settings again, with role gates. They remain outside the VTT. JSON import is no longer exposed in the material toolbar.

All scenes remain universal workspaces. `tabletop_background` stores only explicitly uploaded scene backgrounds, with Keeper-only writes and unchanged-image suppression. The full playing zone is framed, gridded and initially fitted with an outer margin; card positions are retained. Card appearance/locks are stored in `evidence_style`; locked geometry changes are rejected server-side until unlocked, while five predefined colors are opt-in. Context menus keep card headers compact.

The Add card form accepts images or PDF/Word/text documents. Scene uploads (up to 25 MB) are scoped to authenticated room members and their active scene, while legacy file uploads/listing/deletion retain Keeper restrictions. `evidence_files` stores references; downloads require a visible pinned object, including parent/handout access. Hidden or inactive scene files are not readable by players. Existing media engine iframe hosts remain mounted. The check journal now shows four entries; newly arriving roll IDs receive a 2.8-second theme-aware highlight without replaying the animation for unchanged history.

### Release 135 — global appearance and Bureau polish

- `portal-theme.js` is a synchronous head bootstrap shared by the portal and administrator routes. It restores validated colors, palette, pattern, font and motion before rendering; the six canonical tokens also populate existing room/rules/sheet-control aliases. Storage events update other open tabs.
- Appearance is one draft form with ten fixed 60/30/10 presets, independent custom swatches, five contour/clean background choices, fonts, motion and a live miniature. Only Apply persists; Cancel changes nothing. Old construction wallpapers map to clean backgrounds, legacy palette IDs map to retained equivalents, and existing custom colors remain intact.
- Bureau uses inherited theme tokens and fonts, a 1380px responsive layout, soft card gradients/shadows, larger headings/icons and a lightweight architectural SVG preview with door arcs, double walls, a grid and faceted dice. Existing routes, authentication and role checks remain unchanged.

### Release 136 — Cyrillic typography and linked scene materials

- Appearance offers 49 font families/stacks with search, category filters, glyph samples and staged selection. The 41 new Google Fonts load on demand; their upstream regular-font cmaps were checked for ҐґЄєІіЇї. Local/system families remain available. The preview has isolated class names so the old miniature-room grid cannot collapse its columns.
- Administrator links are limited to administrators, in the portal header and beneath the room controls; account settings no longer duplicate the link.
- Scene cards may bind/rebind to a library material or attach a material through a paperclip. Titles, excerpts, media and full previews come from the original; material revisions invalidate the preview cache. No material-content copy is created.
- The Keeper catalog offers current-room and all Keeper-owned-room sources. Cross-room pins start hidden and require explicit sharing with current-room players. Pinned previews and exact-file reads enforce target membership, active scene, source author permissions, material/parent visibility and revocation. Ordinary source-room URLs stay unauthorized for unrelated players. Private notes are never joined into material previews.
- Unconfigured workspaces grow from scale 3 to 5 on a 1100×770 logical base (5500×3850 px). Explicit saved scene sizes and normalized card positions remain intact. Mouse pan/zoom and adjustable scene bounds remain available.
- Validation: 192 tests, including global catalog and file ACLs, rebind permissions/revisions, live original content, font search, paperclip interactions and room-scope guards.

### Release 137 — creation menu, photo cards, sectors and connection inspector

- One `+ Додати` menu creates notes, linked library materials, photo/file cards, blank cards and sectors. Notes can bind directly to a material while being created. Bottom creation duplicates are removed; image cards support upload, clipboard images and CORS-enabled image URLs.
- Card photos fill the card width and crop rather than leaving side letterboxing. Per-card background photos have darkness (0–85%) and either readable overlaid text or a clean photo/caption layout. Background bytes are requested separately and cached by revision.
- A header lock and the appearance menu control position/size locking. The old paperclip controls and automatic parent/child placement are gone from the client; legacy attachment ACL records remain compatible and do not hide independently positioned cards in the UI.
- Sector title/frame dragging translates fully contained, visible, unlocked cards together. Locked cards and other sector frames stay in place. The Worker recomputes membership and commits one guarded SQL UPDATE, rejecting stale membership/revisions/bounds atomically. JSON bindings keep large groups within D1 parameter limits. Resizing/deleting a sector never resizes/deletes its contents.
- Four edge ports create investigation links by dragging, with keyboard support and Escape cancellation. Edge anchors rebuild while cards/groups move. Lines support six color presets/custom hex, Bezier/rounded orthogonal/straight routes, solid/dashed strokes, terminal dots/one-way/two-way arrows and 30-character text labels at the path midpoint.
- Clicking a line opens a floating autosaving inspector with explicit delete. Worker validation and style revisions protect concurrent edits and hidden endpoints. Existing authenticated `tabletop-update` broadcasts refresh the room participants; polling/reconnect remains a fallback.

### Release 138 — one session shell, active adventures and invitations

- Room and Tabletop tabs switch their central surface directly, retaining one roster, five-section rail, dice journals, expandable common chat and bottom audio player. The private-chat DOM remains parked; audio iframes are never recreated. A dedicated character-sheet hub exposes prepared-sheet creation for Keepers and personal-sheet creation/opening for players. Room material management stays available.
- The localized Call of Cthulhu brand opens an introduction in Ukrainian, Russian or English using existing investigator-sheet and tabletop illustrations. Adventure/rule shortcuts are grouped on the landing page without nested buttons. Direct rule topics, an investigator-creation guide and a tabletop-tool guide remain accessible.
- The command strip adds a room (Keeper creation / player joining). Enter Game fetches the current membership list and offers only nonarchived games. Adventure owners can edit details, archive and restore; archived rooms preserve their content and existing member access, but reject new joins. Archive state uses an additive D1 table and is checked server-side.
- Invitation links prefill a short room code and retain it across the existing Google OAuth redirect in tab-scoped storage (six-hour expiry). Code/name fields allow one-step joining; supplied names are validated and stored per room without changing a Keeper role/name. Invitations are copied locally, never sent automatically.
- Room settings link directly to the existing tabletop background editor. Live forced refresh waits until evidence dragging ends, preserving the drag revision instead of replacing objects mid-gesture. Existing palette/font/material/link/sector features are retained.

### Release 141 — independent world foundation

Worlds and versioned places exist independently of adventures, rooms and VTT scenes. Ownership, game links, optional map/gallery assets, original material references, database-level cycle/world guards and source-room ACLs are implemented in the existing Worker/D1 stack. A small “Мої світи” editor is available from adventure management and the administrator content section; the current portal layout is retained.

See [the implementation audit, schema, API, limits and next-stage boundaries](docs/WORLD_FOUNDATION.md). Migration is additive and initializes on the first authenticated world API request. No external services, sample worlds or atlas hotspots are provisioned.

### Release 142 — карти, постійні матеріали та контекстні доступи

Додано окремі карти й історію зображень/позначок, оригінали до 32 MiB із відновлюваним завантаженням, окремий preview й структуру tiles. Постійна бібліотека використовує чинний редактор; посилання на документ працюють у багатьох місцях/пригодах. Серверні дозволи окремо керують позначкою, назвою, описом, картою й матеріалами; стан дослідження ізольований за пригодою. Нотатки ведучого зберігаються окремо. Ручні маршрути не змінюють героїв або гроші.

Керування: «Мої світи» → відкрити світ → «Постійні матеріали» / «Карти й маршрути». Повний інтерактивний атлас — наступний етап. Наявні кімнати, дошка, сцени, авторизація й правила не змінені. Структура, API, успадкування доступів, ліміти й межі перевірки: [WORLD_ATLAS_FOUNDATION.md](docs/WORLD_ATLAS_FOUNDATION.md). Адитивна міграція: `migrations/0142_atlas.sql`; runtime bootstrap створює нові таблиці без повторного запуску `schema.sql`.

### Release 143 — вкладки світу, історія та перевірюване перенесення

Мінімальні вкладки біля дошки з особистим збереженням карти/шляху/pan/zoom, скасуванням старих запитів і без опитування атласу. Додано історію/відновлення матеріалів і зображень, власницькі незмінні підсумки пригод, архів місць, приватні ETag після перевірки доступу та вибіркове Worker-first лише для API/root. Новий owner-only формат `poklik-world` v1 переносить актуальні дані й файли через перевірку маніфесту, SHA частин, зв’язків та ID; сам маніфест не видається за повну копію. Чинні кімнати й редактор збережені. [Звіт, схема, перевірки, інструкція й обмеження](docs/WORLD_STAGE_143.md). [Технічний набір](fixtures/world-foundation.zip) не створюється автоматично у production.

## Номер оновлення порталу

Унизу сторінки показується номер відкритої версії. Коли опубліковано іншу, повідомлення показує старий та доступний номери; сторінка не перезавантажується автоматично. Перевірка виконується раз на 30 секунд на видимій сторінці та після повернення з офлайну. Номер видно також у кабінеті адміністратора та повноекранному режимі.

Для кожної наступної публікації збільшити `release` й оновити дату в `site-release.mjs`, а також `data-site-release`, `data-site-updated` і `v=` для `site-update.js`/`site-update.css` в обох файлах `public/migration/index.html` та `public/migration/admin/index.html`. Узгодженість перевіряє `tests/site-update.test.mjs`. Номери не залежать від UUID Cloudflare; технічний ідентифікатор залишається додатковою перевіркою зміни збірки. Застаріла HTML-сторінка визначається вже на першому запиті версії.

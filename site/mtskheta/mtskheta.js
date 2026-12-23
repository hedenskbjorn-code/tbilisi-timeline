// The page "Mtskheta & Svetitskhoveli": walking excursion past unique monuments, including objects on the cathedral grounds.
// Data: ../data/mtskheta_tour.json. Engine: ../routes/tour_page.js.
(function () {
  "use strict";
  const T = {
    ru: {
      report: "Сообщить об ошибке",
      title: "Мцхета и Светицховели: экскурсия", home: "К карте с таймлайном", ariaPages: "Разделы сайта",
      navMap: "Карта во времени", navEntr: "Парадные Тбилиси", navRun: "Маршрут TRC City Run", navMus: "Музеи Тбилиси", navMtskheta: "Экскурсия по Мцхете", navEthno: "Этнографический музей", navGems: "Жемчужины архитектуры", navLost: "Утраченный Тбилиси",
      share: "Скопировать ссылку", copied: "Ссылка скопирована", loading: "Загрузка карты…",
      intro: (p, num) => `Экскурсионный маршрут «${p.title.ru}»: <b>${p.stops.length} объектов</b>, около <b>${num(p.route.length_km)} км</b>, примерно <b>${p.route.walk_min} мин</b> ходьбы без учёта осмотра.${p.route.elev_min != null ? ` Высоты: <b>${p.route.elev_min}–${p.route.elev_max} м</b> (набор <b>+${p.route.ascent_m} м</b>, спуск <b>-${p.route.descent_m} м</b>).` : ""} Старт: ${p.start.name.ru}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Фото: ${n}`, locate: "Где я: ближайший объект", gpx: "Скачать GPX",
      busy: "Определяю положение…", denied: "Не удалось определить положение (разрешите доступ к геолокации в браузере).", nogeo: "Браузер не умеет определять положение.",
      nearest: (n, addr, d) => `Ближайший не отмеченный объект: № ${n}, ${addr}, примерно ${d} м по прямой. Положение остаётся в вашем браузере и никуда не отправляется.`,
      alldone: "Все объекты отмечены. Ваше положение остаётся в браузере и никуда не отправляется.",
      legFirst: (m, d) => `${m} мин пешком от старта (${d} м)`, leg: (m, d) => `${m} мин пешком от предыдущего объекта (${d} м)`,
      year: "Дата / эпоха", addr: "Место",
      kinds: {
        cathedral: "Собор", monastery: "Монастырь", church: "Церковь", shrine: "Святыня",
        necropolis: "Некрополь / усыпальница", chapel: "Часовня", palace: "Дворец",
        fortress: "Крепость", bridge: "Мост", bath: "Античная баня", temple: "Храм", cellar: "Винный погреб (марани)", fresco: "Фрески", throne: "Престол"
      },
      done: "Осмотрено", onMap: "Показать на карте", dir: "Путь сюда (Google Карты)", sources: "Источники",
      regSrc: "Реестр культурного наследия Грузии", start: (p) => `Старт: ${p.start.name.ru}`,
      credits: [
        "Карта: © участники OpenStreetMap, данные OpenFreeMap и OpenMapTiles.",
        "Факты, даты и источники основаны на реестре культурного наследия Грузии, Православной энциклопедии и материалах Википедии. Сайт любительский, некоммерческий и не является официальным."
      ]
    },
    en: {
      report: "Report a problem",
      title: "Mtskheta & Svetitskhoveli: excursion", home: "To the timeline map", ariaPages: "Site sections",
      navMap: "Timeline map", navEntr: "Entrance Halls of Tbilisi", navRun: "TRC City Run route", navMus: "Museums of Tbilisi", navMtskheta: "Mtskheta Excursion", navEthno: "Ethnographic Museum", navGems: "Architectural Gems", navLost: "Lost Tbilisi",
      share: "Copy link", copied: "Link copied", loading: "Loading the map…",
      intro: (p, num) => `Excursion route "${p.title.en}": <b>${p.stops.length} landmarks</b>, about <b>${num(p.route.length_km)} km</b>, roughly <b>${p.route.walk_min} min</b> of walking excluding visits.${p.route.elev_min != null ? ` Elevation: <b>${p.route.elev_min}–${p.route.elev_max} m</b> (ascent <b>+${p.route.ascent_m} m</b>, descent <b>-${p.route.descent_m} m</b>).` : ""} Starts at ${p.start.name.en}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Photo: ${n}`, locate: "Where am I: nearest site", gpx: "Download GPX",
      busy: "Finding the position…", denied: "The position could not be found (allow location access in the browser).", nogeo: "The browser cannot find the position.",
      nearest: (n, addr, d) => `The nearest unvisited site: no. ${n}, ${addr}, about ${d} m in a straight line. Your position stays in your browser and is sent nowhere.`,
      alldone: "All sites are marked. Your position stays in your browser and is sent nowhere.",
      legFirst: (m, d) => `${m} min on foot from start (${d} m)`, leg: (m, d) => `${m} min on foot from previous site (${d} m)`,
      year: "Date / era", addr: "Location",
      kinds: {
        cathedral: "Cathedral", monastery: "Monastery", church: "Church", shrine: "Shrine",
        necropolis: "Necropolis / royal tombs", chapel: "Chapel", palace: "Palace",
        fortress: "Fortress", bridge: "Bridge", bath: "Roman bathhouse", temple: "Temple", cellar: "Wine cellar (marani)", fresco: "Frescoes", throne: "Throne"
      },
      done: "Visited", onMap: "Show on the map", dir: "Directions (Google Maps)", sources: "Sources",
      regSrc: "Heritage register of Georgia", start: (p) => `Start: ${p.start.name.en}`,
      credits: [
        "Map: © OpenStreetMap contributors, data of OpenFreeMap and OpenMapTiles.",
        "Facts, dates and sources are based on the Georgian heritage register, Orthodox Encyclopedia and Wikipedia. This is a hobby, non-commercial site and it is not official."
      ]
    },
    ka: {
      report: "შეცდომის შეტყობინება",
      title: "მცხეთა და სვეტიცხოველი: ექსკურსია", home: "ისტორიულ რუკაზე", ariaPages: "საიტის განყოფილებები",
      navMap: "რუკა დროში", navEntr: "თბილისური სადარბაზოები", navRun: "TRC City Run-ის მარშრუტი", navMus: "თბილისის მუზეუმები", navMtskheta: "ექსკურსია მცხეთაში", navEthno: "ეთნოგრაფიული მუზეუმი", navGems: "არქიტექტურის მარგალიტები", navLost: "დაკარგული თბილისი",
      share: "ბმულის კოპირება", copied: "ბმული დაკოპირდა", loading: "რუკა იტვირთება…",
      intro: (p, num) => `საექსკურსიო მარშრუტი „${p.title.ka}“: <b>${p.stops.length} ძეგლი</b>, დაახლოებით <b>${num(p.route.length_km)} კმ</b>, სიარულით <b>${p.route.walk_min} წთ</b>.${p.route.elev_min != null ? ` სიმაღლეები: <b>${p.route.elev_min}–${p.route.elev_max} მ</b> (აღმართი <b>+${p.route.ascent_m} მ</b>, დაღმართი <b>-${p.route.descent_m} მ</b>).` : ""} სტარტი: ${p.start.name.ka}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `ფოტო: ${n}`, locate: "სად ვარ: უახლოესი ძეგლი", gpx: "GPX-ის ჩამოტვირთვა",
      busy: "მდებარეობა დგინდება…", denied: "მდებარეობის დადგენა ვერ მოხერხდა (ბრაუზერში მდებარეობაზე წვდომა დაუშვით).", nogeo: "ბრაუზერს მდებარეობის დადგენა არ შეუძლია.",
      nearest: (n, addr, d) => `უახლოესი მოუნიშნავი ძეგლი: № ${n}, ${addr}, სწორი ხაზით დაახლოებით ${d} მ. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.`,
      alldone: "ყველა ძეგლი აღნიშნულია. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.",
      legFirst: (m, d) => `${m} წთ ფეხით სტარტიდან (${d} მ)`, leg: (m, d) => `${m} წთ ფეხით წინა ძეგლიდან (${d} მ)`,
      year: "თარიღი / ეპოქა", addr: "მდებარეობა",
      kinds: {
        cathedral: "ტაძარი", monastery: "მონასტერი", church: "ეკლესია", shrine: "სიწმინდე",
        necropolis: "სამაროვანი / საძვალე", chapel: "სამლოცველო", palace: "სასახლე",
        fortress: "ციხესიმაგრე", bridge: "ხიდი", bath: "ანტიკური აბანო", temple: "ტაძარი", cellar: "მარანი", fresco: "ფრესკები", throne: "ტახტი"
      },
      done: "ნანახია", onMap: "რუკაზე ჩვენება", dir: "გზა აქეთკენ (Google Maps)", sources: "წყაროები",
      regSrc: "საქართველოს კულტურული მემკვიდრეობის რეესტრი", start: (p) => `სტარტი: ${p.start.name.ka}`,
      credits: [
        "რუკა: © OpenStreetMap-ის მონაწილეები, OpenFreeMap-ისა და OpenMapTiles-ის მონაცემები.",
        "ფაქტები, თარიღები და წყაროები ეფუძნება საქართველოს კულტურული მემკვიდრეობის რეესტრს, მართლმადიდებლურ ენციკლოპედიასა და ვიკიპედიას. საიტი სამოყვარულო და არაკომერციულია."
      ]
    }
  };
  window.initTourPage({
    T,
    legacyLangKey: "mtsLang",
    doneKey: "mtsDone",
    pagePath: "../mtskheta/",
    reportKey: "mtskheta",
    gpxPrefix: "mtskheta",
    dataUrl: "../data/mtskheta_tour.json",
    showElevInMeta: true,
    routeColor: "#9c4221",
    flyZoom: 16.5,
    minZoom: 12,
  });
})();

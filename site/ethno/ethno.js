// The page "Ethnographic Museum of Tbilisi": relief-aware walking excursion along real park trails.
// Data: ../data/ethno_tour.json. Engine: ../routes/tour_page.js.
(function () {
  "use strict";
  const T = {
    ru: {
      report: "Сообщить об ошибке",
      title: "Этнографический музей: тур по тропам", home: "К карте с таймлайном", ariaPages: "Разделы сайта",
      navMap: "Карта во времени", navEntr: "Парадные Тбилиси", navRun: "Маршрут TRC City Run", navMus: "Музеи Тбилиси", navMtskheta: "Экскурсия по Мцхете", navEthno: "Этнографический музей", navGems: "Жемчужины архитектуры", navLost: "Утраченный Тбилиси",
      share: "Скопировать ссылку", copied: "Ссылка скопирована", loading: "Загрузка карты…",
      intro: (p, num) => `Маршрут по тропам парка «${p.title.ru}»: <b>${p.stops.length} объектов</b>, около <b>${num(p.route.length_km)} км</b>, примерно <b>${p.route.walk_min} мин</b> ходьбы. Высоты: <b>${p.route.elev_min}–${p.route.elev_max} м</b> (набор <b>+${p.route.ascent_m} м</b>, спуск <b>-${p.route.descent_m} м</b>). Старт: ${p.start.name.ru}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Фото: ${n}`, locate: "Где я: ближайший объект", gpx: "Скачать GPX",
      glossTitle: "Словарь грузинских терминов (квеври, дарбази, дедабодзи…)",
      glossary: [
        ["Квеври (ქვევრი)", "Огромный яйцевидный глиняный сосуд (до 2–3 тыс. л), зарытый по горлышко в землю для естественного брожения и хранения вина (традиция в списке ЮНЕСКО)."],
        ["Марани (მარანი)", "Традиционная грузинская винодельня с земляным полом, в который вкопаны квеври."],
        ["Сацнахели (საწნახელი)", "Выдолбленная из цельного ствола деревянная колода, в которой виноград давили ногами."],
        ["Дарбази (დარბაზი)", "Древний зальный дом-крепость с центральным очагом («кэра») для большой семьи."],
        ["Гвиргвини (გვირგვინი) и Эрдо (ერდო)", "«Венец» — ступенчатый деревянный купол без гвоздей, сужающийся к верхнему отверстию «эрдо» для света и дыма."],
        ["Дедабодзи (დედაბოძი)", "Буквально «мать-столб» — главный резной деревянный столб в центре дарбази, держащий кровлю и символизирующий опору семьи."],
        ["Ода (ოდა)", "Приподнятый над землёй деревянный дом Западной Грузии с широкой резной верандой для защиты от субтропической сырости."],
        ["Аклдама (აკლდამა)", "Каменная сводчатая усыпальница / склеп."]
      ],
      busy: "Определяю положение…", denied: "Не удалось определить положение (разрешите доступ к геолокации в браузере).", nogeo: "Браузер не умеет определять положение.",
      nearest: (n, addr, d) => `Ближайший не отмеченный объект: № ${n}, ${addr}, примерно ${d} м по прямой. Положение остаётся в вашем браузере и никуда не отправляется.`,
      alldone: "Все объекты отмечены. Ваше положение остаётся в браузере и никуда не отправляется.",
      legFirst: (m, d) => `${m} мин пешком от старта (${d} м)`, leg: (m, d) => `${m} мин пешком по тропе (${d} м)`,
      year: "Дата / эпоха", addr: "Место",
      kinds: {
        gate: "Вход / ворота", house: "Традиционный дом", darbazi: "Дарбази", tower: "Оборонительная башня",
        church: "Храм", mosque: "Джаме (мечеть)", cellar: "Марани (винный погреб)", craft: "Ремесло / печь",
        necropolis: "Мегалит / усыпальница", shrine: "Стела / святыня"
      },
      done: "Осмотрено", onMap: "Показать на карте", dir: "Путь сюда (Google Карты)", sources: "Источники",
      regSrc: "Реестр культурного наследия Грузии", start: (p) => `Старт: ${p.start.name.ru}`,
      credits: [
        "Карта и тропы: © участники OpenStreetMap, данные OpenFreeMap и OpenMapTiles; высоты: SRTM 30m.",
        "Факты, даты и цитаты основаны на реестре культурного наследия Грузии и «Трудах» академика Г. Читая (тома III–IV). Сайт любительский, некоммерческий."
      ]
    },
    en: {
      report: "Report a problem",
      title: "Ethnographic Museum: trail tour", home: "To the timeline map", ariaPages: "Site sections",
      navMap: "Timeline map", navEntr: "Entrance Halls of Tbilisi", navRun: "TRC City Run route", navMus: "Museums of Tbilisi", navMtskheta: "Mtskheta Excursion", navEthno: "Ethnographic Museum", navGems: "Architectural Gems", navLost: "Lost Tbilisi",
      share: "Copy link", copied: "Link copied", loading: "Loading the map…",
      intro: (p, num) => `Park trail route "${p.title.en}": <b>${p.stops.length} exhibits</b>, about <b>${num(p.route.length_km)} km</b>, roughly <b>${p.route.walk_min} min</b> of walking. Elevation: <b>${p.route.elev_min}–${p.route.elev_max} m</b> (ascent <b>+${p.route.ascent_m} m</b>, descent <b>-${p.route.descent_m} m</b>). Starts at ${p.start.name.en}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `Photo: ${n}`, locate: "Where am I: nearest exhibit", gpx: "Download GPX",
      glossTitle: "Glossary of Georgian terms (qvevri, darbazi, dedabodzi…)",
      glossary: [
        ["Qvevri (ქვევრი)", "Huge egg-shaped clay amphora buried neck-deep in the earth for natural wine fermentation and aging (UNESCO-listed tradition)."],
        ["Marani (მარანი)", "Traditional Georgian wine cellar with an earthen floor housing buried qvevri jars."],
        ["Satsnakheli (საწნახელი)", "Hollowed-out tree-trunk trough where grapes were pressed by foot."],
        ["Darbazi (დარბაზი)", "Ancient stone-and-timber hall-house centered on an open hearth for an extended family."],
        ["Gvirgvini (გვირგვინი) & Erdo (ერდო)", "Corbelled 'crown' timber dome tapering to a single square skylight/chimney opening (erdo)."],
        ["Dedabodzi (დედაბოძი)", "Literally 'mother pillar' — the carved central wooden column supporting the roof and symbolizing family continuity."],
        ["Oda (ოდა)", "Raised West Georgian timber house with a wide carved veranda built to stay dry in humid subtropics."],
        ["Akldama (აკლდამა)", "Stone vaulted burial chamber / mausoleum."]
      ],
      busy: "Finding the position…", denied: "The position could not be found (allow location access in the browser).", nogeo: "The browser cannot find the position.",
      nearest: (n, addr, d) => `The nearest unvisited exhibit: no. ${n}, ${addr}, about ${d} m in a straight line. Your position stays in your browser and is sent nowhere.`,
      alldone: "All exhibits are marked. Your position stays in your browser and is sent nowhere.",
      legFirst: (m, d) => `${m} min on foot from start (${d} m)`, leg: (m, d) => `${m} min on foot along trail (${d} m)`,
      year: "Date / era", addr: "Location",
      kinds: {
        gate: "Main Gate", house: "Traditional house", darbazi: "Darbazi", tower: "Defensive tower",
        church: "Church", mosque: "Jame (mosque)", cellar: "Marani (wine cellar)", craft: "Craft / kiln",
        necropolis: "Megalith / tomb", shrine: "Stele / shrine"
      },
      done: "Visited", onMap: "Show on the map", dir: "Directions (Google Maps)", sources: "Sources",
      regSrc: "Heritage register of Georgia", start: (p) => `Start: ${p.start.name.en}`,
      credits: [
        "Map & trails: © OpenStreetMap contributors, OpenFreeMap and OpenMapTiles; elevations: SRTM 30m.",
        "Facts, dates and sources are based on the Georgian heritage register and Academician G. Chitaia's Works (Vols. III–IV). This is a hobby, non-commercial site."
      ]
    },
    ka: {
      report: "შეცდომის შეტყობინება",
      title: "ეთნოგრაფიული მუზეუმი: ბილიკების ტური", home: "ისტორიულ რუკაზე", ariaPages: "საიტის განყოფილებები",
      navMap: "რუკა დროში", navEntr: "თბილისური სადარბაზოები", navRun: "TRC City Run-ის მარშრუტი", navMus: "თბილისის მუზეუმები", navMtskheta: "ექსკურსია მცხეთაში", navEthno: "ეთნოგრაფიული მუზეუმი", navGems: "არქიტექტურის მარგალიტები", navLost: "დაკარგული თბილისი",
      share: "ბმულის კოპირება", copied: "ბმული დაკოპირდა", loading: "რუკა იტვირთება…",
      intro: (p, num) => `ბილიკების მარშრუტი „${p.title.ka}“: <b>${p.stops.length} ექსპონატი</b>, დაახლოებით <b>${num(p.route.length_km)} კმ</b>, სიარულით <b>${p.route.walk_min} წთ</b>. სიმაღლეები: <b>${p.route.elev_min}–${p.route.elev_max} მ</b> (აღმართი <b>+${p.route.ascent_m} მ</b>, დაღმართი <b>-${p.route.descent_m} მ</b>). სტარტი: ${p.start.name.ka}.`,
      tab: (t, n) => `${t} (${n})`, imgAlt: (n) => `ფოტო: ${n}`, locate: "სად ვარ: უახლოესი ექსპონატი", gpx: "GPX-ის ჩამოტვირთვა",
      glossTitle: "ქართული ტერმინების ლექსიკონი (ქვევრი, დარბაზი, დედაბოძი…)",
      glossary: [
        ["ქვევრი", "მიწაში ყელამდე ჩაფლული კვერცხისებრი თიხის ჭურჭელი ღვინის ბუნებრივი დუღილისა და დაძველებისთვის (იუნესკოს არამატერიალური მემკვიდრეობა)."],
        ["მარანი", "ტრადიციული ღვინის სათავსი მიწაში ჩაფლული ქვევრებით."],
        ["საწნახელი", "მთლიანი ხის მორისგან გამოთლილი გობი ყურძნის ფეხით დასაწურად."],
        ["დარბაზი", "უძველესი საცხოვრებელი სახლი ცენტრალური კერითა და გვირგვინისებრი გადახურვით."],
        ["გვირგვინი და ერდო", "საფეხუროვანი ხის გუმბათი, რომელიც ზემოთ სინათლისა და კვამლის ხვრელით (ერდოთი) მთავრდება."],
        ["დედაბოძი", "დარბაზის ცენტრალური მოჩუქურთმებული ხის ბოძი — სახლისა და ოჯახის სიმბოლური საყრდენი."],
        ["ოდა", "დასავლეთ საქართველოს შემაღლებული ხის სახლი ფართო მოჩუქურთმებული აივნით."],
        ["აკლდამა", "ქვის კამაროვანი საძვალე."]
      ],
      busy: "მდებარეობა დგინდება…", denied: "მდებარეობის დადგენა ვერ მოხერხდა (ბრაუზერში მდებარეობაზე წვდომა დაუშვით).", nogeo: "ბრაუზერს მდებარეობის დადგენა არ შეუძლია.",
      nearest: (n, addr, d) => `უახლოესი მოუნიშნავი ექსპონატი: № ${n}, ${addr}, სწორი ხაზით დაახლოებით ${d} მ. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.`,
      alldone: "ყველა ექსპონატი აღნიშნულია. თქვენი მდებარეობა ბრაუზერში რჩება და არსად იგზავნება.",
      legFirst: (m, d) => `${m} წთ ფეხით სტარტიდან (${d} მ)`, leg: (m, d) => `${m} წთ ფეხით ბილიკით (${d} მ)`,
      year: "თარიღი / ეპოქა", addr: "მდებარეობა",
      kinds: {
        gate: "ცენტრალური კარიბჭე", house: "ტრადიციული სახლი", darbazi: "დარბაზი", tower: "კოშკი",
        church: "ტაძარი", mosque: "ჯამე", cellar: "მარანი", craft: "სამჭედლო / ქურა",
        necropolis: "მეგალითი / საძვალე", shrine: "სტელა / სიწმინდე"
      },
      done: "ნანახია", onMap: "რუკაზე ჩვენება", dir: "გზა აქეთკენ (Google Maps)", sources: "წყაროები",
      regSrc: "საქართველოს კულტურული მემკვიდრეობის რეესტრი", start: (p) => `სტარტი: ${p.start.name.ka}`,
      credits: [
        "რუკა და ბილიკები: © OpenStreetMap-ის მონაწილეები, OpenFreeMap და OpenMapTiles; სიმაღლეები: SRTM 30m.",
        "ფაქტები, თარიღები და წყაროები ეფუძნება საქართველოს კულტურული მემკვიდრეობის რეესტრსა და აკადემიკოს გ. ჩიტაიას შრომებს (ტ. III–IV). საიტი სამოყვარულო და არაკომერციულია."
      ]
    }
  };
  window.initTourPage({
    T,
    legacyLangKey: "ethLang",
    doneKey: "ethDone",
    pagePath: "../ethno/",
    reportKey: "ethno",
    gpxPrefix: "ethno-museum",
    dataUrl: "../data/ethno_tour.json",
    showElevInMeta: true,
    routeColor: "#2b6cb0",
    flyZoom: 17,
    minZoom: 14,
  });
})();

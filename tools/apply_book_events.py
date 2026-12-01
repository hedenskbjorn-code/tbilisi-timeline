"""Six events from the local OCR texts of books (data/cache/ocr/, page numbers = PDF pages) into site/data/history_events.json (2026-12-01).
Chosen from the candidates of the harvest by "Tbilisi sentence + a year without any event"; checked against the events of the site by the content (not only by the year) and by the owner against the pages.
Added: 985 (al-Muqaddasi), 1474-1475 (plague), 1768 (Delaporte), 1854 (Georgian mounted druzhina), 1886 (the murder of the rector Chudetsky), 1899 (the first marking of the Workers' Solidarity Day).
Not added: 704 (a mint of the Arabs: the site has 705 for the same fact), 1841 and 1874 (the site has 1840 and 1875 with other figures: 72 or 75 members of the duma), 1883 (the events are on the site),
1898 (Esadze p.116: the figures of the church museum contradict each other in the OCR), 1807 (Apakidze p.137: the OCR of the two columns is mixed).
The evidence bundle with the verbatim quotations and the page texts: work/research/results/book_events_20261201_evidence.json (checked by tools/verify_enrichment.py).
Idempotent: a second run changes nothing. Usage: python -P tools/apply_book_events.py [--dry-run]
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "site" / "data" / "history_events.json"

B_BERIDZE = "Т. Беридзе, «История пригородов старого Тбилиси» (Тбилиси, 1977)"
B_HIST90 = "«Тбилиси с древнейших времён до конца XVIII века» (Тбилиси, 1990)"
B_ESADZE = "Б. Эсадзе, «Летопись Грузии» (1913)"
B_BEND = "А. Бендианишвили, «История Грузии 1801–1921» (Тбилиси, 1999)"


# the titles of the books in the three languages (a note must not carry Cyrillic in the English and Georgian texts)
TITLES = {
    B_HIST90: {"en": "Tbilisi from the Earliest Times to the End of the 18th Century (Tbilisi, 1990)", "ka": "„თბილისი უძველესი დროიდან XVIII საუკუნის ბოლომდე“ (თბილისი, 1990)"},
    B_BEND: {"en": "Al. Bendianishvili, History of Georgia 1801–1921 (Tbilisi, 1999)", "ka": "ალ. ბენდიანიშვილი, „საქართველოს ისტორია 1801–1921“ (თბილისი, 1999)"},
}


def title(book, lang):
    return book if lang == "ru" else TITLES[book][lang]


def note(book, page, extra=None):
    e = extra or {"ru": "", "en": "", "ka": ""}
    return {"ru": "По OCR книги: %s, PDF с. %d;%s первоисточники не проверялись." % (title(book, "ru"), page, e["ru"]),
            "en": "From the OCR of the book (%s, PDF p. %d);%s the primary sources were not checked." % (title(book, "en"), page, e["en"]),
            "ka": "წიგნის OCR-ის მიხედვით (%s, PDF გვ. %d);%s პირველწყაროები არ შემოწმებულა." % (title(book, "ka"), page, e["ka"])}


# id, book (OCR file), page, event, aq (verbatim from the page), label of the source
EVENTS = [
    {"id": "985", "ocr": "beridze_suburbs_1977", "page": 127, "aq_from": "ალ-მუკადასი (985 წ.)", "aq_to": "ხიდითაა შეერთებული",
     "event": {"year": 985, "date": "985", "cat": "other",
               "ru": "Ал-Мукаддаси описывает Тбилиси: город укреплён между холмами, пересекается Курой, раскинут на обоих берегах и соединён мостом",
               "en": "Al-Muqaddasi describes Tbilisi: the city is fortified among the hills, the Kura flows through it, and it stretches along both banks and is joined by a bridge",
               "ka": "ალ-მუკადასი აღწერს თბილისს: ქალაქი გორებს შორის არის გამაგრებული, მას მტკვარი გადაკვეთს, იგი ორივე ნაპირზეა გადაჭიმული და ხიდითაა შეერთებული",
               "note": {"ru": "Дата 985 — год сочинения ал-Мукаддаси по Беридзе (PDF с. 127); цитата у Беридзе дана по изданию 1963 года. Первоисточники не проверялись.",
                        "en": "985 is the date of al-Muqaddasi's work according to Beridze (PDF p. 127), who quotes it from an edition of 1963. The primary sources were not checked.",
                        "ka": "985 არის ალ-მუკადასის თხზულების თარიღი ბერიძის მიხედვით (PDF გვ. 127), რომელიც მას 1963 წლის გამოცემიდან ციტირებს. პირველწყაროები არ შემოწმებულა."},
               "src": [{"label": B_BERIDZE + ", PDF p. 127", "book": True}]}},
    {"id": "1474", "ocr": "tbilisi_history_vol1_1990", "page": 191, "aq_from": "1474--1475 წლებში გავრცელდა შავი ჭირი", "aq_to": "გადამწერი ამბობს",
     "event": {"year": 1474, "date": "1474-1475", "cat": "other",
               "ru": "Чума в Тбилиси: в 1474–1475 годах чума распространяется и уносит много жертв; в приписке к армянскому Евангелию, переписанному в Тбилиси в 1474 году, переписчик оплакивает большую смертность в городе",
               "en": "Plague in Tbilisi: in 1474–1475 the plague spreads and takes many lives; in a colophon to an Armenian Gospel copied in Tbilisi in 1474 the scribe laments the great mortality in the city",
               "ka": "შავი ჭირი თბილისში: 1474–1475 წლებში გავრცელდა შავი ჭირი და დიდი მსხვერპლი მოჰყვა; 1474 წელს თბილისში გადაწერილი სომხური სახარების მინაწერში გადამწერი ქალაქში დიდ სიკვდილიანობას გლოვობს",
               "note": note(B_HIST90, 191), "src": [{"label": B_HIST90 + ", PDF p. 191", "book": True}]}},
    {"id": "1768", "ocr": "esadze", "page": 163, "aq_from": "Делапортъ, побывавший", "aq_to": "католическаго 1",
     "event": {"year": 1768, "date": "1768", "cat": "other",
               "ru": "Аббат Иосиф Делапорт, побывавший в Тифлисе в 1768 году, называет город небольшим, но красивым и насчитывает в нём 13 церквей греческого исповедания, 7 армянских и 1 католическую",
               "en": "Abbé Joseph Delaporte, who visited Tiflis in 1768, calls the city not spacious but beautiful and counts in it 13 churches of the Greek confession, 7 Armenian and 1 Catholic",
               "ka": "აბატი იოსებ დელაპორტი, რომელიც 1768 წელს ტფილისში იმყოფებოდა, ქალაქს არაფართოს, მაგრამ ლამაზს უწოდებს და ითვლის 13 ბერძნული აღმსარებლობის, 7 სომხურ და 1 კათოლიკურ ეკლესიას",
               "note": {"ru": "Цитата из Делапорта приведена в книге Б. Эсадзе (PDF с. 163) в русском переводе; оригинал Делапорта не проверялся.",
                        "en": "Delaporte is quoted in the book of B. Esadze (PDF p. 163) in a Russian translation; Delaporte's original was not checked.",
                        "ka": "დელაპორტის ციტატა მოყვანილია ბ. ესაძის წიგნში (PDF გვ. 163) რუსულ თარგმანში; დელაპორტის დედანი არ შემოწმებულა."},
               "src": [{"label": B_ESADZE + ", PDF p. 163", "book": True}]}},
    {"id": "1854", "ocr": "esadze", "page": 267, "aq_from": "Веспою 1854 года", "aq_to": "конная Грузииская дружина",
     "event": {"year": 1854, "date": "1854", "cat": "other",
               "ru": "Весной 1854 года в Тифлисе начинает формироваться конная грузинская дружина для нового Гурийского отряда князя Ивана Андроникова, который должен защищать Тифлис со стороны Кутаиси и Гурии; начальником дружины назначен князь Георгий Джандиери",
               "en": "In the spring of 1854 a mounted Georgian volunteer corps begins to form in Tiflis for the new Guria detachment of Prince Ivan Andronikov, meant to defend Tiflis from the side of Kutaisi and Guria; Prince Giorgi Jandieri is appointed its commander",
               "ka": "1854 წლის გაზაფხულზე ტფილისში იწყება ცხენოსანი ქართული რაზმის ფორმირება თავად ივანე ანდრონიკაშვილის ახალი გურიის რაზმისთვის, რომელსაც ტფილისის დაცვა ქუთაისისა და გურიის მხრიდან უნდა ეწარმოებინა; რაზმის უფროსად თავადი გიორგი ჯანდიერი დაინიშნა",
               "note": {"ru": "По OCR книги Б. Эсадзе (PDF с. 267; текст страницы распознан с ошибками, имена и названия восстановлены по смыслу); первоисточники не проверялись.",
                        "en": "From the OCR of the book of B. Esadze (PDF p. 267; the page was recognised with errors, names restored from the sense); the primary sources were not checked.",
                        "ka": "ბ. ესაძის წიგნის OCR-ის მიხედვით (PDF გვ. 267; გვერდი შეცდომებით არის ამოცნობილი, სახელები და სახელწოდებები აღდგენილია აზრის მიხედვით); პირველწყაროები არ შემოწმებულა."},
               "src": [{"label": B_ESADZE + ", PDF p. 267", "book": True}]}},
    {"id": "1886", "ocr": "bendianishvili1999", "page": 123, "aq_from": "1886 წლის 24 მაისს", "aq_to": "შოვინისტი ჩუდეცკი",
     "event": {"year": 1886, "date": "24.05.1886", "cat": "unrest",
               "ru": "Иосиф Лагиашвили убивает ректора Тбилисской семинарии Чудецкого; власти объявляют это проявлением грузинского сепаратизма и усиливают репрессии, а экзарх Павел в день похорон предаёт анафеме грузинский народ",
               "en": "Ioseb Laghiashvili kills Chudetsky, the rector of the Tbilisi seminary; the officials call it a sign of Georgian separatism and tighten repression, and on the day of the funeral Exarch Pavel anathematises the Georgian people",
               "ka": "იოსებ ლაღიაშვილი კლავს თბილისის სემინარიის რექტორს ჩუდეცკის; მეფის მოხელეები ამას ქართველთა სეპარატიზმის გამოვლინებად მიიჩნევენ და რეპრესიებს აძლიერებენ, ხოლო ეგზარქოსი პავლე დასაფლავების დღეს შეაჩვენებს ქართველ ერს",
               "note": note(B_BEND, 123), "src": [{"label": B_BEND + ", PDF p. 123", "book": True}]}},
    {"id": "1899", "ocr": "bendianishvili1999", "page": 159, "aq_from": "1899 წელს თბილისელმა მუშებმა", "aq_to": "საერთაშორისო დღე",
     "event": {"year": 1899, "date": "1899", "cat": "unrest",
               "ru": "Рабочие Тбилиси впервые отмечают Международный день солидарности рабочих",
               "en": "The workers of Tbilisi mark the International Workers' Solidarity Day for the first time",
               "ka": "თბილისელი მუშები პირველად აღნიშნავენ მუშათა სოლიდარობის საერთაშორისო დღეს",
               "note": note(B_BEND, 159, {"ru": " в 1900 году, по той же книге, к рабочим на маёвке присоединились и социал-демократы (на сайте есть событие 1900 года);", "en": " in 1900, according to the same book, the social democrats joined the workers at the May Day gathering (the site has an event of 1900);", "ka": " იმავე წიგნის მიხედვით 1900 წელს მაისობაზე მუშებს სოციალ-დემოკრატებიც შეუერთდნენ (საიტზე არის 1900 წლის მოვლენა);"}),
               "src": [{"label": B_BEND + ", PDF p. 159", "book": True}]}},
]


def line_of(e):
    keys = ["year", "date", "cat", "ru", "en", "ka", "src", "note"]
    return json.dumps({k: e[k] for k in keys if k in e}, ensure_ascii=False)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    raw = P.read_bytes()
    lines = raw.split(b"\r\n")
    head = [i for i, l in enumerate(lines) if l.startswith(b"  {")]
    have = {(json.loads(lines[i].decode("utf-8").rstrip().rstrip(","))["year"], json.loads(lines[i].decode("utf-8").rstrip().rstrip(","))["date"]) for i in head}
    added = 0
    for it in EVENTS:
        e = it["event"]
        if (e["year"], e["date"]) in have:
            continue
        head = [i for i, l in enumerate(lines) if l.startswith(b"  {")]
        pos = None
        for i in head:
            y = json.loads(lines[i].decode("utf-8").rstrip().rstrip(","))["year"]
            if y > e["year"]:
                pos = i
                break
        new = line_of(e).encode("utf-8") + b","
        if pos is None:                         # after the last event: the last event has no comma
            raise SystemExit("an event after the last year is not supported by this script")
        lines.insert(pos, b"  " + new)
        have.add((e["year"], e["date"]))
        added += 1
    print("events added: %d | total events: %d | dry-run: %s" % (added, len(have), dry))
    if added and not dry:
        P.write_bytes(b"\r\n".join(lines))


if __name__ == "__main__":
    main()

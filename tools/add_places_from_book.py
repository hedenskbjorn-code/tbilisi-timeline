"""Descriptions of three places of Tbilisi from the book of T. Beridze, "The history of the suburbs of old Tbilisi" (Tbilisi, 1977), from the local OCR text (data/cache/ocr/beridze_suburbs_1977.txt, PDF pages).
2026-12-01. Places: Didube, Garetubani, Navtlughi (the other candidates of the harvest - Lilo, Dighomi, Ghrmaghele, Vorontsovi - had no readable passage about the place itself).
What it does: (1) builds the evidence bundle (work/research/results/places_book_20261201_evidence.json: the text of the pages, the verbatim quotation, the three texts) and checks it with
tools/verify_enrichment.py (nothing is written when a check fails); (2) writes the key "describe" of tools/places_edits.json, which tools/apply_places_edits.py puts into site/data/places.json
(the item loses "pk", gets "a" and a source "s": {"u": the OSM object (it stays the source of the name and the point), "l": "ka", "aq": quotation, "b": the book and the pages in three languages}).
The OCR text is cleaned only of the soft hyphens of the print ("nav- tlughi" -> "navtlughi"); the quotation is a verbatim part of the cleaned page text.
Idempotent. Usage: python -P tools/add_places_from_book.py [--dry-run]
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import verify_enrichment as V  # noqa: E402

OCR = ROOT / "data" / "cache" / "ocr" / "beridze_suburbs_1977.txt"
EDITS = ROOT / "tools" / "places_edits.json"
BUNDLE = ROOT / "work" / "research" / "results" / "places_book_20261201_evidence.json"
OSM = "https://www.openstreetmap.org/"


def book(pages):
    p = ", ".join(str(x) for x in pages)
    return {"ru": "Т. Беридзе, «История пригородов старого Тбилиси» (Тбилиси, 1977), PDF с. " + p,
            "en": "T. Beridze, History of the Suburbs of Old Tbilisi (Tbilisi, 1977), PDF pp. " + p,
            "ka": "თ. ბერიძე, „ძველი თბილისის გარეუბნების ისტორია“ (თბილისი, 1977), PDF გვ. " + p}


PLACES = [
    {"id": "osm-n11373477981", "osm": "node/11373477981", "pages": [6, 236, 245],
     "aq": "ჩვენ უკვე ვთქვით, რომ მეფე თეიმურაზ II 1740 წ. დიდუბის მოურავად ნიშნავს გურგენიძეს, აღნიშნულ სიგელს ხელმეორედ ამტკიცებს 1764 წ. მეფე ერეკლე II.",
     "a": {"ru": "Селение близ старого Тбилиси. В грузинских источниках местность Дидубе упоминается в связи со свадьбой царицы Тамар (XII в.); в 1740 году Теймураз II назначил моурава Дидубе, в 1764 году Ираклий II подтвердил эту грамоту; на плане 1884 года обозначены церковь Богородицы и кладбище.",
           "en": "A village near old Tbilisi. Georgian sources mention the place Didube in connection with the wedding of Queen Tamar (12th c.); in 1740 Teimuraz II appointed a steward (mouravi) of Didube and in 1764 Erekle II confirmed the charter; the plan of 1884 shows the Church of the Mother of God and a cemetery.",
           "ka": "ძველი თბილისის მახლობელი სოფელი. ქართულ წყაროებში ადგილი დიდუბე თამარ მეფის ქორწილთან დაკავშირებით იხსენიება (XII ს.); 1740 წელს თეიმურაზ II-მ დიდუბის მოურავად დანიშნა, 1764 წელს სიგელი ერეკლე II-მ დაამტკიცა; 1884 წლის გეგმაზე დატანილია ღვთისმშობლის ეკლესია და სასაფლაო."}},
    {"id": "osm-n1665510952", "osm": "node/1665510952", "pages": [43, 49, 53],
     "aq": "1795 წ. აღა-მაჰმად ხანის შემოსევამ თბილისთან ერთად მისი გარეთუბანიც იმსხვერპლა",
     "a": {"ru": "Пригород старого Тбилиси на правом берегу Куры, примыкавший к городу с северо-запада. Как собственное название «Гаретубани» упоминается в грамоте XVI века; разорён османами в 1723 году и Ага-Мохаммад-ханом в 1795 году; после 1735 года заселён вновь; торговый центр — Растабазар, караван-сарай и лавки.",
           "en": "A suburb of old Tbilisi on the right bank of the Kura, adjoining the city from the north-west. Garetubani is named in a 16th-century charter; the Ottomans ruined it in 1723 and Agha Mohammad Khan in 1795; resettled after 1735; trading centre: Rastabazar, a caravanserai and shops.",
           "ka": "ძველი თბილისის გარეუბანი მტკვრის მარჯვენა ნაპირზე, რომელიც ქალაქს ჩრდილო-დასავლეთიდან ეკვროდა. „გარეთუბანი“ საკუთარ სახელად XVI საუკუნის სიგელში იხსენიება; ოსმალებმა 1723 წელს, აღა-მაჰმად ხანმა კი 1795 წელს ააოხრეს, 1735 წლის შემდეგ ხელახლა დასახლდა; სავაჭრო ცენტრი იყო რასტაბაზარი, ქარვასლა და დუქნები."}},
    {"id": "osm-n1665472307", "osm": "node/1665472307", "pages": [151, 152],
     "aq": "ოცდა ხუთი წელიწადი არის, რაც მეფემ ერეკლემ ნავთლუღის სოფელი (ა) შენა.",
     "a": {"ru": "Селение близ старого Тбилиси. По прошению князей Сумбатовых (документ 1802 года), около 25 лет назад царь Ираклий основал село Навтлуги для защиты города; по описанию сёл 1780 года в «крепости Ираклия» жили 62 семьи крепостных крестьян.",
           "en": "A village near old Tbilisi. According to a petition of the Sumbatashvili (Sumbatov) princes (a document of 1802), King Erekle founded the village of Navtlughi about 25 years earlier to help defend the city; the 1780 survey of villages lists 62 households of serfs in “Erekle’s fortress”.",
           "ka": "ძველი თბილისის მახლობელი სოფელი. თავად სუმბათაშვილების განცხადების მიხედვით (1802 წლის საბუთი), მეფე ერეკლემ ქალაქის დასაცავად ნავთლუღის სოფელი დაახლოებით 25 წლის წინ დააარსა; 1780 წლის სოფელთა აღწერის მიხედვით ერეკლეს ციხეში 62 კომლი ყმა გლეხი ცხოვრობდა."}},
]


def clean(t):
    t = re.sub(r"-\s*\n\s*", "", t)
    t = re.sub(r"\s+", " ", t)
    return re.sub(r"(?<=[ა-ჰ])[–-]\s+(?=[ა-ჰ])", "", t)         # the soft hyphen of the print: "ნავ– თლუღის" -> "ნავთლუღის"


def pages():
    parts = re.split(r"\n=====PAGE (\d+)=====\n", OCR.read_text(encoding="utf-8", errors="replace"))
    return {int(parts[i]): clean(parts[i + 1]) for i in range(1, len(parts) - 1, 2)}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    dry = "--dry-run" in sys.argv
    pg = pages()
    items, describe = [], {}
    for p in PLACES:
        snap = " ".join("[PDF p. %d] %s" % (n, pg[n]) for n in p["pages"])
        items.append({"id": p["id"], "kind": "place", "source": "beridze_suburbs_1977, PDF pages %s" % p["pages"], "fetched_text": snap, "aq": p["aq"], "texts": p["a"]})
        describe[p["id"]] = {"a": p["a"], "s": {"u": OSM + p["osm"], "l": "ka", "aq": p["aq"], "b": book(p["pages"])}}
    bundle = {"note": "Evidence bundle of tools/add_places_from_book.py (2026-12-01): the page texts are snapshots of the OCR text of the book (cleaned of the soft hyphens of the print); aq is a verbatim part of them.", "items": items}
    rep = V.verify_bundle(bundle)
    print("verify: ok %s | errors %s" % (rep["ok"], json.dumps(rep["errors"], ensure_ascii=False)))
    if rep["errors"]:
        raise SystemExit("the evidence did not pass: nothing is written")
    if dry:
        return
    BUNDLE.write_text(json.dumps(bundle, ensure_ascii=False, indent=1), encoding="utf-8")
    raw = EDITS.read_bytes().decode("utf-8").replace("\r\n", "\n")
    ed = json.loads(raw)
    assert json.dumps(ed, ensure_ascii=False, indent=1) + "\n" == raw, "unexpected layout of places_edits.json"
    if ed.get("describe") == describe:
        print("places_edits.json: nothing to change")
        return
    ed["describe"] = describe
    ed["why_describe"] = "Descriptions from the book of T. Beridze (1977) for places that only OpenStreetMap named (2026-12-01): tools/add_places_from_book.py checks the evidence, tools/apply_places_edits.py puts them into places.json (the item loses 'pk')"
    EDITS.write_bytes((json.dumps(ed, ensure_ascii=False, indent=1) + "\n").replace("\n", "\r\n").encode("utf-8"))
    print("places_edits.json: describe =", len(describe), "places")


if __name__ == "__main__":
    main()

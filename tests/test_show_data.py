"""Проверка на сценария на ОТВОРЕНИЯ проект (не го променя).

Хваща счупени данни след редакция: липсващи файлове, повтарящи се id-та,
непознати типове, екрани без избрана картина.
Проектите са в ~/Documents/Пулт за сценки/Проекти (или SCENKA_DATA); отвореният е в .пулт.json.
"""
import json
import os
import unicodedata
import unittest

OLD_HOME, NEW_HOME = (os.path.expanduser("~/Documents/" + n) for n in ("Пулт за сценки", "Stage Play Console"))
DATA = os.environ.get("SCENKA_DATA") or (NEW_HOME if os.path.isdir(NEW_HOME) and not os.path.isdir(OLD_HOME) else OLD_HOME)
LEGACY_TYPES = {"music", "fade", "voice", "line", "song", "pp"}   # до 20.12.2026 (без слоеве)
TYPES = {"audio", "fade", "line", "pp", "action"}
KIND_TYPES = {"audio": {"audio", "fade"}, "video": {"pp"}, "screen": {"pp"}, "text": {"line"}, "action": {"action"}}
PP_ACTIONS = {"media", "slide", "next", "prev", "clearMedia", "clearSlide", "clearAll"}


def nfc(s):
    return unicodedata.normalize("NFC", s)


def open_project():
    """Папката на отворения проект или None."""
    try:
        with open(os.path.join(DATA, ".пулт.json"), encoding="utf-8") as f:
            name = json.load(f).get("current")
    except Exception:
        return None
    d = os.path.join(DATA, "Проекти", name or "")
    return d if name and os.path.isfile(os.path.join(d, "сценарий.json")) else None


class ShowDataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = open_project()
        if not cls.dir:
            raise unittest.SkipTest("няма отворен проект")
        with open(os.path.join(cls.dir, "сценарий.json"), encoding="utf-8") as f:
            cls.show = json.load(f)
        audio = os.path.join(cls.dir, "Аудио")
        cls.media = set()
        for dp, _, names in os.walk(audio):
            for n in names:
                cls.media.add(nfc(os.path.relpath(os.path.join(dp, n), audio).replace(os.sep, "/")))

    def items(self):
        for ci, c in enumerate(self.show["cues"]):
            for it in c.get("items", []):
                yield ci, c, it

    def test_structure(self):
        self.assertIsInstance(self.show.get("cues"), list)
        s = self.show.get("settings", {})
        self.assertIsInstance(s.get("pp", {}).get("enabled", False), bool)

    def test_unique_ids(self):
        cue_ids = [c.get("id") for c in self.show["cues"]]
        self.assertEqual(len(cue_ids), len(set(cue_ids)), "повтарящи се id на стъпки")
        item_ids = [it.get("id") for _, _, it in self.items()]
        self.assertEqual(len(item_ids), len(set(item_ids)), "повтарящи се id на елементи")

    def test_item_fields(self):
        for ci, c, it in self.items():
            where = "%d. %s" % (ci + 1, c.get("name"))
            self.assertIn(it.get("type"), TYPES if "layers" in self.show else LEGACY_TYPES, where)
            self.assertIsInstance(it.get("start", 0), (int, float), where)
            self.assertGreaterEqual(it.get("start", 0), 0, where)
            if it["type"] == "pp":
                self.assertIn(it.get("action"), PP_ACTIONS, where)
                if it.get("action") == "media" and it.get("target"):
                    self.assertTrue(it.get("playlist"), where + ": картина без плейлист")

    def test_layers(self):
        """Слоевете: уникални id, познат вид; всеки елемент е в съществуващ слой от подходящ вид."""
        layers = self.show.get("layers")
        if layers is None:
            self.skipTest("стар сценарий без слоеве (пултът ги прави при отваряне)")
        ids = [l.get("id") for l in layers]
        self.assertEqual(len(ids), len(set(ids)), "повтарящи се id на слоеве")
        by = {l["id"]: l for l in layers}
        for l in layers:
            self.assertIn(l.get("kind"), KIND_TYPES, l.get("name"))
            self.assertTrue(l.get("name"), "слой без име")
        for ci, c, it in self.items():
            where = "%d. %s" % (ci + 1, c.get("name"))
            l = by.get(it.get("layer"))
            self.assertIsNotNone(l, where + ": елемент без слой")
            self.assertIn(it["type"], KIND_TYPES[l["kind"]], where + ": елементът не е за слоя " + l["name"])
        for c in self.show["cues"]:
            for lid in c.get("stopLayers", []):
                self.assertIn(lid, by, c.get("name") + ": спира непознат слой")

    def test_files_exist(self):
        missing = []
        for ci, c, it in self.items():
            for k in ("file", "backup"):
                f = it.get(k)
                if f and nfc(f) not in self.media:
                    missing.append("%d. %s → %s" % (ci + 1, c.get("name"), f))
        self.assertEqual(missing, [], "липсващи аудио файлове")


if __name__ == "__main__":
    unittest.main()

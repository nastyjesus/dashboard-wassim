# -*- coding: utf-8 -*-
"""Vague 9 (brief du 06/12/2026) : metiers a creer, demandes des membres
(equipe immobilier) et metiers faibles (moins de 5 emails OK dans la base).

Meme chaine que la vague 8 (prospect.vague5 + ses regles fusionnees), avec
deux sources de plus :
- fiches Google Maps (prospect.gmaps / prospect.vague9 moisson), autorisees
  par Wassim le 06/12/2026 : telephone, site et categorie, rapprochees des
  etablissements SIRENE par la position et le nom (prospect.vague9 rapprocher) ;
- registres officiels : annuaire des diagnostiqueurs certifies (ministere,
  data.gouv), annuaire national des avocats (CNB, data.gouv : certificats
  droit fiscal / droit du travail), tableau de l'Ordre des architectes.

Dedoublonnage par SIRET contre toutes les sections (vague 8 comprise), et
contre V7, V8 et le CRM Notion par email, telephone et nom.

    python -m prospect.vague9s selection|verifier|reduire|exporter|signaler|plafonner|classeur|livrables|codes
"""
import csv
import io
import json
import math
import os
import re
import sys
import unicodedata

from . import vague5 as V
from .prive_cfg import prive

# Regles des vagues precedentes, relevees avant que chaque module ne les remplace.
P5, C5, R5 = dict(V.PREUVES), dict(V.CONTRE), dict(V.RESEAUX_METIER)
G5, D5 = V.GROUPES_SANS_FRANCHISE.pattern, V.DOMAINES_RESEAUX.pattern
from . import vague6 as V6  # noqa: E402
P6, C6, R6 = dict(V.PREUVES), dict(V.CONTRE), dict(V.RESEAUX_METIER)
G6, D6, ETI6 = V.GROUPES_SANS_FRANCHISE.pattern, V.DOMAINES_RESEAUX.pattern, set(V.ETI_GARDEES)
from . import vague6b as V6B  # noqa: E402,F401
P6B, C6B, R6B = dict(V.PREUVES), dict(V.CONTRE), dict(V.RESEAUX_METIER)
G6B = V.GROUPES_SANS_FRANCHISE.pattern

V.PREFIXE = "v9"
V.FICHIER = "vague9"
V.LIBELLE = "vague 9"
V.ONGLET = "V9. "
V.SECTIONS_EXISTANTES = list(dict.fromkeys(V.SECTIONS_EXISTANTES + ["vague5.csv", "vague6.csv", "vague6b.csv", "vague8.csv"]))

# Ordre du brief : a creer, puis P1 (demandes des membres, equipe immobilier),
# puis les metiers faibles (moins de 5 emails OK dans la base au 06/12/2026).
V.METIERS = ["maitre-oeuvre", "architecte", "cybersecurite", "conciergerie-entreprise", "daf-externalise",
             "agent-immobilier", "assureur-iard", "avocat-fiscaliste", "diagnostiqueur-immobilier",
             "negociateur-entreprise", "geometre-expert", "constructeur-maisons",
             "pac-climatisation", "couvreur", "carreleur", "revetement-sol", "cheminees-poeles", "piscine-spa",
             "cuisiniste", "laveur-vitres", "paie-rh", "avocat-droit-travail", "telephonie", "location-materiel",
             "banque-pro", "demenageur", "securite-incendie", "psychologue", "concession-vl"]
PREMIERS = V.METIERS[:12]          # a creer et P1 : 25 fiches au plus ; metiers faibles : 15
PLAFOND = {m: (25 if m in PREMIERS else 15) for m in V.METIERS}

# 25 km autour de Bruz (python -m prospect communes --autour 35047 --rayon 25).
V.COMMUNES = set(
    "35047,35363,35066,35076,35281,35139,35123,35206,35266,35208,35126,35037,35032,35353,35196,35352,"
    "35149,35033,35054,35131,35090,35055,35312,35250,35127,35351,35016,35080,35088,35065,35231,35210,"
    "35218,35319,35204,35189,35331,35278,35051,35099,35275,35057,35221,35041,35212,35059,35321,35322,"
    "35035,35040,35289,35187,35334,35024,35002,35081,35216,35340,35188,35207,35155,35227,35069,35175,"
    "35136,35120,35177,35039,35030,35169,35001,35012,35343,35173,35176,35168,35203,35089,35023,35079,"
    "35151,35305,35197,35327,35193,35245,35315,35133,35223,35144".split(","))
V.QUARTIERS = set(range(1, 13))       # Rennes entiere
BRUZ = (48.0247, -1.7458)


def _plat(s):
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()


def _cle_commune(s):
    return re.sub(r"[^a-z]", "", _plat(s).replace("saint", "st"))


PRIORITAIRES = ["Bruz", "Chartres-de-Bretagne", "Pont-Péan", "Saint-Jacques-de-la-Lande", "Laillé", "Guichen",
                "Goven", "Orgères", "Noyal-Châtillon-sur-Seiche", "Vern-sur-Seiche", "Chantepie", "Le Rheu",
                "Vezin-le-Coquet", "Mordelles", "Bréal-sous-Montfort", "Rennes"]
SECONDES = ["Cesson-Sévigné", "Châteaugiron", "Janzé", "Bain-de-Bretagne", "Montfort-sur-Meu", "Saint-Gilles",
            "Pacé", "Betton"]
RANG = {_cle_commune(c): i for i, c in enumerate(PRIORITAIRES + SECONDES)}
V.PRIORITAIRES = {c.upper() for c in PRIORITAIRES} | {_plat(c).upper() for c in PRIORITAIRES}

# ------------------------------------------------------------------ regles
V.GROUPES_SANS_FRANCHISE = re.compile("%s|%s|%s" % (G5, G6, G6B), re.I)
V.DOMAINES_RESEAUX = re.compile(
    "%s|%s|nicolas\\.com|vandb\\.fr|cavavin|monceaufleurs|rapid-flore|interflora|aquarelle|selectour|"
    "havas-voyages|tui\\.fr|leclercvoyages|salaun|marietton|optic2000|krys|afflelou|atol|audika|amplifon" % (D5, D6))
V.RESEAUX_METIER = {}
for d in (R5, R6, R6B):
    V.RESEAUX_METIER.update(d)
V.RESEAUX_METIER.update({
    "caviste": r"\b(nicolas|v and b|v ?& ?b|cavavin|repaire de bacchus|la grande cave|cellier|intercaves)\b",
    "fleuriste": r"\b(monceau fleurs|rapid.?flore|au nom de la rose|interflora|aquarelle|happy|bergamotte|"
                 r"le jardin des fleurs|emova)\b",
    "agence-voyages": r"\b(selectour|havas|tui|leclerc voyages|marietton|salaun|fram|carrefour voyages|"
                      r"thomas cook|voyages auchan|cediv)\b",
    "pac-climatisation": r"\b(engie home services|proxiserve|dalkia|idex)\b",
    "constructeur-maisons": r"\b(maisons france confort|maisons pierre|trecobat|maisons d.en france|"
                            r"mikit|maisons phenix|maisons babeau|alliance construction|la maison bois)\b",
    "diagnostiqueur-immobilier": r"\b(ac environnement|agenda diagnostics|diagamter|ex.?im|allo diagnostic|"
                                 r"defim|diagnostic immobilier france)\b",
})

V.PREUVES = {}
for d in (P5, P6, P6B):
    V.PREUVES.update(d)
V.PREUVES.update({
    "caviste": r"\bcaves?\b|caviste|\bvins?\b|spiritueux|oenolog|whisk|bieres?|champagne|vignob",
    "fleuriste": r"fleur|floral|florist|bouquet|\bflore\b",
    "traiteur": r"traiteur|reception|evenement|cocktail|buffet|mariage|seminaire|banquet",
    "agence-voyages": r"voyage|travel|tourisme|sejour|croisiere|tour.?operat|circuit",
    "laveur-vitres": r"vitr|laveur|lavage de vitres|nettoyage de vitres",
    "couvreur": r"couvr|couverture|zingu|\bzinc|toiture|charpent|ardois",
    "pac-climatisation": r"pompes? a chaleur|\bpac\b|climatis|\bclim\b|frigori|aerotherm|geotherm|\bfroid\b|"
                         r"\bcvc\b|genie climatique|energies? renouvelables|thermodynam",
    "carreleur": r"carrel|faience|mosaiqu",
    "serrurier-metallier": r"serrur|metall|ferronn|soudure|chaudronn|portail",
    "constructeur-maisons": r"maisons?|constructeur|\bccmi\b|pavillon",
    "diagnostiqueur-immobilier": r"diagnost|\bdpe\b|amiante|termite|carrez",
    "avocat-droit-travail": r"droit (du travail|social)|travailliste|relations sociales",
    "paie-rh": r"\bpaie\b|payroll|gestion sociale|administration du personnel|externalis|temps partage",
    "imprimeur": r"imprim|impression|reprograph|serigraph|offset|signaletique|copie",
})
V.CONTRE = {}
for d in (C5, C6, C6B):
    V.CONTRE.update(d)
V.CONTRE.update({
    "traiteur": r"pizz|kebab|food.?truck|burger|sushi|tacos|snack|friterie|crepe|^(?!.*(traiteur|reception|"
                r"evenement|cocktail|buffet|mariage)).*plats? (a emporter|prepares|cuisines)",
    "imprimeur": r"^(?!.*(imprim|impression|serigraph|offset|reprograph)).*(graphis|infograph|\bpao\b|web)",
    "constructeur-maisons": r"maitr(e|ise) d.?oeuvre|\bmoe\b",
    "fleuriste": r"animal|croquette|toilett",
    "paie-rh": r"^(?!.*\bpaie\b).*(recrut|chasse de tete|coaching|bilan de competences)",
    "caviste": r"tabac|epicerie fine(?!.*\bvin)",
})
# Vague 9 : metiers nouveaux.
V.PREUVES.update({
    "maitre-oeuvre": r"ma[iî]tr(e|ise) d.?(oe|œ)uvre|\bmoe\b|\bmoex\b|suivi de chantier",
    "architecte": r"architect",
    "cybersecurite": r"cyber|securite (informatique|numerique|des (systemes|si|donnees))|pentest|test d.intrusion|"
                     r"\bsoc\b|infosec|\bssi\b",
    "conciergerie-entreprise": r"concierg",
    "daf-externalise": r"\bdaf\b|direct(ion|eur|rice) (administrati\w+ et )?financ|temps partage|\bcfo\b|"
                       r"controle de gestion|gestion financiere",
    "agent-immobilier": r"immobili|\bimmo\b|transactions?|orpi|century|laforet|hoquet|nestenn|plaza|foncia",
    "assureur-iard": r"assur|agent general|courtage|courtier|\biard\b|axa|allianz|generali|groupama|\bmma\b|\bgan\b|"
                     r"thelem|swiss ?life|abeille",
    "avocat-fiscaliste": r"fiscal",
    "negociateur-entreprise": r"fonds de commerce|cession|immobilier d.entreprise|immobilier commercial|"
                              r"locaux (commerciaux|professionnels)|transaction commerciale|michel simond|arthur loyd|"
                              r"cessionpme|\bkeops\b|tournier",
    "telephonie": r"telephon|telecom|standard|\bvoip\b|\btoip\b|fibre|operateur|\bipbx\b|communication unifiee",
    "location-materiel": r"location|loueur|\bloc\b|kiloutou|loxam|materiel|engins?|nacelle",
    "banque-pro": r"banque|bank|credit (agricole|mutuel|industriel|cooperatif|lyonnais)|caisse d.epargne|\bcic\b|"
                  r"\blcl\b|societe generale|\bbnp\b|crcam",
    "demenageur": r"demenag|garde.?meuble|transfert",
    "securite-incendie": r"incendi|extincteur|desenfum|sprinkl|\bssi\b|\bfeu\b",
})
V.CONTRE.update({
    "architecte": r"interieur|paysag|naval|logiciel|informati|cloud|reseau",
    "conciergerie-entreprise": r"airbnb|location saisonniere|courte duree|\bgites?\b|bnb|vacanc|residence secondaire",
    "agent-immobilier": r"\bsci\b|societe civile|promotion",
    "assureur-iard": r"expert(ise)? (en )?(assur|sinistre)|credit|\bprets?\b|financement",
    "location-materiel": r"vehicules? de tourisme|voitures?|velos?|costume|robe|deguis|vaisselle|reception",
})
V.RESEAUX_METIER.update({
    "agent-immobilier": r"\b(orpi|century ?21|laforet|guy hoquet|stephane plaza|nestenn|era|foncia|square habitat|"
                        r"cabinet bedin|optimhome|iad|safti|capifrance|megagence|proprietes privees|keller williams|"
                        r"citya|nexity)\b",
    "assureur-iard": r"\b(maaf|maif|macif|matmut|groupama|gan|mma|axa|allianz|generali|aviva|abeille|swiss ?life|"
                     r"thelem|mutuelle de poitiers|smacl|pacifica|ag2r|april)\b",
    "location-materiel": r"\b(kiloutou|loxam|hertz|salti|boels|mediaco|ramirent|aramis)\b",
    "demenageur": r"\b(demeco|les demenageurs bretons)\b",
    "telephonie": r"\b(orange|sfr|bouygues|free)\b",
})
V.NAF_FIABLE = {"couvreur", "architecte", "agent-immobilier", "assureur-iard", "geometre-expert", "demenageur",
                "location-materiel", "banque-pro", "carreleur"}
V.ETI_GARDEES = ETI6
V.NOTION = None                 # CRM traite par signaler() : la fiche reste visible en EXCLURE
# Registre RPPS : tous les codes postaux deja releves.
V.RPPS_PROF = {"audioprothesiste": "audioproth", "psychologue": "psycholog"}
V.CP_V5 = sorted(re.sub(r"\D", "", f) for f in os.listdir(V.CACHE) if re.match(r"rpps_\d{5}\.txt$", f))

V.ONGLETS = {
    "maitre-oeuvre": "V9. Maître d'œuvre", "architecte": "V9. Architecte", "cybersecurite": "V9. Cybersécurité",
    "conciergerie-entreprise": "V9. Conciergerie d'entreprise", "daf-externalise": "V9. DAF externalisé",
    "agent-immobilier": "V9. Agent immobilier", "assureur-iard": "V9. Assureur IARD",
    "avocat-fiscaliste": "V9. Avocat fiscaliste", "diagnostiqueur-immobilier": "V9. Diagnostiqueur",
    "negociateur-entreprise": "V9. Immobilier d'entreprise", "geometre-expert": "V9. Géomètre-expert",
    "constructeur-maisons": "V9. Constructeur maisons", "pac-climatisation": "V9. PAC-climatisation",
    "couvreur": "V9. Couvreur-charpentier", "carreleur": "V9. Carreleur", "revetement-sol": "V9. Revêtement de sol",
    "cheminees-poeles": "V9. Cheminées-poêles", "piscine-spa": "V9. Piscine-spa", "cuisiniste": "V9. Cuisiniste-SDB",
    "laveur-vitres": "V9. Laveur de vitres", "paie-rh": "V9. Paie-RH",
    "avocat-droit-travail": "V9. Avocat droit du travail", "telephonie": "V9. Téléphonie pro",
    "location-materiel": "V9. Location matériel", "banque-pro": "V9. Banque pro", "demenageur": "V9. Déménageur",
    "securite-incendie": "V9. Sécurité incendie", "psychologue": "V9. Psychologue", "concession-vl": "V9. Concession VL"}

# Groupe nominal pour « Le Groupe cherche {{Metier}} pour rejoindre ses membres ».
ARTICLE = {
    "maitre-oeuvre": "un maître d'œuvre", "architecte": "un architecte", "cybersecurite": "un spécialiste de la cybersécurité",
    "conciergerie-entreprise": "une conciergerie d'entreprise", "daf-externalise": "un DAF externalisé",
    "agent-immobilier": "un agent immobilier", "assureur-iard": "un assureur IARD (agent général ou courtier)",
    "avocat-fiscaliste": "un avocat fiscaliste", "diagnostiqueur-immobilier": "un diagnostiqueur immobilier",
    "negociateur-entreprise": "un spécialiste des fonds de commerce et de l'immobilier d'entreprise",
    "geometre-expert": "un géomètre-expert", "constructeur-maisons": "un constructeur de maisons individuelles",
    "pac-climatisation": "un chauffagiste spécialiste pompe à chaleur et climatisation", "couvreur": "un couvreur-charpentier",
    "carreleur": "un carreleur", "revetement-sol": "un spécialiste des revêtements de sol",
    "cheminees-poeles": "un spécialiste cheminées et poêles", "piscine-spa": "un spécialiste piscines et spas",
    "cuisiniste": "un cuisiniste ou spécialiste salle de bains", "laveur-vitres": "un laveur de vitres",
    "paie-rh": "un spécialiste de la paie et des RH externalisées", "avocat-droit-travail": "un avocat en droit du travail",
    "telephonie": "un spécialiste de la téléphonie d'entreprise", "location-materiel": "un loueur de matériel",
    "banque-pro": "un conseiller bancaire des professionnels", "demenageur": "un déménageur",
    "securite-incendie": "un spécialiste de la sécurité incendie", "psychologue": "un psychologue",
    "concession-vl": "une concession automobile"}

CONNUS = [tuple(x) for x in prive("vague9", "connus", []) + prive("vague8", "connus", []) + prive("vague6b", "connus", [])]
# Personnes citees au brief a signaler sans les exclure (prive/donnees.json, hors git).
ALERTES = [tuple(x) for x in prive("vague9", "alertes", [])]
EXTERNE = os.path.join(V.CACHE, "v9_externe.json")    # onglets V7, V8 et CRM Notion (releve du 06/12/2026)
CSV = os.path.join(V.DONNEES, "vague9.csv")


def _km(lat, lon):
    if lat is None or lon is None:
        return 99.0
    a, b = math.radians(BRUZ[0]), math.radians(lat)
    d = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(math.radians(lon - BRUZ[1]) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(d))


def _rang(commune):
    return RANG.get(_cle_commune(commune), 99)


# ------------------------------------------------------------- avocats
SPECIALITE = {"avocat-droit-travail": r"travail|sociale", "avocat-fiscaliste": r"fiscal"}


def _barreau(metier):
    """Avocats titulaires du certificat de specialisation du metier (annuaire de l'Ordre de Rennes)."""
    d = json.load(io.open(os.path.join(V.CACHE, "barreau_rennes.json"), encoding="utf-8"))
    return [x for x in d.values() if any(re.search(SPECIALITE[metier], _plat(s)) for s in x.get("specialites", []))]


def verifier():
    """Verification commune, puis les avocats : le certificat de l'Ordre fait foi."""
    V.verifier()
    from .store import Store
    store = Store()
    sel = json.load(io.open(os.path.join(V.CACHE, "v9_selection.json"), encoding="utf-8"))
    p = os.path.join(V.CACHE, "v9_verifies.json")
    ver = json.load(io.open(p, encoding="utf-8"))
    deja = {(c["siret"], c["metier"]) for c in ver}
    # Fiche Google Maps rapprochee (prospect.vague9) : sa categorie prouve le metier.
    pm = os.path.join(V.CACHE, "v9_maps_preuve.json")
    cats = json.load(io.open(pm, encoding="utf-8")) if os.path.exists(pm) else {}
    nm = 0
    for c in sel:
        cat = cats.get(c["siret"] + "|" + c["metier"])
        if not cat or (c["siret"], c["metier"]) in deja:
            continue
        contre = V.CONTRE.get(c["metier"])
        if re.search(V.PREUVES[c["metier"]], _plat(cat)) and not (contre and re.search(contre, _plat(cat))):
            c.update({"verdict": "CONFIRME", "source_verdict": "categorie de la fiche Google Maps (%s)" % cat})
            ver.append(c)
            deja.add((c["siret"], c["metier"]))
            nm += 1
    print("confirmes par la categorie Google Maps : %d" % nm)
    reg = {}
    for f, m in (("v9_diag_preuve.json", "diagnostiqueur-immobilier"), ("v9_archi_preuve.json", "architecte")):
        pf = os.path.join(V.CACHE, f)
        if os.path.exists(pf):
            reg[m] = json.load(io.open(pf, encoding="utf-8"))
    nd = 0
    for c in sel:
        diag = reg.get(c["metier"], {})
        if c["siret"] in diag:
            for v in ver:
                if (v["siret"], v["metier"]) == (c["siret"], c["metier"]):
                    v.update({"verdict": "CONFIRME", "source_verdict": diag[c["siret"]]})
                    break
            else:
                c.update({"verdict": "CONFIRME", "source_verdict": diag[c["siret"]]})
                ver.append(c)
                deja.add((c["siret"], c["metier"]))
            nd += 1
    print("confirmes par un registre (diagnostiqueurs, architectes) : %d" % nd)
    avocats = {m: _barreau(m) for m in SPECIALITE}
    n = 0
    for c in sel:
        if c["metier"] not in SPECIALITE or (c["siret"], c["metier"]) in deja:
            continue
        e = store.cx.execute("SELECT nom, enseigne, dirigeants FROM etablissement WHERE siret=?", (c["siret"],)).fetchone()
        ident = _plat("%s %s %s" % (e["nom"], e["enseigne"] or "", e["dirigeants"] or ""))
        for a in avocats[c["metier"]]:
            mots = [m for m in re.split(r"[^a-z]+", _plat(a["nom"])) if len(m) >= 3]
            cab = [m for m in re.split(r"[^a-z]+", _plat(a["cabinet"])) if len(m) >= 4 and m not in
                   ("cabinet", "individuel", "avocats", "associes", "avocat")]
            if (mots and all(m in ident for m in mots)) or (cab and all(m in ident for m in cab)):
                c.update({"verdict": "CONFIRME", "source_verdict": "certificat de specialisation %s (annuaire de "
                          "l'Ordre des avocats de Rennes, %s)" % (", ".join(a["specialites"]), a["nom"]),
                          "barreau": a["fiche"]})
                ver.append(c)
                n += 1
                break
    # Concessions VL : le nom porte rarement la marque. Un commerce de voitures
    # (45.11Z) de 10 salaries ou plus est une concession probable, a verifier.
    deja = {(c["siret"], c["metier"]) for c in ver}
    nc = 0
    for c in sel:
        if c["metier"] != "concession-vl" or (c["siret"], c["metier"]) in deja:
            continue
        e = store.cx.execute("SELECT naf, tranche_effectif FROM etablissement WHERE siret=?", (c["siret"],)).fetchone()
        if e["naf"] == "45.11Z" and (e["tranche_effectif"] or "00") >= "11" and e["tranche_effectif"] != "NN":
            c.update({"verdict": "A VERIFIER", "source_verdict": "commerce de voitures (45.11Z) de 10 salaries ou plus"})
            ver.append(c)
            nc += 1
    io.open(p, "w", encoding="utf-8").write(json.dumps(ver, ensure_ascii=False))
    print("avocats confirmes par l'Ordre : %d ; concessions probables : %d" % (n, nc))


def reduire():
    """Avant l'enrichissement : garde les meilleurs candidats de chaque metier
    (communes du brief d'abord, metier confirme, distance), deux fois le
    plafond, pour ne pas enqueter sur 600 couvreurs."""
    from .store import Store
    store = Store()
    p = os.path.join(V.CACHE, "v9_verifies.json")
    ver = json.load(io.open(p, encoding="utf-8"))
    io.open(os.path.join(V.CACHE, "v9_verifies_complet.json"), "w", encoding="utf-8").write(json.dumps(ver, ensure_ascii=False))
    par = {}
    for c in ver:
        e = store.cx.execute("SELECT commune, latitude, longitude FROM etablissement WHERE siret=?", (c["siret"],)).fetchone()
        c["_cle"] = (_rang(e["commune"]), 0 if c["verdict"] == "CONFIRME" else 1, _km(e["latitude"], e["longitude"]))
        par.setdefault(c["metier"], []).append(c)
    garde = []
    for m, L in par.items():
        L.sort(key=lambda c: c["_cle"])
        garde += L[:3 * PLAFOND[m]]
        print("  %-28s %4d candidats -> %3d" % (m, len(L), min(len(L), 3 * PLAFOND[m])))
    for c in garde:
        c.pop("_cle", None)
    io.open(p, "w", encoding="utf-8").write(json.dumps(garde, ensure_ascii=False))
    print("%d candidats gardes" % len(garde))


# ------------------------------------------------------------- dedoublonnage
def _tel(s):
    return re.sub(r"\D", "", s or "")[-9:]


def _nom(s):
    s = re.sub(r"\(.*?\)", " ", _plat(s))
    s = re.sub(r"\b(sarl|sas|sasu|eurl|sa|scp|selarl|ets|societe|entreprise|et fils|ste)\b", " ", s)
    return re.sub(r"[^a-z0-9]", "", s)


def signaler():
    """Apres l'export : doublons V7 / CRM / brief en EXCLURE avec la raison."""
    lignes, champs = _lire()
    ext = json.load(io.open(EXTERNE, encoding="utf-8")) if os.path.exists(EXTERNE) else {"v7": [], "crm": []}
    fp = os.path.join(V.CACHE, "statut_force.json")
    force = json.load(io.open(fp, encoding="utf-8"))
    n = {"v7": 0, "crm": 0, "brief": 0, "email_ecarte": 0, "doublon_v9": 0}
    faux = {k.lower(): v for k, v in ext.get("emails_faux", {}).items()}
    faux_motifs = ext.get("emails_faux_motifs", [])
    vus = {}
    for r in lignes:
        raisons = []
        # Relecture humaine : email lu sur la page mais qui n'est pas celui de l'entreprise.
        # On vide l'email et on garde la fiche (le telephone reste utilisable).
        em = (r.get("email") or "").lower()
        motif_faux = faux.get(em) or next((t for m, t in faux_motifs if em and re.search(m, em)), "")
        if motif_faux:
            r["alerte"] = (r.get("alerte", "") + " ; email écarté (%s) : %s" % (em, motif_faux)).strip(" ;")
            r["email"] = ""
            r["email_source"] = r["email_note"] = ""
            n["email_ecarte"] += 1
        # Meme email ou meme telephone deja vu plus haut dans la vague 9 : une seule invitation.
        cles = [k for k in ("e:" + r["email"].lower() if r["email"] else "",
                            "t:" + _tel(r["telephone"]) if _tel(r["telephone"]) else "") if k]
        deja = next((vus[k] for k in cles if k in vus), None)
        if deja:
            raisons.append("doublon dans la vague 9 (%s)" % deja)
            n["doublon_v9"] += 1
        else:
            for k in cles:
                vus[k] = "%s, %s" % (r["metier"], r["nom"])
        ident = _plat(" ".join(r.get(k, "") for k in ("nom", "enseigne", "dirigeants", "email", "site_web")))
        for motif, texte in CONNUS:
            if re.search(motif, ident):
                raisons.append(texte)
                n["brief"] += 1
        for motif, texte in ALERTES:
            if re.search(motif, ident) and texte not in r.get("alerte", ""):
                r["alerte"] = (r.get("alerte", "") + " ; " + texte).strip(" ;")
        # Relecture humaine : activite reelle differente du metier (cache v9_externe.json).
        for motif, texte in ext.get("hors_metier", []):
            if re.search(motif, ident):
                raisons.append("hors métier : " + texte)
                n["brief"] += 1
        # Un nom de reseau (Cuisinella, Selectour...) designe plusieurs magasins :
        # seuls le telephone et l'email prouvent alors le doublon.
        chaine = V.RESEAUX.search(ident) or (r["metier"] in V.RESEAUX_METIER
                                             and re.search(V.RESEAUX_METIER[r["metier"]], ident))
        noms = set() if chaine else {x for x in (_nom(r["nom"]), _nom(r["enseigne"])) if len(x) >= 5}
        for src in ("v7", "crm"):
            for x in ext.get(src, []):
                if (r["email"] and r["email"].lower() == (x.get("email") or "").lower()) or                         (_dom(r["email"]) and _dom(r["email"]) == _dom(x.get("email"))) or \
                        (_tel(r["telephone"]) and _tel(r["telephone"]) == _tel(x.get("telephone"))) or \
                        (noms & {y for y in (_nom(x.get("nom")), _nom(x.get("enseigne"))) if len(y) >= 5}):
                    raisons.append("déjà sourcé (%s)" % x["onglet"] if src == "v7"
                                   else "déjà au CRM (%s)" % (x.get("statut") or "statut non renseigné"))
                    n[src] += 1
                    break
        if raisons:
            r["alerte"] = (r.get("alerte", "") + " ; EXCLURE : " + " ; ".join(raisons)).strip(" ;")
            # Un doublon interne partage l'email de la fiche gardee : ne pas forcer ce statut
            # sur l'email, sinon la fiche gardee serait exclue aussi.
            if r.get("email") and not deja:
                force[r["email"].lower()] = ["EXCLURE", " ; ".join(raisons)]
            r["_exclure"] = " ; ".join(raisons)
    _ecrire(lignes, champs)
    # Lignes sans email : le statut EXCLURE est pose par plafonner() (colonne raison).
    io.open(os.path.join(V.CACHE, "v9_exclure.json"), "w", encoding="utf-8").write(json.dumps(
        {(r["siret"] or r["nom"]) + "|" + r["metier"]: r["_exclure"] for r in lignes if r.get("_exclure")}, ensure_ascii=False))
    io.open(fp, "w", encoding="utf-8").write(json.dumps(force, ensure_ascii=False, indent=1))
    print("signales : %s" % n)


WEBMAILS = {"gmail.com", "orange.fr", "wanadoo.fr", "hotmail.fr", "hotmail.com", "yahoo.fr", "yahoo.com",
            "free.fr", "sfr.fr", "outlook.fr", "outlook.com", "laposte.net", "icloud.com", "live.fr",
            "neuf.fr", "bbox.fr", "msn.com", "aliceadsl.fr", "gmx.fr", "club-internet.fr"}


def _dom(email):
    """Domaine propre de l'email (vide pour un webmail) : meme domaine = meme entreprise."""
    d = (email or "").lower().rpartition("@")[2].strip()
    return "" if not d or d in WEBMAILS else d


def _lire():
    rd = csv.DictReader(io.open(CSV, encoding="utf-8-sig"), delimiter=";")
    return list(rd), rd.fieldnames


def _ecrire(lignes, champs):
    with io.open(CSV, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=champs, delimiter=";", extrasaction="ignore")
        w.writeheader()
        w.writerows(lignes)


def plafonner():
    """Apres fiabiliser : statut EXCLURE des doublons, puis plafond par metier.

    Ordre : communes du brief, metier confirme, email OK, telephone, distance.
    Les EXCLURE (doublons V7 / CRM) restent visibles en fin d'onglet, hors plafond."""
    lignes, champs = _lire()
    exc = json.load(io.open(os.path.join(V.CACHE, "v9_exclure.json"), encoding="utf-8")) \
        if os.path.exists(os.path.join(V.CACHE, "v9_exclure.json")) else {}
    for r in lignes:
        x = exc.get((r["siret"] or r["nom"]) + "|" + r["metier"])
        if x:
            r["statut_mailing"], r["raison_mailing"] = "EXCLURE", x
        # Regle 4 du brief : OK = domaine de l'entreprise ET adresse lue sur son site.
        src = _plat(r.get("email_source"))
        if r.get("statut_mailing") == "OK" and (not re.search(r"site|enquete", src) or re.search(r"annuaire", src)):
            r["statut_mailing"] = "A VERIFIER"
            r["raison_mailing"] = "email du domaine de l'entreprise mais lu hors de son site (%s)" % (
                r.get("email_source") or "source inconnue")[:60]
    rang_statut = {"OK": 0, "A VERIFIER": 1, "": 2, "EXCLURE": 3}
    out = []
    for m in V.METIERS:
        L = [r for r in lignes if r["metier"] == m]
        bons = [r for r in L if r.get("statut_mailing") != "EXCLURE" and (r["email"] or r["telephone"])]
        bons.sort(key=lambda r: (_rang(r["commune"]), 0 if r["verif_metier"].startswith("CONFIRME") else 1,
                                 rang_statut.get(r.get("statut_mailing", ""), 2), 0 if r["telephone"] else 1))
        exclus = [r for r in L if r.get("statut_mailing") == "EXCLURE" and (r["email"] or r["telephone"])]
        out += bons[:PLAFOND[m]] + exclus
        print("  %-28s joignables %3d -> %2d ; exclure %d ; sans coordonnees %d" % (
            m, len(bons), min(len(bons), PLAFOND[m]), len(exclus), sum(1 for r in L if not (r["email"] or r["telephone"]))))
    _ecrire(out, champs)
    print("%d lignes gardees" % len(out))


def livrables():
    """CSV d'invitations (fiches OK), JSON CRM, CSV telephone."""
    lignes, _ = _lire()
    dest = os.path.join(V.DONNEES, "vague9")
    os.makedirs(dest, exist_ok=True)

    PETITS = {"de", "du", "des", "la", "le", "les", "et", "a", "au", "aux", "en", "sur", "d", "l"}
    SIGLES = {"rh", "tp", "sos", "cm", "bhc", "ad", "jr", "be", "ag", "mgl", "abc", "ads", "pf"}
    # Raison sociale sans rapport avec le nom commercial lu dans SIRENE (entre parentheses).
    RENOMMER = {"BEAJ VAT": "Le Tour d'y Voir", "CMSERVICE": "CM Service"}

    def _casse(e):
        if not e.isupper():
            return e
        mots = re.split(r"(\s+|-)", e.lower())
        out = []
        for i, m in enumerate(mots):
            if m in SIGLES:
                out.append(m.upper())
            elif i and m in PETITS:
                out.append(m)
            else:
                out.append(m[:1].upper() + m[1:])
        e = "".join(out)
        return re.sub(r"(?<=[A-Za-z]')([a-z])", lambda x: x.group(1).upper(), e)

    def enseigne(r):
        # Nom commercial : l'enseigne, sinon le nom entre parentheses, sinon la raison sociale.
        brut = re.sub(r"\s*\(.*?\)", "", r["nom"]).strip()
        if brut in RENOMMER:
            return RENOMMER[brut]
        par = [x for x in re.findall(r"\(([^()]*)\)", r["nom"]) if "," not in x]
        # Le nom entre parentheses n'est pris que si la raison sociale est le nom
        # du dirigeant (entreprise individuelle) ou un sigle court.
        dirs = _plat(r["dirigeants"])
        personne = bool(brut) and all(m in dirs for m in _plat(brut).split())
        e = r["enseigne"] or (par[-1] if par and (personne or len(brut) <= 4) else "") or brut
        e = re.sub(r"\b(SARL|SAS|SASU|EURL|SA|SCP|SELARL|SELAS|SNC|EIRL|EI)\b\.?", "", e, flags=re.I)
        e = re.sub(r"\s{2,}", " ", e).strip(" -,.")
        mots = e.split()
        if len(mots) % 2 == 0 and mots[:len(mots) // 2] == mots[len(mots) // 2:]:
            e = " ".join(mots[:len(mots) // 2])      # "BAD CANTINE BAD CANTINE"
        return _casse(e)

    def dirigeant(r):
        d = r["dirigeants"].split(";")[0].strip() if r["dirigeants"] else ""
        return _casse(re.sub(r"\s*\(.*?\)", "", d).strip())

    vus, inv, crm = set(), [], []
    for r in lignes:
        if r.get("statut_mailing") != "OK" or not r["email"] or r["email"].lower() in vus:
            continue
        vus.add(r["email"].lower())
        inv.append({"Email": r["email"].lower(), "Metier": ARTICLE[r["metier"]], "Enseigne": enseigne(r)})
        crm.append({"Email": r["email"].lower(), "Enseigne": enseigne(r), "Onglet": V.ONGLETS[r["metier"]],
                    "Metier": ARTICLE[r["metier"]], "Commune": r["commune"].title(), "Téléphone": r["telephone"],
                    "Dirigeant": dirigeant(r)})
    with io.open(os.path.join(dest, "BNI_vague9_invitations.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["Email", "Metier", "Enseigne"], delimiter=";")
        w.writeheader()
        w.writerows(inv)
    io.open(os.path.join(dest, "crm_lot9.json"), "w", encoding="utf-8").write(json.dumps(crm, ensure_ascii=False, indent=1))
    tel = [{"Enseigne": enseigne(r), "Dirigeant": dirigeant(r),
            "Commune": r["commune"].title(), "Téléphone": r["telephone"], "Métier": ARTICLE[r["metier"]]}
           for r in lignes if r["telephone"] and not r["email"] and r.get("statut_mailing") != "EXCLURE"]
    with io.open(os.path.join(dest, "BNI_vague9_telephone.csv"), "w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["Enseigne", "Dirigeant", "Commune", "Téléphone", "Métier"], delimiter=";")
        w.writeheader()
        w.writerows(tel)
    print("invitations %d ; crm %d ; telephone %d -> %s" % (len(inv), len(crm), len(tel), dest))


def avocats():
    """Apres l'export : avocats certifies de l'Ordre absents de SIRENE ou non
    rapproches (exercice en societe d'avocats). Un seul par cabinet."""
    lignes, champs = _lire()
    for metier in SPECIALITE:
        _avocats(lignes, metier)
    _ecrire(lignes, champs)


def _avocats(lignes, metier):
    cabinets = {_nom(r["enseigne"] or r["nom"]) for r in lignes if r["metier"] == metier}
    noms = " ".join(_plat(r["nom"] + " " + r["dirigeants"]) for r in lignes if r["metier"] == metier)
    n = 0
    for a in sorted(_barreau(metier), key=lambda a: (a["cabinet"], a["nom"])):
        cab = _nom(a["cabinet"])
        mots = [m for m in re.split(r"[^a-z]+", _plat(a["nom"])) if len(m) >= 3]
        if cab in cabinets or all(m in noms for m in mots):
            continue
        cabinets.add(cab)
        cp, _, ville = a["cp_ville"].partition(" ")
        ville = re.sub(r"\s+CEDEX.*$", "", ville).replace("ST ", "SAINT-")
        lignes.append({
            "metier": metier, "nom": "%s (%s)" % (a["nom"], a["cabinet"]), "enseigne": a["cabinet"],
            "dirigeants": a["nom"], "adresse": "%s %s" % (a["adresse"], a["cp_ville"]), "commune": ville,
            "telephone": a.get("telephone") or "", "email": (a.get("email") or "").lower(), "site_web": "",
            "verif_metier": "CONFIRME : certificat de specialisation %s (annuaire de l'Ordre des avocats de Rennes)"
                            % ", ".join(a["specialites"]),
            "date_creation": "", "tranche_effectif": "",
            "telephone_source": "annuaire de l'Ordre des avocats de Rennes %s" % a["fiche"] if a.get("telephone") else "",
            "email_source": "annuaire de l'Ordre des avocats de Rennes %s" % a["fiche"] if a.get("email") else "",
            "email_note": "", "alerte": "vague 9 ; avocat inscrit a l'Ordre (inscription %s), cabinet non rapproche "
                                        "de SIRENE" % a.get("inscription", "?"),
            "siret": "", "fiche": a["fiche"]})
        n += 1
    print("%s : avocats ajoutes depuis l'Ordre : %d" % (metier, n))


# Codes NAF fourre-tout (milliers d'etablissements, BODACC rarement parlant) :
# la preuve vient du nom, de la fiche Google Maps ou du site. Psychologues : RPPS.
SANS_BODACC = {"conciergerie-entreprise", "cybersecurite", "daf-externalise", "securite-incendie", "maitre-oeuvre",
               "psychologue"}


def bodacc():
    """Activite declaree au BODACC pour les candidats sans preuve par le nom :
    caches des vagues precedentes d'abord, puis l'API pour les SIREN manquants."""
    from . import activite_bodacc as AB
    bod = {}
    for f in sorted(os.listdir(V.CACHE)):
        if re.match(r"v\d+b?_bodacc\.json$", f) and f != "v9_bodacc.json":
            bod.update(json.load(io.open(os.path.join(V.CACHE, f), encoding="utf-8")))
    p = os.path.join(V.CACHE, "v9_bodacc.json")
    if os.path.exists(p):
        bod.update(json.load(io.open(p, encoding="utf-8")))
    from .store import Store
    store = Store()
    sel = json.load(io.open(os.path.join(V.CACHE, "v9_selection.json"), encoding="utf-8"))
    besoin = []
    for c in sel:
        if c["siren"] in bod or c["metier"] in SANS_BODACC:
            continue
        e = store.cx.execute("SELECT nom, enseigne FROM etablissement WHERE siret=?", (c["siret"],)).fetchone()
        if not re.search(V.PREUVES[c["metier"]], _plat("%s %s" % (e["nom"], e["enseigne"] or ""))):
            besoin.append(c["siren"])
    besoin = sorted(set(besoin))
    print("SIREN a interroger : %d" % len(besoin))
    for i, siren in enumerate(besoin):
        try:
            bod[siren] = [t for _, t in AB.enonces(siren)]
        except Exception as e:  # noqa: BLE001 - l'API coupe parfois : on reprendra
            print("  erreur", siren, e)
            continue
        if i % 100 == 99:
            io.open(p, "w", encoding="utf-8").write(json.dumps(bod, ensure_ascii=False))
            print("  %d / %d" % (i + 1, len(besoin)), flush=True)
    io.open(p, "w", encoding="utf-8").write(json.dumps(bod, ensure_ascii=False))


def _commune(lat, lon):
    """Commune et code postal d'un point (Base Adresse Nationale, geocodage inverse)."""
    from . import sources as S
    for base in ("https://data.geopf.fr/geocodage/reverse", "https://api-adresse.data.gouv.fr/reverse/"):
        d = S._json(base + "?lon=%s&lat=%s&limit=1" % (lon, lat)) or {}
        f = (d.get("features") or [{}])[0].get("properties") or {}
        if f.get("city"):
            return f["city"].upper(), f.get("postcode") or ""
    return "", ""


def maps_seules():
    """Apres avocats() : metiers sous leur plafond completes par des fiches Google
    Maps sans etablissement SIRENE rapproche (souvent un independant immatricule a
    son nom). Metier prouve par la categorie de la fiche ; email lu sur le site.
    Alerte : SIRET a verifier. Reseaux et grands groupes ecartes."""
    from . import sources as S
    lignes, champs = _lire()
    res = json.load(io.open(os.path.join(V.CACHE, "v9_maps.json"), encoding="utf-8"))
    pe = os.path.join(V.CACHE, "vague9_emails.json")
    emails = set(json.load(io.open(pe, encoding="utf-8"))) if os.path.exists(pe) else set()
    bilan = {}
    for m in V.METIERS:
        L = [r for r in lignes if r["metier"] == m and (r["email"] or r["telephone"])]
        manque = PLAFOND[m] - len(L)
        if manque <= 0:
            continue
        noms = {_nom(r["nom"]) for r in lignes} | {_nom(r["enseigne"]) for r in lignes if r["enseigne"]}
        tels = {_tel(r["telephone"]) for r in lignes if r["telephone"]}
        contre = V.CONTRE.get(m)
        cands = []
        for f in res:
            if f["metier"] != m or f["siret"] or not f["telephone"] and not f.get("site"):
                continue
            cat, nom = _plat(f["categorie"]), _plat(f["nom"])
            if not re.search(V.PREUVES[m], cat) or (contre and (re.search(contre, cat) or re.search(contre, nom))):
                continue
            if V.RESEAUX.search(nom) or V.GROUPES_SANS_FRANCHISE.search(nom) or \
                    (m in V.RESEAUX_METIER and re.search(V.RESEAUX_METIER[m], nom)):
                continue
            if _nom(f["nom"]) in noms or (f["telephone"] and _tel(f["telephone"]) in tels):
                continue
            cands.append(f)
        cands.sort(key=lambda f: f["km_bruz"])
        n = 0
        for f in cands:
            if n >= manque:
                break
            commune, cp = _commune(f["lat"], f["lon"])
            site = f.get("site") or ""
            if re.search(r"google\.|facebook\.|instagram\.|pagesjaunes|linkedin", site):
                site = ""
            trouves, page = S.emails_du_site(site) if site else ([], "")
            em = (trouves[0] if trouves else "").lower()
            src_maps = "fiche Google Maps 06/12/2026 %s" % f["fiche"][:160]
            lignes.append({
                "metier": m, "nom": f["nom"], "enseigne": "", "dirigeants": "",
                "adresse": ("%s %s %s" % (f["rue"], cp, commune)).strip(), "commune": commune,
                "telephone": f["telephone"], "email": em, "site_web": site,
                "verif_metier": "CONFIRME : categorie de la fiche Google Maps (%s)" % f["categorie"],
                "date_creation": "", "tranche_effectif": "",
                "telephone_source": src_maps if f["telephone"] else "",
                "email_source": ("site officiel %s (site_officiel)" % page) if em else "",
                "email_note": "", "siret": "", "fiche": f["fiche"][:200],
                "alerte": "vague 9 ; fiche Google Maps sans etablissement SIRENE rapproche : verifier l'immatriculation"})
            if em:
                emails.add(em)
            noms.add(_nom(f["nom"]))
            n += 1
        bilan[m] = n
    _ecrire(lignes, champs)
    io.open(pe, "w", encoding="utf-8").write(json.dumps(sorted(emails), ensure_ascii=False))
    print("fiches Google Maps seules ajoutees : %s" % {k: v for k, v in bilan.items() if v})


CODES = sorted(V.COMMUNES | {V.RENNES})

if __name__ == "__main__":
    {"selection": V.selection, "verifier": verifier, "reduire": reduire, "exporter": V.exporter,
     "signaler": signaler, "avocats": avocats, "plafonner": plafonner, "classeur": V.classeur, "livrables": livrables,
     "codes": lambda: print(",".join(CODES)), "bodacc": bodacc, "maps_seules": maps_seules}[sys.argv[1]]()

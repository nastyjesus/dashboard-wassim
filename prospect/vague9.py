# -*- coding: utf-8 -*-
"""Vague 9 (brief du 06/12/2026) : metiers a creer et metiers faibles
(moins de 5 emails OK dans la base), 25 km autour de Bruz.

Source principale : fiches Google Maps (prospect.gmaps, autorise par Wassim
le 06/12/2026), rapprochees de SIRENE par la position et le nom ; registres
officiels pour les professions reglementees ; sites officiels pour l'email.

    python -m prospect.vague9 moisson       # fiches Google Maps (cache/gmaps)
    python -m prospect.vague9 rapprocher    # fiche Maps -> etablissement SIRENE
    python -m prospect.vague9 apporter      # telephone, site, preuve de metier dans la base
"""
import io
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse

from . import gmaps as G

RACINE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(RACINE, "cache")
BRUZ = (48.0247, -1.7458, 11)
RENNES = (48.1113, -1.6800, 12)

# metier -> (onglet, requetes Google Maps)
METIERS = {
    "maitre-oeuvre": ("V9. Maître d'œuvre", ["maître d'oeuvre"]),
    "architecte": ("V9. Architecte", ["architecte"]),
    "cybersecurite": ("V9. Cybersécurité", ["cybersécurité entreprise", "sécurité informatique entreprise"]),
    "conciergerie-entreprise": ("V9. Conciergerie d'entreprise", ["conciergerie d'entreprise"]),
    "daf-externalise": ("V9. DAF externalisé", ["DAF externalisé", "direction financière externalisée"]),
    "agent-immobilier": ("V9. Agent immobilier", ["agence immobilière"]),
    "assureur-iard": ("V9. Assureur IARD", ["agent général assurance", "courtier en assurance"]),
    "avocat-fiscaliste": ("V9. Avocat fiscaliste", ["avocat fiscaliste"]),
    "diagnostiqueur-immobilier": ("V9. Diagnostiqueur", ["diagnostic immobilier"]),
    "negociateur-entreprise": ("V9. Immobilier d'entreprise", ["immobilier d'entreprise", "cession fonds de commerce"]),
    "geometre-expert": ("V9. Géomètre", ["géomètre expert"]),
    "constructeur-maisons": ("V9. Constructeur maisons", ["constructeur maison individuelle"]),
    "pac-climatisation": ("V9. PAC-climatisation", ["installateur pompe à chaleur", "climatisation installateur"]),
    "couvreur": ("V9. Couvreur-charpentier", ["couvreur", "charpentier"]),
    "carreleur": ("V9. Carreleur", ["carreleur"]),
    "revetement-sol": ("V9. Revêtement de sol", ["revêtement de sol", "parqueteur"]),
    "cheminees-poeles": ("V9. Cheminées-poêles", ["poêle à bois granulés"]),
    "piscine-spa": ("V9. Piscine-spa", ["pisciniste"]),
    "cuisiniste": ("V9. Cuisiniste-SDB", ["cuisiniste", "rénovation salle de bain"]),
    "laveur-vitres": ("V9. Laveur de vitres", ["nettoyage de vitres"]),
    "paie-rh": ("V9. Paie-RH", ["gestion de la paie externalisée"]),
    "avocat-droit-travail": ("V9. Avocat droit du travail", ["avocat droit du travail"]),
    "telephonie": ("V9. Téléphonie pro", ["téléphonie entreprise"]),
    "location-materiel": ("V9. Location matériel", ["location matériel BTP"]),
    "banque-pro": ("V9. Banque pro", ["banque professionnels entreprises"]),
    "demenageur": ("V9. Déménageur", ["déménageur"]),
    "securite-incendie": ("V9. Sécurité incendie", ["sécurité incendie extincteurs"]),
    "psychologue": ("V9. Psychologue", ["psychologue"]),
    "concession-vl": ("V9. Concession VL", ["concessionnaire automobile"]),
}


def moisson():
    bilan = {}
    for m, (_, reqs) in METIERS.items():
        n = 0
        for q in reqs:
            for lat, lon, z in (BRUZ, RENNES):
                try:
                    n += len(G.chercher(q, lat, lon, z))
                except G.Bloque as e:
                    print("ARRET : Google bloque (%s)" % e, flush=True)
                    io.open(os.path.join(CACHE, "v9_moisson.json"), "w", encoding="utf-8").write(json.dumps(bilan))
                    return 3
                time.sleep(3)
        bilan[m] = n
        print("  %-26s %4d fiches" % (m, n), flush=True)
    io.open(os.path.join(CACHE, "v9_moisson.json"), "w", encoding="utf-8").write(json.dumps(bilan))
    return 0


# ------------------------------------------------------------ rapprochement
DATE = "06/12/2026"
RAYON_KM = 25.0
GENERIQUES = set("""sarl sas sasu eurl sci snc scp selarl selas aarpi eirl ei earl the les des aux une pour avec sur
et de du la le en cabinet agence agences entreprise entreprises societe groupe services service conseil conseils
bretagne rennes bruz france ouest atlantique sud nord est ille vilaine metropole pays saint sainte
architecte architectes architecture archi atelier ateliers studio bureau etudes etude expert experts expertise
immobilier immobiliere immo transaction transactions assurance assurances assureur courtage courtier agent general
diagnostic diagnostics diagnostiqueur immobiliers geometre geometres topographie maisons maison construction constructeur
couverture couvreur charpente charpentier toiture carrelage carreleur sols sol parquet revetement revetements poeles poele
cheminee cheminees piscine piscines spa spas cuisine cuisines salle bain bains cuisiniste vitres vitre nettoyage proprete
paie gestion avocat avocats droit telephonie telecom location materiel materiels banque credit demenagement demenageur
demenagements incendie securite extincteurs psychologue psychologues automobile automobiles auto autos garage concession
maitre oeuvre cyber informatique conciergerie daf finance financiere chauffage climatisation pompe chaleur""".split())


def _plat(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _jetons(s):
    return {m for m in _plat(s).split() if len(m) >= 3 and m not in GENERIQUES and not m.isdigit()}


def _km(a, b, c, d):
    if None in (a, b, c, d):
        return 999.0
    x, y = math.radians(a), math.radians(c)
    h = math.sin((y - x) / 2) ** 2 + math.cos(x) * math.cos(y) * math.sin(math.radians(d - b) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def _rue(s):
    # Les icones de Google (zone d'usage prive Unicode) se glissent dans le texte.
    return re.sub(r"[-]", "", s or "").strip(" ·")


def fiches_maps():
    """metier -> fiches Maps dedoublonnees (par lien de fiche), dans les 25 km de Bruz."""
    out = {}
    for m, (_, reqs) in METIERS.items():
        vus, L = set(), []
        for q in reqs:
            for lat, lon, z in (BRUZ, RENNES):
                p = os.path.join(G.CACHE, re.sub(r"[^a-z0-9]+", "_", q.lower()) + "_%.3f_%.3f_%d.json" % (lat, lon, z))
                if not os.path.exists(p):
                    continue
                for f in json.load(io.open(p, encoding="utf-8")):
                    if f["fiche"] in vus:
                        continue
                    vus.add(f["fiche"])
                    f["rue"] = _rue(f["rue"])
                    f["requete"] = q
                    f["km_bruz"] = round(_km(BRUZ[0], BRUZ[1], f["lat"], f["lon"]), 1)
                    L.append(f)
        out[m] = L
    return out


def _meilleur(f, candidats):
    """Etablissement le plus probable : nom commun (jeton significatif) et proximite."""
    jm = _jetons(f["nom"])
    if not jm:
        return None, 0
    best, score = None, 0
    for e, km in candidats:
        je = _jetons("%s %s %s" % (e["nom"], e["enseigne"] or "", e["dirigeants"] or ""))
        commun = jm & je
        # Un seul mot commun ne suffit que si c'est tout le nom Maps, ou a la meme adresse.
        if not commun or not (jm <= je or len(commun) >= 2 or km < 0.08):
            continue
        sc = len(commun) * 10 - km * 4
        if sc > score:
            best, score = e, sc
    return best, score


def rapprocher():
    from .store import Store
    store = Store()
    lignes = store.cx.execute("SELECT siret, siren, nom, enseigne, dirigeants, latitude, longitude, code_commune "
                              "FROM etablissement WHERE latitude IS NOT NULL").fetchall()
    grille = {}
    for e in lignes:
        grille.setdefault((round(e["latitude"], 2), round(e["longitude"], 2)), []).append(e)
    res, bilan = [], {}
    for m, L in fiches_maps().items():
        n = {"maps": len(L), "hors_zone": 0, "base": 0, "api": 0, "sans": 0}
        for f in L:
            f["metier"] = m
            if f["km_bruz"] > RAYON_KM:
                n["hors_zone"] += 1
                continue
            cands = []
            for dy in (-0.01, 0, 0.01):
                for dx in (-0.01, 0, 0.01):
                    for e in grille.get((round(f["lat"] + dy, 2), round(f["lon"] + dx, 2)), []):
                        km = _km(f["lat"], f["lon"], e["latitude"], e["longitude"])
                        if km <= 0.6:
                            cands.append((e, km))
            e, _ = _meilleur(f, cands)
            if e:
                f["siret"], f["rapprochement"] = e["siret"], "base locale (meme nom, a %d m)" % (
                    1000 * _km(f["lat"], f["lon"], e["latitude"], e["longitude"]))
                n["base"] += 1
            else:
                f["siret"] = ""
                n["sans"] += 1
            res.append(f)
        bilan[m] = n
    io.open(os.path.join(CACHE, "v9_maps.json"), "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, indent=0))
    for m, n in bilan.items():
        print("  %-26s maps %4d  hors zone %3d  rapprochees %3d  sans %3d" % (m, n["maps"], n["hors_zone"], n["base"], n["sans"]))


API = "https://recherche-entreprises.api.gouv.fr/search"


def chercher_api():
    """Fiches Maps non rapprochees : recherche par nom dans l'Ille-et-Vilaine,
    gardee seulement si un etablissement actif est a moins de 600 m de la fiche."""
    from . import sources as S
    from .store import Store
    store = Store()
    p = os.path.join(CACHE, "v9_maps.json")
    res = json.load(io.open(p, encoding="utf-8"))
    n = 0
    for f in res:
        if f["siret"] or f.get("api_vu"):
            continue
        f["api_vu"] = 1
        q = " ".join(sorted(_jetons(f["nom"]), key=len, reverse=True)[:4])
        if not q:
            continue
        d = S._json(API + "?" + urllib.parse.urlencode({"q": q, "departement": "35", "per_page": 10})) or {}
        time.sleep(0.2)
        best = None
        for ent in d.get("results") or []:
            for et in ent.get("matching_etablissements") or []:
                if et.get("etat_administratif") != "A":
                    continue
                try:
                    km = _km(f["lat"], f["lon"], float(et["latitude"]), float(et["longitude"]))
                except (TypeError, ValueError, KeyError):
                    continue
                je = _jetons("%s %s" % (ent.get("nom_complet") or "", " ".join(et.get("liste_enseignes") or [])))
                jm = _jetons(f["nom"])
                if km <= 0.6 and jm and (jm <= je or len(jm & je) >= 2) and (best is None or km < best[2]):
                    best = (ent, et, km)
        if not best:
            continue
        ent, et, km = best
        dirs = []
        for x in (ent.get("dirigeants") or [])[:3]:
            if x.get("type_dirigeant") == "personne physique":
                dirs.append(("%s %s" % (x.get("prenoms") or "", x.get("nom") or "")).strip())
            elif x.get("denomination"):
                dirs.append(x["denomination"])
        store.poser_etablissement({
            "siret": et["siret"], "siren": ent.get("siren"), "nom": ent.get("nom_complet") or "",
            "enseigne": " ".join(et.get("liste_enseignes") or []), "dirigeants": " ; ".join(dirs),
            "naf": et.get("activite_principale") or ent.get("activite_principale") or "", "metier": f["metier"],
            "adresse": et.get("adresse") or "", "code_postal": et.get("code_postal") or "",
            "commune": et.get("libelle_commune") or "", "code_commune": et.get("commune") or "",
            "latitude": float(et["latitude"]), "longitude": float(et["longitude"]),
            "date_creation": et.get("date_creation") or "", "tranche_effectif": et.get("tranche_effectif_salarie") or "",
            "categorie": ent.get("categorie_entreprise") or "", "est_siege": 1 if et.get("est_siege") else 0})
        f["siret"], f["rapprochement"] = et["siret"], "recherche-entreprises (meme nom, a %d m)" % (1000 * km)
        n += 1
        if n % 25 == 0:
            store.cx.commit()
            io.open(p, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, indent=0))
    store.cx.commit()
    io.open(p, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, indent=0))
    print("rapprochees par l'API : %d ; restent sans SIRET : %d" % (n, sum(1 for f in res if not f["siret"])))


def apporter():
    """Fiches rapprochees : candidature au metier, telephone et site (confiance annuaire)."""
    from .store import Store
    store = Store()
    res = json.load(io.open(os.path.join(CACHE, "v9_maps.json"), encoding="utf-8"))
    preuve, n = {}, {"cand": 0, "tel": 0, "site": 0}
    for f in res:
        if not f["siret"]:
            continue
        src = "fiche Google Maps %s (%s)" % (DATE, f["fiche"][:160])
        store.poser_candidature(f["siret"], f["metier"])
        n["cand"] += 1
        if f["telephone"] and store.poser_valeur(f["siret"], "telephone", f["telephone"], src, "annuaire"):
            n["tel"] += 1
        site = f.get("site") or ""
        if site and not re.search(r"google\.|facebook\.|instagram\.|pagesjaunes|linkedin|wix\.com/|business\.site", site):
            if store.poser_valeur(f["siret"], "site_web", site, src, "annuaire"):
                n["site"] += 1
        preuve.setdefault(f["siret"] + "|" + f["metier"], f["categorie"])
    store.cx.commit()
    io.open(os.path.join(CACHE, "v9_maps_preuve.json"), "w", encoding="utf-8").write(json.dumps(preuve, ensure_ascii=False))
    print("apports Maps : %s" % n)


def _par_cp(store, metier):
    """Etablissements deja candidats a ce metier, par code postal."""
    par_cp = {}
    for e in store.cx.execute("SELECT siret, nom, enseigne, dirigeants, code_postal FROM etablissement "
                              "WHERE metier=? OR siret IN (SELECT siret FROM candidature WHERE metier=?)",
                              (metier, metier)).fetchall():
        par_cp.setdefault(e["code_postal"], []).append(e)
    return par_cp


def _siret_pour(store, par_cp, nom, cp, metier):
    """SIRET d'un nom de registre : base locale (meme code postal, nom commun),
    sinon recherche-entreprises (nom + code postal). ("", "") si rien."""
    from . import sources as S
    js = _jetons(nom)
    if not js:
        return "", ""
    # Tous les mots distinctifs du nom du registre doivent se retrouver (homonymes).
    for e in par_cp.get(cp, []):
        if js <= _jetons("%s %s %s" % (e["nom"], e["enseigne"] or "", e["dirigeants"] or "")):
            return e["siret"], "base"
    r = S._json(API + "?" + urllib.parse.urlencode({"q": " ".join(sorted(js, key=len, reverse=True)[:4]),
                                                     "code_postal": cp, "per_page": 5})) or {}
    time.sleep(0.2)
    for ent in r.get("results") or []:
        ets = [et for et in ent.get("matching_etablissements") or []
               if et.get("etat_administratif") == "A" and et.get("code_postal") == cp]
        if not ets or not js <= _jetons("%s %s %s" % (ent.get("nom_complet") or "", " ".join(ets[0].get("liste_enseignes") or []),
                                                    " ".join("%s %s" % (x.get("prenoms") or "", x.get("nom") or "") for x in ent.get("dirigeants") or []))):
            continue
        et = ets[0]
        dirs = [("%s %s" % (x.get("prenoms") or "", x.get("nom") or "")).strip() for x in (ent.get("dirigeants") or [])[:3]
                if x.get("type_dirigeant") == "personne physique"]
        store.poser_etablissement({
            "siret": et["siret"], "siren": ent.get("siren"), "nom": ent.get("nom_complet") or "",
            "enseigne": " ".join(et.get("liste_enseignes") or []), "dirigeants": " ; ".join(dirs),
            "naf": et.get("activite_principale") or "", "metier": metier,
            "adresse": et.get("adresse") or "", "code_postal": cp, "commune": et.get("libelle_commune") or "",
            "code_commune": et.get("commune") or "",
            "latitude": float(et["latitude"]) if et.get("latitude") else None,
            "longitude": float(et["longitude"]) if et.get("longitude") else None,
            "date_creation": et.get("date_creation") or "", "tranche_effectif": et.get("tranche_effectif_salarie") or "",
            "categorie": ent.get("categorie_entreprise") or "", "est_siege": 1 if et.get("est_siege") else 0})
        par_cp.setdefault(cp, []).append({"siret": et["siret"], "nom": ent.get("nom_complet") or "",
                                          "enseigne": " ".join(et.get("liste_enseignes") or []),
                                          "dirigeants": " ; ".join(dirs), "code_postal": cp})
        return et["siret"], "api"
    return "", ""


SRC_ARCHI = "tableau de l'Ordre des architectes (annuaire.architectes.org, releve du 06/12/2026)"


def architectes():
    """Architectes liberaux, associes et societes du Tableau de l'Ordre (cache de
    prospect.ordre_architectes) -> etablissement SIRENE ; telephone et site."""
    from .store import Store
    store = Store()
    d = json.load(io.open(os.path.join(CACHE, "ordre_architectes.json"), encoding="utf-8"))
    par_cp = _par_cp(store, "architecte")
    preuve, n = {}, {"inscrits": len(d), "base": 0, "api": 0, "sans": 0}
    for k, a in sorted(d.items()):
        cp = (a.get("postal_code") or "")[:5]
        nom = a.get("firm") or ("%s %s" % (a.get("firstname") or "", a.get("name") or "")).strip()
        siret, ou = _siret_pour(store, par_cp, nom, cp, "architecte")
        if not siret and a.get("firm"):
            siret, ou = _siret_pour(store, par_cp, "%s %s" % (a.get("firstname") or "", a.get("name") or ""), cp, "architecte")
        if not siret:
            n["sans"] += 1
            continue
        n[ou] += 1
        store.poser_candidature(siret, "architecte")
        tel = re.sub(r"\D", "", a.get("phone") or "")
        if len(tel) == 10:
            store.poser_valeur(siret, "telephone", "%s %s %s %s %s" % (tel[:2], tel[2:4], tel[4:6], tel[6:8], tel[8:]), SRC_ARCHI, "registre")
        if a.get("website"):
            store.poser_valeur(siret, "site_web", a["website"], SRC_ARCHI, "registre")
        preuve.setdefault(siret, "%s : %s (%s)" % (SRC_ARCHI, nom, a.get("exercise_mode") or a.get("type") or "inscrit"))
    store.cx.commit()
    io.open(os.path.join(CACHE, "v9_archi_preuve.json"), "w", encoding="utf-8").write(json.dumps(preuve, ensure_ascii=False))
    print("architectes de l'Ordre : %s" % n)


# ------------------------------------------------------------ registres
REG_DIAG = os.path.join(CACHE, "registres", "diagnostiqueurs.csv")
SRC_DIAG = "annuaire des diagnostiqueurs immobiliers certifies (ministere, data.gouv, maj 05/12/2026)"


def diagnostiqueurs():
    """Societes du registre dans la zone -> etablissement SIRENE (base locale, sinon API
    par nom + code postal) ; telephone et email du registre (confiance registre),
    preuve du metier pour la verification."""
    import csv
    from . import sources as S
    from .store import Store
    from .ordre_architectes import CPS
    store = Store()
    t = io.open(REG_DIAG, "rb").read().decode("utf-8", "replace")
    soc = {}
    for x in csv.DictReader(io.StringIO(t), delimiter=";"):
        if x["CP"][:5] not in CPS or not x["Societe"].strip():
            continue
        k = (_plat(x["Societe"]), x["CP"][:5])
        d = soc.setdefault(k, {"societe": x["Societe"].strip(), "cp": x["CP"][:5], "ville": x["Ville"].strip(),
                                "adresse": x["Adresse"].strip(), "tels": [], "emails": [], "personnes": set(), "certifs": set()})
        for tel in (x["Tel1"], x["Tel2"]):
            tel = re.sub(r"\D", "", tel or "")
            if len(tel) == 10 and tel not in d["tels"]:
                d["tels"].append(tel)
        em = (x["email"] or "").strip().lower()
        if "@" in em and em not in d["emails"]:
            d["emails"].append(em)
        d["personnes"].add(("%s %s" % (x["Prenom"], x["Nom"])).strip())
        d["certifs"].add(x["Type de certificat"])
    par_cp = _par_cp(store, "diagnostiqueur-immobilier")
    preuve, n = {}, {"societes": len(soc), "base": 0, "api": 0, "sans": 0}
    for (_, cp), d in sorted(soc.items()):
        siret, ou = _siret_pour(store, par_cp, d["societe"], cp, "diagnostiqueur-immobilier")
        if siret:
            n[ou] += 1
        if not siret:
            n["sans"] += 1
            continue
        store.poser_candidature(siret, "diagnostiqueur-immobilier")
        for tel in d["tels"][:2]:
            store.poser_valeur(siret, "telephone", "%s %s %s %s %s" % (tel[:2], tel[2:4], tel[4:6], tel[6:8], tel[8:]), SRC_DIAG, "registre")
        for em in d["emails"][:2]:
            store.poser_valeur(siret, "email", em, SRC_DIAG, "registre",
                               note="email declare au registre, a confirmer sur le site")
        preuve[siret] = "%s ; %d diagnostiqueur(s) certifie(s) : %s" % (SRC_DIAG, len(d["personnes"]), ", ".join(sorted(d["certifs"]))[:120])
    store.cx.commit()
    io.open(os.path.join(CACHE, "v9_diag_preuve.json"), "w", encoding="utf-8").write(json.dumps(preuve, ensure_ascii=False))
    print("diagnostiqueurs du registre : %s" % n)


if __name__ == "__main__":
    sys.exit({"moisson": moisson, "rapprocher": rapprocher, "api": chercher_api,
              "apporter": apporter, "diagnostiqueurs": diagnostiqueurs, "architectes": architectes}[sys.argv[1]]())

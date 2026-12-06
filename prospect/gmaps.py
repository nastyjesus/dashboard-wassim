# -*- coding: utf-8 -*-
"""Liste les fiches Google Maps d'une recherche (metier autour d'un point),
via agent-browser (navigateur pilote, session dediee).

Autorise par Wassim le 06/12/2026 pour le sourcing BNI (donnees non
revendues). Rythme modere ; si Google affiche une verification « robot » ou
un CAPTCHA, on s'arrete (sortie 3) : jamais de contournement.

Chaque fiche de la liste donne : nom, categorie, rue, telephone, site,
coordonnees (dans l'URL de la fiche). Resultats mis en cache par requete.

    python -m prospect.gmaps "architecte" 48.0247 -1.7458 11
"""
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse

RACINE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(RACINE, "cache", "gmaps")
SESSION = "v9maps"
ENV = dict(os.environ, AGENT_BROWSER_SESSION=SESSION)
import shutil
EXE = os.path.join(os.environ.get("APPDATA", ""), "npm", "node_modules", "agent-browser", "bin", "agent-browser-win32-x64.exe")
if not os.path.exists(EXE):
    EXE = shutil.which("agent-browser")

EXTRAIRE = r"""(()=>{const f=document.querySelector('div[role=feed]');if(!f)return null;
return [...f.querySelectorAll('div.Nv2PK')].map(c=>{const a=c.querySelector('a.hfpxzc');
const w=c.querySelector('a[data-value="Site Web"],a.lcr4fd');
return {nom:a?a.getAttribute('aria-label'):'',url:a?a.href:'',site:w?w.href:'',
texte:c.innerText.replace(/\n+/g,' | ')}})})()"""
DEFILER = r"""(()=>{const f=document.querySelector('div[role=feed]');if(!f)return -1;f.scrollBy(0,4000);
return [f.querySelectorAll('div.Nv2PK').length, /fin de la liste/i.test(f.innerText)]})()"""
REFUSER = r"""(()=>{const b=[...document.querySelectorAll('button')].find(x=>/Tout refuser/.test(x.innerText));
if(b){b.click();return true}return false})()"""


class Bloque(Exception):
    pass


def _ab(*args, timeout=60):
    r = subprocess.run([EXE, *args], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", env=ENV, timeout=timeout)
    return r.stdout.strip()


def _eval(js):
    out = _ab("eval", js)
    try:
        return json.loads(out)
    except ValueError:
        return None


def _verifier_page():
    url = _ab("get", "url")
    if "consent.google" in url:
        _eval(REFUSER)
        time.sleep(3)
        url = _ab("get", "url")
    if "/sorry/" in url or "recaptcha" in url.lower():
        raise Bloque(url)
    return url


def _fiche(c):
    t = c["texte"]
    m = re.search(r"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)", c["url"])
    tel = re.search(r"(?<!\d)(0[1-9](?:[ .]?\d{2}){4})(?!\d)", t)
    parts = [p.strip() for p in t.split("|")]
    cat, rue = "", ""
    for p in parts:
        if " · " in p and not re.search(r"Ouvert|Fermé|Ouvre", p):
            cat, _, rue = p.partition(" · ")
            break
    avis = re.search(r"\|\s*(\d,\d)\s*\|", t)
    nb = re.search(r"\((\d[\d\s ]*)\)", t)
    return {"nom": c["nom"], "categorie": cat.strip(), "rue": rue.strip(), "telephone": tel.group(1) if tel else "",
            "site": c["site"], "lat": float(m.group(1)) if m else None, "lon": float(m.group(2)) if m else None,
            "note": avis.group(1) if avis else "", "fiche": c["url"].split("?")[0]}


def chercher(requete, lat, lon, zoom=11, maxi=120):
    os.makedirs(CACHE, exist_ok=True)
    cle = re.sub(r"[^a-z0-9]+", "_", requete.lower()) + "_%.3f_%.3f_%d.json" % (lat, lon, zoom)
    p = os.path.join(CACHE, cle)
    if os.path.exists(p):
        return json.load(io.open(p, encoding="utf-8"))
    url = "https://www.google.com/maps/search/%s/@%s,%s,%sz?hl=fr" % (urllib.parse.quote_plus(requete), lat, lon, zoom)
    _ab("open", url, timeout=90)
    time.sleep(4)
    _verifier_page()
    vu, stable = 0, 0
    for _ in range(40):
        r = _eval(DEFILER)
        if r == -1 or r is None:
            # Une seule fiche : Google ouvre directement le lieu.
            break
        n, fin = r
        if fin or n >= maxi:
            break
        stable = stable + 1 if n == vu else 0
        if stable >= 3:
            break
        vu = n
        time.sleep(1.8)
    cartes = _eval(EXTRAIRE) or []
    res = [_fiche(c) for c in cartes if c.get("nom")]
    io.open(p, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, indent=0))
    return res


if __name__ == "__main__":
    try:
        r = chercher(sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4]) if len(sys.argv) > 4 else 11)
    except Bloque as e:
        print("BLOQUE", e)
        sys.exit(3)
    for x in r[:5]:
        print(x)
    print(len(r), "fiches")

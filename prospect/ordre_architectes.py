# -*- coding: utf-8 -*-
"""Tableau de l'Ordre des architectes (annuaire.architectes.org) : registre
officiel. Client genere par reverse-api-engineer le 06/12/2026
(cache/rae/scripts/fr_architectes_annuaire/api_client.py), utilise ici sur
les codes postaux de la zone. Seuls les liberaux, associes et societes sont
gardes (pas les salaries ni les agents publics). Cache : cache/ordre_architectes.json.

    python -m prospect.ordre_architectes
"""
import importlib.util
import io
import json
import os
import sys
import time

RACINE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(RACINE, "cache", "rae", "scripts", "fr_architectes_annuaire", "api_client.py")
CACHE = os.path.join(RACINE, "cache", "ordre_architectes.json")
CPS = ("35000 35131 35132 35135 35136 35137 35150 35160 35170 35200 35230 35235 35250 35310 35320 35330 "
       "35380 35410 35470 35480 35510 35520 35530 35550 35580 35590 35690 35700 35740 35750 35760 35770 "
       "35830 35850 35890").split()


def _client():
    spec = importlib.util.spec_from_file_location("archi_client", CLIENT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main():
    A = _client()
    res = json.load(io.open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}
    s = A.create_session()
    for cp in CPS:
        for mode in ("1", "2", "100"):          # liberal, associe, societe
            try:
                L = A.search_architects(s, postal_code=cp, exercise_mode=mode)
            except ValueError:
                print("  trop de resultats", cp, mode, flush=True)
                continue
            except Exception as e:
                print("  erreur", cp, mode, e, flush=True)
                continue
            for x in L:
                k = "%s/%s" % (x["type"], x["id"])
                if k in res:
                    continue
                try:
                    d = A._fetch_detail(s, x["detail_url"])
                except Exception as e:
                    print("  detail KO", k, e, flush=True)
                    continue
                d["cle"], d["cp_recherche"] = k, cp
                res[k] = d
                time.sleep(0.8)
            time.sleep(1)
        io.open(CACHE, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, indent=0))
        print("  %s : %d fiches au total" % (cp, len(res)), flush=True)


if __name__ == "__main__":
    sys.exit(main())

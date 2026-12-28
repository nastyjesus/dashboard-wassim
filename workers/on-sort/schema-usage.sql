-- Compteur d'usage de Papa Parfait : des totaux par jour, jamais une ligne par
-- visiteur. Aucun identifiant, aucune adresse IP, aucune heure.
-- Rejoué à chaque déploiement (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS usage_jour (
  jour      TEXT NOT NULL,             -- AAAA-MM-JJ, heure de Paris
  evt       TEXT NOT NULL,             -- app_ouverte | top_affiche | sortie_gardee | compte_cree
  ville     TEXT NOT NULL DEFAULT '',  -- id d'une ville ouverte, '' si inconnue
  source    TEXT NOT NULL DEFAULT '',  -- utm_source
  support   TEXT NOT NULL DEFAULT '',  -- utm_medium
  campagne  TEXT NOT NULL DEFAULT '',  -- utm_campaign
  contenu   TEXT NOT NULL DEFAULT '',  -- utm_content
  robot     INTEGER NOT NULL DEFAULT 0,
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, evt, ville, source, support, campagne, contenu, robot)
) WITHOUT ROWID;

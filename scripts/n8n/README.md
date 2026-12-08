# n8n — agents IA et automatisations

Installé le 08/12/2026 sur le VPS Hetzner MyEFarm (le même que Twenty CRM).

- **URL** : https://n8n.myefarm.net
- **Version** : n8n 3.5.4 (Community, auto-hébergée, gratuite)
- **Serveur** : `/opt/n8n` (copie de la config ici : `docker-compose.yml`, `nginx-n8n.myefarm.net.conf`)
- **Données** : base SQLite dans le volume Docker `n8n_n8n_data` (workflows, identifiants chiffrés)
- **Clé de chiffrement** : `/opt/n8n/.env` (`N8N_ENCRYPTION_KEY`, root, 600). **Ne jamais la perdre** :
  sans elle, les identifiants enregistrés dans n8n sont illisibles après une restauration.
- **Réseau** : conteneur publié sur `127.0.0.1:5678` uniquement, exposé par nginx + Let's Encrypt (certbot, renouvellement auto).
- **DNS** : enregistrement A `n8n` → `91.99.141.39` dans la zone myefarm.net (cPanel o2switch, serveur nefertum).
- **Limites** : `mem_limit: 1g` (RAM partagée avec Twenty) ; historique d'exécutions purgé après 14 jours.
- Télémétrie et personnalisation n8n désactivées.

## Commandes utiles (SSH root, clé `~/.ssh/hetzner_myefarm`)

```bash
cd /opt/n8n
docker compose logs -f --tail 50      # journaux
docker compose restart                # redémarrer
```

**Mettre à jour** : changer le tag `3.5.4` dans `/opt/n8n/docker-compose.yml`, puis
`docker compose pull && docker compose up -d`. Lire les notes de version avant un saut de version majeure.

**Sauvegarder** :

```bash
docker run --rm -v n8n_n8n_data:/data -v /root:/backup alpine \
  tar czf /backup/n8n-data-$(date +%F).tgz -C /data .
```

(Garder aussi une copie de `/opt/n8n/.env`.)

## Points connus

- Avertissement au démarrage : le « task runner » interne est déprécié. Les nœuds Code JavaScript
  fonctionnent ; Python n'est pas disponible. Passer en mode externe demande un 2e conteneur (RAM).
- Pour brancher Claude : dans n8n, Credentials → Anthropic, coller une clé API Anthropic
  (à saisir par Wassim, jamais dans ce dépôt).

// L'écran cœur — charte « Cockpit clair ». Bandeau instrument (QG, météo,
// enfant), hero « ON SORT ? », puis le panneau GO (préférée) et le top numéroté.
// Trois choses tiennent la promesse « ta sortie en quelques secondes » :
// aucun compte demandé, un repli quand la zone ne rend rien, et l'étoile qui
// garde une sortie tout de suite.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { couleurs, espace, police, typo, cadre, rayon } from '../theme.js';
import { Chip, Section, Strip, Bouton } from '../components/ui.js';
import { CarteSortie } from '../components/CarteSortie.js';
import { chargerTop } from '../api.js';
import { optionsDates, libelleLong } from '../dates.js';
import {
  villeParId, villesProches, villeLaPlusProche, RAYON_DEFAUT_KM, RAYONS_KM, LIEN_APP,
} from '../config.js';
import { lireEcartees, ecarter, reprendre, cleEcartee } from '../retours.js';
import { cleFavori } from '../favoris.js';
import { mesurer } from '../mesure.js';
import { compterUsage } from '../usage.js';
import { localiser } from '../position.js';

// L'accueil n'attend pas un GPS lent : passé ce délai, on part de la ville.
const DELAI_POSITION_MS = 5000;

function emojiMeteo(meteo) {
  if (!meteo) return '';
  if (meteo.pluie) return '🌧️';
  return meteo.code <= 1 ? '☀️' : meteo.code <= 3 ? '⛅' : '🌫️';
}

// Politique de confidentialité (exigée par Google Play dans l'app) : sur le
// web, même domaine que l'app ; en natif, la PWA publique.
const URL_CONFIDENTIALITE = Platform.OS === 'web' ? '/confidentialite' : `${LIEN_APP}/confidentialite`;

const labelAge = (a) => (a === 0 ? '< 1 an' : `${a} an${a > 1 ? 's' : ''}`);

export function Accueil({
  profil, favoris = [], invite, aCompte,
  onOuvrirDetail, onModifierProfil, onReglerProfil, onGarder, onCreerCompte, onFermerInvite,
  onDemanderCompte,
}) {
  const dates = optionsDates();
  const [dateISO, setDateISO] = useState(dates[0].dateISO);
  // Ville regardée : celle du profil par défaut, une voisine quand le papa
  // suit le repli d'une zone vide. Le profil, lui, ne bouge pas.
  const [villeVueId, setVilleVueId] = useState(profil.villeId);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState(null);
  const [data, setData] = useState(null);
  // Sorties écartées (« pas pour nous ») : elles ne reviennent plus dans le top.
  const [ecartees, setEcartees] = useState([]);
  const [derniereEcartee, setDerniereEcartee] = useState(null);
  useEffect(() => { lireEcartees().then(setEcartees); }, []);
  const rayonKm = RAYONS_KM.includes(profil.rayon) ? profil.rayon : RAYON_DEFAUT_KM;

  useEffect(() => { setVilleVueId(profil.villeId); }, [profil.villeId]);

  // « Autour de moi » : position relue à chaque ouverture, sans fenêtre de
  // permission (déjà accordée au démarrage). Le top attend cette lecture pour
  // ne pas partir deux fois ; en cas d'échec ou hors zone, la ville du profil.
  const [position, setPosition] = useState(null); // { lat, lon, ville }
  const [positionLue, setPositionLue] = useState(!profil.autour);
  useEffect(() => {
    if (!profil.autour) { setPosition(null); setPositionLue(true); return undefined; }
    let vivant = true;
    setPositionLue(false);
    localiser({ demander: false, delaiMs: DELAI_POSITION_MS })
      .then(({ lat, lon }) => {
        const proche = villeLaPlusProche(lat, lon);
        if (vivant && !proche.horsZone) setPosition({ lat, lon, ville: proche.ville });
      })
      .catch(() => {})
      .finally(() => { if (vivant) setPositionLue(true); });
    return () => { vivant = false; };
  }, [profil.autour]);

  const ville = villeParId(villeVueId);
  const villeProfil = villeParId(profil.villeId);
  const detournee = ville.id !== villeProfil.id;
  const autour = Boolean(position) && !detournee;
  // Point de départ du top : la position réelle, rattachée au département de
  // la ville ouverte la plus proche (OpenAgenda filtre par département).
  const origine = autour
    ? { lat: position.lat, lon: position.lon, dept: position.ville.dept, code: position.ville.code }
    : ville;
  const villeRepere = autour ? position.ville : ville;

  // Numéro de la dernière demande : si le papa tape « Demain » puis « Samedi »
  // avant la réponse, seule la dernière a le droit d'afficher son top (sinon
  // une réponse lente peut s'afficher sous le mauvais jour).
  const derniereDemande = useRef(0);

  const charger = useCallback(async (date) => {
    if (!positionLue) return;
    const numero = ++derniereDemande.current;
    setChargement(true);
    setErreur(null);
    try {
      const reponse = await chargerTop({
        dateISO: date, lat: origine.lat, lon: origine.lon, age: profil.age, rayonKm,
        dept: origine.dept, code: origine.code,
      });
      if (numero !== derniereDemande.current) return;
      setData(reponse);
      // Un top vide n'est pas la même information qu'un top rempli : c'est la
      // santé des zones ouvertes qui se lit là.
      mesurer(reponse?.top?.length ? 'top' : 'top-vide');
    } catch (e) {
      if (numero !== derniereDemande.current) return;
      setErreur(e.message || 'Impossible de charger les sorties. On réessaie ?');
    } finally {
      if (numero === derniereDemande.current) setChargement(false);
    }
  }, [positionLue, origine.lat, origine.lon, origine.dept, origine.code, profil.age, rayonKm]);

  useEffect(() => { charger(dateISO); }, [dateISO, charger]);

  const meteo = data?.meteo;
  // Le top sans les sorties écartées, complété par la réserve du worker.
  const clesEcartees = new Set(ecartees);
  // Une sortie sans titre (donnée incomplète du worker) ferait une carte vide.
  const top = [...(Array.isArray(data?.top) ? data.top : []), ...(Array.isArray(data?.reserve) ? data.reserve : [])]
    .filter((ev) => ev && ev.titre)
    .filter((ev) => !clesEcartees.has(cleEcartee(ev)))
    .slice(0, 5);
  const topVisible = !chargement && !erreur && top.length > 0;
  useEffect(() => { if (topVisible) compterUsage('top_affiche', villeRepere.id); }, [topVisible, villeRepere.id]);
  const rayonSuivant = RAYONS_KM.find((r) => r > rayonKm);
  const reglerRayon = (r) => { if (r !== rayonKm && onReglerProfil) onReglerProfil({ rayon: r }); };
  const clesGardees = new Set(favoris.map(cleFavori));
  const estGardee = (ev) => clesGardees.has(cleFavori(ev));
  const garder = onGarder ? (ev) => onGarder(ev, dateISO, villeRepere.id) : undefined;
  const ouvrirDetail = (ev) => onOuvrirDetail({ ...ev, villeId: villeRepere.id });

  // Repli : plutôt qu'une page vide, les villes ouvertes les plus proches.
  // En mode position, la ville du profil n'est pas une « voisine » : y aller
  // ramènerait au même top, autour de toi.
  const voisines = villesProches(villeRepere.id, 4)
    .filter(({ ville: v }) => !(position && v.id === villeProfil.id))
    .slice(0, 3);
  const ici = autour ? 'autour de toi' : `à ${ville.nom}`;

  const ecarterSortie = async (ev, motif) => {
    setEcartees(await ecarter(ev, motif, { ville: villeRepere.nom, dateISO, age: profil.age }));
    setDerniereEcartee(ev);
  };
  const annulerEcart = async () => {
    if (!derniereEcartee) return;
    setEcartees(await reprendre(derniereEcartee));
    setDerniereEcartee(null);
  };

  return (
    <ScrollView
      style={styles.ecran}
      contentContainerStyle={styles.contenu}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => charger(dateISO)} />}
    >
      <Strip style={styles.strip}>
        <View style={styles.stripRangee}>
          <Text style={styles.stripQg}>{autour ? '📍 AUTOUR DE MOI' : `QG · ${ville.nom.toUpperCase()}`}</Text>
          {!!meteo && <Text style={styles.stripMeteo}>{emojiMeteo(meteo)} {meteo.resume}</Text>}
        </View>
        <Text style={styles.stripEnfant}>ENFANT · {labelAge(profil.age).toUpperCase()}</Text>
      </Strip>

      {detournee && (
        <View style={styles.detour}>
          <Text style={styles.detourTexte}>Tu regardes {ville.nom}.</Text>
          <Bouton
            variante="secondaire"
            label={position ? 'Revenir autour de moi' : `Revenir à ${villeProfil.nom}`}
            onPress={() => setVilleVueId(villeProfil.id)}
          />
        </View>
      )}

      <Text style={styles.hero}>ON SORT ?</Text>
      <Text style={styles.heroSous}>{libelleLong(dateISO)}</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.datesRangee}>
        {dates.map((d) => (
          <Chip key={d.dateISO} label={d.label} actif={d.dateISO === dateISO} onPress={() => setDateISO(d.dateISO)} />
        ))}
      </ScrollView>

      {/* Rayon : le papa décide jusqu'où il roule. Vol d'oiseau, donc compter
          un peu plus par la route. */}
      <View style={styles.rayonRangee}>
        <Text style={styles.rayonLabel}>RAYON KM</Text>
        {RAYONS_KM.map((r) => (
          <Chip key={r} label={String(r)} actif={r === rayonKm} onPress={() => reglerRayon(r)} />
        ))}
      </View>

      {!!derniereEcartee && (
        <View style={styles.ecart}>
          <Text style={styles.ecartTexte} numberOfLines={2}>« {derniereEcartee.titre} » écartée. Merci, ça règle le top.</Text>
          <Bouton variante="secondaire" label="Annuler" onPress={annulerEcart} />
        </View>
      )}

      {(chargement || !positionLue) && (
        <View style={styles.etat}>
          <ActivityIndicator color={couleurs.accent} size="large" />
          <Text style={styles.etatTexte}>On cherche les pépites du jour…</Text>
        </View>
      )}

      {!chargement && erreur && (
        <View style={styles.etat}>
          <Text style={styles.etatTitre}>Pas de liaison.</Text>
          <Text style={styles.etatTexte}>{erreur}</Text>
          <View style={styles.etatBouton}>
            <Bouton label="Réessayer" onPress={() => charger(dateISO)} />
          </View>
        </View>
      )}

      {/* Vide : pas une panne, un manque de matière. Hors Ille-et-Vilaine et
          grandes métropoles, OpenAgenda est mince — on le dit tel quel, et on
          propose la suite au lieu de laisser le papa devant une page blanche. */}
      {!chargement && !erreur && top.length === 0 && (
        <View style={styles.etat}>
          <Text style={styles.etatTitre}>Rien de bien {ici} ce jour-là.</Text>
          <Text style={styles.etatTexte}>
            {rayonSuivant
              ? `Rien qui vaille le déplacement à moins de ${rayonKm} km. Essaie un autre jour, élargis le rayon, ou va voir juste à côté.`
              : 'Essaie un autre jour avec les onglets du haut, ou va voir juste à côté.'}
          </Text>
          <View style={styles.voisines}>
            {!!rayonSuivant && <Chip label={`Élargir à ${rayonSuivant} km`} onPress={() => reglerRayon(rayonSuivant)} />}
            {voisines.map(({ ville: v, km }) => (
              <Chip key={v.id} label={`${v.nom} · ${km} km`} onPress={() => setVilleVueId(v.id)} />
            ))}
          </View>
        </View>
      )}

      {!chargement && !erreur && top.length > 0 && (
        <>
          <CarteSortie
            ev={top[0]}
            preferee
            rang={1}
            gardee={estGardee(top[0])}
            onGarder={garder && (() => garder(top[0]))}
            onEcarter={(motif) => ecarterSortie(top[0], motif)}
            onPress={() => ouvrirDetail(top[0])}
          />
          {top.length > 1 && <Section>Le reste du top</Section>}
          {top.slice(1).map((ev, i) => (
            <CarteSortie
              key={`${cleFavori(ev)}-${i}`}
              ev={ev}
              rang={i + 2}
              gardee={estGardee(ev)}
              onGarder={garder && (() => garder(ev))}
              onEcarter={(motif) => ecarterSortie(ev, motif)}
              onPress={() => ouvrirDetail(ev)}
            />
          ))}
          {top.length < 3 && (
            <View style={styles.mince}>
              <Text style={styles.minceTexte}>
                C'est tout ce qui vaut le déplacement à moins de {rayonKm} km ce jour-là.
                {rayonSuivant ? ' Élargis le rayon, ou regarde les villes voisines :' : ' Les villes ouvertes les plus proches :'}
              </Text>
              <View style={styles.voisines}>
                {!!rayonSuivant && <Chip label={`Élargir à ${rayonSuivant} km`} onPress={() => reglerRayon(rayonSuivant)} />}
                {voisines.map(({ ville: v, km }) => (
                  <Chip key={v.id} label={`${v.nom} · ${km} km`} onPress={() => setVilleVueId(v.id)} />
                ))}
              </View>
            </View>
          )}
        </>
      )}

      {/* Invitation au compte : après un vrai geste (une sortie gardée), une
          seule fois, et refusable. Jamais avant d'avoir montré la valeur. */}
      {invite && !aCompte && (
        <View style={styles.invite}>
          <Text style={styles.inviteTitre}>Gardée sur ce téléphone.</Text>
          <Text style={styles.inviteTexte}>
            Crée ton compte et tes sorties te suivent partout — nouveau téléphone,
            PWA réinstallée, elles sont là.
          </Text>
          <View style={styles.inviteBoutons}>
            <Bouton label="Créer mon compte" onPress={onCreerCompte} />
            <Bouton variante="secondaire" label="Plus tard" onPress={onFermerInvite} />
          </View>
        </View>
      )}

      {favoris.length > 0 && (
        <>
          <Section>Tes sorties gardées</Section>
          {favoris.slice(0, 5).map((ev, i) => (
            <CarteSortie
              key={cleFavori(ev)}
              ev={ev}
              rang={i + 1}
              gardee
              onGarder={garder && (() => garder(ev))}
              onPress={() => ouvrirDetail(ev)}
            />
          ))}
        </>
      )}

      {/* Mention de la source météo (licence Open-Meteo CC BY 4.0), envoyée par
          le worker avec la prévision. Rien tant que le worker ne la fournit pas. */}
      {typeof meteo?.source === 'string' && !!meteo.source.trim() && (
        /^https:\/\//.test(meteo.sourceUrl || '') ? (
          <Text
            style={styles.mentionMeteo}
            accessibilityRole="link"
            onPress={() => Linking.openURL(meteo.sourceUrl).catch(() => {})}
          >
            {meteo.source}
          </Text>
        ) : (
          <Text style={styles.mentionMeteo}>{meteo.source}</Text>
        )
      )}

      <View style={styles.pied}>
        <Bouton variante="secondaire" label="Changer de ville ou d'âge" onPress={onModifierProfil} />
        {!aCompte && (
          <View style={styles.piedCompte}>
            {/* Pied de page : pas de sortie gardée en jeu, motif « menu » (le
                motif « favori » afficherait « Sortie gardée · à mettre à l'abri »). */}
            <Bouton
              variante="secondaire"
              label="Créer mon compte"
              onPress={() => (onDemanderCompte ? onDemanderCompte('menu') : onCreerCompte())}
            />
          </View>
        )}
        {/* Lien discret, texte méta (charte : pas d'ambre), cible ≥ 44 px. */}
        <Pressable
          onPress={() => Linking.openURL(URL_CONFIDENTIALITE).catch(() => {})}
          accessibilityRole="link"
          accessibilityLabel="Politique de confidentialité"
          style={styles.lienConfidentialite}
        >
          <Text style={styles.lienConfidentialiteTexte}>Confidentialité</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  ecran: { flex: 1, backgroundColor: couleurs.fond },
  contenu: { padding: espace.xl, paddingTop: 56, paddingBottom: espace.xxl },

  strip: { marginBottom: espace.l },
  // Le lieu garde sa ligne ; la météo, plus longue, se replie à droite.
  stripRangee: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: espace.m },
  stripQg: { color: couleurs.stripTexte, fontSize: 15, letterSpacing: 0.5, fontFamily: police.corpsFort, flexShrink: 0 },
  stripMeteo: { color: couleurs.stripTexte, fontSize: 14, fontFamily: police.corps, flexShrink: 1, textAlign: 'right' },
  stripEnfant: { ...typo.instrument, color: couleurs.accent, fontFamily: police.corpsFort, marginTop: espace.xs, textTransform: 'uppercase' },

  detour: { marginBottom: espace.l, gap: espace.s, alignItems: 'flex-start' },
  detourTexte: { ...typo.corps, fontSize: 14, color: couleurs.texte, fontFamily: police.corps },

  hero: { ...typo.displayXL, color: couleurs.encre, fontFamily: police.display },
  heroSous: { color: couleurs.texte, fontSize: 15, marginTop: espace.xs, fontFamily: police.corps },

  datesRangee: { marginTop: espace.l, marginBottom: espace.m, flexGrow: 0 },
  rayonRangee: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: espace.l },
  rayonLabel: { ...typo.instrument, color: couleurs.discret, fontFamily: police.corpsFort, marginRight: espace.m },
  ecart: {
    flexDirection: 'row', alignItems: 'center', gap: espace.m, marginBottom: espace.l,
    backgroundColor: couleurs.panneau, borderRadius: rayon.m, padding: espace.m, ...cadre,
  },
  ecartTexte: { flex: 1, color: couleurs.texte, fontSize: 13, lineHeight: 18, fontFamily: police.corps },

  etat: { alignItems: 'center', paddingVertical: espace.xxxl },
  etatTitre: { ...typo.displayL, fontSize: 22, color: couleurs.encre, fontFamily: police.display, marginBottom: espace.s, textAlign: 'center' },
  etatTexte: { color: couleurs.discret, fontSize: 15, textAlign: 'center', marginTop: espace.s, fontFamily: police.corps },
  etatBouton: { marginTop: espace.l },

  voisines: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: espace.l },

  mince: { marginTop: espace.s },
  minceTexte: { color: couleurs.discret, fontSize: 13, lineHeight: 19, fontFamily: police.corps },

  invite: {
    marginTop: espace.xl,
    backgroundColor: couleurs.panneau,
    borderRadius: rayon.m,
    padding: espace.l,
    ...cadre,
  },
  inviteTitre: { ...typo.displayL, fontSize: 22, color: couleurs.encre, fontFamily: police.display },
  inviteTexte: { ...typo.corps, color: couleurs.texte, fontFamily: police.corps, marginTop: espace.s },
  inviteBoutons: { flexDirection: 'row', flexWrap: 'wrap', gap: espace.m, marginTop: espace.l },

  // Texte discret (charte : légendes, méta), jamais d'ambre.
  mentionMeteo: { marginTop: espace.xl, color: couleurs.discret, fontSize: 12, lineHeight: 16, fontFamily: police.corps },
  lienConfidentialite: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  lienConfidentialiteTexte: { color: couleurs.discret, fontSize: 13, fontFamily: police.corps, textDecorationLine: 'underline' },
  pied: { marginTop: espace.xl, gap: espace.m, alignItems: 'flex-start' },
  piedCompte: { marginTop: espace.xs },
});

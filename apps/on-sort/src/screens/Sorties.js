// Onglet Sorties : l'accueil « On sort ? » + la fiche détail. La navigation
// interne (liste ↔ fiche) vit ici, l'App ne gère que les onglets.
// C'est aussi ici que vivent les sorties gardées : elles marchent sans compte,
// et c'est le premier « garder » qui déclenche l'invitation à en créer un.

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Accueil } from './Accueil.js';
import { Detail } from './Detail.js';
import { lireFavoris, basculerFavori, cleFavori, estGardee } from '../favoris.js';
import { lireDrapeau, ecrireDrapeau } from '../storage.js';
import { mesurer } from '../mesure.js';
import { compterUsage } from '../usage.js';

const DRAPEAU_INVITE = 'inviteCompteVue';

export function Sorties({ profil, aCompte, onModifierProfil, onReglerProfil, onDemanderCompte }) {
  const [detail, setDetail] = useState(null);
  const [favoris, setFavoris] = useState([]);
  const [invite, setInvite] = useState(false);

  useEffect(() => { lireFavoris().then(setFavoris); }, []);

  const garder = async (ev, dateISO, villeId = profil.villeId) => {
    const { liste, gardee } = await basculerFavori(ev, dateISO);
    setFavoris(liste);
    if (gardee) {
      mesurer('garde');
      compterUsage('sortie_gardee', villeId, cleFavori(ev));
    }
    // L'invitation au compte ne s'ouvre qu'après un vrai geste de conservation,
    // une seule fois, et sans bloquer quoi que ce soit.
    if (gardee && !aCompte && !(await lireDrapeau(DRAPEAU_INVITE))) setInvite(true);
  };

  const fermerInvite = async () => {
    setInvite(false);
    await ecrireDrapeau(DRAPEAU_INVITE);
  };

  const creerCompte = async () => {
    await ecrireDrapeau(DRAPEAU_INVITE);
    setInvite(false);
    onDemanderCompte('favori');
  };

  // L'accueil reste monté sous la fiche (masqué) : au retour, le papa retrouve
  // son jour, sa ville voisine et sa position dans la liste, sans recharger le
  // top (un appel worker de moins à chaque fiche ouverte).
  return (
    <View style={styles.racine}>
      {!!detail && (
        <Detail
          ev={detail}
          gardee={estGardee(favoris, detail)}
          onGarder={() => garder(detail, detail.dateISO, detail.villeId)}
          onRetour={() => setDetail(null)}
        />
      )}
      <View style={detail ? styles.masque : styles.racine}>
        <Accueil
          profil={profil}
          favoris={favoris}
          invite={invite}
          aCompte={aCompte}
          onGarder={garder}
          onCreerCompte={creerCompte}
          onFermerInvite={fermerInvite}
          onOuvrirDetail={setDetail}
          onModifierProfil={onModifierProfil}
          onReglerProfil={onReglerProfil}
          onDemanderCompte={onDemanderCompte}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  racine: { flex: 1 },
  masque: { display: 'none' },
});

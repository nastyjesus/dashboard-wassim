// Carte d'une sortie — charte « Cockpit clair ».
// Préférée = panneau GO ambre (relief plein). Les autres = panneaux blancs
// numérotés (le rang du classement). Raisons = pastilles cadrées à l'encre.

import { useState } from 'react';
import { Image, Pressable, Text, View, StyleSheet } from 'react-native';
import { couleurs, espace, rayon, police, typo, cadre, ombre } from '../theme.js';
import { Pastille, Chip } from './ui.js';
import { MOTIFS } from '../retours.js';
import { mentionSource } from '../mention.js';

function sousTitre(ev) {
  const morceaux = [];
  if (ev.ville) morceaux.push(ev.ville);
  // Virgule décimale à la française : « 0,9 km », pas « 0.9 km ».
  if (Number.isFinite(ev.distanceKm)) morceaux.push(`${String(ev.distanceKm).replace('.', ',')} km`);
  return morceaux.join(' · ');
}

// Bouton « garder » — étoile cadrée à l'encre, jamais ambre (l'ambre reste au
// GO). Pleine = gardée. Le geste marche sans compte.
function Etoile({ gardee, onPress }) {
  if (!onPress) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={gardee ? 'Retirer des sorties gardées' : 'Garder cette sortie'}
      accessibilityState={{ selected: !!gardee }}
      hitSlop={8}
      style={[styles.etoile, gardee && styles.etoilePleine]}
    >
      <Text style={styles.etoileTexte}>{gardee ? '★' : '☆'}</Text>
    </Pressable>
  );
}

// Bouton « pas pour nous » — croix cadrée à l'encre. Un appui ouvre les
// motifs sous la carte ; choisir un motif écarte la sortie du top.
function Croix({ ouverte, onPress }) {
  if (!onPress) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Pas pour nous : écarter cette sortie"
      accessibilityState={{ expanded: !!ouverte }}
      hitSlop={8}
      style={[styles.etoile, ouverte && styles.croixOuverte]}
    >
      <Text style={[styles.etoileTexte, ouverte && styles.croixTexteOuverte]}>✕</Text>
    </Pressable>
  );
}

function Motifs({ onChoisir, surAmbre }) {
  return (
    <View style={styles.motifs}>
      <Text style={[styles.motifsTitre, surAmbre && styles.motifsTitreAmbre]}>PAS POUR NOUS, PARCE QUE…</Text>
      <View style={styles.motifsRangee}>
        {MOTIFS.map((m) => <Chip key={m.id} label={m.label} onPress={() => onChoisir(m.id)} />)}
      </View>
    </View>
  );
}

export function CarteSortie({ ev, rang, preferee, onPress, gardee, onGarder, onEcarter }) {
  const [motifsOuverts, setMotifsOuverts] = useState(false);
  const basculerMotifs = onEcarter ? () => setMotifsOuverts((o) => !o) : undefined;
  const choisir = (motif) => { setMotifsOuverts(false); onEcarter(motif); };
  if (preferee) {
    return (
      <Pressable onPress={onPress} style={styles.go} accessibilityRole="button">
        <View style={styles.goEntete}>
          <Text style={styles.goStatut}>STATUT : ON SORT</Text>
          <View style={styles.goActions}>
            <Croix ouverte={motifsOuverts} onPress={basculerMotifs} />
            <Etoile gardee={gardee} onPress={onGarder} />
            <Text style={styles.goChevron}>›</Text>
          </View>
        </View>
        {/* Photo (sorties proposées par les organisateurs) : hublot cadré, GO seulement (charte §4). */}
        {!!ev.photoUrl && (
          <Image source={{ uri: ev.photoUrl }} style={styles.goPhoto} resizeMode="cover" accessibilityIgnoresInvertColors />
        )}
        <Text style={styles.goTitre} numberOfLines={3}>{ev.titre}</Text>
        {!!sousTitre(ev) && <Text style={styles.goSous}>{sousTitre(ev)}</Text>}
        {!!ev.horaires && <Text style={styles.goSous} numberOfLines={1}>🕐 {ev.horaires}</Text>}
        <View style={styles.raisons}>
          {(ev.raisons || []).slice(0, 4).map((r) => <Pastille key={r} label={r} />)}
        </View>
        {!!mentionSource(ev) && <Text style={styles.goMention}>{mentionSource(ev)}</Text>}
        {motifsOuverts && <Motifs onChoisir={choisir} surAmbre />}
      </Pressable>
    );
  }

  return (
    <Pressable onPress={onPress} style={styles.carte} accessibilityRole="button">
      <View style={styles.carteLigne}>
      <View style={styles.rangBoite}>
        <Text style={styles.rangTexte}>{String(rang).padStart(2, '0')}</Text>
      </View>
      <View style={styles.corps}>
        <Text style={styles.titre} numberOfLines={2}>{ev.titre}</Text>
        {!!sousTitre(ev) && <Text style={styles.sousTitre}>{sousTitre(ev)}</Text>}
        <View style={styles.raisons}>
          {(ev.raisons || []).slice(0, 3).map((r) => <Pastille key={r} label={r} />)}
        </View>
        {!!mentionSource(ev) && <Text style={styles.mention}>{mentionSource(ev)}</Text>}
      </View>
      <Croix ouverte={motifsOuverts} onPress={basculerMotifs} />
      <Etoile gardee={gardee} onPress={onGarder} />
      <Text style={styles.chevron}>›</Text>
      </View>
      {motifsOuverts && <Motifs onChoisir={choisir} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Panneau GO (préférée)
  go: {
    backgroundColor: couleurs.accent,
    borderRadius: rayon.m,
    padding: espace.xl,
    marginBottom: espace.l,
    ...cadre,
    ...ombre.relief,
  },
  goEntete: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  goActions: { flexDirection: 'row', alignItems: 'center', gap: espace.m },
  goStatut: { ...typo.instrument, color: couleurs.encre, fontFamily: police.corpsFort, textTransform: 'uppercase' },
  goChevron: { fontSize: 26, color: couleurs.encre, lineHeight: 26 },
  goPhoto: { width: '100%', height: 150, borderRadius: rayon.s, marginTop: espace.m, backgroundColor: couleurs.panneau, ...cadre },
  goTitre: { ...typo.displayL, color: couleurs.encre, fontFamily: police.display, marginTop: espace.s },
  goSous: { color: couleurs.encre, fontSize: 14, marginTop: espace.xs, fontFamily: police.corps },
  // Mention de licence : texte sur ambre = encre (charte §2), en petit.
  goMention: { color: couleurs.encre, fontSize: 12, lineHeight: 16, marginTop: espace.m, fontFamily: police.corps },

  // Panneau standard numéroté
  carteLigne: { flexDirection: 'row', alignItems: 'center' },
  carte: {
    backgroundColor: couleurs.panneau,
    borderRadius: rayon.m,
    padding: espace.l,
    marginBottom: espace.m,
    ...cadre,
  },
  rangBoite: {
    width: 40,
    height: 40,
    borderRadius: rayon.s,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: espace.l,
    ...cadre,
  },
  rangTexte: { ...typo.displayL, fontSize: 20, lineHeight: 22, color: couleurs.encre, fontFamily: police.display },
  corps: { flex: 1 },
  titre: { color: couleurs.encre, fontSize: 16, lineHeight: 21, fontFamily: police.corpsFort },
  sousTitre: { color: couleurs.discret, fontSize: 13, marginTop: 2, fontFamily: police.corps },
  mention: { color: couleurs.discret, fontSize: 12, lineHeight: 16, marginTop: espace.s, fontFamily: police.corps },
  chevron: { fontSize: 24, color: couleurs.encre, marginLeft: espace.s },

  raisons: { flexDirection: 'row', flexWrap: 'wrap', marginTop: espace.m },

  // Étoile « garder » — pastille cadrée, pleine quand la sortie est gardée.
  etoile: {
    width: 34,
    height: 34,
    borderRadius: rayon.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: couleurs.encre,
    marginLeft: espace.s,
  },
  etoilePleine: { backgroundColor: couleurs.reussiteDoux, borderColor: couleurs.reussite },
  etoileTexte: { fontSize: 16, lineHeight: 20, color: couleurs.encre },

  // Croix « pas pour nous » — même pastille que l'étoile ; pleine encre ouverte.
  croixOuverte: { backgroundColor: couleurs.encre },
  croixTexteOuverte: { color: couleurs.panneau },
  motifs: { marginTop: espace.m, paddingTop: espace.m, borderTopWidth: 1.5, borderTopColor: couleurs.encre },
  motifsTitre: { ...typo.instrument, color: couleurs.discret, fontFamily: police.corpsFort, marginBottom: espace.s },
  motifsTitreAmbre: { color: couleurs.encre },
  motifsRangee: { flexDirection: 'row', flexWrap: 'wrap' },
});

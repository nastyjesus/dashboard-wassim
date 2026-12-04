// Interface de « Ma journée ». Tout le texte venant des API est posé avec
// textContent (jamais innerHTML). Les liens partent par journee.ouvrir(),
// qui ne laisse passer que les adresses autorisées.
"use strict";

const api = window.journee;
const $ = (sel, racine = document) => racine.querySelector(sel);

const VIDE = {
  agenda: "Aucun RDV aujourd'hui.",
  mails: "Aucun mail non lu à traiter.",
  argent: "Ni virement récent ni facture en attente.",
  relances: "Rien à relancer aujourd'hui.",
};

const formatEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const formatHeure = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const formatDateLongue = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const formatJourHeure = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});

function el(balise, classe, texte) {
  const n = document.createElement(balise);
  if (classe) n.className = classe;
  if (texte !== undefined) n.textContent = texte;
  return n;
}

// --- Vue « ma journée » -------------------------------------------------------

function listeLignes(elements) {
  const ul = el("ul", "lignes");
  for (const l of elements) {
    const li = el("li");
    const b = el("button", `ligne${l.alerte ? ` ${l.alerte}` : ""}`);
    b.type = "button";
    b.append(el("span", "titre", l.titre), el("span", "detail", l.detail));
    if (l.lien) b.addEventListener("click", () => api.ouvrir(l.lien));
    else b.disabled = true;
    li.append(b);
    ul.append(li);
  }
  return ul;
}

function chiffreArgent(resume) {
  if (!resume || typeof resume.encaisseMoisCentimes !== "number") return null;
  const bloc = el("div", "chiffre");
  bloc.append(
    el("strong", null, formatEuros.format(resume.encaisseMoisCentimes / 100)),
    el("span", null, "Encaissé ce mois (crédits Qonto)"),
  );
  return bloc;
}

function afficherBloc(nom, r) {
  const section = $(`#bloc-${nom}`);
  const corps = $(".corps", section);
  const compteur = $(".compteur", section);
  corps.replaceChildren();
  section.classList.toggle("en-erreur", r.statut !== "ok");

  if (r.statut !== "ok") {
    compteur.textContent = "";
    const msg = el("p", "message-erreur", r.erreur);
    if (r.erreur?.includes("Réglages")) {
      const aller = el("button", null, "Réglages");
      aller.type = "button";
      aller.addEventListener("click", ouvrirReglages);
      msg.append(aller);
    }
    corps.append(msg);
    if (r.cache?.elements?.length) {
      corps.append(el("p", "cache-info", `Dernières données lues le ${formatJourHeure.format(new Date(r.cache.lu_a))} :`));
      corps.append(listeLignes(r.cache.elements));
    }
    return;
  }

  compteur.textContent = r.elements.length ? String(r.elements.length) : "";
  if (nom === "argent") {
    const chiffre = chiffreArgent(r.resume);
    if (chiffre) corps.append(chiffre);
  }
  corps.append(r.elements.length ? listeLignes(r.elements) : el("p", "vide", VIDE[nom]));
  if (r.resume?.pied) corps.append(el("p", "pied", r.resume.pied));
}

let chargementEnCours = false;

async function toutCharger() {
  if (chargementEnCours) return;
  chargementEnCours = true;
  const bouton = $("#btn-rafraichir");
  bouton.disabled = true;
  for (const section of document.querySelectorAll(".bloc")) {
    if (!$(".corps", section).childElementCount) $(".corps", section).replaceChildren(el("p", "chargement", "Chargement…"));
  }
  try {
    const resultats = await api.chargerTout();
    for (const [nom, r] of Object.entries(resultats)) afficherBloc(nom, r);
    const infos = await api.infos();
    $("#maj").textContent = `Mis à jour à ${formatHeure.format(new Date(infos.demo ? infos.maintenant : Date.now()))}`;
  } catch (e) {
    $("#maj").textContent = `Échec du chargement : ${e.message}`;
  } finally {
    bouton.disabled = false;
    chargementEnCours = false;
  }
}

// --- Vue « réglages » -----------------------------------------------------------

const SECRETS = ["qontoCle", "notion", "clientSecret"];
const TEXTES = ["qontoIdentifiant", "basePilotage", "baseSuivi", "clientId"];

async function ouvrirReglages() {
  $("#vue-journee").hidden = true;
  $("#vue-reglages").hidden = false;
  $("#message-enregistrement").textContent = "";
  const etat = await api.reglages.lire();

  const erreur = $("#reglages-erreur");
  erreur.hidden = !etat.erreur;
  erreur.textContent = etat.erreur ?? "";

  for (const champ of TEXTES) $(`#${champ}`).value = etat[champ] ?? "";
  for (const champ of SECRETS) {
    const input = $(`#${champ}`);
    input.value = "";
    input.placeholder = etat[champ] ? "déjà enregistrée — laisser vide pour la garder" : "non renseignée";
  }
  $("#etat-google").textContent = etat.googleConnecte ? "Connecté" : "Non connecté";
  $("#etat-google").className = etat.googleConnecte ? "ok" : "ko";
  $("#demarrage").checked = Boolean(etat.demarrage);
}

function fermerReglages() {
  $("#vue-reglages").hidden = true;
  $("#vue-journee").hidden = false;
  toutCharger();
}

async function enregistrer() {
  const saisie = {};
  for (const champ of [...TEXTES, ...SECRETS]) saisie[champ] = $(`#${champ}`).value;
  const message = $("#message-enregistrement");
  const r = await api.reglages.enregistrer(saisie);
  message.textContent = r.ok ? "Enregistré." : `Échec : ${r.erreur}`;
  message.className = r.ok ? "ok" : "ko";
  if (r.ok) await ouvrirReglages().then(() => { message.textContent = "Enregistré."; message.className = "ok"; });
}

async function connecterGoogle() {
  const bouton = $("#btn-google");
  const etat = $("#etat-google");
  bouton.disabled = true;
  etat.textContent = "Termine la connexion dans ton navigateur…";
  etat.className = "";
  const r = await api.reglages.connecterGoogle();
  bouton.disabled = false;
  etat.textContent = r.ok ? "Connecté" : r.erreur;
  etat.className = r.ok ? "ok" : "ko";
}

async function tester(nom, bouton) {
  const sortie = $(`[data-resultat="${nom}"]`);
  bouton.disabled = true;
  sortie.textContent = "…";
  sortie.className = "";
  const r = await api.reglages.tester(nom);
  bouton.disabled = false;
  sortie.textContent = r.message;
  sortie.className = r.ok ? "ok" : "ko";
}

// --- Démarrage --------------------------------------------------------------------

async function demarrer() {
  const infos = await api.infos();
  $("#badge-demo").hidden = !infos.demo;
  $("#date-du-jour").textContent = formatDateLongue.format(new Date(infos.maintenant));

  $("#btn-rafraichir").addEventListener("click", toutCharger);
  $("#btn-cockpit").addEventListener("click", () => api.ouvrirCockpit());
  $("#btn-reglages").addEventListener("click", ouvrirReglages);
  $("#btn-retour").addEventListener("click", fermerReglages);
  $("#btn-enregistrer").addEventListener("click", enregistrer);
  $("#btn-google").addEventListener("click", connecterGoogle);
  $("#demarrage").addEventListener("change", (e) => api.reglages.demarrage(e.target.checked));
  for (const b of document.querySelectorAll("[data-tester]")) {
    b.addEventListener("click", () => tester(b.dataset.tester, b));
  }

  // Premier lancement : aucun accès enregistré → Réglages directement.
  const etat = await api.reglages.lire();
  const rienDeConfigure = !etat.qontoCle && !etat.notion && !etat.clientSecret && !etat.googleConnecte;
  if ((rienDeConfigure && !infos.demo) || location.hash === "#reglages") ouvrirReglages();
  else toutCharger();
}

demarrer();

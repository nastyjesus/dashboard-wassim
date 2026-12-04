// Filtre des liens ouverts dans le navigateur : https uniquement, et seulement
// vers les services lus par l'appli (ou un domaine ajouté explicitement).

const DOMAINES = ["google.com", "qonto.com", "notion.so", "notion.com"];

export function urlAutorisee(url, domainesEnPlus = []) {
  if (typeof url !== "string" || !url) return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const hote = u.hostname.toLowerCase();
  return [...DOMAINES, ...domainesEnPlus].some((d) => hote === d || hote.endsWith(`.${d}`));
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { jourParis, debutEtFinJourParis, ajouterMois, joursEntre } from "../src/dates.js";

test("jourParis : même jour en milieu de journée", () => {
  assert.equal(jourParis(new Date("2026-12-04T12:00:00Z")), "2026-12-04");
});

test("jourParis : 23 h 30 UTC en hiver = lendemain à Paris (UTC+1)", () => {
  assert.equal(jourParis(new Date("2026-12-04T23:30:00Z")), "2026-12-05");
});

test("jourParis : en été, bascule à 22 h UTC (UTC+2)", () => {
  assert.equal(jourParis(new Date("2026-07-14T21:30:00Z")), "2026-07-14");
  assert.equal(jourParis(new Date("2026-07-14T22:30:00Z")), "2026-07-15");
});

test("debutEtFinJourParis : jour d'hiver ordinaire", () => {
  assert.deepEqual(debutEtFinJourParis(new Date("2026-12-04T12:00:00Z")), {
    debut: "2026-12-03T23:00:00.000Z",
    fin: "2026-12-04T23:00:00.000Z",
  });
});

test("debutEtFinJourParis : passage à l'heure d'été (29/03/2026, journée de 23 h)", () => {
  assert.deepEqual(debutEtFinJourParis(new Date("2026-03-29T12:00:00Z")), {
    debut: "2026-03-28T23:00:00.000Z",
    fin: "2026-03-29T22:00:00.000Z",
  });
});

test("debutEtFinJourParis : retour à l'heure d'hiver (25/10/2026, journée de 25 h)", () => {
  assert.deepEqual(debutEtFinJourParis(new Date("2026-10-25T12:00:00Z")), {
    debut: "2026-10-24T22:00:00.000Z",
    fin: "2026-10-25T23:00:00.000Z",
  });
});

test("debutEtFinJourParis : 23 h 30 UTC appartient au lendemain parisien", () => {
  assert.deepEqual(debutEtFinJourParis(new Date("2026-12-04T23:30:00Z")), {
    debut: "2026-12-04T23:00:00.000Z",
    fin: "2026-12-05T23:00:00.000Z",
  });
});

test("ajouterMois : cas simples", () => {
  assert.equal(ajouterMois("2026-03-15", 1), "2026-04-15");
  assert.equal(ajouterMois("2026-03-15", 12), "2027-03-15");
  assert.equal(ajouterMois("2026-12-04", 0), "2026-12-04");
});

test("ajouterMois : borne au dernier jour du mois", () => {
  assert.equal(ajouterMois("2026-01-31", 1), "2026-02-28");
  assert.equal(ajouterMois("2026-11-30", 3), "2027-02-28");
  assert.equal(ajouterMois("2026-08-31", 1), "2026-09-30");
});

test("ajouterMois : année bissextile 2028", () => {
  assert.equal(ajouterMois("2028-01-31", 1), "2028-02-29");
  assert.equal(ajouterMois("2027-02-28", 12), "2028-02-28");
});

test("ajouterMois : passage d'année et mois négatifs", () => {
  assert.equal(ajouterMois("2026-12-15", 1), "2027-01-15");
  assert.equal(ajouterMois("2026-03-31", -1), "2026-02-28");
});

test("ajouterMois : accepte une date Notion avec heure (garde le jour)", () => {
  assert.equal(ajouterMois("2026-01-31T10:00:00.000+01:00", 1), "2026-02-28");
});

test("ajouterMois : refuse une entrée invalide", () => {
  assert.throws(() => ajouterMois("31/01/2026", 1), /date invalide/);
  assert.throws(() => ajouterMois("2026-01-31", 1.5), /nombre de mois invalide/);
});

test("joursEntre : écart en jours calendaires", () => {
  assert.equal(joursEntre("2026-12-04", "2026-12-25"), 21);
  assert.equal(joursEntre("2026-12-25", "2026-12-04"), -21);
  assert.equal(joursEntre("2026-12-04", "2026-12-04"), 0);
});

test("joursEntre : insensible au changement d'heure", () => {
  assert.equal(joursEntre("2026-03-28", "2026-03-30"), 2);
  assert.equal(joursEntre("2026-10-24", "2026-10-26"), 2);
});

test("joursEntre : un instant est ramené à son jour parisien", () => {
  assert.equal(joursEntre(new Date("2026-12-04T23:30:00Z"), "2026-12-06"), 1);
});

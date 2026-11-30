// Devis et factures : totaux, TVA / franchise, devis depuis un chantier, acompte,
// facture, avoir, numéros, PDF (npm test).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    totaux, montantLigne, sousTotaux, statut, dateLimite, plusJours, lignesDepuisChantier, heuresArrondies,
    factureDepuisDevis, acompteDepuisDevis, avoirDepuisFacture, nouveauDevis, controler, MENTION_FRANCHISE, uniteDoc
} from '../js/calc/devis.js';
import { pdfDoc, nomEI, nomFichierDoc } from '../js/ui/devis-pdf.js';
import { encoder } from '../js/core/pdf.js';
import { calculer, OUVRAGES, valeursDefaut } from '../js/calc/ouvrages.js';
import { consolider } from '../js/ui/resultats.js';
import { PRIX_DEFAUT } from '../js/calc/materiaux.js';

// localStorage en mémoire pour tester le stockage
const mem = new Map();
globalThis.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k), clear: () => mem.clear()
};
const store = await import('../js/core/store.js');
beforeEach(() => mem.clear());

const ctx = { sacCiment: 35 };
const hexDe = s => encoder(s).map(o => o.toString(16).padStart(2, '0')).join('').toUpperCase();
const texte = o => Buffer.from(o).toString('latin1');
const ENT = { nom: 'Pascal Durand', adresse: '12 rue des Pierres\n24000 Périgueux', tel: '06 12 34 56 78' };

const doc = (lignes, extra = {}) => ({ type: 'devis', date: '2026-11-30', client: { nom: 'M. Martin' }, lignes, tva: null, validite: 90, acompte: 30, ...extra });

test('totaux : franchise de TVA (micro-entreprise)', () => {
    const d = doc([
        { t: 'titre', l: 'Maçonnerie' },
        { t: 'mo', l: 'Montage', q: 12.5, u: 'h', pu: 45 },
        { t: 'mat', l: 'Agglos', q: 105, u: 'u', pu: 1.333 }
    ]);
    const t = totaux(d);
    assert.equal(montantLigne(d.lignes[2]), 139.97);
    assert.equal(t.ht, 562.5 + 139.97);
    assert.equal(t.tva, 0);
    assert.equal(t.ttc, t.ht);
    assert.ok(t.franchise);
    assert.deepEqual(t.parType, { mo: 562.5, mat: 139.97, autre: 0 });
    assert.equal(sousTotaux(d.lignes)[0].total, t.ht);
});

test('totaux : TVA 10 % et 20 %, acomptes déduits', () => {
    const d = doc([{ t: 'mo', l: 'Travaux', q: 1, u: 'forfait', pu: 1000 }], { tva: 10 });
    assert.deepEqual([totaux(d).ht, totaux(d).tva, totaux(d).ttc], [1000, 100, 1100]);
    d.tva = 20;
    assert.equal(totaux(d).ttc, 1200);
    d.deductions = [{ num: 'F-2026-001', ttc: 360 }];
    assert.equal(totaux(d).net, 840);
});

test('dates : validité du devis, échéance, statut en retard', () => {
    assert.equal(plusJours('2026-11-30', 31), '2026-12-31');
    assert.equal(plusJours('2026-12-31', 1), '2027-01-01');
    const d = doc([], { statut: 'envoye' });
    assert.equal(dateLimite(d), '2027-02-28');
    assert.equal(statut(d, '2026-12-15').c, 'envoye');
    assert.equal(statut(d, '2027-03-01').c, 'expire');
    const f = { ...doc([]), type: 'facture', statut: 'emise', echeance: 30 };
    assert.equal(statut(f, '2026-12-15').c, 'attente');
    assert.equal(statut(f, '2027-01-02').c, 'retard');
    assert.equal(statut({ ...f, payee: { date: '2026-12-20' } }, '2027-02-01').c, 'payee');
    assert.equal(statut({ ...f, statut: 'brouillon' }).c, 'brouillon');
});

test('devis depuis un chantier : main d\'œuvre par ouvrage, fournitures au prix + marge', () => {
    const calc = ['dalle', 'mur'].map(id => calculer(id, valeursDefaut(OUVRAGES.find(o => o.id === id)), ctx));
    const four = consolider(calc.flatMap(c => c.lignes));
    const ouv = calc.map(c => ({ titre: c.titre, resume: c.resume, h: c.mesure.h }));
    const l = lignesDepuisChantier(ouv, four, { taux: 45, margeMat: 15, tva: null, prix: PRIX_DEFAUT, ctx, detail: true });
    assert.equal(l[0].t, 'titre');
    const mo = l.filter(x => x.t === 'mo');
    assert.equal(mo.length, 2);
    mo.forEach((x, i) => {
        assert.equal(x.pu, 45);
        assert.equal(x.q, heuresArrondies(ouv[i].h));
        assert.ok(x.q > 0 && x.q * 2 === Math.round(x.q * 2), 'heures au demi');
    });
    const mats = l.filter(x => x.t === 'mat');
    assert.equal(mats.length, four.length);
    const ciment = mats.find(x => /Ciment/.test(x.l));
    assert.ok(ciment, 'ciment présent');
    assert.equal(ciment.u, 'sac');
    assert.match(ciment.l, /sac 35 kg/);
    assert.equal(ciment.pu, Math.round(PRIX_DEFAUT.ciment * 1.15 * 100) / 100);
    assert.ok(Number.isInteger(ciment.q));
    mats.forEach(x => assert.ok(x.q > 0 && x.pu >= 0 && x.l, JSON.stringify(x)));

    // Forfait : même montant de fournitures (à l'arrondi près), une seule ligne
    const f = lignesDepuisChantier(ouv, four, { taux: 45, margeMat: 15, tva: null, prix: PRIX_DEFAUT, ctx, detail: false });
    const forfait = f.filter(x => x.t === 'mat');
    assert.equal(forfait.length, 1);
    const somme = mats.reduce((s, x) => s + montantLigne(x), 0);
    const tol = mats.reduce((t, x) => t + x.q * 0.005, 0.01);              // prix unitaires arrondis au centime
    assert.ok(Math.abs(forfait[0].pu - somme) <= tol, `${forfait[0].pu} ≈ ${somme}`);

    // Avec TVA : matériaux achetés HT (prix catalogue TTC / 1,2)
    const t = lignesDepuisChantier(ouv, four, { taux: 45, margeMat: 0, tva: 10, prix: PRIX_DEFAUT, ctx, detail: true });
    const c2 = t.find(x => /Ciment/.test(x.l));
    assert.equal(c2.pu, Math.round(PRIX_DEFAUT.ciment / 1.2 * 100) / 100);
    assert.equal(uniteDoc('ciment', { sacCiment: 25 }), 'sac');
});

test('acompte, facture finale (acompte déduit), avoir', () => {
    const d = { ...doc([{ t: 'mo', l: 'Dalle', q: 1, u: 'forfait', pu: 2000 }], { tva: 10 }), id: 'dv1', num: 'D-2026-001' };
    const a = acompteDepuisDevis(d, 30);
    assert.equal(a.type, 'acompte');
    assert.equal(totaux(a).ht, 600);
    assert.equal(totaux(a).ttc, 660);
    assert.match(a.lignes[0].l, /Acompte de 30 % sur le devis n° D-2026-001/);
    const f = factureDepuisDevis(d, [{ ...a, id: 'ac1', num: 'F-2026-001', statut: 'emise' }, { ...a, id: 'ac2', statut: 'brouillon' }]);
    assert.equal(f.type, 'facture');
    assert.equal(f.deductions.length, 1, 'seul l\'acompte validé est déduit');
    assert.equal(totaux(f).ttc, 2200);
    assert.equal(totaux(f).net, 1540);
    assert.notEqual(f.lignes[0].id, d.lignes[0].id);
    const av = avoirDepuisFacture({ ...f, id: 'f1', num: 'F-2026-002' });
    assert.equal(av.type, 'avoir');
    assert.equal(av.factureNum, 'F-2026-002');
    assert.equal(totaux(av).ttc, 2200);
});

test('contrôles avant envoi', () => {
    const d = nouveauDevis({});
    assert.equal(d.tva, null, 'franchise par défaut');
    assert.equal(nouveauDevis({ franchise: false, tvaDoc: 20 }).tva, 20);
    const c = controler(d, {});
    assert.ok(c.bloquant.some(x => /nom/.test(x)));
    assert.ok(c.bloquant.some(x => /ligne/.test(x)));
    d.client.nom = 'M. Martin';
    d.lignes = [{ t: 'mo', l: 'Travaux', q: 1, u: 'forfait', pu: 100 }];
    const c2 = controler(d, ENT);
    assert.deepEqual(c2.bloquant, []);
    assert.ok(c2.conseils.some(x => /SIRET/.test(x)));
    assert.ok(c2.conseils.some(x => /décennale/.test(x)));
});

test('numéros : devis à la création, facture à la validation, suite sans trou, facture validée intouchable', () => {
    const d1 = store.creerDoc(nouveauDevis({}, { date: '2026-11-30' }));
    const d2 = store.creerDoc(nouveauDevis({}, { date: '2026-12-01' }));
    assert.equal(d1.num, 'D-2026-001');
    assert.equal(d2.num, 'D-2026-002');
    // Un devis supprimé ne libère pas son numéro
    store.supprimerDoc(d2.id);
    assert.equal(store.creerDoc(nouveauDevis({}, { date: '2026-12-02' })).num, 'D-2026-003');

    const f = store.creerDoc({ ...factureDepuisDevis({ ...d1, lignes: [{ t: 'mo', l: 'x', q: 1, pu: 10 }] }), date: '2026-12-05' });
    assert.equal(f.num, undefined);
    const fa = store.creerDoc({ ...acompteDepuisDevis(d1, 30), date: '2026-12-03' });
    assert.equal(store.validerDoc(fa.id).num, 'F-2026-001');
    assert.equal(store.validerDoc(f.id).num, 'F-2026-002');
    // Validée : ni modifiable, ni supprimable ; le paiement reste possible
    assert.equal(store.majDoc(f.id, x => { x.objet = 'changé'; }), null);
    assert.equal(store.supprimerDoc(f.id), false);
    assert.ok(store.majDoc(f.id, x => { x.payee = { date: '2026-12-20', mode: 'Chèque' }; }, { force: true }));
    assert.equal(store.getDoc(f.id).payee.mode, 'Chèque');
    // Avoir : sa propre suite
    const av = store.creerDoc(avoirDepuisFacture(store.getDoc(f.id)));
    assert.equal(store.validerDoc(av.id).num, 'A-2026-001');
    // Nouvelle année : on repart à 1
    assert.equal(store.creerDoc(nouveauDevis({}, { date: '2027-01-02' })).num, 'D-2027-001');
});

test('sauvegarde : devis et factures exportés puis restaurés, compteurs conservés', () => {
    const d = store.creerDoc(nouveauDevis({}, { date: '2026-11-30' }));
    const f = store.creerDoc({ ...factureDepuisDevis({ ...d, lignes: [{ t: 'mo', l: 'x', q: 1, pu: 10 }] }), date: '2026-11-30' });
    store.validerDoc(f.id);
    const copie = JSON.parse(JSON.stringify(store.exporterDonnees()));
    mem.clear();
    store.importerDonnees(copie);
    assert.equal(store.listeDocs().length, 2);
    assert.equal(store.numeroSuivant('F', 2026).num, 'F-2026-002');
    assert.equal(store.numeroSuivant('D', 2026).num, 'D-2026-002');
});

test('PDF du devis : valide, mentions obligatoires, montants', () => {
    const d = { ...doc([
        { t: 'titre', l: 'Main d\'œuvre' },
        { t: 'mo', l: 'Dalle béton 20 m² (épaisseur 12 cm)', q: 16, u: 'h', pu: 45 },
        { t: 'titre', l: 'Fournitures' },
        { t: 'mat', l: 'Ciment CEM II/B 32,5 (sac 35 kg)', q: 24, u: 'sac 35 kg', pu: 11.5 },
        { t: 'mat', l: 'Treillis soudé ST25C', q: 4, u: 'u', pu: 39.1 }
    ]), num: 'D-2026-007', statut: 'envoye', client: { nom: 'M. et Mme Martin', adresse: '3 chemin des Vignes\n24100 Bergerac' }, objet: 'Dalle du garage' };
    const res = pdfDoc(d, ENT);
    const s = texte(res.octets);
    assert.ok(s.startsWith('%PDF-1.4'));
    const contient = x => assert.ok(s.includes(hexDe(x)), `manque : ${x}`);
    contient('DEVIS');
    contient('Pascal Durand EI');
    contient('SIRET : en cours d\'immatriculation');
    contient(MENTION_FRANCHISE);
    contient('M. et Mme Martin');
    contient('Devis reçu avant');
    contient(`${(720 + 276 + 156.4).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €`);
    contient('Sous-total Fournitures');
    assert.equal(res.nomFichier, 'Devis D-2026-007 - M. et Mme Martin.pdf');
    assert.equal(nomEI({ nom: 'Pascal Durand EI' }), 'Pascal Durand EI');
});

test('PDF de facture : TVA, échéance, pénalités, acompte déduit, payée ; beaucoup de lignes → plusieurs pages', () => {
    const lignes = Array.from({ length: 60 }, (_, i) => ({ t: 'mat', l: `Article numéro ${i + 1} avec une désignation assez longue pour passer sur deux lignes du tableau`, q: i + 1, u: 'u', pu: 2.5 }));
    const f = { ...doc(lignes, { tva: 10 }), type: 'facture', statut: 'emise', num: 'F-2026-003', echeance: 30, client: { nom: 'SARL Dupont', pro: true },
        deductions: [{ num: 'F-2026-001', ttc: 100 }], payee: { date: '2026-12-15', mode: 'Virement' }, devisNum: 'D-2026-001', devisDate: '2026-11-01', realisation: 'du 3 au 12 décembre 2026' };
    const res = pdfDoc(f, { ...ENT, siret: '123 456 789 00012', assureur: 'SMABTP', assuranceNum: 'X1', iban: 'FR76 1234' });
    const s = texte(res.octets);
    assert.ok(res.pages >= 3, `${res.pages} pages`);
    ['FACTURE', 'TVA 10 %', 'Total HT', 'Reste à payer', 'Indemnité forfaitaire pour frais de recouvrement : 40 €', 'SIRET : 123 456 789 00012',
        'Assurance décennale'.toUpperCase(), 'IBAN FR76 1234', 'payée le 15/12/2026', 'Selon devis'.toUpperCase()]
        .forEach(x => assert.ok(s.includes(hexDe(x)), `manque : ${x}`));
    assert.ok(!s.includes(hexDe(MENTION_FRANCHISE)));
    assert.equal(nomFichierDoc(f), 'Facture F-2026-003 - SARL Dupont.pdf');
    // Brouillon : marqué comme tel
    assert.ok(texte(pdfDoc({ ...f, statut: 'brouillon', num: undefined }, ENT).octets).includes(hexDe('FACTURE (BROUILLON)')));
});

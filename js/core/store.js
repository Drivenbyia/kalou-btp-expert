// === STOCKAGE LOCAL (téléphone) ===
// Réglages, prix, chantiers et dernières saisies — tout reste sur l'appareil.
// Les anciennes données (historique + devis de la v3) sont converties une fois en
// chantiers, sans jamais être effacées.

import { PRIX_DEFAUT } from '../calc/materiaux.js';

const K = {
    reglages:  'kalou_reglages_v4',
    prix:      'kalou_prix_v4',
    chantiers: 'kalou_chantiers_v4',
    saisies:   'kalou_saisies_v4',
    migre:     'kalou_migre_v4',
    sauvegarde:'kalou_derniere_sauvegarde',
    recents:   'kalou_recents_v4',
    accueil:   'kalou_accueil_vu',
    docs:      'kalou_docs_v1',          // devis, factures, acomptes, avoirs
    compteurs: 'kalou_compteurs_v1'      // dernier numéro par série et par année (D2026, F2026, A2026)
};
const ANCIENS = { historique: 'kalou_btp_v3', devis: 'kalou_devis_v1' };

function lire(cle, defaut) {
    try {
        const raw = localStorage.getItem(cle);
        return raw == null ? defaut : JSON.parse(raw);
    } catch { return defaut; }
}
function ecrire(cle, val) {
    try { localStorage.setItem(cle, JSON.stringify(val)); return true; }
    catch { return false; }
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ─── Réglages ────────────────────────────────────────────────────────────────

export const REGLAGES_DEFAUT = {
    sacCiment: 35,        // poids du sac de ciment acheté
    estimation: false,    // option « estimation façon entreprise »
    taux: 45,             // € HT de l'heure (artisan maçon, Dordogne)
    margeMat: 15,         // % ajouté sur les matériaux par une entreprise
    tva: 10,              // % (rénovation 10, neuf 20 — la maison neuve force 20)
    nom: '',              // écrit sur la liste en PDF, les devis et les factures
    tel: '',
    // Mon entreprise (entreprise individuelle) — devis et factures
    nomCo: '',            // nom commercial (facultatif)
    adresse: '',          // rue, code postal, ville
    email: '',
    siret: '',            // vide tant qu'il n'est pas attribué
    franchise: true,      // micro-entreprise : TVA non applicable, art. 293 B du CGI
    tvaDoc: 10,           // taux proposé si la TVA est facturée
    assureur: '',         // assurance décennale
    assuranceNum: '',
    assuranceZone: 'France métropolitaine',
    mediateur: '',        // médiateur de la consommation (clients particuliers)
    iban: '',
    validite: 90,         // jours de validité d'un devis
    acompte: 30,          // % demandé à la signature
    echeance: 30          // jours pour payer une facture
};

export function getReglages() {
    return { ...REGLAGES_DEFAUT, ...lire(K.reglages, {}) };
}
export function setReglages(partiel) {
    const r = { ...getReglages(), ...partiel };
    ecrire(K.reglages, r);
    return r;
}
export const ctxCalcul = () => ({ sacCiment: getReglages().sacCiment });

// ─── Prix (option estimation) ────────────────────────────────────────────────

export function getPrix() {
    return { ...PRIX_DEFAUT, ...lire(K.prix, {}) };
}
export function setPrix(k, val) {
    const ov = lire(K.prix, {});
    if (val === null || val === undefined || isNaN(val)) delete ov[k];
    else ov[k] = val;
    ecrire(K.prix, ov);
}
export function resetPrix() { ecrire(K.prix, {}); }
export const prixModifies = () => Object.keys(lire(K.prix, {}));

// ─── Dernières saisies par calculateur ───────────────────────────────────────

export function getSaisie(id) { return lire(K.saisies, {})[id] || null; }
export function setSaisie(id, valeurs) {
    const s = lire(K.saisies, {});
    s[id] = valeurs;
    ecrire(K.saisies, s);
    noterRecent(id);
}

// ─── Calculateurs utilisés récemment (accueil) ───────────────────────────────

export const getRecents = () => lire(K.recents, []);
export function noterRecent(id) {
    const r = getRecents().filter(x => x !== id);
    r.unshift(id);
    ecrire(K.recents, r.slice(0, 6));
}

// ─── Carte d'accueil (première visite) ───────────────────────────────────────

export const accueilVu = () => !!lire(K.accueil, false);
export const fermerAccueil = () => ecrire(K.accueil, true);

// ─── Chantiers ───────────────────────────────────────────────────────────────
// chantier : { id, nom, notes, cree, maj, items: [item], achete: { cléMatériau: true } }
// item     : { id, ouvrage, titre, valeurs, lignes: [{k?, l?, q, u?}], date }
//            ouvrage = id du calculateur ('dalle', 'maison'…) ou null (ancienne donnée)

export function listeChantiers() {
    return lire(K.chantiers, []);
}
function sauverTous(liste) { return ecrire(K.chantiers, liste); }

export function getChantier(id) {
    return listeChantiers().find(c => c.id === id) || null;
}

export function creerChantier(nom) {
    const c = { id: uid(), nom: (nom || '').trim() || 'Nouveau chantier', notes: '', cree: Date.now(), maj: Date.now(), items: [], achete: {} };
    const liste = listeChantiers();
    liste.unshift(c);
    sauverTous(liste);
    return c;
}

export function majChantier(id, fn) {
    const liste = listeChantiers();
    const i = liste.findIndex(c => c.id === id);
    if (i < 0) return null;
    const c = liste[i];
    fn(c);
    c.maj = Date.now();
    liste.splice(i, 1);
    liste.unshift(c);                // le chantier modifié remonte en tête
    sauverTous(liste);
    return c;
}

export function supprimerChantier(id) {
    sauverTous(listeChantiers().filter(c => c.id !== id));
}

export function ajouterItem(chantierId, item) {
    const it = { id: uid(), date: Date.now(), ...item };
    majChantier(chantierId, c => { c.items.push(it); });
    return it;
}
export function remplacerItem(chantierId, itemId, item) {
    majChantier(chantierId, c => {
        const i = c.items.findIndex(x => x.id === itemId);
        if (i >= 0) c.items[i] = { ...c.items[i], ...item, date: Date.now() };
    });
}
/** Article ajouté à la main dans la liste de courses ({ l, q, u }). */
export function ajouterLibre(chantierId, art) {
    const a = { id: uid(), ...art };
    majChantier(chantierId, c => { c.libres = [...(c.libres || []), a]; });
    return a;
}
export function supprimerLibre(chantierId, id) {
    majChantier(chantierId, c => { c.libres = (c.libres || []).filter(x => x.id !== id); });
}

/** Remet un ouvrage retiré à sa place (bouton « Annuler »). */
export function restaurerItem(chantierId, item, index) {
    majChantier(chantierId, c => { c.items.splice(Math.min(index, c.items.length), 0, item); });
}
/** Recrée un chantier supprimé (bouton « Annuler »). */
export function restaurerChantier(chantier) {
    const liste = listeChantiers().filter(c => c.id !== chantier.id);
    liste.unshift(chantier);
    sauverTous(liste);
}
// ─── Pièces d'un chantier (rénovation) : { id, type, nom, L, l, h, portes, fen, fenT } ──
// Un ouvrage calculé pour une pièce garde `piece` (id) et `pre` (variante, ex. 'faience').
export function enregistrerPiece(chantierId, piece) {
    let p = null;
    majChantier(chantierId, c => {
        c.pieces = c.pieces || [];
        const i = piece.id ? c.pieces.findIndex(x => x.id === piece.id) : -1;
        if (i >= 0) { p = { ...c.pieces[i], ...piece }; c.pieces[i] = p; } else { p = { ...piece, id: uid() }; c.pieces.push(p); }
    });
    return p;
}
export function supprimerPiece(chantierId, pieceId) {
    majChantier(chantierId, c => {
        c.pieces = (c.pieces || []).filter(x => x.id !== pieceId);
        c.items.forEach(it => { if (it.piece === pieceId) { delete it.piece; delete it.pre; } });
    });
}

export function supprimerItem(chantierId, itemId) {
    majChantier(chantierId, c => { c.items = c.items.filter(x => x.id !== itemId); });
}

// ─── Devis et factures ────────────────────────────────────────────────────────
// Numéros : D-2026-001 (devis), F-2026-001 (factures et acomptes, une seule suite sans trou),
// A-2026-001 (avoirs). Une facture reçoit son numéro quand on la valide, puis ne change plus.

export const listeDocs = () => lire(K.docs, []);
export const getDoc = id => listeDocs().find(d => d.id === id) || null;
const sauverDocs = l => ecrire(K.docs, l);

/** Prochain numéro d'une série (sans le réserver). */
export function numeroSuivant(prefixe, annee = new Date().getFullYear()) {
    const c = lire(K.compteurs, {});
    const cle = `${prefixe}${annee}`;
    // Sécurité : jamais en dessous d'un numéro déjà utilisé (sauvegarde restaurée…)
    const max = listeDocs().reduce((m, d) => {
        const r = String(d.num || '').match(new RegExp(`^${prefixe}-${annee}-(\\d+)$`));
        return r ? Math.max(m, Number(r[1])) : m;
    }, 0);
    const n = Math.max(c[cle] || 0, max) + 1;
    return { cle, n, num: `${prefixe}-${annee}-${String(n).padStart(3, '0')}` };
}
function reserverNumero(prefixe, annee) {
    const s = numeroSuivant(prefixe, annee);
    const c = lire(K.compteurs, {});
    c[s.cle] = s.n;
    ecrire(K.compteurs, c);
    return s.num;
}

/** Crée un document. Un devis reçoit son numéro tout de suite ; une facture, à sa validation. */
export function creerDoc(doc) {
    const d = { ...doc, id: uid(), cree: Date.now(), maj: Date.now() };
    if (d.type === 'devis' && !d.num) d.num = reserverNumero('D', Number(String(d.date).slice(0, 4)) || new Date().getFullYear());
    const l = listeDocs();
    l.unshift(d);
    sauverDocs(l);
    return d;
}

/** Modifie un document (refusé pour une facture validée, sauf le paiement). */
export function majDoc(id, fn, { force = false } = {}) {
    const l = listeDocs();
    const i = l.findIndex(d => d.id === id);
    if (i < 0) return null;
    const d = l[i];
    if (d.type !== 'devis' && d.statut === 'emise' && !force) return null;
    fn(d);
    d.maj = Date.now();
    sauverDocs(l);
    return d;
}

/** Valide une facture / un acompte / un avoir : numéro définitif, plus modifiable. */
export function validerDoc(id) {
    const d0 = getDoc(id);
    if (!d0 || d0.type === 'devis' || d0.statut === 'emise') return d0;
    const annee = Number(String(d0.date).slice(0, 4)) || new Date().getFullYear();
    const num = reserverNumero(d0.type === 'avoir' ? 'A' : 'F', annee);
    return majDoc(id, d => { d.num = num; d.statut = 'emise'; d.emise = Date.now(); });
}

/** Supprime un document. Une facture validée ne se supprime jamais (on fait un avoir). */
export function supprimerDoc(id) {
    const d = getDoc(id);
    if (!d || (d.type !== 'devis' && d.statut === 'emise')) return false;
    sauverDocs(listeDocs().filter(x => x.id !== id));
    return true;
}
export function restaurerDoc(doc) {
    sauverDocs([doc, ...listeDocs().filter(x => x.id !== doc.id)]);
}

/** Clients déjà utilisés (le plus récent d'abord), pour les reprendre. */
export function clientsConnus() {
    const vus = new Map();
    listeDocs().forEach(d => {
        const n = String(d.client?.nom || '').trim();
        if (n && !vus.has(n.toLowerCase())) vus.set(n.toLowerCase(), d.client);
    });
    return Array.from(vus.values());
}

// ─── Migration des anciennes données (v3 : historique + devis) ───────────────

const INTERMEDIAIRE = /^(volume|surface|terre|terrassement|mortier|gravats)/i;

function ligneAncienne(r) {
    const q = parseFloat(String(r.v).replace(',', '.'));
    if (!(q > 0) || !r.l || INTERMEDIAIRE.test(String(r.l).trim())) return null;
    return { l: String(r.l), q, u: String(r.u || '').split(' ~')[0].trim() };
}

/** Convertit l'historique et les devis v3 en chantiers (une seule fois). */
export function migrer() {
    if (localStorage.getItem(K.migre)) return 0;
    const nouveaux = [];

    // Historique : regroupé par nom de chantier
    const hist = lire(ANCIENS.historique, []);
    if (Array.isArray(hist) && hist.length) {
        const groupes = new Map();
        hist.forEach(h => {
            const nom = (h.name || 'Chantier').trim();
            if (!groupes.has(nom)) groupes.set(nom, []);
            groupes.get(nom).push(h);
        });
        groupes.forEach((entrees, nom) => {
            nouveaux.push({
                id: uid(), nom, notes: 'Récupéré de l\'ancien historique.', cree: entrees[entrees.length - 1].id || Date.now(), maj: entrees[0].id || Date.now(), achete: {},
                items: entrees.map(h => ({
                    id: uid(), ouvrage: null, date: h.id || Date.now(),
                    titre: (h.meta && h.meta.designation) || h.cat || 'Calcul',
                    lignes: (h.data || []).map(ligneAncienne).filter(Boolean)
                }))
            });
        });
    }

    // Devis / estimations / factures : un chantier par document, sans les prix
    const devis = lire(ANCIENS.devis, []);
    if (Array.isArray(devis)) {
        devis.forEach(d => {
            const nom = (d.client && d.client.nom) || (d.chantier && d.chantier.description) || d.num || 'Ancien devis';
            const notes = [d.num ? `Ancien document ${d.num}` : '', d.chantier && d.chantier.adresse ? `Adresse : ${d.chantier.adresse}` : '', d.client && d.client.tel ? `Tél : ${d.client.tel}` : '']
                .filter(Boolean).join('\n');
            nouveaux.push({
                id: uid(), nom: String(nom), notes, cree: d.id || Date.now(), maj: d.id || Date.now(), achete: {},
                items: (d.lignes || []).filter(l => l.designation).map(l => ({
                    id: uid(), ouvrage: null, date: d.id || Date.now(),
                    titre: l.designation,
                    sousTitre: l.qte ? `${l.qte} ${l.unite || ''}`.trim() : '',
                    lignes: (l.materiaux || []).map(ligneAncienne).filter(Boolean)
                }))
            });
        });
    }

    if (nouveaux.length) sauverTous([...listeChantiers(), ...nouveaux].sort((a, b) => (b.maj || 0) - (a.maj || 0)));
    localStorage.setItem(K.migre, '1');
    return nouveaux.length;
}

// ─── Sauvegarde / restauration (fichier .json) ───────────────────────────────

/** Date de la dernière sauvegarde (fichier) — pour le rappel. */
export const derniereSauvegarde = () => Number(localStorage.getItem(K.sauvegarde)) || 0;
export const noterSauvegarde = () => localStorage.setItem(K.sauvegarde, String(Date.now()));

export function exporterDonnees() {
    const stores = {};
    [...Object.values(K), ...Object.values(ANCIENS)].forEach(k => {
        const raw = localStorage.getItem(k);
        if (raw != null) { try { stores[k] = JSON.parse(raw); } catch { /* ignoré */ } }
    });
    return { app: 'kalou-btp', version: 4, date: new Date().toISOString(), stores };
}

/** Fusionne une sauvegarde (rien n'est supprimé). Renvoie le nombre de chantiers importés. */
export function importerDonnees(obj) {
    if (!obj || obj.app !== 'kalou-btp' || !obj.stores) throw new Error('Fichier non reconnu');
    const s = obj.stores;
    let nb = 0;
    if (Array.isArray(s[K.chantiers])) {
        const parId = new Map(listeChantiers().map(c => [c.id, c]));
        s[K.chantiers].forEach(c => { if (c && c.id) { parId.set(c.id, c); nb++; } });
        sauverTous(Array.from(parId.values()).sort((a, b) => (b.maj || 0) - (a.maj || 0)));
    }
    if (s[K.reglages]) ecrire(K.reglages, { ...getReglages(), ...s[K.reglages] });
    if (s[K.prix]) ecrire(K.prix, { ...lire(K.prix, {}), ...s[K.prix] });
    if (Array.isArray(s[K.docs])) {
        const parId = new Map(listeDocs().map(d => [d.id, d]));
        s[K.docs].forEach(d => { if (d && d.id && !(parId.get(d.id)?.statut === 'emise')) parId.set(d.id, d); });
        sauverDocs(Array.from(parId.values()).sort((a, b) => (b.cree || 0) - (a.cree || 0)));
    }
    if (s[K.compteurs] && typeof s[K.compteurs] === 'object') {
        const c = lire(K.compteurs, {});
        Object.entries(s[K.compteurs]).forEach(([k, v]) => { c[k] = Math.max(c[k] || 0, Number(v) || 0); });
        ecrire(K.compteurs, c);
    }
    // Ancienne sauvegarde (v3) : on rejoue la conversion
    if (!s[K.chantiers] && (s[ANCIENS.historique] || s[ANCIENS.devis])) {
        const avant = listeChantiers().length;
        if (s[ANCIENS.historique]) ecrire(ANCIENS.historique, s[ANCIENS.historique]);
        if (s[ANCIENS.devis]) ecrire(ANCIENS.devis, s[ANCIENS.devis]);
        localStorage.removeItem(K.migre);
        migrer();
        nb = listeChantiers().length - avant;
    }
    return nb;
}

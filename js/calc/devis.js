// === DEVIS ET FACTURES (entreprise individuelle) ===
// Calculs purs (aucun DOM) : totaux, TVA ou franchise, devis préparé à partir d'un
// chantier, statut, mentions obligatoires. Les montants sont en euros, au centime.
//
// Document : { id, type: 'devis'|'facture'|'acompte'|'avoir', num, statut, date (AAAA-MM-JJ),
//   client: { nom, adresse, tel, email, pro }, lieu, objet, delai, realisation,
//   lignes: [{ id, t: 'mo'|'mat'|'dep'|'autre'|'titre', l, q, u, pu }],
//   tva: null (franchise, art. 293 B) | 5.5 | 10 | 20, validite (jours), echeance (jours),
//   acompte (% demandé à la signature), conditions, devisId, devisNum, devisDate,
//   factureId, factureNum, deductions: [{ id, num, date, ttc }], payee: { date, mode } | null,
//   chantierId }

import { MATERIAUX, quantiteAchat, libelle, unitePrix } from './materiaux.js';

export const r2 = x => Math.round((Number(x) || 0) * 100 + Number.EPSILON * 100) / 100;

export const TYPES_DOC = {
    devis:   { l: 'Devis',             titre: 'DEVIS',             prefixe: 'D', ic: '📝' },
    facture: { l: 'Facture',           titre: 'FACTURE',           prefixe: 'F', ic: '🧾' },
    acompte: { l: 'Facture d\'acompte', titre: 'FACTURE D\'ACOMPTE', prefixe: 'F', ic: '🧾' },
    avoir:   { l: 'Avoir',             titre: 'AVOIR',             prefixe: 'A', ic: '↩️' }
};
export const estFacture = d => d && d.type !== 'devis';

export const TYPES_LIGNE = {
    mo:    { l: 'Main d\'œuvre',  u: 'h' },
    mat:   { l: 'Fourniture',     u: 'u' },
    dep:   { l: 'Déplacement',    u: 'forfait' },
    autre: { l: 'Autre',          u: 'forfait' },
    titre: { l: 'Titre de partie', u: '' }
};
export const UNITES_DOC = ['h', 'jour', 'forfait', 'm²', 'm³', 'm', 'u', 'sac', 'T', 'kg', 'L', 'km', 'ens.'];
export const MODES_PAIEMENT = ['Virement', 'Chèque', 'Espèces', 'Carte'];
export const MENTION_FRANCHISE = 'TVA non applicable, art. 293 B du CGI';

/** Montant d'une ligne (0 pour un titre). */
export function montantLigne(li) {
    if (!li || li.t === 'titre') return 0;
    return r2((Number(li.q) || 0) * (Number(li.pu) || 0));
}

/**
 * Totaux d'un document.
 * @returns {{ ht, tva, ttc, deduit, net, parType: { mo, mat, autre }, franchise, taux }}
 */
export function totaux(doc) {
    const lignes = (doc && doc.lignes) || [];
    const parType = { mo: 0, mat: 0, autre: 0 };
    let ht = 0;
    lignes.forEach(li => {
        const m = montantLigne(li);
        ht += m;
        if (li.t === 'mo') parType.mo += m; else if (li.t === 'mat') parType.mat += m; else if (li.t !== 'titre') parType.autre += m;
    });
    ht = r2(ht);
    const franchise = doc.tva === null || doc.tva === undefined || doc.tva === 0;
    const taux = franchise ? 0 : Number(doc.tva);
    const tva = r2(ht * taux / 100);
    const ttc = r2(ht + tva);
    const deduit = r2(((doc && doc.deductions) || []).reduce((s, d) => s + (Number(d.ttc) || 0), 0));
    return { ht, tva, ttc, deduit, net: r2(ttc - deduit), franchise, taux,
        parType: { mo: r2(parType.mo), mat: r2(parType.mat), autre: r2(parType.autre) } };
}

/** Sous-totaux par partie (titre) : [{ index du titre, l, total }]. */
export function sousTotaux(lignes = []) {
    const res = [];
    let cur = null;
    lignes.forEach((li, i) => {
        if (li.t === 'titre') { cur = { i, l: li.l, total: 0, nb: 0 }; res.push(cur); }
        else if (cur) { cur.total = r2(cur.total + montantLigne(li)); cur.nb++; }
    });
    return res;
}

// ─── Dates ──────────────────────────────────────────────────────────────────

export const aujourdhui = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 'AAAA-MM-JJ' + n jours → 'AAAA-MM-JJ'. */
export function plusJours(iso, n) {
    const [a, m, j] = String(iso).split('-').map(Number);
    const d = new Date(a, (m || 1) - 1, j || 1);
    d.setDate(d.getDate() + (Number(n) || 0));
    return aujourdhui(d);
}
export function dateLongue(iso) {
    if (!iso) return '';
    const [a, m, j] = String(iso).split('-').map(Number);
    return new Date(a, m - 1, j).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
export function dateCourteFr(iso) {
    if (!iso) return '';
    const [a, m, j] = String(iso).split('-');
    return `${j}/${m}/${a}`;
}

/** Date limite : validité du devis ou échéance de la facture. */
export function dateLimite(doc) {
    if (doc.type === 'devis') return plusJours(doc.date, doc.validite ?? 90);
    if (doc.type === 'avoir') return '';
    return plusJours(doc.date, doc.echeance ?? 30);
}

/**
 * Statut affiché : { c: code, l: libellé, ton: 'gris'|'bleu'|'vert'|'rouge'|'orange' }.
 */
export function statut(doc, auj = aujourdhui()) {
    if (doc.type === 'devis') {
        if (doc.statut === 'accepte') return { c: 'accepte', l: 'Accepté', ton: 'vert' };
        if (doc.statut === 'refuse') return { c: 'refuse', l: 'Refusé', ton: 'gris' };
        if (doc.statut === 'envoye') {
            if (dateLimite(doc) < auj) return { c: 'expire', l: 'Expiré', ton: 'gris' };
            return { c: 'envoye', l: 'Envoyé', ton: 'bleu' };
        }
        return { c: 'brouillon', l: 'Brouillon', ton: 'orange' };
    }
    if (doc.statut !== 'emise') return { c: 'brouillon', l: 'Brouillon', ton: 'orange' };
    if (doc.type === 'avoir') return { c: 'emise', l: 'Émis', ton: 'bleu' };
    if (doc.payee) return { c: 'payee', l: 'Payée', ton: 'vert' };
    if (dateLimite(doc) < auj) return { c: 'retard', l: 'En retard', ton: 'rouge' };
    return { c: 'attente', l: 'À encaisser', ton: 'bleu' };
}

// ─── Devis préparé à partir d'un chantier ─────────────────────────────────────

let _n = 0;
export const idLigne = () => 'l' + Date.now().toString(36) + (_n++).toString(36);

/** Coût d'achat d'un matériau (unité d'achat), hors taxes si l'entreprise récupère la TVA. */
export function prixAchat(k, prix, franchise) {
    const ttc = Number(prix[k] ?? (MATERIAUX[k] && MATERIAUX[k].prix) ?? 0);
    return franchise ? ttc : ttc / 1.2;            // prix du catalogue = TTC négoce
}

/** Arrondit les heures au demi-heure supérieur (au moins 1 h si du travail est compté). */
export const heuresArrondies = h => (h > 0 ? Math.max(1, Math.ceil(h * 2 - 1e-9) / 2) : 0);

/**
 * Lignes d'un devis à partir des ouvrages d'un chantier.
 * @param {Array<{titre, resume, h}>} ouvrages   ouvrages recalculés
 * @param {Array} fournitures                    liste de courses consolidée ({ k?, l?, q, u?, ref? })
 * @param {object} o  { taux, margeMat, tva (null = franchise), prix, ctx, detail: true (une ligne par matériau) | false (forfait) }
 */
export function lignesDepuisChantier(ouvrages, fournitures, o) {
    const franchise = o.tva === null || o.tva === undefined;
    const coef = 1 + (Number(o.margeMat) || 0) / 100;
    const lignes = [];
    const resumeTxt = r => (r || []).slice(0, 2).map(k => `${k.l} ${k.v}`).join(', ');

    // Main d'œuvre : une ligne par ouvrage
    const mo = ouvrages.filter(x => x.titre);
    if (mo.length) {
        lignes.push({ id: idLigne(), t: 'titre', l: 'Main d\'œuvre', q: 0, u: '', pu: 0 });
        mo.forEach(x => {
            const h = heuresArrondies(x.h || 0);
            const det = resumeTxt(x.resume);
            lignes.push({ id: idLigne(), t: 'mo', l: `${x.titre}${det ? ` (${det})` : ''}`, q: h || 1, u: h ? 'h' : 'forfait', pu: h ? r2(o.taux) : 0 });
        });
    }

    // Fournitures
    const mats = fournitures.filter(li => li && li.q > 0);
    if (mats.length) {
        lignes.push({ id: idLigne(), t: 'titre', l: 'Fournitures', q: 0, u: '', pu: 0 });
        if (o.detail) {
            mats.forEach(li => {
                if (li.k && MATERIAUX[li.k]) {
                    const q = quantiteAchat(li.k, li.q, o.ctx || {});
                    const nom = li.l || libelle(li.k, o.ctx || {});
                    lignes.push({ id: idLigne(), t: 'mat', l: li.ref ? `${nom} — ${li.ref}` : nom, q, u: uniteDoc(li.k, o.ctx), pu: r2(prixAchat(li.k, o.prix || {}, franchise) * coef) });
                } else {
                    lignes.push({ id: idLigne(), t: 'mat', l: li.l || 'Article', q: r2(li.q), u: li.u || 'u', pu: 0 });
                }
            });
        } else {
            let total = 0;
            mats.forEach(li => {
                if (li.k && MATERIAUX[li.k]) total += quantiteAchat(li.k, li.q, o.ctx || {}) * prixAchat(li.k, o.prix || {}, franchise) * coef;
            });
            lignes.push({ id: idLigne(), t: 'mat', l: 'Fournitures et matériaux (détail sur demande)', q: 1, u: 'forfait', pu: r2(total) });
        }
    }
    return lignes;
}

/** Unité courte pour le devis (« sac », « T », « m² »…). */
export function uniteDoc(k, ctx = {}) {
    const m = MATERIAUX[k];
    if (!m) return 'u';
    if (m.pack) return m.pack.nom || 'u';                 // « sac », « rouleau »… (le poids est dans la désignation)
    return { u: 'u', m2: 'm²', ml: 'm', m3: 'm³', L: 'L', T: 'T', kg: 'kg', jour: 'jour' }[m.base] || unitePrix(k, ctx);
}

// ─── Documents dérivés ──────────────────────────────────────────────────────

const copieLignes = lignes => (lignes || []).map(li => ({ ...li, id: idLigne() }));
const copieClient = c => ({ nom: '', adresse: '', tel: '', email: '', pro: false, ...(c || {}) });

/** Facture (finale) à partir d'un devis ; les acomptes déjà facturés sont déduits. */
export function factureDepuisDevis(devis, acomptes = [], reglages = {}) {
    return {
        type: 'facture', statut: 'brouillon', date: aujourdhui(),
        client: copieClient(devis.client), lieu: devis.lieu || '', objet: devis.objet || '',
        realisation: '', lignes: copieLignes(devis.lignes), tva: devis.tva ?? null,
        echeance: reglages.echeance ?? 30, conditions: '',
        devisId: devis.id, devisNum: devis.num, devisDate: devis.date, chantierId: devis.chantierId || null,
        deductions: acomptes.filter(a => a.statut === 'emise').map(a => ({ id: a.id, num: a.num, date: a.date, ttc: totaux(a).ttc }))
    };
}

/** Facture d'acompte : pourcentage du devis. */
export function acompteDepuisDevis(devis, pct, reglages = {}) {
    const t = totaux(devis);
    const p = Number(pct) || 30;
    return {
        type: 'acompte', statut: 'brouillon', date: aujourdhui(),
        client: copieClient(devis.client), lieu: devis.lieu || '', objet: devis.objet || '',
        lignes: [{ id: idLigne(), t: 'autre', l: `Acompte de ${String(p).replace('.', ',')} % sur le devis n° ${devis.num} du ${dateCourteFr(devis.date)}${devis.objet ? ` (${devis.objet})` : ''}`, q: 1, u: 'forfait', pu: r2(t.ht * p / 100) }],
        tva: devis.tva ?? null, echeance: reglages.echeanceAcompte ?? 8, conditions: '',
        devisId: devis.id, devisNum: devis.num, devisDate: devis.date, chantierId: devis.chantierId || null, deductions: []
    };
}

/** Avoir : annule tout ou partie d'une facture émise. */
export function avoirDepuisFacture(f) {
    return {
        type: 'avoir', statut: 'brouillon', date: aujourdhui(),
        client: copieClient(f.client), lieu: f.lieu || '', objet: f.objet || '',
        lignes: copieLignes(f.lignes), tva: f.tva ?? null, conditions: '',
        factureId: f.id, factureNum: f.num, factureDate: f.date, chantierId: f.chantierId || null, deductions: []
    };
}

/** Un devis tout neuf (vide ou avec des lignes). */
export function nouveauDevis(reglages = {}, extra = {}) {
    return {
        type: 'devis', statut: 'brouillon', date: aujourdhui(),
        client: copieClient(), lieu: '', objet: '', delai: '',
        lignes: [], tva: reglages.franchise === false ? (reglages.tvaDoc ?? 10) : null,
        validite: reglages.validite ?? 90, acompte: reglages.acompte ?? 30, conditions: '',
        chantierId: null, ...extra
    };
}

// ─── Contrôles avant envoi ──────────────────────────────────────────────────

/** Ce qui manque sur le document : { bloquant: [], conseils: [] }. */
export function controler(doc, ent = {}) {
    const bloquant = [], conseils = [];
    if (!String(ent.nom || '').trim()) bloquant.push('Ton nom (Réglages › Mon entreprise)');
    if (!String(ent.adresse || '').trim()) bloquant.push('Ton adresse (Réglages › Mon entreprise)');
    if (!String(doc.client?.nom || '').trim()) bloquant.push('Le nom du client');
    const vraies = (doc.lignes || []).filter(li => li.t !== 'titre');
    if (!vraies.length) bloquant.push('Au moins une ligne');
    vraies.forEach((li, i) => { if (!String(li.l || '').trim()) bloquant.push(`La désignation de la ligne ${i + 1}`); });
    if (vraies.some(li => !(Number(li.pu) > 0))) conseils.push('Une ligne a un prix à 0 €');
    if (!String(doc.client?.adresse || '').trim()) conseils.push('L\'adresse du client');
    if (!String(ent.siret || '').trim()) conseils.push(estFacture(doc) ? 'Pas de SIRET : obligatoire sur une facture dès que tu l\'as' : 'Pas de SIRET : « en cours d\'immatriculation » sera écrit');
    if (!String(ent.assureur || '').trim()) conseils.push('Assurance décennale non renseignée (obligatoire en maçonnerie)');
    if (doc.type === 'facture' && !String(doc.realisation || '').trim()) conseils.push('La date des travaux (« Travaux réalisés »)');
    return { bloquant, conseils };
}

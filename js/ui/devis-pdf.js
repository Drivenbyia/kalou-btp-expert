// Devis, facture, facture d'acompte et avoir en PDF (A4), avec les mentions
// obligatoires d'une entreprise individuelle du bâtiment. Aucune dépendance, aucun DOM.

import { Pdf, A4, couper, largeur } from '../core/pdf.js';
import { fmt } from '../core/format.js';
import { TYPES_DOC, totaux, montantLigne, sousTotaux, dateLongue, dateCourteFr, dateLimite, MENTION_FRANCHISE } from '../calc/devis.js';

const C = {
    encre: '#15171A', gris: '#5F6670', trait: '#C9CFD6', fondInfo: '#F6F7F9',
    marque: '#FF7A00', marqueFonce: '#B45309', marqueDoux: '#FFF2E5', entete: '#2B2F36', blanc: '#FFFFFF', vert: '#15803D'
};
const M = 36;
const LARG = A4.w - 2 * M;
const BAS = A4.h - 50;
const COLS = [['d', 'Désignation', 0], ['q', 'Qté', 44], ['u', 'Unité', 50], ['p', 'Prix unit.', 70], ['t', 'Total', 74]];
COLS[0][2] = LARG - COLS.reduce((s, c) => s + c[2], 0);
const X = {};
COLS.reduce((x, [k, , w]) => { X[k] = { x, w }; return x + w; }, M);

export const euro = n => `${fmt(n, 2)} €`;
const qte = q => fmt(q, Number.isInteger(Number(q)) ? 0 : 2);

/** Nom affiché de l'entreprise individuelle : « Pascal Durand EI » (mention EI obligatoire). */
export function nomEI(ent) {
    const n = String(ent.nom || '').trim();
    if (!n) return '';
    return /\b(EI|entrepreneur individuel)\b/i.test(n) ? n : `${n} EI`;
}

export function nomFichierDoc(doc) {
    const t = { devis: 'Devis', facture: 'Facture', acompte: 'Facture acompte', avoir: 'Avoir' }[doc.type] || 'Document';
    const client = String(doc.client?.nom || '').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${t} ${doc.num || 'brouillon'}${client ? ` - ${client}` : ''}.pdf`;
}

/**
 * @param {object} doc  document (voir js/calc/devis.js)
 * @param {object} ent  réglages « Mon entreprise »
 * @returns {{ octets, nomFichier, pages }}
 */
export function pdfDoc(doc, ent = {}) {
    const T = TYPES_DOC[doc.type] || TYPES_DOC.devis;
    const tot = totaux(doc);
    const avecTva = !tot.franchise;
    const brouillon = doc.type !== 'devis' && doc.statut !== 'emise';
    const pdf = new Pdf({ titre: `${T.l} ${doc.num || ''} — ${doc.client?.nom || ''}`, auteur: nomEI(ent) || 'Kalou BTP' });
    let y;

    // ── En-tête : entreprise à gauche, document à droite ──
    pdf.rect(0, 0, A4.w, 6, { fond: C.marque });
    const wG = LARG * 0.55;
    y = 40;
    pdf.texte(M, y, nomEI(ent) || 'Nom de l\'entreprise', { taille: 14, gras: true });
    y += 14;
    if (ent.nomCo) { pdf.texte(M, y, ent.nomCo, { taille: 10.5, gras: true, couleur: C.marqueFonce }); y += 13; }
    const lignesEnt = [
        ...String(ent.adresse || '').split('\n').map(s => s.trim()).filter(Boolean),
        [ent.tel ? `Tél. ${ent.tel}` : '', ent.email || ''].filter(Boolean).join(' · '),
        `SIRET : ${String(ent.siret || '').trim() || 'en cours d\'immatriculation'}`
    ].filter(Boolean);
    lignesEnt.forEach(l => couper(l, 9.5, wG).forEach(t => { pdf.texte(M, y, t, { taille: 9.5 }); y += 12; }));
    const yG = y;

    const xD = A4.w - M;
    pdf.texte(xD, 44, brouillon ? `${T.titre} (BROUILLON)` : T.titre, { taille: brouillon ? 15 : 20, gras: true, align: 'right', couleur: brouillon ? C.marqueFonce : C.encre });
    let yd = 62;
    const infoD = (l, v, g = false) => { pdf.texte(xD, yd, `${l} ${v}`, { taille: 10, gras: g, align: 'right' }); yd += 13; };
    infoD('N°', doc.num || '— (attribué à la validation)', true);
    infoD('Date :', dateLongue(doc.date));
    if (doc.type === 'devis') infoD('Valable jusqu\'au', dateLongue(dateLimite(doc)));
    else if (doc.type !== 'avoir') infoD('À payer avant le', dateLongue(dateLimite(doc)), true);

    // ── Client (cadre à droite) ──
    y = Math.max(yG, yd) + 8;
    const xC = M + LARG * 0.5, wC = LARG * 0.5;
    const cl = doc.client || {};
    const lignesCl = [
        ...couper(cl.nom || '', 11, wC - 20, true).map(t => [t, true]),
        ...String(cl.adresse || '').split('\n').filter(s => s.trim()).flatMap(s => couper(s.trim(), 10, wC - 20)).map(t => [t, false]),
        ...[cl.tel, cl.email].filter(Boolean).map(t => [t, false])
    ];
    const hC = 22 + lignesCl.length * 13 + 4;
    pdf.rect(xC, y, wC, hC, { fond: C.fondInfo, trait: C.trait });
    pdf.texte(xC + 10, y + 14, doc.type === 'devis' ? 'CLIENT' : 'FACTURÉ À', { taille: 8.5, gras: true, couleur: C.gris });
    lignesCl.forEach(([t, g], i) => pdf.texte(xC + 10, y + 29 + i * 13, t, { taille: g ? 11 : 10, gras: g }));

    // ── Informations du chantier (à gauche du cadre client) ──
    const infos = [];
    if (doc.objet) infos.push(['Objet', doc.objet]);
    if (doc.lieu) infos.push(['Lieu des travaux', doc.lieu]);
    if (doc.type === 'devis' && doc.delai) infos.push(['Délai / durée', doc.delai]);
    if (doc.realisation) infos.push(['Travaux réalisés', doc.realisation]);
    if (doc.devisNum) infos.push(['Selon devis', `n° ${doc.devisNum} du ${dateCourteFr(doc.devisDate)}`]);
    if (doc.factureNum) infos.push(['Avoir sur facture', `n° ${doc.factureNum} du ${dateCourteFr(doc.factureDate)}`]);
    let yi = y + 12;
    const wI = LARG * 0.5 - 14;
    infos.forEach(([l, v]) => {
        pdf.texte(M, yi, l.toUpperCase(), { taille: 8, gras: true, couleur: C.gris });
        yi += 11;
        couper(v, 10, wI, true).slice(0, 4).forEach(t => { pdf.texte(M, yi, t, { taille: 10, gras: true }); yi += 12.5; });
        yi += 4;
    });
    y = Math.max(y + hC, yi) + 14;

    // ── Tableau des lignes ──
    const verticales = (y0, h) => {
        COLS.forEach(([k]) => pdf.trait(X[k].x, y0, X[k].x, y0 + h, { couleur: C.trait }));
        pdf.trait(M + LARG, y0, M + LARG, y0 + h, { couleur: C.trait });
    };
    const enteteTableau = () => {
        pdf.rect(M, y, LARG, 20, { fond: C.entete });
        COLS.forEach(([k, t]) => {
            const c = X[k];
            const lib = avecTva && (k === 'p' || k === 't') ? `${t} HT` : t;
            if (k === 'd' || k === 'u') pdf.texte(c.x + 6, y + 13.5, lib, { taille: 8.5, gras: true, couleur: C.blanc });
            else pdf.texte(c.x + c.w - 5, y + 13.5, lib, { taille: 8.5, gras: true, couleur: C.blanc, align: 'right' });
        });
        y += 20;
    };
    const nouvellePage = () => { pdf.ajouterPage(); y = 36; enteteTableau(); };
    const st = new Map(sousTotaux(doc.lignes).map(s => [s.i, s]));
    let titreCourant = null;
    const fermerPartie = () => {
        if (!titreCourant || titreCourant.nb < 2) { titreCourant = null; return; }
        if (y + 18 > BAS) nouvellePage();
        pdf.rect(M, y, LARG, 18, { fond: C.fondInfo });
        pdf.trait(M, y + 18, M + LARG, y + 18, { couleur: C.trait });
        pdf.trait(M, y, M, y + 18, { couleur: C.trait }); pdf.trait(M + LARG, y, M + LARG, y + 18, { couleur: C.trait });
        pdf.texte(X.p.x + X.p.w - 5, y + 12.5, `Sous-total ${titreCourant.l}`.slice(0, 60), { taille: 9, gras: true, couleur: C.gris, align: 'right' });
        pdf.texte(X.t.x + X.t.w - 5, y + 12.5, euro(titreCourant.total), { taille: 9.5, gras: true, align: 'right' });
        y += 18;
        titreCourant = null;
    };

    enteteTableau();
    (doc.lignes || []).forEach((li, i) => {
        if (li.t === 'titre') {
            fermerPartie();
            if (y + 19 + 22 > BAS) nouvellePage();
            pdf.rect(M, y, LARG, 19, { fond: C.marqueDoux });
            pdf.trait(M, y + 19, M + LARG, y + 19, { couleur: C.trait });
            pdf.trait(M, y, M, y + 19, { couleur: C.trait }); pdf.trait(M + LARG, y, M + LARG, y + 19, { couleur: C.trait });
            pdf.texte(M + 8, y + 13, String(li.l || '').toUpperCase(), { taille: 9.5, gras: true, couleur: C.marqueFonce });
            y += 19;
            titreCourant = st.get(i) || null;
            return;
        }
        const ln = couper(li.l || '', 9.5, X.d.w - 12);
        const h = Math.max(20, 8 + ln.length * 11.5);
        if (y + h > BAS) nouvellePage();
        const base = y + 13.5;
        ln.forEach((t, j) => pdf.texte(X.d.x + 6, base + j * 11.5, t, { taille: 9.5 }));
        pdf.texte(X.q.x + X.q.w - 5, base, qte(li.q), { taille: 9.5, gras: true, align: 'right' });
        let tu = 9;
        while (tu > 6.5 && largeur(li.u || '', tu) > X.u.w - 8) tu -= 0.5;
        pdf.texte(X.u.x + 5, base, li.u || '', { taille: tu });
        pdf.texte(X.p.x + X.p.w - 5, base, euro(li.pu), { taille: 9.5, align: 'right' });
        pdf.texte(X.t.x + X.t.w - 5, base, euro(montantLigne(li)), { taille: 9.5, gras: true, align: 'right' });
        verticales(y, h);
        pdf.trait(M, y + h, M + LARG, y + h, { couleur: C.trait });
        y += h;
    });
    fermerPartie();

    // ── Totaux ──
    const lignesTot = [];
    if (avecTva) {
        lignesTot.push(['Total HT', euro(tot.ht), false]);
        lignesTot.push([`TVA ${fmt(tot.taux, tot.taux % 1 ? 1 : 0)} %`, euro(tot.tva), false]);
        lignesTot.push([doc.type === 'avoir' ? 'Total de l\'avoir TTC' : 'Total TTC', euro(tot.ttc), !tot.deduit]);
    } else {
        lignesTot.push([doc.type === 'avoir' ? 'Total de l\'avoir' : 'Total', euro(tot.ttc), !tot.deduit]);
    }
    (doc.deductions || []).forEach(d => lignesTot.push([`Acompte ${d.num} déjà facturé`, `- ${euro(d.ttc)}`, false]));
    if (tot.deduit) lignesTot.push(['Reste à payer', euro(tot.net), true]);
    const hTot = lignesTot.length * 21 + (avecTva ? 0 : 14);
    if (y + 12 + hTot > BAS) { pdf.ajouterPage(); y = 36; } else y += 12;
    const wTl = 170, xTl = M + LARG - wTl - 88;
    lignesTot.forEach(([l, v, g], i) => {
        const yy = y + i * 21;
        if (g) pdf.rect(xTl - 6, yy, wTl + 88 + 6, 21, { fond: C.marqueDoux, trait: C.marque, ep: 1 });
        pdf.texte(xTl + wTl, yy + 14.5, l, { taille: g ? 11 : 10, gras: g, align: 'right' });
        pdf.texte(M + LARG - 6, yy + 14.5, v, { taille: g ? 12 : 10, gras: true, align: 'right' });
    });
    y += lignesTot.length * 21;
    if (!avecTva) { pdf.texte(M + LARG - 6, y + 12, MENTION_FRANCHISE, { taille: 9, gras: true, align: 'right' }); y += 14; }
    y += 14;

    // Payée
    if (doc.payee && doc.type !== 'avoir') {
        if (y + 26 > BAS) { pdf.ajouterPage(); y = 36; }
        pdf.rect(M, y, LARG, 24, { fond: '#E9F7EE', trait: C.vert, ep: 1 });
        pdf.texte(M + 10, y + 16, `ACQUITTÉE — payée le ${dateCourteFr(doc.payee.date)}${doc.payee.mode ? ` par ${doc.payee.mode.toLowerCase()}` : ''}`, { taille: 11, gras: true, couleur: C.vert });
        y += 34;
    }

    // ── Conditions et mentions ──
    const paras = [];
    if (doc.type === 'devis') {
        const pct = Number(doc.acompte) || 0;
        paras.push(['Conditions', [
            `Devis gratuit, valable ${doc.validite ?? 90} jours (jusqu'au ${dateCourteFr(dateLimite(doc))}).`,
            pct > 0 ? `Acompte de ${fmt(pct, pct % 1 ? 1 : 0)} % à la signature, soit ${euro(tot.ttc * pct / 100)}. Solde à la fin des travaux.` : 'Paiement à la fin des travaux.',
            'Règlement par virement ou chèque.',
            'Tout travail non prévu au devis fera l\'objet d\'un accord écrit (avenant) avant d\'être réalisé.'
        ].join(' ')]);
    } else if (doc.type !== 'avoir') {
        const mentions = [
            `Date d'échéance : ${dateCourteFr(dateLimite(doc))}.`,
            'Pas d\'escompte pour paiement anticipé.',
            'En cas de retard, pénalités au taux de trois fois le taux d\'intérêt légal.'
        ];
        if (doc.client?.pro) mentions.push('Indemnité forfaitaire pour frais de recouvrement : 40 €.');
        paras.push(['Paiement', mentions.join(' ')]);
    } else {
        paras.push(['Avoir', `Cet avoir annule ${doc.factureNum ? `la facture n° ${doc.factureNum}` : 'la facture'} pour le montant indiqué.`]);
    }
    if (ent.iban && doc.type !== 'avoir') paras.push(['Coordonnées bancaires', `IBAN ${ent.iban}`]);
    if (doc.conditions && doc.conditions.trim()) paras.push(['Remarques', doc.conditions.trim()]);
    if (ent.assureur) paras.push(['Assurance décennale', `${ent.assureur}${ent.assuranceNum ? `, contrat n° ${ent.assuranceNum}` : ''}. Couverture géographique : ${ent.assuranceZone || 'France métropolitaine'}.`]);
    if (ent.mediateur && !doc.client?.pro) paras.push(['Médiation de la consommation', `En cas de litige, le client particulier peut recourir gratuitement au médiateur : ${ent.mediateur}.`]);

    paras.forEach(([titre, txt]) => {
        const ls = couper(txt, 9, LARG);
        if (y + 12 + ls.length * 11 > BAS) { pdf.ajouterPage(); y = 36; }
        pdf.texte(M, y, titre.toUpperCase(), { taille: 8, gras: true, couleur: C.gris });
        y += 11;
        ls.forEach(t => { pdf.texte(M, y, t, { taille: 9 }); y += 11; });
        y += 6;
    });

    // ── Bon pour accord (devis) ──
    if (doc.type === 'devis') {
        const hS = 96;
        if (y + 8 + hS > BAS) { pdf.ajouterPage(); y = 36; } else y += 6;
        const wS = (LARG - 14) / 2;
        pdf.rect(M, y, wS, hS, { trait: '#8A929C' });
        pdf.texte(M + 8, y + 14, 'L\'entreprise', { taille: 9, gras: true, couleur: C.gris });
        pdf.texte(M + 8, y + 27, nomEI(ent), { taille: 9 });
        const xS = M + wS + 14;
        pdf.rect(xS, y, wS, hS, { trait: '#8A929C', fond: '#FFFFFF' });
        pdf.texte(xS + 8, y + 14, 'Bon pour accord — le client', { taille: 9, gras: true, couleur: C.gris });
        couper('Date et signature, précédées de la mention « Devis reçu avant l\'exécution des travaux, bon pour accord »', 8, wS - 16)
            .forEach((t, i) => pdf.texte(xS + 8, y + 27 + i * 10, t, { taille: 8, couleur: C.gris }));
        y += hS + 10;
    }

    // ── Pied de page ──
    const nb = pdf.pages.length;
    const pied = [nomEI(ent), ent.nomCo, `SIRET ${String(ent.siret || '').trim() || 'en cours d\'immatriculation'}`, tot.franchise ? MENTION_FRANCHISE : ''].filter(Boolean).join(' · ');
    pdf.pages.forEach((_, i) => {
        pdf.page = i;
        pdf.trait(M, A4.h - 36, A4.w - M, A4.h - 36, { couleur: C.trait });
        pdf.texte(M, A4.h - 24, couper(pied, 7.5, LARG - 120)[0], { taille: 7.5, couleur: C.gris });
        pdf.texte(A4.w - M, A4.h - 24, `${T.l} ${doc.num || 'brouillon'} · page ${i + 1} / ${nb}`, { taille: 7.5, gras: true, couleur: C.gris, align: 'right' });
    });

    return { octets: pdf.octets(), nomFichier: nomFichierDoc(doc), pages: nb };
}

// Écrans « Devis et factures » : liste, éditeur de devis / facture, envoi en PDF,
// acompte, facture, avoir, paiement. Entreprise individuelle (franchise de TVA par défaut).

import { esc, fmt, num } from '../core/format.js';
import {
    listeDocs, getDoc, creerDoc, majDoc, validerDoc, supprimerDoc, restaurerDoc, numeroSuivant, clientsConnus,
    getReglages, getPrix, ctxCalcul, getChantier, listeChantiers
} from '../core/store.js';
import {
    TYPES_DOC, TYPES_LIGNE, UNITES_DOC, MODES_PAIEMENT, MENTION_FRANCHISE, estFacture, totaux, montantLigne, sousTotaux,
    statut, dateLimite, dateCourteFr, aujourdhui, idLigne, r2, nouveauDevis, lignesDepuisChantier,
    factureDepuisDevis, acompteDepuisDevis, avoirDepuisFacture, controler
} from '../calc/devis.js';
import { pdfDoc } from '../ui/devis-pdf.js';
import { ICONES, toast, partagerFichier, confirmer, ouvrirFeuille, fermerFeuille, apresFeuille, dateCourte } from '../ui/dom.js';
import { aller, entete, retourVers } from '../app.js';
import { barreActions } from './commun.js';
import { donneesListe } from './chantiers.js';

const euro = n => `${fmt(n, 2)} €`;
const virgule = x => (x === '' || x === null || x === undefined) ? '' : String(x).replace('.', ',');
const prixTxt = x => (Number(x) || 0) % 1 ? (Number(x) || 0).toFixed(2).replace('.', ',') : String(Number(x) || 0);
const badge = s => `<span class="badge ${s.ton}">${esc(s.l)}</span>`;
const nomDoc = d => `${TYPES_DOC[d.type].l} ${d.num || '(brouillon)'}`;

// Saisie pas encore écrite (enregistrée à chaque changement d'écran, voir app.js)
const CHAMPS_EDIT = ['client', 'lieu', 'objet', 'delai', 'realisation', 'lignes', 'tva', 'validite', 'acompte', 'echeance', 'conditions', 'date'];
let _enAttente = null, _tSave = null;
export function enregistrerEnAttente() {
    clearTimeout(_tSave);
    const f = _enAttente;
    _enAttente = null;
    if (f) f();
}

// ─── Liste ──────────────────────────────────────────────────────────────────

export function vueDocs(root, params) {
    entete({ titre: 'Devis et factures' });
    const onglet = params.f === 'factures' ? 'factures' : 'devis';
    const docs = listeDocs();
    const devis = docs.filter(d => d.type === 'devis');
    const factures = docs.filter(estFacture);
    const auj = aujourdhui();
    const r = getReglages();

    const carte = d => {
        const s = statut(d, auj);
        const t = totaux(d);
        return `<button class="card ch-card doc-card" data-doc="${esc(d.id)}">
            <span class="av">${TYPES_DOC[d.type].ic}</span>
            <span class="tx"><b>${esc(d.client?.nom || 'Client à renseigner')}</b>
                <small>${esc(d.num || 'Brouillon')}${d.type === 'acompte' ? ' · acompte' : d.type === 'avoir' ? ' · avoir' : ''}${d.objet ? ` · ${esc(d.objet)}` : ''}</small>
                <small>${badge(s)} <span class="dc-date">${esc(dateCourteFr(d.date))}</span></small></span>
            <span class="mt">${euro(t.net)}</span>
        </button>`;
    };

    let corps;
    if (onglet === 'devis') {
        corps = devis.length ? devis.map(carte).join('') : `
            <div class="card" style="text-align:center;padding:26px 18px">
                <div style="font-size:42px">📝</div>
                <h2 style="margin:8px 0 6px">Aucun devis</h2>
                <p class="hint">Fais un devis à partir d'un chantier (main d'œuvre et matériaux déjà calculés) ou un devis vide.</p>
            </div>`;
    } else {
        const annee = auj.slice(0, 4);
        const aEnc = factures.filter(d => ['attente', 'retard'].includes(statut(d, auj).c)).reduce((s, d) => s + totaux(d).net, 0);
        const ca = factures.reduce((s, d) => {
            if (d.statut !== 'emise') return s;
            const t = totaux(d);
            const montant = t.franchise ? t.net : r2(t.ht - t.deduit / (1 + t.taux / 100));
            if (d.type === 'avoir' && String(d.date).startsWith(annee)) return s - (t.franchise ? t.ttc : t.ht);
            if (d.type !== 'avoir' && d.payee && String(d.payee.date).startsWith(annee)) return s + montant;
            return s;
        }, 0);
        const retard = factures.filter(d => statut(d, auj).c === 'retard').length;
        corps = `
            ${factures.length ? `<div class="kpis" style="margin-bottom:12px">
                <div class="kpi"><small>À encaisser</small><b>${euro(aEnc)}</b></div>
                <div class="kpi"><small>Encaissé en ${annee}${r.franchise ? '' : ' (HT)'}</small><b>${euro(ca)}</b></div>
            </div>
            ${retard ? `<p class="banner">⏰ <span><b>${retard} facture${retard > 1 ? 's' : ''} en retard</b>Relance le client, puis touche « Marquer payée » quand c'est réglé.</span></p>` : ''}` : ''}
            ${factures.length ? factures.map(carte).join('') : `
            <div class="card" style="text-align:center;padding:26px 18px">
                <div style="font-size:42px">🧾</div>
                <h2 style="margin:8px 0 6px">Aucune facture</h2>
                <p class="hint">Une facture se fait à partir d'un devis accepté : ouvre le devis, puis « Faire la facture ». Tu peux aussi demander un acompte.</p>
            </div>`}
            ${factures.length ? `<p class="hint" style="margin:12px 4px;color:var(--muted)">« Encaissé » = factures marquées payées cette année, avoirs déduits : c'est le chiffre d'affaires à déclarer${r.franchise ? ' (micro-entreprise)' : ''}.</p>` : ''}`;
    }

    root.innerHTML = `
        ${!r.nom || !r.adresse ? `<button class="banner" id="ent" style="width:100%;text-align:left">🧰 <span><b>Remplis d'abord « Mon entreprise »</b>Ton nom et ton adresse doivent être sur chaque devis. Touche ici.</span></button>` : ''}
        <div class="tabs2" role="tablist">
            <button data-onglet="devis" class="${onglet === 'devis' ? 'on' : ''}">Devis (${devis.length})</button>
            <button data-onglet="factures" class="${onglet === 'factures' ? 'on' : ''}">Factures (${factures.length})</button>
        </div>
        ${corps}`;

    root.querySelectorAll('[data-onglet]').forEach(b => b.addEventListener('click', () =>
        aller(b.dataset.onglet === 'factures' ? '#/devis?f=factures' : '#/devis', { remplacer: true })));
    root.querySelectorAll('[data-doc]').forEach(b => b.addEventListener('click', () => aller(`#/doc/${b.dataset.doc}`)));
    const be = root.querySelector('#ent');
    if (be) be.addEventListener('click', () => aller('#/reglages?s=entreprise'));

    const bar = barreActions(`<button class="btn btn-primary" data-act="nouveau">${ICONES.plus}<span>Nouveau devis</span></button>`);
    bar.addEventListener('click', e => { if (e.target.closest('[data-act]')) choisirDepart(); });
}

// ─── Création d'un devis ────────────────────────────────────────────────────

/** Feuille « Nouveau devis » : vide ou à partir d'un chantier. */
function choisirDepart() {
    const chs = listeChantiers().filter(c => c.items.length || (c.libres || []).length).slice(0, 8);
    ouvrirFeuille(`
        <h2>Nouveau devis</h2>
        ${chs.length ? '<p style="color:var(--muted);font-size:14.5px">À partir d\'un chantier : la main d\'œuvre (heures estimées) et les matériaux calculés sont repris, tu ajustes ensuite.</p>' : ''}
        ${chs.map(c => `<button class="opt" data-ch="${esc(c.id)}"><span style="font-size:24px">📋</span>
            <span style="flex:1;min-width:0"><b>${esc(c.nom)}</b><small>${c.items.length} ouvrage${c.items.length > 1 ? 's' : ''} · ${esc(dateCourte(c.maj))}</small></span></button>`).join('')}
        <button class="opt" data-vide><span style="font-size:24px">📝</span><span><b>Devis vide</b><small>Tu écris toi-même les lignes</small></span></button>
    `, root => {
        root.querySelector('[data-vide]').addEventListener('click', () => {
            fermerFeuille();
            const d = creerDoc(nouveauDevis(getReglages()));
            apresFeuille(() => aller(`#/doc/${d.id}`));
        });
        root.querySelectorAll('[data-ch]').forEach(b => b.addEventListener('click', () => nouveauDevisChantier(b.dataset.ch)));
    });
}

/** Devis à partir d'un chantier : choix du détail des fournitures, puis création. */
export function nouveauDevisChantier(chId) {
    const ch = getChantier(chId);
    if (!ch) return;
    ouvrirFeuille(`
        <h2>Devis : ${esc(ch.nom)}</h2>
        <p style="color:var(--muted);font-size:14.5px">Comment montrer les matériaux au client ?</p>
        <button class="opt" data-det="1"><span style="font-size:22px">📋</span><span><b>Ligne par ligne</b><small>Chaque matériau avec sa quantité et son prix (le plus clair)</small></span></button>
        <button class="opt" data-det="0"><span style="font-size:22px">📦</span><span><b>En un seul montant</b><small>« Fournitures et matériaux » au forfait</small></span></button>
        <p class="hint" style="font-size:13.5px;margin-top:10px;color:var(--muted)">Prix : ceux de Réglages › Mes prix, + ta marge. Main d'œuvre : heures estimées × ton taux horaire. Tout se modifie ensuite.</p>
    `, root => root.querySelectorAll('[data-det]').forEach(b => b.addEventListener('click', () => {
        const d = creerDoc(devisDepuisChantier(ch, b.dataset.det === '1'));
        fermerFeuille();
        apresFeuille(() => aller(`#/doc/${d.id}`));
        toast('Devis préparé : vérifie les heures et les prix');
    })));
}

export function devisDepuisChantier(ch, detail = true) {
    const r = getReglages();
    const ctx = ctxCalcul();
    const { calc, toutes } = donneesListe(ch, ctx);
    const base = nouveauDevis(r, { chantierId: ch.id, objet: ch.nom });
    base.lignes = lignesDepuisChantier(
        calc.map(c => ({ titre: c.titre, resume: c.resume, h: c.h })),
        toutes, { taux: r.taux, margeMat: r.margeMat, tva: base.tva, prix: getPrix(), ctx, detail });
    return base;
}

// ─── Un document ────────────────────────────────────────────────────────────

export function vueDoc(root, id) {
    enregistrerEnAttente();
    const doc = getDoc(id);
    if (!doc) { aller('#/devis', { remplacer: true }); return; }
    const verrou = estFacture(doc) && doc.statut === 'emise';
    const parent = estFacture(doc) ? '#/devis?f=factures' : '#/devis';
    entete({ titre: nomDoc(doc), sous: doc.client?.nom || '', parent, action: { html: ICONES.more, onClick: () => menuDoc(doc) } });
    if (verrou) vueLecture(root, doc);
    else vueEdition(root, doc);
}

/** Documents liés (acomptes, facture d'un devis ; avoirs d'une facture). */
const liesA = doc => listeDocs().filter(d => d.id !== doc.id && (d.devisId === doc.id || d.factureId === doc.id));

function htmlLies(doc) {
    const l = liesA(doc);
    const origine = doc.devisId ? getDoc(doc.devisId) : doc.factureId ? getDoc(doc.factureId) : null;
    const ch = doc.chantierId ? getChantier(doc.chantierId) : null;
    if (!l.length && !origine && !ch) return '';
    return `<p class="section-title">Lié à</p>
        ${ch ? `<button class="card ch-card" data-go="#/chantier/${esc(ch.id)}"><span class="av">📋</span><span class="tx"><b>${esc(ch.nom)}</b><small>Chantier</small></span><span class="chev">${ICONES.chev}</span></button>` : ''}
        ${[origine, ...l].filter(Boolean).map(d => `<button class="card ch-card" data-go="#/doc/${esc(d.id)}"><span class="av">${TYPES_DOC[d.type].ic}</span>
            <span class="tx"><b>${esc(nomDoc(d))}</b><small>${badge(statut(d))} ${euro(totaux(d).net)}</small></span><span class="chev">${ICONES.chev}</span></button>`).join('')}`;
}

function htmlTotaux(doc) {
    const t = totaux(doc);
    const rows = [];
    if (!t.franchise) {
        rows.push(['Total HT', euro(t.ht)]);
        rows.push([`TVA ${fmt(t.taux, t.taux % 1 ? 1 : 0)} %`, euro(t.tva)]);
        rows.push(['Total TTC', euro(t.ttc), !t.deduit]);
    } else rows.push(['Total', euro(t.ttc), !t.deduit]);
    (doc.deductions || []).forEach(d => rows.push([`Acompte ${d.num} déduit`, `− ${euro(d.ttc)}`]));
    if (t.deduit) rows.push(['Reste à payer', euro(t.net), true]);
    const pt = t.parType;
    return `<div class="tot-box">
        ${pt.mo || pt.mat ? `<p class="tot-det">dont main d'œuvre ${euro(pt.mo)} · fournitures ${euro(pt.mat)}${pt.autre ? ` · autre ${euro(pt.autre)}` : ''}</p>` : ''}
        ${rows.map(([l, v, g]) => `<div class="r${g ? ' g' : ''}"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}
        ${t.franchise ? `<p class="tot-det">${esc(MENTION_FRANCHISE)}</p>` : ''}
        ${doc.type === 'devis' && Number(doc.acompte) > 0 ? `<p class="tot-det">Acompte à la signature (${fmt(doc.acompte)} %) : <b>${euro(t.ttc * doc.acompte / 100)}</b></p>` : ''}
    </div>`;
}

// ── Lecture seule (facture validée) ──
function vueLecture(root, doc) {
    const s = statut(doc);
    root.innerHTML = `
        <div class="card">
            <div class="res-head"><h2>${esc(TYPES_DOC[doc.type].l)} ${esc(doc.num)}</h2>${badge(s)}</div>
            <p class="hint">Du ${esc(dateCourteFr(doc.date))}${doc.type !== 'avoir' ? ` · à payer avant le ${esc(dateCourteFr(dateLimite(doc)))}` : ''}</p>
            ${doc.payee ? `<p class="banner ok" style="margin:10px 0 0">✅ <span><b>Payée le ${esc(dateCourteFr(doc.payee.date))}</b>${esc(doc.payee.mode || '')}</span></p>` : ''}
            <p class="hint" style="margin-top:8px">🔒 Facture validée : elle ne se modifie plus. Pour corriger une erreur, fais un avoir (menu ⋯).</p>
        </div>
        <p class="section-title">Client</p>
        <div class="card"><b style="font-size:17px">${esc(doc.client?.nom || '')}</b>
            ${doc.client?.adresse ? `<p class="hint" style="white-space:pre-line">${esc(doc.client.adresse)}</p>` : ''}
            ${doc.objet ? `<p class="hint" style="margin-top:6px"><b>Objet :</b> ${esc(doc.objet)}</p>` : ''}
            ${doc.realisation ? `<p class="hint"><b>Travaux réalisés :</b> ${esc(doc.realisation)}</p>` : ''}
        </div>
        <p class="section-title">Détail</p>
        <div class="card">
            <ul class="lines">${(doc.lignes || []).map(li => li.t === 'titre'
                ? `<li class="cat-title" style="list-style:none">${esc(li.l)}</li>`
                : `<li class="line"><div class="nm">${esc(li.l)}<small>${esc(virgule(li.q))} ${esc(li.u || '')} × ${euro(li.pu)}</small></div><div class="qt"><b style="font-size:18px">${euro(montantLigne(li))}</b></div></li>`).join('')}</ul>
            ${htmlTotaux(doc)}
        </div>
        ${htmlLies(doc)}`;
    root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => aller(b.dataset.go)));

    const payer = doc.type !== 'avoir' && !doc.payee;
    const bar = barreActions(`
        <button class="btn btn-${payer ? 'light' : 'primary'}" data-act="pdf" ${payer ? 'aria-label="Envoyer en PDF"' : ''}>${ICONES.share}${payer ? '' : '<span>Envoyer en PDF</span>'}</button>
        ${payer ? `<button class="btn btn-primary" data-act="payer">${ICONES.check}<span>Marquer payée</span></button>` : ''}`);
    bar.addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        if (b.dataset.act === 'pdf') envoyerPdf(doc);
        else marquerPayee(doc);
    });
}

// ── Édition (devis, ou facture pas encore validée) ──
function vueEdition(root, doc) {
    const r = getReglages();
    const devis = doc.type === 'devis';
    const clients = clientsConnus();
    // Facture brouillon : acomptes du devis validés depuis → déduits
    if (doc.type === 'facture' && doc.devisId) {
        const ac = listeDocs().filter(a => a.type === 'acompte' && a.devisId === doc.devisId && a.statut === 'emise');
        const ded = ac.map(a => ({ id: a.id, num: a.num, date: a.date, ttc: totaux(a).ttc }));
        if (JSON.stringify(ded) !== JSON.stringify(doc.deductions || [])) { doc.deductions = ded; majDoc(doc.id, d => { d.deductions = ded; }); }
    }

    // Enregistrement automatique : seulement les champs modifiables ici (jamais le statut ni le numéro)
    const sauver = (immediat = false) => {
        clearTimeout(_tSave);
        _enAttente = () => majDoc(doc.id, d => { CHAMPS_EDIT.forEach(k => { if (k in doc) d[k] = doc[k]; }); });
        if (immediat) enregistrerEnAttente(); else _tSave = setTimeout(enregistrerEnAttente, 350);
    };
    const s = statut(doc);
    const seg = (id, opts, val) => `<div class="seg" data-seg="${id}">${opts.map(o =>
        `<button type="button" class="${String(val) === String(o.v) ? 'on' : ''}" data-v="${o.v}">${esc(o.l)}</button>`).join('')}</div>`;
    const tvaOpts = [{ v: 'null', l: 'Sans TVA' }, { v: 5.5, l: '5,5 %' }, { v: 10, l: '10 %' }, { v: 20, l: '20 %' }];

    root.innerHTML = `
        <div class="calc-grid">
        <div>
        <div class="card doc-etat">
            <div class="res-head"><h2>${esc(TYPES_DOC[doc.type].l)} ${esc(doc.num || '')}</h2>${badge(s)}</div>
            ${!devis ? `<p class="hint">Brouillon : modifie librement. « Valider » lui donne son numéro définitif (${esc(numeroSuivant(doc.type === 'avoir' ? 'A' : 'F').num)}), ensuite elle ne se modifie plus.</p>` : ''}
            ${devis && doc.statut !== 'brouillon' ? `<p class="hint">Tu peux encore le modifier ; renvoie-le au client après.</p>` : ''}
        </div>

        <p class="section-title">Client</p>
        <div class="card form">
            <div class="f"><label for="c-nom">Nom du client</label>
                <input class="txt" id="c-nom" data-c="nom" list="dl-clients" autocomplete="off" placeholder="ex : M. et Mme Martin" value="${esc(doc.client?.nom || '')}">
                <datalist id="dl-clients">${clients.map(c => `<option value="${esc(c.nom)}">`).join('')}</datalist>
                ${clients.length ? '<p class="aide">Un client déjà connu : choisis-le, son adresse se remplit.</p>' : ''}</div>
            <div class="f"><label for="c-adr">Adresse du client</label><textarea id="c-adr" data-c="adresse" rows="2" placeholder="Rue&#10;Code postal Ville">${esc(doc.client?.adresse || '')}</textarea></div>
            <div class="f"><label for="c-tel">Téléphone</label><input class="txt" id="c-tel" data-c="tel" inputmode="tel" value="${esc(doc.client?.tel || '')}"></div>
            <div class="f"><label for="c-mail">E-mail</label><input class="txt" id="c-mail" data-c="email" inputmode="email" autocapitalize="off" value="${esc(doc.client?.email || '')}"></div>
            <div class="f"><button type="button" class="switch${doc.client?.pro ? ' on' : ''}" id="c-pro" role="switch" aria-checked="${!!doc.client?.pro}"><span>Client professionnel (entreprise)</span><i></i></button></div>
        </div>

        <p class="section-title">Chantier</p>
        <div class="card form">
            <div class="f"><label for="d-objet">Objet</label><input class="txt" id="d-objet" data-d="objet" placeholder="ex : Dalle béton du garage" value="${esc(doc.objet || '')}"></div>
            <div class="f"><label for="d-lieu">Adresse du chantier</label><input class="txt" id="d-lieu" data-d="lieu" placeholder="Si différente de celle du client" value="${esc(doc.lieu || '')}"></div>
            ${devis ? `<div class="f"><label for="d-delai">Début et durée des travaux</label><input class="txt" id="d-delai" data-d="delai" placeholder="ex : début avril, environ 2 semaines" value="${esc(doc.delai || '')}"></div>` : ''}
            ${doc.type === 'facture' || doc.type === 'acompte' ? `<div class="f"><label for="d-real">Travaux réalisés</label><input class="txt" id="d-real" data-d="realisation" placeholder="ex : du 3 au 12 mars 2026" value="${esc(doc.realisation || '')}">
                <p class="aide">Date ou période des travaux (obligatoire sur la facture).</p></div>` : ''}
        </div>

        <p class="section-title">Lignes</p>
        <div id="lignes"></div>
        <div class="add-l">
            <button class="btn btn-ghost btn-sm" data-add="mo">${ICONES.plus}<span>Main d'œuvre</span></button>
            <button class="btn btn-ghost btn-sm" data-add="mat">${ICONES.plus}<span>Fourniture</span></button>
            <button class="btn btn-light btn-sm" data-add="dep">${ICONES.plus}<span>Déplacement</span></button>
            <button class="btn btn-light btn-sm" data-add="autre">${ICONES.plus}<span>Autre</span></button>
            <button class="btn btn-light btn-sm" data-add="titre">${ICONES.plus}<span>Titre de partie</span></button>
        </div>
        <datalist id="dl-unites">${UNITES_DOC.map(u => `<option value="${esc(u)}">`).join('')}</datalist>
        </div>

        <div>
        <p class="section-title">Total</p>
        <div class="card" id="totaux">${htmlTotaux(doc)}</div>

        <p class="section-title">Conditions</p>
        <div class="card form">
            <div class="f"><label for="d-date">Date</label><input class="txt" type="date" id="d-date" data-d="date" value="${esc(doc.date)}"></div>
            ${devis ? `<div class="f"><label for="d-val">Valable (jours)</label><div class="inp"><input id="d-val" data-n="validite" inputmode="numeric" value="${esc(virgule(doc.validite ?? 90))}"><span class="u">j</span></div></div>`
                : doc.type !== 'avoir' ? `<div class="f"><label for="d-ech">À payer sous</label><div class="inp"><input id="d-ech" data-n="echeance" inputmode="numeric" value="${esc(virgule(doc.echeance ?? 30))}"><span class="u">j</span></div></div>` : ''}
            <div class="f"><span class="lab">TVA</span>${seg('tva', tvaOpts, doc.tva === null || doc.tva === undefined ? 'null' : doc.tva)}
                <p class="aide">${r.franchise ? 'Micro-entreprise : « Sans TVA » (art. 293 B). ' : ''}Rénovation d'un logement de plus de 2 ans : 10 % (5,5 % pour l'isolation). Neuf : 20 %.</p></div>
            ${devis ? `<div class="f"><span class="lab">Acompte à la signature</span>${seg('acompte', [0, 20, 30, 40, 50].map(v => ({ v, l: v ? `${v} %` : 'Aucun' })), doc.acompte ?? 30)}</div>` : ''}
            <div class="f"><label for="d-cond">Remarques sur le ${devis ? 'devis' : 'document'}</label><textarea id="d-cond" data-d="conditions" rows="3" placeholder="ex : évacuation des gravats comprise ; eau et électricité fournies par le client">${esc(doc.conditions || '')}</textarea></div>
        </div>
        ${devis && doc.statut !== 'brouillon' ? `<p class="section-title">Suite</p>
            <div class="card">
                ${doc.statut !== 'accepte' ? `<button class="btn btn-ghost btn-block" data-suite="accepte">✅ Le client a signé (accepté)</button>` : '<p class="hint" style="margin-bottom:10px"><b>Devis accepté.</b> Demande un acompte ou fais la facture à la fin des travaux.</p>'}
                <div class="row" style="margin-top:10px"><button class="btn btn-light btn-sm" data-suite="acompte">Facture d'acompte</button><button class="btn btn-light btn-sm" data-suite="facture">Faire la facture</button></div>
            </div>` : ''}
        ${htmlLies(doc)}
        </div>
        </div>`;

    // ── Lignes ──
    const lignesEl = root.querySelector('#lignes');
    const totEl = root.querySelector('#totaux');
    const majTotaux = () => {
        totEl.innerHTML = htmlTotaux(doc);
        const st = new Map(sousTotaux(doc.lignes).map(x => [x.i, x]));
        lignesEl.querySelectorAll('[data-li]').forEach(el => {
            const i = Number(el.dataset.li);
            const li = doc.lignes[i];
            const out = el.querySelector('.dl-tot b');
            if (!out) return;
            out.textContent = li.t === 'titre' ? euro((st.get(i) || {}).total || 0) : euro(montantLigne(li));
        });
        majBarre();
    };
    const htmlLigne = (li, i) => {
        const n = doc.lignes.length;
        const ctrl = `<span class="dl-ctrl">
            <button type="button" data-mv="-1" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" data-mv="1" aria-label="Descendre" ${i === n - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" data-del aria-label="Retirer la ligne" class="del">✕</button></span>`;
        if (li.t === 'titre') return `<div class="dl titre" data-li="${i}">
            <div class="dl-top"><span class="dl-type">Titre de partie</span>${ctrl}</div>
            <input class="txt" data-f="l" value="${esc(li.l || '')}" placeholder="ex : Maçonnerie" aria-label="Titre de partie">
            <p class="dl-tot">Sous-total : <b></b></p></div>`;
        return `<div class="dl" data-li="${i}">
            <div class="dl-top"><span class="dl-type t-${li.t}">${esc(TYPES_LIGNE[li.t]?.l || 'Ligne')}</span>${ctrl}</div>
            <textarea data-f="l" rows="2" aria-label="Désignation" placeholder="Ce qui est fait ou fourni">${esc(li.l || '')}</textarea>
            <div class="dl-nums">
                <label>Quantité<input data-f="q" inputmode="decimal" value="${esc(virgule(li.q))}"></label>
                <label>Unité<input data-f="u" list="dl-unites" autocomplete="off" value="${esc(li.u || '')}"></label>
                <label>Prix unit.${doc.tva ? ' HT' : ''}<span class="eur"><input data-f="pu" inputmode="decimal" value="${esc(prixTxt(li.pu))}"><i>€</i></span></label>
            </div>
            <p class="dl-tot">${!(Number(li.pu) > 0) ? '<span class="dl-warn">prix à mettre</span>' : ''} Total : <b></b></p></div>`;
    };
    const dessinerLignes = () => {
        lignesEl.innerHTML = doc.lignes.length ? doc.lignes.map(htmlLigne).join('')
            : '<div class="card empty-res">Aucune ligne : ajoute de la main d\'œuvre, des fournitures…</div>';
        majTotaux();
    };
    lignesEl.addEventListener('input', e => {
        const el = e.target.closest('[data-f]');
        const box = e.target.closest('[data-li]');
        if (!el || !box) return;
        const li = doc.lignes[Number(box.dataset.li)];
        const f = el.dataset.f;
        if (f === 'q' || f === 'pu') {
            const x = num(el.value);
            li[f] = isNaN(x) ? 0 : x;
            const w = box.querySelector('.dl-warn');
            if (f === 'pu' && w && li.pu > 0) w.remove();
        } else li[f] = el.value;
        majTotaux();
        sauver();
    });
    lignesEl.addEventListener('click', e => {
        const box = e.target.closest('[data-li]');
        if (!box) return;
        const i = Number(box.dataset.li);
        const mv = e.target.closest('[data-mv]');
        if (mv) {
            const j = i + Number(mv.dataset.mv);
            if (j < 0 || j >= doc.lignes.length) return;
            [doc.lignes[i], doc.lignes[j]] = [doc.lignes[j], doc.lignes[i]];
            dessinerLignes(); sauver(true);
            return;
        }
        if (e.target.closest('[data-del]')) {
            const [ret] = doc.lignes.splice(i, 1);
            dessinerLignes(); sauver(true);
            toast('Ligne retirée', { action: 'Annuler', onAction: () => { doc.lignes.splice(i, 0, ret); dessinerLignes(); sauver(true); } });
        }
    });
    root.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
        const t = b.dataset.add;
        const li = { id: idLigne(), t, l: '', q: t === 'titre' ? 0 : 1, u: TYPES_LIGNE[t].u, pu: 0 };
        if (t === 'mo') { li.l = 'Main d\'œuvre'; li.pu = r2(r.taux); }
        if (t === 'dep') li.l = 'Frais de déplacement';
        doc.lignes.push(li);
        dessinerLignes(); sauver(true);
        const dernier = lignesEl.querySelector(`[data-li="${doc.lignes.length - 1}"]`);
        if (dernier) {
            dernier.scrollIntoView({ block: 'center' });
            const champ = dernier.querySelector(t === 'mo' ? '[data-f="q"]' : '[data-f="l"]');
            if (champ) { champ.focus(); if (champ.select) champ.select(); }
        }
    }));
    dessinerLignes();

    // ── Client, chantier, conditions ──
    root.querySelectorAll('[data-c]').forEach(inp => inp.addEventListener('input', () => {
        doc.client = { ...(doc.client || {}), [inp.dataset.c]: inp.value };
        sauver();
    }));
    const cNom = root.querySelector('#c-nom');
    cNom.addEventListener('change', () => {
        const connu = clients.find(c => c.nom.trim().toLowerCase() === cNom.value.trim().toLowerCase());
        if (!connu) return;
        ['adresse', 'tel', 'email'].forEach(k => {
            const el = root.querySelector(`[data-c="${k}"]`);
            if (el && !el.value.trim() && connu[k]) { el.value = connu[k]; doc.client[k] = connu[k]; }
        });
        if (connu.pro && !doc.client.pro) { doc.client.pro = true; root.querySelector('#c-pro').classList.add('on'); }
        sauver(true);
    });
    root.querySelector('#c-pro').addEventListener('click', e => {
        const b = e.currentTarget;
        doc.client = { ...(doc.client || {}), pro: !doc.client?.pro };
        b.classList.toggle('on', doc.client.pro);
        b.setAttribute('aria-checked', String(doc.client.pro));
        sauver(true);
    });
    root.querySelectorAll('[data-d]').forEach(inp => inp.addEventListener('input', () => {
        if (inp.dataset.d === 'date' && !inp.value) return;
        doc[inp.dataset.d] = inp.value;
        sauver();
    }));
    root.querySelectorAll('[data-n]').forEach(inp => inp.addEventListener('input', () => {
        const x = num(inp.value);
        if (!isNaN(x) && x >= 0) { doc[inp.dataset.n] = Math.round(x); sauver(); }
    }));
    root.querySelectorAll('[data-seg]').forEach(sg => sg.addEventListener('click', e => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        sg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        if (sg.dataset.seg === 'tva') doc.tva = b.dataset.v === 'null' ? null : Number(b.dataset.v);
        else doc[sg.dataset.seg] = Number(b.dataset.v);
        sauver(true);
        if (sg.dataset.seg === 'tva') dessinerLignes(); else majTotaux();
    }));
    root.querySelectorAll('[data-suite]').forEach(b => b.addEventListener('click', () => {
        sauver(true);
        suiteDevis(getDoc(doc.id), b.dataset.suite);
    }));
    root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { sauver(true); aller(b.dataset.go); }));

    // ── Barre du bas ──
    const bar = barreActions(`<div class="in"><div class="apercu" id="ap"><span></span><small></small></div>
        <button class="btn btn-primary" data-act="${devis ? 'envoyer' : 'valider'}">${devis ? `${ICONES.share}<span>Envoyer</span>` : `${ICONES.check}<span>Valider</span>`}</button></div>`);
    bar.classList.add('avec-apercu');
    function majBarre() {
        const ap = document.getElementById('ap');
        if (!ap) return;
        const t = totaux(doc);
        ap.querySelector('span').textContent = euro(t.net);
        ap.querySelector('small').textContent = t.franchise ? 'Total sans TVA' : `dont TVA ${euro(t.tva)}`;
    }
    majBarre();
    bar.addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (b) { sauver(true); if (b.dataset.act === 'envoyer') envoyerPdf(getDoc(doc.id)); else valider(getDoc(doc.id)); return; }
        if (e.target.closest('#ap')) totEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
}

// ─── Actions ────────────────────────────────────────────────────────────────

/** Contrôle puis partage le PDF (le partage part dans le geste du doigt). */
function envoyerPdf(doc) {
    const ent = getReglages();
    const { bloquant, conseils } = controler(doc, ent);
    const partir = () => {
        let res;
        try { res = pdfDoc(doc, ent); } catch (e) { console.error(e); toast('Impossible de créer le PDF', true); return; }
        const fichier = new File([res.octets], res.nomFichier, { type: 'application/pdf' });
        partagerFichier(fichier, `${TYPES_DOC[doc.type].l} ${doc.num || ''}`, { telecharge: 'PDF enregistré dans Téléchargements' });
        if (doc.type === 'devis' && doc.statut === 'brouillon') {
            majDoc(doc.id, d => { d.statut = 'envoye'; d.envoye = Date.now(); });
            setTimeout(() => aller(`#/doc/${doc.id}`, { remplacer: true }), 800);
        }
    };
    if (bloquant.length) {
        ouvrirFeuille(`<h2>Il manque des informations</h2>
            <ul class="infos">${bloquant.map(x => `<li><b>${esc(x)}</b></li>`).join('')}</ul>
            ${bloquant.some(x => x.includes('Réglages')) ? '<button class="btn btn-primary btn-block" data-ent style="margin-top:12px">Remplir « Mon entreprise »</button>' : ''}
            <button class="btn btn-light btn-block" data-ok style="margin-top:10px">Compris</button>`, root => {
            root.querySelector('[data-ok]').addEventListener('click', () => fermerFeuille());
            const be = root.querySelector('[data-ent]');
            if (be) be.addEventListener('click', () => { fermerFeuille(); apresFeuille(() => aller('#/reglages?s=entreprise')); });
        });
        return;
    }
    if (doc.type !== 'devis' && doc.statut !== 'emise') { valider(doc); return; }
    if (!conseils.length) { partir(); return; }
    ouvrirFeuille(`<h2>Avant d'envoyer</h2>
        <p style="color:var(--muted);font-size:14.5px">À vérifier (pas bloquant) :</p>
        <ul class="infos">${conseils.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <div class="row" style="margin-top:12px"><button class="btn btn-light" data-r="0">Corriger</button><button class="btn btn-primary" data-r="1">${ICONES.share}<span>Envoyer</span></button></div>`, root => {
        root.querySelector('[data-r="0"]').addEventListener('click', () => fermerFeuille());
        root.querySelector('[data-r="1"]').addEventListener('click', () => { partir(); fermerFeuille(); });
    });
}

/** Valide une facture / un acompte / un avoir (numéro définitif). */
async function valider(doc) {
    const ent = getReglages();
    const { bloquant, conseils } = controler(doc, ent);
    if (bloquant.length) { envoyerPdf(doc); return; }
    const prochain = numeroSuivant(doc.type === 'avoir' ? 'A' : 'F', Number(String(doc.date).slice(0, 4))).num;
    const ok = await confirmer(`Valider ${doc.type === 'avoir' ? 'l\'avoir' : 'la facture'} ?`,
        `Elle prendra le numéro ${prochain} et ne pourra plus être modifiée ni supprimée (une erreur se corrige par un avoir).${conseils.length ? ` À vérifier : ${conseils.join(' ; ')}.` : ''}`,
        'Valider');
    if (!ok) return;
    validerDoc(doc.id);
    apresFeuille(() => aller(`#/doc/${doc.id}`, { remplacer: true }));
    toast(`${TYPES_DOC[doc.type].l} ${prochain} validée : envoie-la en PDF`);
}

function marquerPayee(doc) {
    let mode = MODES_PAIEMENT[0];
    ouvrirFeuille(`<h2>Facture payée</h2>
        <div class="f" style="margin:10px 0 12px"><label for="p-date">Payée le</label><input class="txt" type="date" id="p-date" value="${aujourdhui()}"></div>
        <span class="lab" style="font-weight:700;display:block;margin-bottom:8px">Par</span>
        <div class="seg" id="p-mode">${MODES_PAIEMENT.map(m => `<button type="button" data-m="${esc(m)}" class="${m === mode ? 'on' : ''}">${esc(m)}</button>`).join('')}</div>
        <div class="row" style="margin-top:16px"><button class="btn btn-light" data-r="0">Annuler</button><button class="btn btn-primary" data-r="1">Enregistrer</button></div>`, root => {
        root.querySelector('#p-mode').addEventListener('click', e => {
            const b = e.target.closest('[data-m]');
            if (!b) return;
            mode = b.dataset.m;
            root.querySelectorAll('#p-mode button').forEach(x => x.classList.toggle('on', x === b));
        });
        root.querySelector('[data-r="0"]').addEventListener('click', () => fermerFeuille());
        root.querySelector('[data-r="1"]').addEventListener('click', () => {
            const date = root.querySelector('#p-date').value || aujourdhui();
            majDoc(doc.id, d => { d.payee = { date, mode }; }, { force: true });
            fermerFeuille();
            apresFeuille(() => aller(`#/doc/${doc.id}`, { remplacer: true }));
            toast('Paiement enregistré');
        });
    });
}

/** Suite d'un devis : accepté, acompte, facture. */
async function suiteDevis(devis, quoi) {
    const r = getReglages();
    if (quoi === 'accepte') {
        majDoc(devis.id, d => { d.statut = 'accepte'; d.accepte = aujourdhui(); });
        aller(`#/doc/${devis.id}`, { remplacer: true });
        toast('Devis accepté');
        return;
    }
    if (devis.statut !== 'accepte') majDoc(devis.id, d => { d.statut = 'accepte'; d.accepte = aujourdhui(); });
    const lies = listeDocs().filter(x => x.devisId === devis.id);
    if (quoi === 'acompte') {
        const pct = Number(devis.acompte) || 30;
        const f = creerDoc(acompteDepuisDevis(devis, pct, r));
        aller(`#/doc/${f.id}`);
        toast(`Facture d'acompte de ${pct} % préparée`);
        return;
    }
    const deja = lies.find(x => x.type === 'facture');
    if (deja && !(await confirmer('Une facture existe déjà', `${nomDoc(deja)} a déjà été faite pour ce devis. En faire une autre ?`, 'Oui, une autre'))) return;
    const acomptes = lies.filter(x => x.type === 'acompte');
    const brouillons = acomptes.filter(a => a.statut !== 'emise').length;
    const f = creerDoc(factureDepuisDevis(devis, acomptes, r));
    apresFeuille(() => aller(`#/doc/${f.id}`));
    toast(brouillons ? 'Facture préparée (un acompte en brouillon n\'est pas déduit)' : acomptes.length ? 'Facture préparée, acompte déduit' : 'Facture préparée : ajoute la date des travaux');
}

// ─── Menu « ⋯ » ─────────────────────────────────────────────────────────────

function menuDoc(doc0) {
    const doc = getDoc(doc0.id) || doc0;
    const verrou = estFacture(doc) && doc.statut === 'emise';
    const opts = [];
    opts.push(['pdf', '📄', verrou || doc.type === 'devis' ? 'Envoyer en PDF' : 'Voir le PDF (brouillon)', 'WhatsApp, mail, ou enregistrer']);
    if (doc.type === 'devis') {
        if (doc.statut !== 'accepte') opts.push(['accepte', '✅', 'Le client a accepté', '']);
        if (doc.statut !== 'refuse') opts.push(['refuse', '✖️', 'Le client a refusé', '']);
        opts.push(['acompte', '💶', 'Facture d\'acompte', `${doc.acompte || 30} % du devis`]);
        opts.push(['facture', '🧾', 'Faire la facture', 'Reprend toutes les lignes du devis']);
        opts.push(['dupliquer', '📑', 'Dupliquer', 'Nouveau devis avec les mêmes lignes']);
    }
    if (verrou && doc.type !== 'avoir') {
        if (doc.payee) opts.push(['impaye', '↩️', 'Annuler le paiement', 'Remet la facture « à encaisser »']);
        else opts.push(['payer', '✅', 'Marquer payée', '']);
        opts.push(['avoir', '↩️', 'Faire un avoir', 'Pour annuler ou corriger cette facture']);
    }
    if (!verrou) opts.push(['supprimer', '🗑️', `Supprimer ${doc.type === 'devis' ? 'le devis' : 'le brouillon'}`, '']);
    ouvrirFeuille(`<h2>${esc(nomDoc(doc))}</h2>
        ${opts.map(([k, ic, l, s]) => `<button class="opt" data-m="${k}"${k === 'supprimer' ? ' style="border-color:#F5C2C2"' : ''}><span style="font-size:22px">${ic}</span><span><b${k === 'supprimer' ? ' style="color:var(--danger)"' : ''}>${esc(l)}</b>${s ? `<small>${esc(s)}</small>` : ''}</span></button>`).join('')}
    `, root => root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', async () => {
        const m = b.dataset.m;
        if (m === 'pdf') {
            if (doc.type !== 'devis' && doc.statut !== 'emise') {
                // Aperçu d'un brouillon de facture (marqué BROUILLON)
                try {
                    const res = pdfDoc(doc, getReglages());
                    partagerFichier(new File([res.octets], res.nomFichier, { type: 'application/pdf' }), 'Brouillon', { telecharge: 'Aperçu enregistré dans Téléchargements' });
                } catch (e) { console.error(e); toast('Impossible de créer le PDF', true); }
                fermerFeuille();
            } else { fermerFeuille(); apresFeuille(() => envoyerPdf(doc)); }
            return;
        }
        fermerFeuille();
        if (m === 'accepte' || m === 'refuse') {
            majDoc(doc.id, d => { d.statut = m; });
            apresFeuille(() => aller(`#/doc/${doc.id}`, { remplacer: true }));
            toast(m === 'accepte' ? 'Devis accepté' : 'Devis marqué refusé');
        } else if (m === 'acompte' || m === 'facture') apresFeuille(() => suiteDevis(doc, m));
        else if (m === 'dupliquer') {
            const { id, num: _n, cree, maj, statut: _s, envoye, accepte, ...reste } = doc;
            const copie = creerDoc({ ...JSON.parse(JSON.stringify(reste)), statut: 'brouillon', date: aujourdhui(), lignes: doc.lignes.map(li => ({ ...li, id: idLigne() })) });
            apresFeuille(() => aller(`#/doc/${copie.id}`));
            toast(`Copie créée : ${copie.num}`);
        } else if (m === 'payer') apresFeuille(() => marquerPayee(doc));
        else if (m === 'impaye') {
            majDoc(doc.id, d => { d.payee = null; }, { force: true });
            apresFeuille(() => aller(`#/doc/${doc.id}`, { remplacer: true }));
        } else if (m === 'avoir') {
            const a = creerDoc(avoirDepuisFacture(doc));
            apresFeuille(() => aller(`#/doc/${a.id}`));
            toast('Avoir préparé : retire les lignes à ne pas annuler, puis valide');
        } else if (m === 'supprimer') {
            if (!(await confirmer(`Supprimer ${nomDoc(doc)} ?`, doc.type === 'devis' ? 'Le numéro ne sera pas réutilisé.' : 'Ce brouillon n\'a pas encore de numéro.', 'Supprimer', true))) return;
            const copie = getDoc(doc.id);
            supprimerDoc(doc.id);
            retourVers(estFacture(doc) ? '#/devis?f=factures' : '#/devis', 1);
            toast('Supprimé', { action: 'Annuler', onAction: () => { restaurerDoc(copie); aller(`#/doc/${copie.id}`); } });
        }
    })));
}

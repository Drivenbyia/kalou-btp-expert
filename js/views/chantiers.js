// Écran « Chantiers » : liste des chantiers, détail (ouvrages + liste de courses).

import { esc, fmt } from '../core/format.js';
import { OUVRAGES_PAR_ID, calculer } from '../calc/ouvrages.js';
import { calculerMaison } from '../calc/maison.js';
import {
    listeChantiers, getChantier, creerChantier, majChantier, supprimerChantier, supprimerItem, ctxCalcul,
    restaurerItem, restaurerChantier, ajouterItem, ajouterLibre, supprimerLibre, derniereSauvegarde, getReglages,
    enregistrerPiece, supprimerPiece, listeDocs
} from '../core/store.js';
import { CHAMPS_PIECE, DEF_PIECE, POUR_PIECE, dejaCompte, valeursPiece, nomPiece, resumePiece, normaliser, DEF_ELEC_PIECE, metre } from '../calc/pieces.js';
import { valider, valeursDefaut } from '../calc/ouvrages.js';
import { htmlChamps, brancherForm, afficherErreurs } from '../ui/form.js';
import { nbAchat, affichage, MATERIAUX } from '../calc/materiaux.js';
import { ICONES, toast, partager, partagerFichier, confirmer, demanderTexte, ouvrirFeuille, fermerFeuille, apresFeuille, dateCourte } from '../ui/dom.js';
import { pdfListe } from '../ui/liste-pdf.js';
import { htmlKpis, htmlLignes, htmlCout, consolider, parCategorie, htmlLigne, texteListe } from '../ui/resultats.js';
import { aller, entete, retourVers, garderSortie, armerGarde } from '../app.js';
import { barreActions } from './commun.js';
import { nouveauDevisChantier } from './devis.js';
import { TYPES_DOC, totaux, statut } from '../calc/devis.js';

// ─── Liste ──────────────────────────────────────────────────────────────────

export function vueChantiers(root) {
    entete({ titre: 'Mes chantiers' });
    const liste = listeChantiers();
    const dS = derniereSauvegarde();
    const rappel = liste.length && (!dS || Date.now() - dS > 30 * 864e5);
    root.innerHTML = `
        ${rappel ? `<button class="banner" id="rappel" style="width:100%;text-align:left">💾 <span><b>Pense à sauvegarder tes chantiers</b>${dS ? 'Dernière copie il y a plus d\'un mois.' : 'Tes chantiers sont gardés dans ce téléphone. Fais une copie de temps en temps.'} Touche ici.</span></button>` : ''}
        <p class="section-title">Mes chantiers</p>
        ${liste.length ? liste.map(c => `
            <button class="card ch-card" data-id="${esc(c.id)}">
                <span class="av">📋</span>
                <span class="tx"><b>${esc(c.nom)}</b><small>${c.items.length} ouvrage${c.items.length > 1 ? 's' : ''} · modifié ${esc(dateCourte(c.maj))}</small></span>
                <span class="chev">${ICONES.chev}</span>
            </button>`).join('') : `
            <div class="card" style="text-align:center;padding:28px 18px">
                <div style="font-size:44px">📋</div>
                <h2 style="margin:8px 0 6px">Aucun chantier pour l'instant</h2>
                <p class="hint">Un chantier regroupe plusieurs calculs (dalle, murs, enduit…) et fait la liste de courses complète à envoyer au négociant.</p>
            </div>`}`;
    root.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => aller(`#/chantier/${b.dataset.id}`)));
    const rp = root.querySelector('#rappel');
    if (rp) rp.addEventListener('click', () => aller('#/reglages'));

    const bar = barreActions(`<button class="btn btn-primary" data-act="nouveau">${ICONES.plus}<span>Nouveau chantier</span></button>`);
    bar.addEventListener('click', async e => {
        if (!e.target.closest('[data-act]')) return;
        const nom = await demanderTexte('Nom du chantier', '', 'ex : Terrasse chez Michel', 'Créer');
        if (!nom) return;
        const c = creerChantier(nom);
        aller(`#/chantier/${c.id}`);
    });
}

// ─── Calcul d'un ouvrage enregistré ─────────────────────────────────────────

/** Recalcule un ouvrage avec les formules actuelles (ou garde les anciennes lignes). */
export function calculerItem(item, ctx, ch = null) {
    // « Toute la maison » : recalculée avec les pièces actuelles du chantier
    if (ch && item.ouvrage && OUVRAGES_PAR_ID[item.ouvrage] && OUVRAGES_PAR_ID[item.ouvrage].chantierSeul) item = { ...item, valeurs: { ...item.valeurs, pieces: ch.pieces || [] } };
    try {
        if (item.ouvrage === 'maison') {
            const r = calculerMaison(item.valeurs, ctx);
            if (!Object.keys(r.erreurs).length) return { r, ic: '🏡', titre: r.titre, resume: r.resume, lignes: r.lignes, h: r.heures, tva: 20 };
        } else if (item.ouvrage && OUVRAGES_PAR_ID[item.ouvrage]) {
            const r = calculer(item.ouvrage, item.valeurs, ctx);
            if (!Object.keys(r.erreurs).length) return { r, ic: OUVRAGES_PAR_ID[item.ouvrage].ic, titre: r.titre, resume: r.resume, lignes: r.lignes, h: r.mesure.h };
        }
    } catch (e) { console.error(e); }
    return {
        r: null, ic: '📄', titre: item.titre || 'Ouvrage',
        resume: item.sousTitre ? [{ l: 'Quantité', v: item.sousTitre }] : [],
        lignes: item.lignes || [], h: (item.mesure && item.mesure.h) || 0
    };
}

/**
 * Ouvrages recalculés + liste de courses consolidée d'un chantier.
 * achete[cle] = quantité achetée (en unités d'achat). Si la quantité nécessaire
 * augmente ensuite (nouvel ouvrage), la ligne se décoche et affiche le reste à prendre.
 */
export function donneesListe(ch, ctx) {
    const calc = ch.items.map(it => ({ it, ...calculerItem(it, ctx, ch) }));
    const toutes = consolider([...calc.flatMap(c => c.lignes), ...(ch.libres || []).map(a => ({ l: a.l, q: a.q, u: a.u }))]);
    const achete = ch.achete || {};
    const qAchat = li => (li.k && MATERIAUX[li.k]) ? nbAchat(li.k, li.q, ctx, li.pk) : Math.round(li.q * 100) / 100;
    const estFait = li => {
        const a = achete[li.cle];
        if (a === true) return true;
        return typeof a === 'number' && qAchat(li) <= a + 1e-9;
    };
    return { calc, toutes, achete, qAchat, estFait };
}

// ─── Détail ─────────────────────────────────────────────────────────────────

export function vueChantier(root, id, params) {
    const ch = getChantier(id);
    if (!ch) { aller('#/chantiers', { remplacer: true }); return; }
    if (params.piece) { vuePiece(root, ch, params.piece); return; }
    const ctx = ctxCalcul();
    const pieces = ch.pieces || [];
    const nomDe = pid => { const p = pieces.find(x => x.id === pid); return p ? nomPiece(p) : ''; };
    const onglet = params.vue === 'courses' ? 'courses' : 'ouvrages';

    entete({
        titre: ch.nom,
        sous: `${ch.items.length} ouvrage${ch.items.length > 1 ? 's' : ''}`,
        parent: '#/chantiers',
        action: { html: ICONES.more, onClick: () => menu(ch) }
    });

    const { calc, toutes, achete, qAchat, estFait } = donneesListe(ch, ctx);
    const libres = ch.libres || [];
    const heures = calc.reduce((s, c) => s + (c.h || 0), 0);
    const tva = calc.some(c => c.tva === 20) && calc.every(c => c.tva === 20) ? 20 : null;

    root.innerHTML = `
        <div class="tabs2" role="tablist">
            <button data-onglet="ouvrages" class="${onglet === 'ouvrages' ? 'on' : ''}">Ouvrages (${ch.items.length})</button>
            <button data-onglet="courses" class="${onglet === 'courses' ? 'on' : ''}">Liste de courses</button>
        </div>
        <div id="contenu"></div>`;
    const contenu = root.querySelector('#contenu');

    root.querySelectorAll('[data-onglet]').forEach(b => b.addEventListener('click', () => {
        aller(`#/chantier/${ch.id}${b.dataset.onglet === 'courses' ? '?vue=courses' : ''}`, { remplacer: true });
    }));

    if (onglet === 'ouvrages') {
        contenu.innerHTML = `
            <p class="section-title">Pièces${pieces.length ? ` (${pieces.length})` : ''}</p>
            ${pieces.length ? pieces.map(p => {
                const nb = ch.items.filter(it => it.piece === p.id).length;
                return `<button class="card ch-card" data-go="#/chantier/${esc(ch.id)}?piece=${esc(p.id)}">
                    <span class="av">🚪</span>
                    <span class="tx"><b>${esc(nomPiece(p))}</b><small>${esc(resumePiece(p))}${nb ? ` · ${nb} calcul${nb > 1 ? 's' : ''}` : ''}</small></span>
                    <span class="chev">${ICONES.chev}</span>
                </button>`;
            }).join('') : '<p class="hint" style="margin:0 4px 10px;color:var(--muted)">Rénovation : mesure chaque pièce une fois, puis calcule chape, carrelage, placo, peinture, électricité… sans retaper les mesures.</p>'}
            <button class="btn btn-ghost btn-block" data-go="#/chantier/${esc(ch.id)}?piece=nouvelle">${ICONES.plus}<span>Ajouter une pièce</span></button>
            ${pieces.length ? (() => {
                const tm = ch.items.find(it => it.ouvrage === 'renomaison');
                return `<button class="hero" style="margin-top:10px" data-go="#/calc/renomaison?ch=${esc(ch.id)}${tm ? `&item=${esc(tm.id)}` : ''}">
                    <span class="ic">🏠</span>
                    <span><b>Toute la maison</b><small>${tm ? 'Déjà calculé : touche pour modifier les travaux' : 'Coche les travaux : doublage, cloisons, plafonds, sols, peinture, électricité, plomberie… une seule liste'}</small></span>
                    <span class="go">${ICONES.chev}</span></button>`;
            })() : ''}

            <p class="section-title">Ouvrages${ch.items.length ? ` (${ch.items.length})` : ''}</p>
            ${calc.length ? calc.map(c => `
                <details class="card item" data-item="${esc(c.it.id)}">
                    <summary><span class="ic">${c.ic}</span><span class="tx"><b>${esc(c.titre)}</b><small>${c.it.piece && nomDe(c.it.piece) ? `📍 ${esc(nomDe(c.it.piece))} · ` : ''}${esc(c.resume.slice(0, 2).map(k => `${k.l} ${k.v}`).join(' · ') || dateCourte(c.it.date))}</small></span><span class="chev">${ICONES.down}</span></summary>
                    <div class="body">
                        ${htmlKpis(c.resume)}
                        ${htmlLignes(c.lignes, ctx)}
                        ${!c.r ? '<p class="hint" style="font-size:13px;margin-top:8px;color:var(--muted)">Ancien calcul récupéré : il n\'est plus modifiable, mais ses quantités comptent dans la liste.</p>' : ''}
                        <div class="acts">
                            ${c.r ? `<button class="btn btn-ghost btn-sm" data-modif="${esc(c.it.id)}">Modifier</button>` : ''}
                            ${c.r ? `<button class="btn btn-light btn-sm" data-dup="${esc(c.it.id)}">Dupliquer</button>` : ''}
                            <button class="btn btn-danger btn-sm" data-suppr="${esc(c.it.id)}">Retirer</button>
                        </div>
                    </div>
                </details>`).join('') : `
                <div class="card" style="text-align:center;padding:24px 18px">
                    <div style="font-size:40px">🧱</div>
                    <h2 style="margin:8px 0 6px">Chantier vide</h2>
                    <p class="hint">Ajoute les ouvrages (dalle, murs, enduit…) : les quantités s'additionnent dans la liste de courses.</p>
                </div>`}
            <div class="row" style="margin-top:12px">
                <button class="btn btn-light" data-go="#/maison?ch=${esc(ch.id)}">🏡 Maison neuve</button>
                ${ch.items.length || libres.length ? '<button class="btn btn-ghost" id="faire-devis">📝 Faire un devis</button>' : ''}
            </div>
            ${(() => {
                const docs = listeDocs().filter(d => d.chantierId === ch.id);
                return docs.length ? `<p class="section-title">Devis et factures</p>${docs.map(d => `<button class="card ch-card" data-go="#/doc/${esc(d.id)}">
                    <span class="av">${TYPES_DOC[d.type].ic}</span><span class="tx"><b>${esc(TYPES_DOC[d.type].l)} ${esc(d.num || '(brouillon)')}</b><small>${esc(statut(d).l)} · ${fmt(totaux(d).net, 2)} €</small></span><span class="chev">${ICONES.chev}</span></button>`).join('')}` : '';
            })()}
            ${htmlCout(toutes, heures, ctx, tva)}
            <p class="section-title">Notes</p>
            <div class="card f"><textarea id="notes" placeholder="Adresse, téléphone du client, accès, à ne pas oublier…">${esc(ch.notes || '')}</textarea></div>`;

        contenu.querySelectorAll('[data-modif]').forEach(b => b.addEventListener('click', () => {
            const it = ch.items.find(x => x.id === b.dataset.modif);
            if (!it) return;
            aller(it.ouvrage === 'maison' ? `#/maison?ch=${ch.id}&item=${it.id}` : `#/calc/${it.ouvrage}?ch=${ch.id}&item=${it.id}`);
        }));
        contenu.querySelectorAll('[data-suppr]').forEach(b => b.addEventListener('click', async () => {
            const idx = ch.items.findIndex(x => x.id === b.dataset.suppr);
            if (idx < 0) return;
            const it = ch.items[idx];
            supprimerItem(ch.id, it.id);
            aller(`#/chantier/${ch.id}`, { remplacer: true });
            toast('Ouvrage retiré', { action: 'Annuler', onAction: () => {
                restaurerItem(ch.id, it, idx);
                aller(`#/chantier/${ch.id}`, { remplacer: true });
            } });
        }));
        contenu.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => aller(b.dataset.go)));
        const fd = contenu.querySelector('#faire-devis');
        if (fd) fd.addEventListener('click', () => nouveauDevisChantier(ch.id));
        contenu.querySelectorAll('[data-dup]').forEach(b => b.addEventListener('click', () => {
            const it = ch.items.find(x => x.id === b.dataset.dup);
            if (!it) return;
            const { id, date, ...copie } = it;
            ajouterItem(ch.id, JSON.parse(JSON.stringify(copie)));
            aller(`#/chantier/${ch.id}`, { remplacer: true });
            toast('Ouvrage dupliqué : touche « Modifier » pour l\'ajuster');
        }));
        let tNotes;
        contenu.querySelector('#notes').addEventListener('input', e => {
            clearTimeout(tNotes);
            const val = e.target.value;
            tNotes = setTimeout(() => majChantier(ch.id, c => { c.notes = val; }), 400);
        });

        const bar = barreActions(`<button class="btn btn-primary" data-act="ajout">${ICONES.plus}<span>Ajouter un ouvrage</span></button>`);
        bar.addEventListener('click', e => { if (e.target.closest('[data-act]')) aller(`#/?ch=${ch.id}`); });
        return;
    }

    // ── Liste de courses ──
    const resteTxt = li => {
        const a = achete[li.cle];
        if (typeof a !== 'number' || estFait(li)) return '';
        if (li.k && MATERIAUX[li.k]) {
            const unite = affichage(li.k, li.q, ctx, li.pk).u;
            return `Déjà pris ${String(a).replace('.', ',')} ${unite}, reste ${String(Math.round((qAchat(li) - a) * 100) / 100).replace('.', ',')} à prendre`;
        }
        return `Déjà pris ${String(a).replace('.', ',')}, reste ${String(Math.round((qAchat(li) - a) * 100) / 100).replace('.', ',')}`;
    };
    const dessiner = () => {
        const fait = toutes.filter(estFait).length;
        contenu.innerHTML = toutes.length ? `
            <div class="card">
                <div class="res-head"><h2>À commander</h2><small style="color:var(--muted);font-weight:700">${fait} / ${toutes.length} ✔</small></div>
                <div class="progress"><i style="width:${Math.round(fait / toutes.length * 100)}%"></i></div>
                <p class="hint" style="margin:6px 0 4px;font-size:14px;color:var(--muted)">Touche une ligne pour la cocher quand c'est acheté. Quantités pertes comprises, arrondies au conditionnement du magasin.</p>
                ${parCategorie(toutes).map(g => `<p class="cat-title">${esc(g.l)}</p><ul class="lines">${g.lignes.map(li => htmlLigne(li, ctx, { check: true, cle: li.cle, done: estFait(li), reste: resteTxt(li) })).join('')}</ul>`).join('')}
            </div>
            <button class="btn btn-ghost btn-block" id="ajout-libre" style="margin-top:12px">${ICONES.plus}<span>Ajouter un article à la main</span></button>
            ${libres.length ? `<p class="section-title">Ajoutés à la main</p><div class="card">${libres.map(a => `
                <div class="set-row"><div class="tx"><b>${esc(a.l)}</b><small>${esc(String(a.q).replace('.', ','))} ${esc(a.u)}</small></div>
                <button class="btn btn-danger btn-sm" data-suppr-libre="${esc(a.id)}" aria-label="Retirer">✕</button></div>`).join('')}</div>` : ''}
            ${fait ? '<button class="btn btn-light btn-block" id="decocher" style="margin-top:12px">Tout décocher</button>' : ''}
            ${htmlCout(toutes, heures, ctx, tva)}` : `
            <div class="card" style="text-align:center;padding:24px 18px">
                <div style="font-size:40px">🛒</div>
                <h2 style="margin:8px 0 6px">Liste vide</h2>
                <p class="hint">Ajoute des ouvrages au chantier : leurs matériaux arrivent ici, additionnés.</p>
            </div>
            <button class="btn btn-ghost btn-block" id="ajout-libre" style="margin-top:12px">${ICONES.plus}<span>Ajouter un article à la main</span></button>`;
        contenu.querySelector('#ajout-libre').addEventListener('click', () => ajouterArticle(ch));
        contenu.querySelectorAll('[data-suppr-libre]').forEach(b => b.addEventListener('click', e => {
            e.stopPropagation();
            supprimerLibre(ch.id, b.dataset.supprLibre);
            aller(`#/chantier/${ch.id}?vue=courses`, { remplacer: true });
        }));
        const dec = contenu.querySelector('#decocher');
        if (dec) dec.addEventListener('click', () => {
            Object.keys(achete).forEach(k => delete achete[k]);
            majChantier(ch.id, c => { c.achete = {}; });
            dessiner();
        });
    };
    contenu.addEventListener('click', e => {
        const l = e.target.closest('[data-check]');
        if (!l) return;
        const cle = l.dataset.check;
        const li = toutes.find(x => x.cle === cle);
        if (li && estFait(li)) delete achete[cle]; else if (li) achete[cle] = qAchat(li);
        majChantier(ch.id, c => { c.achete = { ...achete }; });
        dessiner();
    });
    dessiner();

    const bar = barreActions(`<button class="btn btn-primary" data-act="partager">${ICONES.share}<span>Envoyer la liste</span></button>`);
    bar.addEventListener('click', e => {
        if (!e.target.closest('[data-act]')) return;
        envoyerListe(ch.id);
    });
}

// ─── Pièce d'un chantier : ses mesures, et tout ce qu'on calcule pour elle ─────

function vuePiece(root, ch, pid) {
    const nouvelle = pid === 'nouvelle';
    const p0 = nouvelle ? null : (ch.pieces || []).find(x => x.id === pid);
    if (!nouvelle && !p0) { aller(`#/chantier/${ch.id}`, { remplacer: true }); return; }
    const versTxt = v => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'number' ? String(x).replace('.', ',') : x]));
    const valeurs = versTxt(normaliser(p0 || { type: 'chambre' }));
    delete valeurs[''];
    let typeAvant = valeurs.type;
    const depart = JSON.stringify(valeurs);
    const items = ch.items.filter(it => it.piece === pid);
    const ctx = ctxCalcul();
    entete({ titre: nouvelle ? 'Nouvelle pièce' : nomPiece(p0), sous: ch.nom, parent: `#/chantier/${ch.id}` });

    const groupes = [...new Set(POUR_PIECE.map(x => x.g))];
    root.innerHTML = `
        <div class="card"><div class="form" id="form"></div><p class="hint" id="metre" style="margin-top:12px;font-weight:700"></p></div>
        ${nouvelle ? '<p class="hint" style="margin:12px 4px;color:var(--muted)">Enregistre la pièce, puis choisis ce que tu y fais : les mesures seront reprises partout.</p>' : `
        ${items.length ? `<p class="section-title">Déjà calculé pour cette pièce</p>
            ${items.map(it => { const c = calculerItem(it, ctx, ch); return `<button class="card ch-card" data-go="#/calc/${esc(it.ouvrage)}?ch=${esc(ch.id)}&item=${esc(it.id)}">
                <span class="av">${c.ic}</span><span class="tx"><b>${esc(c.titre)}</b><small>${esc(c.resume.slice(0, 2).map(k => `${k.l} ${k.v}`).join(' · '))}</small></span><span class="chev">${ICONES.chev}</span></button>`; }).join('')}` : ''}
        <p class="section-title">Calculer pour cette pièce</p>
        ${ch.items.some(it => it.ouvrage === 'renomaison') ? '<p class="banner">⚠️ <span><b>« Toute la maison » est déjà calculé</b>Ne recalcule pas ici les mêmes travaux (peinture, placo, sol…) : ils compteraient deux fois. Ici, seulement ce qui est propre à la pièce.</span></p>' : ''}
        ${groupes.map(g => `<p class="cat-title" style="margin:10px 4px 6px">${esc(g)}</p><div class="pp-calc">${POUR_PIECE.filter(x => x.g === g).map(x => {
            const deja = items.find(it => it.pre === x.pre);
            const autre = !deja && dejaCompte(x.pre, items.map(it => it.pre));
            if (autre) return `<button class="pp-btn grise" data-doublon="${esc(autre.l)}" aria-disabled="true">${esc(x.l)}<small>déjà compté dans « ${esc(autre.l)} »</small></button>`;
            return `<button class="pp-btn${deja ? ' fait' : ''}" data-go="${deja ? `#/calc/${x.ouv}?ch=${esc(ch.id)}&item=${esc(deja.id)}` : `#/calc/${x.ouv}?ch=${esc(ch.id)}&piece=${esc(pid)}&pre=${x.pre}`}">${deja ? '✔ ' : ''}${esc(x.l)}</button>`;
        }).join('')}</div>`).join('')}
        <button class="btn btn-danger btn-block" id="suppr-piece" style="margin-top:18px">Supprimer la pièce</button>`}`;

    const form = root.querySelector('#form');
    const metreEl = root.querySelector('#metre');
    let dernier = null;
    const dessiner = () => { form.innerHTML = htmlChamps(CHAMPS_PIECE, valeurs); };
    const verifier = () => {
        const r = valider(DEF_PIECE, valeurs);
        if (!Object.keys(r.erreurs).length && metre(r.v).ouv >= metre(r.v).P * r.v.h * 0.8) r.erreurs.fen = 'Portes et fenêtres plus grandes que les murs : vérifie';
        dernier = r;
        afficherErreurs(form, r.erreurs, r.alertes);
        if (!Object.keys(r.erreurs).length && r.v.murExt > metre(r.v).P + 0.01) r.erreurs.murExt = `Plus long que le tour de la pièce (${String(Math.round(metre(r.v).P * 10) / 10).replace('.', ',')} m)`;
        afficherErreurs(form, r.erreurs, r.alertes);
        metreEl.textContent = Object.keys(r.erreurs).length ? '' : resumePiece(r.v);
    };
    // Pièce existante : « Quitter sans enregistrer ? » si on a changé une mesure
    const garder = () => { if (!nouvelle) armerGarde(); };
    if (!nouvelle) garderSortie(() => JSON.stringify(valeurs) !== depart);
    brancherForm(form, valeurs, {
        champs: CHAMPS_PIECE,
        onInput: () => { verifier(); garder(); },
        onStruct: () => {
            // Nouveau type : prises, lampes, interrupteurs restés aux valeurs proposées prennent celles du nouveau type
            if (valeurs.type !== typeAvant) {
                const a = DEF_ELEC_PIECE[typeAvant] || {}, b = DEF_ELEC_PIECE[valeurs.type] || {};
                ['prises', 'points', 'inter'].forEach(k => { if (String(valeurs[k]) === String(a[k])) valeurs[k] = String(b[k]); });
                typeAvant = valeurs.type;
            }
            dessiner(); verifier(); garder();
        }
    });
    dessiner(); verifier();

    root.addEventListener('click', async e => {
        const dbl = e.target.closest('[data-doublon]');
        if (dbl) { toast(`Déjà compté dans « ${dbl.dataset.doublon} » : laine et placo seraient comptés deux fois. Modifie plutôt ce calcul.`, true); return; }
        const b = e.target.closest('[data-go]');
        if (b) { aller(b.dataset.go); return; }
        if (e.target.closest('#suppr-piece')) {
            if (!(await confirmer('Supprimer cette pièce ?', `Ses ${items.length} calcul(s) restent dans le chantier.`, 'Supprimer', true))) return;
            supprimerPiece(ch.id, pid);
            retourVers(`#/chantier/${ch.id}`, 1);
            toast('Pièce supprimée');
        }
    });

    const bar = barreActions(`<button class="btn btn-primary" data-act="enreg">${ICONES.check}<span>${nouvelle ? 'Enregistrer la pièce' : 'Enregistrer les mesures'}</span></button>`);
    bar.addEventListener('click', e => {
        if (!e.target.closest('[data-act]')) return;
        verifier();
        if (Object.keys(dernier.erreurs).length) { toast('Corrige les cases en rouge', true); return; }
        const v = dernier.v;
        const champs = Object.fromEntries(CHAMPS_PIECE.filter(x => x.id).map(x => [x.id, v[x.id]]));
        const p = enregistrerPiece(ch.id, { ...(p0 ? { id: p0.id } : {}), ...champs, nom: String(valeurs.nom || '').trim() });
        // Les calculs de la pièce suivent ses nouvelles mesures
        let maj = 0;
        if (!nouvelle) majChantier(ch.id, c => c.items.forEach(it => {
            if (it.piece !== p.id) return;
            const val = valeursPiece(it.pre, p);
            if (val) { it.valeurs = { ...it.valeurs, ...val }; maj++; }
        }));
        toast(nouvelle ? 'Pièce ajoutée : choisis ce que tu y fais' : maj ? `Mesures enregistrées, ${maj} calcul${maj > 1 ? 's' : ''} mis à jour` : 'Mesures enregistrées');
        if (nouvelle) aller(`#/chantier/${ch.id}?piece=${p.id}`, { remplacer: true });
        else retourVers(`#/chantier/${ch.id}`, 1);
    });
}

// ─── Article ajouté à la main ───────────────────────────────────────────────

const UNITES_LIBRES = ['pcs', 'sacs', 'T', 'm', 'm²', 'm³', 'L', 'jour'];

function ajouterArticle(ch) {
    let unite = 'pcs';
    ouvrirFeuille(`
        <h2>Ajouter un article</h2>
        <p style="color:var(--muted);font-size:15px;margin-bottom:10px">Ex : location bétonnière, colle, vis… Il s'ajoute à la liste de courses.</p>
        <div class="f" style="margin-bottom:12px"><label for="lib-nom">Article</label><input class="txt" id="lib-nom" placeholder="ex : Location bétonnière" autocomplete="off"></div>
        <div class="f" style="margin-bottom:12px"><label for="lib-q">Quantité</label><div class="inp"><input id="lib-q" inputmode="decimal" placeholder=""></div></div>
        <span class="lab" style="font-weight:700;display:block;margin-bottom:8px">Unité</span>
        <div class="seg" id="lib-u">${UNITES_LIBRES.map(u => `<button type="button" data-u="${u}" class="${u === unite ? 'on' : ''}">${u}</button>`).join('')}</div>
        <div class="row" style="margin-top:16px"><button class="btn btn-light" data-r="0">Annuler</button><button class="btn btn-primary" data-r="1">Ajouter</button></div>
    `, root => {
        setTimeout(() => root.querySelector('#lib-nom').focus(), 60);
        root.querySelector('#lib-u').addEventListener('click', e => {
            const b = e.target.closest('[data-u]');
            if (!b) return;
            unite = b.dataset.u;
            root.querySelectorAll('#lib-u button').forEach(x => x.classList.toggle('on', x === b));
        });
        root.querySelector('[data-r="0"]').addEventListener('click', () => fermerFeuille());
        root.querySelector('[data-r="1"]').addEventListener('click', () => {
            const nom = root.querySelector('#lib-nom').value.trim();
            const qv = Number(String(root.querySelector('#lib-q').value).replace(',', '.').replace(/\s/g, ''));
            if (!nom) { toast('Écris le nom de l\'article', true); return; }
            if (!(qv > 0)) { toast('Mets une quantité', true); return; }
            ajouterLibre(ch.id, { l: nom, q: qv, u: unite });
            fermerFeuille();
            aller(`#/chantier/${ch.id}?vue=courses`, { remplacer: true });
            toast('Article ajouté');
        });
    });
}

// ─── Envoi de la liste : en PDF ou en message, tout ou ce qui reste ─────────

function envoyerListe(id) {
    const ch = getChantier(id);
    if (!ch) return;
    const ctx = ctxCalcul();
    const { calc, toutes, estFait } = donneesListe(ch, ctx);
    if (!toutes.length) { toast('La liste est vide', true); return; }
    const reste = toutes.filter(l => !estFait(l));
    const choix = reste.length > 0 && reste.length < toutes.length;
    const notes = (ch.notes || '').trim();
    const r = getReglages();
    let quoi = choix ? 'reste' : 'tout';
    let avecNotes = false;
    ouvrirFeuille(`
        <h2>Envoyer la liste</h2>
        ${choix ? `<p style="color:var(--muted);font-size:15px;margin-bottom:8px">${toutes.length - reste.length} article${toutes.length - reste.length > 1 ? 's' : ''} déjà coché${toutes.length - reste.length > 1 ? 's' : ''}.</p>
        <div class="seg" id="env-quoi"><button type="button" data-q="reste" class="on">Ce qui reste (${reste.length})</button><button type="button" data-q="tout">Tout (${toutes.length})</button></div>` : ''}
        ${notes ? `<button type="button" class="switch" id="env-notes" role="switch" aria-checked="false" style="margin-top:6px"><span>Mettre mes notes du chantier sur le PDF</span><i></i></button>` : ''}
        <button class="opt" data-e="pdf"><span style="font-size:22px">📄</span><span><b>En PDF</b><small>Propre et rangé, pour faire un devis ou commander</small></span></button>
        <button class="opt" data-e="texte"><span style="font-size:22px">💬</span><span><b>En message</b><small>SMS, WhatsApp, mail…</small></span></button>
        ${!r.nom && !r.tel ? '<p class="hint" style="font-size:13.5px;margin-top:10px;color:var(--muted)">Astuce : mets ton nom et ton téléphone dans Réglages, ils seront écrits sur le PDF.</p>' : ''}
    `, root => {
        const seg = root.querySelector('#env-quoi');
        if (seg) seg.addEventListener('click', e => {
            const b = e.target.closest('[data-q]');
            if (!b) return;
            quoi = b.dataset.q;
            seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        });
        const sw = root.querySelector('#env-notes');
        if (sw) sw.addEventListener('click', () => {
            avecNotes = !avecNotes;
            sw.classList.toggle('on', avecNotes);
            sw.setAttribute('aria-checked', String(avecNotes));
        });
        const lignes = () => quoi === 'reste' ? reste : toutes;
        root.querySelector('[data-e="pdf"]').addEventListener('click', () => {
            let doc;
            try {
                doc = pdfListe({
                    nom: ch.nom, lignes: lignes(), ctx, id: ch.id,
                    ouvrages: calc.map(c => ({ titre: c.titre, resume: c.resume })),
                    auteur: r.nom, tel: r.tel, notes: avecNotes ? notes : '',
                    partiel: quoi === 'reste', total: toutes.length
                });
            } catch (e) { console.error(e); toast('Impossible de créer le PDF', true); return; }
            const fichier = new File([doc.octets], doc.nomFichier, { type: 'application/pdf' });
            // Le partage doit partir tout de suite (dans le geste du doigt), avant de fermer la feuille.
            partagerFichier(fichier, `Liste de matériaux — ${ch.nom}`, { telecharge: 'PDF enregistré dans Téléchargements' });
            fermerFeuille();
        });
        root.querySelector('[data-e="texte"]').addEventListener('click', () => {
            const titre = `🧱 Commande — ${ch.nom}`;
            const txt = quoi === 'reste' ? texteListe(titre, reste, ctx, { sousTitre: '(articles pas encore achetés)' }) : texteListe(titre, toutes, ctx);
            fermerFeuille();
            apresFeuille(() => partager(`Commande — ${ch.nom}`, txt));
        });
    });
}

// ─── Menu « ⋯ » du chantier ─────────────────────────────────────────────────

function menu(ch) {
    ouvrirFeuille(`
        <h2>${esc(ch.nom)}</h2>
        <button class="opt" data-m="renommer"><span style="font-size:22px">✏️</span><span><b>Renommer</b></span></button>
        <button class="opt" data-m="partager"><span style="font-size:22px">📤</span><span><b>Envoyer la liste de courses</b><small>En PDF ou par message (SMS, WhatsApp, mail…)</small></span></button>
        <button class="opt" data-m="devis"><span style="font-size:22px">📝</span><span><b>Faire un devis</b><small>Main d'œuvre et matériaux de ce chantier</small></span></button>
        <button class="opt" data-m="supprimer" style="border-color:#F5C2C2"><span style="font-size:22px">🗑️</span><span><b style="color:var(--danger)">Supprimer le chantier</b></span></button>
    `, root => {
        root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', async () => {
            const m = b.dataset.m;
            fermerFeuille();
            if (m === 'renommer') {
                const nom = await demanderTexte('Renommer le chantier', ch.nom, '', 'Renommer');
                if (nom) { majChantier(ch.id, c => { c.nom = nom; }); aller(location.hash, { remplacer: true }); }
            } else if (m === 'partager') {
                apresFeuille(() => envoyerListe(ch.id));
            } else if (m === 'devis') {
                apresFeuille(() => nouveauDevisChantier(ch.id));
            } else if (m === 'supprimer') {
                if (await confirmer('Supprimer ce chantier ?', `« ${ch.nom} » et ses ${ch.items.length} ouvrage(s) seront effacés.`, 'Supprimer', true)) {
                    const copie = getChantier(ch.id);
                    supprimerChantier(ch.id);
                    aller('#/chantiers', { remplacer: true });
                    toast('Chantier supprimé', { action: 'Annuler', onAction: () => { restaurerChantier(copie); aller('#/chantiers', { remplacer: true }); } });
                }
            }
        }));
    });
}


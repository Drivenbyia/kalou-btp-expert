// Service worker Kalou BTP : l'appli marche sans réseau sur le chantier.
// Stratégie « réseau d'abord » : dès qu'il y a du réseau, on prend la dernière
// version publiée (mises à jour immédiates) ; sinon on sert la copie en cache.

const CACHE = 'kalou-btp-v5.5.2';
const FICHIERS = [
    './',
    './index.html',
    './manifest.webmanifest',
    './css/app.css',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/apple-touch-icon.png',
    './js/app.js',
    './js/core/format.js',
    './js/core/store.js',
    './js/core/pdf.js',
    './js/calc/materiaux.js',
    './js/calc/base.js',
    './js/calc/ouvrages.js',
    './js/calc/pieces.js',
    './js/calc/ouvrages/renomaison.js',
    './js/calc/ouvrages/commun.js',
    './js/calc/ouvrages/beton.js',
    './js/calc/ouvrages/murs.js',
    './js/calc/ouvrages/enduits.js',
    './js/calc/ouvrages/toiture.js',
    './js/calc/ouvrages/interieur.js',
    './js/calc/ouvrages/exterieur.js',
    './js/calc/ouvrages/renovation.js',
    './js/calc/ouvrages/reseaux.js',
    './js/calc/ouvrages/isoler.js',
    './js/calc/ouvrages/piece.js',
    './js/calc/ouvrages/eau.js',
    './js/calc/ouvrages/elec.js',
    './js/calc/ouvrages/complements.js',
    './js/calc/maison.js',
    './js/calc/cout.js',
    './js/calc/devis.js',
    './js/ui/dom.js',
    './js/ui/form.js',
    './js/ui/resultats.js',
    './js/ui/liste-pdf.js',
    './js/ui/devis-pdf.js',
    './js/ui/contour.js',
    './js/ui/pictos.js',
    './js/views/commun.js',
    './js/views/calculs.js',
    './js/views/maison.js',
    './js/views/chantiers.js',
    './js/views/reglages.js',
    './js/views/devis.js'
];

self.addEventListener('install', e => {
    // « reload » : copie prise sur le serveur, jamais dans le cache du navigateur (versions mélangées)
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Seulement nos anciens caches : sur github.io, l'adresse est partagée avec d'autres sites.
self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys()
            .then(cles => Promise.all(cles.filter(k => k.startsWith('kalou-btp-') && k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', e => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
    // « no-cache » : toujours redemander au serveur s'il y a plus récent. Sinon le navigateur
    // peut mélanger une page neuve avec d'anciens fichiers (style, code) gardés quelques minutes.
    const frais = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' });
    e.respondWith(
        fetch(frais)
            .then(rep => {
                if (rep && rep.ok) {
                    const copie = rep.clone();
                    caches.open(CACHE).then(c => c.put(req, copie));
                }
                return rep;
            })
            .catch(() => caches.match(req, { ignoreSearch: true })
                .then(r => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
    );
});

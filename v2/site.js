/* Filtres de la nomenclature et agrandissement des figures */
(function () {
    'use strict';
    var boutons = document.querySelectorAll('[data-filtre]');
    boutons.forEach(function (b) {
        b.addEventListener('click', function () {
            boutons.forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
            var f = b.getAttribute('data-filtre');
            document.querySelectorAll('.nomenclature tr.ligne').forEach(function (tr) {
                tr.hidden = !(f === 'tous' || tr.getAttribute('data-cat') === f);
            });
        });
    });

    // une ligne entière du tableau mène au projet
    document.querySelectorAll('.nomenclature tr.ligne').forEach(function (tr) {
        tr.addEventListener('click', function (e) {
            if (e.target.closest('a')) return;
            var a = tr.querySelector('a');
            if (a) a.click();
        });
    });

    var loupe = document.querySelector('.loupe');
    if (!loupe) return;
    var zone = loupe.querySelector('.loupe-media'), leg = loupe.querySelector('p'), fermer = loupe.querySelector('button'), retour = null;
    function ouvrir(fig) {
        var m = fig.querySelector('img, video');
        retour = document.activeElement;
        zone.innerHTML = '';
        var c;
        if (m.tagName === 'VIDEO') {
            c = document.createElement('video');
            c.src = m.currentSrc || m.getAttribute('src');
            c.muted = true; c.controls = true; c.autoplay = true; c.playsInline = true;
            c.setAttribute('controlslist', 'nodownload noplaybackrate');
            c.disablePictureInPicture = true;
            c.addEventListener('volumechange', function () { if (!c.muted) c.muted = true; });
            m.pause();
        } else {
            c = document.createElement('img');
            c.src = m.currentSrc || m.src; c.alt = m.alt;
        }
        zone.appendChild(c);
        var cap = fig.querySelector('figcaption');
        leg.textContent = cap ? cap.textContent : '';
        loupe.classList.add('ouverte');
        fermer.focus();
    }
    function clore() {
        loupe.classList.remove('ouverte');
        zone.innerHTML = '';
        if (retour) retour.focus();
    }
    document.querySelectorAll('.figures figure').forEach(function (fig) {
        var m = fig.querySelector('img, video');
        if (m.tagName === 'IMG') {
            m.tabIndex = 0;
            m.addEventListener('click', function () { ouvrir(fig); });
            m.addEventListener('keydown', function (e) { if (e.key === 'Enter') ouvrir(fig); });
        } else {
            m.addEventListener('volumechange', function () { if (!m.muted) m.muted = true; });
        }
    });
    fermer.addEventListener('click', clore);
    loupe.addEventListener('click', function (e) { if (e.target === loupe) clore(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && loupe.classList.contains('ouverte')) clore(); });
})();

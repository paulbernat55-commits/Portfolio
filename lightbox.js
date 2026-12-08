/* =========================================
   VISIONNEUSE PLEIN ÉCRAN (photos & vidéos)
   Clic sur une photo/vidéo -> affichage en grand
   Flèches ← → : média précédent / suivant
   Échap ou clic à côté : fermer
   ========================================= */
(function () {
    'use strict';

    // Médias concernés : ceux du contenu principal, sauf les liens (cartes projets) et les éléments décoratifs
    function estEligible(el) {
        if (!el.closest('main')) return false;
        if (el.closest('a')) return false;
        if (el.matches('.hero-image, .photo-profil')) return false;
        return true;
    }

    var medias = Array.prototype.filter.call(document.querySelectorAll('main img, main video'), estEligible);
    if (!medias.length) return;

    // Légende : description affichée sous le média si elle existe, sinon le texte alternatif
    function legende(el) {
        var bloc = el.closest('.conteneur-image, .conteneur-graphe');
        var desc = bloc && bloc.querySelector('.description-image');
        if (desc && desc.textContent.trim()) return desc.textContent.trim();
        return (el.getAttribute('alt') || '').trim();
    }

    function sourceVideo(v) {
        var s = v.querySelector('source');
        return v.currentSrc || v.getAttribute('src') || (s && s.getAttribute('src')) || '';
    }

    // Prépare les vignettes
    medias.forEach(function (el, i) {
        el.classList.add('lb-cliquable');
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', 'Agrandir : ' + (legende(el) || 'média'));

        if (el.tagName === 'VIDEO') {
            // Vignette vidéo : pas de lecture sur place, un bouton « play » invite à ouvrir en grand
            el.removeAttribute('controls');
            el.muted = true;
            el.setAttribute('preload', 'metadata');
            var parent = el.parentElement;
            if (parent && !parent.classList.contains('lb-video-vignette')) {
                var enveloppe = document.createElement('div');
                enveloppe.className = 'lb-video-vignette';
                parent.insertBefore(enveloppe, el);
                enveloppe.appendChild(el);
                var bouton = document.createElement('span');
                bouton.className = 'lb-play';
                bouton.setAttribute('aria-hidden', 'true');
                enveloppe.appendChild(bouton);
                bouton.addEventListener('click', function () { ouvrir(i); });
            }
        }

        el.addEventListener('click', function (e) { e.preventDefault(); ouvrir(i); });
        el.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(i); }
        });
    });

    // Construit la visionneuse
    var lb = document.createElement('div');
    lb.className = 'lb';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-hidden', 'true');
    lb.innerHTML =
        '<button class="lb-btn lb-fermer" aria-label="Fermer">&times;</button>' +
        '<button class="lb-btn lb-prec" aria-label="Précédent">&#8249;</button>' +
        '<figure class="lb-figure"><div class="lb-scene"></div><figcaption class="lb-legende"></figcaption></figure>' +
        '<button class="lb-btn lb-suiv" aria-label="Suivant">&#8250;</button>' +
        '<div class="lb-compteur"></div>';
    document.body.appendChild(lb);

    var scene = lb.querySelector('.lb-scene');
    var cap = lb.querySelector('.lb-legende');
    var compteur = lb.querySelector('.lb-compteur');
    var btnPrec = lb.querySelector('.lb-prec');
    var btnSuiv = lb.querySelector('.lb-suiv');
    var index = 0;
    var dernierFocus = null;

    function afficher(i) {
        index = (i + medias.length) % medias.length;
        var el = medias[index];
        scene.innerHTML = '';
        var grand;
        if (el.tagName === 'VIDEO') {
            grand = document.createElement('video');
            grand.src = sourceVideo(el);
            grand.controls = true;
            grand.muted = true;
            grand.autoplay = true;
            grand.playsInline = true;
            grand.setAttribute('playsinline', '');
            grand.setAttribute('controlsList', 'nodownload');
            // Le son reste coupé, même si on essaie de le remettre
            grand.addEventListener('volumechange', function () {
                if (!grand.muted) grand.muted = true;
            });
        } else {
            grand = document.createElement('img');
            grand.src = el.currentSrc || el.src;
            grand.alt = el.alt || '';
        }
        grand.className = 'lb-media';
        scene.appendChild(grand);

        var texte = legende(el);
        cap.textContent = texte;
        cap.style.display = texte ? '' : 'none';
        compteur.textContent = medias.length > 1 ? (index + 1) + ' / ' + medias.length : '';
        btnPrec.style.display = btnSuiv.style.display = medias.length > 1 ? '' : 'none';
    }

    function ouvrir(i) {
        dernierFocus = document.activeElement;
        afficher(i);
        lb.classList.add('ouvert');
        lb.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('lb-bloque');
        lb.querySelector('.lb-fermer').focus();
    }

    function fermer() {
        lb.classList.remove('ouvert');
        lb.setAttribute('aria-hidden', 'true');
        document.documentElement.classList.remove('lb-bloque');
        scene.innerHTML = '';
        if (dernierFocus && dernierFocus.focus) dernierFocus.focus();
    }

    lb.querySelector('.lb-fermer').addEventListener('click', fermer);
    btnPrec.addEventListener('click', function (e) { e.stopPropagation(); afficher(index - 1); });
    btnSuiv.addEventListener('click', function (e) { e.stopPropagation(); afficher(index + 1); });
    lb.addEventListener('click', function (e) {
        if (e.target === lb || e.target === scene || e.target.classList.contains('lb-figure')) fermer();
    });

    document.addEventListener('keydown', function (e) {
        if (!lb.classList.contains('ouvert')) return;
        if (e.key === 'Escape') fermer();
        else if (e.key === 'ArrowLeft') afficher(index - 1);
        else if (e.key === 'ArrowRight') afficher(index + 1);
    });

    // Balayage gauche/droite sur mobile
    var departX = null;
    lb.addEventListener('touchstart', function (e) { departX = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', function (e) {
        if (departX === null) return;
        var dx = e.changedTouches[0].clientX - departX;
        if (Math.abs(dx) > 50) afficher(index + (dx < 0 ? 1 : -1));
        departX = null;
    });
})();

/* =========================================
   BOUTON « RETOUR EN HAUT »
   Apparaît après avoir fait défiler la page
   ========================================= */
(function () {
    'use strict';
    var bouton = document.createElement('button');
    bouton.className = 'retour-haut';
    bouton.type = 'button';
    bouton.setAttribute('aria-label', 'Revenir en haut de la page');
    bouton.innerHTML = '<i class="fa-solid fa-arrow-up" aria-hidden="true"></i>';
    document.body.appendChild(bouton);

    function maj() { bouton.classList.toggle('visible', window.scrollY > 600); }
    window.addEventListener('scroll', maj, { passive: true });
    maj();

    bouton.addEventListener('click', function () {
        var reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduit ? 'auto' : 'smooth' });
    });
})();

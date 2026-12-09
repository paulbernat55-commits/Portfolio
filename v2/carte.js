/* =========================================================
   Visionneuse de la carte du robot mini-sumo
   Rendu SVG du vrai fichier KiCad (SAE_SUMO_V1.kicad_pcb)
   converti en JSON : pistes, plans de masse, pastilles,
   vias, sérigraphie et références des composants.
   ========================================================= */
(function () {
    'use strict';

    var NS = 'http://www.w3.org/2000/svg';

    // Rôle de chaque composant dans le robot
    var ROLES = {
        U1: 'Microcontrôleur : lit les capteurs et décide de la stratégie',
        U2: 'Récepteur infrarouge : reçoit le signal de départ du combat',
        U3: 'Régulateur 5 V : alimente la logique et les capteurs',
        U4: 'Pont en H : commande les deux moteurs en PWM',
        Q1: 'MOSFET P : protection contre l’inversion de la batterie',
        Q2: 'MOSFET P : coupure générale commandée par l’interrupteur',
        J1: 'Connecteur de programmation',
        J2: 'Capteur de distance à temps de vol n°1 (I2C)',
        J3: 'Capteur de distance à temps de vol n°2 (I2C)',
        J4: 'Capteur de distance à temps de vol n°3 (I2C)',
        J5: 'Capteur de distance à temps de vol n°4 (I2C)',
        J6: 'Capteur de distance à temps de vol n°5 (I2C)',
        J7: 'Capteur de sol arrière : détecte la bordure blanche',
        J8: 'Capteur de sol avant : détecte la bordure blanche',
        J9: 'Arrivée de la batterie LiPo 2S',
        J10: 'Sortie moteur gauche',
        J11: 'Sortie moteur droit',
        SW1: 'Interrupteur marche / arrêt',
        C16: 'Réservoir d’énergie pour les pointes de courant des moteurs',
        C15: 'Filtrage de l’alimentation',
        D1: 'LED d’état', D2: 'LED d’état', D3: 'LED d’état'
    };
    function role(fp) {
        if (ROLES[fp.ref]) return ROLES[fp.ref];
        if (/^CST/.test(fp.ref)) return 'Résonateur 16 MHz : horloge du microcontrôleur';
        if (/^H\d/.test(fp.ref)) return 'Trou de fixation M3 sur le châssis';
        if (/^R\d/.test(fp.ref)) return 'Résistance ' + fp.val.replace(',', ',') + ' Ω';
        if (/^C\d/.test(fp.ref)) return 'Condensateur de découplage ' + fp.val.replace('u', ' µF').replace('n', ' nF');
        return '';
    }
    function nomComposant(fp) {
        if (/^CST/.test(fp.ref)) return 'Y1';
        return fp.ref;
    }
    function valeur(fp) {
        var v = fp.val.replace(/_full$/, '');
        if (/^CST/.test(fp.ref)) return 'CSTNE16M0V53';
        if (/^H\d/.test(fp.ref)) return 'M3';
        return v;
    }
    var ALIM = { 'GND': 1, '+5V': 1, '+7V4': 1, '+BATT': 1, '': 1 };
    function nomSignal(n) {
        return n.split('/').pop().replace(/[{}]/g, '').replace(/_/g, ' ');
    }

    function el(tag, attrs, parent) {
        var e = document.createElementNS(NS, tag);
        for (var k in attrs) e.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(e);
        return e;
    }

    function Carte(conteneur, data, options) {
        this.c = conteneur;
        this.d = data;
        this.o = options || {};
        this.mode = this.o.mode || 'dessus';
        this.fpEls = [];
        this.selection = null;
        this.construire();
    }

    Carte.prototype.limites = function () {
        var r = this.d.edge[0];
        return { x0: r[1], y0: r[2], x1: r[3], y1: r[4] };
    };

    Carte.prototype.construire = function () {
        var self = this, d = this.d, b = this.limites();
        var w = b.x1 - b.x0, h = b.y1 - b.y0;
        this.b = b;
        var m = this.o.cotes === false ? 3 : 11;
        var svg = el('svg', {
            viewBox: (b.x0 - m) + ' ' + (b.y0 - m) + ' ' + (w + 2 * m) + ' ' + (h + 2 * m),
            class: 'carte-svg mode-' + this.mode,
            role: 'img',
            'aria-label': 'Carte électronique du robot mini-sumo, ' + w.toFixed(0) + ' par ' + h.toFixed(1).replace('.', ',') + ' millimètres, ' + d.fp.length + ' composants'
        });
        this.svg = svg;

        var defs = el('defs', {}, svg);
        var clip = el('clipPath', { id: 'bord-carte' }, defs);
        el('rect', { x: b.x0, y: b.y0, width: w, height: h, rx: 0.6 }, clip);

        // groupe miroir pour la vue de dessous
        var monde = el('g', { class: 'monde' }, svg);
        this.monde = monde;

        el('rect', { x: b.x0, y: b.y0, width: w, height: h, rx: 0.6, class: 'substrat' }, monde);

        var cuivre = el('g', { 'clip-path': 'url(#bord-carte)' }, monde);
        [1, 0].forEach(function (L) {
            var g = el('g', { class: 'couche couche-' + (L ? 'b' : 'f') }, cuivre);
            d.zone.forEach(function (z) {
                if (z[0] !== L) return;
                el('path', { d: 'M' + z[1].map(function (p) { return p[0] + ' ' + p[1]; }).join('L') + 'Z', class: 'zone', 'fill-rule': 'evenodd' }, g);
            });
            var gp = el('g', { class: 'pistes' }, g);
            d.seg.forEach(function (s, i) {
                if (s[5] !== L) return;
                var len = Math.hypot(s[2] - s[0], s[3] - s[1]);
                var p = el('line', { x1: s[0], y1: s[1], x2: s[2], y2: s[3], 'stroke-width': s[4], class: 'piste', 'data-net': s[6] }, gp);
                p.style.setProperty('--l', (len + 0.5).toFixed(2));
                p.style.setProperty('--t', (((Math.min(s[0], s[2]) - b.x0) / w) * 1.3).toFixed(3) + 's');
            });
        });

        var vias = el('g', { class: 'vias' }, monde);
        d.via.forEach(function (v) {
            el('circle', { cx: v[0], cy: v[1], r: v[2] / 2, class: 'via' }, vias);
            el('circle', { cx: v[0], cy: v[1], r: v[3] / 2, class: 'trou' }, vias);
        });

        var comp = el('g', { class: 'composants' }, monde);
        d.fp.forEach(function (fp, i) {
            var g = el('g', { class: 'fp', transform: 'translate(' + fp.x + ' ' + fp.y + ') rotate(' + (-fp.r) + ')', 'data-i': i }, comp);
            var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
            function etendre(x, y) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); }
            var nets = {};
            fp.silk.forEach(function (s) {
                if (s[0] === 'circle') {
                    var r = Math.hypot(s[3] - s[1], s[4] - s[2]);
                    el('circle', { cx: s[1], cy: s[2], r: r, class: 'silk' }, g);
                    etendre(s[1] - r, s[2] - r); etendre(s[1] + r, s[2] + r);
                } else if (s[0] === 'rect') {
                    el('rect', { x: Math.min(s[1], s[3]), y: Math.min(s[2], s[4]), width: Math.abs(s[3] - s[1]), height: Math.abs(s[4] - s[2]), class: 'silk' }, g);
                    etendre(s[1], s[2]); etendre(s[3], s[4]);
                } else {
                    el('line', { x1: s[1], y1: s[2], x2: s[3], y2: s[4], class: 'silk' }, g);
                    etendre(s[1], s[2]); etendre(s[3], s[4]);
                }
            });
            fp.pads.forEach(function (p) {
                var type = p[0], forme = p[1].split('|')[0];
                var pw = p[5], ph = p[6];
                var attrs = { class: 'pad pad-' + type, transform: 'translate(' + p[2] + ' ' + p[3] + ') rotate(' + (-p[4]) + ')' };
                var pg = el('g', attrs, g);
                if (forme === 'circl') el('circle', { r: pw / 2 }, pg);
                else el('rect', { x: -pw / 2, y: -ph / 2, width: pw, height: ph, rx: forme === 'oval' ? Math.min(pw, ph) / 2 : (forme === 'round' ? Math.min(pw, ph) * 0.25 : 0.05) }, pg);
                if (p[7]) el('circle', { r: p[7] / 2, class: 'trou' }, pg);
                var rr = Math.max(pw, ph) / 2;
                etendre(p[2] - rr, p[3] - rr); etendre(p[2] + rr, p[3] + rr);
                if (!ALIM[p[8]]) nets[p[8]] = 1;
            });
            if (fp.refpos[3]) {
                // angle absolu ramené dans le sens de lecture, comme le fait KiCad
                var an = ((fp.refpos[2] % 360) + 360) % 360;
                if (an > 90 && an <= 270) an -= 180;
                var t = el('text', { x: fp.refpos[0], y: fp.refpos[1], class: 'ref', transform: 'rotate(' + (fp.r - an) + ' ' + fp.refpos[0] + ' ' + fp.refpos[1] + ')' }, g);
                t.textContent = nomComposant(fp);
            }
            var marge = 0.5;
            el('rect', { x: minx - marge, y: miny - marge, width: maxx - minx + 2 * marge, height: maxy - miny + 2 * marge, class: 'zone-survol' }, g);
            self.fpEls.push({ g: g, fp: fp, nets: Object.keys(nets) });
        });

        // contour
        el('rect', { x: b.x0, y: b.y0, width: w, height: h, rx: 0.6, class: 'contour' }, monde);

        if (this.o.cotes !== false) this.cotes(svg, b, w, h);

        this.c.appendChild(svg);

        // interactions
        svg.addEventListener('pointerover', function (e) {
            var g = e.target.closest && e.target.closest('.fp');
            if (g) self.choisir(+g.getAttribute('data-i'));
        });
        svg.addEventListener('pointerleave', function () { if (!self.fige) self.choisir(null); });
        svg.addEventListener('click', function (e) {
            var g = e.target.closest && e.target.closest('.fp');
            self.fige = !!g;
            self.choisir(g ? +g.getAttribute('data-i') : null);
        });

        if (this.o.trace !== false && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            svg.classList.add('trace');
        }
    };

    Carte.prototype.cotes = function (svg, b, w, h) {
        var g = el('g', { class: 'cotes', 'aria-hidden': 'true' }, svg);
        var y = b.y1 + 6, x = b.x0 - 6;
        // cote horizontale
        el('line', { x1: b.x0, y1: b.y1 + 1.5, x2: b.x0, y2: y + 1.5 }, g);
        el('line', { x1: b.x1, y1: b.y1 + 1.5, x2: b.x1, y2: y + 1.5 }, g);
        el('line', { x1: b.x0, y1: y, x2: b.x1, y2: y, 'marker-start': 'url(#fl)', 'marker-end': 'url(#fl)' }, g);
        var t = el('text', { x: (b.x0 + b.x1) / 2, y: y - 1.2, 'text-anchor': 'middle' }, g);
        t.textContent = w.toFixed(2).replace('.', ',');
        // cote verticale
        el('line', { x1: b.x0 - 1.5, y1: b.y0, x2: x - 1.5, y2: b.y0 }, g);
        el('line', { x1: b.x0 - 1.5, y1: b.y1, x2: x - 1.5, y2: b.y1 }, g);
        el('line', { x1: x, y1: b.y0, x2: x, y2: b.y1, 'marker-start': 'url(#fl)', 'marker-end': 'url(#fl)' }, g);
        var t2 = el('text', { x: x - 1.2, y: (b.y0 + b.y1) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 ' + (x - 1.2) + ' ' + ((b.y0 + b.y1) / 2) + ')' }, g);
        t2.textContent = h.toFixed(2).replace('.', ',');
        var defs = svg.querySelector('defs');
        var mk = el('marker', { id: 'fl', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' }, defs);
        el('path', { d: 'M0 2 L10 5 L0 8 Z', class: 'fleche' }, mk);
        mk.setAttribute('markerWidth', 2.2); mk.setAttribute('markerHeight', 2.2);
    };

    Carte.prototype.zone = function (fp) {
        // repère de zone façon plan : colonnes 1 à 6, lignes A à D
        var b = this.b;
        var col = Math.min(6, Math.floor((fp.x - b.x0) / (b.x1 - b.x0) * 6) + 1);
        var lig = 'ABCD'[Math.min(3, Math.floor((fp.y - b.y0) / (b.y1 - b.y0) * 4))];
        return lig + col;
    };

    Carte.prototype.choisir = function (i) {
        if (this.selection !== null) {
            var a = this.fpEls[this.selection];
            a.g.classList.remove('actif');
        }
        this.svg.querySelectorAll('.piste.liee').forEach(function (p) { p.classList.remove('liee'); });
        this.selection = i;
        this.svg.classList.toggle('a-selection', i !== null);
        if (i === null) { if (this.o.onSelect) this.o.onSelect(null); return; }
        var e = this.fpEls[i];
        e.g.classList.add('actif');
        var nets = e.nets, svg = this.svg;
        nets.forEach(function (n) {
            svg.querySelectorAll('.piste[data-net="' + n.replace(/"/g, '\\"') + '"]').forEach(function (p) { p.classList.add('liee'); });
        });
        if (this.o.onSelect) this.o.onSelect({
            ref: nomComposant(e.fp), valeur: valeur(e.fp), role: role(e.fp), zone: this.zone(e.fp),
            signaux: nets.map(nomSignal).filter(function (v, k, t) { return t.indexOf(v) === k; })
        });
    };

    Carte.prototype.choisirRef = function (ref) {
        for (var i = 0; i < this.fpEls.length; i++) if (nomComposant(this.fpEls[i].fp) === ref) { this.fige = true; this.choisir(i); return; }
    };

    Carte.prototype.vue = function (mode) {
        this.svg.classList.remove('mode-' + this.mode);
        this.mode = mode;
        this.svg.classList.add('mode-' + mode);
        var b = this.b, cx = b.x0 + b.x1;
        this.monde.setAttribute('transform', mode === 'dessous' ? 'translate(' + cx + ' 0) scale(-1 1)' : '');
    };

    Carte.liste = function (data) {
        return data.fp.map(function (fp) {
            return { ref: nomComposant(fp), valeur: valeur(fp), role: role(fp) };
        });
    };

    window.Carte = Carte;
})();

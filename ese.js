/* =========================================================
   PAGE ESE — modèles 3D interactifs (three.js)
   1. Bras robotisé piloté par Raspberry Pi
   2. Carte audio STM32 (traitement numérique du signal)
   ========================================================= */
(function () {
    'use strict';
    if (typeof THREE === 'undefined') {
        document.querySelectorAll('.scene-3d').forEach(function (el) {
            el.innerHTML = '<p class="scene-erreur">Le modèle 3D n\'a pas pu se charger. Vérifiez votre connexion puis rechargez la page.</p>';
        });
        return;
    }

    var reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var ENCRE = 0x0e1e3a, COBALT = 0x2152e0, SIGNAL = 0x22c3e6;

    /* ---------- outils communs ---------- */
    function creerScene(conteneur, camPos, cible) {
        var largeur = conteneur.clientWidth, hauteur = conteneur.clientHeight;
        var rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        rendu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        rendu.setSize(largeur, hauteur);
        rendu.shadowMap.enabled = true;
        rendu.shadowMap.type = THREE.PCFSoftShadowMap;
        rendu.outputEncoding = THREE.sRGBEncoding;
        conteneur.appendChild(rendu.domElement);

        var scene = new THREE.Scene();
        var camera = new THREE.PerspectiveCamera(38, largeur / hauteur, 0.1, 100);
        camera.position.set(camPos[0], camPos[1], camPos[2]);

        scene.add(new THREE.HemisphereLight(0xffffff, 0x5d6b82, 0.85));
        var soleil = new THREE.DirectionalLight(0xffffff, 0.9);
        soleil.position.set(4, 8, 5);
        soleil.castShadow = true;
        soleil.shadow.mapSize.set(1024, 1024);
        soleil.shadow.camera.left = -5; soleil.shadow.camera.right = 5;
        soleil.shadow.camera.top = 5; soleil.shadow.camera.bottom = -5;
        scene.add(soleil);

        var sol = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.18 }));
        sol.rotation.x = -Math.PI / 2;
        sol.receiveShadow = true;
        scene.add(sol);

        var controles = null;
        if (THREE.OrbitControls) {
            controles = new THREE.OrbitControls(camera, rendu.domElement);
            controles.target.set(cible[0], cible[1], cible[2]);
            controles.enableDamping = true;
            controles.enablePan = false;
            controles.minDistance = 3;
            controles.maxDistance = 12;
            controles.maxPolarAngle = Math.PI / 2 - 0.05;
            controles.update();
        } else {
            camera.lookAt(cible[0], cible[1], cible[2]);
        }

        function redimensionner() {
            var l = conteneur.clientWidth, h = conteneur.clientHeight;
            if (!l || !h) return;
            camera.aspect = l / h;
            camera.updateProjectionMatrix();
            rendu.setSize(l, h);
        }
        window.addEventListener('resize', redimensionner);

        return { scene: scene, camera: camera, rendu: rendu, controles: controles };
    }

    function boite(l, h, p, couleur, options) {
        var m = new THREE.Mesh(
            new THREE.BoxGeometry(l, h, p),
            new THREE.MeshStandardMaterial(Object.assign({ color: couleur, roughness: 0.5, metalness: 0.2 }, options || {}))
        );
        m.castShadow = true; m.receiveShadow = true;
        return m;
    }
    function cylindre(r, h, couleur, options) {
        var m = new THREE.Mesh(
            new THREE.CylinderGeometry(r, r, h, 40),
            new THREE.MeshStandardMaterial(Object.assign({ color: couleur, roughness: 0.45, metalness: 0.3 }, options || {}))
        );
        m.castShadow = true; m.receiveShadow = true;
        return m;
    }
    function rad(d) { return d * Math.PI / 180; }

    /* =========================================================
       1. BRAS ROBOTISÉ
       ========================================================= */
    var zoneBras = document.getElementById('scene-bras');
    if (zoneBras) {
        var b = creerScene(zoneBras, [5.2, 4.2, 6.2], [0, 1.6, 0]);
        var ALU = 0xc9ced6, NOIR = 0x1d2433, SERVO = 0x2152e0;

        // Socle et plateau tournant
        var socle = cylindre(1.25, 0.35, 0x3a4357, { metalness: 0.4 });
        socle.position.y = 0.175;
        b.scene.add(socle);
        var carte = boite(0.9, 0.08, 0.6, 0x1f6f43, { roughness: 0.7 }); // carte de commande posée sur le socle
        carte.position.set(-0.55, 0.4, 0.55); carte.rotation.y = 0.5;
        b.scene.add(carte);

        var base = new THREE.Group();          // rotation autour de l'axe vertical
        base.position.y = 0.35;
        b.scene.add(base);
        var plateau = cylindre(0.95, 0.12, ALU, { metalness: 0.7, roughness: 0.3 });
        plateau.position.y = 0.06;
        base.add(plateau);
        var servoBase = boite(0.55, 0.5, 0.35, SERVO);
        servoBase.position.set(0, 0.37, 0);
        base.add(servoBase);

        // Épaule
        var epaule = new THREE.Group();
        epaule.position.y = 0.75;
        base.add(epaule);
        var axeEpaule = cylindre(0.16, 0.75, NOIR); axeEpaule.rotation.z = Math.PI / 2;
        epaule.add(axeEpaule);
        [-0.28, 0.28].forEach(function (x) {
            var flanc = boite(0.06, 1.8, 0.32, ALU, { metalness: 0.75, roughness: 0.28 });
            flanc.position.set(x, 0.9, 0);
            epaule.add(flanc);
        });

        // Coude
        var coude = new THREE.Group();
        coude.position.y = 1.8;
        epaule.add(coude);
        var servoCoude = boite(0.62, 0.36, 0.4, SERVO);
        coude.add(servoCoude);
        var avantBras = boite(0.28, 1.45, 0.24, ALU, { metalness: 0.75, roughness: 0.28 });
        avantBras.position.y = 0.72;
        coude.add(avantBras);

        // Poignet et pince
        var poignet = new THREE.Group();
        poignet.position.y = 1.45;
        coude.add(poignet);
        var servoPince = boite(0.42, 0.3, 0.34, SERVO);
        poignet.add(servoPince);
        var doigts = [];
        [-1, 1].forEach(function (cote) {
            var pivot = new THREE.Group();
            pivot.position.set(0.1 * cote, 0.15, 0);
            poignet.add(pivot);
            var doigt = boite(0.07, 0.5, 0.2, ALU, { metalness: 0.8, roughness: 0.25 });
            doigt.position.y = 0.25;
            pivot.add(doigt);
            var bout = boite(0.07, 0.14, 0.2, NOIR);
            bout.position.set(-0.04 * cote, 0.5, 0);
            pivot.add(bout);
            doigts.push({ pivot: pivot, cote: cote });
        });

        // Lien avec les curseurs
        var etat = { base: 0, epaule: 20, coude: 45, pince: 40 };
        var curseurs = {};
        ['base', 'epaule', 'coude', 'pince'].forEach(function (nom) {
            var c = document.getElementById('bras-' + nom);
            var v = document.getElementById('bras-' + nom + '-valeur');
            if (!c) return;
            curseurs[nom] = { input: c, sortie: v };
            c.value = etat[nom];
            c.addEventListener('input', function () { arreterDemo(); etat[nom] = +c.value; majSorties(); });
        });
        function majSorties() {
            Object.keys(curseurs).forEach(function (nom) {
                curseurs[nom].input.value = etat[nom];
                if (curseurs[nom].sortie) curseurs[nom].sortie.textContent = Math.round(etat[nom]) + (nom === 'pince' ? ' %' : '°');
            });
        }
        function appliquer() {
            base.rotation.y = rad(etat.base);
            epaule.rotation.x = -rad(etat.epaule);
            coude.rotation.x = -rad(etat.coude);
            doigts.forEach(function (d) { d.pivot.rotation.z = -d.cote * rad(5 + etat.pince * 0.3); });
        }
        majSorties();

        // Démo : prendre un objet et le déposer
        var sequence = [
            { base: 0, epaule: 20, coude: 45, pince: 40 },
            { base: -55, epaule: 20, coude: 45, pince: 100 },
            { base: -55, epaule: 50, coude: 85, pince: 100 },
            { base: -55, epaule: 50, coude: 85, pince: 0 },
            { base: -55, epaule: 15, coude: 40, pince: 0 },
            { base: 60, epaule: 15, coude: 40, pince: 0 },
            { base: 60, epaule: 48, coude: 80, pince: 0 },
            { base: 60, epaule: 48, coude: 80, pince: 100 },
            { base: 0, epaule: 20, coude: 45, pince: 40 }
        ];
        var demo = null;
        var boutonDemo = document.getElementById('bras-demo');
        function arreterDemo() {
            demo = null;
            if (boutonDemo) boutonDemo.textContent = 'Lancer la démo';
        }
        if (boutonDemo) boutonDemo.addEventListener('click', function () {
            if (demo) { arreterDemo(); return; }
            demo = { etape: 0, t: 0, depart: Object.assign({}, etat) };
            boutonDemo.textContent = 'Arrêter la démo';
        });
        var boutonReset = document.getElementById('bras-reset');
        if (boutonReset) boutonReset.addEventListener('click', function () {
            arreterDemo();
            etat = Object.assign({}, sequence[0]);
            majSorties();
        });

        var horloge = new THREE.Clock();
        function animerBras() {
            var dt = Math.min(horloge.getDelta(), 0.05);
            if (demo) {
                demo.t += dt / (reduit ? 0.2 : 1.1);
                var cible = sequence[(demo.etape + 1) % sequence.length];
                var k = Math.min(demo.t, 1), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
                Object.keys(etat).forEach(function (n) { etat[n] = demo.depart[n] + (cible[n] - demo.depart[n]) * e; });
                if (demo.t >= 1) {
                    demo.etape = (demo.etape + 1) % sequence.length;
                    demo.t = 0;
                    demo.depart = Object.assign({}, etat);
                    if (demo.etape === sequence.length - 1) arreterDemo();
                }
                majSorties();
            }
            appliquer();
            if (b.controles) b.controles.update();
            b.rendu.render(b.scene, b.camera);
            requestAnimationFrame(animerBras);
        }
        animerBras();
    }

    /* =========================================================
       2. CARTE AUDIO STM32
       ========================================================= */
    var zoneCarte = document.getElementById('scene-carte');
    if (zoneCarte) {
        var c = creerScene(zoneCarte, [0, 6.2, 5.6], [0, 0, 0.2]);

        // Circuit imprimé
        var pcb = boite(5.2, 0.12, 3.6, 0x14532d, { roughness: 0.65, metalness: 0.05 });
        pcb.position.y = 0.4;
        c.scene.add(pcb);
        var dessus = 0.46;

        // Pistes de cuivre décoratives
        var matPiste = new THREE.MeshStandardMaterial({ color: 0xc8a24a, metalness: 0.8, roughness: 0.35 });
        [[-1.6, -0.2, 1.4, 0], [-0.3, 0.9, 0, 1.2], [0.6, -0.9, 1.6, 0], [1.4, 0.4, 0, 1.0], [-1.2, 1.2, 1.0, 0]].forEach(function (p) {
            var piste = new THREE.Mesh(new THREE.BoxGeometry(p[2] || 0.04, 0.005, p[3] || 0.04), matPiste);
            piste.position.set(p[0], dessus + 0.003, p[1]);
            c.scene.add(piste);
        });

        // Microcontrôleur STM32F413
        var puce = boite(0.95, 0.1, 0.95, 0x1b1f27, { roughness: 0.6 });
        puce.position.set(-0.4, dessus + 0.05, -0.1);
        c.scene.add(puce);
        for (var i = 0; i < 12; i++) {
            [[-0.5, 1], [0.5, 1], [-0.5, 0], [0.5, 0]].forEach(function (cote) {
                var broche = boite(0.04, 0.02, 0.1, 0xb8bec8, { metalness: 0.9, roughness: 0.2 });
                var d = -0.42 + i * 0.077;
                if (cote[1]) broche.position.set(-0.4 + d, dessus + 0.01, -0.1 + cote[0] * 1.06);
                else { broche.rotation.y = Math.PI / 2; broche.position.set(-0.4 + cote[0] * 1.06, dessus + 0.01, -0.1 + d); }
                c.scene.add(broche);
            });
        }

        // Prise jack
        var jack = boite(0.5, 0.42, 0.55, 0x111111);
        jack.position.set(-2.3, dessus + 0.21, 1.1);
        c.scene.add(jack);
        var trouJack = cylindre(0.1, 0.1, 0x555555); trouJack.rotation.z = Math.PI / 2;
        trouJack.position.set(-2.57, dessus + 0.23, 1.1);
        c.scene.add(trouJack);

        // Potentiomètre
        var pot = cylindre(0.22, 0.25, 0x2a3140); pot.position.set(1.9, dessus + 0.12, -1.2);
        c.scene.add(pot);
        var bouton = cylindre(0.12, 0.35, 0xdddddd); bouton.position.set(1.9, dessus + 0.4, -1.2);
        c.scene.add(bouton);

        // Écran OLED (texture dessinée en direct)
        var toile = document.createElement('canvas');
        toile.width = 256; toile.height = 128;
        var ctx = toile.getContext('2d');
        var textureEcran = new THREE.CanvasTexture(toile);
        textureEcran.encoding = THREE.sRGBEncoding;
        var cadre = boite(1.7, 0.12, 0.95, 0x0b0d12);
        cadre.position.set(1.15, dessus + 0.06, 0.05);
        c.scene.add(cadre);
        var ecran = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), new THREE.MeshBasicMaterial({ map: textureEcran }));
        ecran.rotation.x = -Math.PI / 2;
        ecran.position.set(1.15, dessus + 0.125, 0.05);
        c.scene.add(ecran);

        // Boutons poussoirs (en croix, comme sur la carte)
        var positions = { haut: [-1.85, -0.75], gauche: [-2.3, -0.3], droite: [-1.4, -0.3], bas: [-1.85, 0.15] };
        var boutons3d = {};
        Object.keys(positions).forEach(function (nom) {
            var p = positions[nom];
            var socleBp = boite(0.36, 0.12, 0.36, 0x2b2f38);
            socleBp.position.set(p[0], dessus + 0.06, p[1]);
            c.scene.add(socleBp);
            var tete = cylindre(0.11, 0.1, COBALT, { roughness: 0.4, metalness: 0.1 });
            tete.position.set(p[0], dessus + 0.17, p[1]);
            tete.userData.bouton = nom;
            c.scene.add(tete);
            boutons3d[nom] = tete;
        });

        // LED d'activité
        var led = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 16), new THREE.MeshStandardMaterial({ color: 0x18402a, emissive: 0x000000 }));
        led.position.set(0.3, dessus + 0.06, 1.3);
        c.scene.add(led);

        /* ----- logique de la carte ----- */
        var FONCTIONS = ['Aucune fonction', 'Notes : signal carré', 'Notes : dents de scie', 'Écho', 'Filtre passe-bas'];
        var ENTREES = ['Aucune entrée', 'Prise jack', 'GBF', 'Micro', 'Bluetooth'];
        var NOTES = [['Do', 261.63], ['Ré', 293.66], ['Mi', 329.63], ['Fa', 349.23], ['Sol', 392.0], ['La', 440.0], ['Si', 493.88], ['Do', 523.25]];
        var etatCarte = { fonction: 1, entree: 1, note: -1, timer: 0, message: 'Prête' };
        var audio = null;

        function dessinerEcran() {
            ctx.fillStyle = '#05070b';
            ctx.fillRect(0, 0, 256, 128);
            ctx.fillStyle = '#7fe3ff';
            ctx.font = 'bold 20px monospace';
            ctx.fillText('STM32 AUDIO', 12, 28);
            ctx.font = '16px monospace';
            ctx.fillStyle = '#d7f6ff';
            ctx.fillText(FONCTIONS[etatCarte.fonction].replace(/[éÉ]/g, 'e').replace('è', 'e'), 12, 56);
            ctx.fillText('Entree : ' + ENTREES[etatCarte.entree].replace('é', 'e'), 12, 80);
            ctx.fillStyle = '#7fe3ff';
            ctx.fillText(etatCarte.message.replace(/[éÉ]/g, 'e'), 12, 108);
            textureEcran.needsUpdate = true;
        }

        function lumiere(on) { led.material.emissive.setHex(on ? 0x3ddc84 : 0x000000); }

        function contexteAudio() {
            if (!audio) {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return null;
                audio = new AC();
            }
            if (audio.state === 'suspended') audio.resume();
            return audio;
        }

        function jouerNote(freq) {
            var a = contexteAudio();
            if (!a) { etatCarte.message = 'Son indisponible'; return; }
            var t = a.currentTime;
            var osc = a.createOscillator();
            var enveloppe = a.createGain();
            osc.type = etatCarte.fonction === 1 ? 'square' : 'sawtooth';
            osc.frequency.value = freq;
            enveloppe.gain.setValueAtTime(0.0001, t);
            enveloppe.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
            enveloppe.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
            osc.connect(enveloppe);
            var sortie = a.createGain();
            sortie.gain.value = 0.9;
            sortie.connect(a.destination);

            if (etatCarte.fonction === 3) {             // écho : ligne à retard rebouclée
                var retard = a.createDelay(1.0);
                retard.delayTime.value = 0.28;
                var retour = a.createGain();
                retour.gain.value = 0.45;
                enveloppe.connect(sortie);
                enveloppe.connect(retard);
                retard.connect(retour); retour.connect(retard);
                retard.connect(sortie);
                setTimeout(function () { try { retour.disconnect(); retard.disconnect(); } catch (e) {} }, 3000);
            } else if (etatCarte.fonction === 4) {      // filtre passe-bas du 2e ordre
                var filtre = a.createBiquadFilter();
                filtre.type = 'lowpass';
                filtre.frequency.value = 700;
                filtre.Q.value = 0.707;
                osc.type = 'sawtooth';
                enveloppe.connect(filtre); filtre.connect(sortie);
            } else {
                enveloppe.connect(sortie);
            }
            osc.start(t);
            osc.stop(t + 0.5);
            lumiere(true);
            setTimeout(function () { lumiere(false); }, 220);
        }

        function appuyer(nom) {
            var tete = boutons3d[nom];
            if (tete) { tete.position.y -= 0.05; setTimeout(function () { tete.position.y += 0.05; }, 140); }
            if (nom === 'gauche') {
                etatCarte.fonction = (etatCarte.fonction + 1) % FONCTIONS.length;
                etatCarte.note = -1;
                etatCarte.message = 'Fonction choisie';
            } else if (nom === 'haut') {
                etatCarte.entree = (etatCarte.entree + 1) % ENTREES.length;
                etatCarte.message = 'Entree choisie';
            } else if (nom === 'droite') {
                etatCarte.timer = (etatCarte.timer + 1) % 4;
                etatCarte.message = etatCarte.timer ? 'Timer ' + (5 - etatCarte.timer) + ' actif' : 'Timers coupes';
            } else if (nom === 'bas') {
                if (etatCarte.fonction === 0) {
                    etatCarte.message = 'Choisir une fonction';
                } else {
                    etatCarte.note = (etatCarte.note + 1) % NOTES.length;
                    var n = NOTES[etatCarte.note];
                    etatCarte.message = 'Note : ' + n[0] + ' ' + Math.round(n[1]) + ' Hz';
                    jouerNote(n[1]);
                }
            }
            dessinerEcran();
            var etiquette = document.getElementById('carte-etat');
            if (etiquette) etiquette.textContent = FONCTIONS[etatCarte.fonction] + ' · ' + etatCarte.message.replace('Entree', 'Entrée').replace('coupes', 'coupés');
        }

        document.querySelectorAll('[data-bp]').forEach(function (btn) {
            btn.addEventListener('click', function () { appuyer(btn.getAttribute('data-bp')); });
        });

        // Clic directement sur les boutons du modèle 3D
        var rayon = new THREE.Raycaster(), souris = new THREE.Vector2();
        var departClic = null;
        c.rendu.domElement.addEventListener('pointerdown', function (e) { departClic = [e.clientX, e.clientY]; });
        c.rendu.domElement.addEventListener('pointerup', function (e) {
            if (!departClic || Math.abs(e.clientX - departClic[0]) + Math.abs(e.clientY - departClic[1]) > 6) return;
            var r = c.rendu.domElement.getBoundingClientRect();
            souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            rayon.setFromCamera(souris, c.camera);
            var touche = rayon.intersectObjects(Object.keys(boutons3d).map(function (k) { return boutons3d[k]; }));
            if (touche.length) appuyer(touche[0].object.userData.bouton);
        });
        c.rendu.domElement.addEventListener('pointermove', function (e) {
            var r = c.rendu.domElement.getBoundingClientRect();
            souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            rayon.setFromCamera(souris, c.camera);
            var survol = rayon.intersectObjects(Object.keys(boutons3d).map(function (k) { return boutons3d[k]; })).length > 0;
            c.rendu.domElement.style.cursor = survol ? 'pointer' : 'grab';
        });

        dessinerEcran();
        function animerCarte() {
            if (c.controles) c.controles.update();
            c.rendu.render(c.scene, c.camera);
            requestAnimationFrame(animerCarte);
        }
        animerCarte();
    }
})();

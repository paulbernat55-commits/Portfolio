/* =========================================================
   PAGE ESE — modèles 3D interactifs (three.js r147)
   1. Bras robotisé : téléphone → Wi-Fi/TCP → Raspberry Pi → servos
   2. Carte audio STM32 (projet TNS) : entrées, ADC, traitement,
      DAC, filtres de sortie, potentiomètres, écran OLED, son réel
   ========================================================= */
(function () {
    'use strict';
    if (typeof THREE === 'undefined') {
        document.querySelectorAll('.scene-3d').forEach(function (el) {
            el.innerHTML = '<p class="scene-erreur">Le modèle 3D n\'a pas pu se charger. Vérifiez votre connexion puis rechargez la page.</p>';
        });
        return;
    }

    // Couleurs hexadécimales interprétées en sRGB (sinon elles sortent délavées)
    if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;

    var reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var SIGNAL = 0x22c3e6, COBALT = 0x2152e0;

    /* =========================================================
       OUTILS COMMUNS
       ========================================================= */
    function creerScene(conteneur, camPos, cible, opts) {
        opts = opts || {};
        var rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        rendu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        rendu.setSize(conteneur.clientWidth, conteneur.clientHeight);
        rendu.shadowMap.enabled = true;
        rendu.shadowMap.type = THREE.PCFSoftShadowMap;
        rendu.outputEncoding = THREE.sRGBEncoding;
        rendu.toneMapping = THREE.ACESFilmicToneMapping;
        rendu.toneMappingExposure = 1.05;
        conteneur.appendChild(rendu.domElement);

        var scene = new THREE.Scene();
        var camera = new THREE.PerspectiveCamera(opts.fov || 36, conteneur.clientWidth / conteneur.clientHeight, 0.1, 100);
        camera.position.set(camPos[0], camPos[1], camPos[2]);

        scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7891, 0.75));
        var soleil = new THREE.DirectionalLight(0xffffff, 1.1);
        soleil.position.set(4, 9, 6);
        soleil.castShadow = true;
        soleil.shadow.mapSize.set(2048, 2048);
        soleil.shadow.bias = -0.0005;
        var sc = soleil.shadow.camera; sc.left = -6; sc.right = 6; sc.top = 6; sc.bottom = -6;
        scene.add(soleil);
        var contre = new THREE.DirectionalLight(0xbcd4ff, 0.35);
        contre.position.set(-5, 4, -6);
        scene.add(contre);

        var sol = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.16 }));
        sol.rotation.x = -Math.PI / 2;
        sol.receiveShadow = true;
        scene.add(sol);

        var controles = null;
        if (THREE.OrbitControls) {
            controles = new THREE.OrbitControls(camera, rendu.domElement);
            controles.target.set(cible[0], cible[1], cible[2]);
            controles.enableDamping = true;
            controles.enablePan = false;
            controles.minDistance = opts.min || 3;
            controles.maxDistance = opts.max || 14;
            controles.maxPolarAngle = Math.PI / 2 - 0.04;
            controles.update();
        } else {
            camera.lookAt(cible[0], cible[1], cible[2]);
        }

        window.addEventListener('resize', function () {
            var l = conteneur.clientWidth, h = conteneur.clientHeight;
            if (!l || !h) return;
            camera.aspect = l / h;
            camera.updateProjectionMatrix();
            rendu.setSize(l, h);
        });

        // On ne calcule l'image que lorsque la scène est visible à l'écran
        var visible = true;
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }, { rootMargin: '120px' }).observe(conteneur);
        }
        return { scene: scene, camera: camera, rendu: rendu, controles: controles, estVisible: function () { return visible; } };
    }

    function mat(couleur, o) {
        return new THREE.MeshStandardMaterial(Object.assign({ color: couleur, roughness: 0.5, metalness: 0.15 }, o || {}));
    }
    function ombre(m) { m.castShadow = true; m.receiveShadow = true; return m; }
    function boite(l, h, p, couleur, o) { return ombre(new THREE.Mesh(new THREE.BoxGeometry(l, h, p), mat(couleur, o))); }
    function cylindre(r, h, couleur, o, seg) { return ombre(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 40), mat(couleur, o))); }
    function rad(d) { return d * Math.PI / 180; }
    function lisse(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }

    function texteTexture(dessin, l, h) {
        var toile = document.createElement('canvas');
        toile.width = l; toile.height = h;
        var tex = new THREE.CanvasTexture(toile);
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = 4;
        return { toile: toile, ctx: toile.getContext('2d'), tex: tex, dessiner: function () { dessin(this.ctx, l, h); tex.needsUpdate = true; } };
    }

    // Bulle d'information au survol des composants
    function infobulles(scn, conteneur, objets) {
        var bulle = document.createElement('div');
        bulle.className = 'bulle-3d';
        bulle.hidden = true;
        conteneur.appendChild(bulle);
        var rayon = new THREE.Raycaster(), souris = new THREE.Vector2();
        scn.rendu.domElement.addEventListener('pointermove', function (e) {
            if (e.pointerType === 'touch') return;
            var r = scn.rendu.domElement.getBoundingClientRect();
            souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            rayon.setFromCamera(souris, scn.camera);
            var t = rayon.intersectObjects(objets, true);
            var info = null, cliquable = false;
            for (var i = 0; i < t.length && !info; i++) {
                var o = t[i].object;
                while (o && !o.userData.info) o = o.parent;
                if (o) { info = o.userData.info; cliquable = !!o.userData.bouton; }
            }
            if (info) {
                bulle.innerHTML = '<strong>' + info[0] + '</strong>' + info[1];
                bulle.hidden = false;
                var x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
                if (x + 240 > r.width) x = e.clientX - r.left - 250;
                bulle.style.left = x + 'px';
                bulle.style.top = y + 'px';
            } else bulle.hidden = true;
            scn.rendu.domElement.style.cursor = cliquable ? 'pointer' : 'grab';
        });
        scn.rendu.domElement.addEventListener('pointerleave', function () { bulle.hidden = true; });
    }

    function etiqueter(objet, titre, texte) { objet.userData.info = [titre, texte]; return objet; }

    /* =========================================================
       1. BRAS ROBOTISÉ PILOTÉ PAR RASPBERRY PI
       ========================================================= */
    var zoneBras = document.getElementById('scene-bras');
    if (zoneBras) (function () {
        var s = creerScene(zoneBras, [6.4, 5.0, 7.4], [0.6, 1.5, 0.2], { max: 16 });
        var ALU = 0xd0d5dc, SERVO = 0x1677b8, GRIS = 0x5b6475, NOIR = 0x1a1f2b;
        var matAlu = { metalness: 0.85, roughness: 0.3 };
        var aInfo = [];

        // Plan de travail (bureau)
        var bureau = ombre(new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 7), mat(0xd59a5c, { roughness: 0.75 })));
        bureau.position.set(0.6, -0.1, 0.4);
        bureau.receiveShadow = true;
        s.scene.add(bureau);

        // ----- Bras -----
        var groupeBras = new THREE.Group();
        s.scene.add(groupeBras);
        var socle = cylindre(1.15, 0.28, GRIS, { metalness: 0.5, roughness: 0.45 });
        socle.position.y = 0.14;
        groupeBras.add(etiqueter(socle, 'Socle du bras', 'Base fixe sur laquelle tourne tout le bras.'));
        var boitier = boite(1.05, 0.5, 0.75, NOIR, { roughness: 0.6 });
        boitier.position.set(-0.25, 0.53, -0.55);
        groupeBras.add(etiqueter(boitier, 'Boîtier d\'alimentation', 'Alimente les servomoteurs et regroupe le câblage.'));

        function servo(nom, role) {
            var g = new THREE.Group();
            var corps = boite(0.42, 0.78, 0.82, SERVO, { roughness: 0.4 });
            g.add(corps);
            var etiquette = boite(0.43, 0.3, 0.5, 0xffffff, { roughness: 0.6 });
            etiquette.scale.set(1.01, 1, 1);
            etiquette.position.y = 0.05;
            g.add(etiquette);
            var palonnier = cylindre(0.17, 0.06, 0xf2f4f7, matAlu);
            palonnier.rotation.z = Math.PI / 2;
            palonnier.position.x = 0.24;
            g.add(palonnier);
            return etiqueter(g, nom, role);
        }
        function etrier(longueur) {
            var g = new THREE.Group();
            [-0.3, 0.3].forEach(function (x) {
                var p = boite(0.05, longueur, 0.42, ALU, matAlu);
                p.position.set(x, longueur / 2, 0);
                g.add(p);
            });
            var traverse = boite(0.65, 0.05, 0.42, ALU, matAlu);
            traverse.position.y = longueur;
            g.add(traverse);
            return g;
        }

        var base = new THREE.Group();          // servo 1 : rotation de la base
        base.position.y = 0.28;
        groupeBras.add(base);
        var plateau = cylindre(0.75, 0.08, ALU, matAlu);
        plateau.position.y = 0.04;
        base.add(etiqueter(plateau, 'Servo 1 : base', 'Fait tourner tout le bras de gauche à droite.'));
        var s1 = servo('Servo 1 : base', 'Fait tourner tout le bras de gauche à droite.');
        s1.rotation.z = Math.PI / 2; s1.position.set(0.15, 0.32, 0.1);
        base.add(s1);

        var epaule = new THREE.Group();        // servo 2 : épaule
        epaule.position.set(0, 0.85, 0);
        base.add(epaule);
        var s2 = servo('Servo 2 : épaule', 'Lève ou abaisse le bras entier.');
        epaule.add(s2);
        var bras1 = etrier(1.9);
        epaule.add(etiqueter(bras1, 'Segment du bras', 'Équerres en aluminium reliant l\'épaule au coude.'));

        var coude = new THREE.Group();         // servo 3 : coude
        coude.position.y = 1.9;
        epaule.add(coude);
        var s3 = servo('Servo 3 : coude', 'Plie l\'avant-bras.');
        coude.add(s3);
        var bras2 = etrier(1.5);
        coude.add(etiqueter(bras2, 'Avant-bras', 'Deuxième segment, porte la pince.'));

        var poignet = new THREE.Group();
        poignet.position.y = 1.55;
        coude.add(poignet);
        var s4 = servo('Servo 4 : pince', 'Ouvre et ferme la pince.');
        s4.scale.set(0.8, 0.8, 0.8);
        poignet.add(s4);
        var doigts = [];
        [-1, 1].forEach(function (cote) {
            var pivot = new THREE.Group();
            pivot.position.set(0.12 * cote, 0.35, 0);
            poignet.add(pivot);
            var doigt = boite(0.06, 0.55, 0.32, ALU, matAlu);
            doigt.position.y = 0.27;
            pivot.add(doigt);
            var patin = boite(0.05, 0.18, 0.3, 0x2c3343, { roughness: 0.9 });
            patin.position.set(-0.05 * cote, 0.5, 0);
            pivot.add(patin);
            doigts.push({ pivot: pivot, cote: cote });
        });
        etiqueter(poignet, 'Servo 4 : pince', 'Ouvre et ferme la pince.');

        // Objet à saisir pendant la démo
        var cube = boite(0.34, 0.34, 0.34, 0xe0533d, { roughness: 0.55 });
        var posCubeA = new THREE.Vector3(), posCubeB = new THREE.Vector3();
        s.scene.add(etiqueter(cube, 'Objet de test', 'La démo le saisit d\'un côté et le dépose de l\'autre.'));

        // ----- Raspberry Pi -----
        var pi = new THREE.Group();
        pi.position.set(2.9, 0, -1.4);
        pi.rotation.y = -0.35;
        s.scene.add(pi);
        var carteVerte = boite(1.7, 0.06, 1.12, 0x1f7a3f, { roughness: 0.7 });
        carteVerte.position.y = 0.14;
        pi.add(carteVerte);
        [[-0.68, -0.45], [0.68, -0.45], [-0.68, 0.45], [0.68, 0.45]].forEach(function (p) {
            var pied = cylindre(0.04, 0.12, 0x999999); pied.position.set(p[0], 0.06, p[1]); pi.add(pied);
        });
        var soc = boite(0.32, 0.05, 0.32, 0xb7bcc5, matAlu); soc.position.set(-0.15, 0.2, 0); pi.add(soc);
        var gpio = boite(1.2, 0.18, 0.1, 0x111111); gpio.position.set(-0.05, 0.26, -0.47); pi.add(gpio);
        var usb = boite(0.34, 0.3, 0.28, 0xc0c4cc, matAlu); usb.position.set(0.72, 0.31, 0.25); pi.add(usb);
        var usb2 = usb.clone(); usb2.position.z = -0.12; pi.add(usb2);
        var eth = boite(0.32, 0.26, 0.3, 0xc0c4cc, matAlu); eth.position.set(0.72, 0.3, -0.35); pi.add(eth);
        etiqueter(pi, 'Raspberry Pi', 'Fait tourner le serveur en C : il attend la connexion du téléphone sur le port TCP 17001 puis commande les servos avec pigpio.');

        // Nappe Raspberry Pi → bras
        var cheminCable = new THREE.CatmullRomCurve3([
            new THREE.Vector3(2.72, 0.32, -1.78), new THREE.Vector3(2.0, 0.08, -1.7),
            new THREE.Vector3(0.9, 0.06, -1.2), new THREE.Vector3(0.25, 0.45, -0.85)
        ]);
        var cable = ombre(new THREE.Mesh(new THREE.TubeGeometry(cheminCable, 40, 0.04, 8), mat(0x2b2f3a, { roughness: 0.8 })));
        s.scene.add(etiqueter(cable, 'Câbles de commande', 'Transportent les signaux PWM du Raspberry Pi vers chaque servo.'));

        // ----- Téléphone (écran dessiné en direct) -----
        var tel = new THREE.Group();
        tel.position.set(3.3, 0.04, 1.6);
        tel.rotation.set(0, -0.6, 0);
        s.scene.add(tel);
        var coque = ombre(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 1.9), mat(0x23262e, { roughness: 0.35, metalness: 0.4 })));
        coque.position.y = 0.04;
        tel.add(coque);
        var ecranTel = texteTexture(function (c, l, h) {
            c.fillStyle = '#f6f8fc'; c.fillRect(0, 0, l, h);
            c.fillStyle = '#0e1e3a'; c.font = 'bold 26px sans-serif';
            c.fillText('Bras robot', 24, 52);
            c.font = '20px sans-serif'; c.fillStyle = '#5d6b82';
            c.fillText('Connecté au Raspberry Pi', 24, 84);
            var noms = ['Base', 'Épaule', 'Coude', 'Pince'], cles = ['base', 'epaule', 'coude', 'pince'];
            var plages = { base: [-90, 90], epaule: [-10, 70], coude: [0, 110], pince: [0, 100] };
            cles.forEach(function (k, i) {
                var y = 150 + i * 92;
                c.fillStyle = '#0e1e3a'; c.font = 'bold 22px sans-serif';
                c.fillText(noms[i], 24, y);
                c.textAlign = 'right'; c.fillStyle = '#2152e0';
                c.fillText(Math.round(etat[k]) + (k === 'pince' ? ' %' : '°'), l - 24, y);
                c.textAlign = 'left';
                var v = (etat[k] - plages[k][0]) / (plages[k][1] - plages[k][0]);
                c.fillStyle = '#dbe5f8'; c.fillRect(24, y + 18, l - 48, 12);
                c.fillStyle = '#2152e0'; c.fillRect(24, y + 18, (l - 48) * v, 12);
                c.beginPath(); c.arc(24 + (l - 48) * v, y + 24, 14, 0, Math.PI * 2); c.fill();
            });
        }, 256, 512);
        var ecran = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.72), new THREE.MeshBasicMaterial({ map: ecranTel.tex, toneMapped: false }));
        ecran.rotation.x = -Math.PI / 2;
        ecran.position.y = 0.085;
        tel.add(ecran);
        etiqueter(tel, 'Téléphone', 'Interface à curseurs : chaque déplacement envoie un ordre au Raspberry Pi par le réseau.');

        // Paquets de données animés : téléphone → Pi (onde Wi-Fi) puis Pi → bras (câble)
        var cheminOnde = new THREE.QuadraticBezierCurve3(new THREE.Vector3(3.3, 0.2, 1.6), new THREE.Vector3(3.4, 1.9, 0.2), new THREE.Vector3(2.9, 0.35, -1.4));
        var paquets = [];
        var geoPaquet = new THREE.SphereGeometry(0.075, 16, 16);
        function envoyerPaquet() {
            if (paquets.length > 14) return;
            var m = new THREE.Mesh(geoPaquet, new THREE.MeshBasicMaterial({ color: SIGNAL, toneMapped: false }));
            s.scene.add(m);
            paquets.push({ m: m, t: 0 });
        }
        var dernierEnvoi = 0;

        // ----- État et commandes -----
        var etat = { base: 0, epaule: 20, coude: 45, pince: 40 };
        var plages = { base: [-90, 90], epaule: [-10, 70], coude: [0, 110], pince: [0, 100] };
        var dernierServo = 'base';
        var curseurs = {};
        ['base', 'epaule', 'coude', 'pince'].forEach(function (nom) {
            var c = document.getElementById('bras-' + nom), v = document.getElementById('bras-' + nom + '-valeur');
            if (!c) return;
            curseurs[nom] = { input: c, sortie: v };
            c.value = etat[nom];
            c.addEventListener('input', function () {
                arreterDemo(); etat[nom] = +c.value; dernierServo = nom; majInterface();
                var t = performance.now();
                if (t - dernierEnvoi > 90) { envoyerPaquet(); dernierEnvoi = t; }
            });
        });

        // Oscilloscope : signal PWM du dernier servo manipulé
        var scope = document.getElementById('bras-pwm');
        var scopeTxt = document.getElementById('bras-pwm-texte');
        function largeurImpulsion(nom) {
            var p = plages[nom], v = (etat[nom] - p[0]) / (p[1] - p[0]);
            return 1000 + v * 1000;          // 1,0 ms à 2,0 ms
        }
        function dessinerPWM() {
            if (!scope) return;
            var c = scope.getContext('2d'), l = scope.width, h = scope.height;
            c.fillStyle = '#0b1424'; c.fillRect(0, 0, l, h);
            c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
            for (var x = 0; x <= 10; x++) { c.beginPath(); c.moveTo(x * l / 10, 0); c.lineTo(x * l / 10, h); c.stroke(); }
            for (var y = 0; y <= 4; y++) { c.beginPath(); c.moveTo(0, y * h / 4); c.lineTo(l, y * h / 4); c.stroke(); }
            var us = largeurImpulsion(dernierServo);
            var periode = l / 2;                         // 2 périodes de 20 ms affichées
            var haut = h * 0.22, bas = h * 0.8;
            c.strokeStyle = '#22c3e6'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(0, bas);
            for (var k = 0; k < 2; k++) {
                var x0 = k * periode + 6, x1 = x0 + periode * us / 20000;
                c.lineTo(x0, bas); c.lineTo(x0, haut); c.lineTo(x1, haut); c.lineTo(x1, bas);
            }
            c.lineTo(l, bas); c.stroke();
            if (scopeTxt) {
                var noms = { base: 'servo 1 (base)', epaule: 'servo 2 (épaule)', coude: 'servo 3 (coude)', pince: 'servo 4 (pince)' };
                scopeTxt.textContent = 'Signal envoyé au ' + noms[dernierServo] + ' : impulsion de ' + (us / 1000).toFixed(2).replace('.', ',') + ' ms toutes les 20 ms';
            }
        }

        function majInterface() {
            Object.keys(curseurs).forEach(function (nom) {
                curseurs[nom].input.value = etat[nom];
                if (curseurs[nom].sortie) curseurs[nom].sortie.textContent = Math.round(etat[nom]) + (nom === 'pince' ? ' %' : '°');
            });
            ecranTel.dessiner();
            dessinerPWM();
        }

        // Démo : saisir le cube à gauche et le déposer à droite
        var sequence = [
            { base: 0, epaule: 20, coude: 45, pince: 40 },
            { base: -50, epaule: 20, coude: 45, pince: 100 },
            { base: -50, epaule: 56, coude: 86, pince: 100 },
            { base: -50, epaule: 56, coude: 86, pince: 0, prendre: true },
            { base: -50, epaule: 15, coude: 40, pince: 0 },
            { base: 55, epaule: 15, coude: 40, pince: 0 },
            { base: 55, epaule: 56, coude: 86, pince: 0 },
            { base: 55, epaule: 56, coude: 86, pince: 100, lacher: true },
            { base: 55, epaule: 15, coude: 40, pince: 100 },
            { base: 0, epaule: 20, coude: 45, pince: 40 }
        ];
        var demo = null, cubeTenu = false, cubeAGauche = true;
        var bDemo = document.getElementById('bras-demo');
        function arreterDemo() { demo = null; if (bDemo) bDemo.textContent = 'Lancer la démo'; }
        function placerCube() {
            // positions de saisie calculées depuis la cinématique du bras
            var sauve = Object.assign({}, etat);
            [[-50, posCubeA], [55, posCubeB]].forEach(function (p) {
                etat.base = p[0]; etat.epaule = 56; etat.coude = 86; appliquer();
                groupeBras.updateMatrixWorld(true);
                poignet.localToWorld(p[1].set(0, 0.62, 0));
                p[1].y = 0.17;
            });
            etat = sauve; appliquer();
            cube.position.copy(cubeAGauche ? posCubeA : posCubeB);
        }
        if (bDemo) bDemo.addEventListener('click', function () {
            if (demo) { arreterDemo(); return; }
            cubeTenu = false; cubeAGauche = true; s.scene.add(cube); cube.position.copy(posCubeA); cube.rotation.set(0, 0, 0);
            demo = { etape: 0, t: 0, depart: Object.assign({}, etat) };
            bDemo.textContent = 'Arrêter la démo';
        });
        var bReset = document.getElementById('bras-reset');
        if (bReset) bReset.addEventListener('click', function () {
            arreterDemo(); etat = Object.assign({}, sequence[0]); delete etat.prendre;
            cubeTenu = false; s.scene.add(cube); cubeAGauche = true; cube.position.copy(posCubeA); cube.rotation.set(0, 0, 0);
            majInterface();
        });

        function appliquer() {
            base.rotation.y = rad(etat.base);
            epaule.rotation.x = -rad(etat.epaule);
            coude.rotation.x = -rad(etat.coude);
            doigts.forEach(function (d) { d.pivot.rotation.z = -d.cote * rad(2 + etat.pince * 0.28); });
        }
        appliquer();
        placerCube();
        majInterface();
        aInfo.push(groupeBras, pi, tel, cable, cube);
        infobulles(s, zoneBras, aInfo);

        var horloge = new THREE.Clock();
        (function boucle() {
            requestAnimationFrame(boucle);
            var dt = Math.min(horloge.getDelta(), 0.05);
            if (!s.estVisible()) return;
            if (demo) {
                demo.t += dt / (reduit ? 0.25 : 1.05);
                var suivante = sequence[demo.etape + 1];
                var e = lisse(Math.min(demo.t, 1));
                ['base', 'epaule', 'coude', 'pince'].forEach(function (n) { etat[n] = demo.depart[n] + (suivante[n] - demo.depart[n]) * e; });
                if (Math.random() < 0.25) envoyerPaquet();
                if (demo.t >= 1) {
                    if (suivante.prendre) { cubeTenu = true; poignet.attach(cube); }
                    if (suivante.lacher) { cubeTenu = false; s.scene.attach(cube); cube.position.copy(posCubeB); cube.rotation.set(0, rad(55), 0); cubeAGauche = false; }
                    demo.etape++; demo.t = 0; demo.depart = Object.assign({}, etat);
                    if (demo.etape >= sequence.length - 1) arreterDemo();
                }
                majInterface();
            }
            appliquer();
            // paquets de données
            for (var i = paquets.length - 1; i >= 0; i--) {
                var p = paquets[i];
                p.t += dt * 1.6;
                if (p.t < 1) p.m.position.copy(cheminOnde.getPoint(p.t));
                else if (p.t < 2) p.m.position.copy(cheminCable.getPoint(p.t - 1));
                else { s.scene.remove(p.m); p.m.material.dispose(); paquets.splice(i, 1); }
            }
            if (s.controles) s.controles.update();
            s.rendu.render(s.scene, s.camera);
        })();
    })();

    /* =========================================================
       2. CARTE AUDIO STM32 — PROJET TNS
       ========================================================= */
    var zoneCarte = document.getElementById('scene-carte');
    if (zoneCarte) (function () {
        var s = creerScene(zoneCarte, [0.2, 7.2, 6.4], [0, 0.4, 0.25], { fov: 34, min: 4, max: 14 });
        var cInfo = [];
        var Y = 0.42;                    // dessus du circuit imprimé
        var ROUGE = 0xa8162a, NOIR = 0x15181f, METAL = 0xc5cad3;
        var matMetal = { metalness: 0.85, roughness: 0.3 };

        // Circuit imprimé rouge + plaque en plexiglas sérigraphiée
        var pcb = boite(6.4, 0.1, 4.4, ROUGE, { roughness: 0.85, metalness: 0 });
        pcb.position.y = Y - 0.05;
        s.scene.add(pcb);
        [[-3.0, -2.0], [3.0, -2.0], [-3.0, 2.0], [3.0, 2.0]].forEach(function (p) {
            var entretoise = cylindre(0.07, 0.95, 0x22252c); entretoise.position.set(p[0], Y + 0.2, p[1]); s.scene.add(entretoise);
            var pied = cylindre(0.12, 0.32, 0x22252c); pied.position.set(p[0], 0.16, p[1]); s.scene.add(pied);
        });

        // Sérigraphie de la plaque : synoptique imprimé (comme sur la vraie carte)
        var serigraphie = texteTexture(function (c, l, h) {
            c.clearRect(0, 0, l, h);
            c.strokeStyle = 'rgba(70,110,150,0.9)'; c.fillStyle = 'rgba(70,110,150,0.9)'; c.lineWidth = 5;
            function trait(pts) { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); c.stroke(); }
            var X = function (x) { return (x + 3.2) / 6.4 * l; }, Z = function (z) { return (z + 2.2) / 4.4 * h; };
            trait([[X(-2.55), Z(-1.55)], [X(-1.75), Z(-1.55)], [X(-1.75), Z(-0.3)]]);
            trait([[X(-2.55), Z(-0.65)], [X(-1.75), Z(-0.65)]]);
            trait([[X(-2.55), Z(0.25)], [X(-1.75), Z(0.25)], [X(-1.75), Z(-0.3)]]);
            trait([[X(-2.55), Z(1.1)], [X(-1.75), Z(1.1)], [X(-1.75), Z(0.25)]]);
            trait([[X(-1.75), Z(-0.3)], [X(-1.05), Z(-0.3)]]);
            trait([[X(-1.05), Z(-0.3)], [X(-0.55), Z(-0.6)]]);
            trait([[X(0.55), Z(-0.6)], [X(1.1), Z(-1.35)], [X(2.0), Z(-1.35)]]);
            trait([[X(2.0), Z(-1.35)], [X(2.6), Z(-1.55)]]);
            trait([[X(2.0), Z(-1.35)], [X(2.6), Z(-0.65)]]);
            trait([[X(2.0), Z(-1.35)], [X(2.0), Z(0.9)], [X(2.25), Z(1.15)]]);
            c.font = 'bold 34px sans-serif';
            c.fillText('GND', X(-1.5), Z(-1.85)); c.fillText('GND', X(1.7), Z(-1.85));
            c.fillText('20k  4k  Off', X(0.75), Z(-1.85));
            c.font = 'bold 30px sans-serif';
            c.fillText('PB12', X(-3.05), Z(1.5)); c.fillText('PB13', X(-3.05), Z(1.72));
            c.fillText('RESET', X(0.25), Z(2.08));
            c.font = 'bold 120px sans-serif'; c.fillStyle = 'rgba(70,110,150,0.75)';
            c.fillText('ST', X(-0.42), Z(0.65));
            c.strokeRect(X(0.6), Z(-0.25), X(2.0) - X(0.6), Z(0.75) - Z(-0.25));
        }, 1280, 880);
        serigraphie.dessiner();
        var plaque = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.05, 4.4), new THREE.MeshStandardMaterial({ color: 0xdfe9f5, transparent: true, opacity: 0.07, roughness: 0.1, metalness: 0.1, depthWrite: false }));
        plaque.position.y = Y + 0.68;
        s.scene.add(plaque);
        var calque = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.4), new THREE.MeshBasicMaterial({ map: serigraphie.tex, transparent: true, depthWrite: false }));
        calque.rotation.x = -Math.PI / 2;
        calque.position.y = Y + 0.71;
        s.scene.add(calque);

        // Petits composants CMS décoratifs
        var geoCms = new THREE.BoxGeometry(0.12, 0.05, 0.07), matCms = mat(0x222831, { roughness: 0.6 });
        var cms = new THREE.InstancedMesh(geoCms, matCms, 70), m4 = new THREE.Matrix4();
        for (var i = 0; i < 70; i++) {
            var x = -2.6 + Math.random() * 5.2, z = -1.9 + Math.random() * 3.8;
            if (Math.abs(x) < 0.8 && Math.abs(z + 0.6) < 0.8) { z += 1.6; }
            m4.makeRotationY(Math.random() < 0.5 ? 0 : Math.PI / 2);
            m4.setPosition(x, Y + 0.025, z);
            cms.setMatrixAt(i, m4);
        }
        cms.castShadow = true;
        s.scene.add(cms);

        function poser(objet, x, z, h) { objet.position.set(x, Y + (h || 0), z); s.scene.add(objet); cInfo.push(objet); return objet; }

        // ----- Entrées (bord gauche) -----
        var bt = new THREE.Group();
        var btCarte = boite(0.75, 0.06, 0.48, 0x1d4fa8); btCarte.position.y = 0.06; bt.add(btCarte);
        var btPuce = boite(0.32, 0.05, 0.3, 0xb9bec7, matMetal); btPuce.position.set(0.1, 0.11, 0); bt.add(btPuce);
        poser(etiqueter(bt, 'Entrée Bluetooth', 'Reçoit le son d\'un téléphone sans fil. Passe par un préampli réglable.'), -2.6, -1.55);
        var bnc = new THREE.Group();
        var bncCorps = cylindre(0.2, 0.36, METAL, matMetal); bncCorps.rotation.z = Math.PI / 2; bnc.add(bncCorps);
        var bncBague = cylindre(0.25, 0.08, METAL, matMetal); bncBague.rotation.z = Math.PI / 2; bncBague.position.x = 0.1; bnc.add(bncBague);
        var bncBase = boite(0.42, 0.36, 0.42, NOIR); bncBase.position.x = 0.32; bnc.add(bncBase);
        poser(etiqueter(bnc, 'Entrée BNC (GBF)', 'Pour un générateur basse fréquence, par exemple un sinus de 500 Hz pour les essais.'), -2.95, -0.65, 0.22);
        var jack = new THREE.Group();
        var jackCorps = boite(0.5, 0.38, 0.5, NOIR); jack.add(jackCorps);
        var jackTrou = cylindre(0.1, 0.06, 0x707070); jackTrou.rotation.z = Math.PI / 2; jackTrou.position.x = -0.26; jack.add(jackTrou);
        poser(etiqueter(jack, 'Entrée jack', 'C\'est ici qu\'on branche le téléphone qui joue la musique à traiter.'), -2.85, 0.25, 0.19);
        var micro = cylindre(0.24, 0.22, 0x2a2d35); micro.position.y = 0.11;
        var grille = cylindre(0.2, 0.02, 0x6f7480, matMetal); grille.position.y = 0.23;
        var gMicro = new THREE.Group(); gMicro.add(micro); gMicro.add(grille);
        poser(etiqueter(gMicro, 'Micro', 'Capte la voix, puis passe par son préampli.'), -2.75, 1.1);

        // LED d'entrée sélectionnée (une par entrée)
        var ledsEntree = [];
        [-1.55, -0.65, 0.25, 1.1].forEach(function (z, k) {
            var led = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshStandardMaterial({ color: 0x3a2a12, emissive: 0x000000, roughness: 0.3 }));
            poser(etiqueter(led, 'LED de l\'entrée', 'S\'allume quand cette entrée est choisie avec BP_UP.'), -2.15, z, 0.06);
            ledsEntree.push(led);
        });

        // Molettes de volume des préamplis (Bluetooth et jack)
        function molette(x, z, titre, texte) {
            var g = new THREE.Group();
            var axe = cylindre(0.08, 0.65, 0x9aa0aa, matMetal); axe.position.y = 0.32; g.add(axe);
            var tete = cylindre(0.2, 0.18, 0x111318, { roughness: 0.45 }, 24); tete.position.y = 0.78; g.add(tete);
            var repere = boite(0.04, 0.02, 0.15, 0xffffff); repere.position.set(0, 0.88, -0.08); g.add(repere);
            return poser(etiqueter(g, titre, texte), x, z);
        }
        molette(-2.0, -1.15, 'Volume Bluetooth', 'Règle le niveau du préampli de l\'entrée Bluetooth.');
        molette(-2.0, 0.65, 'Volume jack', 'Règle le niveau du préampli de l\'entrée jack.');

        // Multiplexeur et filtres anti-repliement
        var mux = boite(0.42, 0.08, 0.32, NOIR);
        poser(etiqueter(mux, 'Multiplexeur MAX4614', 'Sélectionne l\'entrée à traiter (jack, GBF, micro ou Bluetooth) selon BP_UP.'), -1.6, -0.3, 0.04);
        var aaf = boite(0.5, 0.08, 0.38, NOIR);
        poser(etiqueter(aaf, 'Filtres anti-repliement', 'Coupent au-dessus de la moitié de la fréquence d\'échantillonnage : 8,1 kHz ou 44,1 kHz selon la voie.'), -1.0, -0.3, 0.04);

        // Microcontrôleur STM32F413
        var mcu = new THREE.Group();
        var mcuCorps = boite(1.0, 0.1, 1.0, 0x1b1f27, { roughness: 0.55 }); mcuCorps.position.y = 0.05; mcu.add(mcuCorps);
        var geoBroche = new THREE.BoxGeometry(0.035, 0.02, 0.1), matBroche = mat(0xc9ced6, matMetal);
        var broches = new THREE.InstancedMesh(geoBroche, matBroche, 64), mb = new THREE.Matrix4();
        for (var b = 0; b < 16; b++) {
            var d = -0.42 + b * 0.056;
            mb.makeRotationY(0); mb.setPosition(d, 0.01, -0.55); broches.setMatrixAt(b, mb);
            mb.setPosition(d, 0.01, 0.55); broches.setMatrixAt(16 + b, mb);
            mb.makeRotationY(Math.PI / 2); mb.setPosition(-0.55, 0.01, d); broches.setMatrixAt(32 + b, mb);
            mb.setPosition(0.55, 0.01, d); broches.setMatrixAt(48 + b, mb);
        }
        mcu.add(broches);
        poser(etiqueter(mcu, 'Microcontrôleur STM32F413', 'Le cœur de la carte : il convertit le son (ADC 12 bits), applique écho ou filtre en temps réel, puis le restitue (DAC 12 bits).'), 0, -0.6);

        // Commutateur de filtrage de sortie 20k / 4k / Off
        var commut = new THREE.Group();
        var commutCorps = boite(0.9, 0.22, 0.32, 0x22252c); commutCorps.position.y = 0.11; commut.add(commutCorps);
        var levier = boite(0.14, 0.42, 0.14, 0xe9ecf1); levier.position.set(-0.3, 0.4, 0); commut.add(levier);
        poser(etiqueter(commut, 'Commutateur de filtre de sortie', 'Choisit le filtre analogique après le DAC : passe-bas 20 kHz, 4 kHz, ou aucun filtre.'), 1.15, -1.55);
        commut.userData.bouton = 'commutateur';

        // Écran OLED (contenu dessiné en direct)
        var oled = texteTexture(function () {}, 512, 256);
        var cadreOled = boite(1.55, 0.14, 1.0, 0x0b0d12); poser(cadreOled, 1.3, 0.25, 0.07);
        var vitre = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.72), new THREE.MeshBasicMaterial({ map: oled.tex, toneMapped: false }));
        vitre.rotation.x = -Math.PI / 2;
        vitre.position.set(1.3, Y + 0.145, 0.22);
        s.scene.add(vitre);
        etiqueter(cadreOled, 'Écran OLED', 'Affiche la fonction, l\'entrée et les réglages des potentiomètres.');

        // Potentiomètres à glissière P1, P2, P3
        var curseurs3d = [];
        [-1.35, -0.85, -0.35].forEach(function (x, k) {
            var rail = boite(0.16, 0.12, 1.3, 0x1c1f26); poser(rail, x, 1.05, 0.06);
            var g = new THREE.Group();
            var tige = boite(0.05, 0.6, 0.05, 0x9aa0aa, matMetal); tige.position.y = 0.3; g.add(tige);
            var tete = boite(0.26, 0.16, 0.16, k === 1 ? COBALT : 0x2b2f38, { roughness: 0.5 }); tete.position.y = 0.72; g.add(tete);
            var noms = ['Potentiomètre P1', 'Potentiomètre P2', 'Potentiomètre P3'];
            var roles = ['Volume de sortie (gain K de 0 à 1).', 'Gain de l\'écho a (0,2 à 0,9), ou fréquence de coupure du filtre (20 kHz à 20 Hz, échelle logarithmique).', 'Retard de l\'écho, de 0,1 s à 1 s.'];
            poser(etiqueter(g, noms[k], roles[k]), x, 1.05);
            curseurs3d.push(g);
        });

        // Boutons-poussoirs en croix
        var positions = { haut: [-2.35, 1.2], gauche: [-2.8, 1.62], droite: [-1.9, 1.62], bas: [-2.35, 2.02] };
        var roles = { haut: 'BP_UP : choisit l\'entrée (jack, GBF, micro, Bluetooth).', gauche: 'BP_LEFT : choisit la fonction (notes, restitution, écho, filtres).', droite: 'BP_RIGHT : active un timer (4, 3 ou 2).', bas: 'BP_DOWN : joue la note suivante (Do, Ré, Mi…).' };
        var boutons3d = {};
        Object.keys(positions).forEach(function (nom) {
            var p = positions[nom], g = new THREE.Group();
            var socle = boite(0.36, 0.14, 0.36, 0x2b2f38); socle.position.y = 0.07; g.add(socle);
            var tete = cylindre(0.12, 0.62, 0x101216, { roughness: 0.4 }); tete.position.y = 0.45; g.add(tete);
            var cap = cylindre(0.13, 0.05, COBALT, { roughness: 0.35 }); cap.position.y = 0.78; g.add(cap);
            g.userData.bouton = nom;
            poser(etiqueter(g, 'Bouton ' + roles[nom].split(' :')[0], roles[nom].split(' : ')[1]), p[0], p[1]);
            boutons3d[nom] = g;
        });
        var reset = boite(0.22, 0.12, 0.22, 0xd23b3b); poser(etiqueter(reset, 'Bouton RESET', 'Redémarre le microcontrôleur.'), 0.5, 1.95, 0.06);

        // ----- Sorties (bord droit) -----
        var bncS = bnc.clone(); bncS.rotation.y = Math.PI; poser(etiqueter(bncS, 'Sortie BNC', 'Pour visualiser le signal du DAC à l\'oscilloscope.'), 2.95, -1.55, 0.22);
        var casque = jack.clone(); casque.rotation.y = Math.PI; poser(etiqueter(casque, 'Sortie casque', 'Sortie préamplifiée pour un casque.'), 2.85, -0.65, 0.19);
        molette(2.3, 0.75, 'Volume haut-parleur', 'Règle l\'ampli 1 W du haut-parleur.');
        var hp = new THREE.Group();
        var saladier = cylindre(0.62, 0.22, 0x15171c, { roughness: 0.5 }); saladier.position.y = 0.11; hp.add(saladier);
        var membrane = ombre(new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.16, 40, 1, true), mat(0x2c2f37, { roughness: 0.85, side: THREE.DoubleSide })));
        membrane.rotation.x = Math.PI; membrane.position.y = 0.2; hp.add(membrane);
        var dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x454a55, { roughness: 0.4 }));
        dome.position.y = 0.2; hp.add(dome);
        poser(etiqueter(hp, 'Haut-parleur', 'Restitue le son traité, via un ampli de 1 W.'), 2.25, 1.55);
        var usbC = boite(0.4, 0.18, 0.5, METAL, matMetal); poser(etiqueter(usbC, 'Port USB', 'Alimentation et programmation de la carte.'), 3.0, 1.65, 0.09);

        // ----- Trajet du signal (impulsions lumineuses) -----
        var trajet = null, impulsions = [];
        var matImpulsion = new THREE.MeshBasicMaterial({ color: SIGNAL, toneMapped: false });
        var geoImpulsion = new THREE.SphereGeometry(0.07, 14, 10);
        var tubeTrajet = null;
        var ENTREE_Z = [null, 0.25, -0.65, 1.1, -1.55];      // jack, GBF, micro, BT
        function majTrajet() {
            var hy = Y + 0.3, pts = [];
            var interne = etatCarte.fonction === 1 || etatCarte.fonction === 2;
            if (!interne && etatCarte.entree > 0) {
                var z = ENTREE_Z[etatCarte.entree];
                pts.push(new THREE.Vector3(-2.75, hy, z), new THREE.Vector3(-1.75, hy, z), new THREE.Vector3(-1.6, hy, -0.3), new THREE.Vector3(-1.0, hy, -0.3));
            }
            if (interne || etatCarte.entree > 0) {
                pts.push(new THREE.Vector3(0, hy + 0.1, -0.6), new THREE.Vector3(1.15, hy, -1.3), new THREE.Vector3(2.0, hy, -1.0));
                pts.push(new THREE.Vector3(2.15, hy, 0.4), new THREE.Vector3(2.25, hy, 1.4));
            }
            if (tubeTrajet) { s.scene.remove(tubeTrajet); tubeTrajet.geometry.dispose(); tubeTrajet = null; }
            impulsions.forEach(function (p) { s.scene.remove(p.m); });
            impulsions = [];
            trajet = null;
            if (pts.length < 2 || etatCarte.fonction === 0) return;
            trajet = new THREE.CatmullRomCurve3(pts);
            tubeTrajet = new THREE.Mesh(new THREE.TubeGeometry(trajet, 120, 0.018, 6), new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0.35, toneMapped: false }));
            s.scene.add(tubeTrajet);
            for (var k = 0; k < 7; k++) {
                var m = new THREE.Mesh(geoImpulsion, matImpulsion);
                s.scene.add(m);
                impulsions.push({ m: m, t: k / 7 });
            }
        }

        /* ----- Logique de la carte (d'après l'énoncé du projet TNS) ----- */
        var FONCTIONS = ['Aucune fonction', 'Notes : signal carré', 'Notes : dents de scie', 'Restitution', 'Écho', 'Filtre d\'ordre 1', 'Filtre d\'ordre 2'];
        var ENTREES = ['Aucune entrée', 'Prise jack', 'GBF', 'Micro', 'Bluetooth'];
        var NOTES = [['Do', 261.63], ['Ré', 293.66], ['Mi', 329.63], ['Fa', 349.23], ['Sol', 392.0], ['La', 440.0], ['Si', 493.88], ['Do', 523.25]];
        var etatCarte = { fonction: 1, entree: 1, note: -1, timer: 0, filtreSortie: 0, message: 'Prête', pots: [0.5, 0.75, 0.33], muet: false };

        function K() { return etatCarte.pots[0]; }
        function gainEcho() { return 0.2 + etatCarte.pots[1] * 0.7; }
        function fc() { return 20000 * Math.pow(20 / 20000, etatCarte.pots[1]); }      // log : 20 kHz → 20 Hz
        function retard() { return 0.1 + etatCarte.pots[2] * 0.9; }
        function fmtHz(f) { return f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1).replace('.', ',') + ' kHz' : Math.round(f) + ' Hz'; }
        function sansAccent(t) { return t.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
        function reglages() {
            var f = etatCarte.fonction;
            if (f === 4) return 'K=' + K().toFixed(2) + ' a=' + gainEcho().toFixed(2) + ' ' + Math.round(retard() * 1000) + 'ms';
            if (f === 5 || f === 6) return 'K=' + K().toFixed(2) + ' fc=' + fmtHz(fc());
            return 'Volume K=' + K().toFixed(2);
        }

        function dessinerOled() {
            var c = oled.ctx, l = 512, h = 256;
            c.fillStyle = '#04060a'; c.fillRect(0, 0, l, h);
            c.fillStyle = '#86e8ff'; c.font = 'bold 34px monospace';
            c.fillText(sansAccent(FONCTIONS[etatCarte.fonction]), 18, 50);
            c.font = '28px monospace'; c.fillStyle = '#d8f6ff';
            c.fillText('Entree : ' + sansAccent(ENTREES[etatCarte.entree]), 18, 102);
            c.fillText(reglages(), 18, 150);
            c.fillStyle = '#86e8ff';
            c.fillText(sansAccent(etatCarte.message), 18, 200);
            c.fillStyle = '#4b6b78'; c.font = '22px monospace';
            c.fillText('Filtre sortie : ' + ['20 kHz', '4 kHz', 'Off'][etatCarte.filtreSortie] + (etatCarte.timer ? '  TIM' + (5 - etatCarte.timer) : ''), 18, 240);
            oled.tex.needsUpdate = true;
        }

        function majLeds() {
            ledsEntree.forEach(function (led, k) {
                var on = etatCarte.entree === [4, 2, 1, 3][k];
                led.material.emissive.setHex(on ? 0xffb02e : 0x000000);
                led.material.color.setHex(on ? 0xffc65c : 0x3a2a12);
            });
        }

        /* ----- Moteur audio (Web Audio) ----- */
        var A = null;               // nœuds audio
        function audio() {
            if (A) { if (A.ctx.state === 'suspended') A.ctx.resume(); return A; }
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            var ctx = new AC();
            A = { ctx: ctx };
            A.gainK = ctx.createGain();                       // gain K (P1)
            A.filtreAna = ctx.createBiquadFilter();          // filtre analogique de sortie
            A.filtreAna.type = 'lowpass';
            A.analyse = ctx.createAnalyser(); A.analyse.fftSize = 2048;
            A.sortie = ctx.createGain(); A.sortie.gain.value = 0.8;
            A.gainK.connect(A.filtreAna); A.filtreAna.connect(A.analyse); A.analyse.connect(A.sortie); A.sortie.connect(ctx.destination);
            A.niveau = new Float32Array(A.analyse.fftSize);
            majSortie();
            return A;
        }
        function majSortie() {
            if (!A) return;
            A.gainK.gain.setTargetAtTime(etatCarte.muet ? 0 : K(), A.ctx.currentTime, 0.03);
            A.filtreAna.frequency.value = [20000, 4000, 22000][etatCarte.filtreSortie];
            A.filtreAna.Q.value = etatCarte.filtreSortie === 2 ? 0.0001 : 0.707;
        }

        // « Musique du téléphone » : petite boucle de synthèse générée une fois
        function creerMusique(ctx) {
            var duree = 8, fe = ctx.sampleRate, buf = ctx.createBuffer(1, duree * fe, fe), d = buf.getChannelData(0);
            var basse = [110, 110, 146.83, 130.81], melodie = [440, 523.25, 587.33, 659.25, 587.33, 523.25, 440, 392, 440, 523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440];
            for (var n = 0; n < d.length; n++) {
                var t = n / fe, temps = t * 2, i = Math.floor(temps), frac = temps - i;
                var fm = melodie[i % 16], fb = basse[Math.floor(t / 2) % 4];
                var env = Math.exp(-frac * 3.2);
                var v = 0.32 * env * (Math.sin(2 * Math.PI * fm * t) + 0.35 * Math.sin(4 * Math.PI * fm * t) + 0.15 * Math.sin(6 * Math.PI * fm * t));
                v += 0.22 * Math.sin(2 * Math.PI * fb * t) * (0.7 + 0.3 * Math.exp(-((t * 4) % 1) * 4));
                var c = (t * 4) % 1;  // charleston
                v += 0.05 * (Math.random() * 2 - 1) * Math.exp(-c * 40);
                d[n] = v * 0.8;
            }
            return buf;
        }

        var source = null, chaine = [];
        function arreterSource() {
            if (source) { try { source.stop(); } catch (e) {} source.disconnect(); source = null; }
            chaine.forEach(function (n) { try { n.disconnect(); } catch (e) {} });
            chaine = [];
        }
        function construireTraitement(entree) {
            var f = etatCarte.fonction, ctx = A.ctx;
            if (f === 4) {                       // y_k = u_k + a·y_(k-N) ; sortie K·y_k
                var somme = ctx.createGain(), ligne = ctx.createDelay(1.2), boucle = ctx.createGain();
                ligne.delayTime.value = retard(); boucle.gain.value = gainEcho();
                entree.connect(somme); somme.connect(ligne); ligne.connect(boucle); boucle.connect(somme);
                somme.connect(A.gainK);
                A.ligne = ligne; A.boucle = boucle;
                chaine.push(somme, ligne, boucle);
            } else if (f === 5) {                // passe-bas d'ordre 1 discrétisé par Tustin
                var w = 2 * Math.PI * fc(), T = 1 / ctx.sampleRate, b = w * T / (2 + w * T), a1 = (w * T - 2) / (2 + w * T);
                var iir = ctx.createIIRFilter([b, b], [1, a1]);
                entree.connect(iir); iir.connect(A.gainK); chaine.push(iir);
            } else if (f === 6) {                // Butterworth d'ordre 2 (ζ = √2/2)
                var bq = ctx.createBiquadFilter(); bq.type = 'lowpass'; bq.frequency.value = fc(); bq.Q.value = Math.SQRT1_2;
                entree.connect(bq); bq.connect(A.gainK); chaine.push(bq); A.biquad = bq;
            } else {
                entree.connect(A.gainK);
            }
        }
        function demarrerEntree() {
            arreterSource();
            var f = etatCarte.fonction;
            if (f < 3 || etatCarte.entree === 0) return;
            if (etatCarte.entree === 3) { etatCarte.message = 'Micro non simule ici'; return; }
            if (!audio()) { etatCarte.message = 'Son indisponible'; return; }
            var ctx = A.ctx;
            if (etatCarte.entree === 2) {        // GBF : sinus 500 Hz, comme dans l'énoncé
                source = ctx.createOscillator(); source.type = 'sine'; source.frequency.value = 500;
                var att = ctx.createGain(); att.gain.value = 0.35; source.connect(att); chaine.push(att);
                construireTraitement(att);
            } else {                              // jack ou Bluetooth : musique du téléphone
                if (!A.musique) A.musique = creerMusique(ctx);
                source = ctx.createBufferSource(); source.buffer = A.musique; source.loop = true;
                construireTraitement(source);
            }
            source.start();
            etatCarte.message = 'Lecture en cours';
        }
        var minuteurFiltre = null;
        function reglagesEnDirect() {
            majSortie();
            if (!A || !source) return;
            var f = etatCarte.fonction;
            if (f === 4 && A.ligne) { A.ligne.delayTime.setTargetAtTime(retard(), A.ctx.currentTime, 0.05); A.boucle.gain.setTargetAtTime(gainEcho(), A.ctx.currentTime, 0.03); }
            if (f === 6 && A.biquad) A.biquad.frequency.setTargetAtTime(fc(), A.ctx.currentTime, 0.03);
            if (f === 5) { clearTimeout(minuteurFiltre); minuteurFiltre = setTimeout(demarrerEntree, 120); }  // coefficients figés : on reconstruit
        }

        function jouerNote(freq) {
            if (!audio()) { etatCarte.message = 'Son indisponible'; return; }
            var ctx = A.ctx, t = ctx.currentTime;
            var osc = ctx.createOscillator(), env = ctx.createGain();
            osc.type = etatCarte.fonction === 1 ? 'square' : 'sawtooth';
            osc.frequency.value = freq;
            env.gain.setValueAtTime(0.0001, t);
            env.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
            env.gain.setValueAtTime(0.3, t + 0.35);
            env.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
            osc.connect(env); env.connect(A.gainK);
            osc.start(t); osc.stop(t + 0.62);
        }

        /* ----- Interface ----- */
        var etiquetteEtat = document.getElementById('carte-etat');
        var nomsPots = [document.getElementById('pot1-nom'), document.getElementById('pot2-nom'), document.getElementById('pot3-nom')];
        var valPots = [document.getElementById('pot1-valeur'), document.getElementById('pot2-valeur'), document.getElementById('pot3-valeur')];
        var inputsPots = [document.getElementById('pot1'), document.getElementById('pot2'), document.getElementById('pot3')];
        function majTextePots() {
            var f = etatCarte.fonction;
            var noms = ['P1 · volume K', f === 5 || f === 6 ? 'P2 · coupure fc' : 'P2 · gain écho a', 'P3 · retard écho'];
            var vals = [K().toFixed(2).replace('.', ','), f === 5 || f === 6 ? fmtHz(fc()) : gainEcho().toFixed(2).replace('.', ','), Math.round(retard() * 1000) + ' ms'];
            for (var i = 0; i < 3; i++) {
                if (nomsPots[i]) nomsPots[i].textContent = noms[i];
                if (valPots[i]) valPots[i].textContent = vals[i];
                curseurs3d[i].position.z = 1.05 + (0.5 - etatCarte.pots[i]) * 1.1;
            }
            if (inputsPots[2]) inputsPots[2].closest('label').classList.toggle('inactif', f !== 4);
            if (inputsPots[1]) inputsPots[1].closest('label').classList.toggle('inactif', f < 4);
        }
        function majTout() {
            dessinerOled(); majLeds(); majTextePots(); majTrajet();
            if (etiquetteEtat) etiquetteEtat.textContent = FONCTIONS[etatCarte.fonction] + ' · ' + ENTREES[etatCarte.entree];
            var bMuet = document.getElementById('carte-muet');
            if (bMuet) bMuet.textContent = etatCarte.muet ? 'Remettre le son' : 'Couper le son';
        }

        function appuyer(nom) {
            var g = boutons3d[nom];
            if (g) { g.position.y = Y - 0.08; setTimeout(function () { g.position.y = Y; }, 150); }
            audio();
            if (nom === 'gauche') {
                etatCarte.fonction = (etatCarte.fonction + 1) % FONCTIONS.length;
                etatCarte.note = -1;
                etatCarte.message = etatCarte.fonction >= 3 && etatCarte.entree === 0 ? 'Choisir une entree (BP_UP)' : 'Fonction choisie';
                demarrerEntree();
            } else if (nom === 'haut') {
                etatCarte.entree = (etatCarte.entree + 1) % ENTREES.length;
                etatCarte.message = 'Entree choisie';
                demarrerEntree();
            } else if (nom === 'droite') {
                etatCarte.timer = (etatCarte.timer + 1) % 4;
                etatCarte.message = etatCarte.timer ? 'Timer ' + (5 - etatCarte.timer) + ' active' : 'Timers desactives';
            } else if (nom === 'bas') {
                if (etatCarte.fonction === 1 || etatCarte.fonction === 2) {
                    etatCarte.note = (etatCarte.note + 1) % NOTES.length;
                    var n = NOTES[etatCarte.note];
                    etatCarte.message = 'Note ' + n[0] + ' ' + Math.round(n[1]) + ' Hz';
                    jouerNote(n[1]);
                } else etatCarte.message = 'BP_DOWN : fonctions 1 et 2';
            }
            majTout();
        }
        document.querySelectorAll('[data-bp]').forEach(function (btn) {
            btn.addEventListener('click', function () { appuyer(btn.getAttribute('data-bp')); });
        });
        inputsPots.forEach(function (inp, i) {
            if (!inp) return;
            inp.value = Math.round(etatCarte.pots[i] * 100);
            inp.addEventListener('input', function () { etatCarte.pots[i] = inp.value / 100; reglagesEnDirect(); majTextePots(); dessinerOled(); });
        });
        document.querySelectorAll('input[name="filtre-sortie"]').forEach(function (r) {
            r.addEventListener('change', function () { etatCarte.filtreSortie = +r.value; majSortie(); dessinerOled(); levier.position.x = [-0.3, 0, 0.3][etatCarte.filtreSortie]; });
        });
        var bMuet = document.getElementById('carte-muet');
        if (bMuet) bMuet.addEventListener('click', function () { etatCarte.muet = !etatCarte.muet; majSortie(); majTout(); });

        // Clic sur les boutons et le commutateur du modèle 3D
        var rayon = new THREE.Raycaster(), souris = new THREE.Vector2(), depart = null;
        s.rendu.domElement.addEventListener('pointerdown', function (e) { depart = [e.clientX, e.clientY]; });
        s.rendu.domElement.addEventListener('pointerup', function (e) {
            if (!depart || Math.abs(e.clientX - depart[0]) + Math.abs(e.clientY - depart[1]) > 6) return;
            var r = s.rendu.domElement.getBoundingClientRect();
            souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            rayon.setFromCamera(souris, s.camera);
            var t = rayon.intersectObjects(cInfo, true);
            for (var i = 0; i < t.length; i++) {
                var o = t[i].object;
                while (o && !o.userData.bouton) o = o.parent;
                if (o) {
                    if (o.userData.bouton === 'commutateur') {
                        var r2 = document.querySelector('input[name="filtre-sortie"][value="' + ((etatCarte.filtreSortie + 1) % 3) + '"]');
                        if (r2) { r2.checked = true; r2.dispatchEvent(new Event('change')); }
                    } else appuyer(o.userData.bouton);
                    return;
                }
            }
        });
        infobulles(s, zoneCarte, cInfo);

        // Oscilloscope de la sortie DAC
        var scope = document.getElementById('carte-scope');
        function dessinerScope() {
            if (!scope) return;
            var c = scope.getContext('2d'), l = scope.width, h = scope.height;
            c.fillStyle = '#0b1424'; c.fillRect(0, 0, l, h);
            c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
            for (var x = 0; x <= 10; x++) { c.beginPath(); c.moveTo(x * l / 10, 0); c.lineTo(x * l / 10, h); c.stroke(); }
            for (var y = 0; y <= 4; y++) { c.beginPath(); c.moveTo(0, y * h / 4); c.lineTo(l, y * h / 4); c.stroke(); }
            var niveau = 0;
            c.strokeStyle = '#22c3e6'; c.lineWidth = 2; c.beginPath();
            if (A) {
                A.analyse.getFloatTimeDomainData(A.niveau);
                var debut = 0;
                for (var k = 1; k < 1024; k++) { if (A.niveau[k - 1] < 0 && A.niveau[k] >= 0) { debut = k; break; } }  // déclenchement
                for (var j = 0; j < l; j++) {
                    var v = A.niveau[debut + Math.floor(j * 900 / l)] || 0;
                    niveau = Math.max(niveau, Math.abs(v));
                    var py = h / 2 - v * h * 0.9;
                    if (j === 0) c.moveTo(j, py); else c.lineTo(j, py);
                }
            } else { c.moveTo(0, h / 2); c.lineTo(l, h / 2); }
            c.stroke();
            return niveau;
        }

        majTout();
        var horloge = new THREE.Clock();
        (function boucle() {
            requestAnimationFrame(boucle);
            var dt = Math.min(horloge.getDelta(), 0.05);
            if (!s.estVisible()) return;
            var niveau = dessinerScope() || 0;
            membrane.position.y = 0.2 + niveau * 0.06 * Math.sin(performance.now() / 18);
            if (trajet && !reduit) {
                impulsions.forEach(function (p) {
                    p.t = (p.t + dt * 0.22) % 1;
                    p.m.position.copy(trajet.getPoint(p.t));
                });
            } else if (trajet) impulsions.forEach(function (p) { p.m.position.copy(trajet.getPoint(p.t)); });
            if (s.controles) s.controles.update();
            s.rendu.render(s.scene, s.camera);
        })();
    })();
})();

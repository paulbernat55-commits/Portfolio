/* =========================================================
   PAGE ESE — modèles 3D interactifs (three.js r147)
   1. Bras robotisé : téléphone → Wi-Fi/TCP → Raspberry Pi → servos
      (curseurs, démo, clic sur le bureau = cinématique inverse)
   2. Carte audio STM32 (projet TNS) : entrées, ADC, traitement,
      DAC, filtres, potentiomètres, OLED, vue éclatée, son réel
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
        rendu.toneMappingExposure = 1.0;
        conteneur.appendChild(rendu.domElement);

        var scene = new THREE.Scene();
        // Éclairage d'ambiance réaliste : reflets sur les métaux et le plexiglas
        if (THREE.RoomEnvironment) {
            var pmrem = new THREE.PMREMGenerator(rendu);
            scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
            pmrem.dispose();
        }

        var camera = new THREE.PerspectiveCamera(opts.fov || 36, conteneur.clientWidth / conteneur.clientHeight, 0.1, 100);
        camera.position.set(camPos[0], camPos[1], camPos[2]);

        scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7891, scene.environment ? 0.25 : 0.75));
        var soleil = new THREE.DirectionalLight(0xfff6ea, scene.environment ? 1.2 : 1.1);
        soleil.position.set(4, 9, 6);
        soleil.castShadow = true;
        soleil.shadow.mapSize.set(2048, 2048);
        soleil.shadow.bias = -0.0004;
        soleil.shadow.normalBias = 0.02;
        var sc = soleil.shadow.camera; sc.left = -6.5; sc.right = 6.5; sc.top = 6.5; sc.bottom = -6.5;
        scene.add(soleil);
        var contre = new THREE.DirectionalLight(0xbcd4ff, 0.3);
        contre.position.set(-5, 4, -6);
        scene.add(contre);

        var sol = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.16 }));
        sol.rotation.x = -Math.PI / 2;
        sol.receiveShadow = true;
        scene.add(sol);

        // Étiquettes HTML attachées aux objets
        var rendu2d = null;
        if (THREE.CSS2DRenderer) {
            rendu2d = new THREE.CSS2DRenderer();
            rendu2d.setSize(conteneur.clientWidth, conteneur.clientHeight);
            rendu2d.domElement.className = 'calque-etiquettes';
            conteneur.appendChild(rendu2d.domElement);
        }

        var controles = null;
        if (THREE.OrbitControls) {
            controles = new THREE.OrbitControls(camera, rendu.domElement);
            controles.target.set(cible[0], cible[1], cible[2]);
            controles.enableDamping = true;
            controles.dampingFactor = 0.08;
            controles.enablePan = false;
            controles.minDistance = opts.min || 3;
            controles.maxDistance = opts.max || 14;
            controles.maxPolarAngle = Math.PI / 2 - 0.04;
            controles.update();
        } else camera.lookAt(cible[0], cible[1], cible[2]);

        window.addEventListener('resize', function () {
            var l = conteneur.clientWidth, h = conteneur.clientHeight;
            if (!l || !h) return;
            camera.aspect = l / h;
            camera.updateProjectionMatrix();
            rendu.setSize(l, h);
            if (rendu2d) rendu2d.setSize(l, h);
        });

        // Rendu seulement quand la scène est visible + travelling d'arrivée la première fois
        var visible = true, intro = null;
        var finale = camera.position.clone();
        if (!reduit) {
            camera.position.copy(finale.clone().multiplyScalar(1.45).add(new THREE.Vector3(-2.5, 1.5, 0)));
            intro = { t: 0, depart: camera.position.clone(), lance: false };
        }
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (e) {
                visible = e[0].isIntersecting;
                if (visible && intro) intro.lance = true;
            }, { rootMargin: '60px', threshold: 0.25 }).observe(conteneur);
        } else if (intro) intro.lance = true;
        // Si l'utilisateur touche la scène pendant le travelling, on le termine aussitôt
        rendu.domElement.addEventListener('pointerdown', function () { if (intro) { camera.position.copy(finale); intro = null; } });

        var vol = null;
        function allerCamera(pos, cibleV, duree) {
            intro = null;
            vol = { t: 0, d: reduit ? 0.01 : (duree || 1), p0: camera.position.clone(), p1: pos.clone(),
                    c0: controles ? controles.target.clone() : new THREE.Vector3(), c1: cibleV.clone() };
        }
        function rendre(dt) {
            if (vol) {
                vol.t = Math.min(vol.t + dt / vol.d, 1);
                var ev = lisse(vol.t);
                camera.position.lerpVectors(vol.p0, vol.p1, ev);
                if (controles) controles.target.lerpVectors(vol.c0, vol.c1, ev);
                if (vol.t >= 1) vol = null;
            }
            if (intro && intro.lance) {
                intro.t = Math.min(intro.t + dt / 1.8, 1);
                var e = 1 - Math.pow(1 - intro.t, 3);
                camera.position.lerpVectors(intro.depart, finale, e);
                if (intro.t >= 1) intro = null;
            }
            if (controles) controles.update();
            rendu.render(scene, camera);
            if (rendu2d) rendu2d.render(scene, camera);
        }
        return { scene: scene, camera: camera, rendu: rendu, controles: controles, rendre: rendre, allerCamera: allerCamera, estVisible: function () { return visible; } };
    }

    function mat(couleur, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: couleur, roughness: 0.5, metalness: 0.1, envMapIntensity: 0.8 }, o || {})); }
    function ombre(m) { m.castShadow = true; m.receiveShadow = true; return m; }
    function geoBoite(l, h, p, r) {
        if (r && THREE.RoundedBoxGeometry) return new THREE.RoundedBoxGeometry(l, h, p, 3, Math.min(r, l / 2.01, h / 2.01, p / 2.01));
        return new THREE.BoxGeometry(l, h, p);
    }
    function boite(l, h, p, couleur, o, r) { return ombre(new THREE.Mesh(geoBoite(l, h, p, r), mat(couleur, o))); }
    function cylindre(r, h, couleur, o, seg) { return ombre(new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 40), mat(couleur, o))); }
    function rad(d) { return d * Math.PI / 180; }
    function lisse(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
    var METAL = { metalness: 0.9, roughness: 0.28, envMapIntensity: 1.2 };

    function texteTexture(dessin, l, h) {
        var toile = document.createElement('canvas');
        toile.width = l; toile.height = h;
        var tex = new THREE.CanvasTexture(toile);
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = 8;
        return { toile: toile, ctx: toile.getContext('2d'), tex: tex, dessiner: function () { dessin(this.ctx, l, h); tex.needsUpdate = true; } };
    }
    function etiqueter(objet, titre, texte) { objet.userData.info = [titre, texte]; return objet; }

    // Étiquettes visibles en mode « repères »
    var etiquettesParScene = new Map();
    function repere(scn, objet, texte, decalage) {
        if (!THREE.CSS2DObject) return;
        var div = document.createElement('div');
        div.className = 'repere-3d';
        div.textContent = texte;
        var lab = new THREE.CSS2DObject(div);
        lab.position.set(0, decalage || 0.5, 0);
        lab.visible = false;
        objet.add(lab);
        if (!etiquettesParScene.has(scn)) etiquettesParScene.set(scn, []);
        etiquettesParScene.get(scn).push(lab);
    }
    function basculerReperes(scn, bouton) {
        if (!bouton) return;
        bouton.addEventListener('click', function () {
            var on = bouton.getAttribute('aria-pressed') !== 'true';
            bouton.setAttribute('aria-pressed', on ? 'true' : 'false');
            (etiquettesParScene.get(scn) || []).forEach(function (l) { l.visible = on; });
        });
    }

    // Bulle d'information au survol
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
            var t = rayon.intersectObjects(objets, true), info = null, curseur = 'grab';
            if (t.length && t[0].object.userData.cible) curseur = 'crosshair';
            for (var i = 0; i < t.length && !info; i++) {
                var o = t[i].object;
                while (o && !o.userData.info) o = o.parent;
                if (o) { info = o.userData.info; if (o.userData.bouton) curseur = 'pointer'; }
            }
            if (info) {
                bulle.innerHTML = '<strong>' + info[0] + '</strong>' + info[1];
                bulle.hidden = false;
                var x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
                if (x + 250 > r.width) x = e.clientX - r.left - 256;
                if (y + 110 > r.height) y = e.clientY - r.top - 110;
                bulle.style.left = x + 'px'; bulle.style.top = y + 'px';
            } else bulle.hidden = true;
            scn.rendu.domElement.style.cursor = curseur;
        });
        scn.rendu.domElement.addEventListener('pointerleave', function () { bulle.hidden = true; });
    }

    // Clic franc (sans glisser) sur la scène
    function surClic(scn, objets, rappel) {
        var rayon = new THREE.Raycaster(), souris = new THREE.Vector2(), depart = null;
        scn.rendu.domElement.addEventListener('pointerdown', function (e) { depart = [e.clientX, e.clientY]; });
        scn.rendu.domElement.addEventListener('pointerup', function (e) {
            if (!depart || Math.abs(e.clientX - depart[0]) + Math.abs(e.clientY - depart[1]) > 6) return;
            var r = scn.rendu.domElement.getBoundingClientRect();
            souris.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
            rayon.setFromCamera(souris, scn.camera);
            rappel(rayon.intersectObjects(objets, true));
        });
    }

    // Halo lumineux pour les LED et les impulsions
    var texHalo = (function () {
        var c = document.createElement('canvas'); c.width = c.height = 64;
        var g = c.getContext('2d'), d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.35, 'rgba(255,255,255,0.45)'); d.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = d; g.fillRect(0, 0, 64, 64);
        return new THREE.CanvasTexture(c);
    })();
    function halo(couleur, taille) {
        var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: texHalo, color: couleur, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        sp.scale.set(taille, taille, taille);
        return sp;
    }

    /* =========================================================
       1. BRAS ROBOTISÉ PILOTÉ PAR RASPBERRY PI
       ========================================================= */
    var zoneBras = document.getElementById('scene-bras');
    if (zoneBras) (function () {
        var s = creerScene(zoneBras, [6.4, 5.0, 7.4], [0.6, 1.5, 0.2], { max: 16 });
        var ALU = 0xd5dae1, SERVO = 0x1677b8, GRIS = 0x5b6475, NOIR = 0x1a1f2b;
        var aInfo = [];

        // Bureau en bois (veinage dessiné)
        var bois = texteTexture(function (c, l, h) {
            var g = c.createLinearGradient(0, 0, 0, h);
            g.addColorStop(0, '#d9a066'); g.addColorStop(1, '#c98c52');
            c.fillStyle = g; c.fillRect(0, 0, l, h);
            for (var i = 0; i < 140; i++) {
                c.strokeStyle = 'rgba(120,70,30,' + (0.04 + Math.random() * 0.08) + ')';
                c.lineWidth = 1 + Math.random() * 2.5;
                var y = Math.random() * h, amp = 4 + Math.random() * 10, f = 0.004 + Math.random() * 0.01;
                c.beginPath();
                for (var x = 0; x <= l; x += 16) c.lineTo(x, y + Math.sin(x * f + i) * amp);
                c.stroke();
            }
        }, 1024, 512);
        bois.dessiner();
        var chant = mat(0xb27a45, { roughness: 0.7 });
        var bureau = new THREE.Mesh(new THREE.BoxGeometry(11, 0.2, 7), [chant, chant, new THREE.MeshStandardMaterial({ map: bois.tex, roughness: 0.62, metalness: 0, envMapIntensity: 0.5 }), chant, chant, chant]);
        bureau.position.set(0.6, -0.1, 0.4);
        bureau.receiveShadow = true;
        bureau.userData.cible = true;
        s.scene.add(bureau);

        // ----- Servomoteur détaillé -----
        var servos = {};
        function servo(cle, nom, role) {
            var g = new THREE.Group();
            var matCorps = mat(SERVO, { roughness: 0.38 });
            var corps = ombre(new THREE.Mesh(geoBoite(0.4, 0.78, 0.82, 0.05), matCorps)); g.add(corps);
            var oreilles = ombre(new THREE.Mesh(geoBoite(0.4, 0.06, 1.12, 0.02), matCorps)); oreilles.position.y = 0.22; g.add(oreilles);
            [-0.5, 0.5].forEach(function (z) { var vis = cylindre(0.035, 0.07, 0xcfd3da, METAL, 12); vis.position.set(0, 0.25, z); g.add(vis); });
            var bande = boite(0.405, 0.22, 0.6, 0xf4f6f9, { roughness: 0.7 }, 0.01); bande.position.y = -0.08; g.add(bande);
            var corne = new THREE.Group();
            var disque = cylindre(0.16, 0.05, 0xf0f2f5, METAL, 32); disque.rotation.z = Math.PI / 2; corne.add(disque);
            var croix = boite(0.04, 0.07, 0.5, 0xf0f2f5, METAL, 0.02); corne.add(croix);
            var axe = cylindre(0.05, 0.08, 0x9aa1ab, METAL, 16); axe.rotation.z = Math.PI / 2; axe.position.x = 0.02; corne.add(axe);
            corne.position.set(0.23, 0.18, 0); g.add(corne);
            g.userData.materiau = matCorps;
            servos[cle] = g;
            return etiqueter(g, nom, role);
        }
        function etrier(longueur) {
            var g = new THREE.Group();
            [-0.3, 0.3].forEach(function (x) {
                var p = boite(0.05, longueur, 0.42, ALU, METAL, 0.015); p.position.set(x, longueur / 2, 0); g.add(p);
                for (var k = 1; k < 4; k++) {
                    var trou = cylindre(0.06, 0.06, 0x2a2f38, { roughness: 0.6 }, 16);
                    trou.rotation.z = Math.PI / 2; trou.position.set(x, longueur * k / 4, 0); g.add(trou);
                }
            });
            var traverse = boite(0.65, 0.05, 0.42, ALU, METAL, 0.015); traverse.position.y = longueur; g.add(traverse);
            return g;
        }

        var groupeBras = new THREE.Group(); groupeBras.rotation.y = Math.PI; s.scene.add(groupeBras);   // le bras fait face à la caméra
        var socle = cylindre(1.15, 0.28, GRIS, { metalness: 0.6, roughness: 0.35 }, 64); socle.position.y = 0.14;
        groupeBras.add(etiqueter(socle, 'Socle du bras', 'Base fixe lestée sur laquelle tourne tout le bras.'));
        var jonc = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.03, 8, 64), mat(0x3d4452, METAL));
        jonc.rotation.x = Math.PI / 2; jonc.position.y = 0.28; groupeBras.add(jonc);
        var boitier = boite(1.05, 0.5, 0.75, NOIR, { roughness: 0.55 }, 0.06); boitier.position.set(0.25, 0.53, 0.62);
        groupeBras.add(etiqueter(boitier, 'Boîtier d\'alimentation', 'Alimente les servomoteurs et regroupe le câblage.'));
        var ledBoitier = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: 0x3ddc84, toneMapped: false }));
        ledBoitier.position.set(0.4, 0.62, 0.24); groupeBras.add(ledBoitier);
        var haloBoitier = halo(0x3ddc84, 0.22); haloBoitier.position.copy(ledBoitier.position); groupeBras.add(haloBoitier);

        var base = new THREE.Group(); base.position.y = 0.28; groupeBras.add(base);
        var plateau = cylindre(0.75, 0.08, ALU, METAL, 64); plateau.position.y = 0.04;
        base.add(etiqueter(plateau, 'Servo 1 : base', 'Fait tourner tout le bras de gauche à droite.'));
        var s1 = servo('base', 'Servo 1 : base', 'Fait tourner tout le bras de gauche à droite.');
        s1.rotation.z = Math.PI / 2; s1.position.set(0.15, 0.32, 0.1); base.add(s1);

        var epaule = new THREE.Group(); epaule.position.set(0, 0.85, 0); base.add(epaule);
        epaule.add(servo('epaule', 'Servo 2 : épaule', 'Lève ou abaisse le bras entier.'));
        epaule.add(etiqueter(etrier(1.9), 'Segment du bras', 'Équerres en aluminium reliant l\'épaule au coude.'));

        var coude = new THREE.Group(); coude.position.y = 1.9; epaule.add(coude);
        coude.add(servo('coude', 'Servo 3 : coude', 'Plie l\'avant-bras.'));
        coude.add(etiqueter(etrier(1.5), 'Avant-bras', 'Deuxième segment, porte la pince.'));

        var poignet = new THREE.Group(); poignet.position.y = 1.55; coude.add(poignet);
        var s4 = servo('pince', 'Servo 4 : pince', 'Ouvre et ferme la pince.'); s4.scale.setScalar(0.8); poignet.add(s4);
        var doigts = [];
        [-1, 1].forEach(function (cote) {
            var pivot = new THREE.Group(); pivot.position.set(0.12 * cote, 0.35, 0); poignet.add(pivot);
            var doigt = boite(0.06, 0.55, 0.32, ALU, METAL, 0.015); doigt.position.y = 0.27; pivot.add(doigt);
            var patin = boite(0.05, 0.18, 0.3, 0x2c3343, { roughness: 0.9 }, 0.01); patin.position.set(-0.05 * cote, 0.5, 0); pivot.add(patin);
            var engrenage = cylindre(0.1, 0.05, 0xe6e9ee, METAL, 14); engrenage.rotation.z = Math.PI / 2; engrenage.position.set(0, 0.02, 0.14); pivot.add(engrenage);
            doigts.push({ pivot: pivot, cote: cote });
        });

        // Fils des servos (marron / rouge / orange) qui descendent vers le boîtier
        var materiauxFils = [0x6b3b1e, 0xc0392b, 0xe67e22].map(function (c) { return mat(c, { roughness: 0.6 }); });
        var fils = [];
        function majFils() {
            fils.forEach(function (f) { s.scene.remove(f); f.geometry.dispose(); });
            fils = [];
            groupeBras.updateMatrixWorld(true);
            var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
            coude.localToWorld(a.set(-0.25, 0.1, -0.1));
            epaule.localToWorld(b.set(-0.3, 0.9, -0.25));
            boitier.localToWorld(c.set(0.2, 0.2, 0.3));
            materiauxFils.forEach(function (m, i) {
                var d = new THREE.Vector3(0, 0, i * 0.035);
                var courbe = new THREE.CatmullRomCurve3([a.clone().add(d), b.clone().add(d), groupeBras.localToWorld(new THREE.Vector3(0.05, 0.9, 0.5)).add(d), c.clone().add(d)]);
                var f = new THREE.Mesh(new THREE.TubeGeometry(courbe, 30, 0.016, 5), m);
                f.castShadow = true;
                s.scene.add(f); fils.push(f);
            });
        }

        // Objet de test et cible de clic
        var cube = boite(0.34, 0.34, 0.34, 0xe0533d, { roughness: 0.5 }, 0.04);
        s.scene.add(etiqueter(cube, 'Objet de test', 'La démo le saisit d\'un côté et le dépose de l\'autre.'));
        var posCubeA = new THREE.Vector3(), posCubeB = new THREE.Vector3();
        var anneau = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 40), new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0.9, toneMapped: false, side: THREE.DoubleSide }));
        anneau.rotation.x = -Math.PI / 2; anneau.visible = false; s.scene.add(anneau);

        // ----- Raspberry Pi détaillé -----
        var pi = new THREE.Group(); pi.position.set(2.9, 0, -1.4); pi.rotation.y = -0.35; s.scene.add(pi);
        var carteVerte = boite(1.7, 0.06, 1.12, 0x1f7a3f, { roughness: 0.6 }, 0.025); carteVerte.position.y = 0.14; pi.add(carteVerte);
        [[-0.72, -0.48], [0.72, -0.48], [-0.72, 0.48], [0.72, 0.48]].forEach(function (p) {
            var pied = cylindre(0.045, 0.12, 0xb0b5bd, METAL, 12); pied.position.set(p[0], 0.06, p[1]); pi.add(pied);
        });
        var soc = boite(0.34, 0.05, 0.34, 0xb7bcc5, METAL, 0.02); soc.position.set(-0.2, 0.2, 0.02); pi.add(soc);
        var ram = boite(0.3, 0.04, 0.24, 0x14171c, null, 0.01); ram.position.set(0.18, 0.19, 0.02); pi.add(ram);
        var picots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.16, 0.022), mat(0xd4b45a, METAL), 40), mp = new THREE.Matrix4();
        for (var k = 0; k < 40; k++) { mp.setPosition(-0.62 + (k % 20) * 0.058, 0.26, -0.5 + Math.floor(k / 20) * 0.058); picots.setMatrixAt(k, mp); }
        pi.add(picots);
        var gpioBase = boite(1.18, 0.08, 0.12, 0x111111); gpioBase.position.set(-0.07, 0.21, -0.47); pi.add(gpioBase);
        var usb = boite(0.34, 0.3, 0.28, 0xc0c4cc, METAL, 0.02); usb.position.set(0.72, 0.31, 0.25); pi.add(usb);
        var usb2 = usb.clone(); usb2.position.z = -0.08; pi.add(usb2);
        var eth = boite(0.32, 0.26, 0.3, 0xc0c4cc, METAL, 0.02); eth.position.set(0.72, 0.3, -0.38); pi.add(eth);
        var hdmi = boite(0.14, 0.06, 0.16, 0xc0c4cc, METAL); hdmi.position.set(-0.3, 0.2, 0.55); pi.add(hdmi);
        var hdmi2 = hdmi.clone(); hdmi2.position.x = 0.0; pi.add(hdmi2);
        var ledPi = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: 0x3ddc84, toneMapped: false }));
        ledPi.position.set(-0.78, 0.2, 0.42); pi.add(ledPi);
        var haloPi = halo(0x3ddc84, 0.24); haloPi.position.copy(ledPi.position); haloPi.material.opacity = 0.2; pi.add(haloPi);
        etiqueter(pi, 'Raspberry Pi', 'Fait tourner le serveur en C : il attend la connexion du téléphone sur le port TCP 17001 puis commande les servos avec pigpio.');

        var cheminCable = new THREE.CatmullRomCurve3([
            new THREE.Vector3(2.72, 0.32, -1.78), new THREE.Vector3(2.0, 0.06, -1.7),
            new THREE.Vector3(0.9, 0.05, -1.25), new THREE.Vector3(0.25, 0.45, -0.95)
        ]);
        var cable = ombre(new THREE.Mesh(new THREE.TubeGeometry(cheminCable, 50, 0.045, 10), mat(0x2b2f3a, { roughness: 0.75 })));
        s.scene.add(etiqueter(cable, 'Câbles de commande', 'Transportent les signaux PWM du Raspberry Pi vers chaque servo.'));

        // ----- Téléphone -----
        var etat = { base: 0, epaule: 20, coude: 45, pince: 40 };
        var plages = { base: [-90, 90], epaule: [-10, 85], coude: [0, 140], pince: [0, 100] };
        var tel = new THREE.Group(); tel.position.set(3.3, 0.02, 1.6); tel.rotation.set(0, -0.6, 0); s.scene.add(tel);
        var coque = boite(0.95, 0.08, 1.9, 0x23262e, { roughness: 0.3, metalness: 0.5 }, 0.035); coque.position.y = 0.04; tel.add(coque);
        var ecranTel = texteTexture(function (c, l, h) {
            c.fillStyle = '#f6f8fc'; c.fillRect(0, 0, l, h);
            c.fillStyle = '#0e1e3a'; c.font = 'bold 26px sans-serif'; c.fillText('Bras robot', 24, 52);
            c.font = '19px sans-serif'; c.fillStyle = '#5d6b82'; c.fillText('Connecté au Raspberry Pi', 24, 84);
            var noms = ['Base', 'Épaule', 'Coude', 'Pince'], cles = ['base', 'epaule', 'coude', 'pince'];
            cles.forEach(function (k, i) {
                var y = 150 + i * 92;
                c.fillStyle = '#0e1e3a'; c.font = 'bold 22px sans-serif'; c.fillText(noms[i], 24, y);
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
        ecran.rotation.x = -Math.PI / 2; ecran.position.y = 0.085; tel.add(ecran);
        etiqueter(tel, 'Téléphone', 'Interface à curseurs : chaque déplacement envoie un ordre au Raspberry Pi par le réseau.');

        repere(s, tel, 'Téléphone', 0.35);
        repere(s, pi, 'Raspberry Pi (serveur C)', 0.6);
        repere(s, servos.base, 'Servo 1 · base', 0.75);
        repere(s, servos.epaule, 'Servo 2 · épaule', 0.6);
        repere(s, servos.coude, 'Servo 3 · coude', 0.6);
        repere(s, servos.pince, 'Servo 4 · pince', 0.7);

        // Paquets de données : onde Wi-Fi puis câble
        var cheminOnde = new THREE.QuadraticBezierCurve3(new THREE.Vector3(3.3, 0.2, 1.6), new THREE.Vector3(3.4, 1.9, 0.2), new THREE.Vector3(2.9, 0.35, -1.4));
        var paquets = [], geoPaquet = new THREE.SphereGeometry(0.06, 14, 12), matPaquet = new THREE.MeshBasicMaterial({ color: SIGNAL, toneMapped: false });
        function envoyerPaquet() {
            if (paquets.length > 14) return;
            var g = new THREE.Group();
            g.add(new THREE.Mesh(geoPaquet, matPaquet));
            g.add(halo(SIGNAL, 0.45));
            s.scene.add(g);
            paquets.push({ m: g, t: 0 });
        }
        var dernierEnvoi = 0;

        // ----- Commandes -----
        var dernierServo = 'base', eclat = {}, curseurs = {};
        var msg = document.getElementById('bras-message');
        function message(t) { if (msg) msg.textContent = t; }
        ['base', 'epaule', 'coude', 'pince'].forEach(function (nom) {
            var c = document.getElementById('bras-' + nom), v = document.getElementById('bras-' + nom + '-valeur');
            if (!c) return;
            curseurs[nom] = { input: c, sortie: v };
            c.value = etat[nom];
            c.addEventListener('input', function () {
                arreterMouvements(); etat[nom] = +c.value; dernierServo = nom; eclat[nom] = 1; majInterface();
                var t = performance.now();
                if (t - dernierEnvoi > 90) { envoyerPaquet(); dernierEnvoi = t; }
            });
        });

        var scope = document.getElementById('bras-pwm'), scopeTxt = document.getElementById('bras-pwm-texte');
        function largeurImpulsion(nom) { var p = plages[nom]; return 1000 + (etat[nom] - p[0]) / (p[1] - p[0]) * 1000; }
        function dessinerPWM() {
            if (!scope) return;
            var c = scope.getContext('2d'), l = scope.width, h = scope.height;
            c.fillStyle = '#0b1424'; c.fillRect(0, 0, l, h);
            c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
            for (var x = 0; x <= 10; x++) { c.beginPath(); c.moveTo(x * l / 10, 0); c.lineTo(x * l / 10, h); c.stroke(); }
            for (var y = 0; y <= 4; y++) { c.beginPath(); c.moveTo(0, y * h / 4); c.lineTo(l, y * h / 4); c.stroke(); }
            var us = largeurImpulsion(dernierServo), periode = l / 2, haut = h * 0.25, bas = h * 0.8;
            c.strokeStyle = '#22c3e6'; c.lineWidth = 2.2; c.shadowColor = '#22c3e6'; c.shadowBlur = 6; c.beginPath(); c.moveTo(0, bas);
            for (var k = 0; k < 2; k++) { var x0 = k * periode + 6, x1 = x0 + periode * us / 20000; c.lineTo(x0, bas); c.lineTo(x0, haut); c.lineTo(x1, haut); c.lineTo(x1, bas); }
            c.lineTo(l, bas); c.stroke(); c.shadowBlur = 0;
            c.fillStyle = 'rgba(214,226,251,0.75)'; c.font = '13px sans-serif';
            c.fillText((us / 1000).toFixed(2).replace('.', ',') + ' ms', 10, haut - 8);
            c.fillText('période 20 ms', periode + 10, h - 6);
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
            ecranTel.dessiner(); dessinerPWM();
        }
        function appliquer() {
            base.rotation.y = rad(etat.base);
            epaule.rotation.x = -rad(etat.epaule);
            coude.rotation.x = -rad(etat.coude);
            doigts.forEach(function (d) { d.pivot.rotation.z = -d.cote * rad(2 + etat.pince * 0.28); });
        }

        // Mouvement doux vers une pose cible (démo et clic)
        var mouvement = null, demo = null;
        var bDemo = document.getElementById('bras-demo');
        function allerVers(pose, duree, fin) { mouvement = { depart: Object.assign({}, etat), cible: pose, t: 0, d: reduit ? 0.2 : duree, fin: fin }; }
        function arreterMouvements() { mouvement = null; demo = null; if (bDemo) bDemo.textContent = 'Lancer la démo'; anneau.visible = false; }

        // Cinématique inverse (longueurs du modèle) : clic sur le bureau
        var L1 = 1.9, L2 = 1.55 + 0.62, HAUTEUR_EPAULE = 0.28 + 0.85;
        function poseVers(pointMonde) {
            var point = groupeBras.worldToLocal(pointMonde.clone());
            var x = point.x, z = point.z;
            var beta = Math.atan2(-x, -z) * 180 / Math.PI;
            if (beta < -90 || beta > 90) return null;
            var r = Math.sqrt(x * x + z * z), hh = point.y + 0.12 - HAUTEUR_EPAULE;
            var d = Math.sqrt(r * r + hh * hh);
            if (d > L1 + L2 - 0.02 || d < Math.abs(L1 - L2) + 0.05) return null;
            var g = Math.acos((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2));
            var th = Math.atan2(r, hh) - Math.atan2(L2 * Math.sin(g), L1 + L2 * Math.cos(g));
            var ep = th * 180 / Math.PI, co = g * 180 / Math.PI;
            if (ep < plages.epaule[0] || ep > plages.epaule[1] || co < plages.coude[0] || co > plages.coude[1]) return null;
            return { base: beta, epaule: ep, coude: co, pince: 100 };
        }
        surClic(s, [bureau], function (t) {
            if (!t.length) return;
            var p = t[0].point;
            arreterMouvements();
            var pose = poseVers(p);
            anneau.position.set(p.x, 0.012, p.z); anneau.visible = true;
            if (!pose) {
                anneau.material.color.setHex(0xe0533d);
                var loc = groupeBras.worldToLocal(p.clone()), dist = Math.sqrt(loc.x * loc.x + loc.z * loc.z);
                message(loc.z > 0.2 && Math.abs(loc.x) < dist * 0.98 ? 'Le bras ne peut pas aller derrière lui : cliquez devant ou sur les côtés.' : dist < 1.3 ? 'Point trop près du socle : le coude ne peut pas se plier davantage.' : 'Point trop loin : il dépasse la longueur du bras.');
                return;
            }
            anneau.material.color.setHex(SIGNAL);
            message('Le bras va au point cliqué : base ' + Math.round(pose.base) + '°, épaule ' + Math.round(pose.epaule) + '°, coude ' + Math.round(pose.coude) + '°.');
            for (var i = 0; i < 4; i++) setTimeout(envoyerPaquet, i * 120);
            allerVers(pose, 1.4, function () { setTimeout(function () { anneau.visible = false; }, 900); });
        });

        // Démo : saisir le cube à gauche, le déposer à droite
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
        function etapeDemo() {
            if (!demo) return;
            demo.i++;
            if (demo.i >= sequence.length) { arreterMouvements(); message('Démo terminée. Cliquez sur le bureau pour envoyer le bras vers un point.'); return; }
            var p = sequence[demo.i];
            allerVers(p, 1.05, function () {
                if (p.prendre) poignet.attach(cube);
                if (p.lacher) { s.scene.attach(cube); cube.position.copy(posCubeB); cube.rotation.set(0, rad(55), 0); }
                etapeDemo();
            });
        }
        if (bDemo) bDemo.addEventListener('click', function () {
            if (demo) { arreterMouvements(); return; }
            arreterMouvements();
            s.scene.attach(cube); cube.position.copy(posCubeA); cube.rotation.set(0, 0, 0);
            demo = { i: 0 };
            bDemo.textContent = 'Arrêter la démo';
            message('Démo : le bras saisit le cube rouge et le dépose de l\'autre côté.');
            allerVers(sequence[0], 0.6, etapeDemo);
        });
        var bReset = document.getElementById('bras-reset');
        if (bReset) bReset.addEventListener('click', function () {
            arreterMouvements();
            s.scene.attach(cube); cube.position.copy(posCubeA); cube.rotation.set(0, 0, 0);
            allerVers(sequence[0], 0.6);
            message('');
        });
        basculerReperes(s, document.getElementById('bras-reperes'));

        // Positions de saisie calculées depuis la pose du bras
        (function () {
            var sauve = Object.assign({}, etat);
            [[-50, posCubeA], [55, posCubeB]].forEach(function (p) {
                etat.base = p[0]; etat.epaule = 56; etat.coude = 86; appliquer();
                groupeBras.updateMatrixWorld(true);
                poignet.localToWorld(p[1].set(0, 0.62, 0)); p[1].y = 0.17;
            });
            etat = sauve; appliquer();
            cube.position.copy(posCubeA);
        })();
        majInterface(); majFils();
        aInfo.push(groupeBras, pi, tel, cable, cube, bureau);
        infobulles(s, zoneBras, aInfo);

        var horloge = new THREE.Clock(), compteFils = 0;
        (function boucle() {
            requestAnimationFrame(boucle);
            var dt = Math.min(horloge.getDelta(), 0.05);
            if (!s.estVisible()) return;
            var bouge = false;
            if (mouvement) {
                mouvement.t += dt / mouvement.d;
                var e = lisse(Math.min(mouvement.t, 1));
                ['base', 'epaule', 'coude', 'pince'].forEach(function (n) {
                    var avant = etat[n];
                    etat[n] = mouvement.depart[n] + (mouvement.cible[n] - mouvement.depart[n]) * e;
                    if (Math.abs(etat[n] - avant) > 0.05) { eclat[n] = 1; dernierServo = n; }
                });
                if (Math.random() < 0.2) envoyerPaquet();
                majInterface();
                bouge = true;
                if (mouvement.t >= 1) { var fin = mouvement.fin; mouvement = null; if (fin) fin(); }
            }
            appliquer();
            if (bouge || Object.keys(eclat).some(function (n) { return eclat[n] > 0; })) { if (++compteFils % 3 === 0) majFils(); }
            Object.keys(servos).forEach(function (n) {
                var m = servos[n].userData.materiau;
                eclat[n] = Math.max(0, (eclat[n] || 0) - dt * 1.8);
                m.emissive.setHex(SIGNAL);
                m.emissiveIntensity = eclat[n] * 0.55;
            });
            var activite = 0;
            for (var i = paquets.length - 1; i >= 0; i--) {
                var p = paquets[i];
                p.t += dt * 1.6;
                if (p.t < 1) p.m.position.copy(cheminOnde.getPoint(p.t));
                else if (p.t < 2) { p.m.position.copy(cheminCable.getPoint(p.t - 1)); activite = 1; }
                else { s.scene.remove(p.m); paquets.splice(i, 1); }
            }
            haloPi.material.opacity = activite ? 0.95 : 0.2;
            if (anneau.visible) { var kk = 1 + 0.12 * Math.sin(performance.now() / 160); anneau.scale.set(kk, kk, kk); }
            s.rendre(dt);
        })();
    })();

    /* =========================================================
       2. CARTE AUDIO STM32 — PROJET TNS
       ========================================================= */
    var zoneCarte = document.getElementById('scene-carte');
    if (zoneCarte) (function () {
        var s = creerScene(zoneCarte, [0.2, 7.2, 6.4], [0, 0.4, 0.25], { fov: 34, min: 4, max: 14 });
        var cInfo = [];
        var Y = 0.42;
        var NOIR = 0x15181f, ARGENT = 0xc5cad3;

        // Groupes pour la vue éclatée
        var gPcb = new THREE.Group(), gComp = new THREE.Group(), gDessus = new THREE.Group();
        s.scene.add(gPcb); s.scene.add(gComp); s.scene.add(gDessus);

        // Texture du circuit imprimé : vernis rouge, pistes, vias, sérigraphie
        var texPcb = texteTexture(function (c, l, h) {
            c.fillStyle = '#9c1426'; c.fillRect(0, 0, l, h);
            var X = function (x) { return (x + 3.2) / 6.4 * l; }, Z = function (z) { return (z + 2.2) / 4.4 * h; };
            c.strokeStyle = 'rgba(255,120,130,0.05)'; c.lineWidth = 1;
            for (var gx = 0; gx < l; gx += 12) { c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, h); c.stroke(); }
            c.strokeStyle = 'rgba(214,72,86,0.95)'; c.lineCap = 'round'; c.lineJoin = 'round';
            function piste(pts, e) { c.lineWidth = e || 4; c.beginPath(); c.moveTo(X(pts[0][0]), Z(pts[0][1])); for (var i = 1; i < pts.length; i++) c.lineTo(X(pts[i][0]), Z(pts[i][1])); c.stroke(); }
            for (var b = 0; b < 16; b++) {
                var o = -0.42 + b * 0.056;
                piste([[o, -1.15], [o, -1.35 - b * 0.02], [-0.6 - b * 0.12, -1.6]], 2.5);
                piste([[0.55, -0.6 + o], [0.75 + b * 0.02, -0.6 + o], [0.95 + b * 0.05, -0.2 + o * 0.5]], 2.5);
            }
            piste([[-2.6, -1.55], [-1.75, -1.55], [-1.75, -0.3], [-0.55, -0.3]], 6);
            piste([[-2.6, 0.25], [-1.75, 0.25], [-1.75, -0.3]], 6);
            piste([[-2.6, -0.65], [-1.75, -0.65]], 6);
            piste([[-2.6, 1.1], [-1.75, 1.1], [-1.75, 0.25]], 6);
            piste([[0.55, -0.6], [1.15, -1.3], [2.1, -1.3], [2.6, -1.55]], 6);
            piste([[2.1, -1.3], [2.6, -0.65]], 6);
            piste([[2.1, -1.3], [2.1, 0.9], [2.25, 1.4]], 8);
            piste([[-1.35, 0.4], [-1.35, -0.1], [-0.6, -0.1]], 3); piste([[-0.85, 0.4], [-0.85, 0.05], [-0.5, 0.05]], 3); piste([[-0.35, 0.4], [-0.35, 0.1]], 3);
            piste([[-2.35, 1.2], [-1.6, 0.6], [-0.6, 0.3]], 3); piste([[-1.9, 1.62], [-0.9, 0.9], [-0.3, 0.2]], 3);
            c.fillStyle = '#e9c27a';
            var vias = [];
            for (var v = 0; v < 90; v++) vias.push([Math.random() * l, Math.random() * h]);
            vias.forEach(function (p) { c.beginPath(); c.arc(p[0], p[1], 3.2, 0, 7); c.fill(); });
            c.fillStyle = '#5a0b16';
            vias.forEach(function (p) { c.beginPath(); c.arc(p[0], p[1], 1.3, 0, 7); c.fill(); });
            c.fillStyle = 'rgba(255,255,255,0.88)'; c.font = 'bold 22px monospace';
            [['U1', 0.6, -1.15], ['J1', -2.6, -1.95], ['J2', -2.95, -0.95], ['J3', -2.85, 0.6], ['MK1', -2.75, 1.5], ['U2', -1.75, -0.6], ['U3', -1.1, -0.6], ['SW1', 1.0, -1.85], ['LS1', 2.0, 0.85], ['RV1', -1.5, 1.8], ['RV2', -1.0, 1.8], ['RV3', -0.5, 1.8], ['J5', 2.75, -1.95], ['J6', 2.7, -0.95], ['USB', 2.7, 1.3]].forEach(function (e) { c.fillText(e[0], X(e[1]), Z(e[2])); });
            c.font = 'bold 26px sans-serif'; c.fillText('CARTE AUDIO STM32  ·  GEII BORDEAUX', X(-1.6), Z(2.12));
            c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 2;
            c.strokeRect(X(-0.6), Z(-1.2), X(0.6) - X(-0.6), Z(0) - Z(-1.2));
        }, 2048, 1408);
        texPcb.dessiner();
        var matTranche = mat(0x5e0c18, { roughness: 0.7 });
        var pcb = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.1, 4.4), [matTranche, matTranche, new THREE.MeshStandardMaterial({ map: texPcb.tex, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.7 }), matTranche, matTranche, matTranche]);
        ombre(pcb); pcb.position.y = Y - 0.05; gPcb.add(pcb);
        [[-3.0, -2.0], [3.0, -2.0], [-3.0, 2.0], [3.0, 2.0]].forEach(function (p) {
            var pied = cylindre(0.12, 0.32, 0x22252c, { roughness: 0.6 }); pied.position.set(p[0], 0.16, p[1]); gPcb.add(pied);
            var entretoise = cylindre(0.07, 0.68, 0xd9dde3, METAL, 6); entretoise.position.set(p[0], Y + 0.34, p[1]); gComp.add(entretoise);
        });
        etiqueter(pcb, 'Circuit imprimé', 'Carte double face développée au département GEII. Les pistes relient chaque étage de la chaîne audio.');
        cInfo.push(pcb);

        // Plaque en plexiglas sérigraphiée
        var serigraphie = texteTexture(function (c, l, h) {
            c.clearRect(0, 0, l, h);
            c.strokeStyle = 'rgba(80,120,160,0.92)'; c.fillStyle = 'rgba(80,120,160,0.92)'; c.lineWidth = 5;
            var X = function (x) { return (x + 3.2) / 6.4 * l; }, Z = function (z) { return (z + 2.2) / 4.4 * h; };
            function trait(pts) { c.beginPath(); c.moveTo(X(pts[0][0]), Z(pts[0][1])); for (var i = 1; i < pts.length; i++) c.lineTo(X(pts[i][0]), Z(pts[i][1])); c.stroke(); }
            trait([[-2.55, -1.55], [-1.75, -1.55], [-1.75, -0.3]]); trait([[-2.55, -0.65], [-1.75, -0.65]]);
            trait([[-2.55, 0.25], [-1.75, 0.25], [-1.75, -0.3]]); trait([[-2.55, 1.1], [-1.75, 1.1], [-1.75, 0.25]]);
            trait([[-1.75, -0.3], [-1.05, -0.3], [-0.55, -0.6]]);
            trait([[0.55, -0.6], [1.1, -1.35], [2.0, -1.35], [2.6, -1.55]]); trait([[2.0, -1.35], [2.6, -0.65]]); trait([[2.0, -1.35], [2.0, 0.9], [2.25, 1.15]]);
            c.font = 'bold 34px sans-serif';
            c.fillText('GND', X(-1.5), Z(-1.85)); c.fillText('GND', X(1.7), Z(-1.85)); c.fillText('20k  4k  Off', X(0.75), Z(-1.85));
            c.font = 'bold 30px sans-serif'; c.fillText('PB12', X(-3.05), Z(1.5)); c.fillText('PB13', X(-3.05), Z(1.72)); c.fillText('RESET', X(0.25), Z(2.08));
            c.font = 'bold 120px sans-serif'; c.fillStyle = 'rgba(80,120,160,0.7)'; c.fillText('ST', X(-0.42), Z(0.65));
            c.strokeRect(X(0.6), Z(-0.25), X(2.0) - X(0.6), Z(0.75) - Z(-0.25));
        }, 1280, 880);
        serigraphie.dessiner();
        var plaque = new THREE.Mesh(geoBoite(6.4, 0.05, 4.4, 0.02), new THREE.MeshPhysicalMaterial({ color: 0xeef5ff, transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4, depthWrite: false }));
        plaque.position.y = Y + 0.68; gDessus.add(plaque);
        var aretes = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(6.4, 0.05, 4.4)), new THREE.LineBasicMaterial({ color: 0xbfd9ff, transparent: true, opacity: 0.55 }));
        aretes.position.copy(plaque.position); gDessus.add(aretes);
        var calque = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.4), new THREE.MeshBasicMaterial({ map: serigraphie.tex, transparent: true, depthWrite: false }));
        calque.rotation.x = -Math.PI / 2; calque.position.y = Y + 0.71; gDessus.add(calque);
        etiqueter(plaque, 'Plaque en plexiglas', 'Protège la carte et porte le synoptique sérigraphié de la chaîne audio.');

        // Composants CMS décoratifs
        var cms = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.05, 0.07), mat(0x23282f, { roughness: 0.5 }), 90), m4 = new THREE.Matrix4();
        var cmsCuivre = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.045, 0.06), mat(0xc9a067, METAL), 40);
        for (var i = 0; i < 130; i++) {
            var x = -2.6 + Math.random() * 5.2, z = -1.9 + Math.random() * 3.8;
            if (Math.abs(x) < 0.8 && Math.abs(z + 0.6) < 0.8) z += 1.6;
            m4.makeRotationY(Math.random() < 0.5 ? 0 : Math.PI / 2); m4.setPosition(x, Y + 0.025, z);
            if (i < 90) cms.setMatrixAt(i, m4); else cmsCuivre.setMatrixAt(i - 90, m4);
        }
        cms.castShadow = true; gComp.add(cms); gComp.add(cmsCuivre);

        function poser(objet, x, z, h) { objet.position.set(x, Y + (h || 0), z); gComp.add(objet); cInfo.push(objet); return objet; }

        // ----- Entrées -----
        var bt = new THREE.Group();
        var btCarte = boite(0.75, 0.06, 0.48, 0x1d4fa8, null, 0.02); btCarte.position.y = 0.06; bt.add(btCarte);
        var btPuce = boite(0.32, 0.05, 0.3, 0xb9bec7, METAL, 0.01); btPuce.position.set(0.1, 0.11, 0); bt.add(btPuce);
        var antenne = boite(0.12, 0.02, 0.4, 0xd4b45a, METAL); antenne.position.set(-0.28, 0.1, 0); bt.add(antenne);
        poser(etiqueter(bt, 'Entrée Bluetooth', 'Reçoit le son d\'un téléphone sans fil. Passe par un préampli réglable.'), -2.6, -1.55);
        function connecteurBNC() {
            var g = new THREE.Group();
            var corps = cylindre(0.2, 0.36, ARGENT, METAL); corps.rotation.z = Math.PI / 2; g.add(corps);
            var bague = cylindre(0.25, 0.08, ARGENT, METAL); bague.rotation.z = Math.PI / 2; bague.position.x = 0.1; g.add(bague);
            var ergot = boite(0.05, 0.05, 0.08, ARGENT, METAL); ergot.position.set(-0.08, 0.21, 0); g.add(ergot);
            var ame = cylindre(0.05, 0.38, 0xe0c27a, METAL, 12); ame.rotation.z = Math.PI / 2; g.add(ame);
            var socleB = boite(0.42, 0.36, 0.42, NOIR, null, 0.03); socleB.position.x = 0.32; g.add(socleB);
            return g;
        }
        function connecteurJack() {
            var g = new THREE.Group();
            var corps = boite(0.5, 0.38, 0.5, NOIR, { roughness: 0.45 }, 0.04); g.add(corps);
            var col = cylindre(0.14, 0.1, NOIR); col.rotation.z = Math.PI / 2; col.position.x = -0.28; g.add(col);
            var trou = cylindre(0.08, 0.12, 0x555a62, METAL, 16); trou.rotation.z = Math.PI / 2; trou.position.x = -0.29; g.add(trou);
            return g;
        }
        var bnc = poser(etiqueter(connecteurBNC(), 'Entrée BNC (GBF)', 'Pour un générateur basse fréquence, par exemple un sinus de 500 Hz pour les essais.'), -2.95, -0.65, 0.22);
        var jack = poser(etiqueter(connecteurJack(), 'Entrée jack', 'C\'est ici qu\'on branche le téléphone qui joue la musique à traiter.'), -2.85, 0.25, 0.19);
        var gMicro = new THREE.Group();
        var micro = cylindre(0.24, 0.22, 0x2a2d35); micro.position.y = 0.11; gMicro.add(micro);
        var grille = cylindre(0.2, 0.02, 0x8a909c, METAL); grille.position.y = 0.23; gMicro.add(grille);
        poser(etiqueter(gMicro, 'Micro', 'Capte la voix, puis passe par son préampli.'), -2.75, 1.1);

        var ledsEntree = [];
        [-1.55, -0.65, 0.25, 1.1].forEach(function (z) {
            var g = new THREE.Group();
            var led = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), new THREE.MeshStandardMaterial({ color: 0x3a2a12, emissive: 0x000000, roughness: 0.25 }));
            g.add(led);
            var h = halo(0xffb02e, 0.6); h.visible = false; g.add(h);
            poser(etiqueter(g, 'LED de l\'entrée', 'S\'allume quand cette entrée est choisie avec BP_UP.'), -2.15, z, 0.06);
            ledsEntree.push({ led: led, halo: h });
        });

        function molette(x, z, titre, texte) {
            var g = new THREE.Group();
            var axe = cylindre(0.08, 0.65, 0x9aa0aa, METAL); axe.position.y = 0.32; g.add(axe);
            var tete = cylindre(0.2, 0.18, 0x111318, { roughness: 0.4 }, 24); tete.position.y = 0.78; g.add(tete);
            var jupe = cylindre(0.23, 0.04, 0x2a2d35, { roughness: 0.5 }, 24); jupe.position.y = 0.7; g.add(jupe);
            var rep = boite(0.04, 0.02, 0.15, 0xffffff); rep.position.set(0, 0.88, -0.08); g.add(rep);
            return poser(etiqueter(g, titre, texte), x, z);
        }
        molette(-2.0, -1.15, 'Volume Bluetooth', 'Règle le niveau du préampli de l\'entrée Bluetooth.');
        molette(-2.0, 0.65, 'Volume jack', 'Règle le niveau du préampli de l\'entrée jack.');

        function puce(l, p, titre, texte, x, z, n) {
            var g = new THREE.Group();
            var corps = boite(l, 0.08, p, NOIR, { roughness: 0.5 }, 0.01); corps.position.y = 0.04; g.add(corps);
            for (var k = 0; k < n; k++) {
                [-1, 1].forEach(function (cote) {
                    var b = boite(0.03, 0.02, 0.08, 0xc9ced6, METAL);
                    b.position.set(-l / 2 + (k + 0.5) * l / n, 0.01, cote * (p / 2 + 0.03)); g.add(b);
                });
            }
            var point = cylindre(0.025, 0.01, 0x666b73, null, 10); point.position.set(-l / 2 + 0.07, 0.085, -p / 2 + 0.07); g.add(point);
            return poser(etiqueter(g, titre, texte), x, z);
        }
        var mux = puce(0.42, 0.3, 'Multiplexeur MAX4614', 'Sélectionne l\'entrée à traiter (jack, GBF, micro ou Bluetooth) selon BP_UP.', -1.6, -0.3, 4);
        var aaf = puce(0.55, 0.36, 'Filtres anti-repliement', 'Coupent au-dessus de la moitié de la fréquence d\'échantillonnage : 8,1 kHz ou 44,1 kHz selon la voie.', -1.0, -0.3, 5);
        puce(0.36, 0.26, 'Ampli 1 W', 'Amplifie le signal pour le haut-parleur.', 1.75, 1.05, 3);
        puce(0.4, 0.28, 'Préampli casque', 'Adapte le signal pour la sortie casque.', 2.15, -0.25, 3);

        // STM32F413 avec marquage sur le boîtier
        var marquage = texteTexture(function (c, l, h) {
            c.fillStyle = '#1b1f27'; c.fillRect(0, 0, l, h);
            c.fillStyle = 'rgba(220,226,235,0.85)'; c.font = 'bold 34px sans-serif'; c.fillText('ST', 20, 52);
            c.font = '22px monospace'; c.fillText('STM32F413', 20, 104); c.fillText('RGT6', 20, 134); c.fillText('ARM Cortex-M4', 20, 196);
            c.beginPath(); c.arc(l - 34, h - 34, 10, 0, 7); c.fillStyle = 'rgba(120,126,135,0.9)'; c.fill();
        }, 256, 256);
        marquage.dessiner();
        var mcu = new THREE.Group();
        var mcuCorps = ombre(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.1, 1.0), [mat(0x1b1f27), mat(0x1b1f27), new THREE.MeshStandardMaterial({ map: marquage.tex, roughness: 0.55 }), mat(0x1b1f27), mat(0x1b1f27), mat(0x1b1f27)]));
        mcuCorps.position.y = 0.05; mcu.add(mcuCorps);
        var broches = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.02, 0.1), mat(0xc9ced6, METAL), 64), mb = new THREE.Matrix4();
        for (var bb = 0; bb < 16; bb++) {
            var d = -0.42 + bb * 0.056;
            mb.makeRotationY(0); mb.setPosition(d, 0.01, -0.55); broches.setMatrixAt(bb, mb);
            mb.setPosition(d, 0.01, 0.55); broches.setMatrixAt(16 + bb, mb);
            mb.makeRotationY(Math.PI / 2); mb.setPosition(-0.55, 0.01, d); broches.setMatrixAt(32 + bb, mb);
            mb.setPosition(0.55, 0.01, d); broches.setMatrixAt(48 + bb, mb);
        }
        mcu.add(broches);
        poser(etiqueter(mcu, 'Microcontrôleur STM32F413', 'Le cœur de la carte : il convertit le son (ADC 12 bits), applique écho ou filtre en temps réel, puis le restitue (DAC 12 bits).'), 0, -0.6);
        var quartz = boite(0.32, 0.1, 0.14, ARGENT, METAL, 0.05); poser(etiqueter(quartz, 'Quartz', 'Donne l\'horloge précise du microcontrôleur.'), 0.0, 0.15, 0.05);

        var commut = new THREE.Group();
        var commutCorps = boite(0.9, 0.22, 0.32, 0x22252c, null, 0.03); commutCorps.position.y = 0.11; commut.add(commutCorps);
        var levier = boite(0.14, 0.42, 0.14, 0xe9ecf1, null, 0.03); levier.position.set(-0.3, 0.4, 0); commut.add(levier);
        commut.userData.bouton = 'commutateur';
        poser(etiqueter(commut, 'Commutateur de filtre de sortie', 'Choisit le filtre analogique après le DAC : passe-bas 20 kHz, 4 kHz, ou aucun filtre. Cliquez pour le basculer.'), 1.15, -1.55);

        var oled = texteTexture(function () {}, 512, 256);
        var cadreOled = boite(1.55, 0.14, 1.0, 0x0b0d12, { roughness: 0.3 }, 0.03); poser(cadreOled, 1.3, 0.25, 0.07);
        etiqueter(cadreOled, 'Écran OLED', 'Affiche la fonction, l\'entrée et les réglages des potentiomètres.');
        var vitre = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.72), new THREE.MeshBasicMaterial({ map: oled.tex, toneMapped: false }));
        vitre.rotation.x = -Math.PI / 2; vitre.position.set(1.3, Y + 0.145, 0.22); gComp.add(vitre);

        var curseurs3d = [];
        var nomsPot = ['Potentiomètre P1', 'Potentiomètre P2', 'Potentiomètre P3'];
        var rolesPot = ['Volume de sortie (gain K de 0 à 1).', 'Gain de l\'écho a (0,2 à 0,9), ou fréquence de coupure du filtre (20 kHz à 20 Hz, échelle logarithmique).', 'Retard de l\'écho, de 0,1 s à 1 s.'];
        [-1.35, -0.85, -0.35].forEach(function (x, k) {
            var rail = boite(0.16, 0.12, 1.3, 0x1c1f26, null, 0.04); poser(rail, x, 1.05, 0.06);
            var fente = boite(0.04, 0.01, 1.15, 0x050608); fente.position.set(x, Y + 0.125, 1.05); gComp.add(fente);
            var g = new THREE.Group();
            var tige = boite(0.05, 0.6, 0.05, 0x9aa0aa, METAL); tige.position.y = 0.3; g.add(tige);
            var tete = boite(0.26, 0.16, 0.16, k === 1 ? COBALT : 0x2b2f38, { roughness: 0.45 }, 0.04); tete.position.y = 0.72; g.add(tete);
            poser(etiqueter(g, nomsPot[k], rolesPot[k]), x, 1.05);
            curseurs3d.push(g);
        });

        var positions = { haut: [-2.35, 1.2], gauche: [-2.8, 1.62], droite: [-1.9, 1.62], bas: [-2.35, 2.02] };
        var roles = { haut: 'BP_UP : choisit l\'entrée (jack, GBF, micro, Bluetooth).', gauche: 'BP_LEFT : choisit la fonction (notes, restitution, écho, filtres).', droite: 'BP_RIGHT : active un timer (4, 3 ou 2).', bas: 'BP_DOWN : joue la note suivante (Do, Ré, Mi…).' };
        var boutons3d = {};
        Object.keys(positions).forEach(function (nom) {
            var p = positions[nom], g = new THREE.Group();
            var socleBp = boite(0.36, 0.14, 0.36, 0x2b2f38, null, 0.03); socleBp.position.y = 0.07; g.add(socleBp);
            var tige = cylindre(0.11, 0.62, 0x101216, { roughness: 0.4 }); tige.position.y = 0.45; g.add(tige);
            var cap = cylindre(0.13, 0.06, COBALT, { roughness: 0.3, metalness: 0.2 }); cap.position.y = 0.78; g.add(cap);
            g.userData.bouton = nom;
            poser(etiqueter(g, 'Bouton ' + roles[nom].split(' :')[0], roles[nom].split(' : ')[1] + ' Cliquez pour appuyer.'), p[0], p[1]);
            boutons3d[nom] = g;
        });
        var reset = boite(0.22, 0.12, 0.22, 0xd23b3b, null, 0.03); poser(etiqueter(reset, 'Bouton RESET', 'Redémarre le microcontrôleur.'), 0.5, 1.95, 0.06);

        var bncS = connecteurBNC(); bncS.rotation.y = Math.PI; poser(etiqueter(bncS, 'Sortie BNC', 'Pour visualiser le signal du DAC à l\'oscilloscope.'), 2.95, -1.55, 0.22);
        var casque = connecteurJack(); casque.rotation.y = Math.PI; poser(etiqueter(casque, 'Sortie casque', 'Sortie préamplifiée pour un casque.'), 2.85, -0.65, 0.19);
        molette(2.3, 0.65, 'Volume haut-parleur', 'Règle l\'ampli 1 W du haut-parleur.');
        var hp = new THREE.Group();
        var saladier = cylindre(0.64, 0.22, 0x15171c, { roughness: 0.45, metalness: 0.4 }, 48); saladier.position.y = 0.11; hp.add(saladier);
        var suspension = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.045, 10, 48), mat(0x1e2026, { roughness: 0.9 }));
        suspension.rotation.x = Math.PI / 2; suspension.position.y = 0.23; hp.add(suspension);
        var membrane = ombre(new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.16, 48, 1, true), mat(0x2c2f37, { roughness: 0.85, side: THREE.DoubleSide })));
        membrane.rotation.x = Math.PI; membrane.position.y = 0.2; hp.add(membrane);
        var dome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x454a55, { roughness: 0.35, metalness: 0.3 }));
        dome.position.y = 0.2; hp.add(dome);
        poser(etiqueter(hp, 'Haut-parleur', 'Restitue le son traité, via l\'ampli de 1 W. Sa membrane vibre avec le son.'), 2.25, 1.55);
        var usbC = boite(0.4, 0.18, 0.5, ARGENT, METAL, 0.04); poser(etiqueter(usbC, 'Port USB', 'Alimentation et programmation de la carte.'), 3.0, 1.65, 0.09);

        repere(s, bt, 'Bluetooth', 0.45); repere(s, bnc, 'Entrée GBF (BNC)', 0.45); repere(s, jack, 'Entrée jack', 0.45); repere(s, gMicro, 'Micro', 0.45);
        repere(s, mux, 'Multiplexeur', 0.35); repere(s, aaf, 'Anti-repliement', 0.35); repere(s, mcu, 'STM32F413', 0.4);
        repere(s, commut, 'Filtre 20k / 4k / Off', 0.6); repere(s, cadreOled, 'Écran OLED', 0.35); repere(s, hp, 'Haut-parleur', 0.5);
        repere(s, bncS, 'Sortie BNC', 0.45); repere(s, casque, 'Casque', 0.45);
        repere(s, curseurs3d[0], 'P1', 0.95); repere(s, curseurs3d[1], 'P2', 0.95); repere(s, curseurs3d[2], 'P3', 0.95);
        repere(s, boutons3d.haut, 'Boutons', 1.0);

        // ----- Trajet du signal animé -----
        var trajet = null, impulsions = [], tubeTrajet = null;
        var geoImp = new THREE.SphereGeometry(0.06, 14, 10), matImp = new THREE.MeshBasicMaterial({ color: SIGNAL, toneMapped: false });
        var ENTREE_Z = [null, 0.25, -0.65, 1.1, -1.55];
        function majTrajet() {
            var hy = Y + 0.3, pts = [];
            var interne = etatCarte.fonction === 1 || etatCarte.fonction === 2;
            if (!interne && etatCarte.entree > 0) {
                var z = ENTREE_Z[etatCarte.entree];
                pts.push(new THREE.Vector3(-2.75, hy, z), new THREE.Vector3(-1.75, hy, z), new THREE.Vector3(-1.6, hy, -0.3), new THREE.Vector3(-1.0, hy, -0.3));
            }
            if (interne || etatCarte.entree > 0) {
                pts.push(new THREE.Vector3(0, hy + 0.12, -0.6), new THREE.Vector3(1.15, hy, -1.3), new THREE.Vector3(2.0, hy, -1.0), new THREE.Vector3(2.15, hy, 0.4), new THREE.Vector3(2.25, hy, 1.4));
            }
            if (tubeTrajet) { gComp.remove(tubeTrajet); tubeTrajet.geometry.dispose(); tubeTrajet = null; }
            impulsions.forEach(function (p) { gComp.remove(p.m); });
            impulsions = []; trajet = null;
            if (pts.length < 2 || etatCarte.fonction === 0) return;
            trajet = new THREE.CatmullRomCurve3(pts);
            tubeTrajet = new THREE.Mesh(new THREE.TubeGeometry(trajet, 140, 0.016, 6), new THREE.MeshBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0.35, toneMapped: false }));
            gComp.add(tubeTrajet);
            for (var k = 0; k < 7; k++) {
                var g = new THREE.Group(); g.add(new THREE.Mesh(geoImp, matImp)); g.add(halo(SIGNAL, 0.42));
                gComp.add(g); impulsions.push({ m: g, t: k / 7 });
            }
        }

        // ----- Vue éclatée -----
        var eclate = 0, eclateCible = 0;
        var bEclate = document.getElementById('carte-eclatee');
        if (bEclate) bEclate.addEventListener('click', function () {
            eclateCible = eclateCible ? 0 : 1;
            bEclate.setAttribute('aria-pressed', eclateCible ? 'true' : 'false');
            bEclate.textContent = eclateCible ? 'Vue assemblée' : 'Vue éclatée';
            if (eclateCible) s.allerCamera(new THREE.Vector3(5.2, 6.4, 8.2), new THREE.Vector3(0, 1.3, 0), 1.2);
            else s.allerCamera(new THREE.Vector3(0.2, 7.2, 6.4), new THREE.Vector3(0, 0.4, 0.25), 1.0);
        });
        basculerReperes(s, document.getElementById('carte-reperes'));

        /* ----- Logique de la carte (d'après l'énoncé du projet TNS) ----- */
        var FONCTIONS = ['Aucune fonction', 'Notes : signal carré', 'Notes : dents de scie', 'Restitution', 'Écho', 'Filtre d\'ordre 1', 'Filtre d\'ordre 2'];
        var ENTREES = ['Aucune entrée', 'Prise jack', 'GBF', 'Micro', 'Bluetooth'];
        var NOTES = [['Do', 261.63], ['Ré', 293.66], ['Mi', 329.63], ['Fa', 349.23], ['Sol', 392.0], ['La', 440.0], ['Si', 493.88], ['Do', 523.25]];
        var etatCarte = { fonction: 1, entree: 1, note: -1, timer: 0, filtreSortie: 0, message: 'Prête', pots: [0.5, 0.75, 0.33], muet: false };
        function K() { return etatCarte.pots[0]; }
        function gainEcho() { return 0.2 + etatCarte.pots[1] * 0.7; }
        function fc() { return 20000 * Math.pow(20 / 20000, etatCarte.pots[1]); }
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
            c.fillStyle = '#86e8ff'; c.font = 'bold 36px monospace'; c.fillText(sansAccent(FONCTIONS[etatCarte.fonction]), 18, 50);
            c.font = '29px monospace'; c.fillStyle = '#d8f6ff';
            c.fillText('Entree : ' + sansAccent(ENTREES[etatCarte.entree]), 18, 102);
            c.fillText(reglages(), 18, 150);
            c.fillStyle = '#86e8ff'; c.fillText(sansAccent(etatCarte.message), 18, 200);
            c.fillStyle = '#4b6b78'; c.font = '22px monospace';
            c.fillText('Filtre sortie : ' + ['20 kHz', '4 kHz', 'Off'][etatCarte.filtreSortie] + (etatCarte.timer ? '  TIM' + (5 - etatCarte.timer) : ''), 18, 240);
            oled.tex.needsUpdate = true;
        }
        function majLeds() {
            ledsEntree.forEach(function (e, k) {
                var on = etatCarte.entree === [4, 2, 1, 3][k];
                e.led.material.emissive.setHex(on ? 0xffb02e : 0x000000);
                e.led.material.emissiveIntensity = on ? 2 : 0;
                e.led.material.color.setHex(on ? 0xffc65c : 0x3a2a12);
                e.halo.visible = on;
            });
        }

        /* ----- Moteur audio (Web Audio) ----- */
        var A = null;
        function audio() {
            if (A) { if (A.ctx.state === 'suspended') A.ctx.resume(); return A; }
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            var ctx = new AC();
            A = { ctx: ctx };
            A.gainK = ctx.createGain();
            A.filtreAna = ctx.createBiquadFilter(); A.filtreAna.type = 'lowpass';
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
        function creerMusique(ctx) {
            var duree = 8, fe = ctx.sampleRate, buf = ctx.createBuffer(1, duree * fe, fe), d = buf.getChannelData(0);
            var basse = [110, 110, 146.83, 130.81], melodie = [440, 523.25, 587.33, 659.25, 587.33, 523.25, 440, 392, 440, 523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 440];
            for (var n = 0; n < d.length; n++) {
                var t = n / fe, temps = t * 2, i = Math.floor(temps), frac = temps - i;
                var fm = melodie[i % 16], fb = basse[Math.floor(t / 2) % 4];
                var env = Math.exp(-frac * 3.2);
                var v = 0.32 * env * (Math.sin(2 * Math.PI * fm * t) + 0.35 * Math.sin(4 * Math.PI * fm * t) + 0.15 * Math.sin(6 * Math.PI * fm * t));
                v += 0.22 * Math.sin(2 * Math.PI * fb * t) * (0.7 + 0.3 * Math.exp(-((t * 4) % 1) * 4));
                v += 0.05 * (Math.random() * 2 - 1) * Math.exp(-((t * 4) % 1) * 40);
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
                entree.connect(somme); somme.connect(ligne); ligne.connect(boucle); boucle.connect(somme); somme.connect(A.gainK);
                A.ligne = ligne; A.boucle = boucle; chaine.push(somme, ligne, boucle);
            } else if (f === 5) {                // passe-bas d'ordre 1, discrétisation de Tustin
                var w = 2 * Math.PI * fc(), T = 1 / ctx.sampleRate, b = w * T / (2 + w * T), a1 = (w * T - 2) / (2 + w * T);
                var iir = ctx.createIIRFilter([b, b], [1, a1]);
                entree.connect(iir); iir.connect(A.gainK); chaine.push(iir);
            } else if (f === 6) {                // Butterworth d'ordre 2 (ζ = √2/2)
                var bq = ctx.createBiquadFilter(); bq.type = 'lowpass'; bq.frequency.value = fc(); bq.Q.value = Math.SQRT1_2;
                entree.connect(bq); bq.connect(A.gainK); chaine.push(bq); A.biquad = bq;
            } else entree.connect(A.gainK);
        }
        function demarrerEntree() {
            arreterSource();
            var f = etatCarte.fonction;
            if (f < 3 || etatCarte.entree === 0) return;
            if (etatCarte.entree === 3) { etatCarte.message = 'Micro non simule ici'; return; }
            if (!audio()) { etatCarte.message = 'Son indisponible'; return; }
            var ctx = A.ctx;
            if (etatCarte.entree === 2) {
                source = ctx.createOscillator(); source.type = 'sine'; source.frequency.value = 500;
                var att = ctx.createGain(); att.gain.value = 0.35; source.connect(att); chaine.push(att);
                construireTraitement(att);
            } else {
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
            if (f === 5) { clearTimeout(minuteurFiltre); minuteurFiltre = setTimeout(demarrerEntree, 120); }
        }
        function jouerNote(freq) {
            if (!audio()) { etatCarte.message = 'Son indisponible'; return; }
            var ctx = A.ctx, t = ctx.currentTime, osc = ctx.createOscillator(), env = ctx.createGain();
            osc.type = etatCarte.fonction === 1 ? 'square' : 'sawtooth'; osc.frequency.value = freq;
            env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
            env.gain.setValueAtTime(0.3, t + 0.35); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
            osc.connect(env); env.connect(A.gainK); osc.start(t); osc.stop(t + 0.62);
        }

        /* ----- Interface ----- */
        var etiquetteEtat = document.getElementById('carte-etat');
        var nomsPots = [1, 2, 3].map(function (k) { return document.getElementById('pot' + k + '-nom'); });
        var valPots = [1, 2, 3].map(function (k) { return document.getElementById('pot' + k + '-valeur'); });
        var inputsPots = [1, 2, 3].map(function (k) { return document.getElementById('pot' + k); });
        function majTextePots() {
            var f = etatCarte.fonction, filtre = f === 5 || f === 6;
            var noms = ['P1 · volume K', filtre ? 'P2 · coupure fc' : 'P2 · gain écho a', 'P3 · retard écho'];
            var vals = [K().toFixed(2).replace('.', ','), filtre ? fmtHz(fc()) : gainEcho().toFixed(2).replace('.', ','), Math.round(retard() * 1000) + ' ms'];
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
            var bm = document.getElementById('carte-muet');
            if (bm) bm.textContent = etatCarte.muet ? 'Remettre le son' : 'Couper le son';
        }
        function appuyer(nom) {
            if (boutons3d[nom]) boutons3d[nom].userData.enfonce = 0.14;
            audio();
            if (nom === 'gauche') {
                etatCarte.fonction = (etatCarte.fonction + 1) % FONCTIONS.length; etatCarte.note = -1;
                etatCarte.message = etatCarte.fonction >= 3 && etatCarte.entree === 0 ? 'Choisir une entree (BP_UP)' : 'Fonction choisie';
                demarrerEntree();
            } else if (nom === 'haut') {
                etatCarte.entree = (etatCarte.entree + 1) % ENTREES.length; etatCarte.message = 'Entree choisie'; demarrerEntree();
            } else if (nom === 'droite') {
                etatCarte.timer = (etatCarte.timer + 1) % 4;
                etatCarte.message = etatCarte.timer ? 'Timer ' + (5 - etatCarte.timer) + ' active' : 'Timers desactives';
            } else if (nom === 'bas') {
                if (etatCarte.fonction === 1 || etatCarte.fonction === 2) {
                    etatCarte.note = (etatCarte.note + 1) % NOTES.length;
                    var n = NOTES[etatCarte.note]; etatCarte.message = 'Note ' + n[0] + ' ' + Math.round(n[1]) + ' Hz'; jouerNote(n[1]);
                } else etatCarte.message = 'BP_DOWN : fonctions 1 et 2';
            }
            majTout();
        }
        document.querySelectorAll('[data-bp]').forEach(function (btn) { btn.addEventListener('click', function () { appuyer(btn.getAttribute('data-bp')); }); });
        inputsPots.forEach(function (inp, i) {
            if (!inp) return;
            inp.value = Math.round(etatCarte.pots[i] * 100);
            inp.addEventListener('input', function () { etatCarte.pots[i] = inp.value / 100; reglagesEnDirect(); majTextePots(); dessinerOled(); });
        });
        document.querySelectorAll('input[name="filtre-sortie"]').forEach(function (r) {
            r.addEventListener('change', function () { etatCarte.filtreSortie = +r.value; majSortie(); dessinerOled(); });
        });
        var bMuet = document.getElementById('carte-muet');
        if (bMuet) bMuet.addEventListener('click', function () { etatCarte.muet = !etatCarte.muet; majSortie(); majTout(); });

        surClic(s, cInfo, function (t) {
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

        var scope = document.getElementById('carte-scope');
        function dessinerScope() {
            if (!scope) return 0;
            var c = scope.getContext('2d'), l = scope.width, h = scope.height;
            c.fillStyle = '#0b1424'; c.fillRect(0, 0, l, h);
            c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1;
            for (var x = 0; x <= 10; x++) { c.beginPath(); c.moveTo(x * l / 10, 0); c.lineTo(x * l / 10, h); c.stroke(); }
            for (var y = 0; y <= 4; y++) { c.beginPath(); c.moveTo(0, y * h / 4); c.lineTo(l, y * h / 4); c.stroke(); }
            var niveau = 0;
            c.strokeStyle = '#22c3e6'; c.lineWidth = 2; c.shadowColor = '#22c3e6'; c.shadowBlur = 6; c.beginPath();
            if (A) {
                A.analyse.getFloatTimeDomainData(A.niveau);
                var debut = 0;
                for (var k = 1; k < 1024; k++) { if (A.niveau[k - 1] < 0 && A.niveau[k] >= 0) { debut = k; break; } }
                for (var j = 0; j < l; j++) {
                    var v = A.niveau[debut + Math.floor(j * 900 / l)] || 0;
                    niveau = Math.max(niveau, Math.abs(v));
                    var py = h / 2 - v * h * 0.9;
                    if (j === 0) c.moveTo(j, py); else c.lineTo(j, py);
                }
            } else { c.moveTo(0, h / 2); c.lineTo(l, h / 2); }
            c.stroke(); c.shadowBlur = 0;
            return niveau;
        }

        majTout();
        var horloge = new THREE.Clock();
        (function boucle() {
            requestAnimationFrame(boucle);
            var dt = Math.min(horloge.getDelta(), 0.05);
            if (!s.estVisible()) return;
            eclate += (eclateCible - eclate) * Math.min(1, dt * (reduit ? 30 : 4));
            gComp.position.y = eclate * 0.8;
            gDessus.position.y = eclate * 1.9;
            Object.keys(boutons3d).forEach(function (n) {
                var g = boutons3d[n];
                g.userData.enfonce = Math.max(0, (g.userData.enfonce || 0) - dt);
                g.position.y = Y - (g.userData.enfonce > 0 ? 0.08 : 0);
            });
            levier.position.x += ([-0.3, 0, 0.3][etatCarte.filtreSortie] - levier.position.x) * Math.min(1, dt * 12);
            var niveau = dessinerScope();
            membrane.position.y = 0.2 + niveau * 0.07 * Math.sin(performance.now() / 16);
            dome.position.y = membrane.position.y;
            if (trajet) impulsions.forEach(function (p) {
                if (!reduit) p.t = (p.t + dt * 0.22) % 1;
                p.m.position.copy(trajet.getPoint(p.t));
            });
            s.rendre(dt);
        })();
    })();
})();

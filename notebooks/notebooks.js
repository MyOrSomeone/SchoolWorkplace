/* notebooks.js — runtime commun des pages de cours. Fichier découpé en blocs (@block/@endblock) ;
   l'IA lit notebooks.doc.json, jamais ce fichier en entier. Chaque module est isolé : s'il plante, les autres continuent. */

// @block nb-core
(function () {
    "use strict";
    var NB = window.NB = window.NB || {};
    NB.ready = false;
    NB._mods = [];

    function run(m) {
        try { m.fn(); } catch (e) { console.error("[notebooks] module '" + m.name + "' :", e); }
    }
    /* NB.register(nom, fn, {perDom:true}) : fn s'exécute au chargement (et tout de suite si la page est déjà prête).
       perDom:true = module lié à des éléments précis, relancé par NB.reinit(). */
    NB.register = function (name, fn, opts) {
        var m = { name: name, fn: fn, perDom: !!(opts && opts.perDom) };
        NB._mods.push(m);
        if (NB.ready) run(m);
    };
    NB.boot = function () {
        NB.ready = true;
        NB._mods.forEach(run);
        if (window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise();
    };
    NB.reinit = function () {
        NB._mods.filter(function (m) { return m.perDom; }).forEach(run);
        if (window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise();
    };
    NB.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
    NB.esc = function (s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    };
    /* Exécute les <script> d'un contenu injecté avec innerHTML (les JSON de données type="application/json" sont laissés tels quels). */
    NB.runScripts = function (root) {
        NB.$$("script", root).forEach(function (old) {
            var t = old.getAttribute("type");
            if (t && t.indexOf("javascript") < 0 && t !== "module") return;
            var n = document.createElement("script");
            Array.prototype.forEach.call(old.attributes, function (a) { n.setAttribute(a.name, a.value); });
            n.text = old.text;
            old.parentNode.replaceChild(n, old);
        });
    };
    NB.slug = function (t) {
        return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
            .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    };
    window.SCHOOLWORKSPACE_NOTEBOOK_REINIT = function () { NB.reinit(); };
})();
// @endblock nb-core

// @block nb-data
/* Accès aux fichiers de données : tout est lu À L'OUVERTURE (rien n'est codé en dur dans une page).
   Paramètres d'URL : m = matière, c = chapitre (reader.html), w = widget (widget.html).
   NB.data.loadTree() lit subject.json + chaque chapter.json ; NB.glossary reconstruit les définitions depuis le contenu. */
(function () {
    var P = window.__NB_PRELOAD__ || null;
    var q = new URLSearchParams(location.search), M = q.get("m") || (P && P.m) || "";
    var SRC = "data/" + encodeURIComponent(M) + "/_src/";
    var D = NB.data = { M: M, C: q.get("c") || (P && P.c) || "", W: q.get("w") || "", SRC: SRC, frags: {}, tree: null, preload: P };
    function findPreload(u) {
        var keys = [u];
        try {
            var du = decodeURIComponent(u);
            if (du !== u) keys.push(du);
        } catch (e) { /* ignore */ }
        var sources = [P && P.files];
        var w = window;
        for (var depth = 0; depth < 4; depth++) {
            try {
                if (w !== window) {
                    if (w.__NB_FILES__) sources.push(w.__NB_FILES__);
                    if (w.__NB_PRELOAD__ && w.__NB_PRELOAD__.files) sources.push(w.__NB_PRELOAD__.files);
                }
                if (!w.parent || w.parent === w) break;
                w = w.parent;
            } catch (e) {
                break;
            }
        }
        for (var s = 0; s < sources.length; s++) {
            var map = sources[s];
            if (!map) continue;
            for (var k = 0; k < keys.length; k++) {
                if (Object.prototype.hasOwnProperty.call(map, keys[k])) return map[keys[k]];
            }
        }
        return null;
    }
    D.json = function (u) {
        var cached = findPreload(u);
        if (cached !== null) {
            try { return Promise.resolve(JSON.parse(cached)); } catch (e) { return Promise.reject(e); }
        }
        return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " (" + r.status + ")"); return r.json(); });
    };
    D.text = function (u) {
        var cached = findPreload(u);
        if (cached !== null) {
            return Promise.resolve(cached);
        }
        return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(u + " (" + r.status + ")"); return r.text(); });
    };
    D.frag = function (slug, id) {
        var u = SRC + "chapters/" + slug + "/" + id + ".html";
        var cached = findPreload(u);
        if (cached !== null) {
            return Promise.resolve(cached);
        }
        if (!D.frags[u]) D.frags[u] = fetch(u, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : null; }).catch(function () { return null; });
        return D.frags[u];
    };
    D.readerUrl = function (c, hash) { return "reader.html?m=" + encodeURIComponent(M) + (c ? "&c=" + encodeURIComponent(c) : "") + (hash ? "#" + hash : ""); };
    D.loadTree = function () {
        if (D.tree) return D.tree;
        D.tree = D.json(SRC + "subject.json").then(function (subj) {
            return Promise.all((subj.chapters || []).map(function (s) { return D.json(SRC + "chapters/" + s + "/chapter.json").catch(function () { return null; }); })).then(function (list) {
                var chs = list.filter(Boolean), by = {};
                chs.forEach(function (c) { c.parent = c.parent || ""; c.parts = c.parts || []; by[c.slug] = c; });
                chs.forEach(function (c) { var d = 0, p = c.parent; while (p && by[p] && d < 8) { d++; p = by[p].parent; } c.depth = d; });
                return { subj: subj, chapters: chs, by: by };
            });
        });
        return D.tree;
    };
    D.ancestors = function (tree, slug) {
        var out = [], c = tree.by[slug];
        while (c && c.parent && tree.by[c.parent] && out.length < 8) { c = tree.by[c.parent]; out.unshift(c); }
        return out;
    };

    var G = NB.glossary = { ready: false, list: [], map: {}, p: null };
    G.load = function () {
        if (G.p) return G.p;
        G.p = D.loadTree().then(function (t) {
            var jobs = [];
            t.chapters.forEach(function (c) { c.parts.forEach(function (p) { jobs.push(D.frag(c.slug, p.id).then(function (html) { return { c: c, p: p, html: html }; })); }); });
            return Promise.all(jobs);
        }).then(function (rows) {
            var seen = {}, list = [];
            rows.forEach(function (r) {
                if (!r.html) return;
                new DOMParser().parseFromString(r.html, "text/html").querySelectorAll(".def-term").forEach(function (sp) {
                    var def = (sp.getAttribute("data-def") || "").trim();
                    if (!(def.length >= 25 || /\s/.test(def))) return;              // seules les définitions en ligne comptent
                    var label = sp.textContent.trim(), term = sp.getAttribute("data-term") || NB.slug(label);
                    if (seen[term]) return;                                           // la 1re définition rencontrée gagne
                    seen[term] = 1;
                    list.push({ t: term, l: label, d: def, c: r.c.slug, ct: r.c.title, p: r.p.id });
                });
            });
            list.sort(function (a, b) { return NB.slug(a.l) < NB.slug(b.l) ? -1 : 1; });
            G.list = list; G.map = {}; list.forEach(function (g) { G.map[g.t] = g.d; });
            window.NB_DEFINITIONS = G.map; window.NB_GLOSSARY = list; G.ready = true;
            document.dispatchEvent(new CustomEvent("nb:glossary"));
            return G;
        });
        return G.p;
    };
})();
// @endblock nb-data

// @block nb-defs
/* Bulles de définition. Définition écrite DANS le HTML, à côté du mot :
   1re fois : <span class="def-term" data-term="slug" data-def="Définition…">mot</span>
   ensuite  : <span class="def-term" data-term="slug">mot</span>
   Le glossaire de la matière est reconstruit à l'ouverture depuis le contenu (NB.glossary) : rien n'est codé en dur. */
NB.register("defs", function () {
    function resolve(span) {
        var own = (span.getAttribute("data-def") || "").trim();
        if (own.length >= 25 || /\s/.test(own)) return own;           // définition en ligne
        var defs = window.NB_DEFINITIONS || {};
        var keys = [span.getAttribute("data-term"), own, NB.slug(span.textContent), span.textContent.trim()];
        for (var i = 0; i < keys.length; i++) if (keys[i] && defs[keys[i]]) return defs[keys[i]];
        return "";
    }
    function tip() {
        var t = document.getElementById("nb-def-tooltip");
        if (!t) {
            t = document.createElement("div");
            t.id = "nb-def-tooltip";
            t.className = "def-tooltip";
            t.style.display = "none";
            t.innerHTML = '<strong id="nb-def-term"></strong><div id="nb-def-body"></div>';
            document.body.appendChild(t);
        }
        return t;
    }
    function show(span, text) {
        var t = tip(), r = span.getBoundingClientRect();
        t.querySelector("#nb-def-term").textContent = span.textContent.trim();
        t.querySelector("#nb-def-body").textContent = text;
        t.style.display = "block";
        t.style.left = Math.max(8, Math.min(r.left, window.innerWidth - t.offsetWidth - 8)) + "px";
        var below = r.bottom + 8, above = r.top - t.offsetHeight - 8;
        t.style.top = (below + t.offsetHeight > window.innerHeight && above > 0 ? above : below) + "px";
    }
    function open(span) {
        var d = resolve(span);
        if (d) return show(span, d);
        if (NB.glossary && !NB.glossary.ready) {                       // glossaire pas encore lu : on le charge puis on réessaie
            show(span, "Chargement de la définition…");
            NB.glossary.load().then(function () { show(span, resolve(span) || "Définition non trouvée."); }, function () { show(span, "Définition non trouvée."); });
            return;
        }
        show(span, "Définition non trouvée.");
    }
    function hide() { var t = document.getElementById("nb-def-tooltip"); if (t) t.style.display = "none"; }

    if (!NB._defsBound) {
        NB._defsBound = true;
        document.addEventListener("click", function (e) {
            var span = e.target.closest(".def-term");
            if (span) { e.stopPropagation(); open(span); }
            else if (!e.target.closest("#nb-def-tooltip")) hide();
        });
        document.addEventListener("keydown", function (e) {
            if (e.key === "Escape") hide();
            var span = e.target.closest && e.target.closest(".def-term");
            if (span && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(span); }
        });
        window.addEventListener("scroll", hide, { passive: true });
    }
    NB.$$(".def-term").forEach(function (s) { s.setAttribute("tabindex", "0"); s.setAttribute("role", "button"); });
}, { perDom: true });
// @endblock nb-defs

// @block nb-tabs
/* Onglets .nb-tabs. Marche avec onclick="switchTab(event,'id-du-panneau')" (ou openTab) ET sans onclick (par ordre). */
NB.register("tabs", function () {
    function parts(box) {
        var own = function (el) { return el.closest(".nb-tabs") === box; };
        return { btns: NB.$$(".nb-tab-btn", box).filter(own), panels: NB.$$(".nb-tab-panel", box).filter(own) };
    }
    function activate(btn, panelId) {
        var box = btn && btn.closest(".nb-tabs");
        if (!box) return;
        var p = parts(box);
        var panel = panelId ? p.panels.filter(function (x) { return x.id === panelId; })[0] : p.panels[p.btns.indexOf(btn)];
        if (!panel) return;
        p.btns.forEach(function (b) { b.classList.remove("active"); });
        p.panels.forEach(function (x) { x.classList.remove("active"); });
        btn.classList.add("active");
        panel.classList.add("active");
    }
    window.switchTab = window.openTab = function (evt, id) {
        var e = evt || window.event;
        activate((e && (e.currentTarget || e.target)).closest(".nb-tab-btn"), id);
    };
    if (!NB._tabsBound) {
        NB._tabsBound = true;
        document.addEventListener("click", function (e) {
            var btn = e.target.closest(".nb-tab-btn");
            if (btn && !btn.hasAttribute("onclick")) activate(btn);
        });
    }
});
// @endblock nb-tabs

// @block nb-mindmap
/* Carte mentale pan/zoom : éléments #mm-viewport #mm-canvas #mm-svg #mm-node-center, branches .mm-branch[data-node],
   boutons #mm-zoom-in #mm-zoom-out #mm-reset #mm-toggle-all. Sans ces éléments, le module ne fait rien. */
NB.register("mindmap", function () {
    var viewport = document.getElementById("mm-viewport");
    var canvas = document.getElementById("mm-canvas");
    var svg = document.getElementById("mm-svg");
    var centerNode = document.getElementById("mm-node-center");
    if (!viewport || !canvas || !svg || !centerNode || viewport.dataset.ready) return;
    viewport.dataset.ready = "1";

    var baseScale = parseFloat(viewport.getAttribute("data-default-scale")) || 0.9;
    var scale = baseScale, panX = 0, panY = 0;
    var isDragging = false, dragMoved = false, startX = 0, startY = 0, pointerStartX = 0, pointerStartY = 0;
    var initialPinchDistance = null, initialScale = scale, allOpen = false;
    var COLORS = { "1": "#ef4444", "2": "#3b82f6", "3": "#10b981", "4": "#f59e0b", "5": "#a855f7", "6": "#06b6d4", "7": "#ec4899", "8": "#84cc16" };

    function updateTransform() {
        canvas.style.transform = "translate3d(calc(-50% + " + panX + "px), calc(-50% + " + panY + "px), 0) scale(" + scale + ")";
    }
    function drawConnections() {
        var cX = centerNode.offsetLeft + centerNode.offsetWidth / 2;
        var cY = centerNode.offsetTop + centerNode.offsetHeight / 2;
        var html = "";
        NB.$$(".mm-branch").forEach(function (branch) {
            var bX = branch.offsetLeft + branch.offsetWidth / 2;
            var bY = branch.offsetTop + branch.offsetHeight / 2;
            var mid = cX + (bX - cX) * 0.5;
            var color = COLORS[branch.getAttribute("data-node")] || "#b8905a";
            html += '<path d="M ' + cX + " " + cY + " C " + mid + " " + cY + ", " + mid + " " + bY + ", " + bX + " " + bY +
                '" fill="none" stroke="' + color + '" stroke-width="3" stroke-dasharray="6,4" opacity="0.6"/>';
        });
        svg.innerHTML = html;
    }
    function setBranch(branch, open) {
        var id = branch.getAttribute("data-node");
        var body = branch.querySelector(".mm-branch-body");
        var icon = branch.querySelector(".mm-icon-" + id);
        if (body) body.classList.toggle("hidden", !open);
        if (icon) icon.style.transform = open ? "rotate(180deg)" : "rotate(0deg)";
    }
    function toggleAll() {
        if (dragMoved) return;
        allOpen = !allOpen;
        NB.$$(".mm-branch").forEach(function (b) { setBranch(b, allOpen); });
        var btn = document.getElementById("mm-toggle-all");
        if (btn) btn.innerHTML = allOpen ? '<i class="fas fa-compress-alt mr-1"></i> Fold All' : '<i class="fas fa-layer-group mr-1"></i> Unfold All';
        setTimeout(drawConnections, 60);
    }

    viewport.addEventListener("pointerdown", function (e) {
        isDragging = true; dragMoved = false;
        pointerStartX = e.clientX; pointerStartY = e.clientY;
        startX = e.clientX - panX; startY = e.clientY - panY;
    });
    window.addEventListener("pointermove", function (e) {
        if (!isDragging) return;
        if (Math.hypot(e.clientX - pointerStartX, e.clientY - pointerStartY) > 10) {  // seuil anti-tremblement
            dragMoved = true; e.preventDefault();
            panX = e.clientX - startX; panY = e.clientY - startY;
            requestAnimationFrame(updateTransform);
        }
    });
    window.addEventListener("pointerup", function () { isDragging = false; });

    function pinch(e) { return Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }
    viewport.addEventListener("touchstart", function (e) {
        if (e.touches.length === 2) { isDragging = false; initialPinchDistance = pinch(e); initialScale = scale; }
    }, { passive: true });
    viewport.addEventListener("touchmove", function (e) {
        if (e.touches.length === 2 && initialPinchDistance) {
            e.preventDefault();
            scale = Math.min(Math.max(0.4, initialScale * pinch(e) / initialPinchDistance), 2.0);
            requestAnimationFrame(updateTransform);
        }
    }, { passive: false });
    viewport.addEventListener("touchend", function () { initialPinchDistance = null; });
    viewport.addEventListener("wheel", function (e) {
        e.preventDefault();
        scale = Math.min(Math.max(0.4, scale * (e.deltaY < 0 ? 1.1 : 0.9)), 2.0);
        requestAnimationFrame(updateTransform);
    }, { passive: false });

    function on(id, fn) { var el = document.getElementById(id); if (el) el.onclick = fn; }
    on("mm-zoom-in", function () { scale = Math.min(2.0, scale * 1.25); updateTransform(); });
    on("mm-zoom-out", function () { scale = Math.max(0.4, scale / 1.25); updateTransform(); });
    on("mm-reset", function () { scale = baseScale; panX = 0; panY = 0; updateTransform(); });
    on("mm-toggle-all", toggleAll);
    centerNode.onclick = toggleAll;

    window.toggleBranch = function (id) {
        if (dragMoved) return;
        var branch = document.querySelector('.mm-branch[data-node="' + id + '"]');
        if (!branch) return;
        var body = branch.querySelector(".mm-branch-body");
        setBranch(branch, body ? body.classList.contains("hidden") : true);
        setTimeout(drawConnections, 60);
    };
    setTimeout(function () { updateTransform(); drawConnections(); }, 100);
}, { perDom: true });
// @endblock nb-mindmap

// @block nb-map
/* Carte interactive .interactive-map-widget : filtres (filterMap), fiche (showMapInfo), plein écran (toggleMapFullscreen, Échap pour fermer).
   Les fiches viennent d'un JSON dans le widget : <script type="application/json" class="nb-map-data">{"id":{"title":"","type":"","desc":""}}</script> */
NB.register("map", function () {
    var widget = document.querySelector(".interactive-map-widget");
    if (!widget || widget.dataset.ready) return;
    widget.dataset.ready = "1";

    var side = widget.querySelector(".map-sidebar");
    var initial = side ? side.innerHTML : "";
    var data = {};
    try { data = JSON.parse(widget.querySelector("script.nb-map-data").textContent); } catch (e) { /* pas de fiches */ }
    var GROUPS = { passages: ".point-passage", flux: ".point-flux", tensions: ".point-tension", hubs: ".point-hub" };
    var ALL = ".point-passage,.point-flux,.point-tension,.point-hub,.point-zone";

    window.showMapInfo = function (id) {
        var d = data[id];
        if (!d || !side) return;
        side.innerHTML = '<div class="map-info-box"><h4><i class="fas fa-location-dot"></i> ' + NB.esc(d.title) + '</h4>' +
            '<div class="tag">' + NB.esc(d.type) + '</div><p>' + NB.esc(d.desc) + '</p>' +
            '<button class="map-btn" style="width:100%" onclick="resetMapSidebar()"><i class="fas fa-xmark"></i> Fermer la fiche</button></div>';
    };
    window.resetMapSidebar = function () { if (side) side.innerHTML = initial; };
    window.filterMap = function (category, btn) {
        NB.$$(".map-controls .map-btn", widget).forEach(function (b) { b.classList.remove("active"); });
        if (btn) btn.classList.add("active");
        NB.$$(ALL, widget).forEach(function (n) { n.style.display = "none"; });
        NB.$$(GROUPS[category] || ALL, widget).forEach(function (n) { n.style.display = ""; });
    };
    function setFullscreen(open) {
        widget.classList.toggle("map-open", open);
        document.body.style.overflow = open ? "hidden" : "";
    }
    window.toggleMapFullscreen = function () { setFullscreen(!widget.classList.contains("map-open")); };
    window.scrollToElement = function (id) {          // compatibilité anciennes pages
        var el = document.getElementById(id);
        if (!el) return;
        if (el === widget) window.toggleMapFullscreen();
        else el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") setFullscreen(false); });
}, { perDom: true });
// @endblock nb-map

// @block nb-widgets
/* Petits widgets de leçon : courbe du sourire (highlightSmileStep, texte dans data-detail du .smile-step-box)
   et curseur UNCLOS (updateUnclosWidget, zones maritimes selon la distance en milles). */
NB.register("widgets", function () {
    window.highlightSmileStep = function (step) {
        NB.$$(".smile-step-box").forEach(function (b) { b.classList.remove("is-active"); b.style.transform = b.style.boxShadow = b.style.borderColor = ""; });
        NB.$$(".smile-node[data-step]").forEach(function (n) { n.classList.toggle("is-active", n.getAttribute("data-step") === String(step)); });
        var box = document.getElementById("smile-" + step);
        if (box) {
            box.classList.add("is-active");
            box.style.transform = "translateY(-3px)";
            box.style.boxShadow = "0 9px 24px rgba(0,0,0,.12)";
            box.style.borderColor = "var(--hg-ocean, var(--nb-gold))";
        }
        var detail = document.getElementById("smile-detail");
        if (detail) detail.textContent = box ? (box.getAttribute("data-detail") || "") : "";
    };

    var ZONES = [
        { id: "territoriale", max: 12, icon: "anchor", title: "Mer territoriale", range: "0–12 NM",
          desc: "L’État côtier exerce sa souveraineté sur cette zone, sous réserve des règles de la Convention et du droit de passage inoffensif." },
        { id: "contigue", max: 24, icon: "shield-halved", title: "Zone contiguë", range: "12–24 NM",
          desc: "L’État peut y exercer les contrôles prévus par la Convention, notamment dans certains domaines douaniers, fiscaux, sanitaires ou migratoires." },
        { id: "zee", max: 200, icon: "chart-area", title: "ZEE", range: "24–200 NM",
          desc: "L’État côtier dispose de droits souverains sur l’exploration et l’exploitation des ressources, tandis que la navigation et d’autres libertés restent encadrées par la Convention." },
        { id: "plateau", max: 350, icon: "layer-group", title: "Plateau continental étendu", range: "200–350 NM",
          desc: "Au-delà de 200 NM, le plateau continental peut être étendu sous les conditions prévues par l’article 76 ; les droits portent sur le fond et le sous-sol." },
        { id: "hautemer", max: Infinity, icon: "globe", title: "Au-delà (Haute mer)", range: "> 350 NM",
          desc: "Au-delà des limites nationales correspondantes, on entre dans les espaces régis par les règles de la haute mer." }
    ];
    window.updateUnclosWidget = function (val) {
        var d = Number(val);
        var z = ZONES.filter(function (x) { return d <= x.max; })[0];
        var title = document.getElementById("unclos-zone-title"), desc = document.getElementById("unclos-zone-desc"),
            rep = document.getElementById("unclos-souverainete-pct");
        if (!z || !title || !desc || !rep) return;
        title.innerHTML = '<i class="fas fa-' + z.icon + '"></i> ' + z.title;
        desc.textContent = z.desc;
        rep.textContent = z.range + " (" + d + " NM)";
        var readout = document.getElementById("unclos-range-readout");
        if (readout) readout.textContent = d + " NM";
        NB.$$("[data-unclos-zone]").forEach(function (el) {
            el.classList.toggle("is-active", el.getAttribute("data-unclos-zone") === z.id);
        });
        var marker = document.getElementById("unclos-marker");
        if (marker) {
            // Map 0..380 NM to SVG x coordinate 90..660
            var clamped = Math.max(0, Math.min(380, d));
            var x = 90 + (clamped / 380) * 570;
            marker.setAttribute("transform", "translate(" + x.toFixed(1) + ", 0)");
        }
    };
});
// @endblock nb-widgets

// @block nb-menu
/* Menu à widgets (bouton #nbm-btn) : onglets Plan / Définitions / widgets (iframe chargée à la demande).
   Définitions : liste générée depuis window.NB_GLOSSARY (reconstruit par le build à partir du contenu). */
NB.register("menu", function () {
    var root = document.getElementById("nbm"), btn = document.getElementById("nbm-btn");
    if (!root || !btn || root.dataset.ready) return;
    root.dataset.ready = "1";

    function setTab(id, quiet) {
        NB.$$(".nbm-tab", root).forEach(function (t) { t.classList.toggle("on", t.getAttribute("data-tab") === id); });
        NB.$$(".nbm-pane", root).forEach(function (p) { p.classList.toggle("on", p.getAttribute("data-pane") === id); });
        var pane = root.querySelector('.nbm-pane[data-pane="' + id + '"]'), fr = pane && pane.querySelector("iframe[data-src]");
        if (fr && !fr.src) fr.src = fr.getAttribute("data-src");
        var tab = root.querySelector('.nbm-tab[data-tab="' + id + '"]');
        if (!quiet) root.classList.toggle("expanded", !!(tab && tab.getAttribute("data-wide")));
        try { localStorage.setItem("nbm-tab:" + location.pathname.replace(/[^/]*$/, ""), id); } catch (e) { /* ignore */ }
    }
    function open(id) { root.hidden = false; document.body.style.overflow = "hidden"; if (id) setTab(id); }
    function close() { root.hidden = true; document.body.style.overflow = ""; }
    btn.addEventListener("click", function () { open(); });
    root.querySelector(".nbm-backdrop").addEventListener("click", close);
    document.getElementById("nbm-close").addEventListener("click", close);
    document.getElementById("nbm-exp").addEventListener("click", function () { root.classList.toggle("expanded"); });
    root.querySelector(".nbm-tabs").addEventListener("click", function (e) { var t = e.target.closest(".nbm-tab"); if (t) setTab(t.getAttribute("data-tab")); });
    root.addEventListener("click", function (e) {
        var a = e.target.closest("a[href]");
        if (!a || a.closest(".nbm-def")) return;
        if (location.protocol === "about:") { close(); return; }
        try {
            var u = new URL(a.href, location.href);
            if (u.pathname + u.search === location.pathname + location.search) close();   // ancre de la page courante : on ferme et on défile
        } catch (err) { close(); }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !root.hidden) close(); });
    window.addEventListener("message", function (e) {              // un widget (ex. la carte) demande à s'agrandir
        if (e.data && e.data.nbm === "toggle-expand") root.classList.toggle("expanded");
    });
    window.NBM = { open: open, close: close };

    // Définitions : liste alphabétique avec recherche, lue dynamiquement depuis le contenu (NB.glossary)
    var list = document.getElementById("nbm-dlist"), q = document.getElementById("nbm-dq"), cnt = document.getElementById("nbm-dcount");
    function render() {
        var G = (NB.glossary && NB.glossary.list) || [], ready = NB.glossary && NB.glossary.ready;
        if (cnt) cnt.textContent = ready ? G.length : "…";
        var f = NB.slug(q.value), html = "", letter = "";
        G.filter(function (g) { return !f || NB.slug(g.l).indexOf(f) >= 0 || NB.slug(g.d).indexOf(f) >= 0; }).forEach(function (g) {
            var L = (NB.slug(g.l).charAt(0) || "#").toUpperCase();
            if (L !== letter) { letter = L; html += '<div class="nbm-letter">' + L + "</div>"; }
            html += '<details class="nbm-def"><summary>' + NB.esc(g.l) + '<i class="fa-solid fa-chevron-down" style="opacity:.5"></i></summary><div>' + NB.esc(g.d) +
                (g.c ? '<br><a href="' + NB.esc(NB.data.readerUrl(g.c, g.p)) + '">Voir dans le cours · ' + NB.esc(g.ct) + "</a>" : "") + "</div></details>";
        });
        list.innerHTML = html || "<p>" + (!ready ? "Chargement des définitions…" : G.length ? "Aucune notion ne correspond." : "Aucune notion définie pour le moment.") + "</p>";
    }
    q.addEventListener("input", render);
    document.addEventListener("nb:glossary", render);
    render();
    if (NB.glossary) NB.glossary.load().catch(function () { /* hors ligne : liste vide */ });
    var saved = null; try { saved = localStorage.getItem("nbm-tab:" + location.pathname.replace(/[^/]*$/, "")); } catch (e) { /* ignore */ }
    if (saved && root.querySelector('.nbm-tab[data-tab="' + saved + '"]') && saved.indexOf("w-") !== 0) setTab(saved, true);
}, { perDom: true });
// @endblock nb-menu

// @block nb-theme
/* Thème clair/sombre : une page affichée dans une iframe (chapitre, widget) copie la classe "dark" de la page qui la contient. */
NB.register("theme", function () {
    try {
        var p = window.parent;
        if (!p || p === window) return;
        var src = p.document.documentElement, me = document.documentElement;
        var sync = function () { me.classList.toggle("dark", src.classList.contains("dark")); };
        sync();
        new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ["class"] });
    } catch (e) { /* page parente d'une autre origine : rien à synchroniser */ }
});
// @endblock nb-theme


// @block nb-reader
/* Lecteur de cours (reader.html?m=Matière&c=chapitre). Tout est lu à l'ouverture : subject.json (ordre), chaque chapter.json
   (titre, parent, parties) et chaque fragment HTML. Ajouter une partie = déposer son fichier + la déclarer dans chapter.json. */
NB.register("reader", function () {
    var app = document.getElementById("nb-app");
    if (!app || app.dataset.started) return;
    app.dataset.started = "1";
    var D = NB.data, M = D.M, C = D.C, esc = NB.esc;
    function state(msg) { app.innerHTML = '<p class="nbr-state">' + msg + "</p>"; }
    if (!M) return state("Aucune matière indiquée (reader.html?m=Matière&amp;c=chapitre).");

    function plan(tree) {
        var kids = {}, trail = {};
        tree.chapters.forEach(function (c) { (kids[c.parent] = kids[c.parent] || []).push(c); });
        if (C && tree.by[C]) { trail[C] = 1; D.ancestors(tree, C).forEach(function (a) { trail[a.slug] = 1; }); }
        function node(c) {
            var cur = c.slug === C, h = '<details class="nbm-node"' + (trail[c.slug] ? " open" : "") + '><summary><a href="' + esc(D.readerUrl(c.slug)) + '" class="' + (cur ? "active" : "") + '">' + esc(c.title) + "</a></summary>";
            if (c.parts.length) h += '<ul class="nbm-parts">' + c.parts.map(function (p) {
                return '<li class="l' + (+p.level > 1 ? 2 : 1) + '"><a href="' + esc(D.readerUrl(c.slug, p.id)) + '"' + (cur ? " data-here" : "") + ">" + esc(p.title) + "</a></li>";
            }).join("") + "</ul>";
            (kids[c.slug] || []).forEach(function (k) { h += node(k); });
            return h + "</details>";
        }
        return '<nav class="nbm-plan"><a class="nbm-home" href="' + esc(D.readerUrl("")) + '"><i class="fa-solid fa-house"></i> Sommaire de la matière</a>' +
            ((kids[""] || []).map(node).join("") || "<p>Aucun chapitre.</p>") + "</nav>";
    }
    function menu(tree, widgets) {
        var tabs = ['<button class="nbm-tab on" data-tab="plan"><i class="fa-solid fa-list-ul"></i> Plan</button>',
                    '<button class="nbm-tab" data-tab="defs"><i class="fa-solid fa-spell-check"></i> Définitions <small id="nbm-dcount">…</small></button>'];
        var panes = ['<section class="nbm-pane on" data-pane="plan">' + plan(tree) + "</section>",
                     '<section class="nbm-pane" data-pane="defs"><div class="nbm-defs"><input type="search" id="nbm-dq" placeholder="Rechercher une notion…" aria-label="Rechercher une notion"><div id="nbm-dlist"></div></div></section>'];
        widgets.forEach(function (w) {
            var id = esc(w.id);
            var wPrefix = location.protocol === "about:" ? "/" : "";
            tabs.push('<button class="nbm-tab" data-tab="w-' + id + '"' + (w.wide ? ' data-wide="1"' : "") + ' title="' + esc(w.description) + '"><i class="fa-solid ' + esc(w.icon || "fa-puzzle-piece") + '"></i> ' + esc(w.title) + "</button>");
            panes.push('<section class="nbm-pane" data-pane="w-' + id + '"><iframe data-src="' + wPrefix + 'widget.html?m=' + encodeURIComponent(M) + "&w=" + encodeURIComponent(w.id) + '" title="' + esc(w.title) + '" allow="fullscreen" allowfullscreen></iframe></section>');
        });
        return '<div id="nbm" class="nbm" hidden><div class="nbm-backdrop"></div><aside class="nbm-panel" role="dialog" aria-label="Menu du cours"><header class="nbm-head"><nav class="nbm-tabs">' + tabs.join("") +
            '</nav><button class="nbm-x" id="nbm-exp" aria-label="Agrandir"><i class="fa-solid fa-expand"></i></button><button class="nbm-x" id="nbm-close" aria-label="Fermer"><i class="fa-solid fa-xmark"></i></button></header><div class="nbm-body">' + panes.join("") + "</div></aside></div>";
    }
    function bar(tree, chap) {
        var crumbs = ['<a href="' + esc(D.readerUrl("")) + '">' + esc(M) + "</a>"];
        if (chap) D.ancestors(tree, chap.slug).forEach(function (a) { crumbs.push('<a href="' + esc(D.readerUrl(a.slug)) + '">' + esc(a.title) + "</a>"); });
        var i = chap ? tree.chapters.indexOf(chap) : -1, prev = i > 0 ? tree.chapters[i - 1] : null, next = i >= 0 && i < tree.chapters.length - 1 ? tree.chapters[i + 1] : null;
        return '<div class="nbn-bar"><a href="' + esc(D.readerUrl("")) + '" title="Sommaire"><i class="fa-solid fa-house"></i></a>' +
            '<button id="nbm-btn" class="nbn-menu" aria-label="Menu du cours"><i class="fa-solid fa-compass"></i><span>Menu</span></button>' +
            '<button id="nb-ai-btn" class="nbn-ai" type="button" aria-label="Assistant IA du cours" aria-expanded="false" aria-controls="nb-ai-drawer"><i class="fa-solid fa-wand-magic-sparkles"></i><span>IA</span></button>' +
            '<div class="nbn-ttl"><small>' + crumbs.join(" › ") + "</small><b>" + esc(chap ? chap.title : M) + "</b></div>" +
            (prev ? '<a href="' + esc(D.readerUrl(prev.slug)) + '" title="Précédent"><i class="fa-solid fa-chevron-left"></i></a>' : "") +
            (next ? '<a href="' + esc(D.readerUrl(next.slug)) + '" title="Suivant"><i class="fa-solid fa-chevron-right"></i></a>' : "") + "</div>";
    }
    function statusMeta(st) {
        var s = String(st || "").toLowerCase().trim();
        if (s === "fait") return { cls: "is-fait", ico: "fa-circle-check", label: "Fait en cours" };
        if (s === "en cours") return { cls: "is-en-cours", ico: "fa-spinner", label: "En cours" };
        if (s === "pas vu") return { cls: "is-pas-vu", ico: "fa-clock", label: "Pas encore vu" };
        return null;
    }
    function cards(list, tree, depth, adv) {
        var kids = {};
        tree.chapters.forEach(function (c) { (kids[c.parent] = kids[c.parent] || []).push(c); });
        function node(c, d) {
            var n = (kids[c.slug] || []).length;
            var advEntry = adv && adv.chapitres && adv.chapitres[c.slug];
            var st = statusMeta(advEntry && advEntry.statut);
            var stHtml = st ? '<div class="pm-status-tag ' + st.cls + '" style="margin-bottom:.45rem"><i class="fa-solid ' + st.ico + '"></i> ' + esc(st.label) + "</div>" : "";
            var h = '<a class="nbn-card nbn-d' + Math.min(d, 3) + '" href="' + esc(D.readerUrl(c.slug)) + '">' + stHtml + "<b>" + esc(c.title) + "</b><p>" + (esc(c.summary) || "&nbsp;") + "</p><small>" + c.parts.length + " partie(s)" + (n ? " · " + n + " sous-chapitre(s)" : "") + "</small></a>";
            (kids[c.slug] || []).forEach(function (k) { h += node(k, d + 1); });
            return h;
        }
        var last = null, html = "";
        list.forEach(function (c) { if (c.group && c.group !== last) { html += '<h2 class="nbn-group">' + esc(c.group) + "</h2>"; last = c.group; } html += node(c, depth); });
        return html;
    }

    function finish(chap) {
        document.title = (chap ? chap.title + " — " : "") + M;
        NB.runScripts(app);
        NB.reinit();                                                 // menu, cartes mentales, définitions… liés au contenu qui vient d'arriver
        var key = "nb-scroll:" + M + "/" + C;
        if (location.hash) { var el = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (el) el.scrollIntoView(); }
        else { try { var y = localStorage.getItem(key); if (y) window.scrollTo(0, +y); } catch (e) { /* ignore */ } }
        var t; window.addEventListener("scroll", function () { clearTimeout(t); t = setTimeout(function () { try { localStorage.setItem(key, String(window.scrollY)); } catch (e) { /* ignore */ } }, 300); });
        var links = NB.$$(".nbm-parts a[data-here]");
        if ("IntersectionObserver" in window && links.length) {
            var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) links.forEach(function (a) { a.classList.toggle("active", a.getAttribute("href").split("#")[1] === e.target.id); }); }); }, { rootMargin: "-20% 0px -70% 0px" });
            NB.$$(".nb-part").forEach(function (s) { io.observe(s); });
        }
        var tries = 0; (function typeset() { if (window.MathJax && window.MathJax.typesetPromise) window.MathJax.typesetPromise(); else if (tries++ < 25) setTimeout(typeset, 300); })();
        (window.requestIdleCallback || function (f) { setTimeout(f, 400); })(function () { NB.glossary.load().catch(function () { /* hors ligne */ }); });
        if (D.preload && !NB._srcdocNavBound) {
            NB._srcdocNavBound = true;
            function dispatchSrcdocNav(targetC, targetHash) {
                if (!targetC) {
                    if (window.NBM) window.NBM.open("plan");
                    return;
                }
                if (window.NBM) window.NBM.close();
                if (targetC === D.C && targetHash) {
                    var targetEl = document.getElementById(decodeURIComponent(targetHash));
                    if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
                }
                if (window.parent && window.parent !== window) {
                    window.parent.postMessage({ type: "nb:navigate", chapter: targetC, partId: targetHash }, "*");
                }
            }
            document.addEventListener("click", function (e) {
                var a = e.target.closest("a[href]");
                if (!a) return;
                var href = a.getAttribute("href") || "";
                if (href.indexOf("reader.html") === -1) return;
                e.preventDefault();
                try {
                    var parsed = new URL(href, "https://local.nb/");
                    dispatchSrcdocNav(parsed.searchParams.get("c") || "", (parsed.hash || "").replace(/^#/, ""));
                } catch (err) { /* ignore */ }
            });
            window.addEventListener("message", function (e) {
                if (e.source === window || !e.data || e.data.type !== "nb:navigate") return;
                dispatchSrcdocNav(e.data.chapter || "", e.data.partId || "");
            });
        }
    }

    D.loadTree().then(function (tree) {
        var advUrl = "data/" + encodeURIComponent(M) + "/avancement.json";
        return Promise.all([
            Promise.all((tree.subj.widgets || []).map(function (id) { return D.json(D.SRC + "widgets/" + id + "/widget.json").catch(function () { return null; }); })),
            D.json(advUrl).catch(function () { return null; })
        ]).then(function (res) {
            var ws = res[0].filter(Boolean);
            D.avancement = res[1];
            var chap = C ? tree.by[C] : null;
            if (C && !chap) return state("Chapitre introuvable : <b>" + esc(C) + '</b>. <a href="' + esc(D.readerUrl("")) + '">Retour au sommaire</a>');
            if (!chap) {                                              // sommaire de la matière
                app.innerHTML = bar(tree, null) + menu(tree, ws) +
                    '<div class="nbr-shell" id="nbr-shell"><div class="nbr-main">' +
                    '<main class="notebook-content"><div class="nbn-tree">' + (cards(tree.chapters.filter(function (c) { return !c.parent; }), tree, 0, D.avancement) || "<p>Aucun chapitre.</p>") +
                    '</div><details class="nb-details nbn-gloss"><summary><b>Glossaire <span id="nbr-gcount"></span></b></summary><dl id="nbr-gloss"><p>Chargement…</p></dl></details></main>' +
                    '</div><aside id="nb-ai-drawer" class="nb-ai-drawer" aria-label="Assistant IA du cours" aria-hidden="true"></aside></div>';
                document.addEventListener("nb:glossary", function () {
                    document.getElementById("nbr-gcount").textContent = "(" + NB.glossary.list.length + ")";
                    document.getElementById("nbr-gloss").innerHTML = NB.glossary.list.map(function (g) { return "<dt><b>" + esc(g.l) + "</b></dt><dd>" + esc(g.d) + "</dd>"; }).join("") || "<p>Aucune notion définie.</p>";
                });
                return finish(null);
            }
            return Promise.all(chap.parts.map(function (p) { return D.frag(C, p.id); })).then(function (htmls) {
                var sections = chap.parts.map(function (p, i) {
                    return '<section class="nb-part" id="' + esc(p.id) + '" data-level="' + (+p.level || 1) + '">\n' +
                        (htmls[i] == null ? '<p class="nbn-empty">Fichier de la partie « ' + esc(p.title) + " » introuvable (<code>" + esc(p.id) + ".html</code>).</p>" : htmls[i]) + "\n</section>";
                }).join("\n");
                var kids = tree.chapters.filter(function (c) { return c.parent === C; });
                if (kids.length) sections += '\n<section class="nb-part nbn-kids"><h2 class="nbn-kids-title"><i class="fa-solid fa-sitemap"></i> Dans ce chapitre</h2><div class="nbn-cards">' + cards(kids, tree, 1, D.avancement).replace(/ nbn-d\d/g, "") + "</div></section>";
                else if (!chap.parts.length) sections = '<p class="nbn-empty">Chapitre vide pour le moment.</p>';
                var i = tree.chapters.indexOf(chap), prev = i > 0 ? tree.chapters[i - 1] : null, next = i < tree.chapters.length - 1 ? tree.chapters[i + 1] : null;
                var pager = '<nav class="nbn-pager">' + (prev ? '<a href="' + esc(D.readerUrl(prev.slug)) + '"><i class="fa-solid fa-arrow-left"></i> ' + esc(prev.title) + "</a>" : "<span></span>") +
                    (next ? '<a style="text-align:right" href="' + esc(D.readerUrl(next.slug)) + '">' + esc(next.title) + ' <i class="fa-solid fa-arrow-right"></i></a>' : "") + "</nav>";
                app.innerHTML = bar(tree, chap) + menu(tree, ws) +
                    '<div class="nbr-shell" id="nbr-shell"><div class="nbr-main">' +
                    '<main id="notebook-content" class="notebook-content">\n<h1 class="nb-chapter-title">' + esc(chap.title) + "</h1>\n" + sections + "\n</main>" + pager +
                    '</div><aside id="nb-ai-drawer" class="nb-ai-drawer" aria-label="Assistant IA du cours" aria-hidden="true"></aside></div>';
                finish(chap);
            });
        });
    }).catch(function (e) { state("Impossible de lire la matière « " + esc(M) + " » : " + esc(e.message)); });
});
// @endblock nb-reader

// @block nb-widgetpage
/* Page d'un widget (widget.html?m=Matière&w=id) : lit widget.json puis body.html (widget libre) ou map.json (carte). */
NB.register("widgetpage", function () {
    var app = document.getElementById("nbw-app");
    if (!app || app.dataset.started) return;
    app.dataset.started = "1";
    var D = NB.data, base = D.SRC + "widgets/" + encodeURIComponent(D.W) + "/";
    function fail(e) { app.innerHTML = '<p class="nbr-state">Widget indisponible : ' + NB.esc(e.message || e) + "</p>"; }
    function loadScript(src) {
        return new Promise(function (ok, ko) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { ko(new Error(src)); }; document.head.appendChild(s); });
    }
    if (!D.M || !D.W) return fail("paramètres m et w manquants");
    if (!NB._widgetNavBound) {
        NB._widgetNavBound = true;
        document.addEventListener("click", function (e) {
            var a = e.target.closest("a[href]");
            if (!a) return;
            var href = a.getAttribute("href") || "";
            if (href.indexOf("reader.html") === -1) return;
            try {
                if (window.parent && window.parent !== window && window.parent.__NB_PRELOAD__) {
                    e.preventDefault();
                    var parsed = new URL(href, "https://local.nb/");
                    window.parent.postMessage({
                        type: "nb:navigate",
                        chapter: parsed.searchParams.get("c") || "",
                        partId: (parsed.hash || "").replace(/^#/, "")
                    }, "*");
                }
            } catch (err) { /* ignore */ }
        });
    }
    D.json(base + "widget.json").then(function (meta) {
        document.title = meta.title || D.W;
        if (meta.kind !== "map") {
            return D.text(base + "body.html").then(function (html) { app.innerHTML = '<main class="nbw-main">' + html + "</main>"; NB.runScripts(app); NB.reinit(); });
        }
        return D.json(base + "map.json").then(function (data) {
            (data.items || []).forEach(function (it) { var r = it.ref; if (r && typeof r === "object" && r.chapter) it.href = D.readerUrl(r.chapter, r.part || ""); });
            window.NB_MAP_DATA = data;
            app.innerHTML = '<div id="mp"></div>';
            var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "widgets/map.css"; document.head.appendChild(css);
            return loadScript("widgets/d3.min.js")
                .catch(function () { return loadScript("https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js"); })
                .catch(function () { /* map.js affiche un message */ })
                .then(function () { return loadScript("widgets/map.js"); });
        });
    }).catch(fail);
});
// @endblock nb-widgetpage



// @block nb-boot
/* Démarrage : lance tous les modules (les blocs ajoutés plus tard par l'IA s'exécutent aussitôt). Doit rester le DERNIER bloc d'origine. */
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", NB.boot);
else NB.boot();
// @endblock nb-boot

// @block nb-themeprobe
/* Diagnostic : vérifie que les variantes Tailwind dark: suivent la classe .dark (et non prefers-color-scheme). Message dans la console sinon. */
NB.register("themeprobe", function () {
    if (NB._probed) return;
    NB._probed = true;
    setTimeout(function () {
        var el = document.createElement("div");
        el.className = "hidden dark:block";
        el.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
        document.body.appendChild(el);
        setTimeout(function () {                         // laisse à Tailwind (CDN) le temps de générer la règle
            var root = document.documentElement, had = root.classList.contains("dark");
            root.classList.add("dark"); var on = getComputedStyle(el).display;
            root.classList.remove("dark"); var off = getComputedStyle(el).display;
            if (had) root.classList.add("dark");
            el.remove();
            if (on === off && (on === "none" || on === "block")) {
                console.warn("[notebooks] Tailwind semble en mode « media » : les classes dark: suivent le thème du SYSTÈME, pas le bouton. " +
                             "Vérifie que tailwind.config = { darkMode: 'class' } est posé APRÈS <script src=\"https://cdn.tailwindcss.com\">.");
            }
        }, 700);
    }, 300);
});
// @endblock nb-themeprobe

// @block nb-shader
/* Shaders GLSL dans les cours. UN SEUL contexte WebGL partagé par toute la page (les navigateurs en limitent le nombre) ; chaque
   élément .nb-shader / .nb-shader-bg reçoit un <canvas> 2D où le rendu est copié, seulement tant qu'il est visible à l'écran.
   Lecture seule pour l'IA : on écrit du HTML (voir DOC STYLE), jamais de JS pour un shader. Si le GLSL est invalide, le dégradé CSS reste. */
// presets: aurora nebula waves topo ripples blobs cells sunrise
(function () {
    "use strict";
    var S = NB._sh = NB._sh || { items: [], gl: undefined, progs: {}, q: 1, dark: 0, bg: [1, 1, 1], raf: 0, n: 0, ema: 17, slow: 0 };
    var RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

    var PALETTES = {
        gold: ["#b8905a", "#d97706", "#f4d58d"], blue: ["#3b82f6", "#8b5cf6", "#38bdf8"], emerald: ["#10b981", "#3b82f6", "#a7f3d0"],
        violet: ["#8b5cf6", "#3b82f6", "#f0abfc"], amber: ["#d97706", "#f59e0b", "#fde68a"], rose: ["#e11d48", "#d97706", "#fda4af"],
        sky: ["#0ea5e9", "#6366f1", "#bae6fd"], red: ["#ef4444", "#d97706", "#fecaca"], teal: ["#14b8a6", "#3b82f6", "#99f6e4"],
        stone: ["#78716c", "#b8905a", "#d6d3d1"]
    };

    /* En-tête commun (GLSL ES 1.00 / WebGL1). Uniforms : u_resolution (px), u_time (s), u_mouse (0..1, origine en bas à gauche),
       u_hover (0..1), u_press (0..1), u_dark (0 clair, 1 sombre), u_c1/u_c2/u_c3 (palette), u_bg (fond de carte du thème). */
    var HEAD = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_resolution; uniform float u_time; uniform vec2 u_mouse; uniform float u_hover; uniform float u_press; uniform float u_dark;
uniform vec3 u_c1; uniform vec3 u_c2; uniform vec3 u_c3; uniform vec3 u_bg;
float nb_hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float nb_noise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  float a=nb_hash(i); float b=nb_hash(i+vec2(1.0,0.0)); float c=nb_hash(i+vec2(0.0,1.0)); float d=nb_hash(i+vec2(1.0,1.0));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
float nb_fbm(vec2 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v+=a*nb_noise(p); p=p*2.03+vec2(17.1,9.7); a*=0.5; } return v; }
mat2 nb_rot(float a){ float c=cos(a); float s=sin(a); return mat2(c,-s,s,c); }
`;
    var TOY = `#define iResolution vec3(u_resolution,1.0)
#define iTime u_time
#define iMouse vec4(u_mouse*u_resolution,u_press,0.0)
`;
    var MAIN = `void main(){
  vec2 p=(gl_FragCoord.xy-0.5*u_resolution)/u_resolution.y;
  vec2 m=(u_mouse-0.5)*vec2(u_resolution.x/u_resolution.y,1.0);
  gl_FragColor=vec4(clamp(nb_scene(p,m),0.0,1.0),1.0);
}`;

    var PRESETS = {
        aurora: `vec3 nb_scene(vec2 p, vec2 m){
  float t=u_time*0.12; vec2 q=p+m*0.15;
  float n=nb_fbm(vec2(q.x*1.6+t,q.y*0.8-t*0.5));
  float band=0.0;
  for(int i=0;i<3;i++){ float fi=float(i);
    float y=q.y*1.2+(0.18*fi-0.15)+(nb_fbm(vec2(q.x*1.3+fi*3.1,t+fi))-0.5)*0.9;
    band+=smoothstep(0.22,0.0,abs(y))*(0.55-0.15*fi); }
  vec3 col=mix(u_c1,u_c2,smoothstep(-0.4,0.4,q.x+n-0.5));
  col=mix(col,u_c3,smoothstep(0.3,0.9,n)*0.6);
  float k=clamp(band*(0.55+0.45*n),0.0,1.0);
  return mix(u_bg,col,k*mix(0.8,1.0,u_dark))+u_c3*pow(k,3.0)*0.15;
}`,
        nebula: `vec3 nb_scene(vec2 p, vec2 m){
  float t=u_time*0.08; vec2 q=p*1.6+m*0.3;
  vec2 w=vec2(nb_fbm(q+vec2(0.0,t)),nb_fbm(q+vec2(5.2,1.3)-t));
  float f=nb_fbm(q+2.2*w+t);
  vec3 col=mix(u_c1,u_c2,clamp(f*1.4,0.0,1.0));
  col=mix(col,u_c3,clamp(length(w)-0.4,0.0,1.0));
  float a=smoothstep(0.25,0.85,f);
  vec2 sp=p*55.0; vec2 g=floor(sp); vec2 off=(vec2(nb_hash(g+9.0),nb_hash(g+5.0))-0.5)*0.5;
  float s=step(0.97,nb_hash(g))*smoothstep(0.2,0.0,length(fract(sp)-0.5-off))*(0.5+0.5*sin(u_time*1.5+nb_hash(g+3.0)*6.28));
  return mix(u_bg,col,a*mix(0.75,1.0,u_dark))+s*0.5*u_c3*u_dark;
}`,
        waves: `vec3 nb_scene(vec2 p, vec2 m){
  float t=u_time*0.5; vec3 col=u_bg;
  float bump=exp(-pow((p.x-m.x)*4.0,2.0))*(0.3+u_press)*u_hover;
  for(int i=0;i<4;i++){ float fi=float(i);
    float line=0.22-fi*0.17+sin(p.x*(3.0+fi*1.3)+t*(1.0+fi*0.3)+fi*1.7)*0.045+sin(p.x*(7.0+fi)-t*1.4)*0.015
      +sin(p.x*18.0-u_time*5.0)*0.02*bump;
    float fill=smoothstep(line+0.012,line-0.012,p.y);
    vec3 lc=mix(u_c1,u_c2,fi/3.0);
    col=mix(col,lc,fill*(0.28+0.12*fi));
    col+=u_c3*smoothstep(0.02,0.0,abs(p.y-line))*0.22; }
  return col;
}`,
        topo: `vec3 nb_scene(vec2 p, vec2 m){
  float t=u_time*0.15; vec2 q=p*1.5+vec2(t,-t)+m*0.15;
  float h=nb_noise(q)*0.62+nb_noise(q*2.1+7.3)*0.28+nb_noise(q*4.3+2.1)*0.10;
  float f=fract(h*7.0); float line=smoothstep(5.06,5.0,min(f,1.0-f)); vec3 c=mix(u_c1,u_c2,clamp((h-0.2)*1.8,0.0,1.0));
  return mix(u_bg,c,clamp(line*0.9+smoothstep(0.4,0.75,h)*0.16,0.0,0.7))+u_c3*line*0.06;
}`,
        ripples: `// --- Fonctions utilitaires pour un mouvement fluide & organique ---
vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

// Bruit de Perlin 2D adouci
float smooth_noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);

    return mix(mix(dot(hash22(i + vec2(0.0,0.0)), f - vec2(0.0,0.0)),
                   dot(hash22(i + vec2(1.0,0.0)), f - vec2(1.0,0.0)), u.x),
               mix(dot(hash22(i + vec2(0.0,1.0)), f - vec2(0.0,1.0)),
                   dot(hash22(i + vec2(1.0,1.0)), f - vec2(1.0,1.0)), u.x), u.y);
}

vec3 nb_scene(vec2 p, vec2 m) {
    // 1. Distortion de l'espace par le curseur (effet de gravité/attraction)
    vec2 dir_m = p - m;
    float dist_m = length(dir_m);
    
    // Déplacement fluide vers/loin du curseur
    vec2 distorted_p = p - normalize(dir_m + 1e-5) * exp(-dist_m * 3.0) * (0.15 + u_press * 0.1) * u_hover;

    // 2. Génération de fluide organique (FBM léger à 2 octaves)
    float t = u_time * 0.25;
    
    // Première couche de fluide
    float n1 = smooth_noise(distorted_p * 2.5 + vec2(t * 0.5, -t * 0.3));
    
    // Seconde couche croisée pour donner du relief
    float n2 = smooth_noise(distorted_p * 4.0 - vec2(t * 0.7, t * 0.4) + vec2(n1));
    
    // Valeur de fluide accumulée (entre 0 et 1)
    float fluid = smoothstep(-0.2, 0.7, n1 + n2 * 0.5);

    // 3. Aura lumineuse sous le curseur
    float cursor_glow = exp(-dist_m * 2.5) * u_hover;
    
    // 4. Mélange des Couleurs (Palette dynamique)
    // Mélange progressif entre C1 et C2 selon la densité du fluide
    vec3 color_fluid = mix(u_c1, u_c2, fluid);
    
    // Ajout de la couleur d'accent u_c3 aux zones les plus denses
    color_fluid = mix(color_fluid, u_c3, smoothstep(0.5, 0.9, fluid));

    // 5. Contraste & Lisibilité du Texte
    // On garde u_bg dominant, le fluide apporte de la couleur sans dévorer l'écran
    vec3 final_color = mix(u_bg, color_fluid, fluid * 0.55);

    // Injection de lumière d'interaction sous le curseur
    final_color += u_c3 * cursor_glow * (0.4 + u_press * 0.3);

    // Vignettage doux pour recentrer l'attention sur le texte au milieu
    float vignette = 1.0 - smoothstep(0.3, 1.2, length(p));
    final_color = mix(final_color * 0.85, final_color, vignette);

    return final_color;
}`,
        blobs: `vec3 nb_scene(vec2 p, vec2 m){
  float t=u_time*0.25; vec3 col=u_bg;
  vec2 a=vec2(sin(t*1.1)*0.5,cos(t*0.8)*0.2);
  vec2 b=vec2(cos(t*0.7+2.0)*0.5,sin(t*0.9+1.0)*0.25);
  vec2 c=m*0.8+vec2(sin(t)*0.1,cos(t)*0.1);
  float fa=exp(-dot(p-a,p-a)*5.0); float fb=exp(-dot(p-b,p-b)*5.0); float fc=exp(-dot(p-c,p-c)*7.0)*(0.5+0.5*u_hover);
  col=mix(col,u_c1,fa*0.8); col=mix(col,u_c2,fb*0.8); col=mix(col,u_c3,fc*0.8);
  return col;
}`,
        cells: `vec3 nb_scene(vec2 p, vec2 m){
  vec2 q=p*5.0+vec2(u_time*0.05,u_time*0.05); vec2 i=floor(q); vec2 f=fract(q); float d1=9.0; float d2=9.0; float id=0.0;
  for(int y=-1;y<=1;y++){ for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); vec2 o=vec2(nb_hash(i+g),nb_hash(i+g+7.7)); o=0.5+0.5*sin(u_time*0.4+6.2831*o); vec2 r=g+o-f; float d=dot(r,r); if(d<d1){ d2=d1; d1=d; id=nb_hash(i+g+30.3); } else if(d<d2){ d2=d; } } }
  float edge=smoothstep(10.0,0.17,sqrt(d2)-sqrt(d1)); vec3 c=mix(u_c1,u_c2,id); c=mix(c,u_c3,fract(id*7.0)*0.5); vec3 col=mix(u_bg,c,0.28*(0.6+0.4*id)); return mix(col,u_c1,(1.0-edge)*0.6);
}`,
        sunrise: `vec3 nb_scene(vec2 p, vec2 m){
  vec2 c=vec2(m.x*0.3,-0.45+m.y*0.1); vec2 d=p-c; float r=length(d); float a=atan(d.y,d.x); float rays=0.5+0.25*sin(a*14.0+u_time*0.25)+0.25*sin(a*9.0-u_time*0.18);
  float glow=exp(-r*1.0); float halo=smoothstep(1.55,0.0,abs(r-0.60-0.1*sin(u_time)))*0.35; float k=clamp(glow*(0.75+0.45*rays)+halo,0.0,1.0);
  vec3 col=mix(u_c2,u_c1,smoothstep(0.1,0.8,r)); col=mix(col,u_c3,glow*0.6); return mix(u_bg,col,k*mix(0.85,1.0,u_dark));
}`
    };
    var ALIAS = { mesh: "blobs", gradient: "blobs", stars: "nebula", ocean: "waves", relief: "topo", voronoi: "cells", sun: "sunrise", ink: "nebula", cellules: "cells", vagues: "waves" };

    /* ------------------------------------------------------------ couleurs */
    function parseColor(s, host) {
        s = String(s || "").trim();
        if (!s) return null;
        var v = /^var\((--[\w-]+)\)$/.exec(s);
        if (v) s = getComputedStyle(host || document.documentElement).getPropertyValue(v[1]).trim();
        var h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
        if (h) {
            var x = h[1];
            if (x.length === 3) x = x.replace(/./g, "$&$&");
            return [parseInt(x.slice(0, 2), 16) / 255, parseInt(x.slice(2, 4), 16) / 255, parseInt(x.slice(4, 6), 16) / 255];
        }
        var r = /rgba?\(([^)]+)\)/.exec(s);
        if (r) { var p = r[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0] / 255, p[1] / 255, p[2] / 255]; }
        try {                                                        // nom CSS (« gold »…) : le canvas 2D le convertit en #rrggbb
            var cx = document.createElement("canvas").getContext("2d");
            cx.fillStyle = "#010203"; cx.fillStyle = s;
            if (cx.fillStyle !== "#010203") return parseColor(cx.fillStyle);
        } catch (e) { /* ignore */ }
        return null;
    }
    function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    function rgbCss(c) { return "rgb(" + Math.round(c[0] * 255) + "," + Math.round(c[1] * 255) + "," + Math.round(c[2] * 255) + ")"; }
    function palette(el, host) {
        var list = [];
        if (el.dataset.colors) list = el.dataset.colors.split(/\s*,\s*(?![^()]*\))/).map(function (c) { return parseColor(c, host); }).filter(Boolean);
        if (!list.length && el.dataset.palette && PALETTES[el.dataset.palette]) list = PALETTES[el.dataset.palette].map(function (c) { return parseColor(c); });
        if (!list.length) {                                          // couleurs d'un en-tête hero-* (variables --hero-a / --hero-b) sinon doré
            var cs = getComputedStyle(host), a = parseColor(cs.getPropertyValue("--hero-a")), b = parseColor(cs.getPropertyValue("--hero-b"));
            list = a ? [a, b || a, mixc(a, [1, 1, 1], 0.55)] : PALETTES.gold.map(function (c) { return parseColor(c); });
        }
        while (list.length < 3) list.push(list.length === 1 ? list[0] : mixc(list[1], [1, 1, 1], 0.5));
        return list.slice(0, 3);
    }

    /* ------------------------------------------------------------ WebGL */
    function glShader(type, src) {
        var g = S.gl, s = g.createShader(type);
        g.shaderSource(s, src); g.compileShader(s);
        if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { var log = g.getShaderInfoLog(s) || "erreur de compilation"; g.deleteShader(s); throw new Error(log); }
        return s;
    }
    function setupGL() {
        var g = S.gl, b = g.createBuffer();
        g.bindBuffer(g.ARRAY_BUFFER, b);
        g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
        g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
        S.vs = glShader(g.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}");
    }
    function glGet() {
        if (S.gl !== undefined) return S.gl;
        S.gl = null;
        try {
            var c = document.createElement("canvas"); c.width = 16; c.height = 16;
            var o = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false };
            var g = c.getContext("webgl", o) || c.getContext("experimental-webgl", o);
            if (!g) return null;
            S.cv = c; S.gl = g; setupGL();
            c.addEventListener("webglcontextlost", function (e) { e.preventDefault(); S.lost = true; });
            c.addEventListener("webglcontextrestored", function () {
                S.lost = false; S.progs = {}; setupGL();
                S.items.forEach(function (it) { it.dirty = true; }); wake();
            });
        } catch (e) { S.gl = null; }
        return S.gl;
    }
    var UNIFORMS = ["u_resolution", "u_time", "u_mouse", "u_hover", "u_press", "u_dark", "u_c1", "u_c2", "u_c3", "u_bg"];
    function program(src) {
        if (S.progs[src]) return S.progs[src];
        var g = S.gl, p;
        try {
            var fs = glShader(g.FRAGMENT_SHADER, src), id = g.createProgram();
            g.attachShader(id, S.vs); g.attachShader(id, fs); g.bindAttribLocation(id, 0, "a"); g.linkProgram(id);
            if (!g.getProgramParameter(id, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(id) || "erreur d'édition de liens");
            p = { id: id, u: {} };
            UNIFORMS.forEach(function (n) { p.u[n] = g.getUniformLocation(id, n); });
        } catch (e) { p = { error: String(e.message || e) }; }
        return (S.progs[src] = p);
    }
    function fail(it, msg) {
        if (it.failed) return;
        it.failed = true;
        msg = String(msg).replace(/\b0:(\d+)/g, function (_, n) { return "ligne " + Math.max(1, n - it.off); }).trim();
        it.el.dataset.state = "error"; it.el.dataset.error = msg.slice(0, 300);
        (window.NB_SHADER_ERRORS = window.NB_SHADER_ERRORS || []).push(msg);
        console.warn("[nb-shader] GLSL refusé (le dégradé CSS reste affiché) :", msg);
    }
    function build(it, code) {
        var toy;
        code = code.replace(/^\s*#version[^\n]*$/gm, "").replace(/^\s*precision\s+\w+\s+\w+\s*;\s*$/gm, "")
            .replace(/^\s*uniform\s+\w+\s+(?:u_resolution|u_time|u_mouse|u_hover|u_press|u_dark|u_c1|u_c2|u_c3|u_bg|iResolution|iTime|iMouse)\s*;\s*$/gm, "");
        toy = /void\s+mainImage\s*\(/.test(code) && !/void\s+main\s*\(/.test(code);          // code au format Shadertoy
        var head = HEAD + (toy ? TOY : "");
        it.off = head.split("\n").length - 1;
        return head + code + (toy ? "\nvoid main(){ vec4 c=vec4(0.0,0.0,0.0,1.0); mainImage(c,gl_FragCoord.xy); gl_FragColor=vec4(c.rgb,1.0); }" : "");
    }

    function render(it, ts) {
        var g = S.gl;
        if (!g || S.lost || !it.w) return;
        var p = program(it.src);
        if (p.error) return fail(it, p.error);
        var cv = S.cv, w = it.w, h = it.h;
        if (cv.width < w || cv.height < h) { cv.width = Math.max(cv.width, w); cv.height = Math.max(cv.height, h); }
        g.viewport(0, 0, w, h); g.useProgram(p.id);
        var u = p.u, m = it.m;
        g.uniform2f(u.u_resolution, w, h);
        g.uniform1f(u.u_time, it.static ? it.seed + 5 : it.seed + (ts - it.t0) / 1000 * it.speed);
        g.uniform2f(u.u_mouse, m.x, m.y); g.uniform1f(u.u_hover, m.hover); g.uniform1f(u.u_press, m.press);
        g.uniform1f(u.u_dark, S.dark);
        g.uniform3fv(u.u_c1, it.c[0]); g.uniform3fv(u.u_c2, it.c[1]); g.uniform3fv(u.u_c3, it.c[2]); g.uniform3fv(u.u_bg, S.bg);
        g.drawArrays(g.TRIANGLES, 0, 3);
        it.ctx.drawImage(cv, 0, cv.height - h, w, h, 0, 0, w, h);                 // origine GL en bas à gauche → on copie les h dernières lignes
        if (!it.on) { it.on = true; it.el.dataset.state = "on"; }
    }

    /* ------------------------------------------------------------ boucle */
    function size(it) {
        var s = Math.min(window.devicePixelRatio || 1, 1.5) * it.quality * S.q;
        var w = Math.max(2, Math.round(it.cssW * s)), h = Math.max(2, Math.round(it.cssH * s)), px = w * h;
        if (px > 1.3e6) { var k = Math.sqrt(1.3e6 / px); w = Math.round(w * k); h = Math.round(h * k); }
        if (it.cv.width !== w || it.cv.height !== h) { it.cv.width = w; it.cv.height = h; }
        it.w = w; it.h = h; it.dirty = true;
    }
    function wake() { if (!S.raf && !document.hidden) S.raf = requestAnimationFrame(tick); }
    function tick(ts) {
        S.raf = 0;
        var animated = false;
        S.items = S.items.filter(function (it) {
            if (it.el.isConnected) return true;
            it.io.disconnect(); it.ro.disconnect(); return false;
        });
        S.items.forEach(function (it) {
            if (!it.visible || it.failed || !it.w) return;
            var anim = !it.static;
            if (anim) animated = true;
            if (!it.dirty && !(anim && ts - it.last >= 1000 / it.fps - 2)) return;
            var m = it.m;
            m.x += (m.tx - m.x) * 0.15; m.y += (m.ty - m.y) * 0.15; m.hover += (m.th - m.hover) * 0.1; m.press += (m.tp - m.press) * 0.2;
            it.last = ts; it.dirty = false;
            render(it, ts);
        });
        if (animated) {
            var dt = S.lastTs ? ts - S.lastTs : 17; S.lastTs = ts;
            S.ema = S.ema * 0.92 + Math.min(dt, 200) * 0.08;
            if (S.ema > 40 && S.q > 0.45 && ++S.slow > 30) {                   // appareil lent : on baisse la résolution de tous les shaders
                S.q = Math.max(0.45, S.q * 0.85); S.slow = 0; S.ema = 17; S.items.forEach(size);
            }
            S.raf = requestAnimationFrame(tick);
        } else S.lastTs = 0;
    }
    function readTheme() {
        var root = document.documentElement;
        S.dark = root.classList.contains("dark") ? 1 : 0;
        S.bg = parseColor(getComputedStyle(root).getPropertyValue("--nb-bg-card"), root) || (S.dark ? [0.145, 0.133, 0.114] : [1, 1, 1]);
        S.items.forEach(function (it) { it.dirty = true; });
        wake();
    }

    /* ------------------------------------------------------------ éléments */
    function setup(el) {
        var bgMode = el.classList.contains("nb-shader-bg"), host = bgMode ? el.parentElement : el;
        if (!host) return;
        if (bgMode) host.classList.add("has-shader");
        var sc = el.querySelector('script[type="x-shader/x-fragment"]');
        var it = { el: el, host: host, src: "", failed: false, visible: false, on: false, dirty: true, last: 0, t0: 0, off: 0, w: 0, h: 0, cssW: 0, cssH: 0,
                   m: { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, hover: 0, th: 0, press: 0, tp: 0 } };
        var d = el.dataset;
        it.c = palette(el, host);
        el.style.setProperty("--sh-a", rgbCss(it.c[0])); el.style.setProperty("--sh-b", rgbCss(it.c[1]));   // le dégradé CSS de secours reprend la palette
        if (d.intensity !== undefined && !isNaN(+d.intensity)) el.style.setProperty("--nb-shader-o", Math.max(0, Math.min(1, +d.intensity)));
        if (d.height && !bgMode) el.style.setProperty("--nb-shader-h", Math.max(120, Math.min(900, +d.height || 220)) + "px");
        if (!bgMode && !el.getAttribute("role")) { el.setAttribute("role", "img"); el.setAttribute("aria-label", d.label || "Illustration animée"); }
        if (bgMode) el.setAttribute("aria-hidden", "true");
        it.speed = Math.max(0.1, Math.min(4, +d.speed || 1));
        it.fps = Math.max(10, Math.min(60, +d.fps || 30));
        it.seed = d.seed !== undefined ? +d.seed || 0 : (S.n++ * 7.31) % 19;
        it.static = d.static !== undefined && d.static !== "false";
        if (sc) { it.src = build(it, sc.textContent || ""); it.quality = Math.max(0.3, Math.min(1, +d.quality || 0.85)); }
        else {
            var name = ALIAS[d.preset] || d.preset || "blobs";
            if (!PRESETS[name]) { console.warn("[nb-shader] preset inconnu : " + d.preset + " (disponibles : " + Object.keys(PRESETS).join(", ") + ")"); name = "blobs"; }
            it.src = HEAD + PRESETS[name] + "\n" + MAIN; it.off = HEAD.split("\n").length - 1;
            it.quality = Math.max(0.3, Math.min(1, +d.quality || 0.6));                          // champs doux : une résolution réduite suffit
        }
        var cv = document.createElement("canvas"); cv.setAttribute("aria-hidden", "true");
        it.cv = cv; it.ctx = cv.getContext("2d"); el.appendChild(cv);
        if (d.pointer !== "off") {
            var set = function (e) { var r = host.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return; it.m.tx = (e.clientX - r.left) / r.width; it.m.ty = 1 - (e.clientY - r.top) / r.height; it.m.th = 1; };
            host.addEventListener("pointermove", set);
            host.addEventListener("pointerdown", function (e) { set(e); it.m.tp = 1; });
            host.addEventListener("pointerup", function () { it.m.tp = 0; });
            host.addEventListener("pointercancel", function () { it.m.tp = 0; it.m.th = 0; });
            host.addEventListener("pointerleave", function () { it.m.th = 0; it.m.tp = 0; });
        }
        it.io = new IntersectionObserver(function (es) {
            es.forEach(function (e) { it.visible = e.isIntersecting; if (it.visible) { it.dirty = true; it.last = 0; if (!it.t0) it.t0 = performance.now(); wake(); } });
        }, { rootMargin: "120px" });
        it.ro = new ResizeObserver(function (es) {
            var r = es[0].contentRect;
            if (r.width < 2 || r.height < 2) return;
            it.cssW = r.width; it.cssH = r.height; size(it); wake();
        });
        S.items.push(it);
        it.io.observe(el); it.ro.observe(el);
    }
    function init() {
        var els = NB.$$(".nb-shader:not([data-nbs]), .nb-shader-bg:not([data-nbs])");
        if (!els.length) return;
        if (!("IntersectionObserver" in window) || !("ResizeObserver" in window) || !glGet()) {
            els.forEach(function (el) { el.dataset.nbs = "1"; el.dataset.state = "nogl"; });          // pas de WebGL : le dégradé CSS suffit
            return;
        }
        if (!S.themed) {
            S.themed = true;
            new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
            document.addEventListener("visibilitychange", wake);
            var onRM = function () { S.items.forEach(function (it) { it.static = RM.matches || (it.el.dataset.static !== undefined && it.el.dataset.static !== "false"); it.dirty = true; }); wake(); };
            if (RM.addEventListener) RM.addEventListener("change", onRM);
        }
        readTheme();
        els.forEach(function (el) {
            el.dataset.nbs = "1";
            try { setup(el); } catch (e) { el.dataset.state = "error"; console.warn("[nb-shader]", e); }
        });
        if (RM.matches) S.items.forEach(function (it) { it.static = true; });
    }
    NB.shader = { presets: Object.keys(PRESETS), refresh: init };
    NB.register("shader", init, { perDom: true });
})();
// @endblock nb-shader

// @block nb-spc
/* Utilitaires partagés pour les chapitres SPC (Paramath / 3B1B canvas, vecteurs, courbes, exercices MathJax, 3D transparent). */
(function () {
    "use strict";
    var RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

    function col(root) {
        var dark = document.documentElement.classList.contains("dark");
        var cs = getComputedStyle(root || document.documentElement);
        var v = function (k, d) { return (cs.getPropertyValue(k) || "").trim() || d; };
        return {
            dark: dark,
            tx: v("--nb-text", dark ? "#f3efe6" : "#1c1917"),
            mu: v("--nb-text-muted", dark ? "#a8a29e" : "#57534e"),
            bg: v("--nb-bg", dark ? "#121211" : "#efece6"),
            card: v("--nb-bg-card", dark ? "#1c1b18" : "#ffffff"),
            bd: v("--nb-border", dark ? "#32302b" : "#d3c9b8"),
            grid: dark ? "rgba(255,255,255,0.08)" : "rgba(28,25,23,0.08)",
            axis: dark ? "rgba(243,239,230,0.45)" : "rgba(28,25,23,0.48)",
            accent: v("--spc-accent", dark ? "#60a5fa" : "#2563eb"),
            accent2: v("--spc-accent-2", dark ? "#2dd4bf" : "#0d9488"),
            blue: dark ? "#60a5fa" : "#2563eb",
            emerald: dark ? "#34d399" : "#059669",
            amber: dark ? "#fbbf24" : "#d97706",
            rose: dark ? "#fb7185" : "#e11d48",
            violet: dark ? "#a78bfa" : "#7c3aed",
            cyan: dark ? "#22d3ee" : "#0891b2",
            gold: dark ? "#e3c68c" : "#8c6422"
        };
    }

    function fmt(x, sig) {
        sig = sig == null ? 3 : sig;
        if (x === 0 || Math.abs(x) < 1e-15) return "0";
        var a = Math.abs(x);
        if (a >= 1e4 || a < 1e-2) {
            var e = Math.floor(Math.log10(a));
            var m = x / Math.pow(10, e);
            return m.toFixed(Math.max(1, sig - 1)).replace(".", ",") + "×10^" + e;
        }
        return (+x.toPrecision(sig)).toString().replace(".", ",");
    }

    function setupCanvas(cv, height) {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var host = cv.parentElement || cv;
        var w = Math.max(260, Math.round(host.clientWidth || cv.clientWidth || 640));
        var h = Math.round(height || 320);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
            cv.style.width = w + "px";
            cv.style.height = h + "px";
        }
        var g = cv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { g: g, w: w, h: h };
    }

    function loop(el, drawFn, opts) {
        opts = opts || {};
        var vis = true, last = null, elapsed = 0, alive = true, dirty = true;
        if ("IntersectionObserver" in window && el) {
            var io = new IntersectionObserver(function (es) {
                vis = es[0].isIntersecting;
                if (vis) dirty = true;
            }, { rootMargin: "140px" });
            io.observe(el);
        }
        var mo = new MutationObserver(function () { dirty = true; });
        mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        if (window.ResizeObserver && el) {
            var ro = new ResizeObserver(function () { dirty = true; });
            ro.observe(el);
        }
        function frame(now) {
            if (!alive || !el || !el.isConnected) {
                mo.disconnect();
                return;
            }
            if (vis && (!RM.matches || dirty || opts.force)) {
                var dt = last == null ? 0.016 : Math.min(0.05, (now - last) / 1000);
                last = now;
                if (!RM.matches) elapsed += dt;
                dirty = false;
                try { drawFn(elapsed, dt); } catch (e) { console.error("[NB_SPC]", e); }
            } else {
                last = null;
            }
            requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
        return {
            redraw: function () { dirty = true; },
            stop: function () { alive = false; mo.disconnect(); }
        };
    }

    function drawGrid(g, w, h, C, opts) {
        opts = opts || {};
        var step = opts.step || 36;
        var ox = opts.ox != null ? opts.ox : w * 0.5;
        var oy = opts.oy != null ? opts.oy : h * 0.5;
        g.save();
        g.strokeStyle = C.grid;
        g.lineWidth = 1;
        g.beginPath();
        for (var x = ox % step; x < w; x += step) { g.moveTo(x, 0); g.lineTo(x, h); }
        for (var y = oy % step; y < h; y += step) { g.moveTo(0, y); g.lineTo(w, y); }
        g.stroke();
        if (opts.axes !== false) {
            g.strokeStyle = C.axis;
            g.lineWidth = 1.4;
            g.beginPath();
            g.moveTo(12, oy); g.lineTo(w - 12, oy);
            g.moveTo(ox, 12); g.lineTo(ox, h - 12);
            g.stroke();
        }
        g.restore();
    }

    function arrow(g, x1, y1, x2, y2, color, lw, label, opt) {
        opt = opt || {};
        var dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
        if (len < 1.5) return;
        var ang = Math.atan2(dy, dx), head = Math.min(13, Math.max(7, len * 0.24));
        g.save();
        g.strokeStyle = color;
        g.fillStyle = color;
        g.lineWidth = lw || 2.5;
        g.lineCap = "round";
        if (opt.dash) g.setLineDash(opt.dash);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2 - Math.cos(ang) * (head * 0.6), y2 - Math.sin(ang) * (head * 0.6));
        g.stroke();
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(x2, y2);
        g.lineTo(x2 - head * Math.cos(ang - 0.38), y2 - head * Math.sin(ang - 0.38));
        g.lineTo(x2 - head * Math.cos(ang + 0.38), y2 - head * Math.sin(ang + 0.38));
        g.closePath();
        g.fill();
        if (label) {
            g.font = "700 12px system-ui, sans-serif";
            var lx = (opt.at === "mid" ? (x1 + x2) * 0.5 : x2) + (opt.dx || 8);
            var ly = (opt.at === "mid" ? (y1 + y2) * 0.5 : y2) + (opt.dy || -8);
            g.fillText(label, lx, ly);
        }
        g.restore();
    }

    function linkNotes(root, onSelect) {
        if (!root) return;
        var notes = Array.prototype.slice.call(root.querySelectorAll(".spc-note[data-link]"));
        function pick(id) {
            notes.forEach(function (n) { n.classList.toggle("is-linked", n.dataset.link === id); });
            if (onSelect) onSelect(id);
        }
        notes.forEach(function (n) {
            n.addEventListener("mouseenter", function () { pick(n.dataset.link); });
            n.addEventListener("click", function () { pick(n.dataset.link); });
        });
        return pick;
    }

    function getLoadedThreeLib() {
        var sources = [window];
        try { if (window.parent && window.parent !== window) sources.push(window.parent); } catch (e) { /* ignore */ }
        try { if (window.parent && window.parent.parent && window.parent.parent !== window.parent) sources.push(window.parent.parent); } catch (e) { /* ignore */ }
        for (var i = 0; i < sources.length; i++) {
            try {
                var lib = sources[i] && sources[i].__NB_THREE__;
                if (lib && lib.THREE) return lib;
            } catch (e) { /* ignore */ }
        }
        return null;
    }

    function loadThreeLib() {
        var sync = getLoadedThreeLib();
        if (sync) return Promise.resolve(sync);
        if (window.__NB_THREE_PROMISE__) return window.__NB_THREE_PROMISE__;

        function fromCdn(base) {
            return Promise.all([
                import(base),
                import(base + "/examples/jsm/controls/OrbitControls.js"),
                import(base + "/examples/jsm/environments/RoomEnvironment.js")
            ]).then(function (mods) {
                var lib = {
                    THREE: mods[0],
                    OrbitControls: mods[1].OrbitControls,
                    RoomEnvironment: mods[2].RoomEnvironment
                };
                window.__NB_THREE__ = lib;
                return lib;
            });
        }

        window.__NB_THREE_PROMISE__ = fromCdn("https://esm.sh/three@0.170.0")
            .catch(function () {
                return Promise.all([
                    import("https://cdn.jsdelivr.net/npm/three@0.170.0/+esm"),
                    import("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js/+esm"),
                    import("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/environments/RoomEnvironment.js/+esm")
                ]).then(function (mods) {
                    var lib = {
                        THREE: mods[0],
                        OrbitControls: mods[1].OrbitControls,
                        RoomEnvironment: mods[2].RoomEnvironment
                    };
                    window.__NB_THREE__ = lib;
                    return lib;
                });
            })
            .catch(function (err) {
                window.__NB_THREE_PROMISE__ = null;
                throw err;
            });
        return window.__NB_THREE_PROMISE__;
    }

    function mount3D(wrap, initScene) {
        if (!wrap || wrap.dataset.spc3d) return;
        wrap.dataset.spc3d = "1";
        var mount = wrap.querySelector(".spc-3d-mount") || wrap;

        function startWithLib(lib) {
            if (!lib || !lib.THREE || !wrap.isConnected) return null;
            var THREE = lib.THREE, OrbitControls = lib.OrbitControls, RoomEnvironment = lib.RoomEnvironment;
            var w = Math.max(260, mount.clientWidth || 560), h = Math.max(240, mount.clientHeight || 360);
            var renderer;
            try {
                renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" });
            } catch (e) {
                mount.innerHTML = '<p style="margin:0;padding:1rem;text-align:center;font-size:.86rem;color:var(--nb-text-muted)">Rendu WebGL indisponible sur ce navigateur.</p>';
                return null;
            }
            var gl = renderer.getContext();
            var dbg = gl && gl.getExtension("WEBGL_debug_renderer_info");
            var rendStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "") : "";
            var isSW = /SwiftShader|llvmpipe|Software/i.test(rendStr);
            renderer.setPixelRatio(isSW ? 1 : Math.min(window.devicePixelRatio || 1, 1.75));
            renderer.setSize(w, h);
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.08;
            mount.innerHTML = "";
            mount.appendChild(renderer.domElement);

            var scene = new THREE.Scene();
            var pmrem = new THREE.PMREMGenerator(renderer);
            var envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
            scene.environment = envTex;

            var camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120);
            camera.position.set(0, 1.8, 6.2);

            var controls = OrbitControls ? new OrbitControls(camera, renderer.domElement) : null;
            if (controls) {
                controls.enableDamping = true;
                controls.dampingFactor = 0.07;
                controls.enableZoom = false;
                controls.enablePan = false;
            }

            var api = initScene({ THREE: THREE, scene: scene, camera: camera, renderer: renderer, controls: controls, isSW: isSW });
            var vis = true, last = 0, alive = true;
            var io = new IntersectionObserver(function (es) { vis = es[0].isIntersecting; }, { rootMargin: "120px" });
            io.observe(wrap);
            var ro = new ResizeObserver(function () {
                var nw = Math.max(240, mount.clientWidth || 560), nh = Math.max(220, mount.clientHeight || 360);
                camera.aspect = nw / nh;
                camera.updateProjectionMatrix();
                renderer.setSize(nw, nh);
            });
            ro.observe(mount);

            var minDt = isSW ? 1000 / 16 : 1000 / 60;
            function tick(t) {
                if (!alive || !wrap.isConnected) {
                    io.disconnect(); ro.disconnect(); envTex.dispose(); pmrem.dispose(); renderer.dispose();
                    return;
                }
                if (vis && (t - last >= minDt)) {
                    var dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
                    last = t;
                    if (api && api.update && !RM.matches) api.update(t / 1000, dt);
                    if (controls) controls.update();
                    renderer.render(scene, camera);
                }
                requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
            return api;
        }

        var syncLib = getLoadedThreeLib();
        if (syncLib) return startWithLib(syncLib);

        mount.innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:1rem;text-align:center;font-size:.86rem;color:var(--nb-text-muted)">Chargement du modèle 3D…</div>';
        loadThreeLib().then(startWithLib).catch(function () {
            if (wrap.isConnected) {
                mount.innerHTML = '<div style="display:grid;place-items:center;height:100%;padding:1rem;text-align:center;font-size:.86rem;color:var(--nb-text-muted)">Impossible de charger la scène 3D (Three.js nécessite un accès Internet).</div>';
            }
        });
    }

    function classifySpcNotes(box) {
        var notes = box.querySelectorAll(".spc-note");
        notes.forEach(function (n) {
            if (n.closest(".spc-stage")) return;
            if (n.classList.contains("is-cours") || n.classList.contains("is-explication")) return;
            var txt = (n.querySelector("h4") ? n.querySelector("h4").textContent : "") || "";
            var isExp = /(pourquoi|exemple|intuition|comment|méthode|astuce|démonstration|analogie|comparaison|à retenir en tp|calcul pas à pas)/i.test(txt) && !n.classList.contains("highlight") && !n.querySelector(".spc-formula");
            if (isExp) n.classList.add("is-explication");
            else if (n.classList.contains("highlight") || n.querySelector(".spc-formula, .spc-table") || /(définition|loi|règle|formule|critère|équation|principe|théorème|référentiel|famille|groupe|tableau|constante|domaine|tampon)/i.test(txt)) {
                n.classList.add("is-cours");
            } else {
                n.classList.add("is-explication");
            }
        });
    }

    function applySpcMode(box, mode) {
        var valid = mode === "cours" || mode === "exo" ? mode : "full";
        box.classList.remove("spc-mode-cours", "spc-mode-exo");
        if (valid === "cours") box.classList.add("spc-mode-cours");
        if (valid === "exo") box.classList.add("spc-mode-exo");
        try { localStorage.setItem("nb-spc-mode", valid); } catch (e) { /* ignore */ }

        box.querySelectorAll(".spc-viewbar [data-spc-mode]").forEach(function (b) {
            var on = b.getAttribute("data-spc-mode") === valid;
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });

        box.querySelectorAll(".spc-split").forEach(function (sp) {
            var hasCours = sp.querySelectorAll(".spc-note.is-cours").length > 0;
            var hasExoOrTrap = sp.querySelectorAll(".spc-exo, .spc-trap").length > 0;
            var empty = (valid === "cours" && !hasCours) || (valid === "exo" && !hasExoOrTrap);
            sp.classList.toggle("spc-split-empty", empty);
        });

    }

    function initSpcPage() {
        var box = document.getElementById("notebook-content");
        if (!box || !box.querySelector(".spc-chapter")) return;
        box.classList.add("spc-page");
        classifySpcNotes(box);

        if (!box.querySelector(".spc-viewbar")) {
            var bar = document.createElement("div");
            bar.className = "spc-viewbar";
            var hasSheet = !!document.getElementById("spc-bilan-formules");
            bar.innerHTML =
                '<div class="spc-viewbar-left">' +
                '  <span class="spc-viewbar-label">Mode de lecture :</span>' +
                '  <div class="spc-seg" role="group" aria-label="Filtrer le contenu du chapitre">' +
                '    <button type="button" class="spc-btn" data-spc-mode="full" aria-pressed="true">Cours complet</button>' +
                '    <button type="button" class="spc-btn" data-spc-mode="cours" aria-pressed="false">Révision rapide (Cours + Formules)</button>' +
                '    <button type="button" class="spc-btn" data-spc-mode="exo" aria-pressed="false">Exos &amp; Pièges Bac</button>' +
                '  </div>' +
                '</div>' +
                (hasSheet ? '<button type="button" class="spc-viewbar-jump" data-spc-jump="spc-bilan-formules"><i class="fas fa-square-root-variable"></i> Formules &amp; Compétences</button>' : "");

            var firstPart = box.querySelector(".nb-part");
            if (firstPart) box.insertBefore(bar, firstPart);
            else box.appendChild(bar);

            bar.addEventListener("click", function (e) {
                var mBtn = e.target.closest("[data-spc-mode]");
                if (mBtn) {
                    applySpcMode(box, mBtn.getAttribute("data-spc-mode"));
                    return;
                }
                var jBtn = e.target.closest("[data-spc-jump]");
                if (jBtn) {
                    var target = document.getElementById(jBtn.getAttribute("data-spc-jump"));
                    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            });
        }

        var savedMode = "full";
        try { savedMode = localStorage.getItem("nb-spc-mode") || "full"; } catch (e) { /* ignore */ }
        applySpcMode(box, savedMode);

        if (!window._spcDetailsBound) {
            window._spcDetailsBound = true;
            document.addEventListener("toggle", function (e) {
                var d = e.target;
                if (d && d.tagName === "DETAILS" && d.open && window.MathJax && window.MathJax.typesetPromise) {
                    window.MathJax.typesetPromise([d]).catch(function () {});
                }
            }, true);
        }
    }

    window.NB_SPC = {
        col: col,
        fmt: fmt,
        setupCanvas: setupCanvas,
        loop: loop,
        drawGrid: drawGrid,
        arrow: arrow,
        linkNotes: linkNotes,
        mount3D: mount3D,
        lamRGB: function (nm) {
            var r = 0, g = 0, b = 0;
            if (nm >= 380 && nm < 440) { r = -(nm - 440) / 60; b = 1; }
            else if (nm < 490) { g = (nm - 440) / 50; b = 1; }
            else if (nm < 510) { g = 1; b = -(nm - 510) / 20; }
            else if (nm < 580) { r = (nm - 510) / 70; g = 1; }
            else if (nm < 645) { r = 1; g = -(nm - 645) / 65; }
            else if (nm <= 780) { r = 1; }
            var f = nm < 420 ? 0.3 + 0.7 * (nm - 380) / 40 : nm > 700 ? 0.3 + 0.7 * (780 - nm) / 80 : 1;
            return [Math.round(255 * Math.pow(r * f, 0.8)), Math.round(255 * Math.pow(g * f, 0.8)), Math.round(255 * Math.pow(b * f, 0.8))];
        }
    };
    NB.register("spc", initSpcPage, { perDom: true });
})();
// @endblock nb-spc

// @block nb-pm
/* Utilitaires paraMath (Maths Expertes) : scène adaptative clair/sombre harmonisée avec le thème de base,
   lecteur d'étapes animé, modes de lecture et bandeau avancement.json. */
(function () {
    "use strict";
    var RM = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

    function isDark() {
        return document.documentElement.classList.contains("dark");
    }

    function getTheme() {
        if (isDark()) {
            return {
                dark: true,
                bg: "#171512",
                panel: "#221f1a",
                panelAlt: "rgba(34, 31, 26, 0.88)",
                panelBorder: "#3b352c",
                grid: "rgba(197, 160, 89, 0.10)",
                axis: "rgba(229, 220, 204, 0.38)",
                circle: "#524a3e",
                mutedLine: "#8d8375",
                cellBg: "rgba(44, 40, 34, 0.88)",
                cellDimBg: "rgba(28, 25, 21, 0.55)",
                cellDimBorder: "#2b2721",
                ink: "#f3efe7",
                inkSoft: "#bcb3a6",
                pillBg: "rgba(23, 21, 18, 0.90)",
                pillText: "#f3efe7",
                primary: "#2dd4bf",
                primarySoft: "rgba(45, 212, 191, 0.16)",
                primaryMid: "rgba(45, 212, 191, 0.50)",
                primaryFill: "#0f766e",
                gold: "#fbbf24",
                goldSoft: "rgba(251, 191, 36, 0.16)",
                goldText: "#fde68a",
                goldFill: "#b45309",
                emerald: "#34d399",
                emeraldSoft: "rgba(52, 211, 153, 0.16)",
                rose: "#fb7185",
                roseSoft: "rgba(251, 113, 133, 0.18)",
                roseBorder: "rgba(251, 113, 133, 0.70)",
                roseText: "#fda4af",
                roseFill: "#be123c",
                violet: "#c4b5fd",
                violetSoft: "rgba(196, 181, 253, 0.16)",
                nodeStroke: "#f3efe7",
                onPrimary: "#0b1413"
            };
        }
        return {
            dark: false,
            bg: "#fcfaf6",
            panel: "#f3eee5",
            panelAlt: "rgba(243, 238, 229, 0.92)",
            panelBorder: "#d5cab8",
            grid: "rgba(154, 116, 50, 0.12)",
            axis: "rgba(44, 38, 32, 0.44)",
            circle: "#c0b5a4",
            mutedLine: "#8a8073",
            cellBg: "#f5f1e9",
            cellDimBg: "#ece6da",
            cellDimBorder: "#d9d0c1",
            ink: "#2c2620",
            inkSoft: "#6b6257",
            pillBg: "rgba(44, 38, 32, 0.88)",
            pillText: "#ffffff",
            primary: "#0f766e",
            primarySoft: "rgba(15, 118, 110, 0.13)",
            primaryMid: "rgba(15, 118, 110, 0.45)",
            primaryFill: "#0f766e",
            gold: "#b45309",
            goldSoft: "rgba(180, 83, 9, 0.14)",
            goldText: "#92400e",
            goldFill: "#b45309",
            emerald: "#047857",
            emeraldSoft: "rgba(4, 120, 87, 0.13)",
            rose: "#be123c",
            roseSoft: "rgba(190, 18, 60, 0.12)",
            roseBorder: "rgba(190, 18, 60, 0.58)",
            roseText: "#be123c",
            roseFill: "#be123c",
            violet: "#6d28d9",
            violetSoft: "rgba(109, 40, 217, 0.13)",
            nodeStroke: "#ffffff",
            onPrimary: "#ffffff"
        };
    }

    function ease(t) {
        t = Math.max(0, Math.min(1, t));
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function roundRectPath(g, x, y, w, h, r) {
        if (g.roundRect) { g.beginPath(); g.roundRect(x, y, w, h, r); return; }
        var rad = Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2);
        g.beginPath();
        g.moveTo(x + rad, y);
        g.arcTo(x + w, y, x + w, y + h, rad);
        g.arcTo(x + w, y + h, x, y + h, rad);
        g.arcTo(x, y + h, x, y, rad);
        g.arcTo(x, y, x + w, y, rad);
        g.closePath();
    }

    function drawGrid(g, w, h, opts) {
        opts = opts || {};
        var T = getTheme();
        var step = opts.step || 30;
        var ox = opts.ox != null ? opts.ox : w * 0.5;
        var oy = opts.oy != null ? opts.oy : h * 0.5;
        g.save();
        g.fillStyle = T.bg;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = T.grid;
        g.lineWidth = 1;
        g.beginPath();
        for (var x = ((ox % step) + step) % step; x < w; x += step) { g.moveTo(x, 0); g.lineTo(x, h); }
        for (var y = ((oy % step) + step) % step; y < h; y += step) { g.moveTo(0, y); g.lineTo(w, y); }
        g.stroke();
        if (opts.axes) {
            g.strokeStyle = T.axis;
            g.lineWidth = 1.4;
            g.beginPath();
            g.moveTo(14, oy); g.lineTo(w - 14, oy);
            g.moveTo(ox, 14); g.lineTo(ox, h - 14);
            g.stroke();
        }
        g.restore();
    }

    function arrow(g, x1, y1, x2, y2, color, lw, label, opt) {
        opt = opt || {};
        var dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
        if (len < 1.5) return;
        var ang = Math.atan2(dy, dx), head = Math.min(12, Math.max(6, len * 0.22));
        g.save();
        g.strokeStyle = color;
        g.fillStyle = color;
        g.lineWidth = lw || 2.5;
        g.lineCap = "round";
        if (opt.dash) g.setLineDash(opt.dash);
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2 - Math.cos(ang) * head * 0.6, y2 - Math.sin(ang) * head * 0.6);
        g.stroke();
        g.setLineDash([]);
        g.beginPath();
        g.moveTo(x2, y2);
        g.lineTo(x2 - head * Math.cos(ang - 0.38), y2 - head * Math.sin(ang - 0.38));
        g.lineTo(x2 - head * Math.cos(ang + 0.38), y2 - head * Math.sin(ang + 0.38));
        g.closePath();
        g.fill();
        if (label) {
            g.font = "700 12px 'JetBrains Mono', monospace";
            g.textAlign = opt.align || "left";
            var lx = (opt.at === "mid" ? (x1 + x2) * 0.5 : x2) + (opt.dx || 6);
            var ly = (opt.at === "mid" ? (y1 + y2) * 0.5 : y2) + (opt.dy || -6);
            g.fillText(label, lx, ly);
        }
        g.restore();
    }

    function setupCanvas(cv, height) {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var host = cv.parentElement || cv;
        var w = Math.max(260, Math.round(host.clientWidth || cv.clientWidth || 620));
        var h = Math.round(height || 360);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
            cv.style.width = w + "px";
            cv.style.height = h + "px";
        }
        var g = cv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { g: g, w: w, h: h };
    }

    function typeset(el) {
        if (!el) return;
        if (window.MathJax && window.MathJax.typesetPromise) {
            window.MathJax.typesetPromise([el]).catch(function () {});
        }
    }

    /* Pilote complet d'une lab paraMath : modes (onglets en haut), étapes (prev/next + dots + narration), sliders et boucle RAF fluide. */
    function mountLab(rootId, spec) {
        var root = document.getElementById(rootId);
        if (!root || root.dataset.pmMounted) return null;
        root.dataset.pmMounted = "1";

        var cv = root.querySelector(".pm-canvas");
        var badgeEl = root.querySelector(".pm-stage-badge");
        var titleEl = root.querySelector(".pm-narr-title");
        var formulaEl = root.querySelector(".pm-formula-box");
        var bodyEl = root.querySelector(".pm-narr-body");
        var univEl = root.querySelector(".pm-universal-box");
        var mnemEl = root.querySelector(".pm-mnemonic p");
        var dotsEl = root.querySelector(".pm-dots");
        var prevBtn = root.querySelector(".pm-btn-prev");
        var nextBtn = root.querySelector(".pm-btn-next");
        var tabBtns = Array.prototype.slice.call(root.querySelectorAll(".pm-stage-tab"));

        var state = {
            mode: spec.defaultMode || (Object.keys(spec.modes)[0]),
            step: 0,
            anim: RM.matches ? 1 : 0,
            target: 1,
            time: 0,
            params: Object.assign({}, spec.defaultParams || {}),
            dirty: true
        };

        function syncSliders() {
            var sliders = root.querySelectorAll("[data-pm-param]");
            sliders.forEach(function (inp) {
                var key = inp.getAttribute("data-pm-param");
                var val = +inp.value;
                state.params[key] = val;
                var valEl = root.querySelector('[data-pm-val="' + key + '"]');
                if (valEl) {
                    var fmt = spec.formatParam ? spec.formatParam(key, val, state) : String(val);
                    valEl.textContent = fmt;
                }
            });
        }

        function syncUI() {
            var m = spec.modes[state.mode];
            if (!m) return;
            var steps = m.steps || [];
            if (state.step >= steps.length) state.step = 0;
            var st = steps[state.step] || {};

            tabBtns.forEach(function (b) {
                var on = b.getAttribute("data-pm-tab") === state.mode;
                b.classList.toggle("on", on);
                b.setAttribute("aria-pressed", on ? "true" : "false");
            });

            if (badgeEl) badgeEl.textContent = st.badge || ("Étape " + (state.step + 1));
            if (titleEl) titleEl.textContent = st.title || "";
            if (formulaEl) formulaEl.innerHTML = st.formula || "";
            if (bodyEl) bodyEl.innerHTML = st.body || "";
            if (univEl && m.universal !== undefined) univEl.innerHTML = m.universal;
            if (mnemEl && m.mnemonic !== undefined) mnemEl.innerHTML = m.mnemonic;
            if (prevBtn) prevBtn.disabled = state.step === 0;
            if (nextBtn) nextBtn.textContent = st.btnText || (state.step === steps.length - 1 ? "Recommencer ↺" : "Étape suivante →");

            if (dotsEl) {
                dotsEl.innerHTML = "";
                steps.forEach(function (_, idx) {
                    var d = document.createElement("span");
                    d.className = "pm-dot" + (idx === state.step ? " on" : "");
                    dotsEl.appendChild(d);
                });
            }

            syncSliders();
            typeset(root);
            state.dirty = true;
        }

        tabBtns.forEach(function (b) {
            b.addEventListener("click", function () {
                var nextMode = b.getAttribute("data-pm-tab");
                if (!spec.modes[nextMode]) return;
                state.mode = nextMode;
                state.step = 0;
                state.anim = RM.matches ? 1 : 0;
                state.target = 1;
                if (spec.onModeChange) spec.onModeChange(nextMode, state, root);
                syncUI();
            });
        });

        if (prevBtn) {
            prevBtn.addEventListener("click", function () {
                if (state.step > 0) {
                    state.step--;
                    state.anim = 1;
                    state.target = 1;
                    syncUI();
                }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener("click", function () {
                var steps = (spec.modes[state.mode] && spec.modes[state.mode].steps) || [];
                if (state.step < steps.length - 1) {
                    state.step++;
                    state.anim = RM.matches ? 1 : 0;
                    state.target = 1;
                } else {
                    state.step = 0;
                    state.anim = RM.matches ? 1 : 0;
                    state.target = 1;
                }
                syncUI();
            });
        }

        root.querySelectorAll("[data-pm-param]").forEach(function (inp) {
            inp.addEventListener("input", function () {
                syncSliders();
                if (spec.onParamChange) spec.onParamChange(inp.getAttribute("data-pm-param"), +inp.value, state, root);
                state.dirty = true;
            });
        });

        var vis = true, last = null, alive = true;
        if ("IntersectionObserver" in window) {
            var io = new IntersectionObserver(function (es) { vis = es[0].isIntersecting; if (vis) state.dirty = true; }, { rootMargin: "120px" });
            io.observe(root);
        }
        if (window.ResizeObserver) {
            var ro = new ResizeObserver(function () { state.dirty = true; });
            ro.observe(root);
        }
        var mo = null;
        if (window.MutationObserver) {
            mo = new MutationObserver(function () { state.dirty = true; });
            mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        }

        function tick(now) {
            if (!alive || !root.isConnected) {
                if (mo) mo.disconnect();
                return;
            }
            var dt = last == null ? 0.016 : Math.min(0.05, (now - last) / 1000);
            last = now;
            var moving = false;
            if (state.anim < state.target) {
                state.anim = Math.min(state.target, state.anim + dt * 2.1);
                moving = true;
            }
            if (!RM.matches && spec.continuous) {
                state.time += dt;
                moving = true;
            }
            if (vis && (moving || state.dirty) && cv) {
                state.dirty = false;
                var S = setupCanvas(cv, spec.height || 360);
                var T = getTheme();
                try {
                    spec.draw(S.g, S.w, S.h, state, {
                        dark: T.dark,
                        c: T,
                        ease: ease,
                        drawGrid: drawGrid,
                        arrow: arrow,
                        roundRect: roundRectPath
                    });
                } catch (err) {
                    console.error("[NB_PM]", rootId, err);
                }
            }
            requestAnimationFrame(tick);
        }

        syncUI();
        requestAnimationFrame(tick);
        return {
            state: state,
            redraw: function () { state.dirty = true; },
            sync: syncUI,
            stop: function () { alive = false; if (mo) mo.disconnect(); }
        };
    }

    function applyPmMode(box, mode) {
        var valid = (mode === "seen" || mode === "cours" || mode === "exo") ? mode : "full";
        box.classList.remove("pm-mode-seen", "pm-mode-cours", "pm-mode-exo");
        if (valid === "seen") box.classList.add("pm-mode-seen");
        if (valid === "cours") box.classList.add("pm-mode-cours");
        if (valid === "exo") box.classList.add("pm-mode-exo");
        try { localStorage.setItem("nb-pm-mode", valid); } catch (e) { /* ignore */ }
        box.querySelectorAll(".pm-viewbar [data-pm-mode]").forEach(function (b) {
            var on = b.getAttribute("data-pm-mode") === valid;
            b.classList.toggle("on", on);
            b.setAttribute("aria-pressed", on ? "true" : "false");
        });
    }

    function initPmPage() {
        var box = document.getElementById("notebook-content");
        if (!box || !box.querySelector(".pm-chapter")) return;
        box.classList.add("pm-page");

        var chapSlug = NB.data && NB.data.C;
        var adv = NB.data && NB.data.avancement;
        if (chapSlug && adv && adv.chapitres && adv.chapitres[chapSlug] && !box.querySelector(".pm-status-banner")) {
            var info = adv.chapitres[chapSlug];
            var s = String(info.statut || "pas vu").toLowerCase().trim();
            var cls = s === "fait" ? "is-fait" : s === "en cours" ? "is-en-cours" : "is-pas-vu";
            var ico = s === "fait" ? "fa-circle-check" : s === "en cours" ? "fa-spinner" : "fa-clock";
            var lbl = s === "fait" ? "Fait en classe" : s === "en cours" ? "En cours" : "Pas encore vu en classe";
            var banner = document.createElement("div");
            banner.className = "pm-status-banner";
            banner.innerHTML =
                '<div class="pm-status-main">' +
                '  <span class="pm-status-tag ' + cls + '"><i class="fa-solid ' + ico + '"></i> ' + NB.esc(lbl) + '</span>' +
                (info.notes ? '<span>' + NB.esc(info.notes) + '</span>' : '') +
                '</div>' +
                '<span class="pm-beyond-state">Editable dans avancement.json</span>';
            var h1 = box.querySelector(".nb-chapter-title");
            if (h1 && h1.nextSibling) box.insertBefore(banner, h1.nextSibling);
            else box.insertBefore(banner, box.firstChild);
        }

        if (!box.querySelector(".pm-viewbar")) {
            var bar = document.createElement("div");
            bar.className = "pm-viewbar";
            var hasSheet = !!document.getElementById("pm-bilan-formules");
            bar.innerHTML =
                '<div class="pm-viewbar-left">' +
                '  <span class="pm-viewbar-label">Affichage :</span>' +
                '  <div class="pm-seg" role="group" aria-label="Filtrer le contenu du chapitre">' +
                '    <button type="button" class="pm-seg-btn" data-pm-mode="full" aria-pressed="true">Tout afficher</button>' +
                '    <button type="button" class="pm-seg-btn" data-pm-mode="seen" aria-pressed="false">Vu en cours</button>' +
                '    <button type="button" class="pm-seg-btn" data-pm-mode="cours" aria-pressed="false">Essentiel &amp; Formules</button>' +
                '    <button type="button" class="pm-seg-btn" data-pm-mode="exo" aria-pressed="false">Exos &amp; Concours Général</button>' +
                '  </div>' +
                '</div>' +
                (hasSheet ? '<button type="button" class="pm-jump-btn" data-pm-jump="pm-bilan-formules"><i class="fa-solid fa-square-root-variable"></i> Formules &amp; Compétences</button>' : "");
            var firstPart = box.querySelector(".nb-part");
            if (firstPart) box.insertBefore(bar, firstPart);
            else box.appendChild(bar);

            bar.addEventListener("click", function (e) {
                var mBtn = e.target.closest("[data-pm-mode]");
                if (mBtn) { applyPmMode(box, mBtn.getAttribute("data-pm-mode")); return; }
                var jBtn = e.target.closest("[data-pm-jump]");
                if (jBtn) {
                    var target = document.getElementById(jBtn.getAttribute("data-pm-jump"));
                    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            });
        }

        var saved = "full";
        try { saved = localStorage.getItem("nb-pm-mode") || "full"; } catch (e) { /* ignore */ }
        applyPmMode(box, saved);

        if (!window._pmDetailsBound) {
            window._pmDetailsBound = true;
            document.addEventListener("toggle", function (e) {
                var d = e.target;
                if (d && d.tagName === "DETAILS" && d.open) typeset(d);
            }, true);
        }
    }

    window.NB_PM = {
        isDark: isDark,
        getTheme: getTheme,
        ease: ease,
        roundRect: roundRectPath,
        drawGrid: drawGrid,
        arrow: arrow,
        setupCanvas: setupCanvas,
        typeset: typeset,
        mountLab: mountLab
    };
    NB.register("pm", initPmPage, { perDom: true });
})();
// @endblock nb-pm

// @block nb-ai-drawer
/* Panneau latéral coulissant de l'IA pédagogique dans le lecteur de cours (#nb-ai-btn / #nb-ai-drawer).
   Permet de poser des questions sur le chapitre ouvert, générer des exercices d'entraînement ou chercher
   dans les autres chapitres du cahier (via /api/notebooks/reader-ai/* du serveur local). */
NB.register("aiDrawer", function () {
    var shell = document.getElementById("nbr-shell");
    var drawer = document.getElementById("nb-ai-drawer");
    var btn = document.getElementById("nb-ai-btn");
    if (!shell || !drawer || !btn || drawer.dataset.ready) return;
    drawer.dataset.ready = "1";

    var D = NB.data || {};
    var esc = NB.esc;
    var history = [];
    var busy = false;
    var backendAvailable = true;
    var activeRunEl = null;

    var backdrop = document.getElementById("nb-ai-backdrop");
    if (!backdrop) {
        backdrop = document.createElement("div");
        backdrop.id = "nb-ai-backdrop";
        backdrop.className = "nb-ai-backdrop";
        backdrop.hidden = true;
        shell.appendChild(backdrop);
    }

    var chapLabel = document.querySelector(".nb-chapter-title") ? document.querySelector(".nb-chapter-title").textContent.trim() : "";
    var contextText = D.M ? (D.M + (chapLabel ? " · " + chapLabel : D.C ? " · " + D.C : " · Sommaire")) : "Cours";

    drawer.innerHTML =
        '<div class="nb-ai-head">' +
            '<div class="nb-ai-title-wrap">' +
                '<div class="nb-ai-badge"><i class="fa-solid fa-wand-magic-sparkles"></i></div>' +
                '<div class="nb-ai-titles">' +
                    '<strong>Assistant du cours</strong>' +
                    '<small title="' + esc(contextText) + '">' + esc(contextText) + '</small>' +
                '</div>' +
            '</div>' +
            '<div class="nb-ai-head-actions">' +
                '<select id="nb-ai-model" class="nb-ai-select" aria-label="Modèle IA">' +
                    '<option value="flash-lite">Flash Lite (défaut)</option>' +
                    '<option value="hydrogen">Hydrogen</option>' +
                '</select>' +
                '<button type="button" id="nb-ai-clear" class="nb-ai-icon-btn" title="Nouvelle discussion" aria-label="Nouvelle discussion"><i class="fa-solid fa-rotate-right"></i></button>' +
                '<button type="button" id="nb-ai-close" class="nb-ai-icon-btn" title="Fermer" aria-label="Fermer"><i class="fa-solid fa-xmark"></i></button>' +
            '</div>' +
        '</div>' +
        '<div id="nb-ai-banner" class="nb-ai-banner" hidden></div>' +
        '<div class="nb-ai-quick">' +
            '<button type="button" class="nb-ai-chip" data-prompt="Explique clairement les points essentiels et les définitions clés de ce chapitre avec des exemples."><i class="fa-solid fa-lightbulb"></i> Expliquer ce chapitre</button>' +
            '<button type="button" class="nb-ai-chip" data-prompt="Propose-moi un exercice d\'entraînement progressif sur ce chapitre avec une correction détaillée cachée."><i class="fa-solid fa-pen-to-square"></i> Exercice d\'entraînement</button>' +
            '<button type="button" class="nb-ai-chip" data-prompt="Quels liens y a-t-il entre ce chapitre et les autres chapitres de la matière ?"><i class="fa-solid fa-diagram-project"></i> Autres chapitres</button>' +
        '</div>' +
        '<div id="nb-ai-msgs" class="nb-ai-msgs" role="log" aria-live="polite"></div>' +
        '<form id="nb-ai-form" class="nb-ai-form">' +
            '<textarea id="nb-ai-input" rows="2" placeholder="Pose une question sur ce cours ou un autre chapitre…" aria-label="Question à l\'assistant du cours"></textarea>' +
            '<button type="submit" id="nb-ai-send" class="nb-ai-send" aria-label="Envoyer"><i class="fa-solid fa-paper-plane"></i></button>' +
        '</form>';

    var msgsEl = document.getElementById("nb-ai-msgs");
    var modelSel = document.getElementById("nb-ai-model");
    var bannerEl = document.getElementById("nb-ai-banner");
    var inputEl = document.getElementById("nb-ai-input");
    var sendBtn = document.getElementById("nb-ai-send");
    var formEl = document.getElementById("nb-ai-form");

    function apiUrl(path) {
        if (location.protocol === "about:") return path;
        return path;
    }

    function addWelcome() {
        msgsEl.innerHTML =
            '<div class="nb-ai-msg is-bot">' +
                '<div class="nb-ai-bubble">' +
                    '<p>Bonjour ! Je peux t’aider sur <strong>' + esc(contextText) + '</strong>, te créer un exercice d’entraînement ou aller chercher une notion dans un autre chapitre.</p>' +
                '</div>' +
            '</div>';
    }
    addWelcome();

    function renderMarkdown(raw) {
        var text = String(raw || "");
        var mathStash = [];
        text = text.replace(/\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, function (m) {
            var token = "@@NBMATH" + mathStash.length + "@@";
            mathStash.push(m);
            return token;
        });

        // Préserve <details><summary>...</summary>...</details> générés pour les corrections d'exercices
        var detailsStash = [];
        text = text.replace(/<details\b[^>]*>([\s\S]*?)<\/details>/gi, function (_, inner) {
            var sm = inner.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
            var sumTxt = sm ? esc(sm[1].replace(/<[^>]+>/g, "").trim() || "Correction") : "Correction";
            var bodyTxt = sm ? inner.replace(sm[0], "").trim() : inner.trim();
            var token = "@@NBDETAILS" + detailsStash.length + "@@";
            detailsStash.push('<details class="nb-details nb-ai-details"><summary>' + sumTxt + '</summary><div class="nb-details-content">' + formatPlainMd(bodyTxt) + '</div></details>');
            return token;
        });

        var html = formatPlainMd(text);
        html = html.replace(/@@NBDETAILS(\d+)@@/g, function (_, idx) { return detailsStash[+idx] || ""; });
        html = html.replace(/@@NBMATH(\d+)@@/g, function (_, idx) { return esc(mathStash[+idx] || ""); });
        return html;
    }

    function formatInlineMd(s) {
        var out = esc(s);
        out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, url) {
            var safe = url.indexOf("reader.html") === 0 || url.indexOf("https://") === 0 || url.indexOf("http://") === 0 || url.indexOf("#") === 0 ? url : "#";
            return '<a class="nb-ai-link" href="' + esc(safe) + '">' + label + '</a>';
        });
        out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
        out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
        return out;
    }

    function formatPlainMd(txt) {
        var lines = String(txt || "").replace(/\r\n/g, "\n").split("\n");
        var out = [], inList = false, inCode = false, codeBuf = [];
        function closeList() { if (inList) { out.push("</ul>"); inList = false; } }
        lines.forEach(function (ln) {
            if (/^\s*```/.test(ln)) {
                closeList();
                if (!inCode) { inCode = true; codeBuf = []; }
                else { inCode = false; out.push("<pre><code>" + esc(codeBuf.join("\n")) + "</code></pre>"); }
                return;
            }
            if (inCode) { codeBuf.push(ln); return; }
            if (!ln.trim()) { closeList(); return; }
            if (/^\s*@@NBDETAILS\d+@@\s*$/.test(ln.trim())) { closeList(); out.push(ln.trim()); return; }
            var hm = ln.match(/^\s*(#{1,4})\s+(.*)$/);
            if (hm) {
                closeList();
                var lvl = Math.min(4, hm[1].length + 2);
                out.push("<h" + lvl + ">" + formatInlineMd(hm[2]) + "</h" + lvl + ">");
                return;
            }
            var lm = ln.match(/^\s*(?:[-*+]|\d+\.)\s+(.*)$/);
            if (lm) {
                if (!inList) { out.push("<ul>"); inList = true; }
                out.push("<li>" + formatInlineMd(lm[1]) + "</li>");
                return;
            }
            closeList();
            out.push("<p>" + formatInlineMd(ln) + "</p>");
        });
        if (inCode) out.push("<pre><code>" + esc(codeBuf.join("\n")) + "</code></pre>");
        closeList();
        return out.join("");
    }

    function typesetEl(el) {
        if (el && window.MathJax && window.MathJax.typesetPromise) {
            window.MathJax.typesetPromise([el]).catch(function () {});
        }
    }

    function scrollBottom() {
        msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    function setOpen(open) {
        shell.classList.toggle("ai-open", !!open);
        drawer.classList.toggle("open", !!open);
        drawer.setAttribute("aria-hidden", open ? "false" : "true");
        btn.classList.toggle("is-open", !!open);
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        backdrop.hidden = !(open && window.innerWidth < 900);
        try { localStorage.setItem("nb-ai-open", open ? "1" : "0"); } catch (e) { /* ignore */ }
        if (open) {
            loadStatus();
            setTimeout(function () { if (inputEl && window.innerWidth >= 520) inputEl.focus(); }, 180);
        }
    }

    function loadStatus() {
        if (drawer.dataset.statusLoaded) return;
        drawer.dataset.statusLoaded = "1";
        fetch(apiUrl("/api/notebooks/reader-ai/status"), { cache: "no-store" })
            .then(function (r) {
                var ct = (r.headers.get("content-type") || "").toLowerCase();
                if (!r.ok || ct.indexOf("application/json") === -1) throw new Error("offline");
                return r.json();
            })
            .then(function (data) {
                if (!data || !data.success) throw new Error("offline");
                backendAvailable = true;
                bannerEl.hidden = true;
                var prevVal = modelSel.value || data.default_model || "flash-lite";
                var opts = [];
                (data.models || []).forEach(function (m) {
                    opts.push('<option value="' + esc(m.id) + '">' + esc(m.label) + (m.available === false ? " (indisponible)" : "") + "</option>");
                });
                if (!opts.length) {
                    opts.push('<option value="flash-lite">Flash Lite (défaut)</option>');
                    opts.push('<option value="hydrogen">Hydrogen</option>');
                }
                var locals = Array.isArray(data.local_models) ? data.local_models.slice() : [];
                if (data.local_model && locals.indexOf(data.local_model) === -1) locals.unshift(data.local_model);
                locals.forEach(function (lm) {
                    opts.push('<option value="' + esc("local:" + lm) + '">IA locale : ' + esc(lm) + "</option>");
                });
                modelSel.innerHTML = opts.join("");
                var savedModel = "";
                try { savedModel = localStorage.getItem("nb-ai-model") || ""; } catch (e) { /* ignore */ }
                var pick = savedModel || prevVal;
                if (modelSel.querySelector('option[value="' + CSS.escape(pick) + '"]')) modelSel.value = pick;
            })
            .catch(function () {
                backendAvailable = false;
                bannerEl.hidden = false;
                bannerEl.innerHTML = '<i class="fa-solid fa-circle-info"></i> <span>Mode hors ligne (GitHub Pages ou serveur local arrêté) : l’assistant IA du cours nécessite le serveur local SchoolWorkspace pour protéger les clés API.</span>';
            });
    }

    function ensureProgressBox(botMsg) {
        var box = botMsg.querySelector(".nb-ai-steps");
        if (!box) {
            box = document.createElement("div");
            box.className = "nb-ai-steps";
            botMsg.insertBefore(box, botMsg.firstChild);
        }
        return box;
    }

    function sendQuestion(question) {
        var q = String(question || "").trim();
        if (!q || busy) return;

        var uMsg = document.createElement("div");
        uMsg.className = "nb-ai-msg is-user";
        uMsg.innerHTML = '<div class="nb-ai-bubble"><p>' + esc(q) + "</p></div>";
        msgsEl.appendChild(uMsg);
        scrollBottom();

        if (!backendAvailable) {
            var offMsg = document.createElement("div");
            offMsg.className = "nb-ai-msg is-bot";
            offMsg.innerHTML = '<div class="nb-ai-bubble"><p>Serveur local SchoolWorkspace non détecté : lance l’application Python en local pour discuter avec l’assistant IA du cours.</p></div>';
            msgsEl.appendChild(offMsg);
            scrollBottom();
            return;
        }

        busy = true;
        sendBtn.disabled = true;

        var botMsg = document.createElement("div");
        botMsg.className = "nb-ai-msg is-bot";
        botMsg.innerHTML = '<div class="nb-ai-bubble"><div class="nb-ai-thinking"><i class="fa-solid fa-circle-notch fa-spin"></i> Réflexion…</div></div>';
        msgsEl.appendChild(botMsg);
        scrollBottom();

        var bubble = botMsg.querySelector(".nb-ai-bubble");
        var model = modelSel.value || "flash-lite";
        var finalReply = "";
        var gotDone = false;

        fetch(apiUrl("/api/notebooks/reader-ai/stream"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                message: q,
                matiere: D.M || "",
                chapter: D.C || "",
                model: model,
                history: history.slice(-8)
            })
        }).then(function (res) {
            if (!res.ok || !res.body) throw new Error("Serveur indisponible (" + res.status + ")");
            var reader = res.body.getReader();
            var decoder = new TextDecoder();
            var buf = "";

            function handleEvent(ev) {
                if (!ev || typeof ev !== "object") return;
                if (ev.type === "status") {
                    var th = bubble.querySelector(".nb-ai-thinking");
                    if (th) th.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> ' + esc(ev.label || "Analyse…");
                } else if (ev.type === "tool_call") {
                    var steps = ensureProgressBox(bubble);
                    var row = document.createElement("div");
                    row.className = "nb-ai-step";
                    row.dataset.callId = ev.call_id || "";
                    row.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>' + esc(ev.label || ev.tool) + "</span>";
                    steps.appendChild(row);
                    scrollBottom();
                } else if (ev.type === "tool_result") {
                    var stepsBox = ensureProgressBox(bubble);
                    var rowEl = ev.call_id ? stepsBox.querySelector('.nb-ai-step[data-call-id="' + CSS.escape(ev.call_id) + '"]') : stepsBox.lastElementChild;
                    if (rowEl) {
                        rowEl.classList.add(ev.ok === false ? "is-err" : "is-ok");
                        var ico = rowEl.querySelector("i");
                        if (ico) ico.className = ev.ok === false ? "fa-solid fa-triangle-exclamation" : "fa-solid fa-check";
                        if (ev.summary) rowEl.querySelector("span").textContent += " · " + ev.summary;
                    }
                } else if (ev.type === "done") {
                    gotDone = true;
                    finalReply = ev.reply || "";
                    var stepsHtml = bubble.querySelector(".nb-ai-steps") ? bubble.querySelector(".nb-ai-steps").outerHTML : "";
                    var metaHtml = ev.model ? '<div class="nb-ai-meta">' + esc(ev.model) + "</div>" : "";
                    bubble.innerHTML = stepsHtml + '<div class="nb-ai-md">' + renderMarkdown(finalReply) + "</div>" + metaHtml;
                    typesetEl(bubble);
                    history.push({ role: "user", content: q });
                    history.push({ role: "assistant", content: finalReply });
                    scrollBottom();
                } else if (ev.type === "error") {
                    throw new Error(ev.error || "Erreur IA");
                }
            }

            function pump() {
                return reader.read().then(function (chunk) {
                    if (chunk.done) {
                        if (buf.trim()) {
                            try { handleEvent(JSON.parse(buf)); } catch (e) { /* ignore */ }
                        }
                        if (!gotDone) {
                            var th = bubble.querySelector(".nb-ai-thinking");
                            if (th) th.textContent = "Réponse incomplète.";
                        }
                        return;
                    }
                    buf += decoder.decode(chunk.value, { stream: true });
                    var lines = buf.split("\n");
                    buf = lines.pop() || "";
                    lines.forEach(function (ln) {
                        if (!ln.trim()) return;
                        try { handleEvent(JSON.parse(ln)); } catch (e) { /* ignore */ }
                    });
                    return pump();
                });
            }
            return pump();
        }).catch(function (err) {
            var th = bubble.querySelector(".nb-ai-thinking");
            if (th) th.remove();
            var errEl = document.createElement("p");
            errEl.className = "nb-ai-err";
            errEl.textContent = "Impossible d'obtenir une réponse : " + (err && err.message ? err.message : "erreur réseau");
            bubble.appendChild(errEl);
            scrollBottom();
        }).finally(function () {
            busy = false;
            sendBtn.disabled = false;
        });
    }

    btn.addEventListener("click", function () { setOpen(!shell.classList.contains("ai-open")); });
    document.getElementById("nb-ai-close").addEventListener("click", function () { setOpen(false); });
    backdrop.addEventListener("click", function () { setOpen(false); });
    document.getElementById("nb-ai-clear").addEventListener("click", function () {
        history = [];
        addWelcome();
    });
    modelSel.addEventListener("change", function () {
        try { localStorage.setItem("nb-ai-model", modelSel.value); } catch (e) { /* ignore */ }
    });
    drawer.querySelectorAll(".nb-ai-chip").forEach(function (chip) {
        chip.addEventListener("click", function () {
            var p = chip.getAttribute("data-prompt") || "";
            if (p) sendQuestion(p);
        });
    });
    formEl.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = inputEl.value.trim();
        if (!v || busy) return;
        inputEl.value = "";
        sendQuestion(v);
    });
    inputEl.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            formEl.dispatchEvent(new Event("submit", { cancelable: true }));
        }
    });
    drawer.addEventListener("click", function (e) {
        var a = e.target.closest("a.nb-ai-link");
        if (!a) return;
        var href = a.getAttribute("href") || "";
        if (href.indexOf("reader.html") !== 0) return;
        try {
            var parsed = new URL(href, "https://local.nb/");
            var targetM = parsed.searchParams.get("m") || D.M || "";
            var targetC = parsed.searchParams.get("c") || "";
            var targetHash = (parsed.hash || "").replace(/^#/, "");
            if (targetM === (D.M || "") && targetC === (D.C || "") && targetHash) {
                e.preventDefault();
                var targetEl = document.getElementById(decodeURIComponent(targetHash));
                if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
                if (window.innerWidth < 900) setOpen(false);
                return;
            }
            if (D.preload && window.parent && window.parent !== window) {
                e.preventDefault();
                window.parent.postMessage({ type: "nb:navigate", matiere: targetM, chapter: targetC, partId: targetHash }, "*");
            }
        } catch (err) { /* ignore */ }
    });
    document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && shell.classList.contains("ai-open")) setOpen(false);
    });
    window.addEventListener("resize", function () {
        if (shell.classList.contains("ai-open")) backdrop.hidden = window.innerWidth >= 900;
    });

    try {
        if (localStorage.getItem("nb-ai-open") === "1" && window.innerWidth >= 900) setOpen(true);
    } catch (e) { /* ignore */ }
}, { perDom: true });
// @endblock nb-ai-drawer


